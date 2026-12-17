import type { Metadata } from "next";
import { NotificationSettingsPage } from "@/components/dashboard/NotificationSettings";

export const metadata: Metadata = { title: "Notifications" };

export default function Page() {
  return <NotificationSettingsPage />;
}
