import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { tasksFromPlan } from "@/lib/saved-study-plans";
import { parsePlan } from "@/lib/study-plan";
import { dateOnlyToDate } from "@/lib/task-utils";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ planId: string }> };

/** Adds one task per study day of a saved plan, once, and remembers that it did. */
export async function POST(_request: Request, { params }: RouteContext) {
  const session = await auth.api.getSession({ headers: await headers() });
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { planId } = await params;

  const row = await prisma.savedStudyPlan.findFirst({ where: { id: planId, userId } });
  const plan = row ? parsePlan(row.plan) : null;
  if (!row || !plan) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
  if (row.addedToTasksAt)
    return NextResponse.json({ error: "This plan is already in your tasks." }, { status: 409 });

  const tasks = tasksFromPlan(plan);
  const [created] = await prisma.$transaction([
    prisma.task.createMany({
      data: tasks.map((task) => ({
        userId,
        title: task.title,
        notes: task.notes || null,
        dueDate: dateOnlyToDate(task.dueDate),
      })),
    }),
    prisma.savedStudyPlan.update({ where: { id: row.id }, data: { addedToTasksAt: new Date() } }),
  ]);
  return NextResponse.json({ count: created.count });
}
