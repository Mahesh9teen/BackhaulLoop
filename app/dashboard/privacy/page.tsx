import type { Metadata } from "next";
import { PrivacyDataPage } from "@/components/dashboard/AccountPages";

export const metadata: Metadata = { title: "Privacy & data" };

export default function Page() {
  return <PrivacyDataPage />;
}
