-- LinkedIn: (1) encrypted OAuth connection for the official Member Post Analytics API, (2) name from OAuth sign-in.

------------------------------------------------------------------------
-- linkedin_connections: one per user. The token is stored ONLY as AES-256-GCM ciphertext produced by the
-- server (key = TOKEN_ENCRYPTION_KEY, never in the database), so a database leak alone does not expose it.
------------------------------------------------------------------------
create table public.linkedin_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  access_token_enc text not null check (access_token_enc like 'v1.%'),
  expires_at timestamptz not null,
  scope text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_updated_at before update on public.linkedin_connections
  for each row execute function public.set_updated_at();

alter table public.linkedin_connections enable row level security;

create policy linkedin_connections_select_own on public.linkedin_connections for select to authenticated
  using ((select auth.uid()) = user_id);
create policy linkedin_connections_insert_own on public.linkedin_connections for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy linkedin_connections_update_own on public.linkedin_connections for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy linkedin_connections_delete_own on public.linkedin_connections for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.linkedin_connections from anon;

------------------------------------------------------------------------
-- Bootstrap: take the display name from password sign-up ("full_name") OR from OAuth providers ("name", or given+family).
------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  display_name text := coalesce(
    nullif(meta ->> 'full_name', ''),
    nullif(meta ->> 'name', ''),
    nullif(btrim(concat_ws(' ', meta ->> 'given_name', meta ->> 'family_name')), '')
  );
begin
  insert into public.profiles (id, full_name) values (new.id, left(display_name, 120))
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
