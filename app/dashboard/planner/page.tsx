import type { Metadata } from "next";
import { FeasibilityPlanner } from "@/components/dashboard/FeasibilityPlanner";

export const metadata: Metadata = { title: "Delivery feasibility" };

export default function Page() {
  return <FeasibilityPlanner />;
}
