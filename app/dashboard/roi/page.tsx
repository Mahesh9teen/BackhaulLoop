import type { Metadata } from "next";
import { RoiCalculator } from "@/components/dashboard/RoiCalculator";

export const metadata: Metadata = { title: "ROI calculator" };

export default function Page() {
  return <RoiCalculator />;
}
