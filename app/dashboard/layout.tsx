import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { AccountProvider } from "@/components/shell/AccountProvider";

export const metadata: Metadata = { title: { default: "Dashboard", template: "%s · BackhaulLoop" } };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AccountProvider>
      <AppShell>{children}</AppShell>
    </AccountProvider>
  );
}
