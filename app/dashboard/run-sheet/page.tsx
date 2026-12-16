import type { Metadata } from "next";
import { RunSheetPage } from "@/components/dashboard/AccountPages";

export const metadata: Metadata = { title: "Run sheet" };

export default function Page() {
  return <RunSheetPage />;
}
