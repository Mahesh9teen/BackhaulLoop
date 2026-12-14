import type { Metadata } from "next";
import { Studio } from "@/components/studio/Studio";
import { PageHead } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Route studio" };

export default function Page() {
  return (
    <>
      <PageHead title="Route studio" description="A pan-and-zoom canvas for the road home and the delivery pins. Draw a return route, drop pins, and see instantly whether the corridor rules would match them. No login needed." />
      <Studio />
    </>
  );
}
