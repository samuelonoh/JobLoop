import { chromium, type Page } from "playwright-core";
import { db, SELF } from "./db";

// Assisted apply: open the job in a real browser, best-effort prefill known
// fields from your Profile, then hand control to you. NEVER auto-submits.

// Resolve a local Chromium. Override with CHROMIUM_PATH if yours differs.
function chromiumPath(): string {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const home = process.env.HOME ?? "";
  return `${home}/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome`;
}

type Answer = { q: string; a: string };

export async function assistApply(matchId: string, cvRef?: string): Promise<void> {
  const match = await db.match.findUnique({ where: { id: matchId } });
  if (!match) throw new Error(`match ${matchId} not found`);
  const profile = await db.profile.findFirst();
  if (!profile) throw new Error("no profile; run `npm run seed` first");

  // Resolve which CV variant this application uses (id or label; null = Primary).
  const allCvs = await db.cv.findMany({ orderBy: { createdAt: "asc" } });
  let cvId: string | null = null;
  if (cvRef) {
    const picked = allCvs.find((c) => c.id === cvRef || c.label.toLowerCase() === cvRef.toLowerCase());
    if (!picked) throw new Error(`CV "${cvRef}" not found. Variants: Primary, ${allCvs.map((c) => c.label).join(", ") || "(none)"}`);
    cvId = picked.id;
  }
  console.log(`CV: ${cvId ? allCvs.find((c) => c.id === cvId)!.label : "Primary"}`);
  if (!cvRef && allCvs.length) console.log(`  (A/B available: Primary, ${allCvs.map((c) => c.label).join(", ")} — pass one as 2nd arg)`);

  const answers: Answer[] = safeParse(profile.answers);
  const [firstName, ...rest] = (profile.fullName || "").split(" ");
  const lastName = rest.join(" ");

  const browser = await chromium.launch({
    executablePath: chromiumPath(),
    headless: false,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext();
  const page = await context.newPage();

  console.log(`opening ${match.jobUrl}`);
  await page.goto(match.jobUrl, { waitUntil: "domcontentloaded" }).catch(() => {});

  await prefill(page, {
    firstName,
    lastName,
    fullName: profile.fullName,
    email: profile.email,
    phone: profile.phone,
  });

  await injectPanel(page, answers, match.title, match.company);

  // Record an assisted application attempt (pending).
  await db.application.upsert({
    where: { matchId },
    update: { method: "assisted", cvId },
    create: { userId: SELF, matchId, method: "assisted", result: "pending", cvId },
  });
  await db.match.update({ where: { id: matchId }, data: { status: "applied" } });

  console.log(
    "Browser open. Review the prefilled fields, finish the form, submit yourself.",
  );
  console.log("Close the browser window when done.");

  // Keep process alive until the user closes the browser.
  await new Promise<void>((resolve) => {
    browser.on("disconnected", () => resolve());
  });
}

// Best-effort fill of the most common identity fields. Wrapped so a missing
// selector never throws.
async function prefill(
  page: Page,
  v: { firstName: string; lastName: string; fullName: string; email: string; phone: string },
): Promise<void> {
  const map: Array<[string, string]> = [
    ['input[type="email"]', v.email],
    ['input[name*="email" i]', v.email],
    ['input[name*="first" i]', v.firstName],
    ['input[name*="last" i]', v.lastName],
    ['input[name*="name" i]:not([name*="first" i]):not([name*="last" i]):not([name*="user" i])', v.fullName],
    ['input[autocomplete="given-name"]', v.firstName],
    ['input[autocomplete="family-name"]', v.lastName],
    ['input[autocomplete="name"]', v.fullName],
    ['input[type="tel"]', v.phone],
    ['input[name*="phone" i]', v.phone],
    ['input[autocomplete="tel"]', v.phone],
  ];
  for (const [sel, val] of map) {
    if (!val) continue;
    try {
      const el = page.locator(sel).first();
      if (await el.count()) {
        const cur = await el.inputValue().catch(() => "x");
        if (!cur) await el.fill(val, { timeout: 1500 });
      }
    } catch {
      // ignore per-field failure
    }
  }
}

// Floating panel with your saved answers, one-click copy. Pure client JS.
async function injectPanel(
  page: Page,
  answers: Answer[],
  title: string,
  company: string,
): Promise<void> {
  await page
    .addInitScript(() => {
      /* no-op placeholder to keep type happy on re-navigation */
    })
    .catch(() => {});
  await page
    .evaluate(
      ({ answers, title, company }) => {
        const panel = document.createElement("div");
        panel.style.cssText =
          "position:fixed;top:12px;right:12px;z-index:2147483647;width:300px;max-height:80vh;overflow:auto;background:#141a27;color:#e6e9ef;font:13px system-ui;border:1px solid #2b4a86;border-radius:10px;padding:12px;box-shadow:0 8px 24px rgba(0,0,0,.4)";
        const h = document.createElement("div");
        h.innerHTML = `<b style="color:#6ea8fe">JobLoop</b> — ${title} @ ${company}<br><span style="color:#8b93a7">Click an answer to copy. You submit.</span><hr style="border-color:#1e2636">`;
        panel.appendChild(h);
        for (const { q, a } of answers) {
          const row = document.createElement("div");
          row.style.cssText =
            "margin:6px 0;padding:6px;background:#0b0f17;border-radius:6px;cursor:pointer";
          row.innerHTML = `<div style="color:#8b93a7">${q}</div><div>${a}</div>`;
          row.onclick = () => {
            navigator.clipboard.writeText(a);
            row.style.outline = "1px solid #6ea8fe";
          };
          panel.appendChild(row);
        }
        document.body.appendChild(panel);
      },
      { answers, title, company },
    )
    .catch(() => {});
}

function safeParse(s: string): Answer[] {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
