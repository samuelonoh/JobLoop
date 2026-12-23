/* Pure-SVG charts, server-rendered. Direct-labeled (no hover needed),
 * themed via CSS vars, colorblind-validated categorical set. */

const fmtPct = (n: number) => `${Math.round(n)}%`;

/* ---- Conversion funnel: ordered stages, horizontal bars ---- */
export function Funnel({ stages }: { stages: { label: string; value: number }[] }) {
  const max = Math.max(1, ...stages.map((s) => s.value));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {stages.map((s, i) => {
        const w = (s.value / max) * 100;
        const prev = i > 0 ? stages[i - 1].value : s.value;
        const conv = i > 0 && prev > 0 ? (s.value / prev) * 100 : null;
        return (
          <div key={s.label}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 5 }}>
              <span style={{ color: "var(--ink-2)", fontWeight: 600 }}>{s.label}</span>
              <span style={{ color: "var(--muted)" }}>
                <b style={{ color: "var(--ink)" }}>{s.value}</b>
                {conv !== null && <span style={{ marginLeft: 8, fontSize: 12 }}>{fmtPct(conv)} →</span>}
              </span>
            </div>
            <div style={{ height: 14, background: "var(--surface-3)", borderRadius: 7, overflow: "hidden" }}>
              <div style={{
                height: "100%", width: `${Math.max(w, 2)}%`, borderRadius: 7,
                background: `color-mix(in oklab, var(--brand) ${100 - i * 13}%, #ff8f6b)`,
              }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---- Score distribution histogram: color by fit band ---- */
export function ScoreHistogram({ buckets }: { buckets: { label: string; value: number; band: "low" | "mid" | "high" }[] }) {
  const max = Math.max(1, ...buckets.map((b) => b.value));
  const color = { low: "var(--faint)", mid: "var(--amber)", high: "var(--green)" };
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 150, paddingTop: 8 }}>
      {buckets.map((b) => (
        <div key={b.label} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, height: "100%", justifyContent: "flex-end" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)" }}>{b.value}</div>
          <div style={{
            width: "100%", height: `${(b.value / max) * 100}%`, minHeight: b.value > 0 ? 6 : 2,
            background: b.value > 0 ? color[b.band] : "var(--surface-3)", borderRadius: "5px 5px 2px 2px",
          }} />
          <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{b.label}</div>
        </div>
      ))}
    </div>
  );
}

/* ---- Horizontal category bars (sources), direct-labeled ---- */
export function CategoryBars({ rows }: { rows: { label: string; value: number; sub?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const colors = ["#2f6bff", "#ff5a5f", "#14a06b", "#7c5cff", "#c7871b"];
  if (rows.length === 0) return <div className="hint">No data yet.</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {rows.map((r, i) => (
        <div key={r.label}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 5 }}>
            <span style={{ fontWeight: 600, color: "var(--ink-2)", textTransform: "capitalize" }}>{r.label}</span>
            <span style={{ color: "var(--muted)" }}><b style={{ color: "var(--ink)" }}>{r.value}</b>{r.sub && <span style={{ marginLeft: 8, fontSize: 12 }}>{r.sub}</span>}</span>
          </div>
          <div style={{ height: 12, background: "var(--surface-3)", borderRadius: 6, overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${Math.max((r.value / max) * 100, 3)}%`, background: colors[i % colors.length], borderRadius: 6 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---- Weekly activity columns ---- */
export function WeeklyBars({ weeks }: { weeks: { label: string; value: number }[] }) {
  const max = Math.max(1, ...weeks.map((w) => w.value));
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 120 }}>
      {weeks.map((w) => (
        <div key={w.label} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, height: "100%", justifyContent: "flex-end" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: w.value > 0 ? "var(--ink)" : "var(--faint)" }}>{w.value}</div>
          <div title={`${w.value} matched`} style={{
            width: "100%", maxWidth: 34, height: `${(w.value / max) * 100}%`, minHeight: w.value > 0 ? 5 : 2,
            background: w.value > 0 ? "var(--blue)" : "var(--surface-3)", borderRadius: "5px 5px 2px 2px",
          }} />
          <div style={{ fontSize: 11, color: "var(--muted)" }}>{w.label}</div>
        </div>
      ))}
    </div>
  );
}

// Two series at once: what the loops found, and what you actually sent.
//
// The old weekly chart showed matches alone, which only ever says "the
// scrapers ran". The gap between found and applied is the thing worth
// seeing — that gap is the backlog.
export function TrendBars({
  weeks,
}: {
  weeks: { label: string; found: number; applied: number; replies: number }[];
}) {
  const max = Math.max(1, ...weeks.map((w) => Math.max(w.found, w.applied)));
  return (
    <div className="trend">
      <div className="trend-plot">
        {weeks.map((w) => (
          <div key={w.label} className="trend-week">
            <div className="trend-bars">
              {/* A week with nothing in it draws nothing — a minimum bar
                  height would make an empty week look like a quiet one. */}
              <span
                className={`trend-bar trend-found${w.found ? "" : " is-zero"}`}
                style={{ height: w.found ? `${(w.found / max) * 100}%` : 0 }}
                title={`${w.found} jobs found`}
              />
              <span
                className={`trend-bar trend-applied${w.applied ? "" : " is-zero"}`}
                style={{ height: w.applied ? `${(w.applied / max) * 100}%` : 0 }}
                title={`${w.applied} applications sent, ${w.replies} replied`}
              >
                {w.replies > 0 && (
                  <span
                    className="trend-replies"
                    style={{ height: `${(w.replies / Math.max(1, w.applied)) * 100}%` }}
                    title={`${w.replies} replies`}
                  />
                )}
              </span>
            </div>
            <span className="trend-label">{w.label}</span>
          </div>
        ))}
      </div>
      <div className="trend-key">
        <span><i className="k-found" />Jobs found</span>
        <span><i className="k-applied" />Applied</span>
        <span><i className="k-replies" />Replied</span>
      </div>
    </div>
  );
}
