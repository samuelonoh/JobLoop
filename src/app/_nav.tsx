"use client";

import { usePathname } from "next/navigation";
import { Icon } from "./_ui";

const MAIN = [
  { href: "/", label: "Overview", icon: Icon.overview },
  { href: "/loops", label: "Loops", icon: Icon.loops },
  { href: "/matches", label: "Matches", icon: Icon.matches },
  { href: "/tailor", label: "Tailor", icon: Icon.wand },
  { href: "/applications", label: "Applications", icon: Icon.applications },
  { href: "/outreach", label: "Outreach", icon: Icon.mail },
  { href: "/interview", label: "Mock interview", icon: Icon.chat },
  { href: "/coach", label: "Career coach", icon: Icon.compass },
  { href: "/insights", label: "Insights", icon: Icon.chart },
];

const SETUP = [
  { href: "/profile", label: "Profile & CV", icon: Icon.profile },
  { href: "/cvs", label: "CV variants", icon: Icon.doc },
  { href: "/companies", label: "Companies", icon: Icon.building },
];

export function SideNav() {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <>
      <div className="nav-group-label">Workspace</div>
      {MAIN.map((n) => (
        <a key={n.href} href={n.href} className="nav-item" data-active={active(n.href)}>
          <n.icon />
          {n.label}
        </a>
      ))}
      <div className="nav-group-label">Setup</div>
      {SETUP.map((n) => (
        <a key={n.href} href={n.href} className="nav-item" data-active={active(n.href)}>
          <n.icon />
          {n.label}
        </a>
      ))}
    </>
  );
}

// Mobile dropdown nav (inside a <details> in the mobile header).
export function MobileNav() {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <div className="mobile-nav-links">
      {[...MAIN, ...SETUP].map((n) => (
        <a key={n.href} href={n.href} className="nav-item" data-active={active(n.href)}>
          <n.icon />
          {n.label}
        </a>
      ))}
    </div>
  );
}
