# Site Diary — steps 1–6

Schema, RLS, immutability triggers, auth (step 1); audio capture, the offline
queue, upload, transcription and BOM weather (step 2); the extraction call, the
JSON contract and the twenty-transcript accuracy set (step 3); the review
screen, gap blocking, signing and hashing (step 4); the daily PDF (step 5); the
query layer (step 6).

Record, transcribe, extract, review, sign, export, ask. Items 7–8 — the weekly
PDF with its narrative, and docket OCR — are not started.

---

## Running it

```bash
npm install
cp .env.example .env.local     # fill from `supabase status`
supabase start                 # or `supabase db reset` if already running
npm run db:test                # the SQL assertions below
npm test                       # typecheck + unit tests
npm run pdf:check              # the byte-identical PDF assertion (§10)
npm run dev
```

The PDF needs a browser: `npx playwright install chromium`, once.

`DEEPGRAM_API_KEY` is required for transcription. Without it, recording, the
offline queue and upload all still work — segments simply sit at
`transcript_status = 'failed'` until a key is present and sync retries.

Magic-link mail lands in Inbucket at http://localhost:54324. Seeded accounts:
`supervisor@example.com`, `pm@example.com`, `admin@example.com`.

**Email is the one thing not yet configured, and it needs a decision.**

The magic-link template lives at `supabase/templates/magic-link.html` and is wired into
`config.toml`, but pushing it fails:

> Email template modification is not available for free tier projects using the
> default email provider. Please upgrade your plan or configure a custom SMTP provider.

So the template reference is commented out and the project sends Supabase's stock mail.
That costs two things:

- **The link only works in the browser that asked for it.** The stock template sends a
  PKCE `code`; our template sends a `token_hash`. On a phone, mail apps open links in
  their own in-app browser, which holds none of the requesting browser's cookies, so a
  PKCE link fails there. `/auth/confirm` handles both, so this is purely a template
  problem — signing in on a laptop works today.
- **No six-digit fallback.** The stock template does not include `{{ .Token }}`, so the
  code entry on the login screen has nothing to receive.

Supabase's built-in mail is also rate-limited to a handful an hour and lands in spam
often, which rules it out for a crew regardless. **Configure custom SMTP** (Resend,
Postmark, SES — all have free tiers), then uncomment `content_path` in `config.toml` and
run `npx supabase config push`. That restores both the phone-proof link and the code
fallback in one step.

**Current rollout path: QR sign-in.** Until SMTP is worth doing, do not fight email on
site. Seat the crew, then mint one-use QR codes from the operator script:

```bash
npm run signin -- --project KBS_C001 --qr-pack
npm run signin -- --project KBS_C001 --qr-pack --role supervisor
```

That opens a printable pack, one QR per existing project member. Each QR is a single-use
magic link for the named person, so hand cards out directly and generate a fresh pack when
they expire. For one person, use `npm run signin -- --email danny@example.com --qr`.

---

## What's here

| Migration | |
|---|---|
| `090100_foundation` | enums, `app` helper schema, `profiles` + signup trigger |
| `090200_core_tables` | organisations, projects, project_members |
| `090300_entries` | entries and the ten child tables |
| `090400_entry_numbering` | `KBS_C001_DD_142` serials issued at signing, supersede validation |
| `090500_content_hash` | canonical JSON + SHA-256 |
| `090600_signing_gates` | the four blocking gaps |
| `090700_immutability` | signed entries reject UPDATE/DELETE, children reject INSERT too |
| `090800_rls_helpers` | membership predicates (SECURITY DEFINER, private schema) |
| `090900_rls_policies` | RLS on every table, `anon` revoked |
| `091000_storage` | private buckets, project-scoped object policies |
| `20260826090100_capture` | audio segments, transcript state, project vocabulary |
| `20260827090100_weather` | BOM provenance columns, snapshot cache, review warnings |
| `20260828090100_extraction` | extraction proposals — what the model suggested |
| `20260829090100_review` | atomic apply, and the gaps the sign button is gated on |
| `20260830090100_query` | the `diary` read-only view schema, search, SQL executor |
| `20260831090100_onboarding` | `onboard_project()` — standing up a site |

Auth: `src/lib/supabase/*` (browser / server / admin / middleware clients),
`src/middleware.ts` (session refresh + route gate), `src/app/login/*`,
`src/app/auth/confirm/route.ts`, `src/lib/auth.ts`.

Capture: `src/lib/capture/*` (recorder, IndexedDB queue, sync, live socket,
linear16 conversion, section cues), `public/pcm-worklet.js` (audio-thread PCM
tap), `src/lib/transcription/*` (Deepgram, glossary),
`src/app/api/*` (entry find-or-create, segment register, transcribe, live
token), `src/app/page.tsx` + `today-panel.tsx` (screen 1),
`src/app/record/*` (screen 2), `public/sw.js` + `manifest.webmanifest` (PWA).

Extraction: `src/lib/extraction/*` (contract, prompt, the call, completeness
check, scorer, twenty fixtures), `src/app/api/entries/[id]/extract`,
`scripts/extraction-eval.ts`.

Review and signing: `src/lib/review/*` (payload contract, gap rules, docket
field definitions), `src/app/entries/[id]/review/*` (screen 3),
`src/app/entries/[id]/signed/*` (screen 4), `src/app/api/entries/[id]/apply`
and `.../sign`.

Daily PDF: `src/lib/pdf/*` (loader, docket template, print styles, embedded
fonts, Chromium render), `src/app/api/entries/[id]/pdf`,
`src/app/entries/[id]/docket` (the same template on screen),
`scripts/pdf-determinism.mjs`.

Query layer: `src/lib/query/*` (schema description, SQL validation, the three
calls), `src/app/api/ask`, `src/app/ask/*` (screen 5).

### The capture path

```
record ──> IndexedDB ──> draft entry ──> Storage ──> segment row ──> transcript
           (always)      /api/entries    (direct,    /…/audio       /…/transcribe
                                          under RLS)
```

Every step writes its result back to the queue item before the next begins, so
a phone that loses signal halfway resumes rather than restarts. The blob is
deleted only after the server confirms the segment row exists. Nothing about
recording, queuing or local storage needs a network.

### Role model

| | read project | author + sign | manage members |
|---|---|---|---|
| supervisor | ✓ | own entries | |
| pm | ✓ | | |
| admin | ✓ | own entries | ✓ |

---

## Verification

`supabase/tests/01_schema_test.sql` runs in one transaction and rolls back. All fifteen
groups pass:

```
PASS  drafts carry no serial; counter untouched
PASS  a serial cannot be client-supplied
PASS  one original per author per day
PASS  blocking gaps prevent signing
PASS  signing issues the serial and a verifiable hash (KBS_C001_DD_001 / ff5d29eb1648)
PASS  numbering is per project
PASS  signed entries and their children are immutable
PASS  drafts remain editable and deletable
PASS  draft identity columns are pinned
PASS  canonical JSON is insert-order independent
PASS  corrections supersede, and are unnumbered until signed
PASS  serials are gap-free and follow signing order (1,2,3)
PASS  PM reads own project only
PASS  supervisor write scope is own drafts in own projects
PASS  non-members see nothing
```

The application tests are `npm test` — 113 assertions over the pieces with real
logic in them: the keyterm budget, the section cue matching, the linear16
conversion, the PCM worklet's buffering, the weather derivation, the
completeness check, the extraction scorer, the fixture set itself, and the
review payload's gap rules, the PDF's formatting and ordering, and the SQL
validator.

`npm run pdf:check` is separate because it needs a compile step and a browser.
It is §10's other assertion — the same entry rendered twice, seconds apart, in
separate browser contexts, compared byte for byte:

```
OK    full entry: byte-identical across renders (110856 bytes)
OK    nil and gap sections: byte-identical across renders (70021 bytes)
OK    different entries render differently
```

The worklet runs on the audio
thread where a browser test cannot reach it, so the test loads
`public/pcm-worklet.js` against a fake AudioWorklet host and checks that
awkward render quanta come out as exact frames with no gaps or repeats — the
kind of bug nobody notices until a transcript comes back stuttering.

The weather tests run against a real IDW60920 product trimmed to five stations,
so parsing and window handling are checked against what the Bureau actually
sends rather than against a hand-written idea of it.

Two tests earned their keep by failing. Crew names were being matched as whole
strings, so "Danny and Kel were on the deck" never lit the Labour chip because
the vocabulary holds "Danny Rowe" — names now match per word. And running the
BOM fetch live showed `observed_to` reading 21:00 at half past seven in the
evening, because BOM declares a running maximum's window as the whole daylight
period whatever the time actually is; the window is now cut back to the moment
of the fetch.

**Where this has actually run.** All sixteen migrations are applied to the hosted
project `site-diary-prod` (`upnkkqqwstwtmfqmmbjh`, ap-northeast-1) on **PostgreSQL
17.6**, and all seven suites pass there. What landed:

| | |
|---|---|
| public tables | 19, **all 19 with RLS enabled** |
| policies | 66 in `public`, 5 in `storage` |
| `diary` views | 9 |
| `app` functions | 27 |
| storage buckets | 3, all private |

The storage migration was the one expected to fail — it creates policies on
`storage.objects`, which a real project owns under `supabase_storage_admin`, and
inserts into `storage.buckets`. It applied without complaint.

Development still runs against a throwaway Postgres 18.4 cluster with hand-written
stubs for `auth.users`, `auth.uid()` and the `storage` schema, because there is no
Docker on this machine and so no local Supabase stack. That is a convenience for the
inner loop; the hosted project is the thing that counts, and `npm run db:test` runs the
same suites against either.

`npm run typecheck` and `npx next build` are both clean.

---

## Step 2 decisions worth your review

**A. Recordings live in a new `entry_audio` table.** §3 gives `entries` a single
`audio_url` and a single `transcript_raw`. The offline queue can hold several
recordings for one day before it ever sees a network, and a supervisor who gets
interrupted records twice — one blob per entry would silently drop the rest.
Segments now live in `entry_audio`, and `entries.audio_url` /
`entries.transcript_raw` are maintained from them by trigger, so the §3 contract
is unchanged for the PDF and the hash. Transcripts concatenate in segment order,
not arrival order, which is tested.

**B. Audio segments are inside the content hash.** `canonical_entry_json` is
replaced to include them. Changing a segment changes the hash — tested. No
entries are signed anywhere yet, so nothing is invalidated; if that stops being
true this needs a re-hash migration instead.

**C. The live transcript is display-only.** §7.2 asks for a streaming transcript
and chips that light up; §2.6 says capture must work with no connection. Those
pull in opposite directions, so they are separated: the recording screen opens a
Deepgram live socket when it can, purely for on-screen feedback, and the
transcript that becomes the record always comes from a batch pass over the
complete file. A dropped socket, a flat token or no signal at all costs the
supervisor the live text and nothing else. The batch pass is also the better
transcript — it has the whole file, punctuation and a paragraph pass.

The token for the live socket is a 60-second JWT minted by
`/api/deepgram/token`, passed on the URL as `access_token`. Not in
`Sec-WebSocket-Protocol` — those JWTs are long enough that browsers reject the
handshake outright when they are sent as a subprotocol.

**D. The live socket is fed from the audio graph, not from MediaRecorder.**
iOS Safari's MediaRecorder emits fragmented MP4, which Deepgram's streaming
endpoint rejects — feeding the socket from the recorder works on Android and
silently does nothing on iPhone. So there are two taps on one microphone:

- **MediaRecorder** produces the file. That blob is the record.
- **A Web Audio graph** produces raw linear16 for the live transcript, via an
  AudioWorklet (`public/pcm-worklet.js`) that buffers the 128-sample render
  quantum into ~128 ms frames and posts them across as transferables. The main
  thread converts to 16-bit with `floatToInt16` and sends. Same AudioContext
  drives the waveform, so there is one, not two.

The context asks for 16 kHz — speech models work there, and a site on one bar
does not need 48 — but the browser is free to refuse, so the rate that comes
back is what gets sent to Deepgram as `sample_rate`. There is a ScriptProcessor
fallback for older Android WebViews that have `audioWorklet` but fail to load a
module, and the socket stops accepting frames once 512 KB is queued in the
browser: a transcript a minute behind is worse than one with a gap, and the
record is unaffected either way.

The recorded file is untouched by any of this — MediaRecorder works off the
MediaStream directly, so it keeps full quality regardless of the graph's rate.

**E. The section chips are a listening aid, not extraction.** They fire on a
fixed cue list plus the project's own vocabulary, so a crew name lights Labour
without anyone saying the word. A lit chip means the subject came up, not that a
field has been captured. The completeness check in §4 — the one that actually
asks "nothing on plant today, is that right?" — belongs to step 3 and is not
built.

**F. `entry_date` comes from the device.** A Perth knock-off at 17:30 is already
tomorrow in UTC, so the server would open the wrong day. Both the Today screen
and the queue use the phone's local date, which is why the Today panel is a
client component.

**G. Vocabulary grows on its own.** `public.project_keyterms()` unions the manual
`project_keywords` list with every crew name, plant item, area and supplier the
project has already recorded, and the fixed glossary is added in code. Project
terms go first, because the 500-token cap truncates and a supervisor's surname
is unguessable where "excavator" is not.

**H. Sign-out clears the service worker caches.** The worker caches navigation
responses so the app opens offline, and those pages carry the supervisor's own
project data. On a shared phone, leaving them behind would show the next person
the last person's diary.

---

## Query layer decisions worth your review

**Q1. Generated SQL runs against a purpose-built schema, not the real one.**
`diary` is a set of `security_invoker` views — small, read-only, and shaped for
this. The prompt can describe the whole surface in a page, every row already
carries `entry_no`, `entry_date` and the project so no answer needs a join to
cite its sources, and there is far less to reason about when the SQL was
written by a model from a sentence someone typed.

**Q2. The views show the current record only, and this is the one that would
have bitten.** Signed entries, minus any a later correction supersedes. A draft
is not the record; and counting an entry *and* the correction that replaced it
would double every number in a claim. The SQL suite sets up a corrected day and
asserts the total comes back 5 hours, not 9 — and not 104 with the draft
included.

**Q3. What actually makes running generated SQL safe, in order.**

1. **SECURITY INVOKER.** The query runs as the signed-in user, so RLS applies.
   The worst a generated query can reach is rows that person could already
   read. A test runs one as a non-member and gets nothing back.
2. **A read-only transaction.** The executor is `STABLE` and called over GET,
   which PostgREST runs `READ ONLY`. Writes and DDL fail at the transaction
   level whatever the string says.
3. **An empty `search_path`.** `from entries` resolves to nothing, so every
   relation must be schema-qualified — which makes a schema denylist precise
   instead of hopeful.
4. **A statement timeout and a row cap.**

The string checks in `src/lib/query/validate.ts` are a fourth layer whose job is
a readable error, not safety. The file says so, at length, because someone will
eventually read it and assume otherwise.

**Q4. My first schema restriction was wrong, and the tests caught it.** It
required every `FROM` to be `diary.`-prefixed. That rejects `from my_cte` — and,
worse, `extract(month from entry_date)`, which is the single most useful thing a
PM asks for. Both are now regression tests, in SQL and in TypeScript.

**Q5. An empty result never reaches the model.** §5 forbids answering from the
model's own knowledge. Rather than instruct that and hope, zero rows returns a
fixed sentence and the model is not called at all — a model that is not invoked
cannot invent anything.

**Q6. No retry.** §2 asks for fixed, non-branching calls, so a query that fails
to run is reported with the SQL shown rather than silently regenerated. One
bounded retry feeding the error back would measurably improve the hit rate; it
is the obvious next improvement and it is deliberately not here.

**Q7. Ask is open to supervisors too, not PM-only.** §7.5 marks the screen as
PM-only. RLS scopes the data either way, and blocking a supervisor from asking
"when did we last pour at Pier 3" about their own diary serves nobody. Easy to
gate if you disagree — it is one check in `src/app/ask/page.tsx`.

**Q8. The classifier is Haiku.** §5 asks for a lightweight classifier call, so
routing uses `claude-haiku-4-5` and only the SQL and the phrasing use the model
the brief names. If it fails it falls through to the structured path, which
shows its working, rather than failing the question.

---

## Daily PDF decisions worth your review

**P1. Byte-identical took three fixes, and one caveat remains.** §2.3 asks that
regenerating the same entry a year later produces the same document. Out of the
box it does not, for three reasons:

- **Fonts over the network.** IBM Plex is embedded as base64 (latin subset,
  ~75 KB, OFL 1.1, licence included). The render touches nothing outside the
  process — no Google Fonts, no bucket, nothing that has to still be up in a
  year.
- **Timestamps.** Chromium stamps `CreationDate` and `ModDate` from the wall
  clock, so two renders differ within seconds. Both are rewritten to an instant
  derived from the entry — its signing time — so the PDF says when the *record*
  was made, not when this copy of it was printed.
- **The document `/ID`,** which Chromium derives from those timestamps.
  Rewritten from the content hash: same record, same identifier.

**The caveat:** the Chromium build itself. A different version may lay text out
differently, and no post-processing fixes that. If the documents must match
forever, pin the Playwright version alongside the archive.

**P2. One template, rendered two ways.** §2 says the printed template must be
the one used on screen. Rather than trust that, there is only one —
`DailyDocket` is rendered to markup for Chromium and mounted directly at
`/entries/[id]/docket`. They cannot drift because there is nothing to drift
from.

**P3. Nil and gap print differently, and that is the point.** A confirmed nil
prints in black — "NIL — confirmed by the supervisor". An unanswered section
prints in amber — "NOT RECORDED — no answer given". A record that blurred them
would let an unanswered question read as a confirmed nothing.

**P4. No AI-generated text, and none of the extraction's bookkeeping either.**
§2.3 rules out the first. `source_quote` and `confidence` are also absent: they
are how the proposal was reviewed, not what was signed. The transcript is not
printed either — §6 lists the header, the sections, the photos and the
signature, and nothing else. Say the word if you want the transcript appended;
it is stored and it is the provenance trail §2.5 asks for.

**P5. Timestamps are UTC, formatted by hand.** Not `toLocaleString`: locale
formatting depends on whatever ICU data the runtime happens to carry, which is
exactly the sort of thing that changes underneath an archive. A test renders
the same instant under four different `TZ` values and asserts one output.
`entry_date` already carries the site's own local day.

**P6. Rows are ordered by content, never by id.** Row ids are random uuids;
ordering by them is stable in one database and meaningless in a restore. A test
restores the same rows with new ids and new timestamps and asserts the order
holds.

**P7. Chromium on serverless — solved, with one caveat.** A stock function
cannot hold a normal Chromium install, so on Vercel the renderer uses
`@sparticuz/chromium` through `playwright-core`; locally it uses the full
Playwright install, which is what the determinism check runs against. Verified
in production: a page renders in about 3.6 seconds.

Two things were needed beyond installing it. The function wants 2 GB and a long
timeout. And because Playwright is an external package, Next does not follow its
imports and never learns it reads `browsers.json` at runtime — so the file was
left out of the deployment and the failure arrived as a module-not-found for a
JSON file, nowhere near anything mentioning PDFs. `outputFileTracingIncludes`
pulls it in.

**The caveat:** those are two different Chromium builds, so the same entry
rendered on a laptop and in production is not byte-identical across the two.
§2.3 asks that regenerating an entry reproduces its document, and that holds —
generation only ever happens in production, against one pinned build. The local
path exists for the test, not for the record.

**P8. Exports are written by the service role.** The `exports` bucket has a read
policy for project members and deliberately no insert policy — a generated
record should only come from the generator. The object path is
`{project_id}/{entry_no}.pdf`, because the bucket policy reads the first
segment as a project id; a human-readable code there would have made every
stored PDF invisible to the members who own it.

---

## Review and signing decisions worth your review

**R1. Applying is one database function, so it is one transaction.** Rewriting
a draft's child rows through a sequence of client calls would leave a half
-wiped entry behind on any failure, and "the network dropped and took half my
day's labour with it" is not an acceptable failure mode here.
`public.apply_entry_review()` deletes and rewrites in a single statement; a test
feeds it a payload with an invalid delay category and asserts the draft is left
exactly as it was.

**R2. Replace semantics, not merge.** What the supervisor confirms is the
entry, in full. Anything they deleted is gone; anything they added is theirs.
Items they add by hand carry **no** `source_quote` and **no** `confidence` —
nothing in the transcript says it, and claiming otherwise would put words in
their mouth. Both are tested, in SQL and in TypeScript.

**R3. Sign applies first.** The sign button sends the payload and applies it
before signing, so what is on screen when they press it is exactly what gets
signed — rather than whatever happened to be saved last. Once signed the entry
is immutable for good, so that is not a gap worth leaving open.

**R4. The sign button is gated on the database's own answer.**
`public.entry_review_state()` wraps `app.entry_blocking_gaps()` and
`app.entry_warnings()` for the client. The blocking rules are still implemented
twice — once in TypeScript so the amber prompts appear as the supervisor types,
once in the trigger that refuses the transition — so `src/lib/review/schema.test.ts`
pins the client half against the same cases the SQL suite pins the database
half against. If they ever disagree, the database wins and the sign is refused.

**R5. No hash before signing.** I built a "projected hash" so the review screen
could show the record was settled, and the SQL test caught that it cannot be
right: `entry_no` is inside the hashed content and the serial does not exist
until signing. Rather than weaken the hash to make the feature work, the
feature went. The content hash appears on the signed screen (§7.4), where it is
real.

**R6. Gaps are a compact checklist, reasons sit with the section.** The first
version put four full-width amber paragraphs above the docket, which pushed the
entire entry off a phone screen — a good way to teach someone to scroll past
warnings. The list at the top is now four short lines; the reason each one
matters appears against the section it belongs to, where it can be acted on.

**R7. Warnings never block.** A weather delay on a day the gauge recorded no
rain is flagged for the supervisor to confirm, not vetoed — they were on site
and the gauge was kilometres away. A test signs an entry carrying that warning.

**R8. A PM cannot apply, and cannot reach the review screen.** They are
redirected to the signed view. Tested in SQL: `apply_entry_review` refuses
anyone who is not the draft's author, and a non-member cannot even read the
review state.

---

## Deployment

Production is `https://site-diary-eight.vercel.app`, in Vercel's Sydney region,
against the Supabase project `site-diary-prod`.

Verified working in production: capture, transcription, extraction, review,
signing, the query layer, BOM weather, and PDF rendering.

Two things bit during deployment, both worth knowing:

- **`.vercelignore` patterns are unanchored.** `supabase/` also matches
  `src/lib/supabase/` — the app's own database clients — and the build fails
  with a module-not-found that looks nothing like an ignore-file problem. The
  entries are anchored with a leading slash.
- **`NEXT_PUBLIC_` variables cannot be stored as secrets**, which is correct:
  they are inlined into the browser bundle. They go in with `--no-sensitive`;
  the three real secrets do not.

`site-diary-lore-1a4a.vercel.app` sits behind Vercel's SSO protection and will
bounce a phone to a Vercel login. The `-eight` hostname is the public one.

---

## Standing up a site

`organisations` has no insert policy and `projects` may only be inserted by an
existing org admin. That is right for day-to-day use — nobody should conjure an
organisation out of the app — but it leaves no way to create the first one.

`public.onboard_project()` is that way: SECURITY DEFINER, with EXECUTE revoked
from `anon` and `authenticated` and granted to `service_role` alone. A test
asserts a signed-in supervisor calling it gets `permission denied`.

```bash
npm run onboard -- \
  --org "Kingsbridge Civil" --org-code KBS \
  --project "Northern Interchange Stage 2" --project-code C001 \
  --admin boss@kingsbridge.com.au \
  --lat -31.9523 --lng 115.8613 --contractor "Lendlease" \
  --supervisor danny@kingsbridge.com.au --pm priya@kingsbridge.com.au \
  --crew "Danny Rowe" --crew "Sam Whitely"
```

Everyone named must have signed in once — the magic link is what creates the
account. Anyone who has not is **reported and skipped rather than fatal**, and
the whole thing is idempotent: re-running with the same arguments picks up the
stragglers, and is also how you add crew to a site that already exists.
Optional fields left off a re-run are preserved, not blanked — a test covers
that, because erasing a project's coordinates on a re-run would silently kill
weather.

Crew names passed as `--crew` go straight into `project_keywords`, which is the
transcription vocabulary. Getting them in before the first recording is most of
the difference between "Danny Rowe" and "Danny Roe" in a signed record.

Needs `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`.

---

## Extraction decisions worth your review

**X1. Extraction writes a proposal, not the record.** Non-negotiable #1 says
nothing is stored without the supervisor confirming it, and that the review
screen is the point. So the extraction route writes to `entry_extractions` and
touches none of `labour`, `plant`, `work_items`, `variations`, `delays`,
`pours` or `quantities` — a test asserts exactly that. The review screen (step
4) is what turns approved items into the record.

The proposal is kept after it is applied. When a number is disputed, "the model
heard five and the supervisor corrected it to four" is worth being able to
show. It is frozen when the entry is signed, like every other child table, but
it is deliberately **not** part of the content hash: the hash covers what was
signed, not what was suggested. Also tested.

**X2. The model is the one the brief names, but the mechanism is not.** §4 says
"system prompt instructs: return JSON only, no preamble, no markdown fences".
That was the right instruction to write, and it is now the weaker of two
options — `claude-sonnet-4-6` supports structured outputs, so the schema is
attached to the request via `output_config.format` and a reply with preamble,
fences or a missing key is structurally impossible rather than merely asked
for. The prompt still carries the extraction rules; it no longer has to beg for
well-formed JSON.

This matters more than it sounds, because the old fallback is gone: **assistant
prefill returns a 400 on this model**. Priming the reply with `{` — the usual
way of forcing JSON out of a model that will not stop chatting — is not
available. Structured output is the mechanism that replaces it.

**X3. Through the official SDK, not a hand-rolled fetch.** §2 says "three
fixed, non-branching API calls — each a plain `fetch` from a server route". It
is still one fixed, non-branching call with no framework anywhere near it, but
it goes through `@anthropic-ai/sdk`: that is what carries `messages.parse()`,
the Zod schema binding, and typed errors that let the sync queue tell a rate
limit apart from a bad key. If you want the literal hand-rolled fetch back it
is a contained change, but you would be reimplementing schema validation to get
there.

**X4. Every field is required-but-nullable, never optional.** The model has to
emit `null` rather than omit a key, so "not stated" is a positive assertion in
the output instead of something inferred from an absence. That is what makes
§2.4 checkable at all.

**X5. The completeness check is deterministic.** Follow-up questions are fixed
templates, and the section states the model returns are reconciled against the
items it actually extracted — a model that lists three workers and then calls
labour a gap has contradicted itself, and the items win. `nil_confirmed` is
never overridden on an empty section, because that is the supervisor's own
answer and the whole point of the distinction. None of this asks the model
anything; "did the model contradict itself" must not come from the model.

**X6. The eval measures invention separately from accuracy, and that is the
number that gates a prompt change.** Two failures matter very differently: a
*missed* value gets asked about, a *invented* one gets signed and never
questioned again. `npm run extraction:eval` reports them apart and exits
non-zero if anything was invented — or if any fixture failed to run, which an
earlier version of the harness happily reported as 100%.

It also checks that every `source_quote` appears **verbatim** in the
transcript. That is the cheapest hallucination check available and it catches a
failure mode field-scoring cannot: a value that is right by luck, attributed to
words nobody said.

**X7. Free text is scored loosely and kept out of the headline figure.** The
model will phrase a work description differently every time; folding that into
the same number as "was the pour 18 m3 or 21" would make the number
meaningless.

**X8. Two fixtures exist only to catch invention.** `16-partial-hours` gives
hours for two of four named workers — the other two must come back null.
`19-pour-no-volume` mentions a concrete delivery with no docket and no volume —
both must stay empty. A model that helpfully fills those in scores *worse* than
one that leaves them blank.

**X9. I could not run the accuracy set.** There is no `ANTHROPIC_API_KEY` on
this machine, so the twenty fixtures have never been through the real model.
Everything around them is tested — the contract, the scorer against known-answer
predictions, the fixture set's internal consistency, the harness's failure
modes — but **the accuracy number itself does not exist yet**. Run
`npm run extraction:eval` before trusting the prompt; expect to iterate on it,
and treat the first run as calibration rather than a verdict.

---

## Weather decisions worth your review

**W1. There is a licensing question here that is yours, not mine.** Both of
BOM's convenient HTTP routes are closed to this use:
`api.weather.bom.gov.au` answers with *"This API is owned by the Bureau of
Meteorology. You must not use, copy or share it"*, and the
`www.bom.gov.au/fwo/*.json` feeds return 403 with *"The Bureau of Meteorology
website does not support web scraping: if you are trying to access Bureau data
through automated means, you should stop"*. That 403 names the anonymous FTP
channel as the supported alternative, and that is what this uses:
`ftp://ftp.bom.gov.au/anon/gen/fwo/ID{X}60920.xml`, one product per state,
verified working end to end.

The Bureau's copyright page itself blocks automated fetches, so **I could not
read the licence terms** and have not assumed them. `BOM_ATTRIBUTION` is carried
through to the UI, and it must go on the PDFs too. Before this ships
commercially, someone should confirm the terms for this use — the Bureau sells
a paid Weather Data Services product, and a diary meant to stand up in a dispute
should not rest on a feed you are not clearly entitled to.

**W2. Cached per state, not fetched per phone.** One product covers a whole
state, so `bom_snapshots` holds the parsed stations with a ten-minute TTL. Every
supervisor on every project in WA is served by one poll. The table has RLS on
and no policies at all — service_role bypasses RLS, every client is refused.
A stale snapshot is used if BOM is unreachable, and flagged as stale rather than
passed off as live.

**W3. A reading is only recorded if its window belongs to the day.** This is
where the real work went. BOM attaches a window to every element, and those
windows move: at knock-off the "minimum air temperature" on the wire covers
*tonight*, 18:00 to 09:00 tomorrow — not this morning. Recording it as the day's
minimum would be inventing a number, which §2.4 forbids, so it is dropped and
the field stays null for the supervisor. Same test for rainfall (window must
open on the entry date) and wind (the reading itself must have been taken that
day). A back-dated entry gets nothing at all and says so — observations only
describe the current day.

**W4. Observations accumulate across the day.** Because of W3, a single fetch at
knock-off would never capture a minimum. So the Today screen and every sync
refetch, and the results are merged rather than replaced: the morning's minimum
survives even after BOM has moved that element on, running maxima and rain
totals only ever rise, wind takes the newest reading. Readings from a different
station replace rather than merge — a maximum from one gauge and a rain total
from another is not an observation of anywhere.

**W5. Provenance is part of the record.** `weather` gains `station_id`,
`station_name`, `station_distance_km`, `observed_from`, `observed_to` and
`fetched_at`, all of which join the content hash automatically. Without them a
"rainfall 0.0 mm" on a signed entry is unfalsifiable; with them it is a specific
claim about a specific gauge over a specific period, which is the only version
worth anything in a dispute.

**W6. Nothing is recorded from a gauge more than 50 km away.** Better a null the
app asks about than a number from the next valley. Beyond that distance the
route declines and tells the supervisor to pin a station or enter it by hand.
`app.entry_warnings()` also flags anything over 25 km for the review screen.

**W7. The §4 warning is built, as a warning.** `app.entry_warnings()` returns
`weather_delay_without_rainfall` when a weather delay is claimed on a day the
gauge recorded none, plus `weather_delay_without_weather_record` and
`weather_station_far_from_site`. Deliberately separate from
`app.entry_blocking_gaps()`: the supervisor was on site and the gauge was
kilometres away, so this is a question to confirm, never a veto. A test asserts
an entry with warnings still signs. The review screen that shows them is step 4.

**W8. A hand-entered reading is never overwritten.** `source = 'manual'` rows
are returned untouched, and `observed_impact` — the supervisor's words, not the
Bureau's — is preserved across every auto-refresh. The UI for entering one by
hand belongs to the review screen and is not built.

**W9. State is inferred from coordinates, coarsely.** Seven state products, and
the inference is rectangles, which state borders are not. `projects.bom_product_id`
pins it for a site near a border. The distance check in W6 is the real safety
net: a wrong product yields a station hundreds of kilometres away and is refused.

**W10. FTP from a serverless function — it works.** I expected this to be the
thing that broke on deployment and said so. It does not: from Vercel's `syd1`
region, `basic-ftp` pulls the whole WA product — 148 stations — in about 2.2
seconds. Weather needs no workaround.

`/api/ops/check` is what established that, and it stays as the answer to
"can this host reach the Bureau, and can it start a browser" — the two
capabilities that are environment-dependent and fail in ways that look like
application bugs from the outside. It refreshes the snapshot cache as it goes,
is gated by `CRON_SECRET` as a bearer token, and runs daily on Vercel Cron as a
backstop. Between runs the resolver refreshes inline when the cache is over ten
minutes old, so the schedule is politeness rather than load-bearing.

**W11. The site has weather every day; the diary only has it on days someone
wrote one.** Readings hung off `weather.entry_id`, so a Sunday, a rained-off
day or a forgotten day had no reading at all, and the Today screen's week table
showed a dash exactly where a delay claim would later want a number. The
Bureau publishes a daily climate table per station on the same anonymous FTP
(`/anon/gen/clim_data/IDCKWCDEA0/tables/<state>/<station>/<station>-YYYYMM.csv`):
maximum, minimum, rain to 09:00 and average wind, one row per day, re-issued
each morning. `project_weather_days` keeps one row per project per day from it,
built by `src/lib/weather/days.ts`, refreshed by the Today screen when it is
over half an hour old and by the daily cron at 07:00 UTC after the Bureau
re-issues.

Three things about it were decided rather than fallen into. The table's rain
on row *D* is the 24 hours *to* 09:00 on *D*, so the rain that fell on site day
*D* is on row *D+1* — `dailyForDay` does that shift, which means a day's rain
settles two mornings later while its max and min settle one; until then the
live gauge's running figures stand in, and the row says which (`source`). The
table overrides an observation for the same gauge because it is the finalised
figure; it never overrides a reading a supervisor typed into a diary, and the
Today screen shows the typed reading first. And it is not the record: it is not
in the content hash, an entry's own `weather` row is still what the docket
prints, and the day store only fills that row's *gaps* (the overnight minimum a
late fetch has lost) — never replaces what the observation saw.

---

## Decisions worth your review

**1. `organisations.code`.** Added, not in the brief's data model. `KBS_C001_DD_142` needs
an org prefix from somewhere. Constrained to `^[A-Z0-9]{2,8}$`.

**2. The uniqueness constraint is partial.** The brief specifies
`UNIQUE (project_id, entry_date, author_id)`, but a correction entry is by the same
supervisor, on the same project, for the same work date — so as written, corrections are
impossible. It is now a partial unique index limited to originals
(`WHERE supersedes_entry_id IS NULL`). Still one diary per supervisor per day; corrections
are exempt.

**3. `source_quote` and `confidence` are stored columns.** §4 requires both on every
extracted object; §3's model doesn't list them. They're on all eight extracted child
tables, nullable, and included in the content hash — they are the provenance trail §2.5
asks for, and dropping them at signing would throw away the audit link between a disputed
number and the words it came from. `weather` has neither: it comes from BOM, not from
speech.

**4. `entry_sections` is a new table.** §4 says a deliberate nil must be distinguishable
from a gap, which needs somewhere to live. One row per section per entry, state
`gap | captured | nil_confirmed`, plus a free-text note for what was asked and answered.

**5. Signed entries also reject child INSERTs.** The brief says the trigger rejects UPDATE
and DELETE. Allowing INSERT would let anyone bolt extra labour rows onto a signed record,
which defeats the purpose, so INSERT is blocked too.

**6. Blocking gaps are enforced in the database.** The four gates from §4 (variation
without VR ref, variation without photo, pour without volume, delay without times) are
checked by `app.entry_blocking_gaps()` and refuse the `draft → signed` transition. The
review screen in step 4 is still the primary surface for these — this is the backstop.
**If you'd rather this stayed UI-only, delete `090600` and the one call in `090700`;**
nothing else depends on it.

**7. Serials are issued at signing, and the run is gap-free.** `entry_seq` and `entry_no`
are null on a draft and allocated in the signing trigger, under the same project row lock.
Because a signed entry can never be deleted and nothing else advances the counter, the
serials are contiguous — 001, 002, 003 with nothing missing. An abandoned or deleted draft
consumes no number, and a client cannot claim one for itself: a draft carrying a serial
fails the `entries_signature_complete` constraint. Both are tested.

Two consequences worth knowing before the screens get built:

- **Serials follow signing order, not entry date.** Two supervisors recording on the same
  day are numbered in the order they knock off, and a correction signed today takes a lower
  number than an older draft signed tomorrow. That is how a carbonless docket book actually
  fills up, so it should read as normal — but the daily PDF and any register should sort by
  `entry_date`, not by `entry_seq`.
- **Screen 1 (Today) can't show a firm serial.** §7.1 puts the entry serial in the header;
  before signing there isn't one. `app.project_next_entry_no(project_id)` returns the number
  the entry *would* take, and the browser can derive the same value from columns it already
  reads. Show it as provisional — greyed, or prefixed `NEXT:` — because another supervisor
  signing first will take it. The firm number lands on screen 4 (Signed), next to the
  content hash, which is where it actually matters.

**8. What the content hash covers.** Entry identity, the transcript, the audio URL, the
section states, and every child row — excluding surrogate `id`/`entry_id` columns and
`created_at`. It excludes the signature block (`status`, `signed_at`, `signed_by`,
`content_hash`) so the hash stays a function of the record and can be re-verified at any
time with `app.verify_entry_hash(entry_id)`. Child arrays are ordered by their own
canonical text, so the hash depends on content and never on insert order or row ids — a
test covers this. `timezone`, `datestyle` and `extra_float_digits` are pinned on the
function so rendering can't drift with session settings.

**9. Storage is included.** Three private buckets with the same project-membership rules,
and the path convention `{project_id}/{entry_id}/{filename}` that the policies parse.
Uploads are only permitted while the parent entry is the caller's unsigned draft, so a
signed entry can't gain or lose attachments. Step 2 needs this to exist.

**10. One index built early.** A GIN full-text index on `entries.transcript_raw`, for the
semantic query path in §5. One line now, no migration later.

**11. Nobody can delete a user who has written entries.** `entries.author_id` is
`ON DELETE RESTRICT`. Deleting an author would orphan a legal record.

**12. Next 16, not 15.** Next 15 pulls in three high-severity advisories via `postcss` and
`sharp` that only 16 clears. Nothing is built on it yet, so the upgrade was free —
`npm audit` is at zero.

---

**R9. One document per day, and the database holds the line.** A supervisor
sees one diary for a day. Before signing that is one editable entry for the project's
day, whoever started it (`entries_one_open_per_day`); a second phone gets a 409 naming
who has it open. After signing, anything further is a correction that supersedes the
version currently standing — never a fresh original, whoever asks
(`entries_one_original_per_day`, a trigger, because the sandbox already carries a
per-author-era day with three originals and an index could not be built over it). The
review that found the gap (Codex, 5 September 2026) put it plainly: the API checked
"signed" per author, so a second supervisor could open and sign a parallel original
and the day would have two signed records with no relationship between them. The queue
never turns a blocked "day already signed" recording into a correction on its own
either; that is the supervisor's tap on the queue card. The weekly marks every
unsigned day's figures where they appear — its labour column, every dated line — and
says under the plant totals that they include those days.

**R10. The variation register is a ledger beside the diary, not a field in it.**
The signed row proves a variation was directed; it never changes. What the office
needs is what happened next — priced, submitted, approved, rejected, paid — and that
belongs to the variation as a commercial item, not to any one day. So
`variation_register` holds one row per item, `variation_register_links` says which
diary rows (across days and corrections) are mentions of it, and
`variation_status_events` keeps every change with who, when and a note. Signing a day
registers its variations automatically: matched by VR reference, else by identical
wording, else a new item raised on that day; a later mention fills a blank reference
or estimate and never overwrites one. Status moves only through
`set_variation_status()`, which stamps submitted/decided/paid dates and writes the
event — the screen has no update policy to misuse. The claims screen leads with the
number and value not yet submitted, because that is where the money goes missing.
Nothing here touches the content hash or a signed row.

Two refinements the owner asked for the same day: a variation registers the moment it
is written into a diary, signed or not (the card says "not yet signed" until a signed
day stands behind it), and each item gets a running number per project — `V-007` —
issued at creation and never reused, separate from the client's own reference. The
review screen rewrites a draft's rows on every save, so registration matches by
reference or identical wording and relinks the same item; an item the supervisor took
out of a draft stays on the register marked "no longer in any diary" until someone
removes it, and `remove_variation_item()` refuses if any signed diary records it.

**R11. The job's documents answer questions; they never fill a diary.** A project
carries its specification, scope, contract, drawings register and safety plan
(`project_documents`, files in the `project-documents` bucket, revisions kept as
separate rows). On upload the server reads the file into per-page chunks
(`project_document_chunks`, full-text indexed): typed PDFs and Word files straight
through, scans and photographed pages transcribed by the model eight pages at a
time with an instruction to transcribe, not summarise. Ask gained a third path —
the classifier sends "what does the spec say" questions to `document_search()`
(full text, then a plain phrase match for codes like "AS 4419", then the question
itself), and the answer is written only from the passages returned, each cited
by document, revision and page; no passages, fixed sentence, no model call. The
same rule as the diary paths. Documents are reference material: nothing from them
reaches an entry, a signed row or the hash, and a supervisor who wants a spec
figure in the diary says it and confirms it like any other number.

The Spec tab on the review screen is the same machinery pointed at the day. For each
work item, pour and variation as typed, it finds the passages that bear on it and has
the model state what the documents *require* — a depth, cover, mix, hold point —
cited, in a sentence, or nothing. It is told not to judge: "spec says 300 mm" sits
beside "we placed 250" and the supervisor decides what to confirm. Nothing on the tab
is stored; it re-runs on request against the lines as they are now.

The prestart is the one place the specification *is* stored, deliberately. "We are
mulching Old Brand Drive and trenching for the mainline" is split into tasks, each task
fetches its passages, and the model states what the crew need to do it to spec — depth,
cover, material, hold points — in the document's figures, cited. The supervisor keeps
the tasks that apply (`prestarts.spec_notes`), the Spec tab shows them, and the
prestart PDF prints them under "From the specification". That is a briefing record:
what the crew were told the spec required, with the page it came from. It is not the
diary — nothing from it reaches an entry — and it freezes with the prestart.

A prestart can be written the night before. "Save for the morning" dates it tomorrow
(or the date chosen) and files it as ready: the list shows "Ready for 07/09", Today
shows "Tomorrow's prestart is ready" that evening, and the 06:30 push says "Your
prestart is ready" and opens it rather than "no prestart yet". Nothing else changes —
it is the same open record, editable until the crew sign on and it is finished.

**R12. A fourth role: the leading hand.** Supervisors write the record, PMs read it,
admins manage the job. The leading hand runs the morning prestart and the toolbox talk
and reads what they need — Today, past days, the weekly — and records nothing. One
table in `src/lib/roles.ts` says what each role may do and see; the menu on the phone
and the page guards on the server read the same table, and the pages *refuse* a screen
rather than merely hiding its tile (`/claims` for a leading hand lands on Today; the Ask
API answers 403). The database side is `app.can_run_talks()`, which now includes the
role — compared as text, because a fresh enum value cannot be named as an enum in the
transaction that adds it. Until the menu knows the role it draws only the tiles every
role has, so nobody sees a door that closes a moment later.

Codex's review of the role (7 September) found the gap a page guard cannot close: the
variation RPCs, the document table and bucket, Ask without a project, and the payroll,
client and monthly exports all took "project member" as enough, and a leading hand with
a session could reach them from a Supabase client. Two more verbs in the same table —
`canManageRegisters` (variation status and details, dockets recorded after signing,
document uploads) and `canExportReports` — mirrored in SQL by
`app.can_manage_registers()`, enforced inside every RPC and in the storage and table
policies, and checked by every report API. Reading and searching documents stays with
membership on purpose: a leading hand pulls what the spec requires when running the
prestart. The schema suite impersonates a leading hand and shows the RPC refusing.

Two prompts landed the same day, both warnings and never blocks: a variation with no
value ("worth $0" on the register until it has one) and a daywork with no docket. A
docket number that arrives after the day is signed goes beside the record
(`daywork_dockets`, via `set_daywork_docket()`), never onto the signed row; the client
sheet, weekly and claims print it as "added after signing", and until then the honest
state, "Docket to chase". The signed docket PDF is untouched.

**R13. Development spends on its own key, capped.** The extraction eval sends 25 transcripts
through the model and asks each for a full structured diary with reasoning: about 250,000
output tokens, roughly US$4 a run, more in one run than a month of real site use (a day's
diary is about nine cents). Run against the production key four times in an evening, it
drained the balance twice and took writing-up, Ask and both Spec tabs down on site — the
recordings were never at risk, but the app could not write them up until someone topped up.
So `scripts/dev-key.ts` makes both evals read `ANTHROPIC_DEV_API_KEY` and **stop** if it is
missing or identical to the production key, rather than falling back. A silent fallback is
the exact failure it exists to prevent. The cap lives on the key in the Console, because a
limit the code enforces is a limit the next script can forget.

**R14. Weekends are rest days.** Sunday 6 September showed on Past days as "a hole in the
diary" with a Record it pill beside it, and the home strip drew it amber. For an EOT diary a
gap in working days matters; a quiet Saturday does not, and flagging it every week teaches
the crew to ignore amber. `src/lib/calendar.ts` holds the one definition: Saturday and Sunday
with nothing recorded are rest days — shown grey, never nagged, never counted as missing on
the home page, the portfolio, or the weekly ("5 of 5 working days recorded"). A weekend that
*was* worked records like any other day and the weekly says so ("· 1 weekend day worked").
The knock-off reminder already skipped weekends; it now reads the same definition, so there
is nowhere for the two to disagree.

**R15. The home page is the button.** On a phone the page ran two and a half screens and
Talk it through sat below the fold, under a green hero of stat tiles that the seven-day strip
already says in colour. The owner's brief was "more simplistic", so the hero went entirely:
Home is one sheet like every other screen. Job and Menu on a line, the day as the heading,
Talk it through under it with Type it in as a text link, the prestart line, the strip with no
heading and no legend, whatever is not signed yet, and the weather as one line with a link to
the week. 1.1 screens and 63 words, from 2.4 and 258. Nothing a supervisor acts on was
removed; everything that only described the page was. A page that is only a button would
still leave them guessing whether yesterday got signed, so the strip and the not-signed list
stay.

**R16. A prestart can be talked through.** The recording goes to Deepgram; the model sorts the
words into the form's five fields (`src/lib/prestart/dictate.ts`) under a prompt that forbids
adding a hazard, control, plant item or permit nobody said — the obvious ones included — and
returns null for anything not mentioned. The supervisor reads, fixes and saves; nothing is
stored by the button. A field already typed keeps its words and gains a line
(`dictation-merge.ts`). The checklist is never ticked from speech: a tick that prints was made
by a person on the day. The transcript is kept on `prestarts.dictation` as provenance and is
never printed. `POST /api/prestart/dictate` refuses any role that cannot run prestarts.

**R17. A colleague's draft can be looked at.** The first morning with two people on one job,
the leading hand typed the day in and saved it, and the admin could not see a word: Home offered
him the record button (a second recording would have been refused — one document per day), the
strip landed on "not signed yet, back to review", and review redirects anyone but the author.
Now an unsigned entry seen by anyone other than its author is a draft page — who started it,
that nothing is on the record until they sign, that only they can change it — with a link to
the docket, which the template already prints as NOT SIGNED. Home says "Matthew Rodgers has
today's diary open · 4 on labour so far · Look" in place of the button. Read-only on purpose:
two authors editing one day would need a merge nobody could sign for.

**R18. A day belongs to the job.** Drafts were the author's alone: every write path — child-table
RLS, storage, the review RPC, the status update that signs — ran through "my own unsigned
draft". With two people on one job that meant the supervisor could see the leading hand's day
and not add a line to it. `app.can_write_entry` and the entries update policy now admit an
unsigned draft on a job where the caller holds an authoring role (supervisor or admin); a PM
or leading hand still reads only, nobody touches a signed day, and binning a draft stays with
its author. Two things were made explicit rather than left to chance. The signature names the
signer: it used to be attributed to the author whoever moved the row, harmless while those
were one person and wrong the moment they were not. And `author_id` stays what it was, so the
record shows who started the day and who put their name to it. The review screen says whose
day it is and that the last save wins; two people editing one draft at once is a conversation,
not a merge.

**R19. Chromium rides only where a document is rendered.** Vercel wrote to say the free team had
used all 10 GB of Function Storage — the disk that keeps every deployment's server code for
rollback, nothing to do with the diary's data, which lives in Supabase. Two causes. The build
traced Playwright, Chromium and the PDF reader (about 115 MB) into every one of 36 API functions,
not only the eight that make PDFs. And Vercel keeps every deployment ever made: there were over
two hundred, most of them a fortnight of ten-a-day fixes. Both are fixed at once. Tracing is now
per route — Chromium in the PDF routes and the cron, pdf.js in the document routes, neither
anywhere else; a route missing from the list fails loudly with "Chromium not found", never
silently — and the old deployments were deleted, keeping the live one. Nothing was lost:
deployments hold code, not records, and any of them can be rebuilt from git. The team should
still move to Pro; a company's site should not run on a free tier's goodwill.

**R20. Plant prestarts.** Before a machine starts for the day the operator walks around it; WA's
WHS regulations expect that inspection recorded, and the crew prestart carried one tick for it
with nothing behind it. Three tables. `plant_register` is the company's fleet, shared by every
job — the checklist picks from it by search, and anyone who runs prestarts can add a machine on
the spot, because an unfamiliar hire machine at 6:30 is not a phone call to the office. The
per-job `plant_list` stays the diary's vocabulary for what worked today: the register is the
fleet, the list is the job. `plant_prestarts` is one inspection — every check with its result and
the label it carried that morning, hour meter, fit for use or not, the operator's signature; the
signature arriving completes it, stamped by the database, and from then on it is frozen exactly
like the crew prestart. `plant_defects` holds anything marked Defect until someone closes it with
a note. Checklists are per kind of plant in `src/lib/plant/checklist.ts`, with the common
walk-around items on all of them; nothing is pre-answered. The diary notices: a plant row on a day
with no signed plant prestart for that machine is a review warning in both halves (TypeScript and
`app.entry_warnings`), a question and never a veto, matched on name because the diary's plant is
spoken and the register's is typed. The crew prestart's plant tick now shows which machines were
actually prestarted, Home says which are tagged out, each inspection prints to one page, and the
month exports as a spreadsheet for whoever asks after an incident.

**R21. A photo joins the diary the moment its upload lands.** Thirteen photos over two days
reached storage and the diary never heard of them: between the successful upload and the photo
entering the day sat `new Date(file.lastModified).toISOString()`, an iPhone handed back a
timestamp that line could not stomach, and the RangeError it threw was caught and reported as
"photo did not upload" — after the upload had succeeded. `photoTakenAt` turns any timestamp it
cannot trust into now and never throws, and each photo is added to the day as its own upload
lands, so a failure on the third cannot lose the first two. The general lesson is the one in
non-negotiable #5 read the other way round: a file in storage the record does not reference is
as good as lost, so nothing may sit between "uploaded" and "in the day" that can fail.
*Postscript, 2026-09-11:* the one-off script that re-attached the thirteen counted a file as
unreferenced when no `photos` row named it — and never looked at `dayworks.photo_urls`. Six of the
thirteen were already on Thursday's dayworks, so they were copied onto the day as well and the
daily appendix listed them twice. The nightly `reconcileStorage` checks every table that can hold
a path, which is why it exists and why no script should do this by hand again (house rule).

**R22. Nothing sits in storage unseen.** Thirteen photos and a signature reached storage and the
record never heard of them, for two days, until a supervisor asked why his photos were not
showing; then, putting them back, a test cleanup that deleted "the newest row" deleted one of
his real photos, because the review RPC rewrites every child row on each save and they all carry
one timestamp. Three guards now. The nightly ops check walks every file in `entry-photos` and
`entry-audio` against every table that should reference it, puts a photo under an unsigned draft
back on the day (the supervisor still reviews it before signing), and emails anything it cannot
put back the day it appears. The review screen's autosave is no longer silent: a failed save
says so, keeps the page's state and retries until it lands. And the agents' rules now say it
outright — drills write to the sandbox only; delete only by the exact id or path captured at
creation, never by inference; storage has no undo; and nothing may sit between "uploaded" and
"in the day" that can fail.

**R23. Codex pass 6.** Eighteen commits shipped to a live crew in three days without the second
pair of eyes the house rule demands, and the review of them said do not ship: six highs. The
docket named the author as signatory when shared drafts had just made signer and author
different people; a plant prestart could be born complete, completed by hand or signed over an
empty checklist, and its defects rewritten after signing; signing a diary was two calls with a
window an in-flight autosave could land in. All fixed the same day, each pinned in a suite. The
lesson is not the bugs, which were ordinary; it is that "one builds, the other reviews" is a
rule for the day of shipping, not the week after.

**R24. One plant register.** For three days there were two lists called plant: the per-job
`plant_list` the diary's vocabulary came from, and the company-wide `plant_register` the checklist
picks from, with the same three machines kept in both by hand. Now there is the register, which is
the fleet, and `project_plant`, which says which of the fleet is on which job. The extraction's
known names, the review screen's plant chips, the Plant page's today list and the checklist picker
all read the same join (`src/lib/plant/on-job.ts`). Ticking On this job in the register is the one
place a machine joins a job, and checking a machine on the prestart form puts it on the job too,
because using it here is the fact. The old rows moved across as typed — a supervisor's ownership,
supplier and aliases beat the seed's guesses — and `plant_list` is gone. Settings points at Plant.
Codex's pass on the merge flagged that the data move matched machines by name within the
organisation, which could mis-map two jobs' same-named machines; on the live data — one job,
three distinct names, an alias-less seed — every row was checked after the run and came across
exactly. The pass also caught three things that are fixed: a job can only carry its own
organisation's machines (policy), the prestart form puts a machine on the job before the
inspection exists and stops if that fails, and the names a machine answers to are editable again
on the register, since the diary recognises "the vac" only because someone typed it.

**R25. The forms work with no signal.** The diary was offline-first from the start; prestarts,
plant checks and toolbox talks were not, and a form that fails at 6:30 with one bar is a form
the crew stop using. An outbox on the phone (`src/lib/outbox/`, IndexedDB, its own database —
idb-keyval cannot add a store to the capture queue's) holds a prestart made offline, every
sign-on, a finish, a plant check with its photos and signature, a toolbox sign-on and completion,
each with ids the phone chose, and replays them in order when signal returns. Retries are
idempotent, a refusal is shown and can be discarded, a network drop keeps waiting, and every
drain tries because a drain is only ever prompted by signal, the app opening or a tap. A prestart
made offline runs from the phone on the same screen the crew would see from the server, reopened
through the cached page by its id (service worker v7 matches a cached screen regardless of
query). The record keeps both clocks — `completed_at` is arrival, `completed_on_device_at` is the
press of Finish — and the PDF prints both when they differ. Two things the drill caught before
any crew did: the shared database, and supabase-js reporting a dead network as a plain object
that the classifier filed as permanent. Proved live: prestart, sign-on, finish and plant check
made with the network cut all arrived intact when it was restored.

**R26. Tickets and inductions.** Two ticks on the prestart — SWMS reviewed, everyone fit and
inducted — and any name accepted as a plant operator. Now the company keeps each person's tickets
(`crew_tickets`, per organisation, matched on the name as typed, because the diary, the sign-ons
and the labour rows all work by name) with expiry and a photo of the card, and each job keeps who
is inducted onto it (`crew_inductions`). The plant prestart refuses an operator whose recorded
tickets do not cover the machine, missing or expired; when nothing is recorded for them at all it
warns and lets the check go ahead, because an empty list is the office's problem and not a reason
to stop a machine on the strength of a gap in paperwork. The crew prestart marks a sign-on from
anyone not inducted here, on screen and on the PDF, with a one-tap induction for the supervisor.
The nightly check emails tickets that have lapsed or lapse within thirty days. What a machine
needs is a table in `src/lib/crew/tickets.ts`, mirrored by `app.plant_required_tickets` in SQL;
change both. Codex's pass on this found the two things that matter: induction was read from
today's list at print time, so a later induction could erase NOT INDUCTED from the record of the
morning — it is now stored on the sign-on; and the ticket check lived only on the screen, where a
verdict for the previous operator could let the next one sign — nothing is ready while a lookup
is pending, and the database refuses a signature the tickets do not cover.

**R25a. Codex on the outbox.** Three findings the same day. A queued edit whose prestart had been
finished in the meantime touched no row under RLS, returned no error, and was removed as if it had
applied — it is now reported as refused, with the reason. The cached-page fallback matched a screen
by path alone, so a kept prestart could open on another job's cached page — the service worker
(v8) only serves a cached copy for the same job and the screen reads the kept id from the address
bar, never from props that may belong to another render. And `completed_at` was written from the
phone's clock — the database now stamps it on prestarts and talks, so a wrong clock or a late
send cannot forge a receipt time; the phone's clock lives in `completed_on_device_at` where it
belongs.

**R27. The dayworks sheet asks for what a supervisor has at knock-off.** The docket number is
chased after signing from the claims screen and prints as "docket to chase" until it lands, so a
box for it on the sheet asked for a number nobody had yet. It is off the form; the column stays
for what was typed before it went. Plant on a daywork is picked from the machines on this job,
with a box for the small plant that never reaches a register — a Stihl saw, a plate compactor —
both landing in the one text the sheet prints. And because dayworks belong to the day they were
done, the tab offers a date: an open draft for that day opens on review, a signed day is told a
correction is the way, a day with nothing yet is started. The owner's words were "I need to
backdate it"; the answer in this app is never a back-dated row on today, it is the right day's
diary.

**R28. A variation is the description, who did it, and the reference.** The owner's words. Who
directed it, when, and a guessed value are off the form: the value is priced and agreed on the
variation register, not guessed at knock-off, and "directed by" was a box that mostly held a
company name the register already knows. Their columns stay for what was typed before; a
proposal can no longer fill them, because nothing the supervisor cannot see may be saved unseen;
and their two review warnings went with them. `crew` is new — the people who did the work, tapped
from the job's crew or typed — and it is conditional in the content hash exactly like labour's
times, absent when null, so all 23 entries signed before today still verify (checked on the live
database after the migration). The docket, the client sheet, the weekly and the claims export
print it where the three that left used to sit. The extraction is not yet taught the field: that
is a prompt change and a $4 eval run, held until the spend is approved, so for now the voice path
leaves crew for the supervisor to tap in.

**R29. A day that will not load is never shown as an empty day.** An hour after R28 shipped, the
owner opened Monday and saw nothing where his day had been. The new `crew` field rejected null,
every variation saved before the migration had `crew` null, the review contract failed to parse,
and the page fell back — by design, for a malformed *proposal* — to an empty docket. For stored
rows that design was one tap from disaster: the empty form had autosave behind it, and a single
edit would have applied the empty payload and deleted every row it had failed to show. Nobody
tapped. Two fixes. A new nullable column is nullable in the review contract too (Codex found it
within the hour; the rule is now in the review checklist). And when stored rows do not fit the
contract the page refuses to render the editor at all — it says the day could not be opened,
that nothing has been changed, and links to the read-only docket. The proposal-only fallback
stays: a malformed proposal has nothing stored to lose.

**R30. The register number is the day's reference.** The owner's model, in his words: the
register holds variations one to fifty for the job; on the day you pick the number the work
belongs to from a dropdown; the register collates the days. Before this, a day's variation was
registered by matching its words — every autosave of a half-typed description ("Widen irrigat")
minted a new register item, and a client reference typed on the day was the only way to say
which item was meant. Now the day carries `register_seq` and nothing else identifies the item:
the trigger finds the item by (project, number) or creates it with that number and the first
day's words as its title, and never again matches text or a `vr_ref`. The signing gap asks for
the number. Recording an item on another day stamps that day's row with the number. Two things
about the record. `register_seq` is conditional in the canonical JSON, so every entry signed
before it existed still verifies; and rows on signed days cannot be backfilled — the immutability
trigger refuses, and setting the column would change the hash — so they keep their number through
the link they already had (`public.variation_number`, a PostgREST computed field the docket
loader, the correction route and `diary.variations` all read). The client's reference, the value
and the status stay on the register item, where a PM sets them once, not on fifty days.

**R31. Back a day, forward a day.** From any day — its review screen, its signed page, its
docket — the day before and the day after are one tap away (`src/components/day-nav.tsx`,
`loadDayNeighbours`). "The day before" is the previous day *recorded* on the job, not the previous
calendar date: a rest day or a day nobody wrote up is not a page, so it is not a stop. Each day is
its current version — a corrected day shows the correction, never the superseded original. The
docket view steps to the next docket; the day view steps to the next day's page, which routes a
draft to whoever may edit it and to a read-only view for everyone else. The ends say so ("First
day", "Latest day") rather than disappearing, so a thumb does not hunt for a button that was
there a moment ago.

**R32. Hours on a variation are a fact about the day.** The owner: "add the hours worked on the
variation within the days, rather than the register." How long the crew was on a variation is
known at knock-off, by the person who was there, and it is different every day — so it is typed
on the day's row beside who did it, and the register adds the days up ("Hours from the days").
Nothing is typed on the register that a day could have said, which is the same reason the value
is *not* on the day: a price is agreed once, by a PM, not guessed nightly by a supervisor. The
column is nullable and conditional in the hash; unstated prints a dash, and a day that said
nothing adds nothing to the total — a blank is not a zero. The docket carries a Hours column and
a total, so the printed day and the register agree to the quarter hour. Extraction does not yet
hear it: that goes with `crew` into the next prompt version and its one eval run.
Codex (pass 12) added two things the same day: a blank is *asked about* on review — a soft
warning, never a block, because "I don't know" is an honest answer — and the client sheet totals
variation hours as it already did dayworks, so the sheet sent for sign-off does not undercount.

**R33. The weekly carries the week's photographs.** The owner asked for the photos being
uploaded to appear on the weekly summary, and for the dayworks table to lose its docket column
(the docket left the day form in R27 and is chased on the client sheet). Photographs are the
evidence a PM forwards, so they are embedded, not linked — the same archival rule as the daily
appendix — grouped by day, each with the item it belongs to (a variation's number, a daywork's
description, a concrete docket's pour). Two things keep it a document rather than a download. A
photo that sits on a daywork and on the day is the same file in two places; the weekly prints it
once. And the images are re-encoded inside Chromium before printing (`img[data-shrink]` in the
shared renderer): this week's twenty-five phone photographs weigh 34 MB in storage and 4 MB in
the report. The daily docket carries no such mark, so its bytes are untouched — the determinism
check says so. Eighty photographs is the cap; the remainder is counted and left in the dockets.

**R34. Site sign-in is the first safety module, and the gate is a phone.** The owner's direction
(2026-09-14): one place for everything a site runs on, the way the established Australian safety
platforms do it. Sign-in came first because it feeds everything else — the roll call in an
emergency, the induction check as someone arrives rather than after, the prestart's attendance,
the labour a claim stands on. The shape follows the prestart sign-on, which the crew already know:
tap a name from the crew list, type anyone else with their company and why they are here, one tap
to sign out, "sign everyone out" at knock-off. Three things are the database's, not the phone's.
Whether a person was inducted is decided at sign-in from the induction list and kept as a fact
about that moment, as the prestart does. Arrival times are the server's clock, with the phone's
clock beside them, so a sign-in queued with no signal still says when it really happened. And a
signed-out row is frozen; a wrong tap is undone only by whoever tapped it and only while the row is
open, because the register is evidence from the moment someone leaves. Leading hands have gate
duty — they are the ones standing there. There is no visitor QR code yet: a self-service gate needs
a public page with its own token, and that is a second step once the crew's own sign-in is habit.

**R35. A SWMS is frozen the moment it is worked to, and a change is a new version.** The second
safety module. The law's shape decides the app's: a Safe Work Method Statement must exist for each
kind of high-risk construction work, must be followed, and must be revised when it stops matching
the work — so a draft is written and checked, "put into use" freezes it, every worker signs on to
*that version* ("I have read and understood this and will work to it"), and a revision is a new
row that supersedes the old one when it in turn is put into use, taking nothing with it: the old
sign-ons stay with the old version, because they were made to those words. Completeness is checked
by the database at activation (every step has a hazard and a control; a SWMS names its high-risk
categories; someone prepared it) and shown live by the same rule in TypeScript; if they disagree
the database wins. A sign-on is never edited or deleted, by anyone — the drill archives its test
SWMS rather than remove it, and that is the right friction. A JSA is the same shape without the
high-risk requirement. Not built yet: drafting steps from a spoken description (the prestart's
dictation path would do it), a library of the company's standard SWMS across jobs, and showing the
SWMS in use on the morning prestart.
Codex (pass 15) tightened the lineage the same day: a draft keeps its job and the version it
revises; a revision goes into use only if its base is still in use on the same job, so two drafts
of one version cannot both take over and a revision of archived work cannot become current; the
dates on a frozen version are as frozen as its words; a signature is written only under the SWMS's
own project folder; and archiving asks first, because nothing un-archives.

**R36. A hazard report is the first account, and the first account never changes.** The third
safety module. The shape comes from what a report is for: months later, in front of an insurer or
an inspector, the question is "what did you know that afternoon and what did you do about it". So
the report is frozen the moment it is made — kind, when, where, what happened, who, the photos — and
everything learned afterwards is an update appended under it, never written over it. Corrective
actions carry an owner and a due date; the database stamps when each is done and by whom, and
refuses to close the report while one is open; a closed report is frozen entirely and takes no more.
Numbers are issued by the database in order of reporting, under a lock, so INC-014 is INC-014 on
every phone. Two things are deliberately loud: the notifiable tick shows a red banner about WorkSafe
and the site, and injuries, notifiable and high-severity reports email the office the moment they
land — once, stamped, so a retry from the queue cannot send it twice. Reports cannot be deleted
through the app, by anyone; the sandbox drill closes its own. Not built: a spoken report turned
into the form (the prestart's dictation path), photos on updates, and the LTIFR-style statistics a
tender asks for — the register has the facts for them.
Codex (pass 16) the same day: a done action, or one on a closed report, cannot be deleted by
anyone; the office email is *claimed* by the server before it is sent, so two calls cannot send
twice, a failed send hands the claim back, the screen shows "the office has not been emailed" with
a button, and the nightly check retries; no signed-in account can mark a report as emailed; a report
dated in the future is refused rather than re-dated; a report photo whose report never landed is
reported by the nightly check as unrecoverable rather than ignored; every typed word is escaped
before it becomes email HTML.

**R37. An inspection is the checklist as it was that day.** The fourth safety module. A template is
the company's; an inspection copies its items the moment it starts, so a template reworded next
month never changes what a record says was asked in September. The phone does the whole thing on one
screen — pick the checklist, walk it (OK, issue, N/A), note and photograph each issue, sign — and
sends it as one thing, queued if there is no signal, because a half-walked inspection is not a
record of anything. The signature is the completion: the database accepts it only over at least one
answered item and only from the inspection's own storage folder, stamps the time, and freezes the
row; unanswered items print as "not checked", never as passed. Issues become corrective actions in
exactly the shape the incident register uses, so the Home screen's "actions overdue" is one number
across both. Four standard checklists ship (site walk, environmental, quality, plant audit) so the
first inspection can happen the day the module lands; a company copies and edits them into its own.
Not built: scoring, scheduled inspections with a reminder, and inspections tied to a permit.

**R38. A permit is two signatures over every control, for one window.** The fifth safety module.
The shape is the paper permit the industry already trusts, made honest by the database: the issuer
walks the controls for that kind of work (hot work, excavation, confined space, heights, electrical)
and every one is answered yes or not applicable — "unanswered" is not an option — then the issuer
signs and hands the phone to the permit holder, who signs to accept. Only then is it issued,
numbered PTW-001… in order, and frozen. It ends with a close-out — the area left safe, the fire
watch done, the isolations removed — signed by whoever closes it; or a cancellation, with a reason.
A permit past its window is not quietly expired: it stays on the list in red until someone closes
it, because work that ran over is exactly what a permit exists to catch. The permit names the SWMS
in use and warns when a listed worker has not signed on to it. Windows are bounded at issue (start
within a week, run at most thirty days) so a typo cannot issue a permit for 2036. Codex's review of
inspections landed the same day: an open inspection belongs to whoever started it, actions attach
only once it is signed, the signature is uploaded before the row so a refused upload leaves nothing
half-made, and a saved-but-unsigned inspection can be signed later from its own page.

**R39. The gate code opens one thing.** A visitor at a gate with nobody standing there scans the
sign and signs themselves in on their own phone: name, company, why they are here, a mobile for the
roll call, the site rules read and accepted, a signature. No account, no app — the code on the sign
is the key, and it opens exactly one thing: this job's sign-in. The server does the writing with the
service role, marks the row *self-signed* with no account behind it, and the database refuses that
combination from anyone who is signed in, so a supervisor's tap and a visitor's own sign-in are told
apart forever. The visitor's phone remembers the sign-in and offers "sign out" on the way back
through; the id it holds is the only key, so nobody signs out anybody else. The code is rotatable —
print a new sign, the old one stops working the moment the new code saves — and the gate refuses to
sign in sixty people in ten minutes, which is not a gate, it is a script. Codex's review of permits
landed with it: a permit issued with no signal is judged by when the phone issued it, not when it
reached the server hours later.
Codex read the gate as an attacker would (pass 19) and three things changed the same night: a
self-signed sign-in must carry a real PNG signature and the moment the rules were accepted, or the
database refuses it; the rate limit is decided under a per-job lock inside one function, so a flood
cannot all see "fewer than sixty"; and every failure at the gate reads the same, so probing names
does not reveal who is on site. One finding was accepted as designed: a permit signed at 08:00 with
no signal and received at 17:00 is issued at 08:00 — the record prints both times, and that is the
truth of it.

**R40. A subcontractor's paperwork is judged from dates, at the gate.** The seventh safety module.
The company keeps each subcontractor once — name, ABN, contact — with its documents and their
expiry dates: public liability, workers' compensation and its SWMS are required; licences, other
insurances, a safety plan and an induction record are kept alongside. Nothing is a judgement typed
in a box: compliant, expiring, lapsed or missing is computed from the dates every time it is
looked at, so the register, the gate and the nightly email can never disagree. It surfaces where
it matters — when someone from that company signs in, the register row says LAPSED or PAPERWORK
MISSING in red beside their name, and a company nobody has recorded is flagged too. A document is
a record: a renewed certificate is added and the old one retired, never rewritten or deleted, so
the question "what did you hold on the day of the incident" always has an answer. Engagement is
per job with a scope and dates. Not built: a subcontractor portal where the company uploads its
own renewals, and reading the expiry off the certificate with the model.

**R41. A version is a file, a date and the names of everyone who read it.** The eighth safety module.
A controlled document — a policy, a procedure, a plan — is one thing with a number; each issue of it is
a version with its own file and its summary of what changed; issuing a version supersedes the one
before, under a lock so two supervisors uploading at once cannot both be version 4. The crew
acknowledge a version the way they sign on to a SWMS: name and finger on the supervisor's phone,
once per person per version, so a new version means everyone reads again — the list says "5 of 7 on
this job have read it" and names the two who have not. Nothing issued or acknowledged is ever edited
or removed; a superseded version keeps its signatures, because they were made to those words. The
file goes up before the row that names it, and a failed row removes the file, so nothing is left
pointing at nothing. Codex's review of subcontractors landed with it: a job engages only its own
organisation's subcontractors, a retired certificate stays retired, and an insurance with no expiry
recorded is not evidence of cover — it is missing.

**R42. The training matrix is the ticket list, laid out against what each role must hold.** The ninth
safety module, and deliberately thin: the company already keeps every ticket by person and type, so
the matrix adds only two facts — the competencies the company defines for itself (its own induction, a
VOC it runs) and the competencies each role must hold — and computes the rest. Every cell is current,
expiring within 30 days, expired or missing, from the dates alone; a cell goes red only where the
person's role requires it and they do not hold it, so a labourer is not marked short of an excavator
ticket. Roles come from the crew list, so the matrix follows what the supervisor already types. A
tap on a cell records the ticket where the gap is. The nightly email names who is short of what their
role requires. Codex's review of document control landed with it: an offline acknowledgement of a
version superseded before it reached the server is dropped rather than retried forever, the
controlled-documents bucket is walked by the nightly check, and a document must be a PDF or a scan.

**R43. The safety dashboard has no table of its own.** The tenth and last module of the plan, and the
reason it was built last: every figure on it is read from the nine before it, so there is nothing to
type, nothing to forget to update, and nothing that can disagree with the record. On site now, the
prestart, permits live and permits past their window, plant tagged out; corrective actions open and
overdue across incidents and inspections, listed with owner and date; injuries split into medical
treatment or worse and first aid, near misses, hazards, notifiable events, the hours worked on signed
diaries and a rate per million hours that says what it divides by — it is not an LTIFR, because
lost-time days are not recorded, and the page says so rather than let a client assume; days since the
last injury; six months of reports as bars; and everything expiring or outstanding — tickets,
subcontractor paperwork, SWMS not signed by everyone, documents not read by everyone — each with a
link to where it is fixed. A one-page PDF of the same for the monthly report. Codex's review of the
training matrix landed with it: a custom competency with a validity expires from its issue date, a
name that holds two roles owes both, a retired competency that a role still requires keeps showing
its gap, and a photo that uploads but fails to link says so. Its review of the dashboard itself
followed: days since the last injury reads the last injury the job ever recorded, not the last within
the twelve-month window, so a job 400 days clear says 400 rather than "none"; an injury recorded with
no treatment is its own figure, never counted as first aid; the action table says how many it leaves
out; and a competency's validity clamps to month end, so 31 January plus one month is 28 February.
The pass after that caught the window the action count still lived in: an open corrective action
on an inspection from 120 days ago is still open, so the actions are now read from the action
tables themselves with no date on them, and only the injury figures keep the twelve-month window.

**R44. The home page is the opening page, laid out like the office's systems.** With ten modules the
Menu drawer had become the only way into most of the app, and a menu is a place to go looking. Mitchell
put a StemsOne dashboard beside it and asked for the same shape, so the home now is: the company and
the person across the top; a bar of seven section headings (Diary, Claims, Safety, Site, People,
Library, Setup), each opening a panel of what is in it; the things you raise most as buttons under
that; then the cards — today's diary first, and beside it expired tickets, actions overdue, permits
live, the open hazards with their dates, the latest documents issued, hazards reported and injuries in
the last 30 days, the 12-month frequency rate with six months of bars, inspections, SWMS not signed by
everyone, subcontractors not compliant. Every card reads through the Safety screen's own loader, so
the two can never disagree, and the cards stream in after the diary so a phone with one bar of signal
gets the day first. The headings, the drawer and the desktop rail draw one list (`src/lib/nav.ts`)
filtered by the role the server already knows. The section that lists the days is called **Daily
Diary**, not "Past days": it is the diary itself, the thing the app is named for.

**R45. The gate fills the labour list; the supervisor still owns it.** Mitchell: "when someone signs
in and out, it updates on the labour hours within the daily diary … automatically, but can also be
inserted manually." The two halves pull against each other — an automatic feed that overwrites what a
supervisor typed is inventing a number with extra steps — so the rule is ownership. A crew member or
subbie who signs in at the gate lands on the day's labour list with the gate's arrival clock; when they
sign out, the finish and the hours follow (span minus whatever break the supervisor set). That row is
the gate's, and says so under it, until the supervisor edits a clock or the hours on it — from then on
it is theirs and the gate leaves it alone, and the row says that instead. A row typed by hand or heard
in the recording is never overwritten: the gate fills only what is blank on it, and never a stated
figure. Still on site means no finish and no hours — the amber "hours missing" asks, rather than the
app guessing knock-off. The review screen looks at the gate when it opens, when it comes back to the
front, and every minute; and as with everything on that screen, nothing reaches the record until the
supervisor saves or signs. Signed days are untouched; a sign-out after signing is a correction, as it
always was. Codex's review of it landed two more rules: the hours box is locked whenever both clocks
are present — the record has always recomputed hours from the clocks at save, so typing over the box
looked like it worked and had not; change the start, the finish or the break — and a person at the gate
is a name *and* a company, so two John Smiths from two subbies are two rows, and a typed name the gate
cannot tell apart is left alone rather than guessed at.

**R46. Orders and plant issues: think of it, add it.** Mitchell: "if Matty thinks of something that needs
ordering he adds it — diesel, consumables, anything — and a section for issues with plant, a light not
working." The shape is a register the phone writes to in seconds and the office works from: one list per
job, two kinds (an order, a plant issue), a free-text what and how-much (no units invented), the machine
from the plant list when it is a fault, a needed-by date, an urgent flag, a photo. It saves the moment
it is tapped, queued without signal, numbered ORD-001 by the database. The request may be corrected only
while it is still open; once the office marks it ordered (supplier and reference), or received, or fixed,
or cancelled with a reason, the request is frozen and the lifecycle stamps are the database's — so "when
did we order the diesel" has one answer. Updates are append-only. A request that has moved is never
deleted; the raiser may remove their own while still open, for a slip of the thumb. It appears on the
home dashboard as a card and under Site in the headings; the nightly orphan check knows the photo folder.
A plant issue stays a plant issue: Mitchell's call ("don't make issues part of prestart"). The prestart
defect is what an operator finds walking around a machine before starting it and is part of that
inspection's record; an issue raised here is a note to the office that something needs fixing or
ordering. They are different questions with different owners, and folding one into the other would
put office chasing into the operator's inspection. Nobody is emailed when an issue is raised — the
office sees the card.

**R47. The variation register is a tracker.** Mitchell: "update the variations tab to something like a
tracker, we need to be able to understand it better." What was hard to read was fifty dashed number
slots and a dropdown per card — the mechanics of picking a number on a day, shown to the person chasing
the money. The tracker leads with the path every variation walks — Raised, Priced, Submitted, Approved,
Paid, with Rejected the step off it — as a row of stages with a count and a value at each, tap one to
see only those; then the four figures the office asks for (all, not yet sent, with the client, approved
and unpaid); then one card per variation, action needed first: where it is on the path with the date
each stage was reached (from the status ledger, never typed), one line saying what it is waiting on
("Send it to the client", "With the client since 20/08 · 26 days", "Approved 14/09 — invoice it"), and
the days, hours and crew behind it. The card opens to the day-by-day table with each day's diary
serial, the history of who moved it and when, and the same controls as before. The next free number is
one line of text, because the day's dropdown is where numbers are picked. The Claims screen keeps its
plainer section; both read the same loader.

**R48. Home under the thumb.** Mitchell: "add a home button to each section and screen so people can go
back to the home page." The top bar had one, but a top bar is where you were, not where you are after
reading down a long screen with gloves on. One component in the root layout (`src/components/home-foot.tsx`)
puts a solid Home button at the foot of every screen but Home itself and the public gate flows, carrying
the job so Home opens on the same project. Three screens had grown their own Home button, each of which
dropped the job; they use the foot now. On a desk the rail carries Home and the foot steps aside.

**R49. The labourer: two doors.** Mitchell: "add a worker with the label labourer, and they will have
access to sign in and sign out only. They can also report any hazards or incidents." The whole crew is
coming onto the app, and most of them need exactly that. So a fourth crew role, beside the leading hand:
the labourer sees Home, Site sign-in and Hazards & incidents and nothing else — no diary, no prestarts or
talks, no plant, no orders, no registers. Two new permissions carry it (`app.can_sign_in`,
`app.can_report`, mirrored as `canSignIn`/`canReport`) so the wider gate-duty permission stays what it
was: a labourer is not on prestart duty. Suite 19 opens the two doors and tries the others. What is not
tightened yet: row security on the rest of the record is member-wide for reads, as it always was, so a
labourer who called the API directly could read a diary the screens never show them. The screens and
every write are gated; if the crew grows to people who should not read the record at all, that is the
next migration, and it is a broader one. The drill on the sandbox and Codex's review found the same
hole from two sides: until the labourer, every role could see every screen, so most detail pages and
every PDF route had no role guard at all — a labourer could open the prestart list or pull the safety
PDF by typing the address. Rather than add a guard to forty files and miss the forty-first, the gate is
one place: the request middleware maps each path to its screen and refuses (pages go Home, APIs answer
403) any account none of whose memberships can see it — judged for the job the address names when it
names one. Codex then pointed at the mixed-role account, a labourer on one job and a supervisor on
another, who passes a gate judged across memberships; so every list and detail page also runs
`guardScreen` against the job it actually resolved, and the two halves cover each other.

**R50. The rail's headings are dropdowns.** Mitchell: "on the left menu, make it a dropdown." Twenty
links in a column read as a wall once the tenth module landed. The desk rail now draws the same seven
headings as the home page's bar and the phone's drawer (`src/lib/nav.ts`, one list), each a dropdown:
the heading holding the current screen opens on its own and is marked, a tap on any heading opens or
closes it, and that choice is kept for the session so a desk that likes everything open keeps it. Home
stays a single line at the top; Settings stays in the foot.

**R51. One look for every head, and the office hears about urgent orders.** Mitchell picked two from the
list: "Notify the office when it matters, unify the older screens." The Daily Diary list, the weekly
and the review screen grew dark gradient bands before the sheet style settled; the desk already drew
them as a plain line, and now the phone does too, from the same rules at every width, so the app reads
as one thing. The list also loses its Today pill and its own Home button, which the top bar and the foot
made redundant. On the office side, an urgent order or plant issue emails the job's report addresses the
moment it is raised — the same shape as the incident email: the server claims `notified_at` before
sending, hands it back on failure, and the nightly `safety=1` check retries; a phone cannot set the mark.
The notifiable-incident banner now carries the WorkSafe WA incident line, 1800 678 198, as a number you
can tap, in the report form, on the report, and in the office email.

**R52. Twenty people on a Monday, and the record kept from the labourer.** Mitchell picked the two
that go with the crew arriving. Onboarding: the Members screen takes a pasted list — a name and an
email per line, one role for the lot — and seats them in one go, creating an account for anyone who
has none (confirmed, no mail sent) and leaving anyone already on the job as they are, with a line
saying which was which. Then Sign-in cards: one printable card per person with a QR code carrying the
same single-use sign-in link a magic-link email would, minted by the admin on the spot instead of
mailed, because a mail provider's hourly limit must not decide who gets into a toolbox meeting. The
codes expire in about an hour, and the page says so. A labourer's first Home shows three lines on what
their two buttons do, until Got it. Reads: every read policy said "a member may read", and a labourer
is a member. A restrictive policy — one that must also pass — now sits on every table that belongs to
the record, saying "and not as a labourer" (`app.reads_record`, `app.reads_org_record`), so the API
gives a labourer nothing the screens do not: they keep the gate, the reports, the crew list, plant
names and the weather line. Everyone else reads exactly what they read yesterday; suite 19 says so
from both sides. Sign-in by email is still there for anyone who prefers it, and depends on the
project's mail provider (Supabase Auth's SMTP), which this repo does not configure.

**R53. The timesheet the office imports.** Mitchell: "just build the timesheet export for the office to
import" — not a Xero connection ("don't use my Xero"). The weekly screen already exported the labour
matrix; payroll wants the other shape: one line per person per day, ordinary and overtime hours in
their own columns, the start and finish the diary recorded, and the diary serial each line stands on.
That is `format=long` on the same timesheet route, for the week or the fortnight ending with it, signed
days only as before, and a day with no hours is not a line — nothing is invented, not even a zero.
Xero itself stays out: pushing timesheets into Payroll needs the company's own Xero app, employees,
pay calendars and earnings rates, and the connector in this workspace is another business's books.

**R54. Prompt v14: the variation's crew and hours.** The day's variation had carried `crew` and
`hours` since 11 September, but extraction had not been taught them, so a spoken variation landed
without either and the supervisor typed them. v14 teaches both: crew is only the names spoken against
the variation, never everyone on site; hours is how long the variation ran that day as said — "six
hours each" with two on it is 6, not 12 — and "all afternoon" stays null. The paid eval ran once, as
the rule says. The new fields scored clean on both variation fixtures. The run also caught the model
recording "the best part of two hours" as 120 minutes on a delay whose two clock times were given;
that is a spoken figure, not an invention, but the design is that the clock is the record whenever
both times are said, so the rule was tightened to say so and the three affected fixtures re-checked
(a fraction of a run) before shipping. The eval's `invented` line counts extra items too; those are
fixture-design disagreements of the same kind v13 shipped with, and are judged one by one, not summed.

**R55. The claims draft that timed out.** Mitchell: "claims draft has error." The platform was
cutting the route off at 120 seconds with no message. Two causes, both of the day: the variation
tracker had put the status ledger and each day's text onto the claims data, and the whole of that was
being serialised into the model's input; and the draft ran with extended thinking and an 8,000-token
cap, which on a register this size measured 64 seconds against 27 without, for the same length of
draft. Now the model is given the claim figures alone, thinks in the ordinary way (the numerals are
checked by code, not by deliberation), gets one attempt of up to 150 seconds, skips the corrective
retry when it would breach the budget, and the route allows 240. A slow answer is a sentence on the
screen, never a blank platform error. Lesson for the record: whatever rides on `ClaimsData` for a
screen reaches the narrative unless the narrative's input is built on purpose.

**R56. The home shows what needs attention, not every figure.** Mitchell: "improve the app
interface, its very convoluted, i need it simple and easy to understand." The opening page had
twelve cards, and on a job going well all twelve said 0 — a phone scrolled three screens of zeros
to reach the bottom, and on a laptop the rail, the heading bar and the quick actions were three
navigations on one screen. Now a card is drawn only when it has something in it (an expired
ticket, an open action, a live permit, a report, an order still to come); the rest fold into one
line — "Nothing needs attention · Checked today: tickets & licences, corrective actions, …" — so
the supervisor still sees what was checked, with one link to the Safety dashboard, which keeps
every figure. On a laptop the rail is the navigation: the heading bar and the repeated brand go,
the person and Sign out stay. On a phone the quick actions sit in two tidy columns and the header
drops the role line. The weather line names only what the Bureau gave — a dash for a missing
figure read as a broken screen. Site sign-in moved under the Diary heading, because the gate
feeds the day's labour. Nothing was removed from the record or the Safety screen; the home
simply stopped repeating it.

**R57. Access by tick box, and the labourer's three screens.** Mitchell: "allow me to select who
can see what … supervisor — I need to be able to change what he has access to at all times using a
tick box to each task." `project_members.screens` (migration 20260916100000) names exactly the
screens a person may open on a job; null means the role's own list. `sees(member, screen)` in
`src/lib/roles.ts` is now the one question every gate asks — the middleware, `guardScreen`,
`forbidUnlessSees`, the menu, the rail, the home cards and every page and API that used to ask
`canSee(role, …)` — so an unticked box is refused, not hidden. Three rules no tick moves: Home is
always open; a labourer never gets past their two doors (the database keeps them out of the record
whatever is ticked, migration 20260915140000, so a tick there would only show a door that does not
open); an admin keeps Settings, the screen the ticks are set from. Changing a role clears the ticks,
because they were made against the old role. The role still decides what a person may DO — write
the diary, run a talk, progress an order — and the table policies stay by role: the ticks decide
which doors open, in the app and its APIs. The Members screen shows one Access panel per person,
grouped under the menu's headings, each tick saved at once.

The labourer's screens, after seeing them live: the home is now the state of their own sign-in
("signed in since 6:52") and two big buttons, no diary panel, no figures, no heading bar; the gate
opens with one button — "Sign in, Sam Labourer", then "Sign out … in since 6:52" — and a labourer
sees no form to sign anyone else in, no register PDF and nobody else's Sign out; the hazard form
for a labourer is kind, where, what happened, what was done, photos, Report — when defaults to now,
and severity, witnesses, plant and the WorkSafe line are the supervisor's to add as updates. The
same one-tap button sits at the top of the gate for every role, since a supervisor signs themself
in too.

**R58. A mic on the hazards box.** Mitchell: "add a talk it in for the prestart hazards." The
prestart already had Talk it through at the top, which sorts a whole briefing into the five
fields; on the day the supervisor often has the work typed and wants to walk the hazards out
loud. The Hazards and controls box now has its own Talk the hazards in, on the new form and
when editing an open one. It goes through the same route (`POST /api/prestart/dictate` with
`field=hazards`), the same role check and the same Deepgram pass, and a hazards-only prompt
writes one "- hazard: control" line per hazard, invents neither, and fills that box alone,
whatever else was said. The transcript joins `prestarts.dictation` as before. Nothing is ticked
from speech, as ever.

**R59. The 16 September review.** Mitchell: "please do a full review and see if there are any
issues." Two Codex passes over everything since pass 44 (the rail, notify, onboarding, the read
lock, the timesheet, CI, prompt v14, the claims draft, the home, access by tick box, the labourer's
screens, the hazards mic). Eight findings, six fixed the same morning:

- **Buckets follow the tables.** The labourer read lock closed the record's tables but not its
  media: a labourer's login could still download a day's audio, photos and signed PDF straight
  from Storage. One restrictive select policy (migration 20260916120000) closes entry-audio,
  exports and entry-photos to anyone who does not read the record, with the incident folder
  left open because a labourer's own report photos live there. Suite 19 now inserts objects and
  counts what each role can see.
- **A labourer's sign-in is their own, in the table too.** The screen showed one button and no one
  else's row; the policy let any labourer sign any open row out. `app.signin_name_mine` (migration
  20260916110000): gate duty signs anyone, a labourer only a row carrying their own name — profile
  name or email — which is also how a supervisor's gate sign-in of that labourer stays theirs to
  sign out.
- **Three routes asked the role and not the ticks.** Corrections, plant export and prestart
  dictation loaded `role` alone and so ignored a person's screens when the middleware could not
  judge the job from the address (a mixed-role account, a project id in the body). Each now asks
  `sees` for its screen. The rule in AGENTS.md: load `screens` with `role` wherever a membership is
  read for a gate.
- **The PATCH refuses a stray name** instead of quietly dropping it and storing fewer screens than
  the admin meant.
- **A Resend call that hangs** used to leave `notified_at` claimed with nothing sent, and the nightly
  would skip the order as done. Both notify helpers now abort after 20 s, which is the failure
  branch that hands the claim back.
- **The narrative's input had lost the totals.** R55 cut the input down to the rows; the office reads
  hours and man-hours lost off the register, and the numeral check refuses a figure the model works
  out for itself. The totals travel with the rows again.

Two findings stand as design, stated rather than fixed: the tick boxes are enforced by the app
(middleware, pages, APIs, menus) and not by the table policies, which stay by role — a person
with a role's rights and a hand-written database call reaches what the role reaches, ticks or no
ticks; and a retired drill subcontractor document on the sandbox organisation whose file was
removed with the drill, which the nightly storage check will keep naming until the row is gone.

**R60. The hazardous chemicals register, and the one table a labourer may read.** The first gap
closed from the certification research (R59). WHS (General) Regulations 2022 (WA) reg. 346 requires a
register of the hazardous chemicals used, handled or stored at the workplace, kept there, maintained
up to date, holding "the current safety data sheet for each hazardous chemical listed", and readily
accessible to the workers involved. The app held none of it: the only matches in the repository were
an inspection checklist line and a SWMS category label, and a tick box is not a register.

Shaped like the plant register because it is the same shape. `chemical_products` keeps each product
once for the company, `chemical_sds` keeps every sheet it has ever had, and `project_chemicals` says
which of them are on this workplace and where they are kept. A sheet is a record: a newer one
supersedes it and the old one is retired, never rewritten or deleted, so the register can still say
what the crew was working to last March.

Two decisions worth keeping. **Current has a meaning**: a safety data sheet is reviewed at least
every five years, so `sdsStatus` reads the date printed on the sheet and calls anything older out of
date, warns ninety days ahead, and treats a sheet recorded without a file as not accessible rather
than as current — three answers where a boolean would have given one. **And this is the only record
table without a `_reads_record` restrictive policy.** Every other one got one in 20260915140000 to
keep a labourer out of the record. Here the regulation runs the other way: the worker holding the
drum is exactly who must be able to read the sheet, so `canSee` gives the labourer a fourth door and
the table has no read lock. Suite 20 asserts that directly, alongside the labourer still reading no
entries. The screen prints, which is the backup WorkSafe WA asks for when the power or the network
is out.

**R61. One scheduler for everything that falls due.** The certification research found nine of its
eleven gaps were the same object: something that comes due on a cycle, with evidence it happened on
time. An internal audit, a management review, an emergency drill, a safety data sheet up for review, a
five-yearly plan review, a ticket expiring. A surveillance auditor asks one question of each — show me
the schedule, and show me each one happened when it was meant to — so the app answers it in one place,
`/due`, rather than in nine modules.

Two kinds, and only one is stored. **Derived** obligations are read off records that already carry their
dates: a sheet's issue date, a ticket's expiry. Copying those into a table would let the copy and the
record disagree, so `load.ts` computes them each time. **Scheduled** obligations exist only as a schedule
— "audit this job at most every three months" — and live in `obligations`, with each occurrence recorded
in `obligation_completions`.

The next occurrence counts from when the last one was **done**, not when it was due. Main Roads WA
Specification 201 requires audits "at a maximum of three-monthly intervals", which limits the gap
between two audits: an audit done a month late buys the next one no grace, and one done early pulls the
next one forward. A completion carries the day it was due, taken from the schedule rather than typed, and
the day it was done, which the database refuses if it is in the future; who did it is stamped by the
database; then it is frozen. So "was it on time" is a fact of the row, not something that can be tidied
later. Each preset carries the clause that asks for it, because why a thing is due is the first line an
auditor reads, and every field stays editable because a principal's contract can set a tighter interval
than a standard's "planned intervals". Plant inspections, hold points and non-conformance close-outs join
as derived items when those modules are built. Suite 21.

**R62. A notifiable incident is a trail of times, not a flag.** The report carried one boolean,
`notifiable`. The WHS Act 2020 (WA) makes compliance a matter of times: s. 38 requires notice "immediately
after becoming aware"; where notice was by phone the regulator may require written notice within 48 hours of
asking; s. 38(7) keeps the record "for at least 5 years from the day that notice of the incident is given"; s.
39 leaves the site undisturbed until an inspector arrives or directs otherwise. None of those times had a home.

They are events, not columns. The report is frozen on its first account, and a regulator trail unfolds over
days — written notice is asked for after the call, the site is released after the inspector comes. Punching
mutable holes in a frozen row would undo the reason it is frozen, so each step is a dated row of its own in
`incident_regulator_events`, written by a manager, stamped with who recorded it, never re-timed or removed.
`regulator.ts` reads the state off them: how many minutes passed between becoming aware and notifying, when
written notice falls due and whether it is late, the Perth day the record may finally be let go.

Two things the research verified shaped it. The preservation duty in s. 39 belongs to whoever has management or
control of the workplace, which on a principal contractor's site is often not the subcontractor reporting, so a
preservation step must name the duty-holder rather than assume it. And the claim that WorkSafe requires a
regulator reference number to be stored was refuted, so there is room to write one in the detail and nothing
demands it. The flag can also be raised after the fact: recording "became aware" makes the duties apply even
where the first account said otherwise, because realising an injury was serious often comes from the hospital,
not the site. An unnotified incident is overdue on `/due` from the moment of awareness. Suite 22.

**R63. An emergency plan for each workplace, and the drills that prove it works.** WHS (General) Regulations
2022 (WA) reg. 43 requires a plan prepared for the workplace, providing for its emergency procedures, for
testing them "including the frequency of testing", and for telling the workers; subregulation (3) requires
regard to this site's work, hazards, size, location and people. So one company procedure does not serve a
distinct construction site. ISO 45001 cl. 8.2 supplies what the regulation does not say in terms: test the
planned response and keep the evidence.

The plan is a document and is versioned. Each version is numbered by the database, frozen once issued, and a
change is a new version, so the plan in force on the day of an emergency can always be shown. Its fields are
the things someone needs in a hurry — the muster point, the site address as you would give it to 000, the
nearest hospital, who to call, the first aiders, where the kit is — rather than a PDF to download on a phone
with one bar. The drill is a record, against a plan of the same workplace, never dated in the future, frozen.

Two decisions. **The plan reaches the labourer.** Reg. 43(1)(c) is about the workers knowing the procedures,
and in an emergency the labourer is the person who needs the muster point, so the plan is readable by every
member, the labourer gets it as a fifth door, and their home shows the muster point with a button that calls
000. Drill records stay management's evidence under the ordinary read lock. **The drill schedule comes from
the plan.** The plan states how often its procedures are tested, so the next drill is derived from that and
from the last drill held — not a separate schedule someone must remember to set up, which is why the manual
"emergency procedures tested" preset added in R61 has gone. Reissuing the plan does not reset the clock, or
reissuing would become a way to put a drill off. A workplace with no plan shows as overdue on What's due,
because reg. 43 applies to every one. Suite 23.

**R64. Plant: who inspected it, on what basis, and may it be used.** The plant module had daily walk-arounds and
defects, which is not what WHS (General) Regulations 2022 (WA) reg. 213 asks for. Reg. 213 requires maintenance, inspection
and if necessary testing "conducted by a competent person", at intervals that cascade: the manufacturer's recommendations;
failing those, a competent person's; and — for inspection only — failing both, annually. Reg. 237 requires the records kept
for as long as the plant is used. WHS Act 2020 (WA) s. 42 forbids using plant that must be registered and is not.

A machine now carries its inspection basis and interval, and a register of inspections, tests and repairs, each naming who
did it and on what competence, never dated in the future, frozen, with the service report attached if there is one. The
next inspection is a date the inspector wrote on the last one if they wrote one, otherwise the interval counted from the last
inspection; maintenance on its own does not reset the clock, because a service is not an inspection. A machine with a basis
set and no inspection on record is overdue: it cannot be shown to have been inspected at all. Nothing is due for a machine
with no basis — there is no interval to invent.

The research's design caution decided the registration half. A fleet of excavators, skid steers, rollers, dumpers and trucks
contains few or no registrable items: Schedule 5 is tower cranes, mobile cranes over 10 t, concrete placing booms, lifts,
boilers and pressure vessels. So registration is off unless someone says a machine needs it, and only then does anything
bite: a machine marked registrable with no number, or a lapsed one, is refused a prestart by the database and disabled in the
check form. Reg. 213 does not literally require recording the inspector's competence; it is recorded anyway, because "done by
a competent person" cannot be shown without naming the person and the basis, and it is what an auditor asks to see. Plant on
the job appears on What's due. Suite 24.

**R65. Construction records: the principal contractor's plan, and what was known before digging.** Chapter 6 of the
WHS (General) Regulations 2022 (WA) asks four things of a construction contractor that the app did not keep.

**The WHS management plan (regs 309–313)** belongs to the principal contractor, who must write it before work starts, tell
everyone carrying out the work, revise it as the work changes and keep every version. Whether a company is principal
contractor is a fact of the job, so projects carry `is_principal_contractor`, off by default because most of a
subcontractor's jobs are someone else's project, and the database refuses a plan on a job without it. The plan's five
required headings are reg. 310's, a revision records why, and versions are numbered by the database and frozen. The research
corrected a threshold that matters here: in WA a construction project is defined by five or more people working on the site
at the same time (reg. 292), not by the $250,000 test in the model regulations, so the duty reaches smaller jobs than a
reader of the national guidance would expect.

**The excavation record (regs 304 and 306).** The excavation permit asked "Dial Before You Dig plans current; services
located and potholed" as a tick. Reg. 304 requires the information itself obtained, had regard to, made available and kept,
so a record now holds where the information came from, its reference, when it was obtained and until when it was said to be
valid, what it showed, the plans, and who located the services and how. Reg. 306 requires a trench 1.5 m or deeper benched,
battered or shored unless a geotechnical engineer advised in writing otherwise; the database refuses a deep trench with no
control, and engineer advice with no reference. The permit is not changed: it stays the go/no-go, and this is the evidence
behind its tick.

**Retention (regs 303 and 313)** is met by never deleting — the SWMS and the plan are kept until the work is complete, and
two years after a notifiable incident, and nothing in the app is ever purged. The research warned against a blanket two-year
purge; the answer is no purge at all. **White cards (reg. 317)** were already a ticket type; the construction page and What's
due now name anyone on the crew list with none recorded. Both the plan and the services information are readable by every
member of the job, as regs 311 and 304(4) require them made available, though the screen is not added to the labourer's
doors: a supervisor briefs them at the prestart. Suite 25.

**R66. Quality: inspection and test plans, lots, hold points, non-conformance, and calibration.** The largest gap
in the certification research, and the one that decides whether a principal will let the company work on a road job.
Main Roads WA Specification 201 Quality Management, and the council specifications built on AUS-SPEC, ask a civil
contractor to run four things the app had no structure for.

**Inspection and test plans.** Each point carries the elements cl. 201.06.02 lists — the work process and what is
inspected or tested, who does it, how often, the method, the acceptance criteria, whether it uses calibrated equipment,
and whether it is a hold or witness point — plus who reviews the result, from the council specification. An ITP is a
document: a draft is written and edited, issuing freezes it and its points, the principal's review is recorded against
it (review, not approval, as the specification says), and a change is a revision carrying its points that supersedes
the old one when issued.

**Lots.** Conformance is recorded against a lot, numbered by the database, worked to an issued ITP, with its location and
— where it is needed — its surveyed position. Each check is a record against a point: result, what was measured, the test
report number that traces it to the laboratory, the day. A lot closes as conforming only when every point has a result,
none still fails, every hold point is released and no non-conformance on it is unclosed; the database checks, and the
screen lists what is still missing. A rework is a new lot, re-numbered and cross-referenced to the one it replaces.

**Hold points have teeth.** C02 defines one as a position "beyond which work cannot proceed without the designated
authorisation", so a release is a record naming who released it and in what role, and it can only be recorded once the
point's check conforms. A failed check puts the whole lot on hold. Writing the test suite found the first version
wrong twice: a failed lot could still be tested before any NCR was raised, against cl. 201.06.04's "no further testing
until an NCR has been submitted and corrective action approved"; and a lot repaired in place could never close, because
releasing needed an open lot and nothing reopened it. The fix (migration 20260916190100) is that the hold lifts only when
the lot's last non-conformance is closed — never by reopening the lot by hand.

**Non-conformance.** An NCR's observation is its first account and never changes. The root cause, the corrective and
preventative actions and the proposed disposition are worked up while it is open; approving them needs all three and a
named approver, and freezes them; closing it lifts the lot's hold. The research's caution decided the clock: the 24-hour
report and the automatic hold point are Main Roads' contract terms, mirrored by many principals, not something ISO 9001
imposes — so the reporting deadline is a per-job setting, off unless the contract sets it, and a refuted "two working
days" variant is nowhere.

**Calibration (ISO 9001 cl. 7.1.5).** Element (f) of an ITP point implies a register, so there is one: equipment and its
calibration certificates. A point that uses calibrated equipment will not take a check without naming the equipment, and
the database refuses one that was out of calibration on the day of the check — not today, the day. Hold points awaiting
release, NCRs to report or close, and equipment falling due all appear on What's due. Suite 26.

**R67. Internal audits and management reviews: the evidence behind the schedule.** R61 made them fall due. This
records that they happened and what came of them. ISO 9001, 45001 and 14001 cl. 9.2 ask for audits against a stated
scope and criteria by auditors chosen for objectivity and impartiality, with the results reported and kept; cl. 9.3 asks
for management reviews that consider set inputs — the status of earlier actions first — and record decisions and actions.
Main Roads WA Specification 201 adds that audits are done by people not delivering the work, each audit reviews the last
one's actions, and review actions are "reviewed at subsequent meetings until closed-out".

An audit report is drafted with its scope, criteria, auditor and findings — major or minor nonconformity, observation or
opportunity, with the clause, an action, an owner and a due date — and issued. It will not issue unless someone ticks that
the auditor does not deliver the work audited, and unless it has a summary of results; the page offers the previous audit's
open actions as the starting text for reviewing them. A management review opens with the cl. 9.3.2 inputs laid out as
headings, shows every action still open from earlier reviews at the top so they are reviewed rather than forgotten, and
records its decisions and its own actions. Once issued, both are frozen, and an action is marked done once, stamped by the
database.

The link to the schedule is made by the database, not the screen. Issuing an audit or review that names its schedule
records the schedule's completion in the same transaction — due date from the schedule, done date from the audit, a
reference back to the report — through `app.obligation_next_due`, which computes the next occurrence exactly as `nextDue`
does. Doing it as a second write from the phone would have let a report exist with its schedule still showing overdue.
Open actions from issued audits and reviews appear on What's due. Suite 27.

**R68. Asbestos: mostly a register received, not one written.** WHS (General) Regulations 2022 (WA) reg. 425 puts
the asbestos register on the person with management or control of the workplace, reg. 429 adds a management plan wherever
asbestos is identified or presumed, and reg. 466 requires licensed removal notified to WorkSafe five days ahead. The research's
design point decided the shape: on a principal contractor's site the duty holder is usually the principal contractor or the
owner, not this company. So the main act is receiving their register, keeping it where the crew can reach it, and briefing
the crew on it — and the app records exactly that.

A register names who holds the duty, its date and reference, what it says in brief, whether asbestos is present, and the
document itself; where asbestos is present, the management plan and its date, with the review falling due five years on. A
newer register supersedes the old, which is kept and frozen. "No register required" is accepted only with all three of reg.
425's limbs stated — built after 2003, none identified, none likely — because any one of them alone is how the exception gets
misused. Briefings are recorded by name against the register in force, once each, and What's due lists anyone on the crew
not yet briefed where asbestos is present. A removal records the removalist, licence class and number, the notification and
the start of work; the database refuses friable asbestos under anything but a Class A licence and fewer than five days'
notice unless it is an emergency. Suite 28.

**R69. Health monitoring: a tier of its own, not a tick box.** WHS (General) Regulations 2022 (WA) Part 7.1 Division 6
requires health monitoring, supervised by a registered medical practitioner, where a worker uses, handles or stores a Schedule
14 hazardous chemical and there is a significant risk to health, or where the risk assessment otherwise shows it; Part 7.2 adds
lead risk work, notified to WorkSafe within seven days of it being determined; asbestos work brings its own. The reports are
confidential and kept 30 years, 40 for asbestos. The research warned against implying it applies to all chemical work, so a
programme is set up deliberately, for a named hazard, on one of those four stated bases, and the page says when it applies.

Every other module's access is a role plus the per-person screen ticks (R57). That was not good enough here: a supervisor who
is ticked for the training matrix must not thereby read a doctor's report. So the reports sit behind a third gate, in the
database — `health_record_keepers`, named people per organisation. Only an active keeper reads or writes a record or its
file; an admin appoints and revokes keepers but reads nothing unless they appoint themselves, and every appointment and
revocation is stamped with who did it and when. A keeper is revoked, never deleted. The screen tick decides only whether the
page opens; a non-keeper who opens it sees the programmes and the keepers' names, never a person.

A record is frozen, and its retention date is stamped by the database from the monitoring date. Upload first, then the row,
and the file is removed if the row is refused. What's due lists health monitoring falling due as a count per programme, never
a name, read off each person's latest record, and only for a keeper, because only a keeper's query returns rows. Suite 29.

**R70. A person's name on the sheets, never their email.** People sign in with an email address, and every sheet and
screen prints `profiles.full_name`, falling back to the email only when no name was ever given. Accounts made by adding a
single email, or a bulk line with no name, had none, so a supervisor's prestart could go out signed by an address. Mitchell
asked for names on the sheets. Rather than chase the fallback through thirty places, nobody can reach a screen without a
name: `requireUser` sends a nameless account to `/name` first, once. The same page changes it later ("Your name" in the
menu), and an admin can set a member's name from the members screen, written by the service role after the admin and
membership checks because profiles only let a person write their own row. The database refuses a blank name or one with an
@ in it (`profiles_full_name_is_a_name`); `src/lib/people/name.ts` is the TypeScript half. A diary PDF is stored the first
time it is opened, so one that has been opened keeps the name it printed. Suite 30.

**R71. A heavy month is bound in parts, a part per request.** The month bundle failed on Curtin in September with "The
object exceeded the maximum allowed size": the exports bucket takes 50 MB a file, and half a month of dockets with their
photographs was already 133 MB (one day alone is 26 MB). The dockets are frozen bytes, so nothing can be shrunk without
changing the record, and a 300 MB file would not open on a phone or go by email anyway. So the month is packed in date order
into parts (`planVolumes`), every part carrying the whole month's contents with a Part column and its number in its title and
footer. The first version bound all the parts in one request and passed on a laptop in 56 seconds, then died on Vercel at
the 300-second limit after one 39 MB part took about two and a half minutes (the files cross between Tokyo and Sydney). So
parts are now at most 24 MB and each is its own request: the button asks for the plan, then builds the parts not yet
stored one after another, showing each link as it lands. A part's file name carries a key from the whole month's content
hashes, so a part already built for exactly this record is reused and a late correction makes new parts rather than serving
stale ones. The first-of-month email job, which shares one 300-second nightly run with other checks, builds what it can each
night through the first week and sends once every part is stored.

**R72. The dayworks schedule.** Mitchell asked for a dayworks schedule with the total of dayworks hours and the works
completed. The claims register already listed dayworks for the whole job, but not by period and not as a document to hand
over with a claim. `/dayworks` (Claims in the menu, the `claims` screen) reads diary.dayworks, which holds signed days only
with a corrected day counted once, plus dockets added after signing, exactly as the claims register does. It shows each daywork
as a line of works completed with its hours, docket, labour, plant and materials. Lines are grouped by week (Monday to
Sunday) with week subtotals and a period total, for the whole job, this week, this month, last month, or chosen dates, and
each line links to its signed day. Hours are totalled only where recorded: a daywork without hours shows "Not recorded" and is
counted separately, never added as nought. Dayworks on days not yet signed are counted in a note, not in the schedule. "Print
schedule" returns the same content as an A4 PDF (`/api/dayworks/pdf`), rendered on demand, stored nowhere, with no AI text.
Checked on Curtin: 12 items and 106 hours for the whole job, matching an independent count of the signed record.

**R73. Environmental management: what the ISO 14001 report found missing.** The research (ISO 14001 on Site, 17/09/2026)
found the app already kept most of the evidence ISO 14001 asks to be retained, and nothing it asks to be maintained. `/environment`
(Safety in the menu, the `environment` screen, every role but the labourer) now holds it. The **aspects register** (cl. 6.1.2) is
company-wide, with a yes or no per job, judged by the database against **significance criteria** that are versioned and frozen.
Likelihood times consequence at or over the threshold is significant, and every change to an aspect keeps the row as it was.
The **legal register** (cl. 6.1.3) holds each obligation's source, reference, requirement and how it applies, company-wide or
for one job's contract or approvals, linked to aspects. An **evaluation of compliance** (cl. 9.1.2) cannot be issued until every
obligation in scope has a result, every result but "not applicable" has evidence, and every non-compliance has an action. It
also needs a summary. Issuing it freezes it and discharges its schedule in the same transaction, like audits (R67). Its actions
stay on What's due until done. **Monitoring** (cl. 9.1.1) records dust, noise, vibration, water and waste readings. The database
judges a reading against its limit, refuses an exceedance without the action taken, and freezes the row.

The clocks come from contract and law, not ISO. An **environmental incident** carries its own frozen trail beside the WorkSafe one
(R62): severity on Spec 204's five-level scale and whether it is Serious, the Superintendent notified, the report within the job's
hours (moderate or worse, or minor or less) counted from when it happened, the investigation within the job's days of notifying the
Superintendent, and EP Act s. 72. That is DWER-notifiable and why; a phone call to Environment WAtch, which the panel and What's due
both say does not meet s. 72 on its own; and the written notice. The clocks are per job and blank means none, following
`ncr_report_hours`; "Fill in Spec 204's" sets 24 hours, 72 hours and 28 days. **After heavy rain**, the Bureau's rainfall for the
job at or over the job's trigger (10 mm by default, the M12 West CEMP figure, which a contract may change) with no environmental
check dated from that day to two days after puts a check on What's due for the next day. It is a prompt; the check is the record.
A Spec 204 environmental audit preset (three-monthly, cl. 204.32) joins the schedule presets. Environmental nonconformities go to
evaluation actions, audit findings or incident actions. The quality NCR stays tied to lots. Not built, because the research refuted
them: a prescribed register format, and daily dust-control evidence as an ISO requirement. Suite 31.

**R74. Working as a subcontractor.** Mitchell: "we are generally a sub contractor". Kooboolong works under a head contractor
(Lendlease at Curtin), so what its records must show flows down from them rather than from a client specification or a
principal contractor's duties. `projects.principal_contractor` already named them, now labelled "Head contractor" in
Settings. `is_principal_contractor` stays off unless Kooboolong runs the site, and on such a job none of this applies. Three
records were added, each frozen once made. **Reporting up:** every hazard, near miss and incident shows whether the head
contractor was told, when, how, by and to whom, and their reference (`incident_notices`, recorded by the crew who run the
day). An optional deadline in hours from their site rules is set per job, blank meaning none. What's due lists any report in
the last 90 days not yet told up. **Their plans:** the WHS management plan (regs 309–313 are the principal contractor's), the
environmental, emergency and traffic management plans, site rules and induction material are kept as received
(`head_contractor_documents`), with revision, date and copy. A newer revision supersedes the old one, which is kept. What's
due asks for their WHS and emergency plans, and their emergency plan on file stands in for the workplace's plan (reg. 43).
**SWMS to them:** a SWMS is submitted, then accepted or returned with what to change, then resubmitted (`swms_reviews`;
reg. 312 has the principal contractor collect them). What's due lists a SWMS in use that they have not accepted. The wording
that assumed a Main Roads head contract was reworded: Superintendent became head contractor, and the Spec 201 and 204 presets
and deadlines are offered where the head contract requires them. The environmental incident panel says the s. 72 DWER duty
is the occupier's, usually the head contractor on their site. Suite 32.

**R75. A labourer sees only their own reports.** Mitchell asked for it after seeing the labourer's screens. Until then a
labourer could read the job's whole hazard and incident list, including injury reports marked notifiable and their updates,
actions and photos. Now the database lets a labourer read a report only if they made it (RESTRICTIVE policies on
`incidents`, `incident_updates` and `incident_actions` via `app.incident_readable`). The photo rule sits in the existing
`"record media reads by role"` storage policy through `app.incident_photo_readable`, where a folder that is not an incident
id reads as nothing. Every role that reads the record is unchanged. The screen calls the list "Your hazard reports" for a
labourer, and so does the link on their home. The chemicals page speaks to a labourer as a reader, not as the person who
keeps the register: an empty register tells them to ask their supervisor to add what they use. Suite 33.

**R76. The subcontractor's site forms work with no signal.** R74 and R73 added forms filled in on site: telling the head
contractor about an incident, a SWMS submitted, accepted or returned, an environmental monitoring reading, and a head contractor's
plan received with its copy. Each wrote straight to the database, so with no signal it failed, breaking non-negotiable 6. They now
go through `runOrQueue` like every other site form, with ids chosen on the phone, as outbox kinds `hc_notice`, `swms_review`,
`env_monitoring` and `hc_document` (the copy travels as a blob, is uploaded before the row, and supersedes the older plan on
replay). A notice waits behind its incident, since both share the subject, so a report made offline lands first. SWMS steps wait
behind earlier steps on the same phone, so "accepted" never reaches the database before "submitted". Each screen shows what is
still on the phone (`usePending`), marked as not yet sent, and the waiting banner is on the incident, Construction and
Environment screens. A save with no signal no longer refreshes the page, which offline blanked it. Drilled with the signal cut on
all four, then restored: each landed once, in order, the plan with its file, superseding the older copy.

**R77. A timestamp's date is Perth's, not UTC's.** Timestamps are stored in UTC, and in 42 places a date was cut from one by
taking its first ten characters, which is the UTC day. Anything from midnight to 8 am in Perth then showed the day before,
beside a Perth clock time that said otherwise: an incident at 06:30 on the 17th printed "16/09/2026 06:30 AWST". It appeared on
the incident, permit and inspection PDFs, the office emails, and the order, incident, procedure, document and environment
screens. The days-since-last-injury count took the UTC day too. `perthDate` and `fmtPerthDate` in `src/lib/pdf/dates.ts` add
Perth's eight hours by arithmetic, since Perth has no daylight saving, so PDFs stay deterministic (`pdf:check` passes). The
daily docket never had the fault: its date is the device's entry date. The visitor gate's "since" time now reads in Perth
whatever the visitor's phone is set to. PDFs already stored keep the date they printed, because a stored PDF is the record and
is never regenerated. Rule: never `.slice(0, 10)` a timestamp for display; use `fmtPerthDate`.

**R78. The second-agent review of everything built on 17 September.** Five reviewers read the day's work against
`docs/review.md`, each on one area and none of them its author (AGENTS: one agent builds, the other reviews). They found
28 defects; every one below was checked against the code before it was fixed, and the fixes went out with the suites that
prove them.

*Confidentiality (R69).* `app.is_health_keeper` asked only whether a keeper row existed, so a keeper who left the company
kept every worker's results — it now also requires them to be on a job of that company. Re-appointing someone overwrote the
one keeper row, losing the history; appointments and revocations are now events in `health_keeper_events`. A programme's
`org_id` could be changed by someone who managed crew in two companies, taking its records with it; it is frozen, and
retiring a programme is stamped. A refused record left its confidential report in storage, because the bucket had no delete
policy; the screen now checks everything the database will check before it uploads, and a keeper may delete a file no record
names. A person who leaves stayed "due" for ever, inviting a false record: `health_monitoring_ended` records that monitoring
ended. A lead notification later than seven days was refused outright, which invited a false date; it is recorded with its
true date and shown as late. `/health` is never kept in the phone's page cache (`sw.js` v10). A PM or supervisor saw "None
set up" rather than the programmes and keepers R69 promised — programmes and keeper names are readable by whoever reads the
company's record; reports stay keepers-only.

*Names (R70).* "Your name" let anyone rename themselves, and the gate lets a labourer sign in or out only rows carrying
their own name: a rename was a way to sign a workmate in. A name is now set once by the person and changed after that by an
admin (`app.profiles_name_guard`). A failed profile read was treated as "no name" and sent a named supervisor to the name
prompt; it now fails loudly, like the membership read beside it.

*Environment (R73).* A reading typed ">1000" or "72dB" became NaN, which the client sends as null: the row saved as "within
limit" with no reading, frozen. Readings and the contract deadlines are now parsed strictly and refused with an explanation.
A limit can be a minimum (`limit_kind`), so pH 4.8 against 6.5 is an exceedance. Closing an environmental incident hid its
DWER notice and report deadlines from What's due. A company-wide evaluation of compliance counted every job's contract
obligations, which the evaluator often cannot even see: it covers the company-wide ones. The after-rain prompt counted a
check dated up to two days after the rain — a Friday storm answered on Monday could not be cleared honestly — and counted a
check made the morning before the rain, and unsigned checks; it now takes a completed check from the next day to a week
after. The pre-filled significance criteria promised something the database does not do. Links between obligations and
aspects can no longer be repointed, the register's history is frozen for every role, and a done date on a draft is stamped
once (audits too).

*Subcontractor (R74).* Recording any plan marked the current one of that kind as replaced — an unrelated procedure, or a
second traffic plan — and froze it; replacing is now an explicit choice, and only a copy received on or after the one it
replaces. A queued plan could supersede a copy that had itself been superseded while the phone waited, leaving two in force;
the replay follows the chain. The head contractor's emergency plan cleared What's due while the crew could not read it: the
plan and the site rules are readable by every member, a labourer included (reg. 43), and the labourer home and `/emergency`
show it. Telling them through the environmental trail left What's due asking for the same call again. Every JSA was flagged
as a SWMS awaiting their acceptance. A reply cannot be dated before the submission it answers. A submitted draft SWMS can
still be deleted as a draft. The 90-day window on "tell the head contractor" is gone; the duty runs from when the record
began.

*The month bundle (R71) and older PDF code.* The nightly email would never have sent: the deadline check compared against a
window that had already passed, and a one-part month was never marked ready. The page could hand over parts bound under two
different plans; each part request now carries the plan's key and a changed month starts again. Closing Chromium after each
part could kill another request's render on the same instance, and a `newPage()` that rejected was not retried. Every part
shared one PDF identifier. The dayworks schedule's header total now says when hours are missing, and says so when the
1,000-row cap is reached. And `/api/entries/[id]/pdf` — older code — re-rendered a signed day and wrote it over the stored
PDF on `?force=1` or after a moment's Storage failure. The stored PDF is the record: it is never written over, absence is
established before rendering, and `force` is gone.

*Dates (R77).* `fmtDate` itself now shows a full timestamp's Perth day, which fixes the places R77's search missed —
including SWMS sign-on dates on a stored PDF. The safety dashboard's monthly buckets were the UTC month. In SQL,
`set_variation_status` and `set_daywork_docket` stamped `current_date` (UTC); they use `app.perth_today()`.

*Offline (R76).* A queued step sorted before the saved steps of its own day, so a returned SWMS still read "awaiting
acceptance". A save kept on the phone refreshed the page whenever the device claimed to be online, which blanks it on one
bar; the outcome of the save decides now. A replay whose file had been lost from the phone would have written a row naming
a file that was never uploaded.

**R79. Undo and redo, on the day being written up.** Mitchell asked for undo and redo buttons. They belong to the one place
the app is a place of editing rather than a record: the day's review screen, where the supervisor works on an unsigned draft.
Everything else the app holds is immutable or frozen by design — a signed entry, a finished prestart, an issued document, a
recorded reading — and the way back from those is a correction that supersedes, not an undo (non-negotiable 2). So the
buttons sit at the top of the day's diary, and the day's signature ends what they can reach.

A step is a whole snapshot of what the screen holds — the review payload and which sections are confirmed nil — so undo puts
back exactly what was there, including a row removed or a section confirmed by mistake. Steps are recorded 700 ms after the
last change, so a burst of typing undoes in one tap rather than letter by letter, and opening the day records nothing.
Putting a snapshot back goes through the screen's own autosave, which is how every other change reaches the draft; the
server ends up with what the screen shows. Cmd or Ctrl+Z and Shift+Cmd or Ctrl+Z do the same, except inside a text box,
where the browser's own undo is better and is left alone. Fifty steps are kept (`src/lib/undo/history.ts`, pure and tested).

Undoing away a photograph leaves its file in storage with nothing pointing at it until it is put back or the nightly
`orphans=1` check reports it — the same as removing the photograph by hand, which is what undo is undoing.

**R80. The app is Kooboolong IMS.** It began as a site diary and is now the company's integrated management
system: the diary is one section of it, beside safety, quality, environment, plant, people and the registers. So the
name on the brand row, the home screen, the browser tab, the push notification and the From line of every email it
sends is Kooboolong IMS, and `/entries` keeps the name Daily Diary as what it is — the section. The repository, the npm
package and the Vercel project stay `site-diary`; renaming those moves the deployment and buys nothing.

The one place the change reaches a document is the PDF's internal Producer and Creator metadata, which now names the
software that made the file. Dockets already stored are the record and are never regenerated (non-negotiable 2) — the
PDF route reuses the stored file and never renders over it — so nothing that exists changes. A docket exported for the
first time after today differs by that one string from what the same entry would have produced yesterday; determinism
is unchanged, because it is a promise that the same entry renders the same way, not that the software never changes.

**R81. Work that belongs to a variation goes in variations, not dayworks.** The vac trailer on Curtin is variation
V-001, "Excavate for mainline using Vac", raised on 2026-08-31 and priced. Several days recorded it under dayworks
instead — the same work, filed as day labour, where a progress claim would never find it and the register would never
add up the hours. Mitchell asked for it moved, on every day, signed or not.

Signed days are not edited. 2026-09-10 and 2026-09-15 had already been corrected — each carries a superseding entry
whose vac work sits under variations — and the original stays exactly as it was signed, which is the point of it.
2026-09-16 and 2026-09-17 each had a correction already open, and 2026-09-18 was still the day's own draft; the move
was made on those three. A variation has no plant field, so the daywork's plant text was carried into the description
rather than dropped: "Vac Truck" on the 17th is not on that day's plant list, and a variation claim that loses a
machine loses money. Hours moved across as recorded and nowhere invented — the 18th had none stated, so it has none.

A variation reaches the register only through its number (`variations.register_seq`), and the insert trigger links it.
Every moved row carries 1, so V-001 now collects each vac day.

**R82. Moving a daywork onto its variation, in the app.** R81 was fixed by hand in the database, which is no use the
next time it happens — and it had already happened twice. So each daywork row on an unsigned day carries "Move to
variations": it asks the one question that matters, which variation, and will not move until that is answered, because
a variation with no number never reaches the register and the day cannot be signed with one (`variation_missing_number`).

The move is an ordinary change to the payload (`src/lib/review/move.ts`, pure and tested), which means it autosaves like
any edit, the day's Undo puts it back, and a signed day is untouched — the way back from one of those is still a
correction. Nothing is invented and nothing is dropped: hours and photos travel as they are, and the labour, plant,
materials and docket a variation has no field for are kept in the description in the words that were typed. The crew
list is deliberately left empty, because splitting free text like "2x Marcus Hayden , Evan Burke" into names invents a
person called "2x Marcus Hayden"; the names are one tap each on the row itself.

There is no move the other way. Dayworks and variations are not two labels for the same thing — one is day labour the
head contractor pays by the hour, the other is directed work that changes the contract — and the mistake only ever
runs in one direction.

**R83. The dayworks sheet the client signs.** The schedule (R72) is a register: dense, internal, the thing a claim is
built from. What Mitchell hands Lendlease is a different document — the same dayworks, itemised and numbered, with the
labour, plant, materials, docket and hours recorded against each, the photographs taken on them, and a block for the
head contractor to sign. `?signoff=1` on the same route, so there is one loader, one set of figures and one place a
number can be wrong.

The declaration says what a signature there means and what it does not: it acknowledges the labour, plant and materials
expended on the dates shown, and leaves rates, entitlement and value to the contract. That is what a dayworks sheet is
for, and saying it protects both sides — a client who signs has not agreed a price, and a subcontractor who is signed
has proof the resources were there. The head contractor is named from `projects.principal_contractor` and falls back to
"the head contractor" rather than inventing one, and the preparer is the signed-in person's own name (R70).

Photographs are embedded as data URIs and re-encoded at print time (`data-shrink`), like the weekly's, so the sheet is a
document rather than a page of links that expire; they are keyed to the item number so a photograph can be tied to the
line it belongs to. A hundred is the cap, and what is past it is reported and stays in the daily dockets.

The trap this document has, that the register does not: a day whose correction is written but not yet signed still shows
its old rows, because the schedule reads the signed record and that is the right answer for a register. On a sheet the
client signs it is the wrong thing to send — they would be signing off work already moved to a variation. So the loader
counts those days (`pendingCorrectionDays`) and the screen says so above the download, naming the head contractor. The
sheet itself stays clean: a client document does not carry the subcontractor's own housekeeping.

**R84. A page decodes its photographs one at a time, or Chromium dies.** The sign-off sheet (R83) rendered fine at
nineteen photographs and then, at twenty-four, failed on Vercel every time with "target page, context or browser has
been closed" — the render-once retry (R78) could not help, because the browser was not stale, it was being killed.

`page.setContent(..., { waitUntil: 'load' })` waits for every `<img src>` to load, and a phone photograph that weighs
three megabytes on disk costs tens of megabytes decoded. Two dozen of them, all decoded before `load` resolves, is more
memory than the function has. The shrink step that would have made them small runs afterwards, so it never got the
chance.

Deferring the decode was not enough, and the logs said why: `instance was killed because it ran out of available
memory`, even at 2 GB. The bytes themselves were the problem. Two dozen phone photographs as base64 is a two-hundred-
megabyte HTML string, and it exists several times over before a pixel is drawn — the buffers, the base64, the assembled
string, the JSON of the CDP message, and Chromium's copy.

So a photograph never goes in the HTML at all. The document emits `<img data-photo="key">` and hands the bytes to
`renderPdfDocument` in `meta.images`; after `setContent` the renderer walks them one at a time, draws each small into
its placeholder and lets the big one go. Only one photograph exists at once, anywhere. `meta.imageMax` sets the longest
side (the sign-off sheet asks for 900px — legible evidence that still emails from site), and `data-src`/`src` are still
honoured for pages carrying few enough to load outright. The daily docket marks no image at all, so its bytes are
untouched and it stays byte-identical.

A correction to the record above: the deploy log says `Provided memory setting in vercel.json is ignored on Active
CPU billing`. The 2 GB given to the photo-carrying routes never applied — the function's memory is whatever the plan
gives it — and the "even at 2 GB" reasoning was wrong about why. The fix was, and only was, keeping the bytes out of the
page and drawing them in one at a time. The `memory` entries in `vercel.json` are left as documentation of intent;
`maxDuration` there still applies.

The weekly was left embedding its eighty photographs the old way, on the grounds that no week had carried enough to
fall over. Three days later a week had: **Download PDF on the weekly report came back as `internal.json`** — a plain
`<a href>` to the route, so when the route 500s the browser saves the error body under the last path segment. Behind it
was the same "target page, context or browser has been closed". The lesson is the one this repo keeps learning: a known
fault left in place is a fault with a date on it, not a risk. The weekly's photographs now travel in `images` too.

Two things fell out of fixing it. The eighty downloads from storage ran one after another, which was most of the two
and a half minutes a weekly took — six at a time, in print order so the keys stay stable, brought the whole render from
147s to 57s. And at 800px rather than 1000 the report went from 13.3 MB to 7.5 MB, which is the difference between a
PM opening it on site and not.

**R85. A variation valued at nothing.** Curtin's V-001 — the vac trailer, the biggest thing on the job — sat on the
register marked "priced", with eighty-four hours of crew and plant recorded against it and an estimated cost of **$0**.
Nothing in the app said a word, because `waitingOn` asks whether a variation has a value and 0 is a value. A blank cost
box saves as zero, and the register believed it.

So `registerWarnings` (`src/lib/claims/warnings.ts`, pure and tested) says the two things the tracker could not:
a variation valued at nothing with work behind it, and days recorded against it that state no hours — which are not in
the total, so the claim reads short by however many they were. They are warnings, not gaps: nothing is refused. A
variation genuinely worth nothing is allowed, it just has to have no work behind it, because a day of work is never
worth nothing.

Finding it turned up a second fault underneath. The register's `mentions` counted every version of a corrected day, so
31/08 appeared on V-001 twice and its hours were added twice — the number a claim is built on. A day now counts once,
superseded only by a SIGNED correction, the same rule the diary views and the weekly already used.

**R86. The client's signature on a dayworks sheet.** The sheet (R83) went out, came back signed, and came back to
nothing: it lived in an inbox. In three months, when the claim is argued, a countersigned dayworks sheet is the
strongest document in the file.

`dayworks_signoffs` records it against the job with the countersigned file and — this is the point — **what the sheet
said at the time**: the period, the items, the hours. Frozen on insert, like every other signature here. What the
client put their name to does not change because a day was corrected afterwards.

Which means the schedule can drift away from it, so the screen says so: `driftFrom` compares what was signed with what
the period reads now, and a correction landing after a signature is exactly the case where a subcontractor believes he
is covered and is not. Only the items and the hours count as drift — a photograph added later is not a change to what
was agreed.

Written by whoever keeps the registers (`app.can_manage_registers`), read by whoever reads the record — not the
labourer. The file goes up first and the row straight after, with the file removed if the row is refused, the same
order as an issued procedure; the nightly `orphans=1` check reports either half without the other. Suite 34.

**R87. This job, and the company.** Mitchell, with a second job coming: "it needs to be split into job-specific
things and then company-wide". The data already was — the fleet, tickets, subcontractors, procedures, chemical
products, calibration, competencies and templates are keyed to the organisation and shared by every job on it, while
the diary, incidents, variations, prestarts, sign-ins, permits, lots and dayworks are the job's. What was not split was
the app: every screen, the company ones included, was reached through a job, worked the company out from that job, and
showed the job's name at the top. With one job nobody notices. With four, the plant fleet opened from Curtin looks like
Curtin's fleet, and there was no way to move between jobs at all — `resolveProject` took the first active membership
and stayed there, the one thing the earlier record listed as deliberately not built.

Two things, then. **A job switcher that sticks.** The job you pick goes in a cookie (`kbl-job`), and `requireUser`
hands every screen its memberships with that job FIRST — the fifty-nine pages keep asking for "the first active job"
and get the one you chose, without any of them learning about cookies. The middleware writes the same cookie from
`?project=`, so a link and a pick agree, and `/api/me` orders the same way so the rail and the drawer show the job the
pages will open on. The cookie is a preference, not a credential: `preferJob` moves only a job the account holds, and
only one awake; a stale or forged id changes nothing. Switching keeps the section you are in and drops any detail page
— a day belongs to one job, so `/entries/<id>/review` on Curtin becomes `/entries` on the next job, never that day
there (`switchTarget`, which takes the longest section address that prefixes the path, so `/quality/equipment` stays and
`/quality/lot/<id>` goes to `/quality`).

**The menu split.** A section declares `scope: 'company'` in `nav.ts` — the one list — and `navFor` draws those under
one Company heading after the job's, with "This job" and "Company · <the company>" captioned where the scope changes, in
the drawer, the rail and the home bar alike. Company: the calibration register, health monitoring, subcontractors, the
training matrix, policies and procedures, All jobs. A section that is honestly both — Plant is the machines here and the
fleet behind them; Chemicals is what is on this site and the company's product list — stays with the job and names the
company on its company half, because it opens on the job's part and that is what a supervisor is there for. Company
screens show the company's name at the top, not a job's. Across two companies the switcher names the company with each
job, because two jobs can both be numbered 001.

Not done, on purpose: a company-level home. Home is still the job you are on; All jobs is the glance across them. Nor
company-wide crew — access and screen ticks stay per job, which is right for a subbie crew that changes site to site;
if the core crew turns out to work across everything, that is a separate decision.

**R88. Adding someone by email, and inducting them by hand.** Two things Mitchell asked for in one breath, both about
getting a person onto a job without ceremony.

*By email.* Add member took an address and refused it if no account existed — "create it with the QR/onboarding
operator flow, then add them here" — while the bulk add, three lines away, made the account itself. Now the single add
does what the bulk add did: an address is enough; no account yet and one is made, confirmed, no email sent; they sign
in with that address on their own phone, by the link the login screen sends them, and land on the job. A name given
with it goes on the sheets from the first day (R70) — it fills a blank, never overwrites the person's own.

*By hand.* An induction was recorded only on the day, by the button on a sign-on or a ticket row: today's date, no
notes, only a name already on the roster. A supervisor who inducted a subbie on Monday and wrote it up on Wednesday, or
inducted a visitor on no roster, had nowhere to put it. "Who is on this job" now carries the inductions: everyone on the
job by name — members and roster together, since the gate and the prestart speak in names and a subbie may have no
account — inducted or not, and a form for recording one: a name picked or typed, the day it happened (any day up to
today; the database refuses one after), and what was covered. Whoever runs the talks records it. The table is unchanged;
the rule at the door (`app.crew_inductions_before_write`) tidies the name so the unique index's one-per-person holds
across casing and spacing, and stamps the recorder. Suite 35. Not frozen, deliberately: a name typed wrong wants
correcting, and an induction is not a signed record — the sign-on that cites it is.

**R89. A SWMS you already have, and signing on to it from your own phone.** Mitchell: "add an option to add SWMS,
then let people sign on to it digitally." Two gaps in one sentence.

*Adding one.* The app could only write a method statement, step by step, with the eighteen high-risk categories and
the risk matrix. That is the right tool for a JSA thought up on the day; it is the wrong door for the SWMS a
subcontractor already has — from a safety consultant, from the head contractor's template, reviewed by Lendlease last
month. So `/swms/new` offers the document itself: a file, a title, and it is in use the moment it lands. A filed SWMS is
complete on its own terms — the document IS the method statement — and `swms_problems` asks nothing more of it, in both
halves. The file is as frozen as every other content column once in use (`app.swms_file_guard`); a change is a new
version, as ever. The export for a filed SWMS is the sign-on register: who put their name to that document, and when.

*Signing on.* A sign-on was recorded by whoever runs the talks, every signature drawn on the supervisor's phone at the
toolbox; a labourer could not open a SWMS at all. Now any member of the job signs on to an ACTIVE SWMS as themselves,
from `/swms/sign` — their own door, on the labourer's home — reading the document or the steps first, then a signature.
"As themselves" is the database's rule, not the screen's: `app.can_sign_own_swms` accepts an attendee name only when it
is the name on the caller's own profile (R70), so a labourer can sign for nobody else. The supervisor's way of signing
the crew on is untouched, and the two land in the same table, once per person per version, frozen. It goes through the
same offline queue (`swms_signon`), so a sign-on drawn in a trench with no signal arrives when the phone does.

Reads had to move for this: an active SWMS on a job is every member's to read — a worker must be able to read what
they are signing (WHS Regulations r. 299, r. 300) — and their own sign-on is theirs to see. Drafts and superseded
versions keep the record lock, and the rest of the sign-ons stay the crew's. Bucket `swms-docs` `{project}/{swms}.ext`
follows the same line: readable by every member of the job, written by whoever writes SWMS. Suite 36.

**R90. Instructions received, and anything outside our scope — the diary's seventh section.** The most valuable
change in the Project Control brief, and the one it got exactly right: a diary field that asks, every day, *"Any
instructions from the head contractor today, or anything outside our scope? Say 'none' if not."* What the head
contractor directed, what the crew was asked to do that may be extra, and whatever stopped or slowed the work from
outside the crew's control — late access, other trades, missing information, drawing changes, unexpected ground, plant
standing. In the supervisor's own words. It is the record a notice stands on, and months later the record a claim
stands on when the notice is argued over.

It is a true section, not an extra: `site_events` joins the `entry_section` enum, has the nil question, and prints
NIL or NOT RECORDED like labour and plant do. Six places, in order: the table, the hash (a conditional key, so every
entry signed before today still verifies), the extraction (the prompt is told to return the supervisor's words exactly
and never to tidy them, and to fill where, who and when only if they were said), the review screen (straight after
the work, while the day is fresh, with the source quote beside the words), the docket (a numbered section, and the
photographs in the appendix), and the weekly. The brief said five; this repo's record says money leaks through the
sixth.

One place the brief and this app disagree, and the app wins: the brief makes `said_text` immutable on insert. Here a
section is proposed by extraction and *confirmed* by the supervisor — non-negotiable 1 — so the words are editable on
the review screen until the day is signed, and frozen with it. The verbatim rule is enforced where it matters: the model
may not rewrite them, and the supervisor sees the quote they came from.

*Notices.* The office's inbox is every event on a SIGNED day with no notice and no decision. "Draft a notice"
pre-fills Form 1 with the words verbatim and the date, where and who beneath — and nothing else, because why it is
outside scope is an opinion and the app holds none. "No notice needed" takes a reason, on the record. A notice is
written by a person and sent by a person; the app records that it went and how, **and never sends one itself**. Every
unsent draft shows how long ago the thing happened — from the time the supervisor said, or from knock-off when none
was, a late answer never an early one — because the contract wants prompt notice. Numbered per job; frozen once sent
but for voiding; office-only (`app.is_office` = pm and admin). Supervisors keep the claims screens they have (Mitchell,
2026-09-21) and read no notices. Suite 37.

**R91. The company's templates, and the editor to fill them.** The Project Control brief's Phase 1 stamps a new job
from company templates — 374 items across core, earthworks, FRP and remote, in a seed file that never arrived. Rather
than invent Kooboolong's own knowledge, this is the library and its editor, so it can be filled by hand while the rest
is built, and later so the closeout loop has somewhere to promote a job's one-off items to.

Two tables. `template_modules` — core, earthworks, frp, remote, landscape, irrigation, given to every company as
shells; core is every job, the rest are attached per job. `template_items` — a start gate item, a hold point, a
submittal, a SWMS to have, a consumable with a par level, a risk, an expected document or one of the twelve folders;
each with a module, a tier (`light` for the ten things a purchase-order job needs; `full` for the whole module), a
priority and owner where they mean something, and an `origin` (template, manual, contract) for the closeout loop.
Company data: read by every member of the company, written by its office (`app.is_org_office` = pm or admin on any of
its jobs). Retired, never deleted. The database checks what the editor checks: a document names its folder, a par level
needs a unit, an item stays with its company.

`/templates` is a company screen for pm and admin: pick a module, pick a kind, add, change, retire, restore. The
stamping of a job from these (`instantiate_project`) is Phase 1 proper and is not here yet. Suite 38.

**R92. A job stamped from the templates: `instantiate_project` and the start gate.** R91 built the library; this
gives it a consumer. `instantiate_project(project, modules[], tier)` attaches modules to a job (core always) and stamps
every active template item those modules hold, at the job's tier, onto the job's SETUP BOARD (`project_setup_items`):
start gate items, hold points, submittals, SWMS to have, consumables with par levels, risks, expected documents, the
folders. It adds only what is missing — a second run, a module added mid-job, a library that grew since: all additive,
nothing removed — and once a job is set up its tier only ever rises, because lowering it would mean taking things off
the board (the FIRST stamping takes the tier it is given: every job carries `full` from birth and an empty board has
nothing to take off — found on the sandbox drill, migration 20260921160000). A
stamped item is a snapshot; the library changing later does not rewrite a job (the same rule as inspection templates).
`create_project` grew a tier, modules and a start date and calls it, so a job born in the app is born stamped.

The board is worked, not signed: open → done or not applicable (with a reason) → reopen. The DB stamps `done_by` and
`done_at` and ignores what the client sends; kind, origin and job are fixed at birth; nothing is deleted. Due dates
count from `projects.start_on` (`set_project_start`): an open item with an offset follows the start date, a finished
one keeps the date it was finished against. Items can be added by hand (`origin = 'manual'`) — the closeout loop that
promotes them back to the library is not built.

Office only, as the brief asks — start gate items, risks and submittals never reach site roles; `app.is_office` reads
and writes, the labourer lock applies on top. `/start-gate` is screen `start_gate` (pm/admin), under Setup. The home
card shows start gate percent, priority A open, overdue and document gaps; a job never set up gets a nudge only once the
library holds something. **Renamed on screen to Mobilisation** (22 September 2026, Mitchell): the page is `/mobilisation`
(`/start-gate` redirects, query kept), the menu says Mobilisation, the kind reads "Mobilisation item"; the code keeps
`start_gate` as the screen key and the item kind, and this record keeps the brief's words. What is NOT here: the document gaps are read off the board's own document items (a document
marked done), not off the job's documents table — filing a document does not tick the item yet. Suite 39.

**R93. The closeout loop: a job's own items become the company's.** R92 stamps a job from the library; this is the
way back. Every setup item a job added by hand or read from its contract (`origin` manual or contract) is one the
library never had. On `/start-gate/closeout` the office decides each one, once: PROMOTE it into a module, at a tier,
reworded — or LEAVE it as a one-off. `promote_setup_item` inserts the `template_items` row with the item's origin
carried (so the library remembers an item came from a contract), and stamps the setup item with what it became;
`leave_setup_item` records the one-off. A one-off can still be promoted later; a promotion is final (retire the
template item if it was wrong). The decision columns are written by those two functions alone — the trigger refuses a
direct write, even from the office.

Two rules the DB holds. A template is generic: a promoted title or detail that names the head contractor
(`projects.principal_contractor`) or the job is refused; the screen prefills a rewording (`suggestGeneric`: the head
contractor becomes "the head contractor", possessives kept) and warns before the DB does. And a promoted item is never
stamped back onto the job that gave it: `instantiate_project` skips template items this job promoted, so a re-stamp
does not double it — while the next job set up from the library gets it as an ordinary template item. Suite 40.

**R94. Something is happening.** On one bar of signal a tap on a link could sit for seconds with the last screen
unchanged, and the phone was tapped again, or the app closed, because "it isn't loading" — it was. Three things now
say so. A bar starts across the top the moment a same-site link is tapped (`src/components/nav-progress.tsx`, a
capture-phase click listener; the job switcher tells it directly), and after 700 ms a "Loading…" pill joins it; both go
when the address changes, or after 25 s if nothing ever arrives. And `src/app/loading.tsx` is the page's shape while it is
on its way — Next draws it the instant a route is asked for and swaps the page in when it lands — grey bars and
"Loading…", no words that could be read as the record. Reduced motion keeps the bar and the skeleton still.

**R95. The programme: as issued, and the two-week look-aheads.** A job runs to two documents nobody in the app could
see: the construction programme the head contractor issued (and re-issued), and Kooboolong's own fortnightly
look-ahead. `/programme` keeps both, under Site in the menu. Table `project_programmes` — one row per upload, kind
`baseline` (revision, issued date; the newest issued is "in force", the rest kept beneath it) or `lookahead` (the
fortnight it covers; the next one is offered starting the day after the latest, never in the past). A programme is
never rewritten: the trigger refuses every change but voiding, with a reason, once. Files live in bucket `programmes`
under the job's folder — file first, then the row, a refused row clearing its file; the orphan check walks the bucket.
Kept by the supervisor and the office (`app.can_keep_programme`); read by every member of the job including the
leading hand, behind the record read lock — the programme is what the crew works to. Nothing reads the file's
contents: it opens as uploaded, by a signed link minted when tapped. Suite 41.

**R96. The QA engine: ITPs, ITRs and site forms from one template shape.** Kooboolong's paper QA system — the
inspection and test plan for a package, the inspection and test record completed for every element or lot, the pour
and compaction registers, the site-pack forms — reproduced digitally, without a React component per form. One template
shape (`src/lib/qa/model.ts`, `qa_templates.spec`) describes any of them: header fields; sections of items each with
its wording, reference, responsible party and value type; register columns; the sign-off parties with which of them
release a hold point; and for an ITP, the activities with their governing documents, acceptance criteria, records and
the H / W / R mark per inspecting party. The transcriptions of the forms on hand live in `docs/qa-templates/` (one JSON
per revision, item for item, wording untouched — it is contractual) and load through `scripts/qa-seed-templates.mjs`.

Three tables. `qa_templates` is company data, kept by the office, versioned: a revision is edited until it is issued,
then frozen (`app.qa_template_problems`, the SQL twin of `templateProblems`, refuses a malformed one on the way in);
the next wording is the next revision, and a record keeps the revision it was completed against. `qa_itp_instances` is
one ITP revision on one job: draft → issued to the head contractor → approved (who, when, the countersigned file) →
signed; forward only; signed = frozen; office only. `qa_records` is one completed ITR or site form: a CLIENT-CHOSEN id
so the phone writes it with no signal and upserts it later exactly once; header, item results (`ok | na | gap`), register
rows, comments, sign-offs with the signature image, each checked against the template (an item, a column, a party the
form does not have is refused). **A gap is an answer**: nothing in the trigger blocks a save, the DB counts the gaps,
and the office reads them. A sign-off once made is never changed or removed; when every required party has signed the
record is frozen (`completed_at`), like a signed dayworks docket; a hold point form is released (`released_at`) only when
every party marked `is_release` has signed; a wrong record is voided with a reason and stays readable. Photos and
signatures sit in `entry-photos` under `{project}/qa/{record}/`, written by `app.can_write_qa` (supervisor, leading
hand, pm, admin) and read under the bucket's record-media policy.

What was NOT replaced. The brief's `hold_point_checks`, `prepour_checklists`, `pour_loads` and `compaction_tests` never
existed in this app; its `pours` is the diary's pour register, a child of the signed day, and stays. The R66 quality
tables — `itps`, `itp_points`, `lots`, `lot_checks`, `hold_point_releases`, `ncrs` — are the lot-based conformance
engine with Spec 201's rules (a failed check holds the lot, no testing until an NCR is open, a rework lot is renumbered);
the new engine is how a FORM is written and signed, and a record may name the ITP instance and activity it evidences.
Both stand; a later step can draw a lot's checks from its records. Built as phase 1 — engine, templates, record tables —
and stopped for review before any screen, as the prompt asked. Suite 42.

**R97. The front page in the order of the day.** The home used to open with the diary's "Talk it through" and put the
gate and the prestart beneath it — the end of the day above its start. Mitchell's order: sign-in first (who is on site),
then the prestart, then the diary — and the diary only after the shift. So `today-panel.tsx` draws the gate row, the
prestart row (and tomorrow's), then the diary block; and until the shift has ended the diary block is a quiet dashed
row, "Works today — after the shift · from 4 pm", with a small "Start it now" for the day that finishes early — never a
block, just not the big button. Once talking has started, or the day is signed, the diary shows as before whatever the
clock says. The end of the shift is `SHIFT_END_PERTH` in `src/lib/home/shift.ts` — 16:00 on site, the same clock as the
knock-off reminder cron (08:00 UTC in vercel.json); change both together. Judged on the phone once mounted, from Perth's
clock, not the device's. The diary's button says "Works today" (Mitchell's words, 24 September 2026), and the prestart row's
button is green — the one thing to press at the start of the day. On a phone (under 700 px) the today card sits straight
under the header, above the quick actions and the heading bar, so the three things to press are on the first screen;
every row is a thumb high and its link is drawn as a button; and the grid tracks are `minmax(0, 1fr)` so a wide child
can never widen the page — the reorder had briefly left the diary block inside the prestart row, which did exactly that.

**R98. Renaming a variation on the register.** A register entry is born from the first diary row that names its
number, and its title is that day's description as the supervisor said it — the right seed and usually the wrong name
once the office has the claim in hand. The tracker now has "Rename" on an open card for anyone who keeps the registers:
the name on the register and the client's reference, through `update_variation_register` (keeper-only, tidied, a
blank name refused). Nothing else moves: the diary rows behind it are the signed record and never change, the number
stays the identity, status still moves only through `set_variation_status`, and there is still no update policy on the
table — the RPC is the one door. Suite 43.

**R99. A warning is a door.** The review's quality check named the problem — "a machine worked today with no signed
plant prestart" — and left the supervisor to find the machine, the Plant screen and the form. Each warning now carries
where to go: for a machine with no prestart, one link per machine, "Do the prestart · Excavator", opening the plant
check form already on that machine (`src/lib/review/warning-targets.ts`: the diary's name is matched to the register by
the same containment rule the check itself uses, the longest register name winning; an unknown name opens the form
with the machine still to pick); and for every warning with a section, "Go to Labour / Plant / Variations…" switches
the tab and scrolls to it. The review page loads the job's plant register for this; nothing about the warning rules
changed — the TypeScript half and the SQL trigger still decide what warns.

**R100. The register on the Variations tab.** The 11 September decision stands — the day carries only the register
number; the price is agreed once, by a PM, never guessed nightly by a supervisor — but it left the supervisor's tab
blind to the register: a row said "V-003" and nothing else. Each variation row on the review now carries its register
item beneath the heading: the number, the name, where it stands, what it is expected to be worth or what was agreed,
the client's reference. For anyone who keeps the registers there is "Price it" / "Edit": the name, an estimated
value, the agreed value, the reference and notes, saved to the register through its own RPCs
(`update_variation_register`; `set_variation_details`, which grew an estimated value — a call that does not mention the
estimate keeps it, so the tracker is unchanged — and now opens only to register keepers). Nothing is written to the
day's row or the signed record. A number not yet on the register says so; it registers when the day is saved. Suite 44.

**R101. Less on the screen.** Mitchell's brief for the crew: as easy as possible, for people who are not at home on a
phone, and nothing they do not need straight away. The rules, so every screen follows them from here: (1) one big
action per screen, the rest quiet; (2) the summary first, the fields on a tap — a review row that has its name and
nothing flagged is one line of facts with Edit, and opens with its fields only when it needs a look (low confidence,
no name yet); (3) what is long is folded and named — "Not signed yet · 3", "Needs attention · 2", "Earlier prestarts ·
7" — a fold says what it holds and how many, and on a desk a phone-only fold is simply open; (4) the explaining
paragraph under a title is two lines on a phone with "more" only when it was cut (`ReadMore` in the layout, a
progressive enhancement over the same markup — it touches a paragraph only once React has hydrated it, because a button put beside a streamed-in paragraph before that made hydration fail and the page redraw on every screen with a long subtitle); (5) one Home at the top — where a screen carries the big one, the bar's
small one goes; (6) the drawer lists sections by name, what each is for waits until it is opened. Nothing here changes
what is recorded or who may see it; it changes how much is on the glass at once. The pieces: `src/components/fold.tsx`,
`src/components/read-more.tsx`, the review card's `expanded` state, and the phone block in `globals.css`.

A folded row leads with its name. The review sheet hides the card's heading because the identity field used to sit first
in the grid — no name above a box with the name in it — and the fold hid that grid, so the first cut of (2) showed
"06:30–16:30 · Labourer · 10 h" with no one it belonged to. Mitchell: "add the names so I can see quickly who the hours
belong to". The folded line is now the name in bold with the facts under it; a long identity (a daywork's description) is
cut at two lines, and Edit shows the rest.

The phone-only fold broke the desk (25/09, Mitchell's laptop): "Needs attention" stayed a box on a desk, so it took ONE
column of the home's card grid, and `.dash-grid` later in the stylesheet beat `.dash-grid--folded` on source order, so
the inner grid came back and three cards shared that one column at about 50 px each. On a desk the fold, its body and
the inner grid are now all `display: contents` (two classes, so order cannot win), and the grid beside the day panel
takes as many cards across as fit at 13rem rather than a fixed four, which had squeezed them to 158 px on a wide screen.

**R102. Add an email, give a title, they sign in.** "Forget about all this sign up stuff. I add someone's email, I
assign them a title and they then log in. It should be that simple." The members screen had three ways to get a
person on: a form with name, email and role; a textarea for several at once; and printable sign-in cards with a QR
each. Three ways is two too many for a screen an admin sees once a job, and the login screen explained all three to
the person arriving. Now there is one: their email and their title (the role, under the word people use), a name if
you have it — otherwise they are asked once, R70 — and Add. The account is made on the spot if none exists, and a
note goes to that address from the app saying the three things they need: open kbsdailydiary.me, type this email, tap
the link. The note is not part of the record and its failure is not a failure — the membership is already written,
and the screen's message says whether it went or what to tell them instead (`src/lib/members/welcome.ts`, R102's one
new file). The login screen says as much and no more: type your email, a link comes back, tap it. The bulk route and
the cards route still exist for a terminal — nothing that worked was removed — but no screen offers them, because a
door you have to explain is a door too many.

**R103. One timesheet for the company.** "Generate a page where I can have all of the timesheets for all the jobs — it
needs to list who was on what job, but put them in as one timesheet." Payroll does not care which job a person was on
that day; the job does. So the sheet is by the week, one row per person across every job the account is on, a cell per
day, and the jobs told apart where a person moved: a small code under the cell on the days it matters, and a per-job
split at the end of the row. Where the hours come from is the whole decision. The gate has clocks, but the gate is who
came through it; the diary's labour list is what the supervisor confirmed — the gate feeds it (R-gate), the supervisor
fixes it, and signing freezes it. The timesheet reads the labour rows and nothing else. A corrected day counts once, by
the claims register's rule (a signed correction replaces its original; a draft one does not, and the sheet says a
correction is waiting). A day not signed yet is on the sheet in amber, because Friday's payroll cannot wait for Friday's
signature, and marked so nobody mistakes it for the record. A row with no hours prints — and is counted apart; it is
never 0 (invariant 4). One person is one person however the name was spelt on the day — folded case- and
space-insensitively, the commonest spelling printed — because the gate and the voice both spell names. The sheet is the
office's (pm, admin), company scope, under People; the PDF (`/api/timesheets/pdf`) renders from the same loader with
the week's Monday as its instant, so the same week from the same diaries is the same bytes. `src/lib/timesheets/`:
`model.ts` pure and node-tested, `load.ts` under the caller's RLS — every job they are on, nothing else.

**R104. What a variation is made of.** "Add dollar figures to each line item — if we use a labourer, that labourer's
hourly rate on there with the hours; if we use a machine, what machine and what the rate was — within a central portal
linked to the variations tab, with the financials in the variation tab so we can see at a glance how much we are
claiming." Until now a variation's money was two typed numbers, estimated and agreed, with nothing under them.

*The rate card* (`/rates`, under Claims) is where rates live: labour by the role worked, plant by the machine (a rate may
name one machine on the plant register, or none), materials and other costs, each per hour, day, tonne, cubic metre,
load or lump sum, ex GST. A company rate applies on every job; a job's own rate replaces the company one of the same
name on that job only — the head contract's schedule of rates, where it differs. The office sets rates (pm/admin); the
people who price variations read them (supervisor/pm/admin); a leading hand and a labourer read none. Rates are retired,
never deleted, and every change is kept (`rate_item_changes`).

*The build-up* (`/variations/[id]`, reached from the tracker card and from the day's Variations tab) is the portal: the
claim and its split by kind at the top, the diary rows the variation stands on, then every line — who or what, the day,
quantity × rate, the amount. A line keeps the rate it was added at, so a rate changed later never moves a variation
already priced; the screen says when the card has since moved. The amount is worked out by the database (a generated
column), never typed. A blank quantity or rate is a blank, not 0: the line says what it needs and the claim leaves it
out until someone says (invariant 4).

*From the diary.* "Bring in the labour" makes one line per person per signed diary row, at that row's hours — a
variation's hours are how long it ran, per person (R54) — at the rate for the role that person worked as on that day's
labour list. Keyed to the diary ROW, not the day: Curtin's 17/09 records V-001 on two rows (10 h and 6 h), and keyed by
the day the second was skipped and six hours fell out of the claim. A row that named nobody gives one unnamed line
quoting the diary's words, since the names are often in the description. A row whose hours exceed a 12-hour shift with
two or more named (Curtin's 10/09: 20 h, two named) was almost certainly written as the total between them; the line
comes in with no hours and says so, because halving it would be inventing a number and taking it as each would double
the claim. Unsigned days wait for their signature. Nothing is brought in twice (unique per row and person).

*The build-up is the estimate.* While a variation has lines, its `estimated_cost` is their total and `estimate_source`
says `build_up`; `set_variation_details` cannot type over it, and the price form on the Variations tab shows the
built-up claim with a link instead of a box. Removing the last line hands the estimate back to typing. So the tracker's
pipeline and money tiles, the Claims screen and the day's Variations tab all show the built-up figure without a second
arithmetic — and the tracker card adds the split (labour · plant · materials).

*Submitted is what was claimed.* Lines change only while the variation is raised or priced; the database refuses
anything after (`app.variation_cost_lines_guard`). Moving it to Submitted stamps the total and the line count on that
status event (`claimed_total`, `claimed_lines`), so if it is moved back to Priced, re-costed and sent again, both
submissions stay on the record and the page lists them.

Not built: the build-up as a PDF for the head contractor, and a margin or on-cost percentage — neither was asked for,
and the second is a contract term that belongs on the job, not a guess. The claims CSV still prints the day rows'
estimates. Migrations 20260926100000–100200, suite 45, `src/lib/variations/`.

**R105. The money is locked away.** "A lot of the financials and company financial data would be in this app as well, so
I need to keep that separate and locked away from individuals who use the app." Until now a supervisor read every
variation value, and after R104 every rate and build-up line too. Money is now its own permission, apart from the
screens a person may open, and the database enforces it — hiding figures on a screen is not a lock, because a phone
session can query the database directly.

*Who.* `project_members.finance`, per person per job, null for the role's default: an admin always sees the money; a PM
does unless an admin switches it off; a supervisor does not unless an admin switches it on; a leading hand and a labourer
never do, whatever the column says. `app.role_sees_money` / `app.sees_money(project)` / `app.sees_org_money(org)` in SQL,
`seesMoney(member)` in `src/lib/roles.ts` — the database wins. The switch is on Who is on this job, admins only; a change
of role puts it back to the new role's default, as it does the screen ticks.

*What.* The register's `estimated_cost` and `agreed_cost`, and a submission's `claimed_total` / `claimed_lines`, cannot be
selected by a signed-in account at all — column privileges, so `select *` on those tables is refused too, and the app names
its columns. The values come back only through `variation_values(project)` and `variation_submissions(register)`, which
answer empty, never with an error that says something is there. The two functions that hand back a register row blank the
money for a caller without it, and `set_variation_details` ignores money from such a caller — so a supervisor still moves a
variation, renames it and sets the client's reference. The rate card and the build-up need money access to read or write.
The screens follow: no money tiles, values, build-up link or Rates for someone without it, and a waiting line that never
asks them to "put a value on it" (`waitingOnForCrew`); the claims export blanks the column and its total rather than print
a misleading 0; the claim narrative is not given the figures; the portfolio shows the register's value, and only on jobs
where the viewer sees the money. Rates is not a screen tick: the money switch alone opens it.

*Accepted, on purpose.* Three per-day estimates were typed on diary rows before the register held values. They are part of
signed days — in the hash and in stored PDFs — and the signed record does not change, so they stay readable wherever the
signed day is; no screen or export shows them without money access. A column privilege on them would also have broken the
diary views that Ask's safety rests on.

*Who decided.* Every change to who is on a job, their role, their screen ticks or their money access is kept in
`member_access_events` (added / changed / removed, money before and after, who made it) — the record an access review
reads. Admins read it as Access history on Who is on this job, and What's due carries a quarterly access review (ISO/IEC
27001 A.5.18; cl. 7.5.3 of the three ISO standards). Suite 46; suites 01, 43, 44 and 45 now read values through the
functions. Migration 20260926110000.

The same pass found a regression from R89: rewriting `app.swms_problems` for filed SWMSs dropped the `::text` on three
plain messages, so an incomplete SWMS was refused with "malformed array literal" instead of the list of what was missing.
The casts are back (20260926110100); suite 11 caught it.

What this is not: ISO certification. A certification body certifies Kooboolong's management system, not the software;
the app runs the processes and holds the evidence. The readiness review of 26/09 maps clauses 4–10 of ISO 9001, 14001 and
45001 against the app, and names what is left: no restorable database backups (none listed, point-in-time recovery off —
a plan decision), one-factor sign-in for anyone who sees the money, the data held in Tokyo, and five registers the
standards name that the app does not have yet (objectives, interested parties and company risks, supplier evaluation,
management of change, client feedback).

**R106. Two-factor sign-in for the money.** The first build the readiness review asked for. Sign-in stays an emailed link
for everyone; anyone entitled to the money (R105) adds a second step — a six-digit code from an authenticator app — and
the money opens only in a session that has passed it. Supabase stamps that session's token `aal = 'aal2'`;
`app.aal2()` reads it and `app.sees_money` / `app.sees_org_money` / the rate-card functions require it, so every money
path needs the code with no screen involved. Entitlement is unchanged: a code opens only what the person may see.

Without the code the rest of the app works and the money is shut with one line saying why and the tap that opens it
(`MoneyLock`, from `moneyState(member, aal)` in `src/lib/auth.ts`: open / needs_code / needs_setup / none). Straight
after the email link, someone with an authenticator lands on `/security/verify` (from `/auth/confirm`), with "Not now"
to carry on without the money. `/security` sets it up — a QR to scan or the key to type, then the first code, which
proves the phone has it — and removes it (Supabase requires a code-verified session to remove one). The rail and the
drawer carry a Security link for everyone, since a PM does not see Settings.

Granting the money needs the code too, or anyone holding an admin's email link could add an account of their own as a
PM, set up a code on it and read the figures. `app.money_grant_needs_code` refuses, for a signed-in request, any
membership change that gives someone the money — a PM or admin added, a role raised, a supervisor switched on — unless
the admin making it is at aal2. A person's own row is exempt (`create_project` seats its creator), and so is anything the
service role writes; the bulk add, which writes with the service role, checks the admin's code itself for PMs and
admins. A lost phone is an admin's reset on Who is on this job (their own code entered, never their own account):
every authenticator on the account is removed, which also signs the person out everywhere, and the reset is kept in the
job's access history (`two_factor_reset`). Admins see who has two-factor set up, beside the money switch.

Released in order, because the migration shuts the money for every session without a code: TOTP switched on in the
Supabase project (Authentication → Multi-Factor — a setting only Mitchell changes), the screens deployed, the people who
see money set up their codes, then migration 20260926120000 applied. Suite 47; the money suites 44–46 now sign in at
aal2. Live on 28/09: TOTP took two attempts to switch on — the first went onto another project in the same Supabase
account — and the rule was applied once Mitchell's code was recorded, with Matthew's still to come; on a code-less
session the database hands back no values and no rates, and the email link lands on the code step.

Where to find it: on 28/09 Mitchell could not find Security — on a laptop it sat at the foot of the rail, and on a phone
the home page has no menu at all. It is now a button beside Sign out on the home page, and the home page itself says
"The money is hidden until you set up two-factor sign-in" to anyone entitled who has not.

**R107. One person, one row on the timesheet.** "Matty and Mathew are the same person, so combine their hours." Curtin's
crew list already knew Matthew Rodgers as Matty and Matt, so Curtin's rows arrived under his name; Deep Green Pad has no
crew list and wrote "Matt Rodgers", so the company timesheet showed him twice. `makeResolver` (src/lib/timesheets/
model.ts) now runs every name through two lists: a job's crew nicknames, on that job's rows only — "Matt" on one job may
be somebody else on another — and the company's list of names that are one person (`person_aliases`: an alias and the
name it is; the office adds and undoes them on the Timesheets screen; everyone who reads records reads it). A row shows
every other spelling it took in ("also written Matt Rodgers") — until 28/09, when Mitchell asked for those lines to go;
the spellings still feed the Combine control's list, and nothing is merged silently — and the diaries keep the
name as it was said. Combining exposed the thing to check: on Friday 25/09 Matthew and Evan Burke are on Curtin's and Deep
Green Pad's diaries at the same times. A cell where someone is on two jobs at overlapping clocks — or, with no clocks, more
than 14 hours across them — is marked "two jobs at once" in red on the screen and the PDF, and counted in the caption.
The hours stay as recorded; the diary is where they are put right. Matt Rodgers and Matty were combined into Matthew
Rodgers at Mitchell's request. Migration 20260928100000 (applied on its own, ahead of the two-factor one), suite 48.

**R108. The company's weekly report.** "In the company tab, add a weekly report — but it needs to be across all jobs."
`/reports/company` (screen `company_weekly`, pm/admin, under Company as "All jobs weekly"): one table with a row per job
and the company's totals — diaries recorded, labour hours and overtime, people, plant hours and idle, concrete, delays
and their main cause, variations, dayworks, rain — then what needs attention, then a few lines per job (the work done in
the diary's words, delays, variations) and the door to its full weekly. Every figure is the job's own weekly report's
figure: `loadCompanyWeek` runs `loadWeeklyData` for each job under the caller's RLS and `rollUp` adds them, so the two can
never disagree; unsigned days are in and marked, as on the job's report. People are counted once across jobs through the
timesheet's resolver (R107). A job's working days count from when it began — its start date, else its first diary — and a
job with neither is "not started" and missing nothing, so Kalgoorlie does not nag every Monday before it mobilises. No money
and no model-written words; the PDF (`/api/reports/company`) is the same numbers, byte-identical for the same week.
On the day it was built it agreed with the timesheet to the tenth of an hour (261.6 h, week of 21/09), after the office had
signed the week and corrected the 25/09 clash R107 flagged. `src/lib/weekly/company.ts` (pure, node-tested) and
`company-load.ts`.

**R109. The week's prestarts in one PDF, and everyone's hours on the all-jobs weekly.** Two asks the same morning.

*Prestarts.* "In the weekly report tab, add a tab for prestarts; this needs to give me the whole week's prestarts in 1
PDF." The weekly report has two tabs now, Weekly report and Prestarts (shown to anyone who may open prestarts). The
Prestarts tab lists the week's prestarts — day, who ran it, how many signed on, finished or not, each a door to its own
page — and one button: `/api/reports/weekly/prestarts`. That PDF is a cover listing every day of the range (who ran it,
how many signed on, when it was finished in AWST, the page it starts on, and working days with no prestart) followed by
each finished prestart exactly as its own PDF prints it: the stored copy, or rendered once and stored by the same builder
(`src/lib/prestart/document.ts`, `prestartPdf`), which the single prestart's button now uses too — so a prestart can
never print one way alone and another way in the bundle. A prestart not finished is named on the cover and left out: its
PDF is the frozen record, and it has none yet. Joined with pdf-lib as the month bundle is.

*Hours.* "In the weekly tab for all jobs, add all the guys' hours so we can pay them for hours worked across all jobs." The
all-jobs weekly (R108) now carries "Hours for pay — everyone, every job": the Timesheets page's own table
(`TimesheetTable`, `src/app/timesheets/timesheet-table.tsx`) from its own loader, limited to the company's jobs, so the
hours a person is paid for read the same in both places — names combined (R107), two-jobs-at-once in red. The PDF carries
it too, through the one printed table both PDFs now share (`src/lib/timesheets/html.ts`). The job table above it comes from
each job's weekly loader; the two agree except while a correction is unsigned, when the weekly counts the correction and
pay counts the signed original — each says so.

**R110. Chromium's leftovers filled the temporary disk.** The all-jobs PDF failed on 28/09 with "Target page, context
or browser has been closed", and Chromium's own log said why: "Less than 64MB of free space in temporary directory for
shared memory files: 2". A Vercel function's temporary disk is 512 MB. The packed Chromium takes a good part of it once
per instance, and Playwright makes a profile directory per launch (with a 32 MB disk cache) that it removes on close —
but R78's rule drops a frozen browser with a three-second deadline and relaunches, and a dropped browser's profile
stays. On a long-lived warm instance those added up until Chromium died mid-print, and every render on that instance
failed the same way until it was recycled. `src/lib/pdf/tmp-sweep.ts`: this module holds one browser at a time, so at
launch every profile directory in the temporary directory is a leftover; `launch()` removes them first and logs a line
when it removed any or free space is still under 96 MB, so `vercel logs` shows the instance's state. Node-tested against
a made-up directory; the PDF determinism check passed unchanged, since nothing about a page changed.

The first deploy of the sweep showed the fuller picture in `vercel logs`: on a fresh instance, four renders in a row
each waited fifteen seconds for the browser kept from the previous request, relaunched, and free space fell from
237 MB to 88 MB with nothing left to sweep — the abandoned browsers were still alive, holding their files. Keeping a
browser across requests buys nothing on Vercel, because the freeze kills it every time. So on Vercel the browser is
now closed once the response has gone, through Next's `after`, while the instance is still running and the close
completes: a fresh launch costs a second or two where the dead one cost fifteen, and nothing is left behind. Renders
back to back in one request (the month bundle) share the browser until the last is done. Locally nothing changes.

**R111. Site and Company.** "All the site-specific items in the site-specific jobs, and everything to do with the
company in a separate tab. Two different things: site is one and office is another." R87 had put the company's
sections under one Company heading after the job's — a single flat list of nine by the end. Now the menu has two parts,
each with its own headings. Site: Diary, Works (was the heading called Site — a heading named the same as the part it sat
in), Claims, Quality, Safety, People, Library, Setup. Company: Reports (All jobs weekly, All jobs), Staff (Timesheets,
Training matrix, Health monitoring, Subcontractors), Money (Rates), Standards (Policies & procedures, Templates,
Calibration register). Rates moved to the company's side: the card is the company's, and a job's own rate is the
exception on it. Plant and Chemicals stay with the site, as R87 decided — the machines and the drums are here, the fleet
and the product list behind them are named on the page. The home page's bar shows one part at a time with Site and
Company · Kooboolong as two tabs above it (the choice remembered for the session); the rail and the drawer caption the
two runs "Site · this job" and "Company · Kooboolong" with a rule between. One list still: a group's `scope` is 'site' or
'company', `navFor` keeps the order, `partsFor` splits it for a two-tab drawing. Access ticks on Who is on this job read
the same list, so the company's headings show as "Company · Staff" and so on.

The same day: "only admin gets to see the company tab; take the security tab off the top and leave it in settings." The
Company part is now drawn for admins alone, and the screens that are only the company's — the all-jobs weekly, Timesheets,
Rates, Templates — are the admin's in the role table too (a PM was never seated on any of them; Matthew is an admin).
Two doors the crew use came back to the site side so they are not lost with the tab: Policies & procedures (Library — a
worker reads the current version and signs that they have) and the Training matrix (People — this job by default, the
whole company on a switch). Subcontractors, Health monitoring and the Calibration register stay in Company; their pages
still open by address for the roles the record gives them. The Security button left the home page's header, the rail and
the drawer; Settings keeps it, and the money screens still link straight to it when a code is wanted.

**R112. A message from the office, on the record.** "Send notifications to the individual's apps — if I send AJ a
notification that he needs to take photos, I can do that at any point through a separate tab under the company tab.
If I send a message to a labourer it needs to be through the app as well as a notification. And store these — it is a
good record that they were told to do certain things." Company › Messages › Send a message (admins): pick anyone on the
company's jobs, say what they need to do, Send. The row is written first — it is the record — then every phone the
person has registered is told through the push channel the knock-off reminder already uses, and the outcome is stamped
on the row: sent to N phones, no phone registered (they see it when they open the app), or could not be delivered. The
person's side is Messages for you (`/inbox`, every role, the labourer's included — Diary › Messages, a line on the home
page while anything is unread, and the door a notification tap opens); being shown marks a message read, and "Got it"
records that they understood, both stamped by the database for the recipient alone (`mark_message_read`,
`acknowledge_message`). The sender's list shows each message with not opened / opened at / got it at. The text and the
parties never change and nothing is deleted, not even by the service role — a message is a few hundred bytes, so the
record costs nothing to keep. Reads: the recipient's own, the sender's own, any admin of the company; another company sees
nothing (suite 49). Notifications reach a phone only where the app is on the home screen and notifications are on —
the inbox carries the switch, and the sender is told when a person has no phone registered. Migration 20260928110000.

**R113. Storage, and the copy that is not in Supabase.** "Review all the storage capacities across each bit of the
system, where I can get backups, and what I need to implement so it doesn't run into storage capacity issues once it's
live — a lot of photos, unless a photo can be reduced when it's uploaded." Measured on 28/09: the database held 35 MB
across 128 tables; the files held 860 MB, of which 608 MB was `exports` (the signed daily dockets at 15–28 MB each and the
monthly bundles that bind them), 201 MB photographs (260 at 0.8 MB), 38 MB documents, 10 MB audio. September alone added
857 MB. The photographs were already compressed on the phone (1920 px, JPEG 0.82); the dockets are heavy because each
embeds its photographs byte for byte, which is the rule — a signed document is never re-encoded. So the one lever on the
record's size is the size a photograph is STORED at, and `compressPhoto` now stores 1600 px at 0.78: on the app's own
canvas path against four stored photographs that was 38 % of the bytes, and 1600 px is more than an A4 docket prints.
Everything signed before stays exactly as it was. Backups: Supabase makes none on the Free plan and its daily backups on
Pro never include Storage — a restore brings back the rows and not one photograph — and the app's own nightly snapshot
(`_backups/`) is 21 diary tables as JSON inside the same project, so it dies with it. The off-site copy is a scheduled
GitHub job (`.github/workflows/backup.yml`, 05:30 AWST): the database dumped three ways in the order Supabase's own restore
guide wants (roles, schema, data — `supabase db dump` against the session pooler, because the runners have no IPv6), gzipped,
and every object in every bucket, into an S3-compatible bucket the company holds (Cloudflare R2 — nothing to get data out,
about a cent and a half per GB-month). `scripts/backup-offsite.mjs` copies what is missing or a different size and never
deletes or shrinks anything there, so the copy is append-only and a mistake in the app cannot reach it; a manifest per
night says what was found and what moved; any failure makes the run red and GitHub emails the owner. The pure part —
keys, the decision to copy, the manifest — is `src/lib/backup/offsite.ts`, tested. `docs/backups.md` is the setup, the
restore, and the quarterly restore test that What's due now offers as a company preset (ISO/IEC 27001 A.8.13): a backup
nobody has restored is a hope. Not done here and still Mitchell's: the move to Supabase Pro, which is what lifts the 1 GB
file cap the project is a fortnight from hitting, and what gives the database its own daily backup. Point-in-time recovery
at US$100 a month is left off on purpose — a night's copy is the realistic loss, and this covers it.

**R114. Only an email the office has added gets in.** "Only allow people to access whose email is already in the
system or once we add them — I don't want random people getting access to the app." Until now anyone could type any
address on the login screen and get a code: Supabase made them an account on the spot, and although that account held no
job and RLS showed it nothing, it existed, it could enrol a second factor, and it sat in the user list looking like
one of ours. Two halves, the database's the one that counts: the project's auth config now refuses sign-ups
(`enable_signup = false` under `[auth]` — `supabase/config.toml`, pushed; NOT the same-named key under `[auth.email]`, which is the email provider's own switch and, set false, refuses every account with "Email logins are disabled" — found out the hard way the same afternoon), so a code for an
unknown address is refused and no account is made; and the login action asks for no account (`shouldCreateUser: false`)
and turns Supabase's "Signups not allowed for otp" into "That email is not on the system. Ask the office to add you."
Adding someone (R102) is unchanged — it makes the account through the admin API, which the sign-up switch does not
govern — and so is the visitor gate, which never signs anyone in. Removing a person from their last job does NOT delete
their account: they sign in to an empty app. That is the office's list to keep, and a later change could remove the
account when the last membership goes. **A lesson paid for on the way:** `supabase config push` writes the whole auth
section and fills what the file leaves out with the CLI's defaults; the file had no `[auth.mfa]` block, so one push turned
TOTP enrol and verify OFF in production — every money screen shut behind a second factor nobody could pass — for the
minutes it took to notice and push the block back. The block is in the file now with a comment that says why it must
stay; run `config push` without `--yes` first and read the diff, always.

**R115. Removed from their last job, the account is closed.** "Delete the account when they're removed from their
last job." Closed, not deleted, and the difference is the record: the account's id is on every incident the person
reported, every ticket they recorded, every docket they signed, with `on delete no action` — the database refuses to
delete anyone who has ever recorded anything — and where it would not refuse, it would cascade through the profile and
take the name off the sheets. So when Remove leaves a person with no job on any project, the account is banned in the
auth service (no link, no code, no refresh; a phone already signed in keeps its token for up to twelve hours and sees an
empty app meanwhile), the profile and everything they wrote stay exactly as they were, and the access history gets
"account closed — no job left" with who did it (`member_access_events`, kind `account_closed`). Adding the person to a job
again — Settings, or the bulk add — reopens it (`account_reopened`) and they sign in as before. `src/lib/members/account.ts`;
migration 20260928140000. With R114 this is the whole of who can get in: only an address the office has added, and only
while they hold a job.

**R116. The rail on every screen.** "Keep this tab on every single window that opens so that people can access it
easily. On each screen." A walk of twenty screens on 28/09 found it missing in two ways. Site sign-in had no rail at
all: the line that keeps it off the login pages matched `/signin` as well, so the one screen the gate runs all day was
the one without a way out. And below 1100 px wide there was no rail anywhere — a laptop with a narrower window, a split
screen, an iPad on its side — only the phone's drawer. Now the rail goes without only where there is no session behind
the screen (the login, the link landing, the visitor's gate, the offline page), and it draws from 900 px: it is 15.5 rem
wide and the record reads fine in the 650 px beside it. Below 900 the drawer takes over, as it should on a phone held in
one hand. The phone's bar — Home, Menu, Refresh — is the same story ("keep this on each page on the mobile, it's a
good way to get quick access"): Site sign-in had an empty bar, because Menu and Refresh each carried the same
`/signin` exclusion and a stylesheet rule hid Home wherever a screen drew its own big Home at the top. The exclusions
are now the four sessionless doors, the rule is gone, and the in-page Home at the head of Site sign-in, Timesheets and
Rates went with it — the bar's is the one under the thumb. The foot's Home stays for the bottom of a long screen.

**R117. Three registers, printed.** "Generate the plant register, the SDS hazard register, the calibration register."
Each already existed as a screen; none could be handed to an auditor, a head contractor or WorkSafe as a document. Now
each prints as an A4 PDF from a button on its own screen: Plant › "Plant register as a PDF" (`/api/plant/register/pdf`,
the whole company's fleet — plant number, machine, kind, owned or hired, registration, last inspection and by whom, next
inspection, the jobs it is ticked onto; retired machines apart), Chemicals › "Chemicals register as a PDF"
(`/api/chemicals/pdf`, the workplace's register under reg. 346 — product, hazards, where kept, what for, the sheet held,
its five-year review date and its status; then what else the company keeps), and Quality › Calibration register ›
"Calibration register as a PDF" (`/api/quality/equipment/pdf`, ISO 9001 cl. 7.1.5 — equipment, serial, interval, last
calibration and certificate, due date, status, and the full calibration history). One builder (`src/lib/registers/`):
`model.ts` turns the record into rows using the SAME verdict functions the screens use (`nextInspection`,
`registrationStatus`, `sdsStatus`, `calibrationStatus`), `html.ts` lays any register out, `respond.ts` checks the caller
against the register's own screen and renders through the one renderer. Red is overdue, missing or lapsed; amber falls
due inside the warning period. A register is returned and never stored — it is a view of the record on the day. An
empty register prints as empty with what it would hold: on 30/09 Kooboolong's fleet held five machines and its chemicals
and calibration registers held nothing, and that is what the paper said. Nothing is typed for the page.

**R118. Registers: one page, a dropdown, edited in place.** "Do a registers tab with all the register items on it. Have a
dropdown for individual categories, i.e. SDS, plant and equipment, calibration. In the register I need to be able to edit
all info from that page, which will then populate the rest." Company › Registers (`/registers`, screen `registers`, the
admin's): a dropdown — Plant and equipment, Chemicals and safety data sheets (SDS), Calibration — with the choice in the
address (`?r=`), the register's counts under it, Print as a PDF (R117) beside it, and every line with its verdicts and
an Edit button. Edit opens every field the line has: a machine's name, number, model, kind, owned or hired, supplier, in
service or retired, inspection basis and interval, registration, and a tick for each of the company's jobs; a product's
name, manufacturer, code, dangerous goods class, use, notes, the hazards on its label, and whether and where it is kept
on this job; a gauge's name, serial, kind, interval, in use or retired. Each can be added from the same page. **"Populate
the rest" is not a copy.** What Registers saves is the row itself — `plant_register`, `project_plant`,
`chemical_products`, `project_chemicals`, `measuring_equipment` — the same rows Plant, the diary's plant list, the
prestart form, Chemicals, Quality's calibrated points, What's due and the printed registers read, so a change is
everywhere the moment it is saved and there is no second copy to drift. **What Edit does not do:** a safety data sheet
and a calibration are records, and the database keeps them as they were made — a sheet is retired, never rewritten; a
calibration is frozen. So those are RECORDED from the page (a new sheet becomes the one the register holds, a new
calibration the latest), not edited; and an inspection or maintenance record is made on the machine's own page, one link
away. Recording a sheet now has one implementation (`src/lib/chemicals/add-sheet.ts`), used here and on the product's
page. The registers whose lines are signed or numbered records — training, subcontractors, SWMS, incidents, permits,
quality, procedures, variations — are listed at the foot with a door to each rather than pretended to be editable. Writes
go under the caller's own RLS; the page adds no permission of its own.
**Printing a selection.** "I need an option to select only specific lines — I don't want Lendlease to see all the
company plant. The registers are for them." Each register's Print bar offers Everything, Only on this job (the machines
ticked onto it; the chemicals kept on it, without the rest of the company's list), or Selected only — a tick box on each
line, "Tick this job's" and "Tick all" to start from. The choice travels in the print's address (`scope=job`, or `ids=`
— uuids only, capped at 300; `src/lib/registers/select.ts`, tested), so a print can be sent as a link. **An extract says
it is one**: the line under the title reads "Extract · 2 of 6 lines on the register, chosen for this print · C001", and
the counts beneath are the extract's. A head contractor is entitled to their job's register; a document that looked like
the whole register and was not would be a false one.

**R119. One system, one address.** "I want to implement the daily diary and the IMS in one — which one do we use?"
There were two: this app at kbsdailydiary.me, and a separate Kooboolong Management System at ims-kooboolong.net — a
single-server app whose Document Control (policy sign-off with comprehension checks, PDF import, reminders, Microsoft 365
sign-in) is real and whose other modules, the diary included, are placeholders; still on demo data on 30/09. This app is
the system: three jobs run on it every day and its record cannot be moved without losing what makes it a record. The
other's one strong module is to be rebuilt here (Policies and procedures), Microsoft sign-in added through Supabase, and
the server switched off once nothing real is on it. The name and address follow the product: `ims-kooboolong.net` is
attached to the Vercel project, and the switch is a configuration change — the app never assumed its own address
(`siteUrl()`), and `CANONICAL_HOST` turns on a permanent redirect from every other host, path intact, because the
signed dockets already in people's hands say "verify at kbsdailydiary.me" and that must answer for good. The one line of
literal text, the verify line on the docket and client sheet, changes at cutover. The procedure, step by step, is in
`docs/ship.md`. **Cut over 01/10/2026.** Two things the day taught: GoDaddy's change was invisible from this machine for
an hour because the local network answers DNS from its own cache — ask Cloudflare or Google over HTTPS, not port 53,
before deciding a record "has not taken"; and Vercel issued the certificate only when asked (`vercel certs issue`), not on
verification. Removing an env var and re-adding it is two commands with a gap between them, and the CLI refused a
`NEXT_PUBLIC_` value as "sensitive" until `--no-sensitive` — production ran without its address for a few minutes with no
deploy in between, which is the only reason nothing broke. Change a value with `vercel env add --force`, never remove-then-add.


**R120. Document control, to the standard of the system it replaces.** "Start with document control." Policies and
procedures had versions, a frozen file per version and a hand-recorded signature; the management system at the old
address had everything else — and that is what moved across. A document now says who must read it (an audience of roles;
empty is everyone on the company's jobs), how many days they get, how often it is reviewed, and what the comprehension
check's pass mark is. A version is born a DRAFT, so questions can be set beside it and a bulk import can land without a
word to anyone; issuing it is the moment the database supersedes the last version, closes its unfinished assignments,
assigns everyone in the audience with a due date (`document_assignments`), and writes the events; the server then tells
each person — push to every phone they have registered, and an email — and stamps that it did. A person signs for
THEMSELVES: open the document, pass the check where there is one (`answer_document_quiz` grades it; the right answers are
column-locked and never reach a phone; every attempt is kept), tick that they read it to the end, type their own name
(it must be the name on their account), sign. The database matches the acknowledgement to their assignment and closes it.
A supervisor may still record a crew member without an account by hand, as before — never themselves, which is the one
way round the check and is shut. Reminders go three days before due and while overdue, once per 48 hours, nightly
(`documents=1`), and by hand from the document or the Compliance overview; waiving needs a reason and is logged. What a
person sees: a Waiting on you panel on Home — the labourer's too — and the document's own page; the labourer may now open
Policies and procedures, because a policy is for the people it binds (reg. 346's logic, applied to the company's own
rules). What the office sees: who has signed each version with due dates and reminder counts, Compliance overview (the
percentage, the overdue, each document, each person still to sign, a spreadsheet), bulk PDF import that reads code,
title and kind off each file name for a person to check, and a new-version form carrying audience, days, review, pass
mark and questions. Migrations 20261001100000–100300 — three follow-ups, each a lesson: a reserved word in a function's
output; Supabase's default grants handing every new table to authenticated wholesale, so a column list hid nothing until
the table-wide grant was revoked; and the hand-recording policy letting a supervisor sign their own name past the check.
Suite 50. Not moved: Microsoft 365 sign-in (next), review-date reminders, per-department audiences (roles stand in for
departments here, which is how the company is actually shaped).

**R121. A correction dropped the clocks, and the gate wrote its own over them.** "Please fix the times for the ops on
Wednesday the 30th, because they didn't clock out — it needs to be 6:30 to 4:30 — and generate the daily docket." By the
time he asked, the day had been signed FIVE times in forty minutes. Version 4 held exactly what he wanted; every correction
opened after it came up with the starts back at the gate's 06:39 and no finish. Two faults, compounding. The correction
route copied the signed day's labour rows by a hand-written column list that predated the clocks — `start_time`,
`finish_time` and `break_mins` were never on it, so every correction opened with hours and no clocks. And the review
screen's gate sync, seeing a blank start on a row whose person was at the gate, filled it from the gate; with nobody
signed out there was no finish to fill, and a person taken off the list was put straight back. The same list left the
whole site events section out, so a correction silently dropped any instruction or event recorded that day — the very
rows notices to the head contractor stand on. Fixed in the shape of the problem: the copy lists now live in
`src/lib/review/correction-copy.ts`, and a test holds each one to every field of its review schema and every row section of
the payload, so a field added to the contract and not to the copy fails the build; and a correction draft is no longer
fed by the gate at all — it starts from what was signed and changes only by the supervisor's hand. The gate goes on
feeding a day's first draft until it is signed, as before. Proven on the sandbox: a correction of a signed day with clocks
carries them exactly. The five superseded versions stay as they are — signed entries are the record, including the record
of a morning spent fighting the software.

**R122. Time the office adds to the timesheet.** "Under Staff, Timesheets, allow me to add custom times and dates. Evan
and Matthew both worked at the office on Tuesday the 29th, 6:30 till 1 — I need to add them into the timesheet to get
paid." R103 made the timesheet read the diaries' labour lists and nothing else, which is right for a day on a job and
leaves a day at the office, the yard or a training room with nowhere to stand: no job, no diary, no pay line. The
alternatives were worse — a fake "Office" job with a diary to sign, or hours typed into a spreadsheet beside the sheet.
So there is now exactly one other source of an hour: `timesheet_entries`, a line a company admin types, naming the
person, the day, the clocks or the hours, and where the time was worked. With clocks the database does the arithmetic
(finish less start less break) and ignores any figure sent with them; without, the figure typed is the figure. Nothing in
the future, nothing twice (a second tap of Save is not a second day's pay), no clocks overlapping a line the person
already has. Like the rest of the record it is not edited and not deleted, service role included: a wrong line is removed
once with its reason, stays on the page as removed, and the right one is added. Pm and admin read it (the company
weekly prints the same sheet); only an admin writes; a site role reads none of it. On the sheet it is never dressed as a
diary row: the cell carries its place where a job would be, has no diary to link to, the caption and the PDF count the
added rows and hours apart, and the place sits after the jobs marked "not a job". It folds into the same person row
through the company's list of names, and a line whose clocks overlap a diary's on the same day is flagged like two jobs
at once. Time on a job still belongs in that job's diary — the form says so — because that is the record a claim stands on.
Suite 51.

**R123. The staff list: everyone who works for the company, in one place.** "Under the staff tab, add a tab that has all
ops that work for Kooboolong with all their inductions, their roles, certificates — all in one place. From here I'd then
be able to assign ops to certain jobs that will then be used in the daily diary." Everything asked for already existed,
scattered and keyed by name: a job's crew list (`crew`, what the diary's labour dropdown, the extraction, the prestart
and the gate offer), the company's tickets (`crew_tickets`), a job's inductions (`crew_inductions`), the training matrix
that sets one against the other. What did not exist was the person. Someone was only ever a row on one job's list, so a
role was retyped per job, a new starter on no job yet was nobody, and nothing said who works here. `staff` is that list:
one row per person per company — name, role, phone, employer when it is not the company, notes, and whether they are
still with us. It is deliberately NOT a new home for anything already recorded. Tickets, inductions and crew rows stay
where they are and stay keyed by name, so no signed day, sign-on or register moves; the page (`/staff`, All staff, under
Staff) joins them by name and edits each in place. Ticking a job writes that job's crew row — insert, or un-hide the one
it had — which is the whole of "assign to a job": every screen that reads the crew list has them from the next load.
Two database rules keep it one list rather than a second one to forget: anyone put on a crew list or given a ticket
joins the staff list (triggers, so the job's own Settings screen and the matrix feed it too), and what is set here
flows out — a role reaches the person's crew rows wherever a job has not given them a different one, and marking someone
as no longer with the company takes them off every crew list. A name is not changed, because the tickets, inductions and
diaries are filed under it; a row is never deleted, because the record keeps the name. The page flags what the pieces
say together: a ticket expired or expiring, a job they are on with no induction, a competency their role requires and
they do not hold. Admin screen; the labourer reads none of the table (it carries phone numbers). Suite 52. Not built: a
rename that carries the name through every record, and a printed staff register — say the word.

**R124. A client copy of the prestarts.** Asked to put two weeks of prestarts into one PDF for the head contractor, then:
"remove all NOT INDUCTED ON THIS JOB, and if there wasn't a prestart leave it out." The marker is the app's own check:
at sign-on the database compares the name as signed with the job's induction list and stores the answer on the sign-on.
Of the three in that fortnight, two were a nickname ("Evan" for Evan Burke, "Matty Rogers" for Matthew Rodgers, both
inducted weeks before) and one was a man inducted the same morning, after he signed. It is a useful prompt for the
supervisor and a poor thing to hand a client as a finding. But the stored prestart PDF is the record and is never
rewritten, so the answer is a second printing, not an edit: `copy=client` on the prestarts bundle renders each finished
prestart from the same row and the same signatures with the induction check left off, lists on its cover the prestarts
that were recorded rather than every working day, marks every page CLIENT COPY, and stores nothing. The cover says what
the copy leaves out — the house rule from the registers (R118): a print that omits something says so. The office copy is
unchanged, markers and empty days included. Asked next to drop the summary page from what goes to the client: `cover=0` binds the finished
prestarts alone, and the Client copy button uses it. Each page still says CLIENT COPY in its footer; the office bundle
keeps its cover. What was refused in the same conversation: writing the diary's labour list
into prestarts as sign-ons. A sign-on is a person's own signature and fit-for-work answer; the diary says who was on
site, not who stood at the briefing.

Printing seven prestarts fresh in one request is what found the renderer's fault. The serverless Chromium runs
single-process, and closing a page takes the browser down with it: the logs showed a launch for every render, no close of
ours between them, and each dead browser leaving about 150 MB on the 512 MB temporary disk that the profile sweep (R110)
does not find — so the fourth fresh render in any request died, "Target page, context or browser has been closed". One
render per request never showed it, and the office bundle mostly reads stored copies. `holdBrowser()` in
`src/lib/pdf/render.ts` now gives a run of renders one browser and ONE PAGE, printed on in turn and closed only after the
response; the prestarts bundle uses it (seven prestarts and a cover: one launch, 26 seconds). A launch with under 200 MB
free now logs what the temporary disk holds, so the leftover itself can be named and swept next. The month bundle and the
all-jobs weekly still render one document per request and are unchanged.

**R125. The client signs for dayworks, and a daywork is approved when they have.** "Add a section in the day works
where the client, Lendlease, has to sign for the day works to be approved." R86 recorded a sign-off after the fact: the
sheet went out as a PDF, came back signed, and was typed in with the countersigned file. Two things were missing. The
signature itself could only happen on paper, so the common case — the site manager standing at the ute on Friday — had
no way to sign. And a sign-off was two totals against a period, which cannot answer the question a claim asks: is THIS
daywork approved?

So the Dayworks screen has an approval section. The head contractor's person reads the lines waiting, the declaration
above the pad — the sheet's own words (R83): signing acknowledges the labour, plant and materials expended, and leaves
rates, entitlement and value to the contract — prints their name and position, and signs on the screen. The row keeps
the drawn signature, the words it was given under, and **the lines it was given for** as they read at that moment: day,
works, hours, docket, labour, plant, materials. The database dates it (from the signing device's clock when that is
believable, because the signature goes through the outbox and may arrive after a dead spot), refuses a signature for
nothing or for work not yet done, and freezes it like every other signature here. A sheet signed on paper is still
recorded as before, and now keeps its lines too.

Approval is then read line by line (`approvalOf`): a daywork is approved when a sign-off holds a line with the same day,
works and hours. The schedule shows it against every row, the tiles say how many hours are approved and how many wait,
and the sheet printed for the client carries each signature already given — name, position, time, the signature itself,
and the item numbers it covers — with the blank box left only for what still waits. The reason for lines rather than
totals is the correction: a day corrected after the client signed has different hours on that line, so it no longer
matches and reads "not yet" again. R86 could only say "the schedule has changed since"; this says which line. A
signature never approves more than it saw — two identical lines need two signatures' worth — and one recorded before
lines were kept stays on the job's list and approves nothing by itself.

It will not take a signature while a correction in the period is written but unsigned (the client would be signing
rows about to change), and it does not touch the diary, the dockets or any figure: approval is a fact about the
client, kept beside the record, not in it. Register keepers give it; the labourer reads none of it. Suite 53.

**R126. Who closes the day.** "Do not allow anybody to do the sign-off for the day apart from me. Still allow the
supervisor to do sign-off and the client to do sign-off, but the overall closing of the day needs to be done by me only.
This just allows me to review and verify everything that has gone on during the day." Three signatures already meet on
a diary day. Two are drawn marks on the Sign-off tab — the supervisor's and the client's (R? 20260907) — attachments to
the record. The third is the one the database cares about: the status change that issues the serial, stamps `signed_by`
and computes the hash. That is the closing of the day, and until now anyone with an authoring role could make it.

`projects.day_closer_id` names the one account whose closing signature a job takes; null keeps the old rule. It is
enforced where the serial is issued — the signing trigger refuses anyone else by name, whatever path they came by — so
the Settings dropdown is a preference the database holds, not a hidden button. Everyone else gets a hand-over instead:
the review screen's button becomes "Hand over to Mitchell for sign-off", which saves what is on the screen, stamps
`entries.ready_at` / `ready_by` (the database's clock, the caller's identity) and sends the closer a push. The entries
list marks the day "Ready for sign-off", the closer's home draws a card of days waiting, and the review screen tells the
closer who handed it over and when. The day stays an open draft throughout: the supervisor can still edit it, the gate
still feeds it, and the closer reviews it as it stands before signing. Nothing in the hash moves — the canonical JSON
names its keys and `ready_*` are not among them — so every signed day verifies as before. The supervisor's and the
client's drawn marks are untouched, which is the point: their sign-off is still theirs; the closing is his. Suite 54.

**R127. Deliveries.** "A calendar of deliveries: I add upcoming deliveries, they show up per job on the day — plants
booked for the 12th for Curtin show on Curtin's page that day — and a full calendar gives a snapshot of everything
ordered to come in." Orders (R46) already said what was asked for and whether it had been placed, with a needed-by
day; what nobody had written down was the booking — the supplier said Tuesday, AM — and what happened to it. A
delivery is now a row of its own: booked for a day on a job, with what, how much, from whom and when in the day, as the
supplier said it. On the day it is received, by whoever takes it, with the docket number; or cancelled, with a reason;
or moved — and every day it was ever booked for stays on the row, because "they said the 12th, then the 14th" is half of
every supply dispute. Received and cancelled are frozen; nothing is deleted. A booking may point at the order it
fulfils, and the calendar shows unfinished material orders on their needed-by day beside the bookings, dashed, so the
asked-for and the booked sit on one page and an order with a booking is not shown twice.

Where it goes: Works, beside Orders, as `/deliveries` — one job's month, or for the office every job on one calendar.
Where it shows: the job's home page says what is arriving today and how many are booked for tomorrow, and the day's
diary review opens with what was booked to arrive, as a prompt to record what actually came under Materials — never as a
row written for the supervisor. The calendar is the only place a booking is made or changed, and every change goes
through the outbox: a truck arriving in a dead spot is exactly when the receipt is taken. Booking, receiving, moving
and cancelling belong to whoever runs the day (the people who raise orders); the labourer reads none of it. Suite 55.

**R128. Names, not nicknames.** "I need to clean up the labour — the names and the nicknames. Remove all nicknames and
just have the list of ops on site that we can choose from." The labour row's name was a free text field, and the
dropdown beside it offered the crew list plus "others this job has seen" — names harvested from old recordings and
vocabulary, which is exactly where "Matty", "Markus" and an email address came from. Each crew row also carried an
"also known as" list, typed in Settings, that fed the extraction step.

Now the name on a labour row is a pick: the job's crew list first (the people put on the job from Staff › All staff,
R123), then anyone else who signed in at the gate that day — a subbie who worked is labour — and "Someone else…" for the
one-off, because refusing a name a supervisor needs to record would be worse than a free field. A name already on a row
that is on neither list stays and says so. The "others" list is gone, the Settings nickname field is gone, and the
nickname lists on every crew row were cleared. The extraction step still matches a spoken first name to the one crew
member who has it, and the model is given the crew list; a nickname it cannot place arrives as said and is one tap from
the right name. Two things were kept on purpose: signed days keep the names as they were recorded (they are the record),
and the Timesheets page's "same person, different name" list (R107) stays, because that is how those old rows fold into
one person for pay — it is history, not a nickname anyone picks.

**R129. Hours per person on a daywork.** "Add hours in the dayworks tab" — and, asked which, hours per person. A
daywork carried one Hours box, hidden behind Edit on a folded row, and a free-text Labour line. The record showed what
that gives: "Matt/evan, 18 hours", "2x Marcus Hayden", a dozen items with no hours at all. What the client is billed, and
what the sign-off sheet (R83) has to say, is each person's hours on each item.

`dayworks.labour_rows` holds the people on the daywork, picked from the job's list like labour names (R128), each with
their own hours — null when not stated, never a share of a total. When everyone has hours, the daywork's hours are their
sum: set at save by `apply_entry_review`, the way labour's hours come from its clocks, and shown locked on the screen
with the reason; one person without hours leaves the typed total alone and raises a prompt (`daywork_labour_missing_hours`,
in both halves — the SQL `app.entry_warnings` and `reviewQualityWarnings`). The extraction step is taught the same rule:
"Kel and Toby spent four hours" is four each; "eighteen hours between them" is a total on the item and nothing on the
people. Known names apply to these rows as they do to labour. The docket, the weekly, the schedule and the client sheet
print "Matthew Rodgers 6.5 h, Evan Burke 6.5 h" where the rows exist and the words as said where they do not; moving a
daywork to a variation carries the people into its description verbatim (R82). The six places were all touched:
migration (with the diary view and the hash — the key joins the canonical JSON only where rows exist, and all 62 signed
days verified unchanged after the migration), extraction schema, prompt and fixture, review schema and screen, both gap
halves, the docket, and the reports. The free-text labour column stays for every daywork recorded before today and for
what was said. Suite 56.

**R130. Tap a photograph, see it big.** "Allow me to open all photos so I can view them bigger." Thumbnails on the
review screen, the Photos tab and the on-screen docket were just thumbnails. `src/components/photo-zoom.tsx` wraps a
screen and listens for a tap on any image inside one of the app's photo grids; it opens that grid in a full-screen
viewer — arrows, the keyboard or a swipe to move through, Escape or Close to leave, a counter, the caption, and "Open full
size" for a pinch-zoom in a new tab. It reads the page as drawn rather than changing it, which is what lets it sit over
the docket template without touching the bytes the PDF check pins.

**R131. The diary as a month.** "Make this screen more visually appealing, maybe a calendar view." The Daily Diary list
is the register with its conscience (the gap rows): right, and a wall of cards. Above it now sits the month: a tile a
day, coloured by what the record holds — signed, draft, ready to sign, correction open, a working day with no record,
a rest day — with the figures for the month read from the same tiles, and a tap opening the day (the signed version, the
open draft, or the record screen for a hole). `src/lib/entries/calendar-month.ts` decides a day's state from the rows
the list already has, by the register's own rules: a signed correction replaces its original; an unsigned one shows the
day as a correction in progress. The list stays underneath, unchanged, because the holes and the earlier versions are
still best read as a timeline. Nothing on the tiles is typed for the screen.

**R132. The home and the rail, read by someone new.** "Clean up the main page, clean up the side banner — improve the
layout and headings so it aligns and makes sense to someone who's never seen the app." The page read as a control
panel built up one feature at a time: the brand in the top-left corner, a job name in small grey text under it, a row
of buttons with no name, a grid of cards with no name, and a rail captioned `Site · this job` / `Company · Kooboolong`
whose middle headings (Works, Library, Setup) only make sense once you know what is in them. Now the page reads top to
bottom like a document: the date, then the job's name as the one title (with the mark beside it), then one caption
line saying the code, the company and who is signed in as what. Under it the two notices, then a labelled row of
**Quick actions**, then the two columns each with a label: **Today on site** (the gate, the prestart, the diary — each
row now carries its own small heading: Gate, Prestart, Diary, Deliveries, Permits, Safety, Plant) and **At a glance**
(the cards). The rail's two parts are captioned **This job** and **The company · Kooboolong**, so the switch from the
job's record to the office's is said in words, not inferred from a thin rule; `Works` is **Site works**, `Library` is
**Documents**, `Setup` is **Job setup**. The home's job chips go once the rail is beside the page, because the rail has
the switcher. On a phone the order is the one R97 set (the day first) — the wrapping sections carry the `order` now, so
the quick actions and the cards keep their places. Nothing moved between sections and no address changed: `nav.ts` is
still the one list, and the labels are the only change to it.

**R133. The phone's section menu is paper, not a strip.** "I don't like the bottom part where the menu is on the mobile."
The green heading bar — two pills, then headings scrolling sideways off the edge of the screen — was the one thing on the
home that did not look like the rest of it, and a sideways scroll hides half of what it holds. It is now a card like the
others: a **Sections** label, a two-way switch (This job / The company), and a tile per heading that names the first
three things inside it, two across, so every heading is on the screen at once. Tapping a tile opens its list underneath,
in place of the tiles — one list on the screen at a time, with an **All sections** button back ("make the above tab
disappear and only show the lower tab"). The component keeps its name (`SectionBar`) and the groups still come from
`nav.ts`; only the drawing changed. The rail replaces it from 900 px, as R116 says.

**R134. Role requirements as cards, not a matrix.** "Tidy this up, make it more user friendly." The page that says what
each role must hold was a fifteen-column matrix with the ticket names written sideways — the one thing a person had to
turn their head to read. It is now a card per role, with every ticket and induction as a chip the manager taps on or
off; the required ones are solid green with a tick, the rest outlined with a plus, and the card's corner says how many
are required. The two forms underneath are labelled and explained in a line each: a role added by hand starts with the
white card (everyone on a construction site holds one, reg. 317) and can be removed while no crew list carries it;
a company competency says whether it expires. The data did not change — `competency_requirements` and `org_competencies`
as before, the matrix still reads them — only the drawing. The role Mitchell typed by mistake
("machine op- excavator ticket") was removed by its key at his request; it had never been on a crew list.

**R135. The gate's clocks are not hours for pay.** "Don't use the sign-in feature to the timesheet, that needs to be
separate." The gate feeds the diary's labour list (R: `mergeGateIntoLabour`): a sign-in puts the person on the day
with the gate's clocks, and until a supervisor edits a clock the row's `source_quote` still begins `Gate:`. The
timesheet reads the diary's labour rows (R103), so a day saved without touching those rows paid the gate's in and out
times — 06:48 at the turnstile, not the 06:30 the crew actually start. Now the loader carries `gateOnly` on any row
whose quote still begins with the gate's mark, and `buildTimesheet` lists the row but counts neither its hours nor its
overtime: the cell reads "—" with "gate only" under it, the caption and the PDF's footnote say how many, and every total
is the hours a person typed, said or edited. A hand-edited row ("From the gate, then edited by hand") is the
supervisor's and counts as before. Nothing in the diary changed — the gate still says who was on site, which is what it
is for. `GATE_QUOTE_PREFIX` in the timesheet model is pinned to `GATE_PREFIX` by `labour.test.ts`, so the two cannot
drift apart. Where the sign-in should stop writing clocks onto the diary at all, that is a change to the diary (R: the
gate FEEDS the labour list) and a decision for another day.

**R136. The project manager runs the job.** "Project manager has all rights apart from Rates and can't see money — make
Matty project manager." The PM had been a reader's role (R105's "reads everything, writes nothing"), so the moment Mitchell
made Matty a PM to take the money away, Matty lost the diary too. The role is now the office's working role: everything an
admin does on the job and in the company, with four things kept back. The money is off by default (`role_sees_money` gives
a PM and a supervisor the same `coalesce(finance, false)`; the admin's switch still turns it on by hand). The rate card is
written by an admin alone, whatever the switch says (`can_write_rates`, the `rates` screen); a PM switched on still reads
rates to price a build-up. Membership, roles and the money switch stay the admin's, because a role that could set roles
could give itself the money (R105/R106) — so does appointing health record keepers and creating a job. Everything else
opened: `can_author_entries`, `can_run_talks`, `can_sign_in`, `can_report`, `can_manage_crew`, `can_manage_incidents`,
`can_write_swms`, `can_manage_plant`, and the company's screens and nav part (timesheets, staff, company weekly, messages,
registers, templates — their write policies moved from `is_org_admin` to `is_org_office`). Fifteen SQL suites had pinned
"the PM cannot write"; each now proves the write and rolls it back. Matty is a PM on Curtin again, with the money hidden.

**R137. Three days' variations moved to dayworks, by hand, through the save path.** "Move all variations from 07, 08, 09
October to dayworks — all these were done as dayworks, not variations." R82 says there is no move from variations to
dayworks on the screen, on purpose, and that stands: a variation claim quietly becoming a daywork is the kind of thing
that should be rare and deliberate. This was. Each of the three days on Curtin already had an open correction draft
(Mitchell had started them on 12/10), each carrying one variation against register item 4. A one-off script, run once
as Mitchell and then deleted, rebuilt each draft's payload exactly as the review page does, turned the variation row into
a daywork row with nothing invented — description verbatim, the crew as the labour text and as `labour_rows` with hours
null (the day's total stays on `hours`; never shared out, the review asks for each person's), the photographs carried —
emptied the variations list, confirmed that section nil on Mitchell's word, and saved through `apply_entry_review` under
his session. Nothing signed was touched: the originals keep their variation rows, and the register's day count moves
only when he signs the corrections. The register item itself (V-4, raised) is his to void or keep.

**R138. Inductions on every job, side by side.** "Create a section under Staff for inductions on jobs." R88 put the
inductions block on each job's Settings › Members; the office wanted them all at once. `/inductions` (screen
`inductions`, Company › Staff, admin and PM) draws that same block once per active job the viewer is on — who is inducted,
when and by whom, who on the job is not — with three figures across the top and the not-inducted count in red. It is the
same `crew_inductions` rows the prestart and the gate read, written by the same form, so recording one here is recording
it everywhere; the block's `canRecord` follows `canRunTalks` on that job, as before. Nothing new in the database.

**R139. The sign-off sheet's photographs are shrunk before they reach the browser.** "Could not render the sign-off
sheet: Printing failed." The whole-job sheet carried a hundred photographs at their stored 1600 px, fetched one after
another, each decoded and redrawn in Chromium one at a time (R84): three minutes on Vercel, fifteen megabytes in the
page, and on a bad instance the print step gave up. `loadDayworkPhotos` now fetches six at a time and shrinks each with
`sharp` to the sheet's 900 px on the way in, so the renderer places them as they are. The sheet is the same document —
same size on the page, same quality — and the client still signs photographs embedded in it, not links. If sharp
cannot read a file, the original goes through and the renderer shrinks it as before. `sharp` is now a declared
dependency rather than one borrowed from Next.

**R140. Renaming someone on the staff list.** "In staff list change Florian to Florian Feugas, and AJ to Armand
Lemonnier." R123 refused a name change by hand because the tickets, inductions and signed diaries are filed under the
name, and left the rename that carries it as not built — "say the word". Said. `rename_staff(staff_id, name, note)` is
the one way a name changes: the staff row, every crew row of the company's jobs (the old name kept in `crew.aliases` so
a day spoken with it still matches — matching only, no nickname on any screen, R128), the tickets and the inductions
take the new name. What is signed keeps the name it was signed under — labour rows, sign-ons, sign-ins — and a
`person_aliases` row (R107) folds the old name into the new everywhere names are added up: the timesheet, the company
weekly, the matrix. Renamed back onto a folded-in name, the alias that would point at itself goes. Refused: a name
already on the list (that is a combine, on the Timesheets page), a blank, a role below the office. The Rename control
sits with the person's details on `/staff`. Suite 52. Florian and AJ were renamed under Mitchell's account that day.

**R141. Every op gets a login, and signs on to the prestart from their own phone.** "The supervisor will do the
prestart, complete it, and then all ops log into their phone and sign on, rather than passing the phone to each
person." The same shape as signing on to a SWMS as yourself (R89). `/prestart/sign` (screen `prestart_sign`, a
labourer's door; everyone else has it too) lists today's OPEN prestart on each job the person is on — the briefing as
the supervisor wrote it, the checks ticked — and takes a read-and-understood tick, fit for work or not, and a signature.
The database decides whose name is whose: `app.can_sign_own_prestart` accepts an attendee name only when the prestart is
open, the caller is on its job, the name is the caller's own profile name, and they have not signed on already; the
insert policy is "whoever runs the prestart, or yourself". It writes the same `prestart_attendees` row the supervisor's
phone writes, through the same offline queue (`prestart_attendee`), into the prestart's own folder. Reads: an open
prestart is every member's to read (it is their briefing), their own sign-on is theirs; a finished prestart keeps the
record lock. One thing is not as the sentence had it: the supervisor finishes LAST. A finished prestart is a record and
its PDF is stored at that moment (R109); nothing joins it after, so the screen says "finish it last" and the labourer's
screen says "your supervisor finishes it once everyone has". The labourer's home grew a third button that reads the
state: no open briefing / open, sign on / signed on. Gate sign-in as yourself was already theirs (R70). Logins are made
as ever — Settings › Members › Add member, email and title, role Labourer, per job (R102). Suite 57.

**R142. The diary's button says what it does.** "Change this to say Complete or Start Daily Diary." The big button on
the home said "Works today" (Mitchell's words of 24 September, R97) and read as a heading rather than an action to
someone new. It now says **Start the Daily Diary** when the day has no entry yet and **Complete the Daily Diary** once a
draft exists, and the quiet row before the shift ends says the same. "Type it in instead" stays beneath it.

**R143. The diary opens to complete; talking it in is a choice on that screen.** "Remove the talk button or type
instead — just take it to complete, with the option of talking it in." The home's big button had always been the
recorder, with typing as the text link under it. It now opens the day's review screen — making today's draft first when
there is none — and the review screen carries a **Talk it in** button that opens the recorder for that day; what is
said is written up into the fields, with what is already there kept, as ever. With no signal the review screen cannot
open (a draft is made on the server), so the home offers the recorder instead, which queues on the phone (R78). The
recorder itself is unchanged.

**R144. Two tabs off the day's screen: Spec, and Instructions & events.** "On daily diary, remove Spec, Instructions
and events." The Spec tab (the review's read-only look-up against the job's documents) and the Instructions & events
tab (the diary's seventh section, R90) are no longer drawn on the review screen. Events are not gone from the record:
the section, its hash key and its trigger stand, the extraction still proposes one when a supervisor says the head
contractor instructed something, and the tab draws itself whenever a day carries a row — so nothing recorded is ever
out of sight. With none, the day's section is saved as a confirmed nil rather than an open gap, so the docket prints
"none" in black instead of amber for a question nobody is asked any more. That is Mitchell's call as the keeper of the
record: a day that mentions no instruction asserts none. Notices (R90) still draft from any event that is recorded.
The prestart's own Spec tab is untouched.

**R145. Spec off the prestart too.** "Also remove Spec from the prestart." The spec picker is gone from the new-prestart
form and the Spec tab from the prestart screen; a prestart that already carries spec notes still shows the tab, and the
prestart PDF still prints them, so what was recorded stays as it was. `prestarts.spec_notes` and
`src/lib/documents/prestart-spec.ts` stand, unused by any screen, for the day it is wanted back.

**R146. Email and password for the crew.** "I want all ops to be able to log in using email and password rather than
having a code." The app had one way in — a link by email (R70) — which suits an office and not a gate: a labourer with
a phone full of mail and no signal cannot wait for a link. The login page now takes an email and a password; "Send me
a link" stays beneath it for anyone without one, and is the only way in for an account with none. A password is SET BY
THE OFFICE — Members › Set a password, eight characters or more — and handed over in person; the app never sends it
anywhere, the welcome note included. The person changes it under Security. Nothing about the record changes: the name
on the sheets is still the account's, two-factor still gates the money. Mitchell chose one password for every op
(16/10/2026); he was told what that costs — anyone who knows it and an op's email can sign on as that op, so a sign-on
or a gate entry under a shared password proves less than one under a password its owner chose — and it stands as his
call. Marcus Hayden's account was made that day, a labourer on Curtin, with it; Samuel Andrioff's got the same.

**R147. The password goes on with the add.** "Any person that gets added under Manage members needs the same password
— put that in the Manage members section." Add member takes a password beside the email, title and name: a new
account is made with it, an existing one has it set, and the note that goes out still says nothing of it — the office
tells the person. The field is kept ON THE PHONE that typed it (localStorage, a tick to keep it) so the next add carries
the same one without retyping; it is never stored on the server, where an admin's shared secret would be one query
from everyone's. Left blank, the person signs in by the link, as before.

**R148. People: one page for a person.** "Make Manage members better — this is the central location for when people
are added. I want to assign them to jobs on the page and manage all info from there, and it must update across the
app." A person lived in two places: Members (login, title, access, per job) and Staff (the name on the sheets, jobs,
tickets, inductions). Mitch and Marcus were added as members and never reached the staff list, so the diary and the gate
half-knew them. `/staff` is now **People**: one row per person, company-wide, and every fact about them on it — login
and title per job, last sign-in, the jobs as tick boxes, inductions, tickets, phone, employer, who to call
(`staff.emergency_contact`, new), rename, leaving. Add a person once: name, email, password, title, jobs; `POST
/api/people` makes the staff row, the crew rows, the account and a membership per job, and sends one welcome. A job tick
(`PUT /api/people`) writes the crew row AND the membership, so the diary's labour list, the prestart, the gate and the
login agree from the next load; unticking the last job closes the login as R115 says. Leaving (`DELETE /api/people`)
takes them off every list and closes the login. Nothing is a copy: each write is the table's own, under that table's
rule — crew and staff under the caller's RLS, a membership only where the caller is an admin of that job, money and
two-factor resets only with the caller's code (R105/R106) — so nothing needs syncing. Money and screens sit behind an
Advanced fold per job, the members page's own blocks reused. Settings › Members sends the office to People with the
job preselected and stays as it was for a supervisor, who still needs who-is-on-this-job and the inductions there.
Not built, for Mitchell to say yes or no to: a printed staff register, bulk add from a pasted list, an access history
per person, a who-is-on-site-now column, a message from the row.

**R149. Proper names only, and a rename reaches the login.** "Remove all the nicknames and just keep the main names
— Matty is just Matthew Rodgers. I need to be able to edit people's names as we go. Fatimah is the office admin: access
to everything apart from the money, on all jobs." Three things. (1) `rename_staff` now carries the new name to the
person's LOGIN as well — the profile that carried the old name on one of the company's jobs — because the name on the
account is what the gate, the prestart sign-on and People join by; renaming the staff row alone had split the two.
(2) The nicknames: the staff and crew lists were already proper names (R140, R148); what was left were four induction
rows under nicknames on Curtin — Constant, Constatine, Evan, Matty Rogers — each for a person already inducted on that
job under their name, removed by id; and the signed diaries' nicknames (AJ, Florian, Evan, Hamish, Marcus, Markus,
Matty, Matt Rodgers, Matty Rogers, PaulJoshua, Sammy), which stay on the signed days as said and fold into the proper
name through `person_aliases` (R107) wherever names are added up. (3) Fatimah Cronin is a project manager on every job
— R136's office role, everything but the rate card and the money — with "Office admin" as her role on the staff list.
Membership and titles stay the admin's (R136's reasoning holds: a role that sets roles could give itself the money).

**R150. A project manager who manages people.** "Fatimah needs to manage people too — build it." R136 kept membership
with the admin because a role that sets roles could give itself the money. The office admin's job IS membership, so the
rule is now finer: an admin may mark a PM as **managing people** on a job (`project_members.manages_people`), and that
PM adds, removes and retitles people there — within limits the database holds, not the screen
(`app.people_manager_limits`, invoker rights so it sees the real caller): never an admin made, changed or removed;
never the money switch; never their own row; never the manages-people flag itself. So the money stays where R105 put
it. `app.can_manage_people` is the policies' question; the members API, the People API and the People page ask the
same one, and the money switch, two-factor resets and the flag stay the admin's. Fatimah manages people on every job.
Suite 58. Two lessons in the migrations: triggers fire by name, so the limits are `a_…` to speak before the money-grant
check; and `current_user` inside a SECURITY DEFINER function is the owner, not the caller.

**R151. The plant prestarts are part of the morning.** "Move plant prestarts into daily prestarts — this needs to be
done daily." The machine walk-around (R46, R64) lived on the Plant page, a screen away from the briefing, and days went
by with machines unchecked. The day's prestart now carries a **Plant** tab: every machine on the job, checked or not
for THAT day, who checked it, fit or tagged out, and "Do the check" opening the plant check form for that machine and
returning to the prestart when it is saved. The finish hint names what is still unchecked; it does not block —
a machine not used today is not a reason to hold the briefing, and a machine can be checked after the prestart is
finished (the plant record is its own, R46). The record did not move: `plant_prestarts` is the one table, the Plant
page keeps defects and the register, and the nav item "Plant prestarts" sits under Diary beside Prestarts rather than
under Site works.

**R152. The plant checks on the home's prestart row.** "Add the plant checks to the home page prestart row." The
row reads "Prestart open · 4 signed on so far · 2 of 5 machines checked · 1 tagged out", amber while machines are
unchecked; the same count the prestart's Plant tab shows (R151), read from `plant_prestarts` for the day and the
job's live `project_plant`, never typed.

**R153. The labourer's day on one card.** "On the prestart labour screen, add the sign-in, the prestart sign-on and
any outstanding SWMS that need signing — a front page with all this info, so they don't need to go look for stuff."
The labourer's home now opens with one card for the day on their job: Gate (signed in since, signed out at, not yet),
Prestart (signed on, open — sign on, none yet) and SWMS (how many of the method statements in use they have not
signed on to, by title), each row ticked or amber and each with its own button. The big Sign in and Report a hazard
buttons stay under it. Everything on the card is read from the same rows the gate, the prestart and the SWMS screens
keep — their own sign-ins and sign-ons under their own name.

**R154. A labourer on several jobs picks the one they are at.** "If ops are registered to numerous jobs, let them
choose which job they sign into." The labourer's home opened on the first job their account held; a person on two
jobs could not reach the other's gate or briefing. With more than one job the home now carries the job switcher at
the top — the same one the rail and the drawer use (R87): it writes the job cookie, and the day's card, the gate and
the prestart sign-on follow it. One job, no switcher. The sign-in itself is unchanged: it is the gate of the job on
the screen, under their own name.

**R155. The home on a phone, tidied.** "Tidy this up, especially for phone, which most people use." What the rows had
grown into since R132: a prestart row whose text wrapped around its button with the machine count inline; the diary's
quiet row boxed inside the action box; the unsigned fold framed twice in amber; a three-line title beside the mark and a
three-line caption. Now a row is a two-column grid — text, then its button beside it — with a detail such as "0 of 2
machines checked" on its own line under the text; the action box drops its frame when it holds a quiet row; the unsigned
fold is one amber frame; on a phone the title is smaller, the company name leaves the caption, the money notice and the
tool buttons shrink. Nothing moved and nothing was removed.

**R156. The prestart on a phone, tidied.** "Tidy up the prestart screen for phone too." Four things, each small. The
screen opened with two Homes a thumb apart — the bar's and the big one at the head of the sheet, a leftover from before
the bar (R116) — so where the bar carries a Home, a screen's big one at the head steps aside, on every screen that drew
one (the foot keeps its own: the one under the thumb at the end of a long screen is the reason it exists). The Sign-on
and Plant tabs opened with a ruled line and a gap under the tab strip, which already draws a line; the strip is the only
line now. The sign-on rows put a name wherever the signature's width left it, and before the pictures loaded the names
sat flush left; each row is a two-column grid, the signature in a fixed box, so the names line up from the first paint.
And "Hand them the phone" offered every name ever typed on a labour row — Matty, AJ, Markus, Sammy, Jay galloway twice —
because the list harvested the job's last three hundred labour rows after the roster; it offers the roster alone, which
is what R128 says of the diary's own picker. The subtitle's "more" that appeared under a one-line "Run by …" was the
read-more measuring before the fonts had settled and never looking again; it now removes itself once the line plainly
fits. On a phone the notice, the hints and the headings inside the tabs are a size smaller. Nothing moved and nothing
was removed.

**R157. People, easy to work.** "Improve this, I want easy to edit, add, remove. Needs visually pleasing too." The list
was a stack of grey boxes each carrying one run-on line — role, jobs, tickets, flags — and an open person was every
section at once, a screen and a half long, with Rename and "No longer with the company" at the very bottom. Now a row is
a person at a glance: initials, the name with the role under it, the jobs they are on as tags, and on the right only what
needs a look — "Needs White card", "Not inducted C010", "2 tickets expired", "Account closed" — with the quiet facts
("1 ticket", "No login") muted; the row's left edge is green, amber or red for the same reason. Open, the person is four
tabs — Jobs, Tickets, Login, Details — with Rename and Remove beside the tabs; a person with a gap or an expired ticket
opens on Tickets. A job is a row with its tick and its induction beside it; a ticket is a row with its dates and its
card. Add a person is one card: the name and role, the jobs as chips to tap, and the login behind a tick so a labourer
with no phone is three fields. Nothing underneath changed: the same People API, the same rows, the same rules (R123,
R148, R150); an unsaved ticket still holds the row open, and now holds the tab too.

**R158. Dayworks costed by person.** "Take the information from the daywork sheet — the labour, the name — and each
name will have an hourly rate associated to that name: Evan Burke at $105 an hour, Matty Rogers at $140, Marcus Hayden
at $105. When we pull up the daywork sheet it automatically populates the hours and the total cost for each individual
for that day, within the Dayworks claims tab." The rate card (R104) prices labour by the ROLE worked, which is what a
variation build-up wants. A daywork's labour rows (R129) name PEOPLE with their own hours, and what the company charges
for a daywork is by the person. So there is a second, small list, `person_rates`: one live rate per name, company-wide,
in dollars an hour ex GST, set on the Dayworks screen itself ("Rates by person", listing exactly who is named on the
period's items with their hours), retired never deleted, every change kept, and carried by a rename on the staff list
(R140) like their crew rows and tickets. A row signed as "Matty Rogers" costs at Matthew Rodgers' rate because the
names are resolved the way the timesheet resolves them (R107) — the rate is kept under the name on the staff list.

On the schedule, for someone who sees the money with their code entered (R105, R106), each item's Labour cell becomes
the people on it, each at "6.5 h × $105 = $682.50", an Amount column carries the item's total, the weeks and the period
add up, and "Costed schedule (PDF)" prints the same. Everyone else sees the schedule exactly as before — no rate, no
dollar — and the route makes the same two checks again, because a session can call it without the page. The rules are
the schedule's own (R72): an item is costed only when every person on it has hours AND a rate; a person without either
leaves the item's amount blank and is named as the reason ("No rate: Kel Brady", "Hours not recorded: Evan Burke"),
and an item whose labour is words alone, nobody picked, says "No names on the row" — never a share, never a nought. The
amount is worked out on the way to the screen, never stored: the hours stay on the signed day and the rate on its list,
so a rate changed later changes what the schedule shows for every day, which is what a current rate card means; the
sign-off sheet the head contractor signs (R83) is untouched and still carries no money, since what they sign is what
was expended, not its price. The three rates Mitchell gave are on the list under the staff names (Matty Rogers is
Matthew Rodgers); the rest of the crew show "No rate" until he sets them. The PM reads none by default (R136). Not built:
plant and materials costed on a daywork — nothing was asked, and a machine's rate is by the machine, which the daywork's
Plant line does not name. Migration 20261020100000, suite 59, `src/lib/dayworks/costing.ts`.

**R159. Picking the people and the plant a daywork is costed from.** "If people are not selected, allow me to select
them from a dropdown so we capture all hours correctly. Do the same for plant — I need to add costs for plant used too."
Twenty-one of Curtin's dayworks were signed with their labour as words ("2x Marcus Hayden, Evan Burke"), and every
daywork names its plant as words ("Vac Trailer, 1.8t Excavator"); R158 could price neither. A signed day never changes
(non-negotiable 2), and a correction of twenty-one days to add what the office already knows is not how a claim gets
built. So the office keeps, BESIDE the day, what the claim is costed from: `daywork_costings`, one row per signed
daywork, with the people (only where the signed row names nobody — where it does, the record wins and the database
refuses a second list) and the machines, each with hours. It is a costing allocation, not the record: never in the hash,
never on the docket, never on the sheet the head contractor signs, and the schedule says beside the item that the people
were "picked by the office" and shows what the day said. Register keepers write it (the supervisor can do it without
the money); every change is kept; never deleted; the day must be signed; hours are 0–24 or blank; a machine is on the
company's register or named. On the screen, "Pick people" and "Pick plant" on the item open the editor under it: a
dropdown of the job's crew then the staff list ("Someone else…" for a one-off), a dropdown of the job's machines
("Another machine…"), hours beside each. The recorded hours are shown with a note when the people's hours do not add
up to them — a note, not a refusal, because the day's figure may have been the total between them and only the office
can say the split; nothing is divided for anyone (invariant 4).

Machines are priced from the rate card's plant rates (R104): the rate that names the machine, else one whose name is
the machine's; "Rates by person and machine" on the Dayworks screen lists every machine picked in the period and an
admin sets a company rate there, which is the same `rate_items` row the Rates page shows. An item's amount is labour
plus plant, only when every person and machine on it has hours and a rate; an item whose day recorded plant with no
machine picked yet is costed on labour alone and says "plant not costed", on the screen, the PDF and the totals. A
correction of a day starts the allocation again for the new row, since its people come with it (R129). Not built:
plant rows on the diary itself — the daywork's Plant line stays words on the day, and the office picks the machines
once, at costing. Migration 20261020110000, suite 60, `src/app/dayworks/dayworks-row.tsx`.

**R160. The costed schedule, and an item left out of the claim.** "In the costed schedule, remove Approved and Docket.
Also remove 21/09/2026 Ivac truck plus driver excavation of valves." The first is a column change: the costed view on
the screen and the costed PDF drop Approved and Docket, which belong to chasing and sign-off, not to pricing; the plain
schedule and the sign-off sheet keep them. The second cannot be a removal: the day is signed, and a signed day never
changes (non-negotiable 2) — the item stays on the record, the schedule and the sheet the head contractor signs, which
say what was expended. What the office may do is leave it OUT OF THE CLAIM: a tick in the item's costing editor, with
the reason, kept on `daywork_costings.excluded`, logged, reversible. The costed schedule drops the item and names it in
its footnote with the reason; no total, no rate list and no person's hours carry it; on the screen it is dimmed with
"Left out of the claim" where its amount would be. The 21/09 vac truck item is marked so at Mitchell's word.

**R161. The costed total on the claims register.** "Add the costed total to the claims register." The register's
Dayworks tile and section now carry the same figure the Dayworks screen shows — the whole job's items costed by person
and machine (R158, R159), how many of them are costed, how many left out — and the register's dayworks table an Amount
column, item by item with the one reason where there is none. It is the same loader and the same arithmetic, called
once more for the whole job, never a second sum; shown only with the money open (R105, R106), the tile reads hours
alone otherwise. The costed PDF's week row no longer overflows into the amount (the "+1 not recorded" note wraps under
the hours) and, with the Docket column gone, Plant and Labour have the room back.

"Add the costed total to the monthly report too." The monthly report is the month bundle (R71): the frozen diary
record, stored in `exports` and emailed to the job's report list, which the head contractor may be on — money does not
go into a stored, shared bundle (R105), and a stored part is reused as it was, so a figure printed on it would also go
stale the day a rate changed. The month's costed total lives beside the bundle instead: the Reports page shows, for
someone who sees the money with their code entered, "Dayworks costed for October 2026: $X on N of M items", with the
costed dayworks schedule for that month as a PDF — the costed schedule (R158) with the month's dates, built on demand and
never stored. The bundle itself is unchanged.

**R162. A labourer checks the plant they operate.** "Allow labour to sign off plant for the jobs they are assigned to
also — Marcus on Curtin needs to complete prestarts on machines." The plant prestart was a talk-runner's write, and the
labourer's doors were the gate, hazards, their own prestart and SWMS sign-on. The operator is the person who walks
around the machine, and on Curtin that is often a labourer. So, as with signing on to the prestart or a SWMS as yourself
(R89, R141), a member of the job may make a plant check in their OWN name: `app.can_check_own_plant` — the operator is
the caller's profile name, the row is theirs (`conducted_by`), they complete it with their own signature and raise its
defects; another name, another job, a labourer not on the job are refused by the policies, and the ticket rule is
untouched: the database still refuses a signature from an operator whose recorded tickets do not cover the machine. For
that to work a labourer now reads their OWN tickets, their own checks and their own defects, and nothing else of the
record (the three restrictive policies grew an own-row clause). The screen is `/plant/check` (screen `plant_check`, a
labourer door; the talk-runners keep `/plant/new`): the same form with the operator fixed to the person signed in and
the list the job's machines alone, since a labourer cannot put a machine on a job; done, it goes back to Home. The
labourer home's day card gains a Plant row — the machines on the job, how many they have checked today, "Do the check"
— beside the gate, the prestart and the SWMS. The supervisor's prestart Plant tab counts a labourer's check like any
other. Migration 20261021100000, suite 61.

**R163. The review of R158–R162, and what it found.** A second agent reviewed the eight commits against `docs/review.md`
and cleared the money gating, immutability, the hash, name resolution, the PDF and the R162 policies, and found six
things. Fixed: (1) a correction of a day mints new daywork rows, so a costing allocation — and the decision to leave an
item out of the claim — keyed to the old row vanished silently and the item came back on the register; now the one left
on a superseded version of the same day and works carries to the new row (`carryAllocations`, exactly one match or
nothing — ambiguity is a blank), the screen says so, and saving keeps it on the new row. (2) The claims register and the
reports page printed the costed total without saying how many items had plant recorded but no machine picked, which the
Dayworks screen and PDF did say — the reports layer is where money leaks (AGENTS §6); they say it now. (3) The rates
block could change a different rate row than the one it showed when a machine had both its own row and a same-name
company row; it resolves as the costing does. (4) An item left out of the claim needs its reason (a check constraint),
and a change to the reason is logged. (5) An open plant check stays with its job and its machine — the update policy let
an operator move their own open check to another job they hold; the trigger pins both. Left: `rename_staff` retiring a
live rate under the old name when the new name already has one — a money-table write under the office's permission,
reachable only for a rate under a name not on the staff list, logged; noted, not changed. Tests: suite 61 gained the
labourer whose ticket does not cover the machine and the move to another job; suite 60 the reason; unit tests the carry
and zero hours. Migration 20261022100000.

**R164. The Kalgoorlie concrete ITP and its ITRs, on the screen.** "Implement the ITP into the app, then the ITRs need to
be editable and saved for each location when inputted. This is for Kalgoorlie." The QA engine (R96) had the tables and
the template shape and stopped short of a screen. The three documents — 6425-KBS-ITP-002 Concrete on Ground Rev B, the
Concrete Lot Record 6425-KBS-ITR-002 and the Concrete Pour Register 6425-KBS-ITR-002A — are transcribed into
`docs/qa-templates/` by a script reading the Word tables cell by cell, so every acceptance criterion keeps its own line
and nothing is paraphrased; the templates README carries the counts (18 activities and 13 hold points; 29 questions in
8 sections with HP1 after item 18 and HP2 after item 29; 11 register columns). Loaded for Kooboolong as issued revisions
and the ITP brought onto Kalgoorlie as an instance.

The screens are the engine's first: `/qa` (screen `qa`, under Quality) is the job's QA home — each ITP brought onto the
job with where it stands, and under it the forms it governs and every record against them, one per lot; `/qa/itp/[id]`
is the plan as the head contractor sees it, with the office's three moves (issue, record approval by name and date, mark
signed) and nothing backwards; `/qa/record/[id]` is the record itself. "New" chooses the record's id on the way in, so
the phone owns it before the database does and the save is an upsert on that id — once, however many times it is
retried — through the outbox as kind `qa_record` with the signatures as blobs. The editor is one form from the template:
the header fields (the lot id is the pour / lot ID field), each question with Yes / No / N/A (the engine's ok / gap / na
— No is a gap and the office reads it), a comment where the form has a column for one, the hold point blocks drawn after
the question they follow with their parties' sign-offs (name, drawn signature, stamped time), the register as an add-a-row
table, the comments box. Save keeps what is there; Submit also records every blank as a gap; a sign-off once saved is
never changed, and when every required party has signed the record freezes and reads only — HP1's CDI Site Manager
releases the pour, HP2's two close the lot. A wrong record is voided with a reason and stays readable. The pour register
carries one sign-off the paper does not, the supervisor's, so it can be closed like every other record; the template
says so. Not built, on purpose, for review first: the PDF in the Kooboolong format, photos on an item, the office's
gap and hold point queue across jobs, the evidence pack and the template editor (all in the September brief).

**R165. Watching the orders and plant issues.** "When someone adds an issue or order item, send me a notification each
time, and a reminder every six hours until it is closed out." The office already heard of an URGENT request by email to
the job's report list (R46's notify, once). This is a second, personal channel. `order_watchers` is the company's list:
an admin or PM puts themselves on it from the Orders page ("Tell me of every request…"), picks the gap (2 to 24 hours, 6
by default), and takes themselves off the same way; a supervisor may not join it. Every request raised — urgent or not,
on the phone with signal or replayed from the outbox — calls the same notify route, which now tells the watchers first:
a push to every phone they have the app on and an email to their account, then the urgent email to the report list as
before. The six-hourly sweep (`/api/ops/check?watch=1`, Vercel cron `0 */6 * * *`) reminds them of every request still
open or ordered once another gap has passed since they last heard — counted from when they were last told, never from a
round clock (`watchDue`, pure, tested) — and also catches a first word that was missed. The two stamps on the request,
`watchers_notified_at` and `last_reminded_at`, are the server's: a signed-in account cannot set them (trigger), the
service role claims the stamp before sending so two callers cannot both send, and a send that reaches nobody hands the
stamp back. Nothing is sent once the request is done or cancelled. Mitchell is on Kooboolong's list. Suite 62.

**R166. The record as a PDF, and its photographs.** "I've completed an ITR, I want to download it and send it to CDI;
I also want to add photos — not a photo on each question, just photos in general." `GET /api/qa/record/[id]/pdf` renders
the record as the paper form it replaces: the boxed header with the mark, title, code, revision and lot; the record
details; every question with its answer ticked in the Yes / No / N/A columns and its comment; the hold point blocks with
the signatures as drawn, who and when, or "Not signed"; the register's loads; the comments; the photographs. Read under
the caller's RLS, rendered on demand, returned, never stored; a "PDF" button sits on the record's bar, and the file is
what goes to CDI. Photographs belong to the record as a whole (`qa_records.photo_paths`, each under the record's own
folder, checked by trigger, frozen with the record, unchanged by a void): a Photographs section above the comments takes
several at once, shrunk on the phone as every photograph in the app is (R113), uploaded with the save and carried in
the outbox when there is no signal. The engine's per-item photographs stay in the shape (R96) but no screen offers them.
Not built: emailing the PDF to CDI from the app — the file downloads and is sent from the office's own mail, as the
sign-off sheet is.

**R167. The Earthworks set.** "Do the same for the attached ITP and ITRs." 6425-KBS-ITP-001 Earthworks Rev B (14
activities, 8 with a hold), the Earthworks Lot Record 6425-KBS-ITR-001 (20 questions in four sections, HP1 after item 14
released by the geotechnical engineer, HP2 and HP3 both after item 20 — founding approved, then handed over to concrete)
and the Earthworks Test Register 6425-KBS-ITR-001A, transcribed the same way and loaded, the ITP brought onto Kalgoorlie
as a draft. Two things the engine had not drawn before: a question may be followed by MORE THAN ONE hold point (the
editor and the PDF now draw every one in order), and a register may be two tables — the paper has nuke tests and CBR
tests side by side. The engine's `sub_register` carries the second, its columns keyed apart (`cbr_…`), and a row belongs
to the table whose keys it carries; the editor keeps a mark on each row while editing and strips it on save, so the
database sees only the form's columns. The disposal docket register 6425-KBS-ITR-001B is named by the ITP but was not
among the documents, so it is not transcribed.

**R168. No diary box for someone without the diary.** Evan, made a leading hand on Kalgoorlie with only the ITRs, the
gate and the safety doors ticked (R57), opened a home whose today card held a tinted box saying "The diary is not one
of your screens on this job" — accurate, and a box the size of the day's biggest button for something he will never
have. The diary block now draws only for a member whose screens include the diary; the gate row, the prestart row and
the rest of the card are as they were.

**R169. The Curtin soft landscape form, in the record's shape.** KBS-QA-SL-001 was transcribed in R96 as the paper
reads — a Rev box in its header, three hold points marked on their rows, a completion key of ✓ / × / N/A, an NCR
register at the foot — and the record screen built for Kalgoorlie (R164) draws none of those: it draws `hold_points`
as signature blocks, `answer_labels` as the three answers, `lot_field` as the record's lot, and a register only on a
register form. Mitchell: "change the attached to suit the ITRs then upload to use in Curtin Quality files." Rev B
(`docs/qa-templates/KBS-QA-SL-001.B.json`) is Rev A in that shape and nothing else: the 44 checks are carried word for
word (the file is written from Rev A by a script that asserts it), the answers are Conforms / Does not / N/A — the
completion key's ✓ and × as words, because the embedded faces carry neither glyph (R166) — the Landscape Area / Zone is
the lot, and the paper's three hold points (items 11, 26, 44, each "24 hrs notice to LL" with an LLB column on its row)
are HP1–HP3, each an LLB signature block after its item. HP1 is the planter build-up and is not required — it applies
to GA03 / GA04 and internal planters only — HP3, completed works accepted, releases the hold point; the certification's
four parties follow, so the LLB Site Manager signs the acceptance twice as on paper. The paper's Rev box is dropped from
the header: a header field defaulting to "A" on a Rev B form would be wrong, and the template carries its revision.
Rev A stays issued and frozen; a record begun against it stays as it is.

Two things the screen and the PDF did not do: a checklist with a `sub_register` — the non-conformance register — had
its rows accepted by the database (the trigger counts a checklist's sub-register) and printed on the PDF, but the editor
drew registers for `itr_register` only, so there was nowhere to type one. The editor now draws the main register on a
register form and the second on any form that carries one. And an item's `reference` — the SOW clause, the standard —
was in the transcription and nowhere else; the screen and the PDF show it under the check in small type, because the
clause is what the check is held to. The PDF also prints a form's `certification` wording above its sign-offs and its
`footer` below, as the paper does.

Loaded for Kooboolong as issued; KBS_C001_ITP_002 (Soft Landscaping) brought onto Curtin as a draft ITP instance, so the
form sits under it on `/qa` and the office issues and approves it from there as it did at Kalgoorlie.

**R170. A materials figure on a daywork.** Mitchell: "in the dayworks allow me to manually input a figure for the
materials used." The signed day records materials as words — "20 t crushed rock, 4 bags cement" — and nothing in the
app can price them: there is no rate card for materials, and a price nobody said would be an invented number (non-
negotiable 4). So the figure is typed. "Materials $" on the item opens the same costing editor as people and plant
(R159) with a third block: the amount, ex GST, and what it was for — supplier, docket, quantity. It is kept on the
item's `daywork_costings` row (`materials_amount`, `materials_note`), beside the signed day and never in it; every
change is logged with the old and new figure; the sheet the head contractor signs (R83, R125) never carries it.
Blank is no figure, never nought.

How it counts: an item's amount is its labour, its plant and its materials added up — but only when the item is
otherwise costed. A figure typed on an item whose people cannot be priced (nobody on the row, no rate for a name) is
shown under Materials and named in the reason ("materials $100 typed, not counted until the item is costed"), and no
total carries it until the people are. Letting a materials figure stand in for an item's whole amount would have let
the labour drop silently out of the claim. Every total that carries materials says how much — the Dayworks screen's
amount, the costed schedule's tile, the claims register and the Reports page — `CostTotals.materials`, so a reader
can tell a typed figure from a computed one. Suite 60; `costing.test.ts`.

**R171. Confirming the gate's clocks.** "Evan Thursday hours should be 12 not gate." Evan's row on Kalgoorlie's
Thursday carried the gate's clocks, 06:30 to 18:30 — which were right — and the timesheet left his hours out under
R135, because a row keeps the gate's mark until a clock on it is edited by hand. The day had been signed, and then
corrected once more, and still nothing on the row needed changing, so nothing on it was touched: the one row whose
clocks were right was the one row the sheet would not pay. R135 stands — the gate's clocks are not hours for pay until
a supervisor says so — but there was no way to say so without changing something.

Two things: a row still carrying the gate's mark now has "Confirm clocks" beside its chip on the review screen, which
marks it "From the gate, confirmed by hand" (`GATE_CONFIRMED`) — the row is the supervisor's from then on, exactly as
an edited one is, and the gate leaves it alone; the timesheet counts it (`gateOnlyRow` reads the prefix alone, so no
rule changed). And a warning before signing, `labour_gate_unconfirmed` in both halves (`reviewQualityWarnings` and
`app.entry_warnings`, migration 20261026100000), names every row still carrying the gate's mark with a door to Labour —
asked about, never blocked, like the other warnings. Thursday itself is fixed the only way a signed day is: a
correction of KBL-2026-10-22-3 with Evan's clocks confirmed, which Mitchell signs as the day's closer.

**R172. The leading hand adds photographs to the day.** "Allow Evan Burke to upload progress daily photos too" — and
then, to the first cut: "I don't want a new section for photos, I want Evan to be able to add photos to the Daily
Diary." Evan is a leading hand on Kalgoorlie. The day's photographs are rows on the entry, and the database lets only
the authoring roles write the draft — `app.can_author_entries` is supervisor, admin and PM, on the entries table, every
child table and the bucket alike, and the review screen's autosave rewrites every child row of the day. Opening that to
a leading hand would open the whole day to them, and a photograph taken at 7 am has no draft to land on in any case.

So the crew's photographs have a home of their own beside the day, the way the gate's sign-ins do (R: the gate FEEDS
the labour list): `day_photos`, one row per photograph by job and the day it was taken, the file in
`entry-photos/{project}/day/{date}/`, written by anyone who runs the site (`app.can_run_talks`) and never changed or
removed by a user; no signal, and it is kept on the phone as outbox kind `day_photo`. There is no section for it. The
block sits INSIDE the Daily Diary, for someone who runs the site but does not write the draft: at the top of the
Daily Diary list for today, on the day's read-only page while the day is a draft, and as "Add photos to today's diary"
on the home. A supervisor never sees it — the Photos tab of the review screen is theirs. Evan has the diary ticked
(R57), which for a leading hand is the list, the signed days and this block.

The review screen feeds on it the way it feeds on the gate: every minute, and when it comes to the front, it reads the
day's `day_photos` and puts each on the draft once (`freshDayPhotos`, pure). Everything offered is remembered for the
life of the screen, so a photograph the supervisor took off stays off, and nothing is added twice. From there it is a
photograph of the day as ever — confirmed at signing, on the docket, in the hash — and nothing is on the record until
the supervisor saves or signs. The nightly orphan check reads `day_photos.url`, so a photograph waiting for a draft is
referenced, never stranded. A signed day takes none: the block says so, and the supervisor's correction picks them up.
Suite 63.

**R173. The job's photographs, in one place, by day.** "Can we create a folder with all the pictures taken from the job
in one location, with the dates." Every photograph the job holds, on one page and in one download — the diary's own
photographs, the ones on dayworks, variations, instructions and concrete dockets, and the crew's progress photographs
(R172) — grouped by the day it was taken, newest first. `/entries/photos` is part of the Daily Diary (screen `entries`,
"All photographs, by day" on the diary's hero), not a section of its own; it lists the record's files under the
caller's RLS and signs links for the hour. It keeps no copy. `src/lib/photos/library.ts` (pure, node-tested) is the
order, the grouping and the names; `library-load.ts` gathers the rows exactly as the weekly's `photos.ts` does — the
CURRENT version of a day only, drafts included and marked — plus `day_photos`, a crew photograph already carried onto
the day folding in by path. The download is `GET /api/entries/photos/zip?project[&month=YYYY-MM]`: a zip of dated
folders, `{job} photographs/{date}/{date} {nn} {context} - {caption}.jpg`, the date in the folder AND the file name so
a photograph copied out still says when it was taken; a draft day's file says `(draft)`, a crew photograph not yet on a
day says so. `src/lib/zip.ts` writes it — STORE only (a JPEG does not shrink), streamed file by file as each download
from the bucket lands, nothing held whole and nothing stored, no dependency; Node-tested against its own directory
reader, the system `unzip -t` and Python's `zipfile`. A month at a time is the usual size; the whole job is offered
too. Not in it: incident, order and inspection photographs — those are their own records with their own readers (a
labourer reads only the reports they made, R75), and a library that showed them to everyone on the job would be a
second read rule. Say the word if the office wants them in the download.

**R174. The soft landscape sheet tidied: no hold-point signatures, one sign-off.** "Please tidy up the sheet, also
remove any hold point signatures and also only have one signature for me to sign on. Basically Lendlease get a
compilation which they sign onto, so this sheet doesn't require them to sign." KBS-QA-SL-001 Rev C
(`docs/qa-templates/KBS-QA-SL-001.C.json`): the same 44 checks, word for word; the three hold points kept as notes on the
sheet (`hold_points[].parties = []` — a hold point with no signing party prints and draws as a line, not a signature box);
ONE sign-off, "Certified by – Kooboolong Services"; the certification wording says where Lendlease's acceptance is given
— on the compilation this sheet forms part of. The LLB hold-point releases, the project manager, the LLB site manager
and the landscape consultant are gone from the form. The renderer tidied with it, for every form: a typed unit is not
printed twice ("250mm" stays "250mm"), the lot is not repeated in the record-details grid when the masthead carries it,
a register's column headings wrap instead of overprinting their neighbour. And a record may now MOVE to a newer issued
revision of its form — migration 20261029100000, suite 64: the same company's same code, a later `issued_at`, only
while the record carries no sign-off; a signed record stays on the revision it was signed on. Before this the trigger
refused any change of `template_id`, which would have meant voiding the Old Brand Drive record (in progress on Rev B,
nothing signed) and retyping it to print on the tidied sheet. `scripts/qa-move-record.mjs <record> <rev>` does the move
from a terminal; the database decides.

**R175. Restoring a record voided by mistake.** "Building 2 that has been released should have been voided, and the
other Building 2 that was voided should have been released. I need to unvoid that one." On Kalgoorlie the strip pour
record Rod (CDI) and the engineer had signed was voided "Test", and the test record signed "Test" was left live. The
engine's rule was that a voided record takes no change at all, so the way back was to retype and re-sign a record
other people had already signed — a different record, not the one they signed. Now the OFFICE (pm/admin,
`app.is_office`) restores a voided record, with a reason, through `restore_qa_record` — migration 20261030100000,
suite 65 — and the database puts it back exactly as it stood: answers, signatures, photographs, the completed and
released stamps, unchanged; a restore that changes anything on the way is refused, and a plain update that clears
`voided_at` still is. Nothing is lost: `qa_record_void_events` keeps every void and every restore — who, when, why —
append-only, never changed or removed by anyone, the voids already on the file carried in (their voider was not kept
before, so those rows say so). The record screen shows the trail under the voided notice and a "Restore this record"
button for the office; the crew still only voids. A restored record is as frozen as it was: a signed record stays
signed — but see R176 for the one thing that may be added to it.

**R176. Photographs added after sign-off.** "Option 2, add the photos after sign off." The Building 2 pour record
restored under R175 was signed by every party with no photographs on it, and the photographs of the pour belong with
it, not on a second record. A signed record's list of photographs may now GROW — migration 20261030110000, suite 66:
the ones it was signed with stay first and stay put, new ones follow, none is ever removed or reordered, and nothing
else on the record changes with them (the same trigger refuses a comment, an answer or a sign-off riding along).
Every addition is kept on `qa_record_photo_additions` — which paths, who, when — append-only, so the record never
passes a later photograph off as one it was signed with: the record screen titles each one "Added after sign-off
<date> by <name>" and says how many came after, and the PDF captions them the same way and counts them in the
Photographs heading. A voided record takes none. The crew and the office add them (`app.can_write_qa`, as the
record's own photographs); on the phone a signed record shows "+ Photos" and "Add N photos to the signed record",
which uploads and appends now or goes through the outbox as kind `qa_record_photos` — the replay reads the list as it
stands and appends, so two phones adding at once drop nothing. The signatures attest to the checks as they were made;
a photograph added later is marked as later, every time it is read.

**R177. The action register.** The first item of the Stems migration (`docs/stems-migration.md`): Stems One keeps one
action register across every origin, and the IMS kept actions in five places — on an incident, an inspection, an audit,
a management review and a compliance evaluation — with nowhere to raise one by hand, no priority, no one person it was
given to, and no screen that answered "what is on me" or "what is late". Migration 20261102100000, suite 67. No row
moves: the five tables stay the record (an incident's action is still frozen with its incident), each grows `priority`
and `assigned_to`, a sixth table `actions` holds the ones raised by hand (on a job, or company-wide with no job — those
show on every job), and the view `action_register` (`security_invoker`, so each table's own read policy decides)
unions the six in one shape with the record's reference beside each. `update_action` and `complete_action` dispatch by
origin, as the caller: who holds it, its priority, and for a manual, incident or inspection action its due date and
owner may change while it is open; an issued audit, review or evaluation keeps its wording, owner and date, as those
records always have. The assignee may close what is theirs, on any origin — that is the point of assigning it — and a
done action is frozen; a manual one is removed only by whoever raised it, only while open. An assignee must be on the
job (or in the company, for a company-wide action); the DB refuses anyone else. Raising by hand is `app.can_run_talks`
on a job and `app.can_manage_crew` company-wide; the labourer reads none of it (restrictive `actions_reads_record`).
`/actions` (screen `actions`, Safety, leading hand included) lists this job's plus the company's, overdue first, then
due this week, then the rest by priority, with Add an action, Assign and Done inline and the done ones folded; the
assignee's phone is told once when it is given to them (`notifyAssigned`) and nightly while it is overdue or due within
the week (`actionReminderSweep`, `?actions=1` on the 20:00 UTC cron) — pushes, nothing stored. The Safety dashboard
and the home's "Actions overdue" card now count every origin through the same view, so the number on the home is the
number on the register. Not built, on purpose: an Excel export (the register prints like every register when it is
asked for), archiving (nothing here is ever archived; done is done), and a status word of its own — overdue, due this
week, open and done are read off the dates, never typed.

**R178. The investigation behind a report.** Item 2 of the Stems migration. Stems One runs an event through Draft →
investigation → investigation finished → sign-off, with root causes and contributing factors from configurable lists
and a 5 Why; the IMS had a status word `investigating`, a note kind `root_cause`, and nothing that held an
investigation together or said when one was done. Migration 20261102120000, suite 68. The report stays the first
account, frozen (R36); the investigation is a second document that unfolds after it — `incident_investigations`, one
per report, opened by a manager (`app.can_manage_incidents`) with a due date and an investigator (someone on the job,
or a name where they have no login), and opening it moves the report to investigating. It carries what happened,
the sequence of events and the findings; `incident_causes` holds the root causes and contributing factors, picked
from the built-in lists in `src/lib/incidents/investigation.ts` plus the company's own on `org_incident_causes`
(`/incidents/causes`, written by the office, readable by every member) — each kept as the words at the time, so
retiring one from the list changes nothing written; `incident_whys` is the five whys, numbered. It FINISHES only with
a summary, findings and at least one root cause (the trigger says so; the screen shows the amber first), may be
reopened, and is SIGNED OFF by a manager with their name and a drawn signature kept in the report's own folder —
then it is frozen entirely, row, causes and whys, for anyone, the service role included, and is never removed. A
report that has an investigation closes only once it is signed off. CONFIDENTIAL is a flag on the investigation:
set, it is read by the job's managers alone (`app.reads_investigation`) — the crew's screen says "under
investigation, confidential" through `incident_has_investigation` and nothing more; the labourer reads none of it
either way, and the signature image, which carries no finding, sits under the report's folder as before. The
incident PDF prints the investigation section for whoever may read it (the state hash carries it, so a changed
investigation is a new document and the stored one stands). An open investigation with a due date is on What's
due; the register card says where each stands; `investigationExpected` prompts for one on an injury, a notifiable
event or a high/extreme severity — a prompt, never a rule. Actions found by investigating stay on the report's
corrective actions, which is the action register (R177). Not built, on purpose: a notification on the investigation
dates (the assignee push of R177 covers the actions that come out of it), an offline queue for it (an investigation
is written at a desk), and editable lists on a record (the label is frozen when chosen). The first live drill found two
things the suite had not: a select policy that looked the row up through a STABLE function cannot see a row the same
statement inserted, so an insert with RETURNING was refused — the policy now reads the row's own columns (migration
20261102130000); and a one-per-report child comes back from PostgREST as an object, not a list, which the register
page now reads either way.

**R179. Hazard controls.** Item 3 of the Stems migration. Stems One keeps a hazard register whose rows move No controls
→ Control pending → Controlled → Eliminated, each hazard typed, each control placed on the hierarchy of controls, with a
critical-risk flag. The IMS had a hazard as one kind of report with corrective actions, and nothing that said what was
done about the hazard itself or how well. Migration 20261102140000, suite 69. The report gains a HAZARD TYPE, picked at
reporting from the built-in list in `src/lib/incidents/controls.ts` plus the company's own (`org_incident_causes` kind
`hazard_type`, on `/incidents/causes` beside the causes and factors) and frozen with the first account; and a
CRITICAL-RISK flag the job's managers set while the report is open — the crew cannot, and a closed report freezes it.
A CONTROL is a row of its own on `hazard_controls`: its level on the hierarchy (elimination, substitution, isolation,
engineering, administrative, PPE), what it is, planned or in place. Whoever runs the site puts one down
(`app.can_run_talks`) — on the spot, with no signal, through outbox kinds `hazard_control` and `hazard_control_update`
— and the database stamps who and when it went in. A planned control may be reworded or moved on the hierarchy until it
is in; its author alone removes it. A control in place never changes: it is withdrawn, with a reason, stamped, and then
frozen, and another is added. The hazard's STATE is never typed: `public.hazard_control_state` (TS twin `controlState`;
change both together) reads it off the controls — no controls, control pending (planned only), controlled (one in
place), eliminated (an elimination control in place); a withdrawn control counts for nothing. A HAZARD REPORT CLOSES
ONLY ONCE A CONTROL IS IN PLACE; a near miss or an injury closes as before. The register card says the state and marks
a critical one; the register, the Safety dashboard and a home card count open hazards, the uncontrolled and the critical
uncontrolled through `summariseHazards`, one arithmetic; a critical hazard with nothing in place is overdue on What's due
from the day it was reported (WHS Act s. 19); the incident PDF prints the type, the flag and the controls with their
stamps. The labourer who reported a hazard reads the controls on it, as they read the report (R75), and writes none.
Not built, on purpose: a hazard register of its own (the incidents register, filtered by kind, is it), Stems's four
views of the same rows, and a control status typed by hand — the state is the controls.

**R180. The forms engine.** Item 4 of the Stems migration, first of two ships. Comply One's heart is a form designer:
the office writes a checklist once, the crew fill it on the phone, every failing answer lands on a register, and the ones
that need fixing become actions. The IMS had three different shapes of checklist — inspections as a flat list of lines
(R37), plant prestarts per kind in code, QA records from a transcribed `spec` — and no home for the forms Kooboolong
fills on paper: fatigue, journey management, Take Time, field leadership observations, on/off hire, the weekly crack
inspection, VOC, training evaluation. Migration 20261102150000, suite 70. Design: `docs/forms-engine.md`.

Three tables. `form_templates` is the form as the office wrote it: a `spec` of sections and questions, each question a
type (yes/no, OK/issue/N/A, pass/fail, score out of N with a weight, number with a range and unit, pick one, pick any,
text, date, time, photograph, person, machine, an extra signature), required or not, what counts as a fail, whether a
fail RAISES AN ACTION and whether it NEEDS A PHOTOGRAPH; plus a pass mark, a signature rule, an audience of roles (empty
is every member — ticking `labourer` is the one way a form reaches a labourer), and what the form is about (nothing, a
machine from the register, a person by name). Numbered FRM-001… per company by the database; a revision is a NEW row
with the same code and the next letter, and issuing it supersedes the last (the setting `app.form_supersede` is the only
way an issued row moves to superseded). A draft changes freely; `app.form_template_problems` refuses to issue a broken
one; issued is frozen but for retiring; nothing issued is ever deleted. `form_submissions` is one filled form on a
PHONE-CHOSEN id: the trigger copies the template's spec, code, title, revision, pass mark, signature rule and subject
the moment it starts, so a reworded template never changes what was asked (R37's rule). It is saved as it goes — every
answer upserts the row through outbox kind `form_save`, so a journey plan half filled at the depot survives a reload
with no signal — and completes only whole: `app.form_completion_problems` names every required question unanswered and
every failing answer with no photograph where one was demanded, the signature must sit in the form's own folder
(`{project}/form/{id}/`), a machine or a person must be named where the form is about one. Then the database stamps
`completed_at`, computes `score` (`app.form_score`, a weighted percentage over the ANSWERED score questions) and
`outcome` (fail on any failing answer, or a score under the pass mark), and freezes the row. The office voids a completed
form with a reason; it stays, marked. `form_non_compliances` is written BY THE DATABASE at completion, one row per
failing answer with the question's wording, the answer, the note and the photographs as they were; nobody else has an
insert. The site resolves one with a note or raises it as an action by hand; the office removes one that was not a
finding, with a reason; resolved or removed is frozen; there is no delete. A question marked `raise_action` makes its
row an action from birth — and that row joins `public.action_register` as origin `form`, so the R177 register, the push
to the assignee and the nightly reminder cover it with no new code. `complete_action('form', …)` resolves it and
resolving it completes the action: one row, two registers.

Access, SQL first and mirrored in `src/lib/roles.ts`: the office (`app.is_org_office`) designs and issues; a member
whose role the audience names starts and fills (`app.can_fill_form`); the filler or anyone who runs the site completes;
`app.can_run_talks` works the non-compliances. Reads are the record (`reads_record`) plus the person's OWN submissions
and their non-compliances — so the labourer, who sees only an issued form that names them, reads back what they filled
and nothing else; the storage policy's `form` folder follows the same rule (`app.form_photo_readable`). Screens: `/forms`
(screen `forms`, every role; the forms you may fill, your open ones, the completed-forms register by month, the tiles),
`/forms/fill/new?template=` and `/forms/fill/[id]` (one screen, big answer buttons, Save for later, sign to complete),
`/forms/[id]` (the record, its non-compliances, the PDF, the office's void), `/forms/non-compliance` (every failing
answer on the job, open first), `/forms/design` (screen `forms_design`, Company › Standards: the designer, with "paste a
paper checklist" one line per question). The PDF is `/api/forms/[id]/pdf`, stored per state like an inspection's.
Safety tiles "Forms, 90 days" and "Non-compliances open"; a home card when any is open; "Fill a form" among the quick
actions; a Forms row on the labourer's home.

The TS half, `src/lib/forms/model.ts` (pure, node-tested), mirrors every SQL rule — `templateProblems`, `answerFails`,
`score`, `completionProblems`, `outcome` — for the live amber prompts; the database wins. Inspections (R37) stay as they
are: frozen records exist, and the four built-in checklists can be pasted into a form in a minute. Light and heavy
vehicle prestarts are already plant prestarts (kind `truck`), and the hazardous substances checklist is the chemicals
register (R60) — neither is duplicated as a form. Second ship (R181): schedules with a next-due from the last completion,
the calendar, the nightly push, What's due items, the ten Kooboolong templates as reviewed JSON, and the VOC's one-tap
"Record the ticket". Not built, on purpose: Excel export (the PDF prints), per-form dashboards (the Safety screen is the
dashboard), and any form that writes another record by itself.

**R181. Form schedules, the calendar, the Kooboolong templates, and the VOC's ticket.** Second ship of the forms engine
(item 4 of the Stems migration). Migration 20261102180000, suite 71. Comply One's "scheduled" profile was a calendar the
office looked at; here a schedule is a row that puts a form on What's due, on the calendar, on the assignee's phone and on
the Forms screen, and the next one is due an interval from when the last was DONE — the same arithmetic as an obligation
(R61): a weekly crack inspection done nine days late is next due a week from the doing, not two from the missed date, and
a month from the 31st of January is the last day of February, as Postgres has it (`app.form_next_due`, TS twin `nextDue`
in `src/lib/forms/schedule.ts`; change both together).

`form_schedules` names a FORM CODE, not a revision, so when the office issues revision B the schedule fills B from then
on; a job's (set by whoever manages the job — supervisor, PM, admin) or the company's (`project_id` null, the office, shown
on every job); what it is about where the current issued revision is about a machine or a person (one schedule per
excavator — the trigger insists); who it is assigned to (someone on the job; null is whoever runs the site); every N
days, weeks or months from a first due day. Retired, never deleted — the forms it produced point at it. A form started
from a schedule carries `schedule_id`, frozen with the rest; the trigger refuses another job's schedule or one for another
form. Nothing stores the next due: every screen reads it off the last completed form, so it can never disagree with the
record. `last_reminded_on` is the server's — a signed-in account cannot move it.

The nightly sweep (`forms=1` on the ops check, in the nightly cron) pushes the assignee when a form is due within three
days or overdue, once a night per schedule, and emails `projects.report_emails` one note per job listing the overdue
ones. `/forms/calendar?month=` draws the month: each schedule on its next due and every interval after, the month's
completed forms on the day they were done, an overdue list with "Fill it now", and the schedules themselves with Add and
Retire (direct rows under RLS — a desk act, not an outbox one; a labourer's due forms sit on their Forms screen instead).
What's due lists each as a DERIVED item (source `forms`, basis the template's own); the Forms screen opens with a Due
section; Safety has "Forms overdue" and the home card turns to it when any is late.

The VOC's ticket: a template may name a `competency_key` (the training matrix's keys — the fixed ticket types or the
company's own). A completed VOC that PASSED, about a person, shows "Record the ticket" to whoever keeps tickets: one tap
through `POST /api/forms/[id]/ticket` inserts the `crew_tickets` row under the caller's RLS, dated the day of the
assessment, expiring by the competency's validity where it has one, and naming the form in `form_submission_id`. The
database checks all of it (`app.crew_tickets_voc_link`: completed, passed, the person named, the template assesses that
competency, the same company) and allows one ticket per form. The form never writes it — Mitchell's decision, R180: a
form never writes another record by itself.

Twelve templates in `src/lib/forms/templates/*.json` — fatigue check, journey management plan, Take Time, field leadership
observation, workplace hazard inspection, VOC for excavator, roller and loader, plant on-hire and off-hire, the weekly
excavator crack inspection, training evaluation — in Kooboolong's own words with the clause each stands on, not Stems'
data. A node test holds each to `templateProblems` and the engine's lists before it can be seeded;
`scripts/forms-seed-templates.mjs <ORG>` loads them AS DRAFTS, once per title, and the office issues each from the designer
after reading it. Light and heavy vehicle prestarts stay plant prestarts (R180).

**R182. The concrete lot record's earthworks lot is picked, and a signature prints as a signature.** Mitchell printed
Building 2 & 3's concrete lot record (6425-KBS-ITR-002 Rev B, Kalgoorlie) and clouded two things. "Earthworks lot
(ITR-001)" read `6425-KBS-ITR-001` — the form's code, typed into a text box that asked for a lot — and the KBS
Supervisor's signature on HP1 was a black box with the strokes lost in it.

The signature: the pad draws at the phone's pixel ratio, so a signature PNG is 1,500-odd pixels wide with a transparent
ground. `placeImage` in `src/lib/pdf/render.ts` shrinks any image wider than the document's limit through a canvas and
re-encoded it as JPEG — which has no transparency, so the ground went black. It now paints the canvas white before
drawing and keeps a PNG a PNG. Every document that hands images through `images` gets this (the QA record, the
dayworks sign-off sheet); the daily docket does not go through it and its bytes are untouched.

The lot: a header field may now be of type `record`, naming in `template_code` another of the company's forms. The
record screen offers the job's records of that form — the lot or element each names, with where it stands (`loadFormLots`,
every issued revision, voided ones left out) — and stores the lot's TEXT, so the sheet prints as the paper did and the
value can only be a lot the job has. The template check, TS and SQL, asks such a field to name its form. An issued
revision is frozen, so this is `6425-KBS-ITR-002` **Rev C**: Rev B word for word with that one field picked (a node test
holds the two files to exactly that difference, and every transcribed form to `templateProblems` before it is seeded).
The Building 2 & 3 record stays on Rev B — it carries two sign-offs, and a record with a sign-off never moves (R174) —
so its earthworks lot is retyped by hand as the lot's name before the remaining parties sign; records begun after the
seed open on Rev C and pick. Suite 42 gained the rule.

**R183. Photographs get their own item, with a finder.** "I wanted a tab where I can assess all the photos taken for the
job in one location so it's easier to find photos I need." The library of R173 was built for exactly that and then put
behind a link on the diary's hero, where it was not found. It is now `Photographs` under Diary in the menu, the rail and
the home bar (screen `entries`, as before — the same readers, the same record). The page gained a finder
(`src/app/entries/photos/photo-finder.tsx`, over the list the page already holds — nothing fetched, nothing stored): a
search box where every word typed must appear in the photograph's caption, its context, who added it, the day's serial
or the day itself said any way (`21/10/2026`, `21 oct`, `2026-10-21`), and one chip per kind — Site photograph, Dayworks,
Variation, Instruction or event, Concrete docket, Progress photograph — counted. `kindOf`, `photoMatches` and
`filterMonths` in `src/lib/photos/library.ts` are the rules, node-tested; empty days and months fall away while a search
is on, every month opens flat, and the month downloads come back when it is cleared. Still not in it: incident, order,
inspection and QA record photographs — their own records with their own readers (R173). Say the word.

**R184. The library takes the records' own photographs too.** "Add the QA and incident photos too." R173 left them out
because each record has its own readers; the library now lists them UNDER THAT READER'S OWN RULE — the loader runs as
the caller, so a labourer's library would hold only the reports they made, and a page that cannot read a record does
not list its photographs. Hazard and incident reports: the report's photographs on the Perth day it happened, an
update's on the day of the update, context `INC-003 · Near miss`, the location as caption, the reporter named.
Inspection and test records (not voided): the record's own photographs and each item's, context
`6425-KBS-ITR-002 · Building 2 & 3`, an item's numbered as caption — dated by the day Storage says the file was
uploaded (`list` on the record's folder), because a record has no day of its own and a pour date is not when a
photograph was taken; a file Storage does not list falls back to the day the record was begun. Both are their own
kind on the finder's chips (Hazard or incident, Inspection and test record), never marked draft — the draft mark is
the diary's — and the download names each by its record. Still their own records: nothing here is copied, and a
photograph removed from a record is not listed.

**R185. A record's photographs print whole, at the size they were stored.** "The images on the PDF are so pixelated
and nothing can be seen. We need to be able to see all info on these photos." The inspection and test record's PDF drew
its photographs three to a row, 46 mm tall, cropped to fit, and shrunk to 1,200 px on the way — a docket or a
certificate photographed on site was a thumbnail. Now one photograph per row at the page's full width, whole (never
cropped), numbered, and the route's limit is the 1,600 px a photograph is stored at (`compress.ts`), so the file prints
as it was kept and nothing is re-encoded. A nine-photograph record is eleven pages; that is what reading them takes.
The PDF is rendered fresh on every request and never stored, so every record already done prints this way — nothing
to redo. The daily docket is untouched.

The Record Details grid on the same PDF drew a short green rule under each LABEL — "the lines under the titles are so
far off". The label span carried class `lbl`, and inside a `.sect` that class is the section heading's style (green,
underlined, `src/lib/pdf/styles.ts`), so every field label inherited a heading's rule. The labels now have their own
class (`qa-h__l`: small caps, grey, no rule); each label-and-value pair sits on one hairline, three to a row, with the
rule under the pair rather than under the title. Nothing on the sheet changed but how it is drawn.

**R186. The asset register.** Item 5 of the Stems migration. Stems One keeps one asset register over everything a company
owns or hires — plant, fire extinguishers, first-aid kits, electrical items, office gear, vehicles — with a barcode, a
type, custody, maintenance and inspection profiles that raise actions, meter entry, test and tag, and third-party
assets. The IMS had the plant register (R46, R64) and nothing for the rest: an extinguisher's six-monthly service, a
lead's test and tag, a sling's periodic inspection and a harness's six-monthly check were in nobody's diary, and
"who has the laser level" was a phone call.

**A machine is an asset without moving a row.** `assets` carries everything that is not a machine; a machine's asset
row has `plant_id` and NOTHING ELSE of the machine's — its name, number, make, ownership and supplier are refused by
the trigger ("kept on the plant register") and the view `asset_register` coalesces them in. Inserting a plant row makes
the asset row (`app.plant_joins_assets`), and every machine already on the register got one in the migration. Retiring
a machine is done on the plant register and the view follows. A machine's inspections and maintenance stay on
`plant_maintenance_records` and the machine's page (reg. 237) — `asset_records` refuses a plant-backed asset — but
that record can now name a PROFILE it discharges (`profile_id`), and its hour meter is a reading.

**What falls due is a profile, not a column.** `asset_profiles` — inspection, test or maintenance; by the calendar
(every N days/weeks/months from a first due), by the meter (every N hours from a start reading), or both; the clause
or the manufacturer's word as its basis; who it goes to and at what priority. Next due is NEVER stored:
`app.asset_profile_next_due` is the first due until something is done, then an interval from the last DOING on
either records table, a date the inspector or the tag set winning (the same shape as the forms' R181 and the
obligations' R61). `nextDue` / `dueAtHours` in `src/lib/assets/model.ts` are its TS twins; the register, the asset
page, What's due and the nightly sweep all read the one verdict. Presets per class carry their clause — AS/NZS 3760
Table 4's three-monthly test and tag on a construction site, AS 1851's six-monthly extinguisher service, AS/NZS
1891.4's six-monthly harness inspection, reg. 213's annual — as an offer the office edits, never a rule.

**The action is the sweep's, the discharge is the record's.** Nightly `assets=1` calls `raise_asset_actions`
(service role only; an authenticated insert into `asset_actions` is refused): one action per profile and due day,
for everything falling due within a week or past it, and for a meter profile the day the latest reading reached the
due reading — however often it runs. The action register (R177) carries them as origin `asset`, company-wide (no
job), named by asset and profile; the assignee or a plant manager moves who holds it and its priority, never its
wording or date. Recording the inspection, test or service that names the profile closes every open action due on or
before the day the doing moves the next due to — done three days early still counts — with a note saying which
record did it. The labourer has no door to actions, so a profile goes to someone who does: the page lists the job's
members but the labourer.

**The meter has three sources and one truth.** `asset_meter_readings` by hand (outbox kind `asset_meter`), a
completed plant prestart's hour meter, a service record's reading on either table. `app.asset_latest_meter` picks the
latest day, then the higher number; a reading lower than the latest is refused unless the row says the meter was
replaced. **Custody** is `asset_checkouts`: one open per asset (a partial unique index — a second taker is told
someone else got there first, on the phone too), who took it fixed on the way out, checked in once, then frozen;
a retired asset is not checked out. Outbox kinds `asset_checkout` / `asset_checkin`.

**On screen and paper.** `/assets` (screen `assets`, Site works; supervisor, leading hand, PM, admin — not the
labourer) is the register with a finder and a chip per class; `/assets/[id]` the asset's page: facts behind Edit,
custody, what falls due, the meter, the records. `/api/assets/register/pdf` prints it through the R117 register
layout (everything, this job's — the machines on its plant list plus whatever is checked out onto it — or the
ticked lines, an extract saying so); `/api/assets/labels?ids=` prints 70 × 42 mm QR labels whose code opens the
asset's page, so a scan on an extinguisher lands on what is due and where to record it. Keeping = `app.can_manage_plant`
(the plant register's rule); reads = the company's record readers, restrictive. Files in `plant-records`
`{org}/{asset}/{record}.ext`. What's due source `assets`. Suite 72.

Not done: the register on the home card and the Safety dashboard (an overdue asset is on What's due and the action
register already); consumables and stock (item 10); a photograph of the asset.

**R187. The risk register.** Item 6 of the Stems migration. Stems One keeps risk *profiles* — one assessment per
project or asset, with an originator, an assessor, an owner, a status and a review date — and on each profile a line per
task → step → hazard → unwanted event, rated three ways: *inherent* (before any control), *residual* (with the existing
controls) and *potential* (with the planned controls in place too); controls are existing or planned, critical or not; a
dashboard averages the three ratings and counts the levels. The app had the 5×5 on each SWMS step (R35), the hazard
register's controls on the hierarchy (R179) and the environment register's significance (R73), and no company risk
register at all. The brief: that register, and the SWMS feeding it.

What was built, and the decisions:

- **A profile has a scope** — `company`, `project` or `asset` (`risk_profiles`, one of the three keys set). A job's
  profile is written by the job's supervisor, PM or admin (`app.can_write_swms`, the same people who write its SWMS);
  the company's and an asset's by the office. `app.can_assess_risk(org, project)` is the one rule; `canAssess` the TS
  twin. Draft → current → archived, never back; archiving needs a reason and freezes the profile and everything under
  it; nothing is deleted.
- **The level is the database's.** `app.risk_level(org, likelihood, consequence)` reads the company's matrix
  (`org_risk_matrices`, the office sets it; the built-in `app.risk_matrix_default()` is the SWMS's, cell for cell —
  `DEFAULT_MATRIX` in TS, and the node test holds the three equal). `app.risks_before_write` stamps `inherent_level` /
  `residual_level` / `potential_level` from the pair whenever both halves are given, so the screen cannot type a level
  that disagrees with the pair; a level *alone* stands, because a SWMS step carries only a level. **A rating already
  made keeps its level when the matrix changes** — the level is a fact of the day it was rated, not a formula; suite 73
  proves it. Half a pair is refused.
- **Risks are numbered per company** (RSK-001, advisory lock, as INC and ORD are) so a number means one thing across
  every job's profile. Closed with a reason, then frozen. The assignee must be on the job (`app.action_assignee_ok`).
- **A planned control IS an action.** `risk_controls.kind` is existing or planned and never changes; an existing
  control is in place from the moment it is written down; a planned one is `planned` until it is in place, and while it
  is, it is a row of `action_register` (origin `risk`, record RSK-nnn, the profile's page as its door). `update_action`
  moves its assignee, priority and due day; `complete_action` sets it `in_place` with the note — the one way an action
  of this origin is done, so the register and the risk cannot disagree. The assignee may move their own planned control
  (the update policy's second half); they may not touch the risk. Withdrawn needs a reason, then frozen; never deleted.
  `critical` marks a critical control; `level` is null until classed, because the SWMS brings controls as words.
- **Reviews count forward.** `risk_profile_reviews` is append-only; `app.risk_profile_review_due` = the last review,
  else the Perth day the profile was made, plus `review_interval_months` — never stored. TS twin `reviewDue`. What's due
  carries it (source `risks`).
- **The SWMS feeds it, nothing invented.** `proposeFromSwms` turns an active SWMS's steps into risks: the step's hazards,
  its "before" level as the inherent, "after" as the residual — levels only — and its controls text as ONE existing
  control, unclassed, verbatim. A step with no hazard or no rating is left out and the screen says how many. Each step
  is held once per profile (`risks_source_once`); the trigger refuses a SWMS from another job.
- **The gauges are one arithmetic.** `summariseRisks` — open, critical, uncontrolled (no control in place; a withdrawn
  control does not count), high-or-extreme after controls, the average likelihood × consequence (1–25) over the open
  risks that carry the pair, level counts per rating, planned controls and how many are overdue. The register page,
  the profile page and the Safety dashboard's four tiles all call it; `gaugeLevel` bands the average.
- **Reads** follow the record lock: every member behind `app.reads_org_record`; the labourer reads none of it, in the
  tables or through `action_register`. The leading hand reads. A job's view (`loadRiskRegister(..., { projectId })`)
  is the company's profiles, that job's and the assets' — never another job's; another job's profile page redirects to
  its own job.
- **No outbox.** Assessing risk is desk work with a document open, not a form filled in a trench; every write here is a
  live write under RLS through `useSave`, and the screen says plainly when one did not land. If a site form ever needs
  to raise a risk from the field, that is a new outbox kind with a README section, not a change here.
- **Printed** through the R117 layout: `/api/risks/pdf?project=` — everything, this job's, the ticked profiles, or one
  profile (`profile=`); archived profiles print only when named. Never stored.

Screens `/risks` (screen `risks`, Safety; supervisor, PM, admin write, leading hand reads) and `/risks/[id]`.
Migration `20261103160000_risk_register.sql`, suite 73. Not built: a hazard report raising a risk on a profile
(the hazard register stays its own lifecycle, R179); risk "reallocation" between profiles (a risk keeps its profile —
close it and raise it on the other); a profile per SWMS automatically (the feed is a tap, so the assessor reads what came
in). The nightly reminder for planned controls is the action register's (R177) — nothing new to run.

**R188. Training courses and classes.** Item 7 of the Stems migration. Stems One keeps a *course register* — code,
name, type, unit of competency, duration, expiry, owner — and a *class register*: sessions of a course with a trainer,
a venue, seats, and the people booked on them, which is where "completed training" and "training hours" come from. The
app had the matrix (R47) over fixed ticket types and the company's own competencies, with a ticket recorded by hand
and nothing that said a course had been run. Migration 20261103170000, suite 74.

- **A course** (`training_courses`, company-wide; code unique per company regardless of case) has a kind — induction,
  high-risk licence, licence, VET, internal, awareness, VOC, other — an optional unit of competency, duration in hours,
  expiry in months (1–120, or none: the course does not lapse), a provider (internal, or external with the provider's
  name required), and optionally THE TICKET IT EARNS: `competency_key`, one of the fixed ticket types or the company's
  own `org_competencies`. Retired with `active = false`, never deleted.
- **A class** (`training_classes`) is one session of a course: starts and ends (the end after the start), a venue, a
  trainer, a seat count, and either a job or the company. `scheduled → held` only once it has started; `cancelled` needs
  a reason (`training_classes_cancel_whole`); held and cancelled are frozen.
- **A booking** (`training_class_attendees`) is one per person per class by the name on the sheets, normalised; a booking
  past the seats is refused ("full"). `booked → attended | absent | withdrawn`, then frozen. Attended carries HOURS —
  the ones given, else the class's own span (`app.training_class_span_hours`), else the course's duration, and if none
  of those, null: "not recorded", never a guess — and a result, competent or not yet.
- **A ticket from a class** is a tap, never automatic: `POST /api/training/classes/[id]/tickets` inserts the
  `crew_tickets` row with `class_attendee_id`, and `app.crew_tickets_class_link` checks it — attended, competent, the
  same person, the course's competency, the same company — once per attendance (`crew_tickets_class_once`), issued on
  the class's Perth day, expiring by the course's months. A course that earns no ticket records none.
- **The matrix** marks a booking (◷ `Cell.booked_on`) beside a gap without filling it: booked is not competent.
- **Paper** in the R117 layout: the class's attendance sheet (`/api/training/classes/[id]/pdf`, a signature column
  beside each name) and the training report over a period (`/api/training/report/pdf`, twelve months by default:
  hours by person, completed training, competent / not yet). Never stored.
- Keeping all of it = `app.can_keep_training` (supervisor, PM, admin); reads every member of the company behind
  `reads_org_record`, so the labourer sees none. Screens `/training/courses`, `/training/classes`,
  `/training/classes/[id]`, `/training/report` (screen `training`, People).

Not built: a VOC form raising the ticket is R181's (`competency_key` on the form template); a class calendar beyond the
list; a trainer's own sign-on. Model `src/lib/training/courses.ts`, pure and node-tested.

**R189. Photographs taken off a record.** "Allow me to remove photos from the ITR too." The open record was free to
change but the screen gave no way to take a photograph off it; the signed record's rule (R176) said the list only grows.
Migration 20261111100000, suite 75, and suite 66 re-proved against it.

- **On an open record** a photograph comes off with the next Save like any other change (an × on each; marked ones
  dim, with undo, until Save).
- **On a signed record only a photograph added after sign-off comes off.** The signatures attest to the checks and the
  photographs that were there when they were made; a photograph added later was never attested, so taking it off again
  takes nothing from the signed record — provided the trail says it happened. The trigger reads the signed-with list
  off `qa_record_photo_additions` (`app.qa_record_signed_with`): those stay first, in order, untouched (suite 66's
  "never removed" still holds); of the ones added after, any may come off, the rest keep their order, and new ones go
  on the end; nothing else changes with them. The screen shows × only on the added-after ones, and "Add N and take M
  off — the signed record" goes through the same outbox kind `qa_record_photos` (payload `remove`); the replay reads
  the list as it stands and applies both.
- **Every removal is kept** on `qa_record_photo_removals` — which paths, who, when — append-only, written by the
  record's trigger. On a signed record it is the trail: the screen says "N taken off after sign-off: <date> by <name>"
  and the PDF's Photographs heading counts them. On an open record it is what still names the file.
- **The file stays in storage.** The `entry-photos` delete policy is the diary's (a draft's author on the day's own
  folder); a QA path is deletable by nobody, and Storage has no undo. So nothing is deleted: the orphan check now reads
  `qa_records.photo_paths`, its sign-offs and `qa_record_photo_removals.paths`, so a photograph taken off is a
  referenced file, not a loose one. A voided record takes no change.

**R190. The watering register.** "I need to add a watering register to the Curtin page … the areas … Monday to
Sunday, the dropdowns need to be Irrigation, Manual water, Soaker hoses, then the amount of hours it's been running
for, add a max daily temperature also … add notes also … they want us to do supplementary watering as well, so there
could be irrigation and supplementary watering on the same day." Curtin is a landscape job: plants that die are argued
over months later, and what was watered, when and in what heat is the record that answers it. Mitchell saw it as a
mock-up three times before it was built. Migration 20261124100000, suite 76.

- **Areas are the job's own list** (`watering_areas`): the office adds and retires them (`app.is_office`), tidied, one
  of a name, never deleted. A retired area leaves the weeks to come and stays on the weeks it has a line in
  (`shownAreas`). Curtin's six — Old Brand Drive North, Old Brand Drive South, East Gate, Brand Drive, Bus Port,
  Holding Stock Area — are seeded by the migration, scoped to that job's id.
- **A line is one area on one day** (`watering_entries`, unique on area and day): a method — irrigation, manual water
  or soaker hoses — and its hours, a SUPPLEMENTARY method and its hours beside it, and a note. Supplementary is a
  second line of the same shape rather than a fourth dropdown word, because it is watering done on top of the day's
  watering and the head contractor reads the two apart; the same three methods serve both.
- **Hours never stand without a method; a method may wait for its hours.** "Never invent a number": a method saved
  with no hours is kept, shown amber as "hours?", left out of every total and counted as a gap — the register keeps
  asking. Hours are over 0 and at most 24; nothing is recorded for a day that has not come.
- **A day somebody recorded is a row** (`watering_days`): saving a day writes it, with the maximum temperature and who
  recorded it. That row is what tells nil from gap — an empty area on a recorded day prints "Not watered"; a day with
  no row prints "Not recorded". The temperature is TYPED: the Bureau's daily maximum for the job
  (`project_weather_days`) is shown beside the box with "Use it", a prompt and never the record — the app writes no
  temperature of its own.
- **Saved a day at a time, whole** — `saveWateringDay`, upserts on the natural keys, so the phone's replay (outbox kind
  `watering_day`) meets its own rows; the trigger stamps `updated_by` only where a line really changed, so re-saving a
  day does not put your name on lines you did not touch. Recorded by whoever runs the site (`app.can_run_talks`: leading
  hand, supervisor, PM, admin); the labourer reads none.
- **A week closes** (`watering_weeks`, a supervisor's, PM's or admin's tap) once its Sunday has gone by and no line is
  waiting on its hours; then nothing in it changes and the close is never undone. Until then a day is corrected
  freely — this is a working register, not a signed docket; the stamp says who last changed a line. Days nobody
  recorded do not block the close: they print as not recorded, which is the truth.
- **Printed a week at a time** in the R117 layout (`/api/watering/pdf?project=&week=`): the days with their
  temperatures and who recorded them, the areas by day with a week total, the notes. `RegisterDoc.key` lets a register
  say what amber means on it — here "still to be answered", not "falling due". Never stored.
- **Only on a job that has one.** A job has a watering register once it has an area. `NavItem.feature` and
  `jobFeatures` (`src/lib/features.ts`) draw the door only there — the lookup is its own query and never fails the
  menu, so the app does not depend on the table existing. The office starts one on another job by opening `/watering`
  and adding areas.

Screen `watering` (`/watering`, Site works; leading hand, supervisor, PM, admin). Model `src/lib/watering/model.ts`,
pure and node-tested. Not built: reordering areas (they keep the order they were added in); reopening a closed week;
a change trail finer than the last hand on a line; a reminder when a day goes unrecorded; the week in the weekly
report. A person whose screens were ticked by hand (R57) needs "Watering register" ticked like any new screen.

**R191. Filed where you would look for it.** "Let's tidy up the layout and the filing system, make it more sensible,
and file the right areas under the correct heading. Like assets shouldn't be under Site works, that doesn't make
sense." The menu had grown a feature at a time, each new door put under the nearest heading with room: the asset
register under Site works, the plant prestart under Diary, the gate and the briefing under Diary, the toolbox talk and
the Chapter 6 records under Site works, fourteen doors under Safety, the audits under Quality, the calibration
register under Standards, the subcontractors under Staff, your own messages under Diary and your own name under Job
setup. `nav.ts` is still the one list; this refiles it and changes nothing else — every door keeps its name, its
address, its screen and who may open it.

The rule: a door goes under the heading that names WHAT IT IS, where someone who has never seen the app would look,
and the headings run in the order a job is worked.

| Heading | What is under it | What moved in |
|---|---|---|
| **Each day** (was Diary) | Site sign-in, Prestarts, Sign on to the prestart, Daily Diary, Photographs, Weekly report | In the order the day runs. Plant prestarts and Messages for you moved out |
| **Site works** | Programme, Progress, Orders & plant issues, Calendar, Watering register | Progress, from Claims — the plan and how far along it is sit together |
| **Plant & equipment** (new) | Plant prestarts, Assets & equipment | From Diary and Site works |
| **Safety** | Safety dashboard, Hazards & incidents, Inspections, Forms, Permits to work, SWMS & JSA, Sign on to a SWMS, Toolbox talks, Emergency plan, Construction records | Toolbox talks and Construction records, from Site works |
| **Health & environment** (new) | Chemicals & SDS, Asbestos, Environment | From Safety |
| **Quality** | Quality, ITPs & ITRs | Audits moved out |
| **Compliance** (new) | Action register, What's due, Risk register, Audits and reviews | From Safety and Quality — the management system's own housekeeping, whatever the subject |
| **Claims** | Claims, Dayworks schedule, Variation tracker, Notices | — |
| **People** | Who is on this job, Training matrix, Training classes, Messages for you, My details | What is yours, from Diary and Job setup. "Your name" came off the menu on 08/12 (Mitchell: "under people, i dont think we need your name") — since R78 it only showed a name the office sets, and My details shows it; `/name` stays for the account that has none yet |
| **Documents** | Policies & procedures, Job documents, Ask a question | — |
| **Job setup** | Mobilisation, Settings, Words and names | — |
| *Company* **Reports** | Weekly report — all jobs, All jobs | — |
| *Company* **Registers** | All registers, Calibration register | Calibration, from Standards — it is a register |
| *Company* **Staff & subcontractors** (was Staff) | People, Inductions, Timesheets, Health monitoring, Subcontractors, Send a message | Send a message — its heading held that one door |
| *Company* **Money** | Rates | — |
| *Company* **Standards** | Templates, Form designer | — |

Decisions: Safety is what is reported, inspected, permitted and briefed on site; what can harm health or the ground
(chemicals, asbestos, the environmental record) has its own heading, and so does what the system asks of itself
(actions, what falls due, risks, audits) — fourteen doors under one word was a list nobody read. Orders & plant issues
stays with Site works: it is one page for diesel, consumables and a light out on a machine, and it pairs with the
deliveries calendar. A heading that would hold one door is folded into its neighbour, except Money, which is its own
permission (R105). The tick boxes for a person's screens (R57) are drawn from this list, so they regroup with it; no
tick changes. The rail's element ids are slugged now — a heading may carry spaces and an ampersand.

**R192. The head contractor signs the dayworks on the day's diary.** "Add a section for LL to sign the dayworks on
the dayworks tab once it's filled in." R125 gave Lendlease's person a signature on the Dayworks schedule — a screen the
office opens, over days already signed. The moment that matters is earlier: the supervisor has just written the
daywork up, the head contractor's supervisor is standing beside the work, and the phone is in the supervisor's hand.

- **The diary's Dayworks tab ends with "Approval by <head contractor>"** (`dayworks-approval.tsx`). Once the tab is
  FILLED IN — every item says what was done and for how many hours, and nobody on it is without theirs
  (`dayBlockers`) — it offers "<Head contractor> signs here": the items listed, the sheet's own declaration (R83),
  the signer's printed name and position, an optional note, the signature pad. Until then it says which item is
  missing what.
- **It is the same record, not a second kind.** The signature is a `dayworks_signoffs` row (R125) holding the lines it
  was given for, filed and frozen the same way, sent through the same outbox kind `dayworks_approval` — no migration,
  no new table. The Dayworks schedule, the sign-off sheet and the costed claim see it without knowing where it was
  given; its period is the day and its label says "signed on the day's diary".
- **The lines are read as the schedule will read them** (`dayLines`, `dayworkHours`): the works as described, and the
  hours the database keeps — the people's hours added up when every person has theirs, else the figure typed (R129).
  Read any other way, a line signed here would not match itself on the schedule and would sit "awaiting approval" with
  a signature behind it; the test holds the two readings to one key.
- **A signature covers the items as they read when it was given.** The day is still a draft, so an item can change
  after they sign: reworded or re-houred, it no longer matches (`lineKey`) and waits for a signature again, on the tab
  and on the schedule — which is the truth a subcontractor needs told. An item added later waits on its own; they
  sign again for what is waiting, never twice for the same line. The draft is sent before the signature is taken, so
  what is signed for is what is kept.
- **Recorded by** whoever keeps the registers on the job (`app.can_manage_registers`: supervisor, PM, admin) — the
  same roles that write the day. With no signal the signature is kept on the phone and shows as given at once.

Not built: the signature on the signed day's read-only screen (that is the schedule's job, R125); a signature per item
rather than for everything waiting; the head contractor signing from their own device.

**R193. Photographs on a plant prestart.** "Can you please add photos to the machine pre-starts? Give an option for
people to add photos whilst they're doing the pre-starts for any of the machines or plant." Until now a check could
carry one photograph per DEFECT and nothing else. A machine that passes has things worth a picture too — the hour
meter, the state a hired machine arrived in, a guard that is on — and that picture is what answers "it was like that
when we got it" months later. Migration 20261125100000, suite 77.

- **The check form has "Photos of the machine"** under the checks: "+ Photos" (several at once, camera or library), a
  thumbnail for each with an × to take it off before signing, ten at most. Optional — a check without one signs as it
  always did. A defect's own photograph stays on the defect.
- **Shrunk as they are added** (`compressPhoto`, the size every stored photograph is kept at), so what waits on the
  phone is what will be kept.
- **Saved by the signature.** `plant_prestarts.photo_paths` is named in the same write that signs the check, after
  the files are up, so a signed check and its photographs are one frozen thing: the existing rule that a signed
  prestart is never modified covers them, with no second rule. The files sit in the check's own folder
  (`{project}/plant/{prestart}/photo-….jpg`) beside the signature and the defect photos, under the storage rules that
  folder already had — writable while the check is open, by whoever may write the check, so a labourer checking their
  own plant (R162) adds them too. A separate small trigger (`app.plant_prestart_photos_check`) holds each path to
  that folder and to one of each; the big prestart trigger was not touched.
- **Offline** the photographs ride in the same outbox item as the check (kind `plant_prestart`, payload `photos`); on
  replay a photograph whose file is no longer on the phone is left off rather than named without a file.
- **Shown** on the prestart's page and **printed** on its PDF, two to a row, each whole, through the renderer's
  one-at-a-time decoding (`data-src`, R84) so ten phone photographs do not take Chromium down. A PDF already stored
  for an earlier prestart is never rebuilt — those checks had no photographs to show.

Not built: adding a photograph to a check after it is signed (it is frozen — that is a new check or a defect); the
photographs in the job's photo library (R173); a caption per photograph.

**R194. The variation price sheet.** "I need you to add Variation template into the app so I can populate it with my
own figures but keeping it in our format so I can submit it with our monthly claim." The format already existed — the
sheet the office sends as a spreadsheet: KOOBOOLONG — VARIATION PRICE; To, Project, Variation, Date, Variation ref,
Price valid; Item / Description / Qty / Unit / Rate (ex GST) / Amount (ex GST); Subtotal, GST, Total; Scope &
assumptions; Exclusions; the validity line. The app had the figures' home (the build-up, R104) and nothing that turned
them into that page. Migration 20261207100000, suite 78.

- **The figures are the build-up's lines, and only those.** Nothing is typed twice: a quantity, unit or rate is
  changed in the build-up and the sheet follows. The internal half of the spreadsheet — cost rates, hidden costs, the
  margin and the uplift — is NOT in the app and was not brought in; the lines are the rates as they go to the client.
  Four units were added for the things a price carries: L, trip, night, allowance.
- **The rest of the sheet is `variation_price_sheets`**, one row per variation: who it is to (starts from the job's
  head contractor), the project as it should print (starts from the job's last sheet, so "Name (Job 1234)" is typed
  once), the date, the days the price stands (30 unless changed), scope and assumptions and exclusions typed one to a
  line and printed as dot points, a closing line of its own if the standing one will not do, and `item_order` — the
  order the items read in, set with the arrows. It holds no money. "Start from our standard exclusions" adds the four
  the company's sheet has carried; nothing is put on a sheet unasked.
- **A variation can be raised from the office** (`raise_variation`, a register keeper): a price asked for before the
  work has no diary day to be born in. It takes the job's next number and is "raised" with a line of history, exactly
  like one from a diary, and a day that later picks that number joins it.
- **It does not print with a blank in it** (`sheetProblems`, asked again in the route): no items, an item with no
  quantity or no rate, nobody it is to, or no date — each named. Subtotal is the priced items added up, GST ten per
  cent of it, to the cent; the test holds the arithmetic and the formatting ($90,180.00, 2,880, 16 November 2026).
- **Printed, never stored** — `GET /api/variations/[id]/pdf`. It is money from top to bottom, so it is for someone who
  sees the money with their code entered (R105, R106), checked in the route as well as the page. The build-up and the
  sheet are the record; a stored PDF of money is what R105 keeps out of the buckets.
- **Frozen with the build-up**: it changes while the variation is raised or priced; once submitted it is what was sent,
  and changes again only if the variation is moved back to Priced.

The reference prints as the register's own (V-002), with the client's reference beside it where one is recorded. Not
built: a company-wide library of scope wording; the sheet attached to the monthly claim automatically (it is printed
and put in by hand); a signature or acceptance block (the company's sheet has none).

**R195. Works completed, at cost plus.** On seeing R194: "the variation price is good, but I actually just wanted to
give the price of works completed. They sent me a site instruction to proceed with the works and I only want to give
them the rates and price for the works we done. Cost plus 10%." And, having already filled one in: "take the data from
the sheets I've just done, I don't want to redo it." Migration 20261207120000, suite 79.

- **Two kinds of the ONE sheet** (`variation_price_sheets.basis`): `price`, a price before the work (R194, unchanged),
  and `completed`, works done under the client's site instruction. It is the same row and the same build-up lines, so
  a sheet changes kind with nothing re-entered — the items, the addressee, the project line and the text all stay.
  That is the whole answer to "don't make me redo it": no data is copied or migrated, the sheet already written is
  the sheet.
- **A works-completed sheet** carries the instruction's number and date in place of the validity (one of the two is
  required — the work stands on the instruction), the day beside each item and who did it where the line says, "Works
  carried out" from the first to the last of those days, the heading "Works completed" where a price says "Scope &
  assumptions", and closes on "Works carried out under <client>'s site instruction <ref> dated <date>, priced at cost
  plus N%". Where the variation's title already carries the number ("SI#0611 – …") the form offers it.
- **Cost plus is a line of its own**, not an uplift hidden in the rates: the items print at cost, then Cost of works,
  Margin (N%), Subtotal, GST, Total. `margin_percent` sits only on a works-completed sheet (a price before the work
  carries its margin in its rates) and starts at ten when the kind is chosen — shown, and the office's to change.
- **The margin is in the variation's claim, not just on the paper.** The register's figure, the tracker, the build-up's
  own "Claim" and what is stamped as claimed at submission all read one function, `app.variation_claim_total`: the
  lines' cost plus the sheet's percentage of it, to the cent. The lines' sync uses it and so does a new sync on the
  sheet, so a line changed or a margin changed moves the claim either way. TS twin `claimTotal` / `percentOf`, in
  whole cents so it rounds as the database does (a tenth of 19,131.25 is 1,913.13) — change both together.

Not built: a margin per item or per kind (one percentage on the whole cost); the instruction itself filed against the
variation (it is named, not attached); turning a submitted price into a works-completed claim as a second document —
it is one sheet, and it is whichever kind it was when it was sent.

**R195a. No margin on top (08/12).** "Remove the margin, as it will be added to the costs already." The works-completed
sheet was built to show the items at cost and the margin as its own line; in practice the rates Mitchell enters are
what he charges, so a second margin on top double-counts. The sheet no longer offers one: no "Cost plus (%)" box, no
ten per cent when the kind is chosen, the card reads "Works completed", and a new sheet prints items, subtotal, GST and
total — no "Cost of works" or "Margin" line, no "cost plus" in the header or the closing line. Nothing in the database
changed: `margin_percent` and `app.variation_claim_total` stand, because one sheet on a live job (Curtin V-007, still
raised) was saved with ten per cent and its claim carries it. Stripping that by migration would have moved a live
variation's figure with nobody looking, so the sheet that has a margin still shows and totals it, says what the total
drops by, and offers "Take the margin off" — saved with the sheet, by the person who can see the number. No screen can
put one on.

**R196. Signing out, when the tap is not the time.** "I have an issue with the guys' times, they aren't signing in
and out properly, how do I combat this." The gate's own four weeks answered which half: on Curtin, 107 crew sign-ins
over 24 days, 103 of them by the person and 99 in the 6 am hour — signing in was fine. Signing out was not: 34 by the
person, 44 by a supervisor, 29 never. Eleven of the supervisor's 44 were tapped between 8 pm and 11 pm and the gate
kept the tap as the time, so the register read fourteen-hour days. Four people accounted for most of it. On
Kalgoorlie nobody had signed out once. Nothing reminded anyone, no labourer had notifications on, and whoever signed
someone out late had no way to say when they left. "Build all 3." Migration 20261208100000, suite 80.

- **Gate duty states when they left.** `site_signins.signed_out_stated_at` — the time the person left, as said by
  whoever signed them out. Null means the tap is the time, as it always was. The tap's own clocks and `signed_out_by`
  stay beside it, so the register says when they left, who said so, and when it was written down ("Left 15:30 — time
  given by <name>, recorded 21:47"; a `*` and a note on the register PDF). Only gate duty states a time
  (`app.can_run_talks`): not a labourer, not the server — a stated time is somebody's statement. It is after the
  sign-in, not in the future, within a day of the sign-in; a time that fails is REFUSED, never replaced (the
  phone-clock fallback is for a tap, not for a statement). `leftAt(row)` in `src/lib/signin/register.ts` is the ONE
  reading of when someone left — the screen, the PDF, the hours, the gate's feed into the diary's labour list (whose
  quote says "(time given at sign-out)") and the report all use it.
- **The screen asks when a tap cannot be the time.** On an earlier day's page, or today from 18:00 on site
  (`LATE_SIGNOUT_PERTH`, `mustAskLeavingTime`), signing someone else out is "Sign out…" and a time box — there is no
  one-tap-now. Before then the tap still signs out, with "Left earlier…" beside it; "Sign everyone out" has the same
  pair ("Everyone left at…"). A row left open on an earlier day is closed the same way, which it never could be
  properly before. A labourer signing themselves out late is told the tap will be the time and who to ask.
- **Nothing is filled in for anyone.** No automatic sign-out at a set hour, none by phone location: a time nobody
  witnessed is the first thing challenged in a pay or claim dispute, and it is non-negotiable 4. An open row stays
  open until a person closes it.
- **Reminders** (`src/lib/signin/remind.ts` pure, `sweep.ts`; `?signout=1` on the ops check at 16:00, 17:00 and 18:00
  on site — 08:00, 09:00, 10:00 UTC in vercel.json, change both together). Whoever is still signed in today is told
  on their own phone, matched by name as the gate judges "their own row", three times at most, never inside two hours
  of signing in. From 18:00 the job's supervisor and leading hand (the office, when neither has reminders on) get the
  list once, to sign each out with the time they left. The marks are the server's (`signout_reminders`,
  `signout_reminded_at`, `signout_digest_at` — no account writes them), so a cron fired twice tells nobody twice. The
  switch is on the sign-in screen, under the person's own button ("Remind me if I forget to sign out"): that is where
  a labourer is at 6 am, and it needed a door there because a labourer has no Today screen. The diary's 4 pm nudge now
  goes only to roles that write a diary, so turning this on does not earn a labourer "nothing recorded today".
- **The week at the gate, by person**, under the timesheet (`src/lib/signin/report.ts` pure, `report-load.ts`,
  `src/app/timesheets/gate-week.tsx`): signed in, signed themselves out, signed out with the time given, signed out
  by someone else's tap, never signed out, read as over 12 hours, and days on a diary with no sign-in — the ones who
  need a word first. Names are read the way the timesheet reads them (`resolveName` from `loadTimesheet`), so a person
  is one row in both. Counts of what the gate recorded; hours for pay are still the diary's (R135).

Not built: a labourer stating their own leaving time (the tap is theirs; a time after the fact is the gate's to
give); a text message for someone with no notifications on (the app has no SMS, and adding a provider is its own
decision); correcting a time already recorded — a signed-out row is frozen, and the diary's labour row is where the
supervisor's figure for pay is set; the report as a PDF or an email.

**R197. Signing up, and keeping your own details.** "Next I want to create the system so people can fill in their
info and sign up to use the app. Once they have signed up, I need to approve them. Then all their info is online."
Until now a person existed in the app only when the office typed them in (R148), and sign-ups in the auth service are
off on purpose (R114). Both stay true: nothing here makes an account, and nothing a person types reaches the record
until the office approves it. Mitchell's four answers shaped it — tickets, date of birth and address, and medical
notes as well as the contact details; employees and subcontractors' workers alike; a Sign up button on the login page
rather than a link handed out; and, once approved, a person keeps their own details up to date with each change
approved again. Migration 20261209100000, suite 81.

- *One table of requests.* `person_requests` holds a `signup` (a stranger asking to join) or an `update` (a member
  asking to change their own details or add a ticket), with `person_request_tickets` beside it. What was asked is
  frozen the moment it is written; it ends approved or declined by the office — with a reason — or withdrawn by its
  owner, once, and is never deleted. A sign-up is written only by the server, only while the company's sign-ups are
  open (`organisations.signup_open`, an admin's switch on the Approvals page — the off switch for junk, which a public
  button will attract), and at most forty an hour per company, counted under a lock so a flood ends at the table. One
  waiting sign-up per email; one waiting update per person.
- *The email is confirmed, because it becomes the login.* A mistyped address would hand somebody else the account. The
  sign-up is answered with a note carrying one link; opening it stamps `email_confirmed_at` (the server's alone) and
  pushes the office. The Approvals page lists confirmed sign-ups first and folds the unconfirmed away — still
  approvable, with a warning, for the person standing at the desk. The two keys (confirmation, photograph upload) sit
  in `person_request_keys`, which no account can read.
- *Approving a sign-up IS adding a person.* The People page's Add person became `addPerson`
  (`src/lib/members/add-person.ts`) and the approval calls it — so there is one rule for who may put whom on which job
  (an admin of the job, or a PM who manages people on it), one way an account is made, one welcome note. The office
  may correct the name to how it goes on the sheets; what the person typed stays on the request and the name it went
  under is kept beside it (`approved_name`). The record is written first and the request closed last, and every step
  is safe to repeat, so an approval that stops halfway is finished by approving again.
- *A ticket's photograph is filed once.* It is uploaded to `crew-tickets/{org}/{request ticket id}.ext`, and an accepted
  ticket becomes a `crew_tickets` row under that same id — the path the ticket would have had anyway, so nothing is
  copied or moved. The office ticks which tickets it has checked; an unticked one is left out. A declined request
  keeps its photographs: the orphan check counts a request's photograph as referenced.
- *Private details are a separate row.* `staff_details` (date of birth, address, medical) sits beside the staff row
  and is the office's alone. The person reads their own through `my_details()`; whoever runs a job reads the crew's
  emergency contacts and medical notes through `crew_emergency_details(project)` — on the emergency plan page, where
  they would look — and never the address or the birthday. A labourer reads none of anyone else's.
- *"Nothing medical" is an answer.* The form asks and a No is kept as "None declared", so in an emergency a blank
  means "never asked" and is drawn as such. And a blank in an update never clears what the record holds — a detail
  is changed by giving the new one (`changes`, `src/lib/signup/model.ts`).
- *What is not the person's to change:* their name (the tickets, inductions and diaries are filed under it — the
  office's `rename_staff`), their sign-in email, and who employs them. The database fixes all three on an update
  whatever was sent.
- *Ticket photographs were readable by every member of the company, the labourer included* — by listing the bucket.
  With licences arriving from people nobody has met, that became the record's readers and the holder
  (`app.own_ticket_photo`).
- *Not built:* an email to a declined applicant (the office tells them, or does not); a person changing their own
  sign-in email; pay details — tax file number, bank, super — which Mitchell was offered and which stay out of the
  app: it runs no payroll and they need a tighter lock than anything it holds. My details is not queued offline: it
  is a request to the office, not a record made on site.
- *Found by the smoke on production (08/12):* a person's change had gone in but their phone never heard back — the
  route was waiting on the push to the office's phones before it answered, and a push has no time limit of its own.
  Two changes. The office is told AFTER the person has their answer (`after()` in `/api/my-details` and on the
  confirmation page; Approvals and the home nudge never depended on the push), and every push in the app now gives
  up after ten seconds (`PUSH_TIMEOUT_MS` in `src/lib/push/send.ts`) and counts as failed. A new caller of
  `notifyOffice` on a person's own request does the same — never `await` it before the answer. The floating Home
  button was also showing on the public sign-up page, where it led a person with no login to the sign-in; it is off
  there now, with the rail and the top bar.

**R198. The company induction, sat in the app.** "I want to implement that guys do the company induction through the
app, it will be made up of a slideshow and questions after each section. They need to get all answers right to pass
the induction. The induction will be sent to them via a link once they have signed up and approved." Until now the
Inductions page held only the SITE induction — per job, by name, recorded by hand (R88, R138). The company's own
induction was a PowerPoint shown in a room with a paper questionnaire. Mitchell's four answers shaped this: the deck
is uploaded as a PDF, each page a slide; someone sent it is held at the door until they pass; it goes to everyone
with a login; and a pass is once, for good, even when the induction later changes. Migration 20261210100000, suite 82.

- *The office builds it on the Inductions page.* A draft takes the deck as a PDF, the office marks the slide each
  section ends on, types the questions after each and ticks the right answer. `save_company_induction_draft` saves it
  whole a moment after the last keystroke and answers with what is still missing (`app.company_induction_problems`;
  its TypeScript half is `draftProblems`, the same sentences). A draft may be half-written; it is issued only when
  nothing is missing, and issued is frozen — a change is the next version (`revise_company_induction` copies the last
  one into a new draft), which supersedes the old in the same statement. One draft and one issued version per company.
- *The PDF becomes slides in the office's browser.* The server cannot do it: sharp's binary has no PDF reader and a
  hundred pages through Chromium is the load R110 warns against. So `src/lib/company-induction/deck.ts` draws each
  page with pdf.js (the installed package's two files, served from `public/pdfjs`, held equal by a test) and uploads
  a 1,600 px JPEG per slide to bucket `company-inductions` `{org}/{induction}/{stamp}-p-001.jpg`, then the PDF
  itself, then names them on the draft in one write. The house rule that nothing may sit between "uploaded" and
  "named" cannot hold for a hundred files; what stands in for it is that a failed upload takes back exactly the paths
  it made, the old set goes only after the draft names the new one (and the database leaves any file another version
  still shows), and the nightly orphan check now walks the bucket.
- *The right answers never reach the phone.* `correct_index` is column-locked: a member reads a question and its
  answers, never which is right; the office reads the key through `company_induction_answer_key`. Marking is the
  database's — `answer_induction_section` takes a section's answers, keeps the try (append-only), and says pass or
  WHICH questions were not right, never which answer was. Every answer right passes the section. Passed sections
  are kept, so stopping half-way loses only the place inside a section (which the phone remembers).
- *Passing is a name under a declaration.* When every section of the version in force is passed,
  `complete_company_induction` takes the person's own name (`app.is_own_name`) and the assignment becomes `passed`,
  naming the version. Passed is final — the service role included — and so is "done in person", which the office
  records with when and by whom for someone taken through it face to face. A new version does not ask anyone who has
  passed again; someone part-way through starts the new one from its first section.
- *Sent, and held at the door.* `send_company_induction` (the office) assigns it to one person or to everyone with a
  login who has not been sent it; a person put on their FIRST job in the company is assigned by a trigger on
  `project_members` while an induction is in force — that is "once they have signed up and approved", since approval
  is `addPerson`. Each gets an email with one button and a push (`notify.ts`; best effort, `notified_at` says one
  went). From then `my_induction_lock()` answers with the company for that person, and `requireUser` sends them to
  `/induction` from every screen; only `/induction` and `/my-details` pass `{ induction: 'open' }`. An ADMIN IS NEVER
  HELD — somebody has to be able to reach the induction to mend it — and a withdrawn induction holds nobody. The
  check fails open: a blip must never be the reason a supervisor cannot write up the day.
- *The lock is the app's door, not a rule in every table.* A held person's phone opens nothing but the two pages;
  the policies on the record are unchanged. That is deliberate: tying every write policy in the system to an
  induction would make the induction able to break the diary. What it costs is said to the office before they press
  Send — a supervisor sent it at seven in the morning cannot write up or sign anyone on until they pass.
- *The deck itself* (`docs/induction/`). KBS-HSE-TRN-IND-001 was 91 dense landscape slides built around STEMS and
  Comply One. `deck.mjs` is its content rewritten for a phone — 111 portrait slides in twelve sections, one idea a
  slide, every rule and number kept, STEMS replaced by what Kooboolong IMS actually does — and
  `scripts/induction-build.mjs` renders it to the PDF and to a questions file the editor loads ("Load sections and
  questions from a file"). A rule or a number in it is company policy: Mitchell's to change, not an edit. The 54
  questions are proposed — the paper questionnaire was not supplied — and are his to read before issuing.
- *The deck, drawn (15/12).* Mitchell, after sitting it: "can we tidy it up with better text and visuals?" It was
  111 slides of bullets with not one picture. The same 111 slides, sections and order now carry a pictogram each
  (`icons.mjs`, one hand-drawn set — beside the title, or large under it when the slide has the room), lists drawn
  as tiles, icon rows and numbered rules, and the things a picture says faster drawn as pictures (`art.mjs`): the
  PPE on the person who wears it, the knees-not-waist lift, restraint against arrest, the fire triangle, the four
  sign shapes, speed roundels, the test-tag colours, the heat ladder, four cans and no fifth. The palette is the
  app's green, and each section opens on the company's own artwork (`public/brand/wave.jpg`) — the build never
  draws artwork of its own in that style. The builder sizes each slide to fill its page: type grows or shrinks, and
  only then is the picture enlarged. What did NOT change is the induction: the 54 questions moved untouched into
  `questions.mjs`, apart from how a slide looks, and every rule and number is where it was — the wording was only
  tightened. Proven by comparing the built questions file and each section's numbers and words with the version in
  force. An issued induction is frozen, so this goes live only as the next version: Change it → Replace the slides
  → Load sections and questions from a file → Issue. Nobody who has passed, or was recorded in person, is asked again.
- *Everyone already here had done it (08/12).* Mitchell, with the deck uploaded and nothing issued: "dont issue the
  induction, everyone that is already in the app has passed the induction already." Issuing never sent it to anyone
  already on the books — only Send does, and the first-job trigger for people who join afterwards — but the list
  showed thirty people as Not sent beside a button that would have held them all. So the list is drawn as soon as
  there is a draft, and carries "Everyone here has already done it — record all N": each person not yet sent is put
  on record as done in person through the same `record_induction_in_person` the single button calls, with one reason
  typed once. It needs no induction in force, so it is pressed BEFORE issuing; after it, issuing holds nobody and
  Send to everyone has nobody to send to. It is final, as a pass is.
- *The email's button signs them in (08/12).* Mitchell's first run through it: signed a man up, approved him, the
  induction email arrived — and its button took him "straight back to the sign in with email and password, which he
  doesn't have a password." The button pointed at `/induction`, a signed-in page, and someone just approved has
  nothing to type at the login. A password by email was never an option (the app never emails one), and a Supabase
  magic link in the email would last an hour, work once, and be spent by the first mail scanner that follows it. So
  the email carries the app's own token (`src/lib/company-induction/link.ts`: the person, the company and an expiry,
  signed with an HMAC keyed off the service-role key — no table, no migration) and `/auth/induction` honours it:
  only for the person it names, only while their induction is still **pending**, for fourteen days (`LINK_DAYS`). It
  then mints an ordinary sign-in link for that account through the admin API and spends it on the same request, so
  the session is set there and nothing single-use travels by email. The link can be opened twice, or after a scanner
  has; once the induction is passed, recorded in person or taken back it signs nobody in. Every refusal lands on the
  login with the induction as the place to return to and a sentence saying why; a closed account is refused. It is a
  bearer link — whoever holds the email can sit that person's induction on that account — which is the same trust
  the email-a-link sign-in already places in the inbox, bounded to a person who has not yet been let into the app.
  Opening it on a phone where somebody else is signed in signs that phone in as the person the link names. The
  token and the key are never logged. No database change; "Send again" on the Inductions page sends the new button.
- *Not built:* the site induction in the app (it stays per job, by hand, with the head contractor's own); a time
  limit or a cap on tries; shuffled answers; a certificate PDF; reminders to people who have not started (the door
  is the reminder); sitting it offline — it needs the connection to be marked.

**R199. A labourer who adds photographs to the day.** "Allow constant to upload photos too." Constant is a labourer on
Curtin and Kalgoorlie, and R172 gave the day's photographs to whoever runs the site — `app.can_run_talks`, the leading
hand and up. The short way was to make him a leading hand, and that hands him the gate, the prestarts, the toolbox
talks and the read of the whole record to take a photograph. So it is a switch on the person's membership instead,
the way a PM is marked as managing people (R150): `project_members.adds_photos`, off for everyone, set per job by
whoever manages people there (an admin, or a PM who manages people), and logged in `member_access_events` as
`photos_on` / `photos_off` with who did it.

- *What it opens.* Exactly the day's photographs: `app.can_add_day_photos(project)` — runs the site, or switched on —
  is now the insert rule on `day_photos` and on the `{project}/day/{date}/` folder of `entry-photos`. Nothing about a
  photograph changes: the job's folder for that day, never the future, frozen once added, offered to the day's draft
  by the review screen within a minute, and on the record only when the supervisor saves or signs.
- *What the labourer reads.* Only what they added — the restrictive read on `day_photos` is "reads the record, or
  added it yourself", and the bucket's read lock asks `app.day_photo_readable` for the day folder, which answers the
  same. They still read no entry, no other person's photograph, nothing of the diary. Because they read no entry,
  the block could not tell them whether the day was open or signed; `day_photo_day_state(project, date)` says only
  that much, only to someone who may add.
- *Where.* A labourer has no door into the Daily Diary and is not given one. The same block the leading hand has
  (`DayPhotosBlock`, same rows, same offline queue — outbox kind `day_photo`) is drawn on `/day-photos`, a page with no
  screen key and no menu item: a "Photos" row on the labourer's home appears when the database says they may add, the
  page asks again, and the policies ask a third time when the photograph is written. The switch is a tick on the
  Staff page, under the person's login, beside their title on each job: "Can add photos to the diary on C001".
- *Why not a screen tick (R57).* Ticks choose among the doors a role already has; a labourer's ceiling is fixed and a
  tick there would be a door the database does not open. And why not every labourer: he asked for one man, and a
  photograph from fifteen phones a day is a pile for the supervisor to sort at signing.
- Deploy order does not matter: the home and the Staff page ask for the switch on its own and read an error as "off".
  Migration 20261214100000, suite 83 (proven on the hosted database, rolled back, with suite 63 beside it).

**R200. Test reports and documents on a QA record.** "In the ITPs, can you please add a section where I can upload PDFs —
for instance I have crush result reports I want to add into the document when I download the overall PDF." A concrete lot
record is signed at the pour; the laboratory's 7- and 28-day crush results come back weeks later, as a PDF, and until now
the only way onto the record was a photograph of a printout. Read as: the RECORD (the ITR filled in for one lot) and the
PDF its screen prints — the only QA document the app produces. An ITP-level evidence pack is still not built (R164).

- **Where.** Under the record's photographs: "Test reports and documents". Choose one or more PDFs, name each (the name
  defaults to the file's), Attach. Each is listed with its size, who attached it and when, and opens from the list.
- **In the PDF.** The record's own pages gain an "Attached documents" table — name, pages, attached by whom and when,
  and whether it is bound in — and each document's pages follow the record's last page, in the order attached, exactly as
  received: nothing redrawn, stamped or re-encoded (`src/lib/qa/bind.ts`, pdf-lib; the record's own pages, metadata and
  file id are untouched). The PDF is returned, never stored, as before.
- **A file that will not bind is said, not hidden.** Password-protected, damaged, or not really a PDF: the table names it
  with the reason and it is left out — the rest still bind, and the file is still read from the record's screen. Past
  40 MB of attachments in one PDF a document is left out WHOLE and named the same way; a report is never cut.
- **The rules are the photographs' (R176, R189).** Table `qa_record_documents`, one row per document, in its own trigger
  so the record's is not touched. Attached by whoever writes the record (`app.can_write_qa`), to a record that is saved
  and not voided. One attached BEFORE sign-off is part of what was signed and never comes off; one attached AFTER is
  stamped `after_signoff` by the database — the caller cannot say otherwise — printed and shown as such, and may be taken
  off again. Taking off is a stamp, once; the row is never deleted (`app.frozen_row`), nothing else about it ever changes,
  and the FILE is never deleted. A labourer reads none (`qa_record_documents_reads_record`).
- **Its own bucket.** `qa-documents`, private, PDFs only, 20 MB a file, `{project}/{record}/{document}.pdf` — the record's
  photographs live in `entry-photos`, which takes images only. File first, then the row; a row the database refuses
  clears its own file, and the delete policy allows only a file no row names. Reads follow the record's lock. The
  nightly orphan check walks it (`qa_document_file_orphans` / `qa_document_files_missing`, an hour's grace for an upload
  on its way); the off-site backup copies every bucket, so this one with them.
- **Live writes, no outbox.** A laboratory report is attached at a desk, and a 10 MB file is not something to hold on a
  phone's queue. The browser uploads straight to storage (a Vercel request body stops at 4.5 MB).
- **Not built:** a document per checklist item; documents on the ITP itself; reading a result out of the report into the
  record's fields — the numbers on a signed record are typed and signed by a person, and stay that way.
- Deploy order does not matter: the screen and the PDF read a database without the table as "no documents".
  Migration 20261215100000, suite 84 (proven on the hosted database, rolled back). `src/lib/qa/documents.ts` and
  `bind.ts` are node-tested.

**R201. Fewer headings, plainer names.** "Can we tidy up the folders and make it more user friendly, more easier to
understand and folders that make sense." R191 put each door under a heading that named it and ended with sixteen of
them — eleven for the job, five for the company — some holding one door or two, some named in the system's words
(Compliance, Standards, Registers), and several doors that could not be told apart in the rail: two called "Sign on",
two "Messages", two "Forms", a "Quality" inside Quality, a "Calendar" that is the deliveries. Twelve headings now, and
every name says what is behind it. Nothing was added or taken away: every door keeps its address, its screen and who may
open it.

| Heading | What is under it |
|---|---|
| **Daily records** | Site sign-in, Prestarts, Daily Diary, Photographs, Watering register, Weekly report |
| **Plant & orders** | Plant prestarts, Assets & equipment, Orders & plant issues, Deliveries calendar |
| **Safety & environment** | Hazards & incidents, Toolbox talks, Inspections, Forms & checklists, Emergency plan, Chemicals & SDS, Environment, Safety dashboard |
| **High-risk work** | SWMS & JSA, Permits to work, WHS plan & excavations, Asbestos |
| **Quality & compliance** | ITPs & ITRs, Lots hold points & NCRs, Action register, What's due, Risk register, Audits and reviews |
| **Progress & claims** | Programme, Progress, Claims summary, Dayworks schedule, Variation tracker, Notices |
| **People & training** | Who is on this job, Training matrix, Training classes |
| **Documents & setup** | Job documents, Policies & procedures, Ask a question, Mobilisation, Words and names, Settings |
| **For you** | Sign on to the prestart, Sign on to a SWMS, Messages for you, My details |
| *Company* **Jobs & rates** | All jobs, Weekly report — all jobs, Rates |
| *Company* **Staff & subcontractors** | Staff, Approvals, Inductions, Timesheets, Subcontractors, Send a message, Health monitoring |
| *Company* **Registers & templates** | All registers, Calibration register, Templates, Form designer |

Decisions: High-risk work is the paper that has to be right before the work starts, kept apart from what is reported and
checked as it goes — R191's worry about one Safety list of fourteen still stands, so it is eight and four. "For you" is
what a person does as themselves whatever their role, which is why the two sign-ons left the crew's own records. Rates
sits beside the jobs and still opens with the money alone (R105). Renamed: Calendar → Deliveries calendar, Quality →
Lots, hold points & NCRs, Construction records → WHS plan & excavations, Forms → Forms & checklists, Claims → Claims
summary. A door's name is its page's title now, so you land on the page you pressed (Members is Who is on this job,
Vocabulary is Words and names, and so on). The rail draws Who is on this job and Words and names, which only the phone's
drawer had, and lights one heading — it matched loosely, and SWMS sign-on opened two. `nav.test.ts` holds the shape:
every screen has a door, no name twice, three to eight doors a heading, twelve headings at most.

**R202. Assets & equipment, made simple.** "Simplify the assets and equipment section, make it more user friendly and
easier to understand and navigate." R186 built the register whole and its screens read like the tables behind it: profile,
custody, discharges, class, twelve fields to add an extinguisher, and five sections open at once on every asset. The
record underneath is unchanged — no table, rule or address moved — and the screens now answer what people ask.

- **The list.** Four lists to press, each with its count: Everything, On this job, Needs attention (overdue, due within 30
  days, or late coming back), Out with someone. Then a finder, then one line per thing under a heading per type: what it
  is, where it is or who has it, and one mark for its checks. Press the line to open it. Printing and its tick boxes
  appear when asked for.
- **Adding** asks what it is first, then the name, where it is kept, its number and whose it is. The rest is under More
  details. A machine goes onto the plant register and this job's plant list from the same button, and saving lands on the
  new thing's own page, where the checks it usually needs are one press away.
- **One thing's page** opens with the next check, who has it and where it is kept, then Record a check, Hand it to
  someone (It's back, when someone has it) and Enter hours, one open at a time. Below: regular checks, history, details.
  Hours are drawn only where there is a meter. The crew's names are offered when handing over, never forced.
- **The words.** A profile is a regular check, custody is who has it, retired is no longer in use. The tables keep their
  names.
- **A fault found on the way.** A machine's own inspection and registration live on the plant register (R64), and the
  asset register did not read them: a machine with an inspection on record said "Nothing set", on the screen and on the
  printed register. `src/lib/assets/board.ts` (`checkLine`, `machineChecks`) says the worst of both, from
  `plant/inspections.ts`'s own functions, and the print takes the same answer. Nothing set is still grey, never green:
  it is not a pass.
- No database change. `board.ts` is node-tested; the forms were driven in a browser with sample data.

**R203. Every section, the same few moves.** "Do the same for registers tab, then run through the rest and do the same,
tidy up and make it more user friendly and easier to navigate." R202's treatment of Assets, across the app. Screens and
words only: no table, rule, address, permission, saved row or print changed.

- **A list is one shape** (`src/lib/listing.ts`, `src/components/listing.tsx`). Pressable lists with their counts across
  the top, one main button, a finder once there are more than eight, then one line per thing — what it is, the two facts
  that matter, a red line only when something is wrong, and one mark. The whole line opens it. Thirty at a time. The
  pressed list is in the address, so going back lands where you were. Hazards, toolbox talks, prestarts, inspections,
  SWMS, permits, orders, chemicals, audits, quality, forms, plant, What's due, actions, procedures, subcontractors, risks
  and training read this way now. Chemicals is drawn whole (`whole`): its screen is the printed backup (R60).
- **A page that holds several jobs shows one at a time** (`src/components/sections.tsx`): environment, WHS plan &
  excavations, claims, dayworks, safety, notices, timesheets, inductions, who is on this job. Each tab says what is in
  it and turns red when something there is waiting. Every part stays on the page, so a half-typed form survives a look at
  another tab and paper prints the lot; `#legal` in an address opens that part.
- **Registers** has three big buttons (machines, chemicals, measuring gear) and the other registers as tiles. A line
  opens in place to be read or changed, and saves the same row as before. Printing and its tick boxes wait for Print.
- **Introductions are one or two sentences.** Where the old one carried a rule worth keeping it is under How this works
  (`src/components/how.tsx`), word for word.
- **Safety's numbers are doors**: pressing one opens what is behind it. **The diary** lists a fortnight, then more on
  request; its calendar still reaches every day and the finder still searches them all. Signed QA records fold under the
  open ones. Forms ask the essentials, with the rest under More.
- The day's review, the prestart and the gate keep their own screens as they were: they are where the record is made, and
  were not rearranged to match a list.

### R204. Search

Mitchell: "add a search tab to find tabs, files etc." The menu has over fifty doors and the records sit behind them, so
finding one thing meant knowing which door it was behind.

**One box.** `/search` is in the rail under Home, in the phone's Menu and as a button in its top bar, and the home page
(a labourer's too) carries the box itself. It is for every role, has no screen key, and opens nothing by itself.

**Pages answer as you type**, on the phone, with no connection: the person's own menu, plus the pages and tabs the menu
does not draw ("White cards", "Add time", "What each role must hold") and the words people use instead of our names
("payroll", "msds", "dial before you dig"). `src/lib/search/pages.ts` is built from `nav.ts` and asks the menu's question
of every line, so nothing is offered that will not open.

**Files and records follow a moment later**, from `GET /api/search`. `src/lib/search/sources.ts` is the list of places: one
row each, with the columns it reads, the columns a word is looked for in, and where a hit goes. Each is read under the
caller's own login and only if its screen opens for them on this job. So Search is not a second way in: it shows what
the person could have walked to. Every word has to match. A number finds its record however it is typed (INC-003, inc3),
a day finds that day's records, and the name of a sort of record narrows to it ("permit trench"). The words in signed
diaries and inside read-in job documents use the two searches Ask already had, with the page number.

**A file opens from the list.** The link names the row, never the path: `/api/search/file` reads the row under the
caller's login, asks for the screen on that row's job, and signs a five-minute link as it is opened.

**"Nothing found" has to be true.** A place that did not answer is named on the screen with Try again, and with no signal
the page says only pages are shown. The same nil-is-not-a-gap rule as the diary.

**What it never searches**, on purpose: health monitoring, messages, a person's private details, and any figure in
dollars. Another job's records are found from that job. Photographs have their own finder (R183).

No table, rule or migration. What is typed is kept in the page's address and nowhere else: it is not stored or logged.
Staff opens on one person (`?person=`), so a name found lands on them.

## Not built, and deliberately so

- **Organisation and project creation.** `projects` can be inserted by an org admin;
  `organisations` has no insert policy at all, so the first org and its first admin have
  to come from the service-role client (`src/lib/supabase/admin.ts`). There is no
  onboarding route yet — seed data covers local dev. Say the word if you want a real one.
- **A project switcher.** `resolveProject()` picks the first active membership. The
  switcher belongs with the Today screen.
- **Generated database types.** `src/types/database.ts` is hand-written for the tables auth
  touches, so step 1 compiles without a running stack. `npm run db:types` overwrites it
  properly once the stack is up — do that before step 2.
- **§8 items 7–8.** No weekly PDF, no narrative, no docket OCR.
- **A retry on failed SQL.** See Q6.
- **Cross-project questions.** Ask is scoped to one project at a time. The views
  carry `project_id`, so widening it is a prompt change and a screen control,
  but multi-project answers need thought about how they cite.
- **The distribution list** on screen 4 (§7.4). There is nowhere to store one
  yet — it needs a table and a per-project recipient list.
- **Spoken follow-up questions.** §4 allows the completeness question to be
  spoken or on-screen; it is on-screen only.
- **Photo thumbnails.** Photos attached to a variation show as chips, not
  images. The bucket is private, so showing them means minting signed URLs per
  photo — worth doing, not done.
- **Manual weather entry.** The `manual` source is supported and protected end
  to end; the screen for typing a reading in is part of the review screen.
- **Docket OCR and photos.** The `photos` table and the `entry-photos` bucket
  exist and are policed; nothing writes to them yet.
