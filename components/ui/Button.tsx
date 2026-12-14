import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

type Variant = "default" | "primary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

interface Common {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  iconRight?: ReactNode;
  loading?: boolean;
  block?: boolean;
  className?: string;
  children?: ReactNode;
}

const classes = ({ variant = "default", size = "md", block, className }: Common) =>
  cn("btn", variant !== "default" && variant, size === "sm" && "small", size === "lg" && "lg", block && "block", className);

export function Button({
  variant,
  size,
  icon,
  iconRight,
  loading,
  block,
  className,
  children,
  disabled,
  ...rest
}: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={classes({ variant, size, block, className })}
      disabled={disabled || loading}
      data-loading={loading ? "true" : undefined}
      aria-busy={loading || undefined}
    >
      {loading ? <span className="spinner" aria-hidden="true" /> : icon}
      {children}
      {!loading && iconRight}
    </button>
  );
}

export function ButtonLink({
  href,
  variant,
  size,
  icon,
  iconRight,
  block,
  className,
  children,
}: Common & { href: string }) {
  return (
    <Link href={href} className={classes({ variant, size, block, className })}>
      {icon}
      {children}
      {iconRight}
    </Link>
  );
}
