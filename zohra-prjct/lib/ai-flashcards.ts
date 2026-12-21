import { GoogleGenAI, Type, type Schema } from "@google/genai";

import {
  FLASHCARD_FOCUSES,
  FLASHCARD_LEVELS,
  parseDeck,
  type FlashcardDeck,
  type FlashcardRequest,
} from "@/lib/flashcards";

/**
 * Makes a flashcard deck with Gemini's JSON mode. The reply is checked with zod before
 * it is used, so a malformed answer can never reach the page.
 */

const MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
const ATTEMPT_TIMEOUT_MS = 30_000;

export class FlashcardError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

const deckResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description: "A short deck title, max 60 characters, no quotes.",
    },
    cards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          front: {
            type: Type.STRING,
            description: "The question or prompt. One idea only, ideally under 20 words.",
          },
          back: {
            type: Type.STRING,
            description: "The answer. Direct and complete but brief, ideally under 40 words.",
          },
          hint: {
            type: Type.STRING,
            description: "Optional nudge that helps recall without giving the answer away. Under 12 words.",
          },
        },
        required: ["front", "back"],
      },
    },
  },
  required: ["title", "cards"],
};

function buildPrompt(request: FlashcardRequest, documentPrompt: string) {
  const level = FLASHCARD_LEVELS.find((item) => item.id === request.level)!;
  const focus = FLASHCARD_FOCUSES.find((item) => item.id === request.focus)!;

  return [
    "You are Zohra AI. Write a deck of study flashcards for a student.",
    `Topic: ${request.topic}`,
    `Number of cards: exactly ${request.count}`,
    `Level: ${level.brief}.`,
    `Focus: ${focus.brief}.`,
    "",
    "Rules for good cards:",
    "- One idea per card. Never ask two things in one question.",
    "- The front is a clear question or prompt that has a single correct answer. Avoid yes/no questions.",
    "- The back answers directly in the first sentence, then adds at most one short clause of context.",
    "- No two cards may test the same fact. Order cards from foundational to advanced.",
    "- Be accurate. Never invent facts, figures or sources. Use only what is true.",
    "- Plain text only. No markdown, no numbering, no 'Card 1'. Write maths in simple text such as x^2.",
    "- Write in the language the topic was written in (use simple English by default).",
    documentPrompt
      ? "- Base every card on the attached documents below. Do not add facts that are not in them."
      : "",
    documentPrompt ? `\n${documentPrompt}` : "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Timed out");
      error.name = "TimeoutError";
      reject(error);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function generateFlashcards(
  request: FlashcardRequest,
  documentPrompt: string,
): Promise<FlashcardDeck> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new FlashcardError("Gemini is not configured.", 503);

  const ai = new GoogleGenAI({ apiKey });
  const prompt = buildPrompt(request, documentPrompt);
  let lastError: unknown;

  for (const model of MODELS) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          config: {
            temperature: 0.5,
            // Generous: reasoning models spend part of this on thinking.
            maxOutputTokens: 8192,
            responseMimeType: "application/json",
            responseSchema: deckResponseSchema,
          },
        }),
        ATTEMPT_TIMEOUT_MS,
      );

      const text = response.text ?? "";
      if (!text) {
        const blocked = response.promptFeedback?.blockReason;
        if (blocked)
          throw new FlashcardError(
            "Gemini could not make cards for that topic because its safety filters blocked it. Try rephrasing the topic.",
            422,
          );
        lastError = new Error("Empty reply");
        continue;
      }

      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        lastError = new Error("Reply was not valid JSON");
        continue;
      }

      const deck = parseDeck(json);
      // Accept a deck that is a bit short; reject one that is mostly missing.
      if (deck && deck.cards.length >= Math.ceil(request.count / 2)) {
        return { ...deck, cards: deck.cards.slice(0, request.count) };
      }
      lastError = new Error("Deck was empty or too short");
    } catch (error) {
      if (error instanceof FlashcardError) throw error;
      lastError = error;
    }
  }

  console.error(
    "Flashcard generation failed:",
    lastError instanceof Error ? lastError.message : lastError,
  );
  throw lastError instanceof Error && lastError.name === "TimeoutError"
    ? new FlashcardError("Making the cards took too long. Please try again.")
    : new FlashcardError(
        "Could not make the flashcards right now. Please try again in a moment.",
      );
}
