export interface Impact {
  title: string;
  loops: number;
  savedUsd: number;
  emptyKm: number;
  co2Kg: number;
  /** Short honesty line printed on the card, e.g. "Illustrative demo scenario". */
  note: string;
  /** What the dollar figure means; defaults to "saved". */
  valueLabel?: string;
}

const usd = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
const one = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

export function impactText(i: Impact): string {
  return [
    `${i.title}`,
    `${i.loops} pooled loop${i.loops === 1 ? "" : "s"} · ${usd(i.savedUsd)} ${i.valueLabel ?? "saved"} · ${one(i.emptyKm)} empty km put to work · ${one(i.co2Kg)} kg CO₂ avoided`,
    i.note,
    "Made with BackhaulLoop",
  ].join("\n");
}

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** A 1200x630 share image as SVG. All text is escaped and the file uses only system fonts, so it renders anywhere. */
export function impactSvg(i: Impact): string {
  const stats: Array<[string, string]> = [
    [String(i.loops), i.loops === 1 ? "pooled loop" : "pooled loops"],
    [usd(i.savedUsd), i.valueLabel ?? "saved"],
    [one(i.emptyKm), "empty km used"],
    [one(i.co2Kg), "kg CO₂ avoided"],
  ];
  const cells = stats
    .map(([value, label], n) => {
      const x = 70 + n * 270;
      return `<text x="${x}" y="360" font-size="64" font-weight="700" fill="#ffffff">${escapeXml(value)}</text><text x="${x}" y="402" font-size="24" fill="#b9bfd0">${escapeXml(label)}</text>`;
    })
    .join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">`,
    `<rect width="1200" height="630" fill="#17191d"/>`,
    `<rect x="0" y="0" width="1200" height="10" fill="#8b5cf6"/>`,
    `<text x="70" y="120" font-size="28" fill="#a78bfa" font-weight="600">BackhaulLoop</text>`,
    `<text x="70" y="210" font-size="52" font-weight="700" fill="#ffffff">${escapeXml(clip(i.title, 38))}</text>`,
    cells,
    `<text x="70" y="520" font-size="22" fill="#b9bfd0">${escapeXml(clip(i.note, 90))}</text>`,
    `<text x="70" y="575" font-size="22" fill="#7f869b">Empty return trips, filled.</text>`,
    `</svg>`,
  ].join("");
}

export function impactFileName(i: Impact): string {
  const slug = i.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return `backhaulloop-${slug || "impact"}.png`;
}
