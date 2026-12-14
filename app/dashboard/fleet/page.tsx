import type { Metadata } from "next";
import { FleetPage } from "@/components/dashboard/AccountPages";

export const metadata: Metadata = { title: "Fleet DNA" };

export default function Page() {
  return <FleetPage />;
}
