import type { Metadata } from "next";
import { DevelopersPage } from "@/components/dashboard/DevelopersPage";

export const metadata: Metadata = { title: "Developers" };

export default function Page() {
  return <DevelopersPage />;
}
