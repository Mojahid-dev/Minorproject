"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertCircle, Bookmark, ChevronDown, RotateCw, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { localDateString } from "@/lib/task-utils";
import { statusOf, type PlanStatus, type SavedPlanSummary } from "@/lib/saved-study-plans";
import { PlanCard } from "./plan-card";
import { useSavedPlans } from "./use-saved-plans";

type Filter = "all" | PlanStatus;
type Sort = "recent" | "progress" | "ending";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "in-progress", label: "In progress" },
  { id: "not-started", label: "Not started" },
  { id: "completed", label: "Completed" },
];

function sortPlans(plans: SavedPlanSummary[], sort: Sort) {
  const list = [...plans];
  if (sort === "progress")
    list.sort((a, b) => b.doneCount / Math.max(1, b.taskCount) - a.doneCount / Math.max(1, a.taskCount));
  else if (sort === "ending") list.sort((a, b) => a.endDate.localeCompare(b.endDate));
  else list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return list;
}

export function PlansLibrary() {
  const { plans, limit, isLoading, error, retry, remove } = useSavedPlans();
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [query, setQuery] = useState("");
  const [today] = useState(() => localDateString());

  const counts = useMemo(() => {
    const result: Record<Filter, number> = { all: plans.length, "not-started": 0, "in-progress": 0, completed: 0 };
    for (const plan of plans) result[statusOf(plan)] += 1;
    return result;
  }, [plans]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = plans.filter(
      (plan) =>
        (filter === "all" || statusOf(plan) === filter) &&
        (!needle || `${plan.title} ${plan.summary}`.toLowerCase().includes(needle)),
    );
    return sortPlans(filtered, sort);
  }, [plans, filter, query, sort]);

  async function handleDelete(id: string) {
    await remove(id);
    toast.success("Plan deleted");
  }

  return (
    <div className="gl gl-stage mx-auto w-full min-w-0 max-w-[1200px] space-y-7 pb-14">
      <header className="gl-enter flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="gl-chip mb-3 w-fit">
            <Bookmark size={13} aria-hidden="true" /> Library
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-[40px] sm:leading-[1.05]">Saved plans</h1>
          <p className="gl-soft mt-2 max-w-[52ch] text-[15px] leading-relaxed">
            Every study plan you keep from Zohra AI lives here, with your progress saved as you tick things off.
          </p>
        </div>
        <Link href="/zohra-ai" className="gl-btn gl-focus w-fit" data-silver="true">
          <Sparkles size={16} aria-hidden="true" /> New plan with Zohra AI
        </Link>
      </header>

      {error && (
        <div role="alert" className="gl-panel flex flex-wrap items-center gap-3 p-4 text-sm">
          <AlertCircle size={18} aria-hidden="true" className="shrink-0 text-(--gl-warn)" />
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" className="gl-btn gl-focus" data-size="sm" onClick={retry}>
            <RotateCw size={14} aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {isLoading ? (
        <div aria-busy="true" aria-label="Loading saved plans" className="space-y-5">
          <div className="gl-skel h-12 max-w-md" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((item) => (
              <div key={item} className="gl-skel h-[318px]" />
            ))}
          </div>
        </div>
      ) : plans.length === 0 ? (
        !error && <EmptyState />
      ) : (
        <>
          <div className="gl-enter flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between" style={{ animationDelay: "60ms" }}>
            <div role="tablist" aria-label="Filter plans" className="gl-seg">
              {FILTERS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  onClick={() => setFilter(id)}
                  className="gl-focus"
                >
                  {label}
                  <em>{counts[id]}</em>
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="relative block sm:w-64">
                <span className="sr-only">Search saved plans</span>
                <Search size={17} aria-hidden="true" className="gl-soft pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search plans"
                  className="gl-input"
                />
              </label>
              <label className="relative block sm:w-52">
                <span className="sr-only">Sort plans</span>
                <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="gl-input gl-select">
                  <option value="recent">Recently saved</option>
                  <option value="progress">Most progress</option>
                  <option value="ending">Ending soonest</option>
                </select>
                <ChevronDown size={16} aria-hidden="true" className="gl-soft pointer-events-none absolute right-4 top-1/2 -translate-y-1/2" />
              </label>
            </div>
          </div>

          {visible.length === 0 ? (
            <div className="gl-panel gl-enter p-10 text-center">
              <p className="text-lg font-bold">No plans match</p>
              <p className="gl-soft mt-1 text-sm">Try a different filter or search word.</p>
              <button
                type="button"
                className="gl-btn gl-focus mt-5"
                data-size="sm"
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map((plan, index) => (
                <PlanCard key={plan.id} plan={plan} today={today} index={index} onDelete={handleDelete} />
              ))}
            </div>
          )}

          {plans.length >= limit - 5 && (
            <p className="gl-soft text-center text-[13px]">
              {plans.length} of {limit} saved plans used.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <section className="gl-panel gl-enter mx-auto flex max-w-xl flex-col items-center px-6 py-14 text-center sm:px-10">
      <span className="gl-silver mb-6 grid size-20 place-items-center rounded-[26px]">
        <Bookmark size={32} strokeWidth={1.8} aria-hidden="true" />
      </span>
      <h2 className="text-2xl font-bold tracking-tight">Nothing saved yet</h2>
      <p className="gl-soft mt-2 max-w-[42ch] text-[15px] leading-relaxed">
        Ask Zohra AI for a study plan, then press <b className="gl-ink">Save plan</b> on it. It will wait for you here, tick marks and all.
      </p>
      <Link href="/zohra-ai" className="gl-btn gl-focus mt-7" data-silver="true">
        <Sparkles size={16} aria-hidden="true" /> Make a study plan
      </Link>
    </section>
  );
}
