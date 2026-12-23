"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarDays, Clock, Ellipsis, ExternalLink, Trash2 } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { statusOf, type SavedPlanSummary } from "@/lib/saved-study-plans";
import { formatDate, formatMinutes } from "@/lib/study-plan";
import { cn } from "@/lib/utils";
import { DayStrip, ProgressRing, StatusBadge, savedAgo } from "./plan-ui";

const short = { month: "short", day: "numeric", timeZone: "UTC" } as const;

export function PlanCard({
  plan,
  today,
  index,
  onDelete,
}: {
  plan: SavedPlanSummary;
  today: string;
  index: number;
  onDelete: (id: string) => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);

  const status = statusOf(plan);
  const progress = plan.taskCount ? plan.doneCount / plan.taskCount : 0;
  const upcoming = plan.startDate > today && status === "not-started";
  const ended = plan.endDate < today && status !== "completed";

  let footer: React.ReactNode;
  if (status === "completed") {
    footer = <span className="font-semibold text-(--gl-ok)">Plan complete. Well done!</span>;
  } else if (upcoming) {
    footer = (
      <>
        <b className="gl-ink">Starts {formatDate(plan.startDate, short)}</b>
        <span className="gl-soft"> · {plan.nextUp?.focus}</span>
      </>
    );
  } else if (plan.nextUp) {
    footer = (
      <>
        <b className="gl-ink">Up next · Day {plan.nextUp.number}</b>
        <span className="gl-soft"> · {plan.nextUp.focus}</span>
      </>
    );
  }

  async function confirmDelete() {
    setDeleting(true);
    setFailed(false);
    try {
      await onDelete(plan.id);
    } catch {
      setFailed(true);
      setDeleting(false);
    }
  }

  return (
    <article
      className="gl-panel gl-enter flex min-h-[318px] flex-col p-5"
      data-interactive="true"
      style={{ animationDelay: `${Math.min(index, 8) * 55}ms` }}
    >
      <div className="flex items-start justify-between gap-3">
        <StatusBadge status={status} />
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Options for ${plan.title}`}
            className="gl-btn gl-focus relative z-10 -mr-1.5 -mt-1.5"
            data-size="icon"
          >
            <Ellipsis size={18} aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuItem render={<Link href={`/study-plans/${plan.id}`} />}>
              <ExternalLink aria-hidden="true" /> Open plan
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden="true" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mt-3 flex items-center gap-4">
        <ProgressRing value={progress} size={72} stroke={6} complete={status === "completed"} />
        <div className="min-w-0">
          <h2 className="line-clamp-2 text-[17px] font-bold leading-snug tracking-tight text-balance">
            {/* The whole card is the link, so one tap anywhere opens the plan. */}
            <Link
              href={`/study-plans/${plan.id}`}
              className="gl-focus rounded-md after:absolute after:inset-0 after:rounded-[26px] after:content-['']"
            >
              {plan.title}
            </Link>
          </h2>
          <p className="gl-soft mt-1 text-[13px] tabular-nums">
            {plan.doneCount} of {plan.taskCount} tasks done
          </p>
        </div>
      </div>

      {plan.summary && <p className="gl-soft mt-3 line-clamp-2 text-[13.5px] leading-relaxed">{plan.summary}</p>}

      <div className="mt-4">
        <DayStrip days={plan.days} />
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <span className="gl-chip">
          <CalendarDays size={13} aria-hidden="true" />
          {formatDate(plan.startDate, short)} – {formatDate(plan.endDate, short)}
        </span>
        <span className="gl-chip">
          <Clock size={13} aria-hidden="true" />
          {formatMinutes(plan.dailyMinutes)} a day
        </span>
      </div>

      <div className="mt-auto pt-4">
        <p className="line-clamp-1 border-t border-(--gl-line) pt-3 text-[13px]">{footer}</p>
        <p className="gl-soft mt-1 text-[12px]">
          Saved {savedAgo(plan.createdAt)}
          {ended && <span className="text-(--gl-warn)"> · ended {formatDate(plan.endDate, short)}</span>}
        </p>
      </div>

      {confirming && (
        <div
          role="alertdialog"
          aria-label={`Delete ${plan.title}?`}
          className={cn(
            "gl-enter absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 rounded-[26px] p-6 text-center",
            "border border-(--gl-line) bg-(--gl-fill-hover) backdrop-blur-2xl",
          )}
        >
          <span className="grid size-12 place-items-center rounded-full border border-(--gl-line) bg-(--gl-fill)">
            <Trash2 size={20} aria-hidden="true" />
          </span>
          <div>
            <p className="text-base font-bold">Delete this plan?</p>
            <p className="gl-soft mt-1 text-[13px]">Your ticked tasks go with it. This can&apos;t be undone.</p>
            {failed && <p className="mt-2 text-[13px] text-(--gl-warn)">That didn&apos;t work. Try again.</p>}
          </div>
          <div className="flex gap-2">
            <button type="button" className="gl-btn gl-focus" data-size="sm" onClick={() => setConfirming(false)} disabled={deleting}>
              Keep it
            </button>
            <button
              type="button"
              className="gl-btn gl-focus"
              data-size="sm"
              data-danger="true"
              onClick={() => void confirmDelete()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
