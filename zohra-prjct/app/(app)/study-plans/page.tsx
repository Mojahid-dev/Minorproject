"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Bookmark, Check, Clock3, Search, Trash2 } from "lucide-react";
import { planTotals } from "@/lib/study-plan";

type Saved = {
  id: string;
  title: string;
  planData: any;
  completedTasks: string[];
  createdAt: string;
  updatedAt: string;
};

export default function SavedStudyPlansPage() {
  const [plans, setPlans] = useState<Saved[]>([]);
  const [filter, setFilter] = useState<"all" | "progress" | "completed">("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    try {
      const response = await fetch("/api/saved-study-plans", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load saved plans.");
      setPlans(data.plans ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load saved plans.");
    } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  async function remove(id: string) {
    if (!window.confirm("Remove this saved study plan?")) return;
    const response = await fetch(`/api/saved-study-plans/${id}`, { method: "DELETE" });
    if (response.ok) setPlans((current) => current.filter((plan) => plan.id !== id));
    else setError("Could not remove this plan. Please try again.");
  }

  const visible = useMemo(() => plans.filter((item) => {
    const total = planTotals(item.planData);
    const done = item.completedTasks?.length ?? 0;
    const complete = total.taskCount > 0 && done >= total.taskCount;
    const matches = item.title.toLowerCase().includes(query.toLowerCase());
    return matches && (filter === "all" || (filter === "completed" ? complete : !complete));
  }), [plans, filter, query]);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      <Link href="/ai" className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft size={16}/> Back to Zohra AI</Link>
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Your workspace</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">Saved study plans</h1>
          <p className="mt-1 text-sm text-muted-foreground">{plans.length} plan{plans.length === 1 ? "" : "s"} saved to your account</p>
        </div>
        <label className="flex h-11 w-full items-center gap-2 rounded-xl border border-border bg-card/70 px-3 sm:max-w-xs">
          <Search size={16} className="text-muted-foreground"/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search plans" className="w-full bg-transparent text-sm outline-none"/>
        </label>
      </header>

      <div className="mt-7 flex flex-wrap gap-2" role="tablist" aria-label="Filter saved plans">
        {([["all","All"],["progress","In progress"],["completed","Completed"]] as const).map(([id,label]) => (
          <button key={id} type="button" onClick={() => setFilter(id)} aria-selected={filter === id} className={`rounded-full border px-4 py-2 text-sm font-medium transition ${filter === id ? "border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900" : "border-border bg-card/60 text-muted-foreground hover:text-foreground"}`}>{label}</button>
        ))}
      </div>

      {error && <p role="alert" className="mt-5 text-sm text-destructive">{error}</p>}
      {loading ? <p className="py-16 text-center text-sm text-muted-foreground">Loading your saved plans…</p> :
        visible.length ? <div className="mt-6 grid gap-4 md:grid-cols-2">
          {visible.map((item) => {
            const total = planTotals(item.planData);
            const done = Math.min(item.completedTasks?.length ?? 0, total.taskCount);
            const pct = total.taskCount ? Math.round(done / total.taskCount * 100) : 0;
            const complete = pct === 100;
            return <article key={item.id} className="rounded-3xl border border-white/70 bg-white/55 p-5 shadow-[0_12px_36px_-28px_rgba(0,0,0,.35)] backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.045]">
              <div className="flex items-start justify-between gap-3">
                <span className="rounded-full border border-border bg-muted/50 px-3 py-1 text-xs font-medium text-muted-foreground">{complete ? "Completed" : `${pct}% complete`}</span>
                <button type="button" onClick={() => void remove(item.id)} aria-label={`Delete ${item.title}`} className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"><Trash2 size={16}/></button>
              </div>
              <h2 className="mt-4 text-lg font-semibold tracking-tight text-foreground">{item.title}</h2>
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{item.planData.summary}</p>
              <div className="mt-4 flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><Clock3 size={14}/>{item.planData.dailyMinutes} min/day</span>
                <span>{total.studyDays} study days</span><span>{done}/{total.taskCount} tasks</span>
              </div>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-white/10"><div className="h-full rounded-full bg-neutral-900 transition-[width] dark:bg-white" style={{width:`${pct}%`}}/></div>
              <Link href={`/study-plans/${item.id}`} className="mt-5 flex min-h-11 items-center justify-between rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200">Open plan <ArrowRight size={16}/></Link>
            </article>;
          })}
        </div> : <div className="mt-8 rounded-3xl border border-dashed border-border px-6 py-16 text-center">
          <Bookmark size={24} className="mx-auto text-muted-foreground"/>
          <h2 className="mt-4 text-lg font-semibold text-foreground">{query ? "No matching plans" : "No saved plans yet"}</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Save a generated study plan and it will be available here across your devices.</p>
          <Link href="/ai" className="mt-5 inline-flex min-h-10 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white dark:bg-white dark:text-neutral-900">Create a study plan</Link>
        </div>}
    </main>
  );
}
