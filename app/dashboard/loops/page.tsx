import type { Metadata } from "next";
import { LoopsPage } from "@/components/dashboard/AccountPages";

export const metadata: Metadata = { title: "My loops" };

export default function Page() {
  return <LoopsPage />;
}
