import type { Metadata } from "next";
import { OperationsDashboard } from "@/components/dashboard/OperationsDashboard";

export const metadata: Metadata = { title: "Delivery operations" };

export default function Page() {
  return <OperationsDashboard />;
}
