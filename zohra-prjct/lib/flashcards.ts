import { z } from "zod";

/**
 * Flashcards, shared by the chat page (browser) and /api/ai/chat (server).
 * Nothing here touches the database or any secret, so it is safe in client code.
 *
 * A deck travels through the chat as an ordinary assistant message whose text is one
 * fenced block (see `encodeDeck`). That way streaming, saving and re-opening a
 * conversation all work with no new storage, and the deck comes back exactly as made.
 */

export const MIN_FLASHCARDS = 3;
export const MAX_FLASHCARDS = 30;
export const DEFAULT_FLASHCARDS = 10;

export const FLASHCARD_COUNTS = [5, 10, 15, 20] as const;

export const FLASHCARD_LEVELS = [
  {
    id: "beginner",
    label: "Beginner",
    hint: "Simple words, core ideas",
    brief: "beginner level: plain language, one core idea per card, no jargon without a definition",
  },
  {
    id: "intermediate",
    label: "Intermediate",
    hint: "Class and textbook depth",
    brief: "intermediate level: typical classroom and textbook depth, correct terminology",
  },
  {
    id: "exam",
    label: "Exam ready",
    hint: "Tricky, test-style questions",
    brief: "exam-ready level: precise, test-style questions, common traps, comparisons and edge cases",
  },
] as const;

export const FLASHCARD_FOCUSES = [
  {
    id: "mixed",
    label: "Mixed",
    hint: "A balance of everything",
    brief: "a balanced mix of definitions, concepts (why/how), and examples",
  },
  {
    id: "definitions",
    label: "Key terms",
    hint: "Term and meaning",
    brief: "key terms and their precise definitions",
  },
  {
    id: "concepts",
    label: "Concepts",
    hint: "Why and how it works",
    brief: "understanding: why and how things work, cause and effect, comparisons",
  },
  {
    id: "practice",
    label: "Formulas & examples",
    hint: "Apply it, step by step",
    brief: "formulas, rules, short worked examples and application questions",
  },
] as const;

export type FlashcardLevel = (typeof FLASHCARD_LEVELS)[number]["id"];
export type FlashcardFocus = (typeof FLASHCARD_FOCUSES)[number]["id"];

export type FlashcardRequest = {
  topic: string;
  count: number;
  level: FlashcardLevel;
  focus: FlashcardFocus;
};

export const flashcardRequestSchema = z
  .object({
    topic: z.string().trim().min(1).max(300),
    count: z.number().int().min(MIN_FLASHCARDS).max(MAX_FLASHCARDS),
    level: z.enum(["beginner", "intermediate", "exam"]),
    focus: z.enum(["mixed", "definitions", "concepts", "practice"]),
  })
  .strict();

export function parseFlashcardRequest(value: unknown): FlashcardRequest | null {
  const parsed = flashcardRequestSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export type Flashcard = { front: string; back: string; hint?: string };
export type FlashcardDeck = { title: string; cards: Flashcard[] };

const cardSchema = z.object({
  front: z.string().trim().min(1).max(400),
  back: z.string().trim().min(1).max(900),
  hint: z.string().trim().max(200).optional(),
});

const deckSchema = z.object({
  title: z.string().trim().min(1).max(120),
  cards: z.array(cardSchema).min(1).max(MAX_FLASHCARDS),
});

/** Checks anything that claims to be a deck (model output or a saved message). */
export function parseDeck(value: unknown): FlashcardDeck | null {
  const parsed = deckSchema.safeParse(value);
  if (!parsed.success) return null;

  const seen = new Set<string>();
  const cards: Flashcard[] = [];
  for (const card of parsed.data.cards) {
    const key = card.front.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push({
      front: card.front,
      back: card.back,
      ...(card.hint ? { hint: card.hint } : {}),
    });
  }
  return cards.length ? { title: parsed.data.title, cards } : null;
}

const FENCE = "```zohra-flashcards";
const DECK_PATTERN = /^```zohra-flashcards\n([\s\S]*?)\n```\s*$/;

export function encodeDeck(deck: FlashcardDeck): string {
  return `${FENCE}\n${JSON.stringify(deck)}\n\`\`\``;
}

/** Returns the deck when a message is a flashcard deck, otherwise null. */
export function decodeDeck(content: string): FlashcardDeck | null {
  const match = DECK_PATTERN.exec(content.trim());
  if (!match) return null;
  try {
    return parseDeck(JSON.parse(match[1]));
  } catch {
    return null;
  }
}

/** True while a deck is still streaming in (so the page can show a calm placeholder). */
export function looksLikeDeck(content: string) {
  return content.trimStart().startsWith(FENCE);
}

/**
 * What the AI model should see in place of a deck: a one-line summary, so old decks
 * never eat the context window and the model cannot get confused by raw JSON.
 */
export function deckForModel(content: string): string {
  const deck = decodeDeck(content);
  if (!deck) return content;
  return `[Flashcard deck "${deck.title}" with ${deck.cards.length} cards was shown to the student. Topics: ${deck.cards
    .slice(0, 8)
    .map((card) => card.front)
    .join(" | ")
    .slice(0, 600)}]`;
}

/** Plain text for the Copy button. */
export function deckToText(deck: FlashcardDeck): string {
  return [
    deck.title,
    "",
    ...deck.cards.map(
      (card, index) => `${index + 1}. Q: ${card.front}\n   A: ${card.back}`,
    ),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Recognising "make flashcards" in a chat message
// ---------------------------------------------------------------------------

const NOUN = /\bflash[\s-]?cards?\b/i;
const VERB =
  /\b(make|create|generate|build|prepare|write|give|need|want|get|bana\w*|banao|de|dena)\b/i;
const QUESTION_START =
  /^\s*(what|why|how|when|which|who|are|is|do|does|can|could)\b[^.]*\bflash[\s-]?cards?\b[^.]*\?\s*$/i;

const WORD_NUMBERS: Record<string, number> = {
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
};

export type FlashcardIntent = {
  /** What the cards are about. Empty when the student attached files and named no topic. */
  topic: string;
  /** A count the student already named ("10 flashcards"), so we don't ask again. */
  count: number | null;
};

/**
 * Detects a request to make flashcards. Returns null for anything else, including
 * questions about flashcards ("what are flashcards?"), which go to the AI as usual.
 */
export function detectFlashcardIntent(text: string): FlashcardIntent | null {
  if (!NOUN.test(text) || !VERB.test(text) || QUESTION_START.test(text))
    return null;

  let count: number | null = null;
  const digits = /\b(\d{1,3})\s*(?:new\s+|more\s+|extra\s+)?(?:flash[\s-]?cards?|cards?)\b/i.exec(
    text,
  );
  if (digits) count = Number(digits[1]);
  else {
    const word = new RegExp(
      `\\b(${Object.keys(WORD_NUMBERS).join("|")})\\s+(?:flash[\\s-]?cards?|cards?)\\b`,
      "i",
    ).exec(text);
    if (word) count = WORD_NUMBERS[word[1].toLowerCase()];
  }
  if (count !== null)
    count = Math.min(MAX_FLASHCARDS, Math.max(MIN_FLASHCARDS, count));

  // The topic is whatever follows "for / on / about / of / :" after the word flashcards.
  let topic = "";
  const after = /flash[\s-]?cards?\b\s*(?:(?:banao|bana do|karo|kar do)\s*)?(?:[:\-–]|\b(?:for|on|about|of|from|covering|regarding|related to)\b)\s*([\s\S]+)$/i.exec(
    text,
  );
  if (after) topic = after[1];
  else {
    topic = text
      .replace(/\b(\d{1,3}|\w+)\s+(?:new\s+|more\s+)?flash[\s-]?cards?\b/gi, " ")
      .replace(NOUN, " ")
      .replace(
        /\b(please|pls|can you|could you|i want|i need|make|create|generate|build|prepare|give me|me|some|a|an|the|set of|deck of|of|for|on|about|more|new)\b/gi,
        " ",
      );
  }

  topic = topic
    .replace(/\s+/g, " ")
    .replace(/^(?:(?:banao|bana do|bana de|karo|kar do|de do|dena|do)\b\s*)+/i, "")
    .replace(/(?:\s+(?:please|pls|plz|thanks|thank you|banao|bana do|karo|kar do))+[\s.!?]*$/i, "")
    .replace(/^[\s:,.\-–]+|[\s.?!,]+$/g, "")
    .slice(0, 300);

  return { topic, count };
}
