-- Convex Memory — Database Foundation v1
-- Prepared for repository review only. This migration has NOT been applied.
-- Raw message content is stored once in public.messages; search index stores tokens only.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete restrict,
  source_conversation_id text,
  title text,
  started_at timestamptz,
  last_message_at timestamptz,
  completeness text not null default 'unknown'
    check (completeness in ('complete', 'partial', 'unknown')),
  completeness_evidence jsonb not null default '{}'::jsonb
    check (
      jsonb_typeof(completeness_evidence) = 'object'
      and (
        completeness <> 'complete'
        or (
          coalesce(
            completeness_evidence->>'evidence_type' in ('source_manifest', 'source_checkpoint'),
            false
          )
          and nullif(btrim(completeness_evidence->>'source_reference'), '') is not null
        )
      )
    ),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create unique index conversations_owner_source_uq
  on public.conversations (owner_id, source_conversation_id)
  where source_conversation_id is not null;
create index conversations_owner_updated_idx
  on public.conversations (owner_id, updated_at desc, id desc);
create index conversations_owner_started_idx
  on public.conversations (owner_id, started_at desc, id desc);

create table public.capture_sources (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete restrict,
  source_key text not null,
  adapter_type text not null
    check (adapter_type in ('native_api', 'webhook', 'authorized_connector', 'export_import', 'manual')),
  adapter_version text,
  display_name text not null,
  is_enabled boolean not null default true,
  cursor jsonb not null default '{}'::jsonb
    check (jsonb_typeof(cursor) = 'object'),
  last_received_at timestamptz,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  unique (owner_id, source_key)
);

create index capture_sources_owner_enabled_idx
  on public.capture_sources (owner_id, is_enabled, updated_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete restrict,
  conversation_id uuid not null,
  sequence bigint not null check (sequence > 0),
  role text not null check (length(role) between 1 and 64),
  content text not null,
  content_sha256 char(64) not null
    check (content_sha256 ~ '^[0-9a-f]{64}$'),
  source_message_id text,
  source_created_at timestamptz,
  captured_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  unique (owner_id, conversation_id, sequence),
  unique (id, owner_id, conversation_id),
  foreign key (conversation_id, owner_id)
    references public.conversations (id, owner_id) on delete restrict
);

create index messages_owner_conversation_sequence_idx
  on public.messages (owner_id, conversation_id, sequence);
create index messages_owner_captured_idx
  on public.messages (owner_id, captured_at desc);
create unique index messages_source_id_uq
  on public.messages (owner_id, conversation_id, source_message_id)
  where source_message_id is not null;

create or replace function private.reject_message_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'messages are immutable; % is prohibited', tg_op
    using errcode = '55000';
end;
$$;

revoke all on function private.reject_message_mutation() from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.reject_message_mutation() to service_role;

create trigger messages_reject_update_delete
before update or delete on public.messages
for each row execute function private.reject_message_mutation();

create table public.capture_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete restrict,
  source_id uuid not null,
  conversation_id uuid,
  external_event_id text
    check (external_event_id is null or length(external_event_id) > 0),
  event_type text not null
    check (event_type in ('message_created', 'message_edited', 'message_deleted', 'conversation_snapshot', 'sync_checkpoint')),
  payload_sha256 char(64)
    check (payload_sha256 is null or payload_sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz not null default now(),
  source_occurred_at timestamptz,
  completeness_observation text
    check (completeness_observation is null or completeness_observation in ('complete', 'partial', 'unknown')),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  foreign key (source_id, owner_id)
    references public.capture_sources (id, owner_id) on delete restrict,
  foreign key (conversation_id, owner_id)
    references public.conversations (id, owner_id) on delete restrict,
  unique (id, owner_id)
);

create unique index capture_events_external_id_uq
  on public.capture_events (owner_id, source_id, external_event_id)
  where external_event_id is not null;
create index capture_events_owner_received_idx
  on public.capture_events (owner_id, received_at desc, id desc);
create index capture_events_conversation_idx
  on public.capture_events (owner_id, conversation_id, received_at desc)
  where conversation_id is not null;

create table public.integrity_checks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete restrict,
  conversation_id uuid not null,
  message_id uuid not null,
  expected_sha256 char(64) not null
    check (expected_sha256 ~ '^[0-9a-f]{64}$'),
  observed_sha256 char(64) not null
    check (observed_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null
    check (
      (status = 'passed' and expected_sha256 = observed_sha256)
      or (status = 'failed' and expected_sha256 <> observed_sha256)
    ),
  checked_at timestamptz not null default now(),
  checker_version text,
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  foreign key (message_id, owner_id, conversation_id)
    references public.messages (id, owner_id, conversation_id) on delete restrict
);

create index integrity_checks_owner_checked_idx
  on public.integrity_checks (owner_id, checked_at desc, id desc);
create index integrity_checks_message_idx
  on public.integrity_checks (owner_id, message_id, checked_at desc);

create table public.message_search (
  message_id uuid not null,
  owner_id uuid not null references auth.users (id) on delete restrict,
  conversation_id uuid not null,
  search_vector tsvector not null,
  indexed_at timestamptz not null default now(),
  index_version integer not null default 1 check (index_version > 0),
  primary key (message_id),
  foreign key (message_id, owner_id, conversation_id)
    references public.messages (id, owner_id, conversation_id) on delete restrict
);

create index message_search_vector_gin_idx
  on public.message_search using gin (search_vector);
create index message_search_owner_conversation_idx
  on public.message_search (owner_id, conversation_id, message_id);

alter table public.conversations enable row level security;
alter table public.capture_sources enable row level security;
alter table public.messages enable row level security;
alter table public.capture_events enable row level security;
alter table public.integrity_checks enable row level security;
alter table public.message_search enable row level security;

revoke all on public.conversations, public.capture_sources, public.messages,
  public.capture_events, public.integrity_checks, public.message_search
  from public, anon, authenticated, service_role;

-- The dashboard/client is read-only. All writes go through the authenticated backend.
-- The backend derives owner_id from the validated session before using its server-only key.
grant select on public.conversations to authenticated;
grant select on public.capture_sources to authenticated;
grant select on public.messages to authenticated;
grant select on public.capture_events to authenticated;
grant select on public.integrity_checks to authenticated;
grant select on public.message_search to authenticated;

-- Explicit server-side privileges. The service_role key must remain backend-only.
-- UPDATE is column-scoped where mutable operational state is expected.
grant select, insert on public.conversations to service_role;
grant update (title, last_message_at, completeness, completeness_evidence, metadata, updated_at)
  on public.conversations to service_role;

grant select, insert on public.capture_sources to service_role;
grant update (display_name, adapter_version, is_enabled, cursor, last_received_at, metadata, updated_at)
  on public.capture_sources to service_role;

grant select, insert on public.messages to service_role;
grant select, insert on public.capture_events to service_role;
grant select, insert on public.integrity_checks to service_role;
grant select, insert, update, delete on public.message_search to service_role;

create policy conversations_select_own
  on public.conversations for select to authenticated
  using ((select auth.uid()) is not null and owner_id = (select auth.uid()));
create policy capture_sources_select_own
  on public.capture_sources for select to authenticated
  using ((select auth.uid()) is not null and owner_id = (select auth.uid()));
create policy messages_select_own
  on public.messages for select to authenticated
  using ((select auth.uid()) is not null and owner_id = (select auth.uid()));
create policy capture_events_select_own
  on public.capture_events for select to authenticated
  using ((select auth.uid()) is not null and owner_id = (select auth.uid()));
create policy integrity_checks_select_own
  on public.integrity_checks for select to authenticated
  using ((select auth.uid()) is not null and owner_id = (select auth.uid()));
create policy message_search_select_own
  on public.message_search for select to authenticated
  using ((select auth.uid()) is not null and owner_id = (select auth.uid()));

comment on table public.messages is
  'Append-only original message records. Content is stored once; updates and deletes are blocked by trigger.';
comment on table public.message_search is
  'Derived, rebuildable search vectors only; does not duplicate original message content.';
comment on column public.messages.content_sha256 is
  'Lowercase SHA-256 hex digest computed by the trusted ingestion backend over the exact received UTF-8 content bytes.';
comment on column public.conversations.completeness is
  'Evidence-based capture completeness; never infer complete without source manifest/checkpoint evidence.';
