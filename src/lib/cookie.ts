// The session cookie's name, and nothing else.
//
// Its own file because the middleware needs it, and the middleware runs on
// the Edge runtime where node:crypto does not exist. Importing it from
// lib/session.ts would drag scrypt, Prisma and the rest of Node into a bundle
// that cannot have them.
export const COOKIE = "jobloop_session";
