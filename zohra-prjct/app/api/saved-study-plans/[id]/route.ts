import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { headers } from "next/headers";
import { NextResponse } from "next/server";

type Context = { params: Promise<{ id: string }> };
async function currentUser() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}

export async function PATCH(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    const body = await request.json();
    const completedTasks = Array.isArray(body?.completedTasks)
      ? body.completedTasks.filter((value: unknown): value is string => typeof value === "string" && value.length <= 40).slice(0, 500)
      : null;
    if (!completedTasks) return NextResponse.json({ error: "Invalid task progress." }, { status: 400 });
    const result = await prisma.savedStudyPlan.updateMany({
      where: { id, userId: user.id },
      data: { completedTasks },
    });
    if (!result.count) return NextResponse.json({ error: "Saved plan not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Unable to update plan progress." }, { status: 500 });
  }
}

export async function DELETE(_: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const result = await prisma.savedStudyPlan.deleteMany({ where: { id, userId: user.id } });
  if (!result.count) return NextResponse.json({ error: "Saved plan not found." }, { status: 404 });
  return NextResponse.json({ success: true });
}
