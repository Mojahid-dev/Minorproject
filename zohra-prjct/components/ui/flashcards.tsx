"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  RotateCcw,
  Shuffle,
} from "lucide-react";

import {
  FLASHCARD_COUNTS,
  FLASHCARD_FOCUSES,
  FLASHCARD_LEVELS,
  type FlashcardDeck,
  type FlashcardFocus,
  type FlashcardLevel,
  type FlashcardRequest,
} from "@/lib/flashcards";
import { cn } from "@/lib/utils";

const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--fc-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent";

// ---------------------------------------------------------------------------
// Setup: three quick multiple-choice questions before the cards are made
// ---------------------------------------------------------------------------

const COUNT_NOTES: Record<number, string> = {
  5: "Quick check",
  10: "Standard set",
  15: "Solid review",
  20: "Deep dive",
};

type Step = "count" | "level" | "focus";

export function FlashcardSetup({
  topic,
  presetCount,
  onSubmit,
  onCancel,
}: {
  topic: string;
  /** Skip the "how many" question when the student already said a number. */
  presetCount: number | null;
  onSubmit: (request: FlashcardRequest) => void;
  onCancel: () => void;
}) {
  const steps = useMemo<Step[]>(
    () =>
      presetCount === null
        ? ["count", "level", "focus"]
        : ["level", "focus"],
    [presetCount],
  );
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState<number | null>(presetCount);
  const [level, setLevel] = useState<FlashcardLevel | null>(null);
  const [focus, setFocus] = useState<FlashcardFocus | null>(null);

  const step = steps[index];

  function finish(next: {
    count?: number | null;
    level?: FlashcardLevel | null;
    focus?: FlashcardFocus | null;
  }) {
    const request = {
      topic,
      count: (next.count ?? count) as number,
      level: (next.level ?? level) as FlashcardLevel,
      focus: (next.focus ?? focus) as FlashcardFocus,
    };
    onSubmit(request);
  }

  function advance(
    patch: Parameters<typeof finish>[0],
    apply: () => void,
  ) {
    apply();
    if (index === steps.length - 1) finish(patch);
    else setIndex(index + 1);
  }

  const question =
    step === "count"
      ? "How many cards do you want?"
      : step === "level"
        ? "How hard should they be?"
        : "What should the cards focus on?";

  return (
    <div className="fc fc-q" role="group" aria-label="Flashcard setup">
      <div className="flex items-center justify-between gap-3">
        <div className="fc-steps" aria-hidden="true">
          {steps.map((item, i) => (
            <i key={item} data-on={i <= index} data-now={i === index} />
          ))}
        </div>
        <span className="fc-sub">
          Step {index + 1} of {steps.length}
        </span>
      </div>

      <p className="fc-sub mt-4 truncate">
        Flashcards ·{" "}
        <span className="font-medium text-[var(--fc-ink)]">{topic}</span>
      </p>
      <h3
        key={step}
        className="fc-enter mt-1 text-[19px] font-bold leading-snug tracking-[-0.02em]"
      >
        {question}
      </h3>

      <div
        key={`${step}-opts`}
        className="fc-enter fc-opts mt-4"
        data-cols={step === "count" ? "4" : "2"}
      >
        {step === "count" &&
          FLASHCARD_COUNTS.map((value) => (
            <button
              key={value}
              type="button"
              data-picked={count === value}
              onClick={() => advance({ count: value }, () => setCount(value))}
              className={cn("fc-opt", focusRing)}
            >
              <span className="fc-opt-num">{value}</span>
              <span className="fc-opt-sub">{COUNT_NOTES[value]}</span>
            </button>
          ))}
        {step === "level" &&
          FLASHCARD_LEVELS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-picked={level === item.id}
              onClick={() => advance({ level: item.id }, () => setLevel(item.id))}
              className={cn("fc-opt", focusRing)}
            >
              <span className="fc-opt-main">{item.label}</span>
              <span className="fc-opt-sub">{item.hint}</span>
            </button>
          ))}
        {step === "focus" &&
          FLASHCARD_FOCUSES.map((item) => (
            <button
              key={item.id}
              type="button"
              data-picked={focus === item.id}
              onClick={() => advance({ focus: item.id }, () => setFocus(item.id))}
              className={cn("fc-opt", focusRing)}
            >
              <span className="fc-opt-main">{item.label}</span>
              <span className="fc-opt-sub">{item.hint}</span>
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
        <button
          type="button"
          onClick={onCancel}
          className={cn("fc-link", focusRing)}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The deck: reveal, rate, move on
// ---------------------------------------------------------------------------

type Rating = "again" | "hard" | "good" | "easy";

const RATINGS: { id: Rating; label: string; dot: string }[] = [
  { id: "again", label: "Again", dot: "var(--fc-again-ink)" },
  { id: "hard", label: "Hard", dot: "var(--fc-hard-ink)" },
  { id: "good", label: "Good", dot: "var(--fc-good-ink)" },
  { id: "easy", label: "Easy", dot: "var(--fc-easy-ink)" },
];

function shuffled(length: number) {
  const order = Array.from({ length }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

const range = (length: number) => Array.from({ length }, (_, i) => i);

export function FlashcardDeckView({ deck }: { deck: FlashcardDeck }) {
  const total = deck.cards.length;
  // `order` is the cards being studied right now (all of them, shuffled, or just the missed ones).
  const [order, setOrder] = useState<number[]>(() => range(total));
  const [pos, setPos] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [hintShown, setHintShown] = useState(false);
  const [ratings, setRatings] = useState<Record<number, Rating>>({});
  const [finished, setFinished] = useState(false);
  const advanceTimer = useRef<number | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);

  const cardIndex = order[pos];
  const card = deck.cards[cardIndex];
  const size = order.length;

  useEffect(
    () => () => {
      if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
    },
    [],
  );

  const go = useCallback(
    (next: number) => {
      if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
      advanceTimer.current = null;
      setRevealed(false);
      setHintShown(false);
      setPos(Math.min(size - 1, Math.max(0, next)));
      // Keep keyboard flow going: arrows, Space and 1-4 keep working after a click.
      shellRef.current?.focus({ preventScroll: true });
    },
    [size],
  );

  const rate = useCallback(
    (rating: Rating) => {
      if (!revealed || advanceTimer.current) return;
      setRatings((current) => ({ ...current, [cardIndex]: rating }));
      // A beat to see the choice register, then on to the next card.
      advanceTimer.current = window.setTimeout(() => {
        advanceTimer.current = null;
        if (pos >= size - 1) {
          setRevealed(false);
          setFinished(true);
        } else go(pos + 1);
      }, 220);
    },
    [revealed, cardIndex, pos, size, go],
  );

  function restart(nextOrder: number[], keepRatings = false) {
    if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
    advanceTimer.current = null;
    setOrder(nextOrder);
    setPos(0);
    setRevealed(false);
    setHintShown(false);
    setFinished(false);
    if (!keepRatings) setRatings({});
  }

  const missed = useMemo(
    () =>
      range(total).filter(
        (i) => ratings[i] === "again" || ratings[i] === "hard",
      ),
    [ratings, total],
  );

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (finished) return;
    const fromShell = event.target === event.currentTarget;
    if ((event.key === " " || event.key === "Enter") && fromShell) {
      event.preventDefault();
      setRevealed((value) => !value);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      go(pos + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(pos - 1);
    } else if (/^[1-4]$/.test(event.key) && revealed) {
      event.preventDefault();
      rate(RATINGS[Number(event.key) - 1].id);
    }
  }

  const counts = useMemo(() => {
    const result: Record<Rating, number> = { again: 0, hard: 0, good: 0, easy: 0 };
    for (const value of Object.values(ratings)) result[value] += 1;
    return result;
  }, [ratings]);

  const questionLong = card.front.length > 90;
  const answerLong = card.back.length > 110;

  // ----- Finished -----
  if (finished) {
    const rated = Object.keys(ratings).length || 1;
    const solid = counts.good + counts.easy;
    return (
      <div className="fc">
        <div className="fc-done" role="status">
          <span className="fc-tag">Deck complete</span>
          <h3 className="text-[26px] font-bold leading-tight tracking-[-0.03em]">
            {solid} of {total} feel solid
          </h3>
          <div className="fc-done-bar" aria-hidden="true">
            {RATINGS.map(({ id, dot }) =>
              counts[id] ? (
                <i
                  key={id}
                  style={{ width: `${(counts[id] / rated) * 100}%`, background: dot }}
                />
              ) : null,
            )}
          </div>
          <p className="fc-legend">
            {RATINGS.map(({ id, label, dot }) => (
              <span key={id}>
                <span className="fc-dot" style={{ background: dot }} />
                {label} <b>{counts[id]}</b>
              </span>
            ))}
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
            {missed.length > 0 && (
              <button
                type="button"
                onClick={() => restart(missed)}
                className={cn("fc-action", focusRing)}
              >
                <RotateCcw size={16} aria-hidden="true" />
                Review {missed.length} missed
              </button>
            )}
            <button
              type="button"
              data-quiet={missed.length > 0}
              onClick={() => restart(range(total))}
              className={cn("fc-action", focusRing)}
            >
              {missed.length === 0 ? <Check size={16} aria-hidden="true" /> : null}
              Study all again
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ----- Studying -----
  return (
    <div
      ref={shellRef}
      className="fc fc-shell"
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label={`Flashcards: ${deck.title}`}
    >
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <h3 className="fc-title truncate">{deck.title}</h3>
          <p className="fc-sub mt-0.5">
            {size === total ? `${total} flashcards` : `Reviewing ${size} missed`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => restart(shuffled(total))}
          aria-label="Shuffle cards"
          title="Shuffle"
          className={cn("fc-round !size-9", focusRing)}
        >
          <Shuffle size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-3 px-1">
        <div
          className="fc-track flex-1"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={size}
          aria-valuenow={pos + 1}
          aria-label="Progress through the deck"
        >
          <div className="fc-fill" style={{ width: `${((pos + 1) / size) * 100}%` }} />
        </div>
        <span className="fc-sub tabular-nums">
          {pos + 1} / {size}
        </span>
      </div>

      <div key={cardIndex} className="fc-stage fc-enter mt-4">
        <div
          className="fc-card"
          data-revealed={revealed}
          onClick={() => setRevealed((value) => !value)}
        >
          <div className="fc-face" aria-hidden={revealed}>
            <span className="fc-tag">Question</span>
            <p className="fc-text" data-long={questionLong}>
              {card.front}
            </p>
            <div className="fc-hint">
              {card.hint &&
                (hintShown ? (
                  <span>{card.hint}</span>
                ) : (
                  <button
                    type="button"
                    tabIndex={revealed ? -1 : 0}
                    onClick={(event) => {
                      event.stopPropagation();
                      setHintShown(true);
                    }}
                    className={focusRing}
                  >
                    Show hint
                  </button>
                ))}
            </div>
          </div>
          <div className="fc-face fc-face-back" aria-hidden={!revealed}>
            <span className="fc-tag">Answer</span>
            <p className="fc-text" data-answer="true" data-long={answerLong}>
              {card.back}
            </p>
            <div className="fc-hint" />
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => go(pos - 1)}
          disabled={pos === 0}
          aria-label="Previous card"
          className={cn("fc-round", focusRing)}
        >
          <ArrowLeft size={19} aria-hidden="true" />
        </button>
        <button
          type="button"
          data-quiet={revealed}
          onClick={() => setRevealed((value) => !value)}
          className={cn("fc-reveal", focusRing)}
        >
          {revealed ? (
            <EyeOff size={19} aria-hidden="true" />
          ) : (
            <Eye size={19} aria-hidden="true" />
          )}
          {revealed ? "Show question" : "Reveal Answer"}
        </button>
        <button
          type="button"
          onClick={() => (pos >= size - 1 ? setFinished(true) : go(pos + 1))}
          aria-label={pos >= size - 1 ? "Finish deck" : "Next card"}
          className={cn("fc-round", focusRing)}
        >
          {pos >= size - 1 ? (
            <Check size={19} aria-hidden="true" />
          ) : (
            <ArrowRight size={19} aria-hidden="true" />
          )}
        </button>
      </div>

      <hr className="fc-hr mt-5" />
      <p className="fc-rate-label mt-4" aria-live="polite">
        {revealed ? "How well did you remember?" : "Reveal the answer, then rate yourself"}
      </p>
      <div className="fc-rate-grid mt-3">
        {RATINGS.map(({ id, label }, i) => (
          <button
            key={id}
            type="button"
            data-tone={id}
            data-picked={ratings[cardIndex] === id}
            disabled={!revealed}
            onClick={() => rate(id)}
            title={`${label} (${i + 1})`}
            className={cn("fc-rate", focusRing)}
          >
            {label}
            <kbd aria-hidden="true">{i + 1}</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}
