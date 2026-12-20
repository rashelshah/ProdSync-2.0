-- 038_passkeys_and_user_profiles.sql
-- WebAuthn / FIDO2 Passkeys & User Profiles with strict Row-Level Security.

create table if not exists public.user_passkeys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  credential_id text not null unique,
  public_key text not null,
  counter bigint not null default 0 check (counter >= 0),
  transports text[] not null default '{}'::text[],
  device_name text not null,
  aaguid text,
  last_used_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_user_passkeys_user_created
  on public.user_passkeys (user_id, created_at desc);

alter table public.user_passkeys enable row level security;
alter table public.user_passkeys force row level security;

drop policy if exists user_passkeys_select_own on public.user_passkeys;
create policy user_passkeys_select_own
on public.user_passkeys
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists user_passkeys_update_own_name on public.user_passkeys;
create policy user_passkeys_update_own_name
on public.user_passkeys
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists user_passkeys_delete_own on public.user_passkeys;
create policy user_passkeys_delete_own
on public.user_passkeys
for delete
to authenticated
using (auth.uid() = user_id);

create or replace function public.enforce_passkey_rename_only()
returns trigger
language plpgsql
as $$
begin
  -- Authenticated callers via Supabase RLS may rename device_name only;
  -- service_role updates counter and last_used_at on login verification.
  if coalesce(auth.role(), '') = 'authenticated' then
    if new.id is distinct from old.id
      or new.user_id is distinct from old.user_id
      or new.credential_id is distinct from old.credential_id
      or new.public_key is distinct from old.public_key
      or new.counter is distinct from old.counter
      or new.transports is distinct from old.transports
      or new.aaguid is distinct from old.aaguid
      or new.last_used_at is distinct from old.last_used_at
      or new.created_at is distinct from old.created_at then
      raise exception 'Only device_name can be modified by authenticated users.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_passkey_rename_only on public.user_passkeys;
create trigger trg_enforce_passkey_rename_only
  before update on public.user_passkeys
  for each row
  execute function public.enforce_passkey_rename_only();

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  display_handle text,
  phone text,
  city text,
  timezone text,
  primary_department text,
  role_title text,
  bio text,
  emergency_contact_name text,
  emergency_contact_phone text,
  avatar_storage_path text,
  preferences jsonb not null default '{
    "theme": "system",
    "currency": "INR",
    "time_format": "12h",
    "reduced_motion": false,
    "notifications": {
      "join_requests": true,
      "continuity_uploads": true,
      "budget_alerts": true,
      "security_alerts": true
    }
  }'::jsonb,
  updated_at timestamptz not null default timezone('utc', now()),
  constraint user_profiles_preferences_object check (jsonb_typeof(preferences) = 'object')
);

alter table public.user_profiles enable row level security;
alter table public.user_profiles force row level security;

drop policy if exists user_profiles_select_own on public.user_profiles;
create policy user_profiles_select_own
on public.user_profiles
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists user_profiles_insert_own on public.user_profiles;
create policy user_profiles_insert_own
on public.user_profiles
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists user_profiles_update_own on public.user_profiles;
create policy user_profiles_update_own
on public.user_profiles
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
