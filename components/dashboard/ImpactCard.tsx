"use client";

import { Check, Copy, Download, Share2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { CardHeader, IconChip } from "@/components/ui/primitives";
import { impactFileName, impactSvg, impactText, type Impact } from "@/lib/impact";

/** Renders the SVG share image to a PNG in the browser; nothing is uploaded anywhere. */
async function svgToPngBlob(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not render the image."));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 630;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not create the image."))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ImpactCard({ impact }: { impact: Impact }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(impactText(impact));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      toast({ tone: "success", title: "Summary copied" });
    } catch {
      toast({ tone: "error", title: "Couldn't copy", description: "Your browser blocked clipboard access." });
    }
  };

  const download = async () => {
    setBusy(true);
    try {
      const blob = await svgToPngBlob(impactSvg(impact));
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = impactFileName(impact);
      a.click();
      URL.revokeObjectURL(href);
    } catch (err) {
      toast({ tone: "error", title: "Couldn't create the image", description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack" aria-label="Shareable impact card">
      <CardHeader icon={<IconChip tone="blue"><Share2 size={17} /></IconChip>} title="Share your impact" sub="A summary you can paste or download as an image. It contains only these totals." />
      <p className="small" style={{ margin: 0, whiteSpace: "pre-line" }} data-testid="impact-text">{impactText(impact)}</p>
      <div className="btn-row">
        <Button onClick={() => void copy()} icon={copied ? <Check size={15} /> : <Copy size={15} />}>{copied ? "Copied" : "Copy summary"}</Button>
        <Button onClick={() => void download()} loading={busy} icon={<Download size={15} />}>Download image</Button>
      </div>
    </section>
  );
}
