import type { Metadata } from "next";
import { JudgesPage } from "@/components/dashboard/JudgesPage";

export const metadata: Metadata = { title: "For judges" };

export default function Page() {
  return <JudgesPage />;
}
