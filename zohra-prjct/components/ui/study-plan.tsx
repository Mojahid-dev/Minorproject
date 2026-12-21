"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, BookmarkCheck, CalendarPlus, Check, Copy, Loader2, Moon } from "lucide-react";

import {
  formatDate,
  formatMinutes,
  planToText,
  planTotals,
  type PlanTask,
  type StudyPlan,
  type TaskKind,
} from "@/lib/study-plan";
import { cn } from "@/lib/utils";


const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--fc-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent";

const KINDS: Record<TaskKind, { label: string; tone: "easy" | "hard" | "good" | "again" }> = {
  learn: { label: "Learn", tone: "easy" },
  practice: { label: "Practice", tone: "hard" },
  revise: { label: "Revise", tone: "good" },
  test: { label: "Test", tone: "again" },
};

function hashOf(plan: StudyPlan) {
  const text = JSON.stringify(plan);
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

function localToday() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function readStore<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode or full storage: progress just won't be remembered */
  }
}

function ProgressSegments({ value, done, total }: { value: number; done: number; total: number }) {
  const count = Math.min(Math.max(total, 1), 54);
  return (
    <div className="sp-progress-block" role="group" aria-label={`${done} of ${total} tasks completed`}>
      <div className="sp-progress-label"><strong>{Math.round(value * 100)}%</strong><span>{done} / {total} tasks</span></div>
      <div className="sp-progress-segments" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => <i key={index} data-done={index < done} />)}
      </div>
      <span className="sp-progress-caption">Study progress</span>
    </div>
  );
}

type AddState = "idle" | "loading" | "done" | "error";

/** Re-mounts when the plan changes, so progress always belongs to the plan on screen. */
export function StudyPlanView({
  plan,
  savedPlanId,
  initialDone,
}: {
  plan: StudyPlan;
  savedPlanId?: string;
  initialDone?: string[];
}) {
  return <PlanBody key={`${savedPlanId ?? hashOf(plan)}:${hashOf(plan)}`} plan={plan} savedPlanId={savedPlanId} initialDone={initialDone} />;
}

function PlanBody({
  plan,
  savedPlanId,
  initialDone,
}: {
  plan: StudyPlan;
  savedPlanId?: string;
  initialDone?: string[];
}) {
  const key = hashOf(plan);
  const savedId = savedPlanId ?? key;
  const [dbId, setDbId] = useState<string | null>(savedPlanId ?? null);
  const [isSaved, setIsSaved] = useState(Boolean(savedPlanId));
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (savedPlanId) return;
    let active = true;
    fetch("/api/saved-study-plans", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        const match = data?.plans?.find((item: { sourceKey?: string; id?: string }) => item.sourceKey === savedId);
        if (active && match?.id) { setDbId(match.id); setIsSaved(true); }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [savedId, savedPlanId]);
  const totals = planTotals(plan);
  // This view only ever renders in the browser (never in server HTML), so reading
  // localStorage in the initial state is safe and avoids an extra render.
  const [done, setDone] = useState<Set<string>>(
    () => new Set(initialDone ?? readStore<string[]>(`zohra-plan:${key}`, [])),
  );
  const [today] = useState(localToday);
  const [weekIndex, setWeekIndex] = useState(() => {
    const current = plan.weeks.findIndex(
      (wk) => wk.days[0].date <= today && today <= wk.days[wk.days.length - 1].date,
    );
    return Math.max(0, current);
  });
  const [addState, setAddState] = useState<AddState>(() =>
    readStore<boolean>(`zohra-plan-added:${key}`, false) ? "done" : "idle",
  );
  const [addMessage, setAddMessage] = useState("");
  const [copied, setCopied] = useState(false);

  function toggle(id: string) {
    const next = new Set(done);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setDone(next);
    writeStore(`zohra-plan:${key}`, [...next]);
    if (dbId) {
      void fetch(`/api/saved-study-plans/${dbId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completedTasks: [...next] }),
      }).then((response) => {
        if (!response.ok) setSaveError("Progress could not sync. Please try again.");
      }).catch(() => setSaveError("Progress could not sync. Please try again."));
    }
  }

  // Numbering: id "<week>.<day>.<task>", study-day number skips rest days.
  let studyNumber = 0;
  const dayNumbers = plan.weeks.map((wk) =>
    wk.days.map((day) => (day.rest ? 0 : ++studyNumber)),
  );

  const weekStats = plan.weeks.map((week, w) => {
    let total = 0;
    let finished = 0;
    week.days.forEach((day, d) =>
      day.tasks.forEach((_, t) => {
        total += 1;
        if (done.has(`${w}.${d}.${t}`)) finished += 1;
      }),
    );
    return { total, finished };
  });

  const doneCount = weekStats.reduce((sum, week) => sum + week.finished, 0);
  const progress = totals.taskCount ? doneCount / totals.taskCount : 0;
  const week = plan.weeks[Math.min(weekIndex, plan.weeks.length - 1)];
  const w = plan.weeks.indexOf(week);

  let nextUp: { day: StudyPlan["weeks"][number]["days"][number]; number: number } | null = null;
  outer: for (let wi = 0; wi < plan.weeks.length; wi++)
    for (let di = 0; di < plan.weeks[wi].days.length; di++) {
      const day = plan.weeks[wi].days[di];
      if (day.rest) continue;
      if (day.tasks.some((_, t) => !done.has(`${wi}.${di}.${t}`))) {
        nextUp = { day, number: dayNumbers[wi][di] };
        break outer;
      }
    }

  async function handleSavePlan() {
    if (saveBusy) return;
    setSaveBusy(true);
    setSaveError("");
    try {
      const response = await fetch("/api/saved-study-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceKey: key, plan, completedTasks: [...done] }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save this plan.");
      setDbId(data.plan.id);
      setIsSaved(true);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to save this plan.");
    } finally {
      setSaveBusy(false);
    }
  }

  async function addToTasks() {
    if (addState === "loading" || addState === "done") return;
    setAddState("loading");
    setAddMessage("");
    try {
      const tasks = plan.weeks.flatMap((wk, wi) =>
        wk.days.flatMap((day, di) =>
          day.rest
            ? []
            : [
                {
                  title: `Day ${dayNumbers[wi][di]}: ${day.focus}`.slice(0, 180),
                  notes: day.tasks
                    .map((task) => `• ${task.title} (${task.minutes} min)`)
                    .join("\n")
                    .slice(0, 2000),
                  dueDate: day.date,
                },
              ],
        ),
      );
      const response = await fetch("/api/ai/study-plan/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Could not add the tasks.");
      writeStore(`zohra-plan-added:${key}`, true);
      setAddMessage(`${data.count} tasks added`);
      setAddState("done");
    } catch (error) {
      setAddMessage(error instanceof Error ? error.message : "Could not add the tasks.");
      setAddState("error");
    }
  }

  async function copyPlan() {
    try {
      await navigator.clipboard.writeText(planToText(plan));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  }

  const chips = [
    `${totals.calendarDays} days`,
    `${formatMinutes(plan.dailyMinutes)} a day`,
    `Ends ${formatDate(totals.endDate, { month: "short", day: "numeric", timeZone: "UTC" })}`,
  ];

  return (
    <div className="fc sp">
      {/* ---------- Hero ---------- */}
      <section className="sp-hero" aria-label="Plan overview">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="fc-tag">Study plan</span>
              <Link href="/study-plans" className="sp-saved-link">Saved plans</Link>
            </div>
            <h3 className="sp-title">{plan.title}</h3>
            {plan.summary && <p className="sp-summary">{plan.summary}</p>}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {chips.map((chip) => (
                <span key={chip} className="sp-chip">
                  {chip}
                </span>
              ))}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <Link href="/study-plans" className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Saved plans</Link>
            <button type="button" onClick={handleSavePlan} disabled={saveBusy} className="sp-save-button" data-saved={isSaved} aria-pressed={isSaved}>
              {isSaved ? <BookmarkCheck size={16} aria-hidden="true" /> : <Bookmark size={16} aria-hidden="true" />}
              {saveBusy ? "Saving…" : isSaved ? "Saved" : "Save plan"}
            </button>
            <ProgressSegments value={progress} done={doneCount} total={totals.taskCount} />
          </div>
        </div>

        {saveError && <p className="text-xs text-destructive" role="status">{saveError}</p>}

        <div className="sp-stats">
          <div>
            <b>{totals.studyDays}</b>
            <span>study days</span>
          </div>
          <div>
            <b>{formatMinutes(totals.minutes)}</b>
            <span>total time</span>
          </div>
          <div>
            <b>
              {doneCount}
              <i>/{totals.taskCount}</i>
            </b>
            <span>tasks done</span>
          </div>
        </div>

        {nextUp ? (
          <p className="sp-next">
            <span>Up next</span>
            Day {nextUp.number} · {formatDate(nextUp.day.date)} — {nextUp.day.focus}
          </p>
        ) : (
          <p className="sp-next" data-complete="true">
            <Check size={15} aria-hidden="true" /> Plan complete. Well done!
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={addToTasks}
            disabled={addState === "loading" || addState === "done"}
            className={cn("fc-action", focusRing)}
            data-done={addState === "done"}
          >
            {addState === "loading" ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : addState === "done" ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <CalendarPlus size={16} aria-hidden="true" />
            )}
            {addState === "done"
              ? "Added to your tasks"
              : addState === "loading"
                ? "Adding…"
                : `Add ${totals.studyDays} days to Tasks`}
          </button>
          <button
            type="button"
            data-quiet="true"
            onClick={copyPlan}
            className={cn("fc-action", focusRing)}
          >
            {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
            {copied ? "Copied" : "Copy plan"}
          </button>
        </div>
        <p className="sp-note" role="status" aria-live="polite" data-error={addState === "error"}>
          {addState === "error" ? addMessage : addState === "done" ? addMessage : ""}
        </p>
      </section>

      {/* ---------- Week selector ---------- */}
      {plan.weeks.length > 1 && (
        <div className="sp-weeks" role="tablist" aria-label="Weeks">
          {plan.weeks.map((wk, i) => {
            const stat = weekStats[i];
            const pct = stat.total ? (stat.finished / stat.total) * 100 : 0;
            return (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={i === w}
                data-on={i === w}
                onClick={() => setWeekIndex(i)}
                className={cn("sp-week", focusRing)}
              >
                <span className="sp-week-name">Week {i + 1}</span>
                <span className="sp-week-sub">{wk.phase || formatDate(wk.days[0].date, { month: "short", day: "numeric", timeZone: "UTC" })}</span>
                <span className="sp-week-bar" aria-hidden="true">
                  <i style={{ width: `${pct}%` }} />
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* ---------- Week ---------- */}
      <div key={w} className="fc-enter" role="tabpanel">
        <div className="sp-week-head">
          <div className="min-w-0">
            <p className="fc-title truncate">
              {plan.weeks.length > 1 ? `Week ${w + 1}` : "Your schedule"}
              {week.phase ? ` · ${week.phase}` : ""}
            </p>
            {week.goal && <p className="fc-sub mt-0.5">{week.goal}</p>}
          </div>
          <div className="sp-legend" aria-hidden="true">
            {(Object.keys(KINDS) as TaskKind[]).map((kind) => (
              <span key={kind}>
                <i style={{ background: `var(--fc-${KINDS[kind].tone}-ink)` }} />
                {KINDS[kind].label}
              </span>
            ))}
          </div>
        </div>

        <div className="sp-grid">
          {week.days.map((day, d) => {
            if (day.rest) {
              return (
                <article key={day.date} className="sp-rest">
                  <Moon size={16} aria-hidden="true" />
                  <div>
                    <p>Rest day</p>
                    <span>{formatDate(day.date)} · recharge and sleep well</span>
                  </div>
                </article>
              );
            }
            const finished = day.tasks.filter((_, t) => done.has(`${w}.${d}.${t}`)).length;
            const complete = finished === day.tasks.length;
            const isToday = today === day.date;
            const minutes = day.tasks.reduce((sum, task) => sum + task.minutes, 0);
            const weekday = formatDate(day.date, { weekday: "short", timeZone: "UTC" });
            const dayOfMonth = formatDate(day.date, { day: "numeric", timeZone: "UTC" });
            return (
              <article key={day.date} className="sp-day" data-today={isToday} data-complete={complete}>
                <header>
                  <div className="sp-date" aria-hidden="true">
                    <span>{weekday}</span>
                    <b>{dayOfMonth}</b>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="sp-day-label">
                      Day {dayNumbers[w][d]}
                      {isToday && <em>Today</em>}
                    </p>
                    <h4>{day.focus}</h4>
                    <p className="sp-day-meta">
                      {formatMinutes(minutes)} · {finished}/{day.tasks.length} done
                    </p>
                  </div>
                  <span className="sp-badge" aria-hidden="true" data-on={complete}>
                    <Check size={14} />
                  </span>
                </header>
                <ul>
                  {day.tasks.map((task, t) => (
                    <TaskRow
                      key={t}
                      task={task}
                      checked={done.has(`${w}.${d}.${t}`)}
                      onToggle={() => toggle(`${w}.${d}.${t}`)}
                    />
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </div>

      {/* ---------- Tips ---------- */}
      {plan.tips.length > 0 && (
        <section className="sp-tips" aria-label="Tips">
          <p className="fc-title">Make it stick</p>
          <ol>
            {plan.tips.map((tip, i) => (
              <li key={i}>
                <span>{i + 1}</span>
                {tip}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function TaskRow({
  task,
  checked,
  onToggle,
}: {
  task: PlanTask;
  checked: boolean;
  onToggle: () => void;
}) {
  const kind = KINDS[task.kind];
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={onToggle}
        className={cn("sp-task", focusRing)}
        data-checked={checked}
      >
        <span className="sp-check" aria-hidden="true">
          <Check size={13} strokeWidth={3} />
        </span>
        <span className="sp-task-title">{task.title}</span>
        <span className="sp-task-meta">
          <span className="sp-kind" data-tone={kind.tone}>
            {kind.label}
          </span>
          <span className="sp-min">{task.minutes}m</span>
        </span>
      </button>
    </li>
  );
}
