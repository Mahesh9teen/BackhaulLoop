import { ShieldCheck, Wallet, Lock } from "lucide-react";

/** Decorative product preview: empty return legs turning into pooled loops. Purely illustrative. */
export function HeroVisual() {
  return (
    <div className="visual" aria-hidden="true">
      <div className="chip-float a">
        <span className="icon-chip"><Wallet size={16} /></span>
        <div><b>$32.61 saved</b><span>4 loops pooled today</span></div>
      </div>
      <div className="chip-float b">
        <span className="icon-chip amber"><Lock size={16} /></span>
        <div><b>Zone B → Zone E</b><span>Exact address locked</span></div>
      </div>
      <div className="chip-float c">
        <span className="icon-chip violet"><ShieldCheck size={16} /></span>
        <div><b>Cargo-safe</b><span>Florals ≠ compost</span></div>
      </div>

      <div className="visual-frame">
        <div className="window-bar">
          <i /><i /><i />
          <span className="url">backhaulloop.app/dashboard/simulator</span>
        </div>
        <div className="visual-map">
          <svg viewBox="0 0 520 380" role="presentation">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
              <line key={`v${i}`} x1={i * 58} x2={i * 58} y1={0} y2={380} stroke="var(--map-grid)" />
            ))}
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <line key={`h${i}`} x1={0} x2={520} y1={i * 58} y2={i * 58} stroke="var(--map-grid)" />
            ))}
            {[[110, 120], [250, 70], [390, 140], [200, 270], [380, 285]].map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={66} fill="var(--map-zone-fill)" stroke="var(--map-zone-stroke)" strokeDasharray="5 6" />
            ))}
            <path className="hv-leg empty" d="M40 300 C 120 250, 190 200, 270 188 S 420 110, 488 70" />
            <path className="hv-leg empty" d="M60 70 C 140 120, 210 150, 300 205 S 420 320, 480 330" />
            <path className="hv-leg pooled" pathLength={1} style={{ ["--len" as string]: 1 }} d="M44 196 C 120 190, 200 230, 280 236 S 410 220, 484 196" />
            <path className="hv-leg pooled" pathLength={1} style={{ ["--len" as string]: 1, animationDelay: "0.5s" }} d="M120 330 C 160 270, 190 190, 260 150 S 350 60, 408 38" />
            {[[44, 196, "#2dd4bf"], [484, 196, "#5eead4"], [120, 330, "#7c9cff"], [408, 38, "#fbbf24"], [280, 236, "#2dd4bf"]].map(([x, y, c], i) => (
              <g key={i}>
                <circle className="hv-pulse" cx={x as number} cy={y as number} r={10} fill={c as string} opacity={0.35} style={{ animationDelay: `${i * 0.4}s` }} />
                <circle cx={x as number} cy={y as number} r={6.5} fill={c as string} stroke="var(--map-halo)" strokeWidth={2.5} />
              </g>
            ))}
          </svg>
        </div>
        <div className="row-between" style={{ padding: "12px 16px", borderTop: "1px solid var(--border)", gap: 8 }}>
          <span className="small muted" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 22, borderTop: "3px dashed var(--leg-empty)" }} /> Empty return leg
          </span>
          <span className="small muted" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 22, borderTop: "4px solid var(--leg-pooled)", borderRadius: 4 }} /> Pooled loop
          </span>
        </div>
      </div>
    </div>
  );
}
