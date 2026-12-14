import { Repeat2 } from "lucide-react";
import Link from "next/link";

export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true">
      <Repeat2 size={Math.round(size * 0.55)} strokeWidth={2.4} />
    </span>
  );
}

export function Logo({ href = "/", className = "l-brand" }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={className} aria-label="BackhaulLoop home">
      <LogoMark />
      <span className="logo-text">
        Backhaul<span>Loop</span>
      </span>
    </Link>
  );
}
