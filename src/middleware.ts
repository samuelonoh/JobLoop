import { NextResponse, type NextRequest } from "next/server";
import { COOKIE } from "@/lib/cookie";

// The front door.
//
// Middleware runs on the Edge runtime, which has no Prisma and no Node crypto,
// so this cannot verify a session — it can only see whether a cookie is
// present. That is enough for what it is for: sending signed-out people to the
// sign-in page instead of rendering an app shell they cannot use.
//
// It is not the security boundary. A forged cookie gets past this and then
// finds nothing: every query goes through the scoped client in lib/db.ts,
// which resolves the session properly and throws when there is not one. The
// check here is for the person, the check there is for the attacker.

/** Pages reachable without an account. Everything else needs one. */
const PUBLIC = ["/login", "/signup", "/forgot", "/reset"];

function isPublic(path: string): boolean {
  return PUBLIC.some((p) => path === p || path.startsWith(`${p}/`));
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const signedIn = Boolean(req.cookies.get(COOKIE)?.value);

  // Already signed in and heading for the sign-in page: send them to the app.
  if (signedIn && isPublic(pathname) && pathname !== "/reset") {
    return NextResponse.redirect(new URL("/", req.url));
  }

  if (signedIn || isPublic(pathname)) return NextResponse.next();

  // Remember where they were going, so signing in finishes the journey rather
  // than dumping them on the overview.
  const to = new URL("/login", req.url);
  const wanted = `${pathname}${search}`;
  if (wanted !== "/") to.searchParams.set("next", wanted);
  return NextResponse.redirect(to);
}

export const config = {
  // Everything except Next's own static output, the icon, and the health
  // check — none of which carry anything private.
  matcher: ["/((?!_next/static|_next/image|icon.svg|favicon.ico).*)"],
};
