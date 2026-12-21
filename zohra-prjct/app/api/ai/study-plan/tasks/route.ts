import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { dateOnlyToDate, isDateOnly } from "@/lib/task-utils";

export const runtime = "nodejs";

const MAX_TASKS = 70;

const bodySchema = z
  .object({
    tasks: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(180),
            notes: z.string().trim().max(2000).optional(),
            dueDate: z.string().refine(isDateOnly),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_TASKS),
  })
  .strict();

/** Adds one task per study day of a plan, because the student pressed "Add to my tasks". */
export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  const userId = session?.user?.id;
  if (!userId)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json(
      { error: "Those tasks are not valid. Please try again." },
      { status: 400 },
    );

  const created = await prisma.task.createMany({
    data: parsed.data.tasks.map((task) => ({
      userId,
      title: task.title,
      notes: task.notes || null,
      dueDate: dateOnlyToDate(task.dueDate),
    })),
  });

  return NextResponse.json({ count: created.count });
}
