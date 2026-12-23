import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "JobLoop — automated job search",
  description: "Loop → Match → Application. AI scores every job against your CV.",
};

// Applied before paint so a saved dark theme doesn't flash light.
const themeScript = `(function(){try{var t=localStorage.getItem('theme');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t);}catch(e){}})();`;

// The document, and nothing else. The signed-in shell — sidebar, nav, theme
// toggle — lives in (app)/layout.tsx, because the sign-in pages must not show
// an app frame around a person who cannot yet use it.
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Nunito+Sans:ital,opsz,wght@0,6..12,400;0,6..12,500;0,6..12,600;0,6..12,700;0,6..12,800;0,6..12,900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
