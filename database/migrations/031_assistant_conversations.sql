-- Migration 031: the AI assistant's chat history, one running conversation per user.
--
-- Only the backend (service role) reads and writes this table. Chats can mention budgets and other
-- project data, so the public key gets no access at all, not even read.

create table if not exists public.assistant_conversations (
  user_id uuid primary key references public.users(id) on delete cascade,
  -- The conversation in Gemini's format, replayed to the model on every message.
  contents jsonb not null default '[]'::jsonb,
  -- What the chat panel shows: [{ role: 'user' | 'assistant', text }].
  display jsonb not null default '[]'::jsonb,
  -- Tool results waiting for an action the browser runs (the budget import), or null.
  pending jsonb,
  updated_at timestamptz not null default now()
);

alter table public.assistant_conversations enable row level security;
revoke all on public.assistant_conversations from anon, authenticated;
