import type { Metadata } from "next";

import { PlanDetail } from "@/components/study-plans/plan-detail";

export const metadata: Metadata = { title: "Study plan · Zohra" };

export default async function StudyPlanPage({ params }: { params: Promise<{ planId: string }> }) {
  const { planId } = await params;
  return <PlanDetail planId={planId} />;
}
