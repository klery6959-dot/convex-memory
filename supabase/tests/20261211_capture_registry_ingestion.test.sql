begin;

create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, email)
values
  ('11111111-1111-4111-8111-111111111111', 'cm-local-owner-a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'cm-local-owner-b@example.test')
on conflict (id) do nothing;

insert into public.capture_sources (id, owner_id, source_key, adapter_type, display_name)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'local-source-a', 'manual', 'Local Source A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', 'local-source-b', 'manual', 'Local Source B')
on conflict (id) do nothing;

select ok(
  (select relrowsecurity from pg_class where oid = 'public.capture_sources'::regclass),
  'capture_sources has row-level security enabled'
);

select ok(
  not has_table_privilege('authenticated', 'public.capture_sources', 'INSERT'),
  'authenticated clients cannot insert capture sources directly'
);

select ok(
  not has_table_privilege('authenticated', 'public.capture_sources', 'UPDATE'),
  'authenticated clients cannot update capture sources directly'
);

select ok(
  has_column_privilege('service_role', 'public.capture_sources', 'display_name', 'UPDATE'),
  'trusted backend can update source display name'
);

select ok(
  not has_column_privilege('service_role', 'public.capture_sources', 'source_key', 'UPDATE'),
  'trusted backend cannot mutate stable source identity'
);

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';

select is(
  (select count(*) from public.capture_sources)::bigint,
  1::bigint,
  'owner A can see only owner A capture sources'
);

reset role;
set local role service_role;

select is(
  (
    public.ingest_capture_batch(
      '11111111-1111-4111-8111-111111111111',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'local-event-1',
      repeat('a', 64),
      now(),
      '{}'::jsonb,
      '{"cursor":"first"}'::jsonb,
      '{"source_conversation_id":"local-conversation-1","title":"Local test"}'::jsonb,
      jsonb_build_array(
        jsonb_build_object(
          'source_message_id', 'local-message-1',
          'role', 'user',
          'content', 'Original text  ',
          'content_sha256', encode(extensions.digest(convert_to('Original text  ', 'UTF8'), 'sha256'), 'hex')
        )
      )
    )->>'status'
  ),
  'inserted',
  'first ingestion stores the original message'
);

select is(
  (
    public.ingest_capture_batch(
      '11111111-1111-4111-8111-111111111111',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'local-event-1',
      repeat('a', 64),
      now(),
      '{}'::jsonb,
      '{"cursor":"first"}'::jsonb,
      '{"source_conversation_id":"local-conversation-1","title":"Local test"}'::jsonb,
      jsonb_build_array(
        jsonb_build_object(
          'source_message_id', 'local-message-1',
          'role', 'user',
          'content', 'Original text  ',
          'content_sha256', encode(extensions.digest(convert_to('Original text  ', 'UTF8'), 'sha256'), 'hex')
        )
      )
    )->>'status'
  ),
  'duplicate',
  'identical event retry is idempotent'
);

select throws_ok(
  $$
    select public.ingest_capture_batch(
      '11111111-1111-4111-8111-111111111111',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'local-event-atomic-failure',
      repeat('b', 64),
      now(),
      '{}'::jsonb,
      '{"cursor":"must-not-advance"}'::jsonb,
      '{"source_conversation_id":"local-conversation-atomic-failure"}'::jsonb,
      jsonb_build_array(
        jsonb_build_object(
          'source_message_id', 'atomic-first-message',
          'role', 'user',
          'content', 'valid first message',
          'content_sha256', encode(extensions.digest(convert_to('valid first message', 'UTF8'), 'sha256'), 'hex')
        ),
        jsonb_build_object(
          'source_message_id', 'atomic-second-message',
          'role', 'assistant',
          'content', 'invalid second message',
          'content_sha256', repeat('0', 64)
        )
      )
    )
  $$,
  '22023',
  'MESSAGE_SHA256_MISMATCH',
  'bad hash aborts the complete batch'
);

select is(
  (select count(*) from public.capture_events where external_event_id = 'local-event-atomic-failure')::bigint,
  0::bigint,
  'failed batch leaves no capture event'
);

select is(
  (select count(*) from public.conversations where source_conversation_id = 'local-conversation-atomic-failure')::bigint,
  0::bigint,
  'failed batch leaves no conversation'
);

select is(
  (select count(*) from public.messages where source_message_id = 'atomic-first-message')::bigint,
  0::bigint,
  'failed batch rolls back earlier messages in that batch'
);

reset role;

select throws_ok(
  $$ update public.messages set content = 'mutated' where source_message_id = 'local-message-1' $$,
  '55000',
  'messages are immutable; UPDATE is prohibited',
  'stored original messages reject updates'
);

select is(
  (select content from public.messages where source_message_id = 'local-message-1'),
  'Original text  ',
  'original whitespace is preserved byte-for-byte at the text level'
);

select * from finish();
rollback;
