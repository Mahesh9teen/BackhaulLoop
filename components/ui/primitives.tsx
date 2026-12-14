import type { ReactNode } from "react";
import { cn } from "./cn";

type Tone = "green" | "red" | "amber" | "blue" | "violet" | "dark";

export function Badge({ tone = "dark", dot, live, children, className }: { tone?: Tone; dot?: boolean; live?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn("badge", tone, className)}>
      {dot && <span className={cn("dot", live && "live")} aria-hidden="true" />}
      {children}
    </span>
  );
}

export function IconChip({ tone, children }: { tone?: "violet" | "amber" | "red" | "blue"; children: ReactNode }) {
  return <span className={cn("icon-chip", tone)} aria-hidden="true">{children}</span>;
}

export function CardHeader({ icon, title, sub, action }: { icon?: ReactNode; title: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card-head">
      <div className="row" style={{ flexWrap: "nowrap", gap: 12, alignItems: "flex-start" }}>
        {icon}
        <div>
          <h3 className="card-title">{title}</h3>
          {sub && <p className="card-sub">{sub}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <IconChip>{icon}</IconChip>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ h = 16, w = "100%", className }: { h?: number; w?: number | string; className?: string }) {
  return <div className={cn("skeleton", className)} style={{ height: h, width: w }} aria-hidden="true" />;
}

export function PageHead({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="btn-row">{actions}</div>}
    </div>
  );
}
