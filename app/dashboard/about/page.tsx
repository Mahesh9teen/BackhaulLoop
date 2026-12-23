import type { Metadata } from "next";
import { UnderTheHoodPage } from "@/components/dashboard/UnderTheHoodPage";

export const metadata: Metadata = { title: "Under the hood" };

export default function Page() {
  return <UnderTheHoodPage />;
}
