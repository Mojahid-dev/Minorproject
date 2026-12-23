import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { summarize, validCompleted } from "@/lib/saved-study-plans";
import { parsePlan } from "@/lib/study-plan";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ planId: string }> };

const patchSchema = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
    completed: z.array(z.string().max(12)).max(500).optional(),
    addedToTasks: z.literal(true).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user?.id ?? null;
}

const notFound = () => NextResponse.json({ error: "Plan not found." }, { status: 404 });

export async function GET(_request: Request, { params }: RouteContext) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { planId } = await params;

  const row = await prisma.savedStudyPlan.findFirst({ where: { id: planId, userId } });
  const detail = row ? summarize(row) : null;
  return detail ? NextResponse.json({ plan: detail }) : notFound();
}

/** Renames a plan, saves ticked tasks, or marks the plan as added to Tasks. */
export async function PATCH(request: Request, { params }: RouteContext) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { planId } = await params;

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json({ error: "That change is not valid." }, { status: 400 });

  const row = await prisma.savedStudyPlan.findFirst({ where: { id: planId, userId } });
  const plan = row ? parsePlan(row.plan) : null;
  if (!row || !plan) return notFound();

  const updated = await prisma.savedStudyPlan.update({
    where: { id: row.id },
    data: {
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.completed !== undefined
        ? { completed: validCompleted(plan, parsed.data.completed) }
        : {}),
      ...(parsed.data.addedToTasks && !row.addedToTasksAt ? { addedToTasksAt: new Date() } : {}),
    },
  });
  const detail = summarize(updated);
  return detail ? NextResponse.json({ plan: detail }) : notFound();
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { planId } = await params;

  const result = await prisma.savedStudyPlan.deleteMany({ where: { id: planId, userId } });
  return result.count ? NextResponse.json({ ok: true }) : notFound();
}
