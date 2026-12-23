import { readFileSync } from "fs";
import path from "path";
import type { jsPDF } from "jspdf";

// jsPDF's built-in Helvetica is a *metric table*, not a font — viewers
// substitute their own bold face, which is wider, so measured positions drift
// and bold text overlaps. Embedding a real font makes what we measure exactly
// what every viewer draws. Liberation Sans ships with pdfjs-dist and is
// metric-compatible with Arial/Helvetica.
let cached: { regular: string; bold: string } | null = null;

function loadFonts() {
  if (cached) return cached;
  const dir = path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts");
  cached = {
    regular: readFileSync(path.join(dir, "LiberationSans-Regular.ttf")).toString("base64"),
    bold: readFileSync(path.join(dir, "LiberationSans-Bold.ttf")).toString("base64"),
  };
  return cached;
}

/** Embed the font and return the family to render with (falls back to helvetica). */
export function embedFont(doc: jsPDF): string {
  try {
    const f = loadFonts();
    doc.addFileToVFS("LiberationSans-Regular.ttf", f.regular);
    doc.addFont("LiberationSans-Regular.ttf", "Liberation", "normal");
    doc.addFileToVFS("LiberationSans-Bold.ttf", f.bold);
    doc.addFont("LiberationSans-Bold.ttf", "Liberation", "bold");
    return "Liberation";
  } catch {
    return "helvetica";
  }
}
