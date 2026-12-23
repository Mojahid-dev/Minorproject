"use client";

import { cn } from "@/lib/utils";
import type { DayState, PlanStatus } from "@/lib/saved-study-plans";
import type { TaskKind } from "@/lib/study-plan";

/** Small glass pieces shared by the library and the plan page. */

export const KIND_STYLES: Record<TaskKind, { label: string; chip: string; dot: string }> = {
  learn: {
    label: "Learn",
    chip: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
    dot: "bg-sky-400",
  },
  practice: {
    label: "Practice",
    chip: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
    dot: "bg-amber-400",
  },
  revise: {
    label: "Revise",
    chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
    dot: "bg-emerald-400",
  },
  test: {
    label: "Test",
    chip: "bg-rose-500/15 text-rose-800 dark:text-rose-200",
    dot: "bg-rose-400",
  },
};

const STATUS: Record<PlanStatus, { label: string; className: string }> = {
  "not-started": { label: "Not started", className: "gl-chip" },
  "in-progress": { label: "In progress", className: "gl-silver" },
  completed: {
    label: "Completed",
    className: "border border-emerald-400/40 bg-emerald-400/15 text-emerald-800 dark:text-emerald-200",
  },
};

export function StatusBadge({ status, className }: { status: PlanStatus; className?: string }) {
  const style = STATUS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-[11.5px] font-bold leading-none tracking-wide",
        style.className,
        className,
      )}
    >
      {style.label}
    </span>
  );
}

export function ProgressBar({
  value,
  label,
  complete,
  className,
}: {
  /** 0 to 1 */
  value: number;
  label: string;
  complete?: boolean;
  className?: string;
}) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn("gl-track", className)}
    >
      <div className="gl-fill" data-complete={complete} style={{ width: `${percent}%` }} />
    </div>
  );
}

export function ProgressRing({
  value,
  size = 88,
  stroke = 7,
  complete,
}: {
  /** 0 to 1 */
  value: number;
  size?: number;
  stroke?: number;
  complete?: boolean;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const percent = Math.round(value * 100);
  return (
    <div
      role="img"
      aria-label={`${percent} percent complete`}
      className="relative grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="absolute inset-0">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} stroke="var(--gl-line)" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - value)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          stroke={complete ? "var(--gl-ok)" : "var(--gl-ring)"}
          style={{ transition: "stroke-dashoffset 700ms cubic-bezier(0.22, 1, 0.36, 1)", filter: "drop-shadow(0 0 6px rgb(210 220 245 / 0.45))" }}
        />
      </svg>
      <span
        className="relative font-bold tabular-nums tracking-tight"
        style={{ fontSize: size * 0.24 }}
      >
        {percent}%
      </span>
    </div>
  );
}

/** A plan's shape: one bar per day, taller and brighter the more is done. */
export function DayStrip({ days }: { days: DayState[] }) {
  return (
    <div className="gl-strip" aria-hidden="true">
      {days.map((state, index) => (
        <i key={index} data-s={state} />
      ))}
    </div>
  );
}

const savedFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** "today", "yesterday", "3 days ago", then a plain date. */
export function savedAgo(iso: string, now = Date.now()) {
  const then = new Date(iso);
  const days = Math.floor((now - then.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return `on ${savedFormat.format(then)}`;
}
