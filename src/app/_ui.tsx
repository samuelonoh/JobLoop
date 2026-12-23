import type { ReactNode } from "react";

/* Inline icon set — stroke, inherits currentColor. Keeps the bundle tiny
 * and the look consistent (no icon-font dependency). */
type IcoProps = { size?: number };
const svg = (size: number, children: ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export const Icon = {
  overview: ({ size = 18 }: IcoProps) => svg(size, <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>),
  loops: ({ size = 18 }: IcoProps) => svg(size, <><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 4v4h-4" /></>),
  matches: ({ size = 18 }: IcoProps) => svg(size, <><path d="M12 3 4 7v5c0 4.5 3.3 7.3 8 9 4.7-1.7 8-4.5 8-9V7Z" /><path d="m9 12 2 2 4-4" /></>),
  applications: ({ size = 18 }: IcoProps) => svg(size, <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>),
  profile: ({ size = 18 }: IcoProps) => svg(size, <><circle cx="12" cy="8" r="4" /><path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6" /></>),
  bolt: ({ size = 18 }: IcoProps) => svg(size, <path d="M13 2 4 14h7l-1 8 9-12h-7Z" />),
  check: ({ size = 18 }: IcoProps) => svg(size, <path d="m20 6-11 11-5-5" />),
  star: ({ size = 18 }: IcoProps) => svg(size, <path d="m12 3 2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 17.8 6.7 20l1-5.8-4.2-4.1 5.9-.9Z" />),
  doc: ({ size = 18 }: IcoProps) => svg(size, <><path d="M14 3v5h5" /><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /></>),
  play: ({ size = 18 }: IcoProps) => svg(size, <path d="M7 4v16l13-8Z" />),
  pen: ({ size = 18 }: IcoProps) => svg(size, <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />),
  chart: ({ size = 18 }: IcoProps) => svg(size, <><path d="M3 3v18h18" /><rect x="7" y="12" width="3" height="5" rx="0.5" /><rect x="12" y="8" width="3" height="9" rx="0.5" /><rect x="17" y="5" width="3" height="12" rx="0.5" /></>),
  building: ({ size = 18 }: IcoProps) => svg(size, <><rect x="4" y="3" width="16" height="18" rx="1.5" /><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2" /></>),
  mail: ({ size = 18 }: IcoProps) => svg(size, <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>),
  chat: ({ size = 18 }: IcoProps) => svg(size, <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-4-.9L3 21l1-4a8.4 8.4 0 0 1-1-4 8.4 8.4 0 0 1 9-8.4 8.4 8.4 0 0 1 9 8.4Z" />),
  compass: ({ size = 18 }: IcoProps) => svg(size, <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5Z" /></>),
  sun: ({ size = 18 }: IcoProps) => svg(size, <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>),
  moon: ({ size = 18 }: IcoProps) => svg(size, <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />),
  lock: ({ size = 18 }: IcoProps) => svg(size, <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>),
  arrow: ({ size = 18 }: IcoProps) => svg(size, <><path d="M5 12h13" /><path d="m12 5 7 7-7 7" /></>),
  menu: ({ size = 22 }: IcoProps) => svg(size, <><path d="M3 6h18M3 12h18M3 18h18" /></>),
  wand: ({ size = 18 }: IcoProps) => svg(size, <><path d="m15 4 1 2 2 1-2 1-1 2-1-2-2-1 2-1Z" /><path d="M11 9 4 16a1.5 1.5 0 0 0 2 2l7-7" /><path d="m19 13 .7 1.3 1.3.7-1.3.7L19 17l-.7-1.3L17 15l1.3-.7Z" /></>),
};

/* Brand mark — the LoopCV-style rotating loop. */
export function Logo() {
  return (
    <span className="brand">
      <svg className="spin" width="26" height="26" viewBox="0 0 24 24" fill="none"
        stroke="#ff5a5f" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 12a8 8 0 1 1-2.3-5.6" />
        <path d="M20 3v4.5h-4.5" />
      </svg>
      <span>job<span style={{ color: "#ff5a5f" }}>loop</span></span>
    </span>
  );
}

const PILL_LABELS: Record<string, string> = {};
export function StatusPill({ value }: { value: string }) {
  const label = PILL_LABELS[value] ?? value;
  return <span className={`pill pill-${value}`}><span className="dot" />{label}</span>;
}

/* Score ring, colored by band. */
export function ScoreRing({ score, size = 56 }: { score: number; size?: number }) {
  const c = score >= 80 ? "var(--green)" : score >= 60 ? "var(--amber)" : "var(--faint)";
  return (
    <div className="ring" style={{ ["--p" as string]: score, ["--c" as string]: c, ["--sz" as string]: `${size}px` }}>
      <b>{score}</b>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children}</div>;
}
