import type { Metadata } from "next";
import { StatementsPage } from "@/components/dashboard/StatementsView";

export const metadata: Metadata = { title: "Statements" };

export default function Page() {
  return <StatementsPage />;
}
