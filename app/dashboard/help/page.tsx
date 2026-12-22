import type { Metadata } from "next";
import { HelpCenter } from "@/components/dashboard/HelpCenter";

export const metadata: Metadata = { title: "Help center" };

export default function Page() {
  return <HelpCenter />;
}
