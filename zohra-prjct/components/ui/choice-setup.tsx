"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * A short run of multiple-choice questions, one at a time. Tapping an answer moves on;
 * the last answer submits. Styled by the `.fc-*` rules in globals.css.
 */

export type ChoiceOption = {
  value: string | number;
  label: string;
  hint?: string;
};

export type ChoiceStep = {
  id: string;
  question: string;
  /** Show the label big, like a number. */
  big?: boolean;
  options: ChoiceOption[];
};

const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--fc-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent";

export function ChoiceSetup({
  eyebrow,
  subject,
  steps,
  onSubmit,
  onCancel,
}: {
  /** Small label above the question, e.g. "Study plan". */
  eyebrow: string;
  subject: string;
  steps: ChoiceStep[];
  onSubmit: (answers: Record<string, string | number>) => void;
  onCancel: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const step = steps[index];

  function choose(value: string | number) {
    const next = { ...answers, [step.id]: value };
    setAnswers(next);
    if (index === steps.length - 1) onSubmit(next);
    else setIndex(index + 1);
  }

  const columns = step.options.length >= 4 ? "4" : step.options.length === 3 ? "3" : "2";

  return (
    <div className="fc fc-q" role="group" aria-label={`${eyebrow} setup`}>
      <div className="flex items-center justify-between gap-3">
        <div className="fc-steps" aria-hidden="true">
          {steps.map((item, i) => (
            <i key={item.id} data-on={i <= index} data-now={i === index} />
          ))}
        </div>
        <span className="fc-sub">
          Step {index + 1} of {steps.length}
        </span>
      </div>

      <p className="fc-sub mt-4 truncate">
        {eyebrow} · <span className="font-medium text-[var(--fc-ink)]">{subject}</span>
      </p>
      <h3
        key={step.id}
        className="fc-enter mt-1 text-[19px] font-bold leading-snug tracking-[-0.02em]"
      >
        {step.question}
      </h3>

      <div key={`${step.id}-opts`} className="fc-enter fc-opts mt-4" data-cols={columns}>
        {step.options.map((option) => (
          <button
            key={option.value}
            type="button"
            data-picked={answers[step.id] === option.value}
            onClick={() => choose(option.value)}
            className={cn("fc-opt", focusRing)}
          >
            <span className={step.big ? "fc-opt-num" : "fc-opt-main"}>{option.label}</span>
            {option.hint && <span className="fc-opt-sub">{option.hint}</span>}
          </button>
        ))}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setIndex(Math.max(0, index - 1))}
          disabled={index === 0}
          className={cn("fc-link inline-flex items-center gap-1.5 disabled:opacity-0", focusRing)}
        >
          <ArrowLeft size={14} aria-hidden="true" /> Back
        </button>
        <button type="button" onClick={onCancel} className={cn("fc-link", focusRing)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
