import type { ReactNode } from "react";

// Just enough Markdown for a chat reply.
//
// The prompt asks for plain text and the model emits `**bold**` and numbered
// lists anyway — which rendered as literal asterisks on the page. A full
// Markdown library is a dependency and an HTML-injection surface for one
// paragraph of model output, so this handles the three things that actually
// turn up and renders everything else as text. Nothing is ever set as HTML.

/** `**bold**` and `` `code` `` inside one line. */
function inline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  // Split on bold or code, keeping the delimiters' contents.
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  parts.forEach((p, i) => {
    if (!p) return;
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) {
      out.push(<b key={`${keyPrefix}b${i}`}>{p.slice(2, -2)}</b>);
    } else if (p.startsWith("`") && p.endsWith("`") && p.length > 2) {
      out.push(<code key={`${keyPrefix}c${i}`}>{p.slice(1, -1)}</code>);
    } else {
      out.push(p);
    }
  });
  return out;
}

const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/;
const BULLET = /^\s*[-*•]\s+(.*)$/;

export function Rich({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];

  let list: { ordered: boolean; items: string[] } | null = null;
  let para: string[] = [];

  const flushPara = () => {
    if (!para.length) return;
    const body = para.join(" ");
    blocks.push(<p key={`p${blocks.length}`}>{inline(body, `p${blocks.length}`)}</p>);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const { ordered, items } = list;
    const key = `l${blocks.length}`;
    const children = items.map((t, i) => <li key={`${key}i${i}`}>{inline(t, `${key}i${i}`)}</li>);
    blocks.push(ordered ? <ol key={key}>{children}</ol> : <ul key={key}>{children}</ul>);
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { flushPara(); flushList(); continue; }

    const n = NUMBERED.exec(line);
    const b = BULLET.exec(line);
    if (n || b) {
      flushPara();
      const ordered = Boolean(n);
      if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
      list.items.push((n ? n[2] : b![1]).trim());
      continue;
    }

    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();

  return <>{blocks}</>;
}
