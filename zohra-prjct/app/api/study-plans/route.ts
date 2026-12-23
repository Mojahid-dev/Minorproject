import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  asStringArray,
  FINGERPRINT_PATTERN,
  MAX_SAVED_PLANS,
  summarize,
  toSummary,
  validCompleted,
} from "@/lib/saved-study-plans";
import { parsePlan } from "@/lib/study-plan";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 200_000;

const bodySchema = z
  .object({
    plan: z.unknown(),
    fingerprint: z.string().regex(FINGERPRINT_PATTERN),
    completed: z.array(z.string().max(12)).max(500).optional(),
    addedToTasks: z.boolean().optional(),
  })
  .strict();

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user?.id ?? null;
}

/**
 * GET /api/study-plans            -> the student's saved plans, newest first
 * GET /api/study-plans?fp=<hash>  -> is this exact plan (as shown in chat) already saved?
 */
export async function GET(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const fingerprint = new URL(request.url).searchParams.get("fp");
  if (fingerprint !== null) {
    if (!FINGERPRINT_PATTERN.test(fingerprint)) return NextResponse.json({ saved: null });
    const row = await prisma.savedStudyPlan.findUnique({
      where: { userId_fingerprint: { userId, fingerprint } },
      select: { id: true, completed: true },
    });
    return NextResponse.json({
      saved: row ? { id: row.id, completed: asStringArray(row.completed) } : null,
    });
  }

  const rows = await prisma.savedStudyPlan.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: MAX_SAVED_PLANS,
  });
  const plans = rows.flatMap((row) => {
    const detail = summarize(row);
    return detail ? [toSummary(detail)] : [];
  });
  return NextResponse.json({ plans, limit: MAX_SAVED_PLANS });
}

/** Saves a plan. Saving the same plan again returns the one already saved. */
export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES)
    return NextResponse.json({ error: "This plan is too large to save." }, { status: 413 });

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  const plan = parsed.success ? parsePlan(parsed.data.plan) : null;
  if (!parsed.success || !plan)
    return NextResponse.json({ error: "That plan could not be saved." }, { status: 400 });

  const { fingerprint } = parsed.data;
  const where = { userId_fingerprint: { userId, fingerprint } };

  const existing = await prisma.savedStudyPlan.findUnique({ where });
  if (existing) {
    const detail = summarize(existing);
    return NextResponse.json({ saved: detail ? toSummary(detail) : null, created: false });
  }

  const count = await prisma.savedStudyPlan.count({ where: { userId } });
  if (count >= MAX_SAVED_PLANS)
    return NextResponse.json(
      { error: `You can keep up to ${MAX_SAVED_PLANS} saved plans. Delete one to make room.` },
      { status: 409 },
    );

  try {
    const row = await prisma.savedStudyPlan.create({
      data: {
        userId,
        fingerprint,
        title: plan.title,
        plan,
        completed: validCompleted(plan, parsed.data.completed ?? []),
        addedToTasksAt: parsed.data.addedToTasks ? new Date() : null,
      },
    });
    const detail = summarize(row);
    return NextResponse.json({ saved: detail ? toSummary(detail) : null, created: true }, { status: 201 });
  } catch (error) {
    // Two saves of the same plan can race; the loser simply reads the winner's row.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      const row = await prisma.savedStudyPlan.findUnique({ where });
      const detail = row ? summarize(row) : null;
      return NextResponse.json({ saved: detail ? toSummary(detail) : null, created: false });
    }
    throw error;
  }
}
