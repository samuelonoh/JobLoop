# Picking this up on another machine

Where things stand, and the shortest path back to a working setup.

## State

Done and on `main`:

- **Accounts.** Sign up, sign in, forgotten password, invite code. Each
  account's data is its own; see `tests/scoping.test.ts` for why that is
  enforced in one place rather than at every query.
- **Postgres.** Moved off SQLite, because a file on a disk rules out every
  free host.
- **Loop runs are queued**, not run in the request. Pressing Run writes a row
  and returns; a worker scores the jobs.

Not done:

- **Nothing is deployed.** No Neon project, no Vercel project. `DEPLOY.md`
  has the steps.
- Five pages never got the design pass: Matches, Tailor, Profile & CV, CV
  variants, Companies.
- Apollo's free credits are spent, so guessed company domains are no longer
  confirmed. Nothing breaks. Worth replacing with a keyless check — fetch the
  domain and see whether the company's name is on the page.

## Setting up

```bash
git clone https://github.com/Jorshstar/JobLoop.git
cd JobLoop
npm install
cp .env.example .env     # then fill it in — see below
npm run setup            # creates the tables
npm run dev              # http://localhost:3000
```

## The .env

It is git-ignored, so it does not travel with the repo. Copy the values from
the old machine by hand — they are keys, so do not paste them through
anything in between.

Needed:

| | |
|---|---|
| `DATABASE_URL`, `DIRECT_URL` | Postgres. Neon's pooled and direct strings |
| `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` | at least one |
| `LLM_PROVIDER` | `anthropic` or `openai` |

Set before anyone else can reach it:

| | |
|---|---|
| `SIGNUP_CODE` | **not set yet.** Without it anyone who finds the URL signs up and spends your API credit |
| `APP_URL` | **not set yet.** Password-reset links point at localhost without it |
| `SMTP_*` | so other people can reset their own passwords instead of asking you |

Optional, carried over: `HUNTER_API_KEY`, `APIFY_TOKEN`, `APIFY_INDEED_TOKEN`,
`ADZUNA_*`, `APOLLO_API_KEY`.

Dead, delete it: `APP_PASSWORD`. That was the old single-password gate,
replaced by real accounts. Nothing reads it any more.

## The data

**It does not come with the repo.** On the old machine it is in a Docker
container (`jobloop-pg`), and the original SQLite file is still at
`prisma/dev.db` — 238 matches, two CVs, the uploaded PDFs.

The best move is to put it in Neon, because that is a deployment step anyway
and it means no machine holds the only copy:

```bash
# on the OLD machine, once you have the Neon connection strings
export DATABASE_URL="<neon pooled>"
export DIRECT_URL="<neon direct>"
npm run setup
SQLITE_PATH=prisma/dev.db npm run db:import
```

It keeps every id, so relations survive, and counts each table afterwards
rather than assuming. Running it twice is safe.

After that the new machine needs only the `.env` — no file to carry.

If you would rather carry the file: copy `prisma/dev.db` across and run the
same `db:import` there. It holds your CV, applications and contacts, so move
it the way you would move a password.

## Running it

```bash
npm run dev          # the app
npm run run:loops    # score queued and due loops — this spends AI credit
npm test             # 256 assertions
npm run test:e2e     # accounts, in a real browser (builds, ~1 min)
npm run account:list # who has an account
```

**A queued loop stays queued on localhost.** The worker is GitHub Actions and
only exists once deployed. Run `npm run run:loops` to do it by hand.

## Where to look

| | |
|---|---|
| `DEPLOY.md` | Neon, Vercel, Actions secrets, step by step |
| `README.md` | what the app does, and why it is built the way it is |
| `src/lib/db.ts` | how one account is stopped from seeing another's data |
| `src/lib/auth.ts` | passwords, sessions, invite code, resets |
| `.github/workflows/loops.yml` | the worker |
