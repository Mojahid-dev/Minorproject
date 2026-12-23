import type { Metadata } from "next";

import { PlansLibrary } from "@/components/study-plans/plans-library";

export const metadata: Metadata = { title: "Saved plans · Zohra" };

export default function StudyPlansPage() {
  return <PlansLibrary />;
}
