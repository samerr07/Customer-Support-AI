-- Customer Support AI Assistant — schema
-- Run this in the Supabase SQL Editor (or via `supabase db push` with this
-- file as a migration). Designed to be idempotent-ish for local re-runs.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- customers
-- ---------------------------------------------------------------------------
create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- conversations
-- ---------------------------------------------------------------------------
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'escalated', 'resolved')),
  created_at timestamptz not null default now()
);

create index if not exists idx_conversations_customer on conversations(customer_id);
create index if not exists idx_conversations_status on conversations(status);

-- ---------------------------------------------------------------------------
-- messages
-- ---------------------------------------------------------------------------
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender text not null check (sender in ('customer', 'ai', 'agent', 'system')),
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation on messages(conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- classifications
-- One row per classified customer message. Kept separate from `messages` so
-- we can store confidence/reasoning without bloating the chat-rendering path,
-- and so classifier misfires are auditable independent of the message text.
-- ---------------------------------------------------------------------------
create table if not exists classifications (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references messages(id) on delete cascade,
  category text not null check (category in ('general_question', 'technical_issue', 'billing', 'urgent')),
  confidence numeric(3, 2) not null check (confidence >= 0 and confidence <= 1),
  reasoning text,
  created_at timestamptz not null default now()
);

create index if not exists idx_classifications_message on classifications(message_id);

-- ---------------------------------------------------------------------------
-- escalations
-- One row per conversation escalation. The unique constraint on
-- conversation_id is the real dedupe guard: even if two requests race, the
-- database rejects the second insert (error code 23505), so the n8n webhook
-- can only ever be triggered once per conversation from this path.
-- ---------------------------------------------------------------------------
create table if not exists escalations (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade unique,
  category text,
  reason text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- This demo's Express backend uses the Supabase *service role* key, which
-- bypasses RLS entirely — the backend is the only thing that talks to
-- Supabase. RLS is still enabled here as a safety net in case an anon/public
-- key is ever used against this schema directly (e.g. from the browser).
-- No permissive policies are added, so anon/authenticated access is denied
-- by default until a real auth model is designed.
-- ---------------------------------------------------------------------------
alter table customers enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table classifications enable row level security;
alter table escalations enable row level security;
