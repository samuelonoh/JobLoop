"use client";

import { useEffect, useState } from "react";
import { Icon } from "./_ui";

// Light/dark toggle. Persists to localStorage; the <head> script applies the
// saved choice before paint so there's no flash.
export function ThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const t = (document.documentElement.getAttribute("data-theme") as "light" | "dark") || "light";
    setTheme(t);
  }, []);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("theme", next); } catch { /* ignore */ }
  };
  return (
    <button onClick={toggle} className="theme-toggle" aria-label="Toggle light/dark theme" type="button">
      {/* Drawn, not emoji: an emoji falls back to a blank box wherever the
          font is missing, and it never matches the rest of the icon set. */}
      {theme === "dark" ? <><Icon.sun size={15} />Light mode</> : <><Icon.moon size={15} />Dark mode</>}
    </button>
  );
}
