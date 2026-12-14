import type { Metadata } from "next";
import { LedgerPage } from "@/components/dashboard/AccountPages";

export const metadata: Metadata = { title: "Savings ledger" };

export default function Page() {
  return <LedgerPage />;
}
