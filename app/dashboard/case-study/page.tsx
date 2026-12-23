import type { Metadata } from "next";
import { CaseStudyPage } from "@/components/dashboard/CaseStudyPage";

export const metadata: Metadata = { title: "Case study" };

export default function Page() {
  return <CaseStudyPage />;
}
