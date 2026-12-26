import type { Metadata } from "next";
import { SchedulesPage } from "@/components/account/Schedules";

export const metadata: Metadata = { title: "Recurring schedules" };

export default function Page() {
  return <SchedulesPage />;
}
