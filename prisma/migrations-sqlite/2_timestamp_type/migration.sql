-- Store the pre-accounts owner's createdAt the way Prisma stores every other
-- datetime: as integer milliseconds since the epoch.
--
-- The accounts migration created that row with SQL CURRENT_TIMESTAMP, which
-- writes the text "2026-11-02 08:21:12". Prisma writes datetimes as integers.
-- SQLite is happy to hold both in one column and sorts every integer before
-- every string, so `ORDER BY createdAt ASC` returned the newest account
-- first — which is how `dbAsOwner()`, used by the seed script and the tests,
-- came to pick the wrong account.
--
-- Nothing read the value wrongly; Prisma parses either form. Only the
-- ordering was wrong, which is the kind of fault that stays invisible until
-- something quietly operates on the wrong row.
UPDATE "User"
SET "createdAt" = CAST((julianday("createdAt") - 2440587.5) * 86400000 AS INTEGER)
WHERE typeof("createdAt") = 'text';
