# Deploying JobLoop for nothing

Three free accounts, no card on any of them:

| | What it does |
|---|---|
| **[Neon](https://neon.tech)** | Postgres. Holds everything. |
| **[Vercel](https://vercel.com)** | Runs the website. |
| **GitHub Actions** | Runs the loops. Already in your repo. |

It is split that way for one reason: scoring a loop is one AI call per job
found, which takes minutes, and Vercel cuts a request off at sixty seconds.
The website stays fast, the slow work happens in Actions.

---

## 1. Database — Neon

1. Sign up at neon.tech with GitHub. No card.
2. Create a project. Name the database `jobloop`.
3. On the project dashboard, copy **both** connection strings:
   - the **pooled** one — its host contains `-pooler`
   - the **direct** one — no `-pooler`

Keep them for the next two steps. They are passwords; do not paste them into
a chat, an issue, or a commit.

**Why two.** The pooled string goes through PgBouncer, which is what lets a
serverless app open a connection per request without exhausting Postgres.
Migrations cannot use it — they need session state PgBouncer does not forward
— so they take the direct one.

---

## 2. Move your existing data across

Only if you have been running this on SQLite. Skip to step 3 if not.

```bash
export DATABASE_URL="<pooled string>"
export DIRECT_URL="<direct string>"

npm run setup                                  # create the tables
SQLITE_PATH=prisma/dev.db npm run db:import    # move the rows
```

The import keeps every id, so relations survive, and counts each table
afterwards rather than assuming. It prints `every table matches` or fails.

Running it twice is safe — rows already there are skipped.

---

## 3. Website — Vercel

1. Sign up at vercel.com with GitHub. No card.
2. **Add New → Project**, pick the JobLoop repo, and import it.
3. Before deploying, add the environment variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | the **pooled** Neon string |
| `DIRECT_URL` | the **direct** Neon string |
| `OPENAI_API_KEY` *or* `ANTHROPIC_API_KEY` | your key |
| `LLM_PROVIDER` | `openai` or `anthropic` |
| `SIGNUP_CODE` | anything unguessable — see below |
| `APP_URL` | `https://<your-project>.vercel.app` |
| `HUNTER_API_KEY` | optional |
| `SMTP_*` | optional, but see below |

4. Deploy. The build runs `prisma generate && next build`, so the client can
   never be stale against the schema.
5. Create your account at `https://<your-project>.vercel.app/signup`, using
   the signup code.

### Set `SIGNUP_CODE`

One install has one set of API keys, and **every account's AI calls bill
them**. Without a code, anyone who finds the URL can sign up and spend your
money.

```bash
head -c 12 /dev/urandom | base64 | tr -d '/+='
```

Give that string to the people you mean to invite, and nobody else.

### Set `SMTP_*` if other people will use it

Password resets email a link. Without a mail server the link goes to the
server log instead, and only you can read that — so every reset becomes you
fetching it by hand. A free Gmail app password or a Brevo account covers it.

The link is **never** shown to whoever typed the email address. It cannot be:
the forgot form takes an address and no proof of owning it, so displaying the
link would let anyone take over any account.

---

## 4. Loops — GitHub Actions

`.github/workflows/loops.yml` is already in the repo. It runs every fifteen
minutes and picks up loops that are due or that somebody pressed Run on.

Add the secrets under **Settings → Secrets and variables → Actions**:

| Secret | |
|---|---|
| `DATABASE_URL` | the pooled Neon string |
| `DIRECT_URL` | the direct Neon string |
| `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` | scoring is an AI call |
| `LLM_PROVIDER`, `CLAUDE_MODEL` | if you set them |
| `ADZUNA_*`, `APIFY_*` | optional |

Then **Actions → Run loops → Run workflow** to check it works without waiting
for a tick.

**Minutes.** Public repos are unlimited. Private repos get 2000 minutes a
month; a run that finds nothing takes seconds, so a fifteen-minute cron is
nowhere near it.

**If your repo is public, these secrets are still private** — they are not in
the code. But do not commit a `.env`; it is git-ignored, keep it that way.

---

## What to expect

- **Pressing Run queues.** The loop says "Queued — running shortly" and the
  matches appear within a few minutes. GitHub's scheduler is not punctual, so
  a tick can be late.
- **A failed run says why**, on the loop, instead of looking like a search
  that found nothing.
- **Assisted apply does not work here.** It opens a visible browser, which a
  server does not have. Run it locally: `npm run apply`.

## Keeping a copy

Neon's free plan keeps a few days of history, which covers a mistake but not
a deleted project. For a copy you hold:

```bash
pg_dump "$DIRECT_URL" > jobloop-$(date +%F).sql
```

That one file is everything — uploaded CVs included, because nothing is
written to disk at runtime.

## Updating

Push to `main`. Vercel rebuilds. If the push changed the schema, run the
migration against the database first:

```bash
DIRECT_URL="<direct string>" npx prisma migrate deploy
```
