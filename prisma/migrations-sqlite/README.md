# SQLite migrations, kept for reference

These built the database back when it was a SQLite file: the original schema,
the accounts migration that turned one person's tool into a multi-tenant one,
and the timestamp repair.

They are not run any more and cannot be — the SQL in them is SQLite's. The
live database is Postgres, and `prisma/migrations/` starts fresh from the
schema those three had produced. They are here because the accounts migration
in particular records how existing data was moved onto its first account, and
that reasoning is worth keeping.
