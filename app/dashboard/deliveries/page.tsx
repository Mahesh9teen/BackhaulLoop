import type { Metadata } from "next";
import { DeliveriesPage } from "@/components/dashboard/AccountPages";

export const metadata: Metadata = { title: "Deliveries" };

export default function Page() {
  return <DeliveriesPage />;
}
