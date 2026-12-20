# Session harness — the routine every working session follows

Agents forget everything between sessions. This routine makes each session start from where the
last one stopped, work on ONE thing, prove it, and hand off cleanly. Why it is built this way, and
every decision Roi took: [`DESIGN.md`](DESIGN.md).

**Reviewers** (e.g. `codex exec --sandbox read-only` in the review loop) do NOT follow this
routine: no `init.sh`, no lock, no edits.

## Where things live

| What | Where | Changed by |
|---|---|---|
| Rules (this file, `review-checklist.md`, `init.sh`, `harness.mjs`, `lint-baseline.json`, `DESIGN.md`, `AGENTS.md`, `CLAUDE.md`) | `main` | normal draft PR (docs-only → smoke skipped) |
| State: `primer.md` (current state, lessons, recent sessions), `feature_list.json` (backlog), `session-log.md` (every session, never trimmed), `session.lock` | branch `harness-state`, under `docs/harness/` | sessions, committed + pushed **directly** (CLAUDE.md exception 1) |

Locally the state branch is a git worktree at `.harness-state/` inside the repo, created by
`init.sh state` and hidden from git via the clone's exclude file. Only the allowlisted state files
may exist there (checked on every run). **Never merge `harness-state` into `main`.**

The old root `primer.md` is frozen and superseded. History before the harness: `git show
16c25da:primer.md` (shallow clone → `git fetch --unshallow` first).

## Start

1. `pwd` is the repo root; note `git branch --show-current`, `git status` (anything dirty that you
   didn't make: record it, never commit or discard it without asking), `git log --oneline -5`.
2. Read `CLAUDE.md`, `app/api/CLAUDE.md`, `supabase/CLAUDE.md`.
3. **Codex only:** `docs/harness/init.sh --check-git`. Fails → stop, tell Roi.
4. `docs/harness/init.sh state`. Then read `.harness-state/docs/harness/primer.md` (Current State
   + the latest session) and `.harness-state/docs/harness/feature_list.json`.
5. **Take the lock** — choose the item first (see "Pick one item": the in-progress item, the next
   `not_started` one, the one Roi names, or `backlog` for a backlog session with Roi), then run:
   ```
   docs/harness/init.sh lock <item id | backlog> --agent <claude | codex>
   export HARNESS_SESSION=<the id it prints>
   ```
   It refuses (exit 2, nothing published) when ANY lock exists — yours included — or the item id is
   unknown; it writes the canonical `session.lock` (`session: YYYYMMDD-HHMM-<agent>-<4 hex>` /
   `agent` / `started` / `item`), commits and pushes it, never forced. **Never write or delete
   `session.lock` by hand.** Exit 2 → read the message, stop, tell Roi; no product work.
   `init.sh state` stops (exit 2) on any lock that isn't yours (`HARNESS_SESSION`) → tell Roi.
6. **Reconcile with GitHub**, for every item with a `pr`: merged → `merged`; closed unmerged →
   `in_progress` or `blocked` with a note; open and `passing` but the PR head ≠ the evidence SHA →
   `in_progress` ("head changed after verification"). GitHub unreachable → note it, change nothing.

## Pick one item

- **Resume first.** An `in_progress` item continues: `git fetch`, `git switch <branch>`,
  `git pull --ff-only`. Branch predates the harness (no `head_sha`) → record its head as
  `head_sha`. Branch gone or rewritten → look for `head_sha` locally (`git cat-file -e <sha>`), then
  `git fetch origin <head_sha>`; found → new branch `<branch>-recovered-YYYYMMDD` at that SHA,
  `git push -u`, update the item (old branch + PR kept in notes); not found → stop, tell Roi.
- Otherwise the lowest `priority` among `not_started`, unless Roi names one. Backlog empty → a
  backlog session with Roi. Everything blocked → ask Roi.
- New item → branch from current `origin/main` (`feat/`, `fix/`, `chore/`).
- **Claim before product work:** item → `in_progress` + `branch`; commit + push the state. Push
  fails → stop; no product work.
- Roi redirects mid-item → that item → `blocked` ("paused by Roi for <id>") with its next step.
  Never reset or hide it.
- Rule 14: `git log --since=7.days -- <paths of the item's area>` — 3 fixes already → present the
  rebuild-vs-patch assessment to Roi before writing code.

## Baseline — on the picked item's branch

`docs/harness/init.sh check` (add `--item <id>` when resuming; `--quick` skips the build, for
sessions that touch no code). Any later branch switch → run it again; only a baseline on the
current HEAD counts.

| Result (exit) | Meaning | Do |
|---|---|---|
| GREEN (0) | tsc, lint ratchet, the access-control audit (production privileges = `supabase/access.json`), the policy audit (production row-level security = `supabase/rls.json`), the schema audit (production's public schema structure = `supabase/schema.json`) and build pass (`GREEN (quick — build not run)` with `--quick`: say so in evidence) | work |
| POSSIBLE TRANSIENT (3) | tsc + lint passed, neither audit blocked, and the build failed with the known Supabase/network signature — or an audit couldn't reach production (a genuine network error) | re-run once; exit 3 again → treat as RED |
| EXPECTED-WIP (10) | WIP mode — HEAD is the item's `wip_sha`, a `WIP (build red):` commit, on the item's branch, with a clean working tree (anything inconsistent → STOP). The build is skipped; tsc + lint are clean, or every failure they report left parsed signatures matching `expected_failures`. **Never GREEN:** the build did not run. A failed build is never expected. | continue the item; a normal commit still needs GREEN |
| RED / REGRESSION (1) | anything else — a failure this session didn't cause | record it, release the lock, tell Roi; fixing it becomes an item only with Roi's OK |
| STOP (2) | needs a human (lock, unpushed state, wrong worktree…) | read the message, tell Roi |

How failures are compared: a tsc continuation line is appended to the diagnostic above it, so
extra text (e.g. an indented stack frame) changes that signature and no longer matches; a line
that can't be attached (stray text, a continuation with nothing above it), or an unusual tsc exit
code, makes the whole tsc result unparsed — which never matches either.

The **access-control audit** (infra-001) checks production's actual table / view / sequence privileges against
`supabase/access.json`, exactly — a mismatch or an unreadable report is RED, never "expected WIP", and never
"transient" (only a network failure reaching the report may be POSSIBLE TRANSIENT). The **policy audit** (infra-002) does the
same for row-level security against `supabase/rls.json` (RLS on / forced, every policy's command, roles and
expressions) with the same rules, and the **schema audit** (infra-003) for the public schema's whole structure against
`supabase/schema.json` (tables, columns, constraints, indexes, triggers, views, sequences, functions, types, grants,
extensions, roles; an object kind it does not cover is UNVERIFIED, never skipped). The **replay** (infra-003,
`docs/harness/replay.sh`, CI only — it needs Docker) rebuilds the database from `supabase/migrations/` on an empty
Supabase image and must match all three snapshots; it gates every PR's `smoke` check. Rules: supabase/CLAUDE.md "Required Grants".

Lint is a **ratchet** (D9): `lint-baseline.json` lists the known errors per file + rule; only
errors above those counts fail. A PR that fixes lint errors shrinks the file in the same PR
(`docs/harness/init.sh --write-lint-baseline`). It never grows.

`next build` **reads production Supabase** (read-only). Local dev shares the production database,
so "local" is never isolated.

## Work

- Draft PR (`gh pr create --draft`); push freely.
- Run the item's `verification` steps as written. A step with `db_writes: prod` or
  `paid_calls: true` needs Roi's OK **for that item** first; record the approval and its scope in
  the evidence. Never run Playwright as a baseline check.
- Review by the **other** agent (CLAUDE.md): Claude Code worked → Codex reviews; Codex worked →
  Claude Code reviews. **Tier, rounds, context, output and prompts: [`review-checklist.md`](review-checklist.md)**
  — tier 1 one focused round, tier 2 (sensitive areas) up to 3 rounds, round 2+ on the delta only;
  significant BLOCKING issues left after round 3 → a consultation round with the other agent, then Roi chooses.
  Mark the PR ready once, when done.
- `passing` = verified on the PR head, evidence recorded (with that SHA). Only Roi merges.
- After every successful push: update the item's `head_sha`.

## Before you stop — every line done, or N/A with the reason

- [ ] Product branch: `npm run build` green before its last commit, committed, pushed.
      **Unfinished and red** → a WIP commit (CLAUDE.md exception 2): check the PR is a draft
      (`gh pr view --json isDraft`), stage only this session's own changes (review
      `git diff --staged`, not just file names), commit `WIP (build red): <what's unfinished>`,
      push, run `init.sh check --quick` on it, and record `wip_sha` + `expected_failures` (the tsc
      and lint signatures from `$(git rev-parse --git-path harness)/*.sigs.json`) in the item. The first normal, built commit after it clears both.
- [ ] Item status + evidence honest — no `passing` without proof.
- [ ] Session entry in `primer.md` (Recent Sessions) **and** appended to `session-log.md`. Keep only
      the **latest 5** entries in `primer.md` (every session reads it); older ones stay in `session-log.md`.
- [ ] `primer.md` Current State updated; next step written down.
- [ ] Lock released with the handoff, in one commit: edit primer.md / feature_list.json /
      session-log.md (the entry `### Session <id> · …` must exist), then
      `docs/harness/init.sh unlock "state: <item> <what happened>; session <id> entry; release lock"`.
      `session-log.md` must be origin's log byte for byte plus appended text holding this session's entry
      (harness-004) — a shrunken, edited or reordered log is refused, nothing published. A deliberate fix of an
      old entry needs Roi's OK and goes as its own state commit first (CLAUDE.md exception 1).
      It publishes only those three files, only for the lock's owner (`HARNESS_SESSION`), and
      counts only when it exits 0 (pushed). Exit 2 → your edits are still in the worktree; read the
      message: "NOT published" / "nothing changed" → fix the cause and re-run; "NOT KNOWN whether …
      was published" → run `init.sh state`, read the lock, tell Roi if unsure. Exit 1 → it WAS
      published; follow the printed recovery / `init.sh state`.

A **controlled stop** (regression, nothing to do, Roi stops the session) also writes a short entry
and releases the lock. Only a crash leaves a lock behind; a stale lock is removed only on Roi's word.

### Session entry format

```
### Session <id> · YYYY-MM-DD · <Claude Code | Codex> · <item id>
- Goal / Completed:
- Start state: branch, base SHA, dirty files
- Verification: exact commands + target + outcome; tested SHA
- Review: <reviewer> · tier <0|1|2> · <n> rounds · <tokens per round> · BLOCKING: none / open items
- Commits / PR / WIP commit:
- Pending Roi approvals:
- Known risks / unresolved:
- Next best step:
```

## Failed state push (lock, claim or handoff)

`init.sh lock` / `unlock` never leave a local commit behind: they build the commit off-tree and
change the worktree only after the push succeeded. Exit 2 = the local state is unchanged, and the
message says whether origin got it: "NOT published" (origin does not contain the commit) or "NOT
KNOWN" (origin unreadable after a failed push) — then run `init.sh state` and read the lock before
anything else. Exit 1 = it WAS published: either updating `.harness-state` failed (run the recovery
command it prints) or origin moved on after it (run `init.sh state`). "STATE MUTEX HELD" = another
`state` / `lock` / `unlock` runs in this checkout, or one crashed: remove the folder it names only
when no `init.sh` process is running.

The rest of this section is for state commits made by hand (claims, mid-session updates).
All commands inside `.harness-state`. Never reset or discard the local commit.
`git fetch origin`; inspect `git log origin/harness-state..HEAD` and `git diff origin/harness-state`.
Check ownership on the **remote**: `git show origin/harness-state:docs/harness/session.lock` must
be this session's id (or absent, when taking the lock). Then `git pull --rebase` and push again.
`session-log.md` conflicts keep both entries; a conflict in `feature_list.json` or `primer.md` →
stop and ask Roi. Still failing → stop and tell Roi, leaving the commit in place.

## Fresh clone

Node 24.x / npm 11.x · `gh auth login` · `.env.local` (see `ENV_SETUP.md`; the Vercel dashboard
is the source of truth) · then `docs/harness/init.sh` (it runs `npm ci` when needed and never
approves npm install scripts — that is Roi's call).

**Codex working sessions** — tested in rollout dry run 8e (2026-10-05), from the repo root:

```
codex exec --sandbox workspace-write \
  -c sandbox_workspace_write.network_access=true \
  -c 'sandbox_workspace_write.writable_roots=["<absolute repo path>/.git"]' "<task>"
```

Still sandboxed: writes only inside the repo (incl. its `.git`, needed to commit) plus network for
fetch/push. Plain `workspace-write` keeps `.git` read-only — `--check-git` then stops, correctly.
Never use `danger-full-access` / `--dangerously-bypass-approvals-and-sandbox` for a working session.
Codex receives the root `AGENTS.md` automatically (from the root and from subfolders) but not
CLAUDE.md, which `AGENTS.md` tells it to read. Its work is then reviewed by Claude Code (D10).

**Codex reviews** (Claude Code worked): `codex exec --sandbox read-only "<review task>"` in its own
Terminal.app window — tested in dry run 8f: it reviewed without running the routine.
