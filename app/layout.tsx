import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { ReactNode } from "react";
import { Providers } from "@/components/motion/Providers";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/shell.css";
import "./styles/landing.css";
import "./styles/motion.css";
import "./styles/canvas.css";

export const metadata: Metadata = {
  title: { default: "BackhaulLoop: fill every empty return trip", template: "%s · BackhaulLoop" },
  description:
    "Match an empty delivery van's return trip with another local small business's waiting delivery along the exact same road, with automated cargo-safety and blind competitor privacy.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f8fafc" };

// Runs before paint so the saved theme never flashes. Light is the default.
const THEME_SCRIPT = `try{var t=localStorage.getItem('bhl-theme');document.documentElement.dataset.theme=t==='dark'?'dark':'light'}catch(e){document.documentElement.dataset.theme='light'}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
