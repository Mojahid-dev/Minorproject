import { auth } from "@/lib/auth";
import { dateOnlyToDate, isDateOnly, serializeTask } from "@/lib/task-utils";
import { prisma } from "@/lib/prisma";
import { headers } from "next/headers";
import { NextResponse } from "next/server";

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user?.id ?? null;
}

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const tasks = await prisma.task.findMany({
    where: { userId },
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
  });
  // Total focus time per task, so the list can show effort next to each task.
  const sessions = tasks.length
    ? await prisma.studySession.findMany({
        where: { userId, status: "COMPLETED", taskId: { in: tasks.map((task) => task.id) } },
        select: { taskId: true, durationSeconds: true, accumulatedSeconds: true },
      })
    : [];
  const studied = new Map<string, number>();
  for (const item of sessions) {
    if (!item.taskId) continue;
    studied.set(item.taskId, (studied.get(item.taskId) ?? 0) + Math.max(0, item.durationSeconds ?? item.accumulatedSeconds));
  }
  return NextResponse.json({
    tasks: tasks.map((task) => ({ ...serializeTask(task), studiedSeconds: studied.get(task.id) ?? 0 })),
  });
}

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body.title !== "string") {
    return NextResponse.json({ error: "A task title is required." }, { status: 400 });
  }
  const title = body.title.trim();
  if (!title || title.length > 180) {
    return NextResponse.json({ error: "Task titles must be between 1 and 180 characters." }, { status: 400 });
  }
  if (body.notes !== undefined && body.notes !== null && (typeof body.notes !== "string" || body.notes.length > 5000)) {
    return NextResponse.json({ error: "Task notes must be 5,000 characters or fewer." }, { status: 400 });
  }
  if (body.dueDate !== undefined && body.dueDate !== null && !isDateOnly(body.dueDate)) {
    return NextResponse.json({ error: "Due date must be a valid calendar date." }, { status: 400 });
  }

  const task = await prisma.task.create({
    data: {
      userId,
      title,
      notes: typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null,
      dueDate: body.dueDate ? dateOnlyToDate(body.dueDate) : null,
    },
  });
  return NextResponse.json({ task: serializeTask(task) }, { status: 201 });
}

/**
 * Deletes every task the signed-in student has. Study sessions that were tied to a task keep their
 * time (the link is simply cleared), and saved study plans are marked as "not added to Tasks"
 * again so their days can be added once more.
 */
export async function DELETE(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (!body || body.confirm !== true)
    return NextResponse.json({ error: "Please confirm that you want to delete all tasks." }, { status: 400 });

  try {
    const [removed] = await prisma.$transaction([
      prisma.task.deleteMany({ where: { userId } }),
      prisma.savedStudyPlan.updateMany({ where: { userId }, data: { addedToTasksAt: null } }),
    ]);
    return NextResponse.json({ success: true, deleted: removed.count });
  } catch (error) {
    console.error("Unable to delete all tasks:", error);
    return NextResponse.json(
      { error: "Unable to delete your tasks. Nothing was lost, please retry." },
      { status: 500 },
    );
  }
}
