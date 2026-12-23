import { z } from "zod";

/**
 * Study plans, shared by the chat page (browser) and /api/ai/chat (server).
 * Pure code: no database, no secrets.
 *
 * Like flashcards, a plan travels through the chat as one assistant message holding a
 * fenced JSON block, so saving and re-opening a conversation need no new storage.
 */

export const MIN_PLAN_DAYS = 3;
export const MAX_PLAN_DAYS = 60;

export const PLAN_DURATIONS = [
  { days: 7, label: "1 week", hint: "A focused sprint" },
  { days: 14, label: "2 weeks", hint: "Exam is close" },
  { days: 30, label: "1 month", hint: "Steady build-up" },
  { days: 42, label: "6 weeks", hint: "Deep, no rush" },
] as const;

export const PLAN_MINUTES = [
  { minutes: 30, label: "30 min", hint: "A light daily habit" },
  { minutes: 60, label: "1 hour", hint: "Balanced" },
  { minutes: 120, label: "2 hours", hint: "Serious focus" },
  { minutes: 180, label: "3 hours", hint: "All in" },
] as const;

export const PLAN_LEVELS = [
  {
    id: "fresh",
    label: "Starting fresh",
    hint: "New to this topic",
    brief: "the student is new to this: start from first principles and build up gently",
  },
  {
    id: "basics",
    label: "Know the basics",
    hint: "Ready to go deeper",
    brief: "the student knows the basics: skip the introductions, go deeper and practise more",
  },
  {
    id: "revise",
    label: "Revising",
    hint: "Lock in what I studied",
    brief: "the student has already studied this: focus on revision, weak spots, past-paper style practice and mock tests",
  },
] as const;

export const PLAN_REST = [
  { id: "all", label: "Every day", hint: "No days off" },
  { id: "sunday", label: "Sunday off", hint: "Six days a week" },
  { id: "weekdays", label: "Weekdays only", hint: "Weekends are free" },
] as const;

export type PlanLevel = (typeof PLAN_LEVELS)[number]["id"];
export type PlanRest = (typeof PLAN_REST)[number]["id"];

export type StudyPlanRequest = {
  goal: string;
  days: number;
  dailyMinutes: number;
  level: PlanLevel;
  rest: PlanRest;
};

export const studyPlanRequestSchema = z
  .object({
    goal: z.string().trim().min(1).max(300),
    days: z.number().int().min(MIN_PLAN_DAYS).max(MAX_PLAN_DAYS),
    dailyMinutes: z.number().int().min(15).max(480),
    level: z.enum(["fresh", "basics", "revise"]),
    rest: z.enum(["all", "sunday", "weekdays"]),
  })
  .strict();

export function parseStudyPlanRequest(value: unknown): StudyPlanRequest | null {
  const parsed = studyPlanRequestSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

export const TASK_KINDS = ["learn", "practice", "revise", "test"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export type PlanTask = { title: string; minutes: number; kind: TaskKind };
export type PlanDay = {
  /** YYYY-MM-DD */
  date: string;
  rest?: true;
  focus: string;
  tasks: PlanTask[];
};
export type PlanWeek = { phase: string; goal: string; days: PlanDay[] };
export type StudyPlan = {
  title: string;
  summary: string;
  startDate: string;
  dailyMinutes: number;
  weeks: PlanWeek[];
  tips: string[];
};

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const taskSchema = z.object({
  title: z.string().trim().min(1).max(120),
  minutes: z.number().int().min(5).max(480),
  kind: z.enum(TASK_KINDS),
});

const daySchema = z.object({
  date: dateString,
  rest: z.literal(true).optional(),
  focus: z.string().trim().min(1).max(120),
  tasks: z.array(taskSchema).max(6),
});

const planSchema = z.object({
  title: z.string().trim().min(1).max(100),
  summary: z.string().trim().max(300),
  startDate: dateString,
  dailyMinutes: z.number().int().min(15).max(480),
  weeks: z
    .array(
      z.object({
        phase: z.string().trim().max(80),
        goal: z.string().trim().max(200),
        days: z.array(daySchema).min(1).max(7),
      }),
    )
    .min(1)
    .max(10),
  tips: z.array(z.string().trim().min(1).max(220)).max(6),
});

export function parsePlan(value: unknown): StudyPlan | null {
  const parsed = planSchema.safeParse(value);
  return parsed.success ? (parsed.data as StudyPlan) : null;
}

const FENCE = "```zohra-studyplan";
const PLAN_PATTERN = /^```zohra-studyplan\n([\s\S]*?)\n```\s*$/;

export function encodePlan(plan: StudyPlan): string {
  return `${FENCE}\n${JSON.stringify(plan)}\n\`\`\``;
}

export function decodePlan(content: string): StudyPlan | null {
  const match = PLAN_PATTERN.exec(content.trim());
  if (!match) return null;
  try {
    return parsePlan(JSON.parse(match[1]));
  } catch {
    return null;
  }
}

export function looksLikePlan(content: string) {
  return content.trimStart().startsWith(FENCE);
}

/** A one-line stand-in so the AI model never reads raw plan JSON. */
export function planForModel(content: string): string {
  const plan = decodePlan(content);
  if (!plan) return content;
  const days = plan.weeks.flatMap((week) => week.days).filter((day) => !day.rest);
  return `[Study plan "${plan.title}" (${days.length} study days from ${plan.startDate}, about ${plan.dailyMinutes} min a day) was shown to the student. Day focuses: ${days
    .slice(0, 10)
    .map((day) => day.focus)
    .join(" | ")
    .slice(0, 600)}]`;
}

// ---------------------------------------------------------------------------
// Calendar helpers (UTC-based, so a date string always means the same day)
// ---------------------------------------------------------------------------

export function addDays(date: string, amount: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function weekdayOf(date: string) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Lays out the plan on the calendar: which dates are study days and which are rest. */
export function buildCalendar(
  startDate: string,
  days: number,
  rest: PlanRest,
): { date: string; study: boolean }[] {
  const calendar = Array.from({ length: days }, (_, index) => {
    const date = addDays(startDate, index);
    const weekday = weekdayOf(date);
    const off =
      (rest === "sunday" && weekday === 0) ||
      (rest === "weekdays" && (weekday === 0 || weekday === 6));
    return { date, study: !off };
  });
  // A very short plan that lands on rest days must still have something to study.
  return calendar.some((day) => day.study)
    ? calendar
    : calendar.map((day) => ({ ...day, study: true }));
}

export function planTotals(plan: StudyPlan) {
  const days = plan.weeks.flatMap((week) => week.days);
  const study = days.filter((day) => !day.rest);
  const minutes = study.reduce(
    (sum, day) => sum + day.tasks.reduce((s, task) => s + task.minutes, 0),
    0,
  );
  return {
    calendarDays: days.length,
    studyDays: study.length,
    taskCount: study.reduce((sum, day) => sum + day.tasks.length, 0),
    minutes,
    endDate: days.at(-1)?.date ?? plan.startDate,
  };
}

export function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

const DAY_FORMAT: Intl.DateTimeFormatOptions = {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
};
export function formatDate(date: string, options = DAY_FORMAT) {
  return new Intl.DateTimeFormat("en-US", options).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export function planToText(plan: StudyPlan): string {
  const lines = [plan.title, plan.summary, ""];
  let n = 0;
  for (const week of plan.weeks) {
    for (const day of week.days) {
      if (day.rest) {
        lines.push(`${formatDate(day.date)}: Rest day`);
        continue;
      }
      n += 1;
      lines.push(`Day ${n} · ${formatDate(day.date)}: ${day.focus}`);
      for (const task of day.tasks)
        lines.push(`  - ${task.title} (${task.minutes} min, ${task.kind})`);
    }
    lines.push("");
  }
  if (plan.tips.length) lines.push("Tips:", ...plan.tips.map((tip) => `  - ${tip}`));
  return lines.join("\n").trim();
}

// ---------------------------------------------------------------------------
// Recognising "make me a study plan" in a chat message
// ---------------------------------------------------------------------------

const NOUN =
  /\b(?:study|studying|revision|learning|exam|preparation|prep)\s+(?:plan|planner|schedule|timetable)\b|\bplan\s+(?:my|our)\s+(?:study|studies|revision)\b/i;
const VERB =
  /\b(make|create|generate|build|prepare|write|design|give|need|want|get|plan|bana\w*|banao)\b/i;
const NOT_THIS_PATH = /\b(tasks?|to-?dos?|reminders?|checklist|deadlines?)\b/i;
const QUESTION_START =
  /^\s*(what|why|how|when|which|who|are|is|do|does|can|could|should)\b[^.]*\?\s*$/i;

export type StudyPlanIntent = {
  goal: string;
  days: number | null;
  dailyMinutes: number | null;
};

/**
 * Returns null for anything that isn't a plan request, and for task requests
 * ("add my study plan as tasks"), which keep using the AI's task tools.
 */
export function detectStudyPlanIntent(text: string): StudyPlanIntent | null {
  if (!NOUN.test(text) || !VERB.test(text)) return null;
  if (NOT_THIS_PATH.test(text) || QUESTION_START.test(text)) return null;

  let days: number | null = null;
  const span = /\b(\d{1,2}|a|an|one|two|three|four|five|six)[\s-]*(day|week|month)s?\b/i.exec(text);
  if (span) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const amount = words[span[1].toLowerCase()] ?? Number(span[1]);
    const unit = { day: 1, week: 7, month: 30 }[span[2].toLowerCase() as "day" | "week" | "month"];
    days = Math.min(MAX_PLAN_DAYS, Math.max(MIN_PLAN_DAYS, amount * unit));
  }

  let dailyMinutes: number | null = null;
  const perDay =
    /\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?)\s*(?:a|per|\/|every|each)\s*day\b/i.exec(text);
  if (perDay) {
    const value = Number(perDay[1]) * (/^h/i.test(perDay[2]) ? 60 : 1);
    dailyMinutes = Math.min(480, Math.max(15, Math.round(value / 5) * 5));
  }

  let goal = "";
  const after =
    /(?:plan|planner|schedule|timetable)\b\s*(?:[:\-–]|\b(?:for|on|about|of|covering|to learn|to study|to prepare for)\b)\s*([\s\S]+)$/i.exec(
      text,
    );
  if (after) goal = after[1];
  goal = goal
    .replace(/^(?:my|our)\s+goals?\s*[:\-–]?\s*/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s:,.\-–]+|[\s.?!,]+$/g, "")
    .replace(/(?:\s+(?:please|pls|plz|thanks|thank you))+$/i, "")
    .slice(0, 300);

  return { goal, days, dailyMinutes };
}

// ---------------------------------------------------------------------------
// Identity and numbering (shared by the chat card and the saved-plans pages)
// ---------------------------------------------------------------------------

/** A short, stable hash of a plan: the key for its local progress and for saving it once. */
export function planFingerprint(plan: StudyPlan): string {
  const text = JSON.stringify(plan);
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

/** The id of one task inside a plan: "<week>.<day>.<task>". */
export function taskKey(week: number, day: number, task: number) {
  return `${week}.${day}.${task}`;
}

/** Study-day numbers per week and day; rest days are 0 and do not use up a number. */
export function dayNumbers(plan: StudyPlan): number[][] {
  let count = 0;
  return plan.weeks.map((week) => week.days.map((day) => (day.rest ? 0 : ++count)));
}

/** A day's tasks stay locked until that day arrives; past days stay open so you can catch up. */
export function isDayLocked(date: string, today: string) {
  return date > today;
}
