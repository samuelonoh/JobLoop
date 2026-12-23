// Download links for server-rendered PDFs (fonts embedded, so no viewer drift).
export function PdfLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} className="btn btn-sm btn-ghost" download>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 21h16" />
      </svg>
      {label}
    </a>
  );
}
