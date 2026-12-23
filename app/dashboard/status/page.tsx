import type { Metadata } from "next";
import { ReliabilityPage } from "@/components/dashboard/ReliabilityPage";

export const metadata: Metadata = { title: "Reliability" };

export default function Page() {
  return <ReliabilityPage />;
}
