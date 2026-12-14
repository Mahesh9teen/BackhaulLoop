import type { Metadata } from "next";
import { RoutesPage } from "@/components/dashboard/AccountPages";

export const metadata: Metadata = { title: "Return trips" };

export default function Page() {
  return <RoutesPage />;
}
