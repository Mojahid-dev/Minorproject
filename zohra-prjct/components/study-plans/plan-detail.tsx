"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CalendarPlus,
  Check,
  CheckCheck,
  Copy,
  Loader2,
  Lock,
  Moon,
  Pencil,
  RotateCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { statusOf, type SavedPlanDetail } from "@/lib/saved-study-plans";
import {
  dayNumbers,
  formatDate,
  formatMinutes,
  isDayLocked,
  planToText,
  taskKey,
  type StudyPlan,
} from "@/lib/study-plan";
import { localDateString } from "@/lib/task-utils";
import { cn } from "@/lib/utils";
import { KIND_STYLES, ProgressRing, StatusBadge } from "./plan-ui";
import { useSavedPlan } from "./use-saved-plans";

const short = { month: "short", day: "numeric", timeZone: "UTC" } as const;

function weekOf(plan: StudyPlan, date: string | undefined) {
  if (!date) return -1;
  return plan.weeks.findIndex((week) => week.days.some((day) => day.date === date));
}

export function PlanDetail({ planId }: { planId: string }) {
  const saved = useSavedPlan(planId);

  if (saved.status === "loading") return <DetailSkeleton />;

  if (saved.status === "missing" || saved.status === "error" || !saved.plan) {
    const missing = saved.status === "missing";
    return (
      <div className="gl gl-stage mx-auto max-w-xl pt-10">
        <section role={missing ? undefined : "alert"} className="gl-panel gl-enter flex flex-col items-center px-8 py-12 text-center">
          <span className="gl-chip mb-5 size-14 justify-center rounded-2xl p-0">
            <AlertCircle size={24} aria-hidden="true" />
          </span>
          <h1 className="text-2xl font-bold tracking-tight">{missing ? "This plan isn’t here" : "Couldn’t open this plan"}</h1>
          <p className="gl-soft mt-2 text-[15px]">
            {missing ? "It may have been deleted. Your other saved plans are still safe." : saved.error}
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-2.5">
            {!missing && (
              <button type="button" className="gl-btn gl-focus" onClick={saved.retry}>
                <RotateCw size={15} aria-hidden="true" /> Try again
              </button>
            )}
            <Link href="/study-plans" className="gl-btn gl-focus" data-silver="true">
              <ArrowLeft size={15} aria-hidden="true" /> Saved plans
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return <PlanBody key={saved.plan.id} detail={saved.plan} api={saved} />;
}

function DetailSkeleton() {
  return (
    <div className="gl gl-stage mx-auto w-full max-w-[1200px]" aria-busy="true" aria-label="Loading plan">
      <div className="gl-skel mb-6 h-10 w-40" />
      <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="gl-skel h-[520px]" />
        <div className="space-y-4">
          <div className="gl-skel h-48" />
          <div className="gl-skel h-12 max-w-md" />
          <div className="gl-skel h-64" />
        </div>
      </div>
    </div>
  );
}

type Api = ReturnType<typeof useSavedPlan>;

function PlanBody({ detail, api }: { detail: SavedPlanDetail; api: Api }) {
  const router = useRouter();
  const { plan } = detail;
  const [today] = useState(() => localDateString());
  const completed = new Set(detail.completed);
  const numbers = dayNumbers(plan);

  const [weekPick, setWeekPick] = useState<number | null>(null);
  const [flash, setFlash] = useState("");
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const flashTimer = useRef<number | undefined>(undefined);

  const status = statusOf(detail);
  const progress = detail.taskCount ? detail.doneCount / detail.taskCount : 0;
  const todayWeek = plan.weeks.findIndex((wk) => wk.days.some((day) => day.date === today));
  const startWeek = todayWeek >= 0 ? todayWeek : Math.max(0, weekOf(plan, detail.nextUp?.date));
  const activeWeek = Math.min(weekPick ?? startWeek, plan.weeks.length - 1);
  const week = plan.weeks[activeWeek];

  const weekStats = plan.weeks.map((wk, w) => {
    let total = 0;
    let finished = 0;
    wk.days.forEach((day, d) => {
      if (day.rest) return;
      day.tasks.forEach((_, t) => {
        total += 1;
        if (completed.has(taskKey(w, d, t))) finished += 1;
      });
    });
    return { total, finished };
  });

  function goTo(w: number, d: number) {
    setWeekPick(w);
    const id = `day-${w}-${d}`;
    setFlash(id);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(""), 1700);
    window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 90);
  }

  function goToNext() {
    if (!detail.nextUp) return;
    for (let w = 0; w < plan.weeks.length; w++) {
      const d = plan.weeks[w].days.findIndex((day) => day.date === detail.nextUp?.date);
      if (d >= 0) return goTo(w, d);
    }
  }

  async function addToTasks() {
    if (adding || detail.addedToTasks) return;
    setAdding(true);
    try {
      const count = await api.addToTasks();
      toast.success(`${count} study days added to your tasks`, {
        action: { label: "View tasks", onClick: () => router.push("/tasks") },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't add the tasks.");
    } finally {
      setAdding(false);
    }
  }

  async function copyPlan() {
    try {
      await navigator.clipboard.writeText(planToText(plan));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Your browser blocked copying.");
    }
  }

  async function deletePlan() {
    setDeleting(true);
    try {
      await api.remove();
      toast.success("Plan deleted");
      router.replace("/study-plans");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't delete this plan.");
      setDeleting(false);
    }
  }

  return (
    <div className="gl gl-stage mx-auto w-full min-w-0 max-w-[1200px] pb-16">
      <Link href="/study-plans" className="gl-btn gl-focus gl-enter mb-6" data-size="sm">
        <ArrowLeft size={15} aria-hidden="true" /> Saved plans
      </Link>

      <div className="grid items-start gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        {/* ---------- Command panel ---------- */}
        <aside className="gl-panel gl-enter p-6 lg:sticky lg:top-24" aria-label="Plan overview">
          <div className="flex items-center justify-between gap-3">
            <span className="gl-chip">
              <Bookmark size={13} aria-hidden="true" /> Saved plan
            </span>
            <StatusBadge status={status} />
          </div>

          <TitleEditor title={detail.title} onSave={api.rename} />
          {detail.summary && <p className="gl-soft mt-2 text-[14px] leading-relaxed">{detail.summary}</p>}

          <div className="mt-5 flex flex-wrap gap-1.5">
            <span className="gl-chip">{plan.weeks.flatMap((wk) => wk.days).length} days</span>
            <span className="gl-chip">{formatMinutes(detail.dailyMinutes)} a day</span>
            <span className="gl-chip">Ends {formatDate(detail.endDate, short)}</span>
          </div>

          <div className="mt-6 flex items-center gap-5">
            <ProgressRing value={progress} size={96} stroke={8} complete={status === "completed"} />
            <dl className="grid flex-1 gap-2.5 text-sm">
              <div>
                <dt className="gl-soft text-[12px]">Tasks done</dt>
                <dd className="text-xl font-bold tabular-nums tracking-tight">
                  {detail.doneCount}
                  <span className="gl-soft text-sm font-medium"> / {detail.taskCount}</span>
                </dd>
              </div>
              <div>
                <dt className="gl-soft text-[12px]">Study time</dt>
                <dd className="text-xl font-bold tabular-nums tracking-tight">{formatMinutes(detail.totalMinutes)}</dd>
              </div>
            </dl>
          </div>

          {detail.nextUp ? (
            <button
              type="button"
              onClick={goToNext}
              className="gl-silver gl-focus mt-6 flex w-full items-center gap-3 rounded-[20px] p-4 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-bold uppercase tracking-[0.12em] opacity-65">Up next</span>
                <span className="mt-0.5 block text-[15px] font-bold leading-snug">
                  Day {detail.nextUp.number} · {detail.nextUp.focus}
                </span>
                <span className="mt-0.5 block text-[12.5px] opacity-70">{formatDate(detail.nextUp.date)}</span>
              </span>
              <ArrowRight size={18} aria-hidden="true" className="shrink-0" />
            </button>
          ) : (
            <p className="mt-6 flex items-center gap-2 rounded-[20px] border border-emerald-400/40 bg-emerald-400/10 p-4 text-[14px] font-semibold text-(--gl-ok)">
              <CheckCheck size={18} aria-hidden="true" /> Plan complete. Well done!
            </p>
          )}

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void addToTasks()}
              disabled={adding || detail.addedToTasks}
              className="gl-btn gl-focus"
            >
              {adding ? (
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              ) : detail.addedToTasks ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <CalendarPlus size={16} aria-hidden="true" />
              )}
              {detail.addedToTasks ? "Added to your tasks" : adding ? "Adding…" : `Add ${detail.studyDays} days to Tasks`}
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => void copyPlan()} className="gl-btn gl-focus" data-size="sm">
                {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                {copied ? "Copied" : "Copy"}
              </button>
              <button type="button" onClick={() => setConfirmDelete(true)} className="gl-btn gl-focus" data-size="sm" data-danger="true">
                <Trash2 size={15} aria-hidden="true" /> Delete
              </button>
            </div>
          </div>

          {confirmDelete && (
            <div role="alertdialog" aria-label="Delete this plan?" className="gl-enter mt-4 rounded-[20px] border border-(--gl-line) bg-(--gl-fill-hover) p-4">
              <p className="text-sm font-bold">Delete this plan?</p>
              <p className="gl-soft mt-1 text-[13px]">Your progress goes with it. This can&apos;t be undone.</p>
              <div className="mt-3 flex gap-2">
                <button type="button" className="gl-btn gl-focus" data-size="sm" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                  Keep it
                </button>
                <button type="button" className="gl-btn gl-focus" data-size="sm" data-danger="true" onClick={() => void deletePlan()} disabled={deleting}>
                  {deleting ? "Deleting…" : "Delete plan"}
                </button>
              </div>
            </div>
          )}

          <p role="status" aria-live="polite" className="gl-soft mt-4 flex min-h-5 items-center gap-1.5 text-[12.5px]">
            {api.sync === "saving" && (
              <>
                <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Saving…
              </>
            )}
            {api.sync === "idle" && (
              <>
                <Check size={13} aria-hidden="true" /> Progress saves automatically
              </>
            )}
            {api.sync === "error" && (
              <>
                <span className="text-(--gl-warn)">Couldn&apos;t save your last change.</span>
                <button type="button" className="gl-focus rounded underline underline-offset-2" onClick={api.retrySync}>
                  Retry
                </button>
              </>
            )}
          </p>
        </aside>

        {/* ---------- Schedule ---------- */}
        <div className="min-w-0 space-y-6">
          <DayRibbon
            plan={plan}
            completed={completed}
            today={today}
            activeFlash={flash}
            onPick={goTo}
          />

          {plan.weeks.length > 1 && (
            <div role="tablist" aria-label="Weeks" className="gl-seg gl-enter">
              {plan.weeks.map((wk, i) => (
                <button
                  key={i}
                  type="button"
                  role="tab"
                  aria-selected={i === activeWeek}
                  onClick={() => setWeekPick(i)}
                  className="gl-focus"
                >
                  Week {i + 1}
                  <em>
                    {weekStats[i].finished}/{weekStats[i].total}
                  </em>
                </button>
              ))}
            </div>
          )}

          <section key={activeWeek} className="gl-enter space-y-4" aria-label={`Week ${activeWeek + 1}`}>
            <div className="px-1">
              <h2 className="text-xl font-bold tracking-tight">
                {plan.weeks.length > 1 ? `Week ${activeWeek + 1}` : "Your schedule"}
                {week.phase && <span className="gl-soft font-semibold"> · {week.phase}</span>}
              </h2>
              {week.goal && <p className="gl-soft mt-1 text-[14px]">{week.goal}</p>}
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              {week.days.map((day, d) => {
                if (day.rest) {
                  return (
                    <article
                      key={day.date}
                      id={`day-${activeWeek}-${d}`}
                      className="gl-panel gl-day flex items-center gap-4 border-dashed p-5"
                      style={{ background: "transparent", boxShadow: "none" }}
                    >
                      <Moon size={20} aria-hidden="true" className="gl-soft" />
                      <div>
                        <p className="text-[15px] font-bold">Rest day</p>
                        <p className="gl-soft text-[13px]">{formatDate(day.date)} · recharge and sleep well</p>
                      </div>
                    </article>
                  );
                }
                const keys = day.tasks.map((_, t) => taskKey(activeWeek, d, t));
                const finished = keys.filter((key) => completed.has(key)).length;
                const complete = finished === keys.length;
                const isToday = day.date === today;
                const locked = isDayLocked(day.date, today);
                const behind = day.date < today && !complete;
                const minutes = day.tasks.reduce((sum, task) => sum + task.minutes, 0);
                const id = `day-${activeWeek}-${d}`;
                return (
                  <article
                    key={day.date}
                    id={id}
                    className="gl-panel gl-day p-4 sm:p-5"
                    data-today={isToday}
                    data-locked={locked}
                    data-complete={complete}
                    data-flash={flash === id}
                  >
                    <header className="flex items-start gap-3.5">
                      <div className="gl-date" aria-hidden="true">
                        <span>{formatDate(day.date, { weekday: "short", timeZone: "UTC" })}</span>
                        <b>{formatDate(day.date, { day: "numeric", timeZone: "UTC" })}</b>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="gl-soft flex flex-wrap items-center gap-1.5 text-[12.5px] font-semibold">
                          Day {numbers[activeWeek][d]}
                          {isToday && <span className="gl-silver rounded-full px-2 py-0.5 text-[10.5px] font-bold tracking-wide">TODAY</span>}
                          {locked && (
                            <span className="gl-chip !gap-1 !px-2 !py-0.5 !text-[10.5px] font-bold tracking-wide">
                              <Lock size={10} aria-hidden="true" /> OPENS {formatDate(day.date, short).toUpperCase()}
                            </span>
                          )}
                          {behind && <span className="rounded-full border border-(--gl-warn)/50 px-2 py-0.5 text-[10.5px] font-bold tracking-wide text-(--gl-warn)">CATCH UP</span>}
                        </p>
                        <h3 className="mt-0.5 text-[16.5px] font-bold leading-snug tracking-tight text-balance">{day.focus}</h3>
                        <p className="gl-soft mt-0.5 text-[12.5px] tabular-nums">
                          {formatMinutes(minutes)} · {finished}/{keys.length} done
                        </p>
                      </div>
                    </header>

                    <ul className="mt-3 flex flex-col gap-0.5 border-t border-(--gl-line) pt-2">
                      {day.tasks.map((task, t) => {
                        const key = keys[t];
                        const on = completed.has(key);
                        const kind = KIND_STYLES[task.kind];
                        return (
                          <li key={key}>
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={on}
                              aria-disabled={locked}
                              data-locked={locked}
                              title={locked ? `Unlocks on ${formatDate(day.date)}` : undefined}
                              onClick={locked ? undefined : () => api.toggleTasks([key], !on)}
                              className="gl-task gl-focus"
                            >
                              <span className="gl-check" aria-hidden="true">
                                {locked ? <Lock size={11} strokeWidth={2.5} /> : <Check size={13} strokeWidth={3} />}
                              </span>
                              <span className="gl-task-title min-w-0 flex-1 text-[14px] leading-snug">{task.title}</span>
                              <span className="flex shrink-0 items-center gap-2">
                                <span className={cn("hidden rounded-full px-2.5 py-0.5 text-[11px] font-semibold sm:inline", kind.chip)}>
                                  {kind.label}
                                </span>
                                <span className="gl-soft w-9 text-right text-[12px] tabular-nums">{task.minutes}m</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>

                    <button
                      type="button"
                      onClick={() => api.toggleTasks(keys, !complete)}
                      disabled={locked}
                      className="gl-btn gl-focus mt-3 w-full"
                      data-size="sm"
                    >
                      {locked ? <Lock size={14} aria-hidden="true" /> : <CheckCheck size={15} aria-hidden="true" />}
                      {locked
                        ? `Unlocks ${formatDate(day.date, short)}`
                        : complete
                          ? "Mark day as not done"
                          : "Mark whole day done"}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>

          {plan.tips.length > 0 && (
            <section className="gl-panel gl-enter p-5 sm:p-6" aria-label="Tips">
              <h2 className="text-lg font-bold tracking-tight">Make it stick</h2>
              <ol className="mt-4 space-y-3">
                {plan.tips.map((tip, i) => (
                  <li key={i} className="flex gap-3.5 text-[14px] leading-relaxed">
                    <span className="gl-chip size-6 shrink-0 justify-center p-0 text-[12px] font-bold">{i + 1}</span>
                    {tip}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/** The whole plan as a ribbon of days: tap one to jump straight to it. */
function DayRibbon({
  plan,
  completed,
  today,
  activeFlash,
  onPick,
}: {
  plan: StudyPlan;
  completed: ReadonlySet<string>;
  today: string;
  activeFlash: string;
  onPick: (week: number, day: number) => void;
}) {
  return (
    <section className="gl-panel gl-enter p-5" aria-label="Plan at a glance" style={{ animationDelay: "60ms" }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold tracking-tight">Plan at a glance</h2>
        <ul className="gl-soft flex flex-wrap gap-x-4 gap-y-1 text-[12px]" aria-hidden="true">
          <li className="flex items-center gap-1.5"><i className="gl-cell !size-3.5 !rounded-[5px]" data-s="done" /> Done</li>
          <li className="flex items-center gap-1.5"><i className="gl-cell !size-3.5 !rounded-[5px]" data-s="partial" /> Partly</li>
          <li className="flex items-center gap-1.5"><i className="gl-cell !size-3.5 !rounded-[5px]" data-s="todo" /> To do</li>
          <li className="flex items-center gap-1.5"><i className="gl-cell !size-3.5 !rounded-[5px]" data-behind="true" /> Behind</li>
        </ul>
      </div>
      <div className="mt-4 space-y-2 overflow-x-auto pb-1">
        {plan.weeks.map((week, w) => (
          <div key={w} className="flex items-center gap-3">
            <span className="gl-soft w-7 shrink-0 text-[11.5px] font-bold tracking-wide">W{w + 1}</span>
            <div className="flex gap-1.5">
              {week.days.map((day, d) => {
                const keys = day.tasks.map((_, t) => taskKey(w, d, t));
                const finished = keys.filter((key) => completed.has(key)).length;
                const state = day.rest ? "rest" : finished === keys.length ? "done" : finished > 0 ? "partial" : "todo";
                const label = `${formatDate(day.date)}${day.rest ? ", rest day" : `, ${finished} of ${keys.length} tasks done`}`;
                return (
                  <button
                    key={day.date}
                    type="button"
                    className="gl-cell gl-focus"
                    data-s={state}
                    data-today={day.date === today}
                    data-behind={!day.rest && day.date < today && state !== "done"}
                    data-on={activeFlash === `day-${w}-${d}`}
                    title={label}
                    aria-label={label}
                    onClick={() => onPick(w, d)}
                  >
                    {state === "done" ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : formatDate(day.date, { day: "numeric", timeZone: "UTC" })}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function TitleEditor({ title, onSave }: { title: string; onSave: (title: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);

  async function commit() {
    setEditing(false);
    try {
      await onSave(draft);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't rename this plan.");
    }
  }

  if (editing) {
    return (
      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void commit();
        }}
      >
        <label className="sr-only" htmlFor="plan-title">
          Plan name
        </label>
        <input
          id="plan-title"
          autoFocus
          value={draft}
          maxLength={100}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setDraft(title);
              setEditing(false);
            }
          }}
          className="gl-input !min-h-12 !rounded-2xl !pl-4 text-xl font-bold tracking-tight"
        />
      </form>
    );
  }

  return (
    <div className="mt-4 flex items-start gap-2">
      <h1 className="min-w-0 flex-1 text-[26px] font-bold leading-[1.12] tracking-tight text-balance">{title}</h1>
      <button
        type="button"
        aria-label="Rename plan"
        title="Rename plan"
        onClick={() => {
          setDraft(title);
          setEditing(true);
        }}
        className="gl-btn gl-focus -mr-1.5 shrink-0"
        data-size="icon"
      >
        <Pencil size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
