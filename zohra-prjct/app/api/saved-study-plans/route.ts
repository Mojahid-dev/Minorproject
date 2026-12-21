import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parsePlan } from "@/lib/study-plan";
import { headers } from "next/headers";
import { NextResponse } from "next/server";

async function currentUser() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const plans = await prisma.savedStudyPlan.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({ plans });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    const plan = parsePlan(body?.plan);
    const sourceKey = typeof body?.sourceKey === "string" ? body.sourceKey.slice(0, 100) : "";
    const completedTasks = Array.isArray(body?.completedTasks)
      ? body.completedTasks.filter((id: unknown): id is string => typeof id === "string" && id.length <= 40).slice(0, 500)
      : [];
    if (!plan || !sourceKey) return NextResponse.json({ error: "A valid study plan is required." }, { status: 400 });

    const saved = await prisma.savedStudyPlan.upsert({
      where: { userId_sourceKey: { userId: user.id, sourceKey } },
      create: { userId: user.id, sourceKey, title: plan.title, planData: plan as any, completedTasks },
      update: { title: plan.title, planData: plan as any, completedTasks },
    });
    return NextResponse.json({ plan: saved }, { status: 200 });
  } catch (error) {
    console.error("Save study plan failed:", error);
    return NextResponse.json({ error: "Unable to save this study plan." }, { status: 500 });
  }
}
