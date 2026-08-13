# Customer Support AI Assistant

A small customer-support system for a SaaS product: a customer sends a
message, an LLM classifies it into one of four categories, answers it when
that's safe to do, and escalates to a human — with a real n8n automation
firing a notification — when it isn't.

Built for the Software Development Intern technical challenge.

**[▶ Demo video](#)** — *https://youtu.be/AcbmZ_O1YLo* a 3–5 min walkthrough of the app
running end to end: a question getting auto-answered, a billing question
escalating, and the n8n notification landing live.

---
<img width="1920" height="1080" alt="Screenshot (1301)" src="https://github.com/user-attachments/assets/a2b46c5b-9d87-449c-ad74-b54bcb6c74e9" />
<img width="1920" height="1080" alt="Screenshot (1300)" src="https://github.com/user-attachments/assets/2990ed53-3afd-41b9-a12a-7676c12d383c" />



## Contents

- [Stack & architecture](#stack--architecture)
- [Project layout](#project-layout)
- [Setup](#setup)
- [Data model](#data-model)
- [Key technical decisions](#key-technical-decisions)
- [The n8n automation, in detail](#the-n8n-automation-in-detail)
- [Assumptions](#assumptions)
- [Issues found and fixed while building this](#issues-found-and-fixed-while-building-this)
- [What I'd improve with another week](#what-id-improve-with-another-week)
- [Questions to answer](#questions-to-answer)

---

## Stack & architecture

| Layer      | Choice                                                    |
|------------|-------------------------------------------------------------|
| Frontend   | React (Vite) + Tailwind CSS v4                               |
| Backend    | Node.js + Express (REST API)                                 |
| Database   | Supabase (Postgres)                                           |
| AI         | Google Gemini via its OpenAI-compatible endpoint (works identically with OpenAI directly — see [Assumptions](#assumptions)) |
| Automation | n8n (webhook-triggered escalation notification)              |

The frontend never talks to Supabase or the LLM directly — it only calls the
Express backend, which holds the Supabase service-role key and the LLM API
key. That keeps secrets out of the browser bundle and gives one place to
enforce validation, retries, and the escalation/dedupe logic.

```
customer types message
        │
        ▼
  React UI  ──POST /api/conversations/:id/messages──►  Express API
                                                            │
                                                            ├─► Supabase (store message)
                                                            ├─► LLM (classify)
                                                            ├─► Supabase (store classification)
                                                            │
                                              ┌── safe to auto-answer? ──┐
                                              │ yes                  no │
                                              ▼                         ▼
                                   LLM (grounded response)     mark conversation
                                   Supabase (store AI message)  'escalated' in Supabase
                                                                  Supabase (store escalation,
                                                                            unique per conversation)
                                                                  n8n webhook (notify)
```

---

## Project layout

```
client/     React + Vite + Tailwind frontend
server/     Express backend (Supabase + LLM + n8n integration)
supabase/   schema.sql — run this in the Supabase SQL editor
n8n/        escalation-workflow.json — import into n8n, plus its own README
```

---

## Setup

Three services need to run at once: the frontend, the backend, and n8n.
Each gets its own terminal.

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Open the SQL editor and run `supabase/schema.sql`.
3. Settings → API Keys → copy the Project URL and the **secret / service_role**
   key — **not** the anon/publishable one. (Newer Supabase projects label
   these "publishable" and "secret" instead of the older "anon" and
   "service_role" — grab whichever one is explicitly marked secret/private.
   Using the wrong one causes every write to fail with a Row Level Security
   error, since the schema deliberately grants no access to the public key.)

### 2. n8n

1. Run it locally for development: `npx n8n` (starts at `http://localhost:5678`,
   no account needed beyond a local login on first run). For anything a
   recruiter needs to reach without your machine running, use
   [n8n Cloud](https://n8n.io)'s free trial instead, or self-host — see
   `n8n/README.md`.
2. Import `n8n/escalation-workflow.json`.
3. Point the notification step at something real (Slack node with
   credentials) or something quick to verify (an HTTP Request node posting
   to a fresh [webhook.site](https://webhook.site) URL — no signup needed,
   shows every incoming request live). Full node-by-node config in
   [The n8n automation, in detail](#the-n8n-automation-in-detail) below.
4. Activate the workflow (top-right toggle). Copy the Webhook node's
   **Production URL** (not the Test URL — Test URLs only work once, right
   after clicking "Execute workflow").

### 3. Backend

```bash
cd server
cp .env.example .env
# fill in SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY,
# OPENAI_MODEL, OPENAI_BASE_URL, N8N_ESCALATION_WEBHOOK_URL
npm install
npm run dev
# → http://localhost:8787 — confirm with a browser visit to /health
```

### 4. Frontend

```bash
cd client
cp .env.example .env
# VITE_API_URL should point at the backend, e.g. http://localhost:8787
npm install
npm run dev
# → http://localhost:5173
```

Open the frontend, click **+ New**, and send the example message from the
brief:

> I'm unable to log in. I tried resetting my password twice but I still
> haven't received the email.

It should classify as `technical_issue` and get answered from the knowledge
base. Then try a billing question — it should escalate, and (if n8n is
wired up) trigger a real notification.

---

## Data model

- **customers** — one row per customer email
- **conversations** — belongs to a customer; `status` is `open`, `escalated`,
  or `resolved`
- **messages** — chat log; `sender` is `customer`, `ai`, `agent`, or `system`
- **classifications** — one row per classified customer message: `category`,
  `confidence`, `reasoning` — kept separate from `messages` so misfires are
  auditable without touching chat rendering. Related to `messages`, not
  `conversations`, directly (matters — see [Issues found](#issues-found-and-fixed-while-building-this))
- **escalations** — one row per escalated conversation; `conversation_id` is
  **unique**, which is the real dedupe guard (see below)

Full DDL in `supabase/schema.sql`.

---

## Key technical decisions

**Classification uses structured JSON output**, constrained to the four
category strings via a JSON schema, plus a `confidence` score. The backend
still re-validates the parsed category against the allowed enum before
trusting it — a schema is a strong hint to the model, not a guarantee.

**Escalation rule** — a message is escalated if *any* of:
- classification failed outright (API error or malformed output), or
- category is `urgent`, or
- category is `billing`, or
- `confidence` is below `0.55`

**AI responses are grounded in a small hard-coded knowledge base**
(`server/src/lib/knowledgeBase.js`) via simple keyword-overlap retrieval —
deliberately not a vector DB, since the brief asks not to over-engineer this.
The system prompt explicitly tells the model to say it's unsure rather than
invent product behavior when the retrieved context doesn't answer the
question.

**Reliability / failure handling:**
- LLM calls retry once with a short backoff before being treated as a
  failure.
- A classifier failure (network error, timeout, or malformed/invalid JSON)
  doesn't block the customer — it **escalates by default** rather than
  guessing.
- If classification succeeds but the follow-up response-generation call
  fails, the conversation is escalated at that point instead of returning a
  broken or empty reply.
- **Duplicate escalation** is prevented at two levels: the API checks for an
  existing escalation row before inserting one, and `escalations
  .conversation_id` has a **unique constraint** as the real backstop — if two
  requests for the same conversation race each other, the database rejects
  the second insert (Postgres error `23505`) and the API treats that the same
  as "already escalated" rather than firing a second notification.
- The n8n notification call itself is wrapped so it can **never** crash the
  request that triggered it — a failed or misconfigured notification means
  the customer still gets escalated correctly, just without the outbound
  alert (logged, not silently lost).

---

## The n8n automation, in detail

The workflow (`n8n/escalation-workflow.json`) is: **Webhook → validate
payload → format message → notify → respond**.

```
Webhook ──► Has Conversation ID? ──true──► Format Notification ──► HTTP Request ──► Respond OK
                    │
                    └──false──► Respond Bad Request
```

The backend calls the webhook with:

```json
{
  "conversation_id": "uuid",
  "customer_message": "the message that triggered escalation",
  "classification": { "category": "billing", "confidence": 0.42, "reasoning": "..." },
  "reason": "human-readable reason",
  "escalated_at": "ISO timestamp"
}
```

**Configuring the notification step:** delete the placeholder node and add
an **HTTP Request** node — Method `POST`, URL = your Slack webhook /
webhook.site URL, **Send Body** on, Body Content Type `JSON`, **Specify
Body → Using Fields Below** (not "Using JSON" — see why in the issues log
below), one field named `text` with value `{{ $json.notification_text }}`.

For a real submission, swap that for Slack: same HTTP Request node approach
works with Slack's incoming webhook URL, or use n8n's native Slack node with
OAuth credentials for a nicer message format.

---

## Assumptions

- **Used Google Gemini instead of OpenAI directly**, via Gemini's
  OpenAI-compatible endpoint (`https://generativelanguage.googleapis.com/v1beta/openai/`).
  This is covered by the brief's "OpenAI, Claude, or **another suitable
  LLM**" — I made this call to avoid requiring a paid API account for a
  take-home demo. Because Gemini exposes an OpenAI-compatible surface, the
  code itself is provider-agnostic: `server/src/lib/ai.js` uses the
  `openai` SDK with a configurable `baseURL`, and switching back to OpenAI
  directly is a pure `.env` change, no code edit.
- **Billing is always escalated**, even if the classifier is confident.
  Answering a real billing question usually needs account-specific data
  (invoices, payment method, plan history) this demo doesn't have access to,
  so pretending the AI can resolve it would be worse than routing it to a
  human immediately.
- Authentication is out of scope — conversations are identified by customer
  email only, entered through the "New conversation" form. A real product
  would tie this to a logged-in session.
- One n8n workflow, one notification channel is enough to demonstrate the
  automation; production would likely route by category/urgency.
- The knowledge base is intentionally small and hard-coded rather than
  pulled from real docs — the brief says not to over-engineer this part.

---

## Issues found and fixed while building this

Left in on purpose, not cleaned up — these were real bugs hit while
integrating three separate services together, and how they got isolated and
fixed is arguably more representative of the actual work than the
happy-path code.

1. **Supabase key confusion.** Newer Supabase projects use "publishable"/
   "secret" key naming instead of the older "anon"/"service_role" naming.
   Grabbing the wrong one caused every insert to fail with a Row Level
   Security violation, since the schema deliberately grants the public key
   zero access.
2. **`@supabase/supabase-js` crashing on Node 20.** The client eagerly
   initializes a realtime/WebSocket connection even though this app never
   uses realtime subscriptions. Node 20 has no built-in global `WebSocket`
   (that only landed in Node 22), so the client threw on startup. Fixed by
   passing the `ws` package explicitly as the realtime transport.
3. **A Supabase query assumed the wrong foreign key.** `classifications`
   has a foreign key to `messages`, not `conversations` — querying it
   nested directly off `conversations` returned a PostgREST "no
   relationship found" error. Fixed by nesting it correctly under
   `messages` and flattening the result in JS.
4. **A one-to-one Supabase relation returns an object, not an array.**
   `escalations.conversation_id` is `unique`, so Supabase infers a to-one
   relationship and returns `conversation.escalations` as a single object
   (or `null`) instead of an array — breaking code that assumed `[...(x ||
   [])]` always works. Fixed with a small `asArray()` normalizer.
5. **Gemini model deprecation.** `gemini-2.5-flash` started returning 404s
   ahead of its officially announced shutdown date. Not a code bug, but a
   reminder to pin and periodically verify the exact model name in use
   rather than assuming a previously-working model string stays valid.
6. **n8n: Webhook node response-mode mismatch.** The workflow had explicit
   `Respond to Webhook` nodes downstream, but the trigger was configured to
   respond immediately instead of deferring to them — n8n rejected this
   combination outright ("Webhook node not correctly configured"). Fixed by
   setting the Webhook node's `Respond` field to `Using 'Respond to
   Webhook' Node`.
7. **n8n: incoming POST body is nested under `$json.body`.** Every
   downstream node expression (the IF condition, the message formatter) was
   written assuming the payload fields were flat on `$json`, e.g.
   `$json.conversation_id`. n8n actually nests the raw POST body one level
   deeper. Every field always looked missing as a result. Fixed by updating
   every expression to `$json.body.<field>`.
8. **n8n: hand-written JSON body broke on special characters.** The HTTP
   Request node's body was a hand-typed JSON string with the formatted
   message substituted in via `{{ }}`; since that message contains quotes
   and newlines, the substitution produced invalid JSON at request time.
   Fixed by switching from "Using JSON" to "Using Fields Below", which lets
   n8n serialize and escape the value correctly instead of relying on
   manually-safe string interpolation.

---

## What I'd improve with another week

- Replace keyword-overlap retrieval with real embeddings + `pgvector` in
  Supabase, so the knowledge base can scale past a handful of hard-coded
  entries.
- Add a lightweight agent-facing view (list of escalated conversations with
  a reply box), instead of only the customer-facing chat.
- Add a scheduled n8n job that periodically checks for escalations where the
  notification never succeeded and retries it, closing the gap noted in
  `n8n/README.md`.
- Streaming AI responses in the UI instead of waiting for the full
  completion.
- Real auth (Supabase Auth) instead of email-as-identity.
- Tests around the escalation decision logic specifically, since that's the
  part where a bug would have the worst consequences (either escalating
  everything, or auto-answering things it shouldn't).
- Pin the exact LLM model version in a way that fails loudly (a startup
  health check that pings the model) instead of failing silently mid-demo,
  given how often the deprecated-model issue above could recur.

---

## Questions to answer

### 1. A technical problem I personally got stuck on


The trickiest bug was in the n8n escalation workflow, and it took three
separate fixes before I understood what was actually going on.

I'd wired the backend to POST to n8n's webhook whenever a conversation
escalated, and built the n8n workflow with an IF node checking whether
`conversation_id` was present before doing anything else. Every single
request — even ones I could see contained a valid `conversation_id` in the
body — took the "false" branch and came back with `"error": "missing
conversation_id"`. My first assumption was that the backend wasn't actually
sending the field, so I spent time re-checking the fetch call and logging
the outgoing payload — it was there, correctly formed, every time.

I used Claude to help narrow it down once my own checks came up clean, and
the fix turned out to be something I wouldn't have guessed on my own: n8n
nests an incoming webhook's JSON body under `$json.body.*`, not directly on
`$json.*`. My IF node condition was written as `$json.conversation_id`,
which was always empty — not because the data wasn't arriving, but because
I was reading it from the wrong place in n8n's own data structure. I
confirmed this by opening n8n's Executions tab and inspecting the actual
input the IF node received, rather than continuing to guess from outside.
Once I saw the real shape of the data there, the fix was a one-line change
to `$json.body.conversation_id`.

Right after that, a second, related bug surfaced: my HTTP Request node had
a hand-written JSON body with the notification text substituted in via
`{{ }}`. Since that text contains quotes and line breaks, the substitution
produced broken JSON at request time, and n8n flagged it directly with
"JSON parameter needs to be valid JSON." I fixed this by switching the body
from a raw hand-typed JSON string to n8n's field-based body builder, which
handles escaping correctly instead of relying on the string being
JSON-safe by construction.

What I'd take from this: when a tool's own internal data shape doesn't
match my assumption, the fastest path isn't re-checking the sending side
again — it's inspecting the actual data at the point of failure, which n8n's
Executions view made possible.

### 2. What I actually worked on yesterday

I started by getting the React + Vite frontend and Express
backend running locally. Then i created a UI for Customer Support.
Where I m using React and Tailwind for this. I have created server 
folder for all backend code.I create Rest APis etc....connect with 
client and then run server on terminal to check its working or not

Next was wiring up Supabase: creating the project, running the schema, and
connecting the backend. 

I then worked on the LLM integration. Currently i don not have paid subscription
for LLM. So I m using Gemini for this. 


The last stretch was n8n — running it locally, importing the escalation
workflow, and debugging the three issues described in Q1 above, using n8n's
own Executions history to see exactly where each request was failing
instead of guessing blind.

Where I used AI tools: throughout, for diagnosing error messages I didn't
recognize, explaining *why* a fix worked rather than just what to change,
and for scaffolding the initial project structure. The debugging judgment
calls — what to check next, when a fix actually resolved the root cause
versus just moved the symptom — were mine, working through each error as it
came up in a real running environment rather than in the abstract.

### 3. If this chatbot started giving customers incorrect answers in production


1. **Check the `classifications` table** for the affected conversations —
   is the *category* wrong, or is the category right but the *generated
   response* wrong? Those point to different bugs (prompt/schema issue vs.
   knowledge-base/grounding issue).
2. **Check `confidence` values** on recent classifications — a spike in
   low-confidence classifications suggests a shift in the kind of messages
   coming in (e.g. a new feature launch generating a new class of question
   the prompt doesn't cover well).
3. **Check for a knowledge-base mismatch** — is the AI answering from a
   knowledge base entry that's now outdated, or answering questions with no
   relevant entry at all?
4. **Check for an upstream change** — did the model version change
   (as literally happened during this project with Gemini), or did a prompt
   change ship recently? Diff against the last known-good prompt/model.
5. **Check the escalation rate** alongside the accuracy drop — if
   escalations also dropped, the confidence threshold or category rules may
   be letting through cases that used to get routed to a human, which is
   often the same root cause from a different angle.
6. Once isolated, the fix is usually one of: adjust the prompt, raise the
   confidence threshold, add/correct a knowledge base entry, or (if
   model-version related) pin the model version explicitly.
