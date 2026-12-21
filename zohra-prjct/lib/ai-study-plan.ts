import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { z } from "zod";

import {
  PLAN_LEVELS,
  TASK_KINDS,
  buildCalendar,
  parsePlan,
  type PlanDay,
  type PlanTask,
  type PlanWeek,
  type StudyPlan,
  type StudyPlanRequest,
} from "@/lib/study-plan";

/**
 * Makes a study plan. The model only writes the *content* (what to study, in order).
 * Dates, rest days, week grouping and minutes are worked out here in code, so the
 * calendar is always right and the daily time always matches what the student chose.
 */

const MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
// /api/ai/chat allows 60 seconds in total.
const TOTAL_BUDGET_MS = 54_000;
const PRIMARY_TIMEOUT_MS = 36_000;
const MIN_FALLBACK_MS = 8_000;

export class StudyPlanError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

const sessionSchema = {
  type: Type.OBJECT,
  properties: {
    focus: {
      type: Type.STRING,
      description: "What this day is about, 3 to 8 words, no 'Day 1' prefix.",
    },
    tasks: {
      type: Type.ARRAY,
      description: "2 to 4 concrete tasks for the day, in the order to do them.",
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: "A specific action starting with a verb, under 12 words.",
          },
          minutes: { type: Type.INTEGER, description: "Rough minutes for this task." },
          kind: {
            type: Type.STRING,
            enum: [...TASK_KINDS],
            description: "learn = new material, practice = exercises, revise = recap, test = quiz or mock.",
          },
        },
        required: ["title", "minutes", "kind"],
      },
    },
  },
  required: ["focus", "tasks"],
} satisfies Schema;

const responseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: "Plan title, max 60 characters, no quotes." },
    summary: {
      type: Type.STRING,
      description: "One encouraging sentence on the approach, max 30 words.",
    },
    phases: {
      type: Type.ARRAY,
      description: "2 to 4 phases in order, e.g. Foundations, Practice, Revision.",
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: "Phase name, 1 to 3 words." },
          goal: { type: Type.STRING, description: "What the student can do by the end, max 18 words." },
          sessions: { type: Type.ARRAY, items: sessionSchema },
        },
        required: ["name", "goal", "sessions"],
      },
    },
    tips: {
      type: Type.ARRAY,
      description: "3 short, specific study tips for this goal.",
      items: { type: Type.STRING },
    },
  },
  required: ["title", "summary", "phases", "tips"],
};

const modelOutput = z.object({
  title: z.string().trim().min(1),
  summary: z.string().trim().default(""),
  phases: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        goal: z.string().trim().default(""),
        sessions: z.array(
          z.object({
            focus: z.string().trim().min(1),
            tasks: z
              .array(
                z.object({
                  title: z.string().trim().min(1),
                  minutes: z.number().catch(15),
                  kind: z.enum(TASK_KINDS).catch("learn"),
                }),
              )
              .min(1),
          }),
        ),
      }),
    )
    .min(1),
  tips: z.array(z.string().trim().min(1)).default([]),
});

function buildPrompt(request: StudyPlanRequest, sessions: number, documentPrompt: string) {
  const level = PLAN_LEVELS.find((item) => item.id === request.level)!;
  return [
    "You are Zohra AI. Design a study plan for a student.",
    `Goal: ${request.goal}`,
    `Student level: ${level.brief}.`,
    `Study sessions to write: exactly ${sessions} in total across all phases, in the order they will be studied.`,
    `Time per session: about ${request.dailyMinutes} minutes. Pick task minutes that add up to that.`,
    "",
    "Rules for a plan students actually follow:",
    "- Order from foundations to advanced. Each day builds on the one before.",
    "- Every task is concrete and doable today (for example 'Solve 10 subnetting problems'), never vague ('Study networks').",
    "- Mix the task kinds: new learning early, practice in the middle, revision and mock tests towards the end.",
    "- Add a short recap (kind revise) about every 4th session so earlier material is not forgotten.",
    "- The final session is a full review or mock test.",
    "- Keep sessions light enough to fit the time. Fewer, better tasks beat a long list.",
    "- Be accurate: never invent facts, books, URLs or sources. Plain text only, no markdown.",
    "- Write in the language the goal was written in (simple English by default).",
    documentPrompt
      ? "- Build the plan around the attached documents below, using their actual chapters and topics in order."
      : "",
    documentPrompt ? `\n${documentPrompt}` : "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Timed out");
      error.name = "TimeoutError";
      reject(error);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

/** Scales task minutes so the day adds up to the time the student chose (in 5-minute steps). */
function fitMinutes(tasks: PlanTask[], target: number): PlanTask[] {
  const total = tasks.reduce((sum, task) => sum + Math.max(5, task.minutes), 0);
  const factor = target / total;
  const scaled = tasks.map((task) => ({
    ...task,
    minutes: Math.max(5, Math.round((Math.max(5, task.minutes) * factor) / 5) * 5),
  }));
  // Put any rounding drift on the longest task so the sum is exact.
  const drift = target - scaled.reduce((sum, task) => sum + task.minutes, 0);
  if (drift !== 0) {
    const longest = scaled.reduce((best, task, i) => (task.minutes > scaled[best].minutes ? i : best), 0);
    scaled[longest].minutes = Math.max(5, scaled[longest].minutes + drift);
  }
  return scaled;
}

export function assemble(
  request: StudyPlanRequest,
  startDate: string,
  output: z.infer<typeof modelOutput>,
): StudyPlan | null {
  const calendar = buildCalendar(startDate, request.days, request.rest);
  const studyDays = calendar.filter((day) => day.study).length;

  const sessions = output.phases.flatMap((phase) =>
    phase.sessions.map((session) => ({ phase, session })),
  );
  // Accept a plan that is a little short; refuse one that is mostly missing.
  if (sessions.length < Math.ceil(studyDays * 0.7)) return null;

  // If the model wrote fewer sessions than study days, end the plan on its last session.
  const usable = Math.min(sessions.length, studyDays);
  let used = 0;
  let lastIndex = calendar.length - 1;
  if (usable < studyDays) {
    let count = 0;
    lastIndex = calendar.findIndex((day) => day.study && ++count === usable);
  }

  const days: (PlanDay & { phase: string; goal: string })[] = [];
  let currentPhase = sessions[0].phase;
  calendar.slice(0, lastIndex + 1).forEach((slot) => {
    if (!slot.study) {
      days.push({
        date: slot.date,
        rest: true,
        focus: "Rest day",
        tasks: [],
        phase: currentPhase.name,
        goal: currentPhase.goal,
      });
      return;
    }
    const { phase, session } = sessions[used++];
    currentPhase = phase;
    days.push({
      date: slot.date,
      focus: clip(session.focus, 80),
      tasks: fitMinutes(
        session.tasks.slice(0, 4).map((task) => ({
          title: clip(task.title, 100),
          minutes: task.minutes,
          kind: task.kind,
        })),
        request.dailyMinutes,
      ),
      phase: phase.name,
      goal: phase.goal,
    });
  });

  const weeks: PlanWeek[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const chunk = days.slice(i, i + 7);
    const lead = chunk.find((day) => !day.rest) ?? chunk[0];
    weeks.push({
      phase: clip(lead.phase, 60),
      goal: clip(lead.goal, 160),
      days: chunk.map(({ date, rest, focus, tasks }) => ({
        date,
        ...(rest ? { rest } : {}),
        focus,
        tasks,
      })),
    });
  }

  return parsePlan({
    title: clip(output.title, 80),
    summary: clip(output.summary, 240),
    startDate,
    dailyMinutes: request.dailyMinutes,
    weeks,
    tips: output.tips.slice(0, 4).map((tip) => clip(tip, 200)),
  });
}

export async function generateStudyPlan(
  request: StudyPlanRequest,
  documentPrompt: string,
  today: string,
): Promise<StudyPlan> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new StudyPlanError("Gemini is not configured.", 503);

  const ai = new GoogleGenAI({ apiKey });
  const calendar = buildCalendar(today, request.days, request.rest);
  const sessions = calendar.filter((day) => day.study).length;
  const prompt = buildPrompt(request, sessions, documentPrompt);

  const startedAt = Date.now();
  let lastError: unknown;

  for (const [index, model] of MODELS.entries()) {
    const remaining = TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remaining < (index === 0 ? PRIMARY_TIMEOUT_MS / 2 : MIN_FALLBACK_MS)) break;
    const limit = index === 0 ? Math.min(PRIMARY_TIMEOUT_MS, remaining) : remaining;

    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          config: {
            temperature: 0.5,
            maxOutputTokens: 16384,
            responseMimeType: "application/json",
            responseSchema,
          },
        }),
        limit,
      );

      const text = response.text ?? "";
      if (!text) {
        if (response.promptFeedback?.blockReason)
          throw new StudyPlanError(
            "Gemini could not plan that because its safety filters blocked it. Try rephrasing your goal.",
            422,
          );
        lastError = new Error("Empty reply");
        continue;
      }

      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        lastError = new Error("Reply was not valid JSON");
        continue;
      }

      const parsed = modelOutput.safeParse(json);
      if (!parsed.success) {
        lastError = new Error("Reply did not match the plan format");
        continue;
      }
      const plan = assemble(request, today, parsed.data);
      if (plan) return plan;
      lastError = new Error("Plan was too short");
    } catch (error) {
      if (error instanceof StudyPlanError) throw error;
      lastError = error;
    }
  }

  console.error(
    "Study plan generation failed:",
    lastError instanceof Error ? lastError.message : lastError,
  );
  throw lastError instanceof Error && lastError.name === "TimeoutError"
    ? new StudyPlanError("Building the plan took too long. Try a shorter time frame.")
    : new StudyPlanError("Could not build the study plan right now. Please try again in a moment.");
}
