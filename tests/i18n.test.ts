// @vitest-environment happy-dom
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LanguageSwitcher } from "@/components/shell/LanguageSwitcher";
import { CardHeader, EmptyState, PageHead } from "@/components/ui/primitives";
import { detectLocale, ES, isLocale, LOCALE_KEY, translate } from "@/lib/i18n";
import { useI18n } from "@/lib/useI18n";

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("translate", () => {
  it("returns Spanish when it exists, and the English text otherwise", () => {
    expect(translate("es", "Overview")).toBe("Resumen");
    expect(translate("es", "A string nobody translated")).toBe("A string nobody translated");
    expect(translate("en", "Overview")).toBe("Overview");
  });
  it("fills placeholders in either language and leaves unknown ones visible", () => {
    expect(translate("en", "Resend in {n}s", { n: 5 })).toBe("Resend in 5s");
    expect(translate("es", "Resend in {n}s", { n: 5 })).toBe("Reenviar en 5 s");
    expect(translate("es", "We sent a {n}-digit code to {email}. It can take a minute.", { n: 6, email: "a@b.c" })).toBe("Enviamos un código de 6 dígitos a a@b.c. Puede tardar un minuto.");
    expect(translate("en", "Hello {who}", {})).toBe("Hello {who}");
  });
  it("picks the saved language, else the browser's, else English", () => {
    expect(detectLocale("es", "en-US")).toBe("es");
    expect(detectLocale("en", "es-MX")).toBe("en");
    expect(detectLocale(null, "es-MX")).toBe("es");
    expect(detectLocale(null, "ES")).toBe("es");
    expect(detectLocale(null, "fr-FR")).toBe("en");
    expect(detectLocale("klingon", undefined)).toBe("en");
    expect(isLocale("es")).toBe(true);
    expect(isLocale("de")).toBe(false);
  });
});

describe("the Spanish dictionary", () => {
  it("has no empty entries, no stray spaces in keys, and the same placeholders as the English text", () => {
    for (const [en, es] of Object.entries(ES)) {
      expect(es.trim().length, en).toBeGreaterThan(0);
      expect(en, `key "${en}"`).toBe(en.trim());
      expect(placeholders(es), en).toEqual(placeholders(en));
    }
  });

  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" || name === ".next" ? [] : walk(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
  const sources = ["components", "app"].flatMap((d) => walk(join(process.cwd(), d)));

  it("covers every t(\"…\") call in the source, so a translated screen cannot silently lose its Spanish", () => {
    const missing: string[] = [];
    for (const file of sources) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) {
        const key = m[1].replace(/\\"/g, '"');
        if (!(key in ES)) missing.push(`${file.replace(process.cwd(), "")}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("covers every navigation label and badge in the shell", () => {
    const shell = readFileSync(join(process.cwd(), "components", "shell", "AppShell.tsx"), "utf8");
    const navSource = shell.slice(shell.indexOf("const WORKSPACE"), shell.indexOf("const ALL"));
    const labels = [...navSource.matchAll(/(?:label|badge): "([^"]+)"/g)].map((m) => m[1]);
    expect(labels.length).toBeGreaterThan(20);
    expect(labels.filter((l) => !(l in ES))).toEqual([]);
  });

  it("covers the title and description of every account page that renders a PageHead with plain strings", () => {
    const missing: string[] = [];
    for (const file of sources) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/<PageHead title="([^"]+)"(?: description="([^"]+)")?/g)) {
        if (!file.includes("Account") && !file.includes("Schedules") && !file.includes("Receipt") && !file.includes("Privacy") && !file.includes("Analytics") && !file.includes("Notification") && !file.includes("Statements")) continue;
        for (const s of [m[1], m[2]]) if (s && !(s in ES)) missing.push(s);
      }
    }
    expect(missing).toEqual([]);
  });
});

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); });
const render = async (node: Parameters<Root["render"]>[0]) => { await act(async () => root.render(node)); await flush(); };

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.removeItem(LOCALE_KEY);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); window.localStorage.removeItem(LOCALE_KEY); });

describe("translated components", () => {
  it("shows English by default and Spanish once chosen, across page heads, cards and empty states", async () => {
    const page = () => createElement("div", null,
      createElement(PageHead, { title: "Deliveries", description: "Post something that needs to move. Exact pickup and drop-off stay private until a driver and you both accept." }),
      createElement(CardHeader, { title: "Download your data", sub: "Permanent. There is no undo." }),
      createElement(EmptyState, { icon: null, title: "Sign in to manage your fleet" }),
      createElement(LanguageSwitcher));
    await render(page());
    expect(container.querySelector("h1")?.textContent).toBe("Deliveries");
    const select = container.querySelector("select")!;
    expect(select.value).toBe("en");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "es");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
    expect(window.localStorage.getItem(LOCALE_KEY)).toBe("es");
    expect(container.querySelector("h1")?.textContent).toBe("Entregas");
    expect(container.querySelector("h1 + p")?.textContent).toContain("Publica algo que necesite moverse");
    expect(container.textContent).toContain("Descarga tus datos");
    expect(container.textContent).toContain("Permanente. No se puede deshacer.");
    expect(container.textContent).toContain("Inicia sesión para gestionar tu flota");
    expect(container.querySelector("select")!.getAttribute("aria-label")).toBe("Idioma");
  });

  it("leaves text that has no translation, and non-string content, untouched", async () => {
    window.localStorage.setItem(LOCALE_KEY, "es");
    await render(createElement("div", null,
      createElement(PageHead, { title: "Some untranslated page", description: createElement("em", null, "custom node") }),
      createElement(CardHeader, { title: createElement("span", null, "node title") })));
    expect(container.querySelector("h1")?.textContent).toBe("Some untranslated page");
    expect(container.querySelector("em")?.textContent).toBe("custom node");
    expect(container.querySelector(".card-title")?.textContent).toBe("node title");
  });

  it("exposes t() and the current language to any component", async () => {
    function Probe() { const { t, locale } = useI18n(); return createElement("p", null, `${locale}:${t("Sign in")}`); }
    window.localStorage.setItem(LOCALE_KEY, "es");
    await render(createElement(Probe));
    expect(container.textContent).toBe("es:Iniciar sesión");
  });
});
