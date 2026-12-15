import type { Metadata } from "next";
import { ValidationDashboard } from "@/components/dashboard/ValidationDashboard";

export const metadata: Metadata = { title: "Problem validation" };

export default function Page() {
  return <ValidationDashboard />;
}
