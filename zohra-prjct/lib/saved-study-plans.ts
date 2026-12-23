import {
  dayNumbers,
  parsePlan,
  planTotals,
  taskKey,
  type StudyPlan,
} from "@/lib/study-plan";

/**
 * Saved study plans: pure helpers shared by the API routes (server) and the
 * saved-plans pages (browser). No database access in here.
 */

export const MAX_SAVED_PLANS = 50;
export const FINGERPRINT_PATTERN = /^[a-z0-9]{1,16}$/;
const TASK_KEY_PATTERN = /^\d{1,2}\.\d\.\d$/;

export type DayState = "rest" | "todo" | "partial" | "done";

export type NextUp = { number: number; date: string; focus: string };

/** Everything the library cards need; deliberately does not carry the whole plan. */
export type SavedPlanSummary = {
  id: string;
  title: string;
  summary: string;
  startDate: string;
  endDate: string;
  studyDays: number;
  taskCount: number;
  doneCount: number;
  totalMinutes: number;
  dailyMinutes: number;
  weekCount: number;
  /** One entry per calendar day of the plan, for the little progress strip on each card. */
  days: DayState[];
  nextUp: NextUp | null;
  addedToTasks: boolean;
  createdAt: string;
  updatedAt: string;
};

export type SavedPlanDetail = SavedPlanSummary & {
  plan: StudyPlan;
  completed: string[];
};

export type SavedPlanRow = {
  id: string;
  title: string;
  plan: unknown;
  completed: unknown;
  addedToTasksAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/**
 * The latest calendar date it can be anywhere on Earth right now (UTC+14), so a student's
 * own "today" is never rejected, while days that have not started anywhere stay locked.
 */
export function latestPossibleToday(now = new Date()) {
  return new Date(now.getTime() + 14 * 3_600_000).toISOString().slice(0, 10);
}

/** Keeps only ids that point at a real, unlocked task in this plan, once each. */
export function validCompleted(plan: StudyPlan, ids: unknown, now = new Date()): string[] {
  const limit = latestPossibleToday(now);
  const valid = new Set<string>();
  plan.weeks.forEach((week, w) =>
    week.days.forEach((day, d) => {
      if (!day.rest && day.date <= limit) day.tasks.forEach((_, t) => valid.add(taskKey(w, d, t)));
    }),
  );
  const seen = new Set<string>();
  for (const id of asStringArray(ids)) {
    if (TASK_KEY_PATTERN.test(id) && valid.has(id)) seen.add(id);
  }
  return [...seen];
}

/** The first study day that still has an open task, and how many tasks are done. */
export function progressOf(plan: StudyPlan, completed: ReadonlySet<string>) {
  const numbers = dayNumbers(plan);
  let done = 0;
  let nextUp: NextUp | null = null;
  plan.weeks.forEach((week, w) =>
    week.days.forEach((day, d) => {
      if (day.rest) return;
      let open = false;
      day.tasks.forEach((_, t) => {
        if (completed.has(taskKey(w, d, t))) done += 1;
        else open = true;
      });
      if (open && !nextUp) nextUp = { number: numbers[w][d], date: day.date, focus: day.focus };
    }),
  );
  return { done, nextUp: nextUp as NextUp | null };
}

export function dayStates(plan: StudyPlan, completed: ReadonlySet<string>): DayState[] {
  return plan.weeks.flatMap((week, w) =>
    week.days.map((day, d): DayState => {
      if (day.rest || day.tasks.length === 0) return "rest";
      const finished = day.tasks.filter((_, t) => completed.has(taskKey(w, d, t))).length;
      return finished === day.tasks.length ? "done" : finished > 0 ? "partial" : "todo";
    }),
  );
}

export function summarize(row: SavedPlanRow): SavedPlanDetail | null {
  const plan = parsePlan(row.plan);
  if (!plan) return null;
  const completed = validCompleted(plan, row.completed);
  const totals = planTotals(plan);
  const { done, nextUp } = progressOf(plan, new Set(completed));
  return {
    id: row.id,
    title: row.title,
    summary: plan.summary,
    startDate: plan.startDate,
    endDate: totals.endDate,
    studyDays: totals.studyDays,
    taskCount: totals.taskCount,
    doneCount: done,
    totalMinutes: totals.minutes,
    dailyMinutes: plan.dailyMinutes,
    weekCount: plan.weeks.length,
    days: dayStates(plan, new Set(completed)),
    nextUp,
    addedToTasks: row.addedToTasksAt !== null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    plan,
    completed,
  };
}

export function toSummary(detail: SavedPlanDetail): SavedPlanSummary {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { plan, completed, ...summary } = detail;
  return summary;
}

/** One task per study day, the same shape the Tasks page already stores. */
export function tasksFromPlan(plan: StudyPlan) {
  const numbers = dayNumbers(plan);
  return plan.weeks.flatMap((week, w) =>
    week.days.flatMap((day, d) =>
      day.rest
        ? []
        : [
            {
              title: `Day ${numbers[w][d]}: ${day.focus}`.slice(0, 180),
              notes: day.tasks
                .map((task) => `• ${task.title} (${task.minutes} min)`)
                .join("\n")
                .slice(0, 2000),
              dueDate: day.date,
            },
          ],
    ),
  );
}

export type PlanStatus = "not-started" | "in-progress" | "completed";

export function statusOf(plan: Pick<SavedPlanSummary, "doneCount" | "taskCount">): PlanStatus {
  if (plan.taskCount > 0 && plan.doneCount >= plan.taskCount) return "completed";
  return plan.doneCount > 0 ? "in-progress" : "not-started";
}
