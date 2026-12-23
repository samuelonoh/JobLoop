# JobLoop

Self-hosted job search. Saved searches find jobs across a dozen boards, an AI
scores each one against your CV, and everything after that — tailoring,
applying, emailing a human, preparing for the interview — is tracked in one
place.

**Loop → Match → Tailor → Apply → Follow up.**

---

## Accounts

Everyone who signs up gets their own CV, loops, matches, applications and
outreach. Nobody sees anybody else's — that is enforced in one place, the
scoped client in `src/lib/db.ts`, which puts the owner into every query rather
than trusting a hundred call sites to remember.

Signing up is open by default, which is right on localhost and wrong anywhere
else: **one install has one set of API keys, and every account's AI calls bill
them.** Before the address goes anywhere, set an invite code:

```bash
echo "SIGNUP_CODE=\"$(head -c 12 /dev/urandom | base64 | tr -d '/+=')\"" >> .env
```

Sign-up then asks for it, and `./scripts/tunnel.sh` refuses to start without
one. Give the code to the people you mean to invite.

Make your own account first either way:

```bash
npm run account:create -- you@example.com "Your Name"
npm run account:list
```

`./scripts/tunnel.sh` refuses to start until at least one account exists, for
that reason.

A forgotten password sends a link that works once and expires in an hour.

**If other people have accounts here, configure `SMTP_*`.** The link is only
ever emailed or written to the server log — never shown to whoever typed the
address. It has to be that way: the forgot form takes an email and no proof of
owning it, so putting the link on screen would let anyone take over any
account by typing its address. Without a mail server, resets mean the operator
reading the log, or:

```bash
npm run account:password -- them@example.address
```

Eight wrong passwords locks an account for fifteen minutes. A successful reset
clears the lock, so somebody else's guessing cannot keep you out.

The database holds every account's CV, applications and contacts, uploaded
files included — nothing is written to disk at runtime, so one backup covers
everything.

### Upgrading an install that predates accounts

The accounts migration created one account for whatever was already in the
database and assigned every row to it, using the email on the existing
profile. That account has no password until you set one:

```bash
npm run account:list                               # shows it, marked
npm run account:password -- that@email.address     # claim it
```

### Upgrading an install that predates Postgres

JobLoop used SQLite — one file, one machine. It is Postgres now, because a
file on a disk rules out every host that is free.

```bash
npm run setup                                      # create the tables
SQLITE_PATH=prisma/dev.db npm run db:import        # move the old rows across
```

The import preserves ids, so every relation still points where it did, and it
checks the row counts table by table afterwards rather than assuming. Running
it twice is safe — rows already there are skipped.

The old SQLite migrations are kept in `prisma/migrations-sqlite/` for
reference. They cannot run any more; the SQL in them is SQLite's.

---

## Setup

Needs Node 20+ and a Postgres database. [Neon](https://neon.tech) gives one
free and asks for no card; `postgres:16` in Docker works too.

```bash
git clone <your-fork>
cd jobloop
npm install
cp .env.example .env     # then edit it — see below
npm run setup            # creates the database
npm run dev              # http://localhost:3000
```

Then open **Profile & CV** and upload your CV. Nothing works before that —
scoring, tailoring, cover letters and interview questions all read from it.

### The one key you actually need

Put **one** of these in `.env`:

```bash
LLM_PROVIDER="openai"        # or "anthropic"
OPENAI_API_KEY="sk-..."      # https://platform.openai.com
# or
ANTHROPIC_API_KEY="sk-ant-..."   # https://console.anthropic.com
```

Everything else is optional. Without any other key you still get: nine free
job boards, AI scoring, CV tailoring, cover letters, application tracking,
cold-email drafting, mock interviews, the coach and insights.

### Optional keys, and what each one buys

| Key | What it adds | Cost |
|---|---|---|
| `APIFY_TOKEN` | LinkedIn and Indeed, on demand | pay per run; free trial credit |
| `APIFY_INDEED_TOKEN` | A separate Apify account for Indeed | keeps the two budgets apart |
| `HUNTER_API_KEY` | Finds real people at a company by name and role, instead of `careers@` | free tier: check your own at hunter.io — this account gets 50 searches, 100 verifications a month |
| `APOLLO_API_KEY` | Checks a guessed company domain really belongs to that company | free monthly credits, and they run out |
| `ADZUNA_APP_ID` / `_KEY` | One more job board | free tier |
| `SMTP_*` | Send outreach from the app instead of copying into Gmail | your own mail server |

Without a Hunter key, Outreach has nothing to look in, and it will say so
rather than invent something. That is deliberate — see below.

### Where an address comes from

Every address Outreach offers came from Hunter. JobLoop does not build any.

| Source | What it is |
|---|---|
| `domain-search` | A person Hunter observed and published, with their role and its confidence |
| `email-finder` | Hunter's inference of one person's address, from a name you typed |

It used to generate `careers@`, `jobs@`, `hr@` from the domain, and eight
shapes of `first.last@` from a name. Verifying them settled what that was
worth: **`careers@stripe.com` comes back invalid** — the mailbox does not
exist. Of eight name shapes at most one can be right, so seven are wrong by
construction.

The problem was not that they were guesses. It was that they appeared in the
same list as a real contact and read as equally real, and nothing free can
tell them apart — `email-insight` reads MX records, which belong to the
domain, so every invented address at a company screens identically.

So the list is Hunter's or it is empty. An empty list points you at the
domain, or at finding a name on the company's site to search for.

A published person is taken on trust. An address Hunter *inferred* is verified
before a draft commits to it, and a bounce moves to the next candidate — one
of Hunter's monthly verifications, capped at two per draft. If nothing checks
out, the draft says so instead of letting you send into a hole.

---

## What each page does

| Page | |
|---|---|
| **Overview** | The single next thing to do, and the jobs waiting for you |
| **Loops** | Saved searches. Set a schedule; LinkedIn and Indeed run only when you press their button |
| **Matches** | Every job found, scored against your CV. The score ranks — it never hides |
| **Tailor** | Rewrites your CV and cover letter for one job, with an ATS check |
| **Applications** | Seven stages, follow-up reminders, and a timeline per application |
| **Outreach** | Works out who to email at a company, drafts the note, writes the follow-up |
| **Mock interview** | One question at a time, spoken, against a clock |
| **Career coach** | Fourteen checks over your whole funnel, each with a number and a fix |
| **Insights** | This month against last. Refuses to rank on samples too small to mean anything |

### Job sources

Free, no key: **Greenhouse**, **Lever**, **Ashby** (per company),
**Remotive**, **RemoteOK**, **Jobicy**, **Himalayas**, **Arbeitnow**,
**RemoteWorkPadi**.

Keyed: **Adzuna** (free tier), **LinkedIn** and **Indeed** (via Apify, paid
per run, never on a schedule — only when you press the button).

---

## Reaching it from your phone

```bash
npm run account:create -- you@example.com "Your Name"   # once
./scripts/tunnel.sh
```

That builds, serves on :3100, opens a Cloudflare tunnel and prints a public
HTTPS URL. Sign in with the account you made.

Set `APP_URL` to that address if you want password-reset links to work —
otherwise they point at localhost and are useless from a phone.

Three things to know. The hostname is random and changes every run, and
Cloudflare can drop a quick tunnel without warning — a stable address needs a
named tunnel, which needs a domain on Cloudflare. And your machine is the
server, so the site is down when it sleeps.

## Running it

```bash
npm run dev          # development
npm run build        # production build
npm start            # production server

npm run run:loops    # run every due loop once (free sources only)
npm test             # 226 assertions, no network needed for most
npm run test:e2e     # accounts, in a real browser (builds, ~1 min)
npm run db:studio    # browse the database
```

### Loops run in a worker, not in the request

Scoring a loop is one AI call per job found, in sequence. A search that turns
up two hundred jobs takes minutes, and no free host lets a web request run for
minutes — Vercel cuts one off at sixty seconds.

So pressing **Run** does not run anything. It writes `queuedAt` on the loop and
returns immediately; a worker picks it up and the matches appear when it is
done. The loop says "Queued — running shortly" in the meantime, and if the run
fails it says why rather than looking like a search that found nothing.

The worker is `.github/workflows/loops.yml`, on a fifteen-minute cron. GitHub
does not promise punctuality on a shared scheduler, so "shortly" means minutes.
It needs the same secrets the app does — set them under **Settings → Secrets
and variables → Actions**:

| Secret | |
|---|---|
| `DATABASE_URL`, `DIRECT_URL` | the same Postgres the app uses |
| `OPENAI_API_KEY` *or* `ANTHROPIC_API_KEY` | scoring is an AI call |
| `LLM_PROVIDER`, `CLAUDE_MODEL` | if you set them in `.env` |
| `ADZUNA_*`, `APIFY_*` | optional; the free boards work without them |

Anywhere that can run a command on a schedule works just as well:

```cron
*/15 * * * * cd /path/to/jobloop && npm run run:loops >> loops.log 2>&1
```

It only uses free sources unless a run was queued with paid ones asked for, so
a schedule can never spend money on its own.

---

## How it is built

Next.js 15 (App Router), React 19, Prisma + Postgres, server actions
throughout. No client-side state library — the database is the state.

Three principles run through the code, and they are the reason it behaves:

**Invariants are enforced in code, not asked of the model.** Every AI output
that has to hold a shape is checked against a deterministic rule and sent back
once with the exact fault. A tailored CV that dropped your skills gets them
restored. A cold email with no greeting is rejected before you see it.

**Anything measurable is measured, not inferred.** Filler words, speaking
pace, email structure, address deliverability, funnel leaks — all computed
locally, instantly, for nothing. The model is kept for judgement, which is the
only thing it is better at.

**Numbers refuse to lie.** A reply rate is not shown until there are at least
five applications behind it. Zero is never drawn as a bar.

```
src/lib/          sources/ (job boards)   filter.ts   runner.ts
                  claude.ts (all AI calls)  ats.ts
                  coldmail.ts  emailfinder.ts  interview.ts
                  coach-checks.ts  insights.ts  pipeline.ts
src/app/          one folder per page, server components + actions
tests/            npm test
```

---

## Limits, stated plainly

- One database, many accounts. Each account's data is its own; they share
  the machine, the API keys and whatever those cost.
- Nothing is auto-submitted. It finds, scores and prepares; you decide and you
  send. Assisted apply opens a browser with the form prefilled and stops.
- LinkedIn and Indeed come through Apify, which runs the scrapers. JobLoop
  never scrapes a job site directly.
- Cold email is for one personalised note to one person about one real job.
  The same note to fifty addresses is spam, and will get your address
  blacklisted.
