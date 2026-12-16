import type { Metadata } from "next";
import { SharedTrackingView } from "@/components/track/SharedTrackingView";

// A bearer link: never indexed, and the token is not echoed in the title.
export const metadata: Metadata = {
  title: "Track your delivery",
  robots: { index: false, follow: false, nocache: true },
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SharedTrackingView token={token} />;
}
