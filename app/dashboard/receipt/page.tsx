import type { Metadata } from "next";
import { ReceiptPage } from "@/components/dashboard/ReceiptPage";

export const metadata: Metadata = { title: "Delivery receipt" };

export default function Page() {
  return <ReceiptPage />;
}
