import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Logo, Icon } from "../_ui";
import { SideNav, MobileNav } from "../_nav";
import { ThemeToggle } from "../_theme";
import { AccountMenu } from "../_account";
import { currentUser, touchSession } from "@/lib/session";

// The signed-in application.
//
// This is where a session is actually verified. The middleware only looked at
// whether a cookie existed — it runs on the Edge and cannot reach the
// database. Here the cookie is resolved to an account, and anything that does
// not resolve is sent back to sign in with its cookie still set but useless.

// Tailoring a CV, drafting a cover letter and grading an interview answer are
// all a single model call, and a slow one. Vercel's default is ten seconds,
// which they would exceed; sixty is the most its free plan allows.
//
// Loop runs are not covered by this and never could be — they are one call
// per job found. Those go to the worker instead; see runner.ts.
export const maxDuration = 60;

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");

  // Keep an active session from expiring underneath someone mid-search.
  await touchSession();

  return (
    <div className="shell">
      <aside className="sidebar">
        <Logo />
        <SideNav />
        <div className="sidebar-foot">
          <ThemeToggle />
          <AccountMenu name={user.name} email={user.email} />
        </div>
      </aside>

      {/* Mobile header */}
      <div className="mobile-header">
        <Logo />
        <details className="mobile-menu">
          <summary aria-label="Menu"><Icon.menu /></summary>
          <div className="mobile-menu-panel">
            <MobileNav />
            <div style={{ padding: "8px 4px 2px", borderTop: "1px solid var(--border)", marginTop: 6 }}>
              <ThemeToggle />
              <AccountMenu name={user.name} email={user.email} />
            </div>
          </div>
        </details>
      </div>

      <div className="main">{children}</div>
    </div>
  );
}
