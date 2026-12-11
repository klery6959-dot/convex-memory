-- Convex Memory — Capture Ingestion v1
-- Repository-only migration. This migration has NOT been applied. Do not apply to hosted Supabase without explicit approval.
-- One RPC call is one PostgreSQL transaction: any raised exception rolls back the full batch.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create or replace function public.ingest_capture_batch(
  p_owner_id uuid,
  p_source_id uuid,
  p_external_event_id text,
  p_payload_sha256 text,
  p_source_occurred_at timestamptz,
  p_event_metadata jsonb,
  p_source_cursor jsonb,
  p_conversation jsonb,
  p_messages jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_source_enabled boolean;
  v_event_id uuid;
  v_existing_payload_sha256 text;
  v_conversation_id uuid;
  v_source_conversation_id text;
  v_item jsonb;
  v_content text;
  v_role text;
  v_content_sha256 text;
  v_source_message_id text;
  v_existing_message_sha256 text;
  v_sequence bigint;
  v_inserted integer := 0;
  v_duplicate_messages integer := 0;
  v_last_message_at timestamptz;
begin
  if p_owner_id is null or p_source_id is null then
    raise exception using errcode = '22023', message = 'INVALID_OWNER_OR_SOURCE';
  end if;
  if p_external_event_id is null or length(p_external_event_id) = 0 then
    raise exception using errcode = '22023', message = 'EXTERNAL_EVENT_ID_REQUIRED';
  end if;
  if p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'INVALID_PAYLOAD_SHA256';
  end if;
  if coalesce(jsonb_typeof(p_conversation), '') <> 'object'
     or coalesce(jsonb_typeof(p_messages), '') <> 'array'
     or jsonb_array_length(p_messages) < 1
     or jsonb_array_length(p_messages) > 100 then
    raise exception using errcode = '22023', message = 'INVALID_BATCH_SHAPE';
  end if;
  if jsonb_typeof(coalesce(p_event_metadata, '{}'::jsonb)) <> 'object'
     or jsonb_typeof(coalesce(p_source_cursor, '{}'::jsonb)) <> 'object' then
    raise exception using errcode = '22023', message = 'INVALID_EVENT_METADATA_OR_CURSOR';
  end if;

  select s.is_enabled into v_source_enabled
    from public.capture_sources s
   where s.id = p_source_id and s.owner_id = p_owner_id
   for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'SOURCE_NOT_FOUND';
  end if;
  if not v_source_enabled then
    raise exception using errcode = 'P0001', message = 'SOURCE_DISABLED';
  end if;

  insert into public.capture_events (
    owner_id, source_id, external_event_id, event_type,
    payload_sha256, source_occurred_at, metadata
  )
  values (
    p_owner_id, p_source_id, p_external_event_id, 'message_created',
    p_payload_sha256, p_source_occurred_at, coalesce(p_event_metadata, '{}'::jsonb)
  )
  on conflict (owner_id, source_id, external_event_id)
    where external_event_id is not null
    do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select e.id, e.payload_sha256, e.conversation_id
      into v_event_id, v_existing_payload_sha256, v_conversation_id
      from public.capture_events e
     where e.owner_id = p_owner_id
       and e.source_id = p_source_id
       and e.external_event_id = p_external_event_id;
    if v_existing_payload_sha256 is distinct from p_payload_sha256 then
      raise exception using errcode = 'P0001', message = 'IDEMPOTENCY_PAYLOAD_CONFLICT';
    end if;
    return jsonb_build_object(
      'status', 'duplicate', 'event_id', v_event_id,
      'conversation_id', v_conversation_id,
      'inserted_messages', 0, 'duplicate_messages', 0
    );
  end if;

  v_source_conversation_id := nullif(p_conversation->>'source_conversation_id', '');
  if v_source_conversation_id is null then
    raise exception using errcode = '22023', message = 'SOURCE_CONVERSATION_ID_REQUIRED';
  end if;

  insert into public.conversations (
    owner_id, source_conversation_id, title, started_at, metadata
  )
  values (
    p_owner_id, v_source_conversation_id,
    nullif(p_conversation->>'title', ''),
    nullif(p_conversation->>'started_at', '')::timestamptz,
    coalesce(p_conversation->'metadata', '{}'::jsonb)
  )
  on conflict (owner_id, source_conversation_id)
  where source_conversation_id is not null
  do update set
    title = coalesce(excluded.title, public.conversations.title),
    started_at = coalesce(public.conversations.started_at, excluded.started_at),
    metadata = public.conversations.metadata || excluded.metadata,
    updated_at = now()
  returning id into v_conversation_id;

  perform 1 from public.conversations c
   where c.id = v_conversation_id and c.owner_id = p_owner_id
   for update;

  update public.capture_events set conversation_id = v_conversation_id
   where id = v_event_id and owner_id = p_owner_id;

  for v_item in select value from jsonb_array_elements(p_messages)
  loop
    if jsonb_typeof(v_item) <> 'object'
       or jsonb_typeof(v_item->'content') <> 'string'
       or jsonb_typeof(v_item->'role') <> 'string' then
      raise exception using errcode = '22023', message = 'INVALID_MESSAGE_SHAPE';
    end if;

    v_content := v_item->>'content';
    v_role := v_item->>'role';
    v_content_sha256 := v_item->>'content_sha256';
    v_source_message_id := nullif(v_item->>'source_message_id', '');

    if length(v_role) < 1 or length(v_role) > 64 then
      raise exception using errcode = '22023', message = 'INVALID_MESSAGE_ROLE';
    end if;
    if v_content_sha256 is null
       or v_content_sha256 !~ '^[0-9a-f]{64}$'
       or encode(extensions.digest(convert_to(v_content, 'UTF8'), 'sha256'), 'hex') <> v_content_sha256 then
      raise exception using errcode = '22023', message = 'MESSAGE_SHA256_MISMATCH';
    end if;
    if jsonb_typeof(coalesce(v_item->'metadata', '{}'::jsonb)) <> 'object' then
      raise exception using errcode = '22023', message = 'INVALID_MESSAGE_METADATA';
    end if;

    if v_source_message_id is not null then
      select m.content_sha256 into v_existing_message_sha256
        from public.messages m
       where m.owner_id = p_owner_id
         and m.conversation_id = v_conversation_id
         and m.source_message_id = v_source_message_id;
      if found then
        if v_existing_message_sha256 <> v_content_sha256 then
          raise exception using errcode = 'P0001', message = 'SOURCE_MESSAGE_PAYLOAD_CONFLICT';
        end if;
        v_duplicate_messages := v_duplicate_messages + 1;
        continue;
      end if;
    end if;

    select coalesce(max(m.sequence), 0) + 1 into v_sequence
      from public.messages m
     where m.owner_id = p_owner_id and m.conversation_id = v_conversation_id;

    insert into public.messages (
      owner_id, conversation_id, sequence, role, content, content_sha256,
      source_message_id, source_created_at, metadata
    )
    values (
      p_owner_id, v_conversation_id, v_sequence, v_role, v_content,
      v_content_sha256, v_source_message_id,
      nullif(v_item->>'source_created_at', '')::timestamptz,
      coalesce(v_item->'metadata', '{}'::jsonb)
    );

    insert into public.message_search (message_id, owner_id, conversation_id, search_vector)
    select m.id, p_owner_id, v_conversation_id, to_tsvector('simple', v_content)
      from public.messages m
     where m.owner_id = p_owner_id
       and m.conversation_id = v_conversation_id
       and m.sequence = v_sequence;

    v_inserted := v_inserted + 1;
    if nullif(v_item->>'source_created_at', '') is not null then
      v_last_message_at := greatest(
        coalesce(v_last_message_at, '-infinity'::timestamptz),
        (v_item->>'source_created_at')::timestamptz
      );
    end if;
  end loop;

  update public.conversations
     set last_message_at = greatest(
           coalesce(last_message_at, '-infinity'::timestamptz),
           coalesce(v_last_message_at, now())
         ),
         updated_at = now()
   where id = v_conversation_id and owner_id = p_owner_id;

  update public.capture_sources
     set last_received_at = now(),
         cursor = coalesce(p_source_cursor, cursor),
         updated_at = now()
   where id = p_source_id and owner_id = p_owner_id;

  return jsonb_build_object(
    'status', 'inserted', 'event_id', v_event_id,
    'conversation_id', v_conversation_id,
    'inserted_messages', v_inserted,
    'duplicate_messages', v_duplicate_messages
  );
end;
$function$;

revoke all on function public.ingest_capture_batch(
  uuid, uuid, text, text, timestamptz, jsonb, jsonb, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.ingest_capture_batch(
  uuid, uuid, text, text, timestamptz, jsonb, jsonb, jsonb, jsonb
) to service_role;

comment on function public.ingest_capture_batch(
  uuid, uuid, text, text, timestamptz, jsonb, jsonb, jsonb, jsonb
) is 'Trusted backend-only atomic ingestion; writes commit or roll back together.';
