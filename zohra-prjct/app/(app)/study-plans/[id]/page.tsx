"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { StudyPlanView } from "@/components/ui/study-plan";
import type { StudyPlan } from "@/lib/study-plan";

type Saved = { id: string; planData: StudyPlan; completedTasks: string[] };

export default function SavedStudyPlanDetailPage() {
  const params = useParams<{ id: string }>();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/saved-study-plans", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load this plan.");
        const item = (data.plans ?? []).find((entry: Saved) => entry.id === params.id);
        if (!item) throw new Error("This saved plan could not be found.");
        if (active) setSaved(item);
      })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "Could not load this plan."); });
    return () => { active = false; };
  }, [params.id]);

  return <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
    <Link href="/study-plans" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft size={16}/> Saved plans</Link>
    {error ? <p role="alert" className="py-12 text-center text-sm text-destructive">{error}</p> : saved ? <StudyPlanView plan={saved.planData} savedPlanId={saved.id} initialDone={saved.completedTasks}/> : <p className="py-12 text-center text-sm text-muted-foreground">Loading saved plan…</p>}
  </main>;
}
