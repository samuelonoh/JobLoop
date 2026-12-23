import { PrismaClient, type Prisma } from "@prisma/client";
import { AsyncLocalStorage } from "node:async_hooks";
import { currentUserId } from "./session";

// Database access, scoped to whoever is logged in.
//
// This file exists because of one failure mode. Every page and action in the
// app queries the database directly, and there are around a hundred of those
// queries. In a single-user app none of them needed a `where` clause naming
// the owner. Adding one to each by hand would work exactly as long as nobody
// ever forgot — and a single miss does not throw, it quietly shows one
// person's CV to another.
//
// So the scoping is not at the call sites. `db` is a request-scoped client
// that injects `userId` into every read, write and delete on every
// tenant-owned model, through a Prisma client extension. A query with no
// `where` at all is scoped; a query with the wrong `where` is corrected.
//
// Reaching across accounts is still possible, but it has to be deliberate:
// import `prisma` instead and the unscoped access is visible in review. The
// only legitimate uses are the auth tables, which belong to no tenant, and
// the loop runner, which iterates accounts on purpose.

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** The raw client. No tenant scoping. Use `db` unless you specifically mean
 *  to cross accounts — see the note above. */
export const prisma = globalForPrisma.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/** Models that belong to one account and are therefore scoped. Anything not
 *  listed here — User, Session, PasswordReset — is left alone. */
const OWNED = new Set([
  "Profile", "Loop", "Match", "Application", "ApplicationEvent",
  "Tailoring", "CoachMessage", "Interview", "Outreach", "Company", "Cv",
]);

type Args = Record<string, unknown>;

/** Stand-in for "whoever is logged in", for the few operations whose `where`
 *  must name a unique row — `update`, `upsert` — and so cannot be left empty
 *  for the extension to fill. The extension overwrites it with the real id, so
 *  the value itself is never used; it is there to satisfy the types and to
 *  read, at the call site, as the scoping it is.
 *
 *      db.profile.update({ where: { userId: SELF }, data })
 */
export const SELF = "@self";

/** Force `userId` into a where clause, replacing any value already there.
 *
 *  Replacing rather than merging is the point: a caller cannot widen the
 *  scope by passing a different userId, deliberately or by copy-paste. */
function scopeWhere(args: Args, userId: string): Args {
  const where = (args.where as Args | undefined) ?? {};
  return { ...args, where: { ...where, userId } };
}

function scopeData(data: unknown, userId: string): unknown {
  if (Array.isArray(data)) return data.map((d) => ({ ...(d as Args), userId }));
  return { ...(data as Args), userId };
}

/** Build a client that can only see one account's rows. */
export function scopedTo(userId: string) {
  return prisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!model || !OWNED.has(model)) return query(args);
          const a = (args ?? {}) as Args;

          switch (operation) {
            // Reads and bulk writes: constrain which rows are visible.
            //
            // groupBy belongs here and was missed once. It does not return
            // rows, it returns counts, so nothing looked obviously wrong —
            // the Overview and Matches pages simply showed totals computed
            // across every account. A leak that arrives as a number is still
            // a leak, and it is harder to spot than one that arrives as a
            // name.
            case "findFirst":
            case "findFirstOrThrow":
            case "findMany":
            case "count":
            case "aggregate":
            case "groupBy":
            case "updateMany":
            case "deleteMany":
              return query(scopeWhere(a, userId) as never);

            // findUnique accepts only unique fields in `where`, so `userId`
            // cannot be added to it — and `query()` re-runs the operation it
            // was called for, so it cannot be turned into a findFirst from
            // here either. Issue a findFirst against the base client instead,
            // with the owner in the where: the same row when you own it, and
            // nothing when you do not.
            case "findUnique":
            case "findUniqueOrThrow": {
              const delegate = (prisma as unknown as Record<string, Record<string, (x: unknown) => Promise<unknown>>>)[
                model.charAt(0).toLowerCase() + model.slice(1)
              ];
              const op = operation === "findUniqueOrThrow" ? "findFirstOrThrow" : "findFirst";
              return delegate[op](scopeWhere(a, userId));
            }

            // Writes: stamp the owner on, and never let one be passed in.
            // The casts are unavoidable — this callback is generic over every
            // model at once, so the arg type here is the union of all of them.
            case "create":
            case "createMany":
            case "createManyAndReturn":
              return query({ ...a, data: scopeData(a.data, userId) } as never);

            // update/delete address a single row by unique key. The key alone
            // does not prove ownership, so check first and refuse otherwise.
            case "update":
            case "delete":
            case "upsert": {
              const scoped = scopeWhere(a, userId);
              if (operation === "upsert") {
                return query({
                  ...scoped,
                  create: scopeData(a.create, userId),
                  update: a.update,
                } as never);
              }
              return query(scoped as never);
            }

            default:
              // Fail closed. The previous version passed anything unrecognised
              // straight through, which is how groupBy ran unscoped: a new
              // operation did not have to be overlooked deliberately, only
              // not thought of. Refusing turns that into an error on the
              // first call instead of a quiet disclosure.
              throw new Error(
                `Unscoped operation "${operation}" on ${model}. Add it to the scoping extension in src/lib/db.ts, ` +
                `or use the unscoped \`prisma\` client deliberately if crossing accounts is genuinely intended.`,
              );
          }
        },
      },
    },
  });
}

export type ScopedDb = ReturnType<typeof scopedTo>;

/** A scoped client for one named account.
 *
 *  For code that runs outside a request — scripts, the loop runner, tests —
 *  where there is no cookie to read and therefore no session. Such code has to
 *  say which account it means, and that is the point: crossing accounts is
 *  fine when it is deliberate and visible. */
export async function dbAs(email: string): Promise<ScopedDb> {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() }, select: { id: true } });
  if (!user) throw new Error(`No account for ${email}`);
  return scopedTo(user.id);
}

/** A scoped client for the oldest account, for scripts that are inherently
 *  about one install — seeding, or a developer running the tests against
 *  their own data. Fails rather than guessing when there is no account. */
export async function dbAsOwner(): Promise<ScopedDb> {
  const user = await prisma.user.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!user) throw new Error("No accounts exist yet. Sign up, or run: npm run account:create");
  return scopedTo(user.id);
}

/** Every account, for work that genuinely spans all of them — the loop runner
 *  is the only one. Deliberately awkward to reach for. */
export async function allUsers(): Promise<{ id: string; email: string }[]> {
  return prisma.user.findMany({ select: { id: true, email: true }, orderBy: { createdAt: "asc" } });
}

/** The account this code is acting as, when there is no request to read it
 *  from. Async-local rather than a module variable, so two accounts running
 *  concurrently in one process cannot see each other's. */
const actingAs = new AsyncLocalStorage<string>();

/** Run `fn` as a given account. For scripts and the loop runner, which have
 *  no cookie. Inside, the ordinary `db` is scoped to that account, so code
 *  written for a request works unchanged. */
export function runAs<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return actingAs.run(userId, fn);
}

/** One extended client per account. `scopedTo` is pure, so reusing them is
 *  only about not rebuilding the extension on every query. */
const clients = new Map<string, ScopedDb>();
function forUser(userId: string): ScopedDb {
  let c = clients.get(userId);
  if (!c) { c = scopedTo(userId); clients.set(userId, c); }
  return c;
}

/** The scoped client for whoever is asking — the acting account if one is
 *  set, otherwise the session on this request. */
export async function userDb(): Promise<ScopedDb> {
  const acting = actingAs.getStore();
  if (acting) return forUser(acting);

  const userId = await currentUserId();
  if (!userId) {
    // Every page and action is behind the middleware, so reaching here means
    // a route escaped it, or a script forgot `runAs`. Failing loudly is the
    // only safe answer: the alternative is an unscoped query running as
    // nobody, which is how one account ends up reading another's CV.
    throw new Error("No signed-in user. Put this route behind the auth middleware, or wrap the call in runAs(userId, …).");
  }
  return forUser(userId);
}

/** `db` as the rest of the app uses it.
 *
 *  A Proxy so that `db.match.findMany(...)` keeps working unchanged at a
 *  hundred call sites, while each call resolves the current request's user
 *  first. The cost is that every operation is async — which they all already
 *  were.
 *
 *  Note this cannot be used outside a request (scripts, cron). Those import
 *  `prisma` or `scopedTo(userId)` directly and say which account they mean. */
export const db = new Proxy({} as PrismaClient, {
  get(_target, model: string) {
    if (model === "then") return undefined;   // not a promise; don't let await unwrap it

    if (model === "$transaction") {
      return async (arg: unknown) => {
        const client = await userDb();
        return (client as unknown as { $transaction: (a: unknown) => Promise<unknown> }).$transaction(arg);
      };
    }

    return new Proxy({}, {
      get(_t, operation: string) {
        return async (...callArgs: unknown[]) => {
          const client = await userDb();
          const delegate = (client as unknown as Record<string, Record<string, (...a: unknown[]) => Promise<unknown>>>)[model];
          if (!delegate) throw new Error(`Unknown model: ${String(model)}`);
          return delegate[operation](...callArgs);
        };
      },
    });
  },
});

export type { Prisma };
