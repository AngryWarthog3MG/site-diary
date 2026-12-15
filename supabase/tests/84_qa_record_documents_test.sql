-- Documents on a QA record (README R200): PDFs attached by whoever may write the record, in the record's own folder;
-- one attached before sign-off never comes off, one attached after is marked and may; a removal is a stamp, once;
-- nothing else changes, nothing is deleted, a voided record takes none, and a labourer reads none.
begin;
create schema tests;
grant usage on schema tests to public;
create function tests.expect_error(p_sql text, p_fragment text)
returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'TESTFAIL: expected failure but statement succeeded: %', p_sql;
exception
  when others then
    if sqlerrm like 'TESTFAIL:%' then raise; end if;
    if position(lower(p_fragment) in lower(sqlerrm)) = 0 then
      raise exception 'TESTFAIL: wrong error for [%] — got "%", expected "%"', p_sql, sqlerrm, p_fragment;
    end if;
end;
$$;

insert into auth.users (id, email) values
  ('11111111-ee84-0000-0000-000000000001', 'pm.docs84@example.com'),
  ('11111111-ee84-0000-0000-000000000002', 'lh.docs84@example.com'),
  ('11111111-ee84-0000-0000-000000000003', 'lab.docs84@example.com'),
  ('11111111-ee84-0000-0000-000000000004', 'other.docs84@example.com');
insert into public.organisations (id, name, code) values ('aaaaaaaa-ee84-0000-0000-000000000001', 'Docs Civil', 'D84');
insert into public.projects (id, org_id, name, code) values
  ('bbbbbbbb-ee84-0000-0000-000000000001', 'aaaaaaaa-ee84-0000-0000-000000000001', 'Docs Job', 'P841'),
  ('bbbbbbbb-ee84-0000-0000-000000000002', 'aaaaaaaa-ee84-0000-0000-000000000001', 'Other Job', 'P842');
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-ee84-0000-0000-000000000001', '11111111-ee84-0000-0000-000000000001', 'pm'),
  ('bbbbbbbb-ee84-0000-0000-000000000001', '11111111-ee84-0000-0000-000000000002', 'leading_hand'),
  ('bbbbbbbb-ee84-0000-0000-000000000001', '11111111-ee84-0000-0000-000000000003', 'labourer'),
  ('bbbbbbbb-ee84-0000-0000-000000000002', '11111111-ee84-0000-0000-000000000004', 'pm');
insert into public.qa_templates (id, org_id, spec, issued_at) values
  ('cccccccc-ee84-0000-0000-000000000001', 'aaaaaaaa-ee84-0000-0000-000000000001',
   '{"code":"KBS-QA-D-084","kind":"itr_checklist","title":"Docs form","revision":"A","sections":[{"title":"A","items":[{"id":"1","text":"x"}]}],"signoffs":[{"party":"KBS","required":true,"kind":"internal"}]}', now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-ee84-0000-0000-000000000001","role":"authenticated"}';
insert into public.qa_records (id, project_id, template_id, items, lot_or_element) values
  ('dddddddd-ee84-0000-0000-000000000001', 'bbbbbbbb-ee84-0000-0000-000000000001', 'cccccccc-ee84-0000-0000-000000000001', '[{"item_id":"1","state":"ok"}]', 'Pour 7'),
  ('dddddddd-ee84-0000-0000-000000000002', 'bbbbbbbb-ee84-0000-0000-000000000001', 'cccccccc-ee84-0000-0000-000000000001', '[{"item_id":"1","state":"ok"}]', 'Pour 8');

-- 1. Attached to an open record: in its own folder, named by its own id, stamped by the database.
insert into public.qa_record_documents (id, record_id, project_id, title, file_path, file_name, size_bytes, after_signoff, added_by, removed_at) values
  ('eeeeeeee-ee84-0000-0000-000000000001', 'dddddddd-ee84-0000-0000-000000000001', 'bbbbbbbb-ee84-0000-0000-000000000001', '  Mix   design  ',
   'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000001/eeeeeeee-ee84-0000-0000-000000000001.pdf', 'Mix design.pdf', 1234,
   true, '11111111-ee84-0000-0000-000000000004', now());
do $$
declare d record;
begin
  select * into d from public.qa_record_documents where id = 'eeeeeeee-ee84-0000-0000-000000000001';
  if d.title <> 'Mix design' then raise exception 'TESTFAIL: the name is tidied, got "%"', d.title; end if;
  if d.after_signoff then raise exception 'TESTFAIL: an open record''s document is not after sign-off, whatever the caller says'; end if;
  if d.added_by <> '11111111-ee84-0000-0000-000000000001' then raise exception 'TESTFAIL: added_by is the caller'; end if;
  if d.removed_at is not null then raise exception 'TESTFAIL: a document is not born taken off'; end if;
end; $$;
select tests.expect_error($$ insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values ('eeeeeeee-ee84-0000-0000-000000000009', 'dddddddd-ee84-0000-0000-000000000001', 'bbbbbbbb-ee84-0000-0000-000000000001', 'Elsewhere', 'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000002/eeeeeeee-ee84-0000-0000-000000000009.pdf') $$, 'own folder');
select tests.expect_error($$ insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values ('eeeeeeee-ee84-0000-0000-000000000009', 'dddddddd-ee84-0000-0000-000000000001', 'bbbbbbbb-ee84-0000-0000-000000000001', 'Not a pdf', 'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000001/eeeeeeee-ee84-0000-0000-000000000009.docx') $$, 'own folder');
select tests.expect_error($$ insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values ('eeeeeeee-ee84-0000-0000-000000000009', 'dddddddd-ee84-0000-0000-000000000001', 'bbbbbbbb-ee84-0000-0000-000000000001', '   ', 'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000001/eeeeeeee-ee84-0000-0000-000000000009.pdf') $$, 'needs a name');
select tests.expect_error($$ insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values ('eeeeeeee-ee84-0000-0000-000000000009', 'dddddddd-ee84-0000-0000-0000000000ff', 'bbbbbbbb-ee84-0000-0000-000000000001', 'No record', 'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-0000000000ff/eeeeeeee-ee84-0000-0000-000000000009.pdf') $$, 'Save the record first');
do $$ begin raise notice 'PASS  1 attached to an open record, in its own folder, stamped by the database'; end $$;

-- 2. On an open record it comes off freely — a stamp, once — and nothing else about it ever changes.
insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values
  ('eeeeeeee-ee84-0000-0000-000000000002', 'dddddddd-ee84-0000-0000-000000000001', 'bbbbbbbb-ee84-0000-0000-000000000001', 'Wrong file',
   'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000001/eeeeeeee-ee84-0000-0000-000000000002.pdf');
select tests.expect_error($$ update public.qa_record_documents set title = 'Renamed' where id = 'eeeeeeee-ee84-0000-0000-000000000002' $$, 'never changed');
select tests.expect_error($$ update public.qa_record_documents set title = 'Renamed', removed_at = now() where id = 'eeeeeeee-ee84-0000-0000-000000000002' $$, 'never changed');
update public.qa_record_documents set removed_at = '2020-01-01', removed_by = '11111111-ee84-0000-0000-000000000004' where id = 'eeeeeeee-ee84-0000-0000-000000000002';
do $$
declare d record;
begin
  select * into d from public.qa_record_documents where id = 'eeeeeeee-ee84-0000-0000-000000000002';
  if d.removed_at is null or d.removed_at < now() - interval '1 minute' then raise exception 'TESTFAIL: the removal is stamped by the database clock'; end if;
  if d.removed_by <> '11111111-ee84-0000-0000-000000000001' then raise exception 'TESTFAIL: removed_by is the caller'; end if;
end; $$;
select tests.expect_error($$ update public.qa_record_documents set removed_at = now() where id = 'eeeeeeee-ee84-0000-0000-000000000002' $$, 'already taken off');
select tests.expect_error($$ update public.qa_record_documents set removed_at = null where id = 'eeeeeeee-ee84-0000-0000-000000000002' $$, 'already taken off');
do $$ begin raise notice 'PASS  2 an open record''s document comes off once; nothing else changes'; end $$;

-- 3. Signed: the document it was signed with never comes off; one attached after is marked, and may.
update public.qa_records set signoffs = '[{"party":"KBS","signer_name":"M","signature_path":"bbbbbbbb-ee84-0000-0000-000000000001/qa/dddddddd-ee84-0000-0000-000000000001/sig.png","signed_at":"2026-12-15T01:00:00Z"}]'
  where id = 'dddddddd-ee84-0000-0000-000000000001';
do $$ begin
  if (select completed_at from public.qa_records where id = 'dddddddd-ee84-0000-0000-000000000001') is null then raise exception 'TESTFAIL: should be complete'; end if;
end; $$;
select tests.expect_error($$ update public.qa_record_documents set removed_at = now() where id = 'eeeeeeee-ee84-0000-0000-000000000001' $$, 'signed with this document');
set local request.jwt.claims = '{"sub":"11111111-ee84-0000-0000-000000000002","role":"authenticated"}';
insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values
  ('eeeeeeee-ee84-0000-0000-000000000003', 'dddddddd-ee84-0000-0000-000000000001', 'bbbbbbbb-ee84-0000-0000-000000000001', '28-day crush results',
   'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000001/eeeeeeee-ee84-0000-0000-000000000003.pdf'),
  ('eeeeeeee-ee84-0000-0000-000000000004', 'dddddddd-ee84-0000-0000-000000000001', 'bbbbbbbb-ee84-0000-0000-000000000001', '7-day crush results',
   'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000001/eeeeeeee-ee84-0000-0000-000000000004.pdf');
do $$ begin
  if (select count(*) from public.qa_record_documents where record_id = 'dddddddd-ee84-0000-0000-000000000001' and after_signoff) <> 2 then raise exception 'TESTFAIL: both later documents are marked after sign-off'; end if;
  if (select added_by from public.qa_record_documents where id = 'eeeeeeee-ee84-0000-0000-000000000003') <> '11111111-ee84-0000-0000-000000000002' then raise exception 'TESTFAIL: the leading hand attached it'; end if;
end; $$;
update public.qa_record_documents set removed_at = now() where id = 'eeeeeeee-ee84-0000-0000-000000000004';
do $$ declare r record; begin
  select * into r from public.qa_records where id = 'dddddddd-ee84-0000-0000-000000000001';
  if r.completed_at is null or jsonb_array_length(r.signoffs) <> 1 then raise exception 'TESTFAIL: the record is still as signed'; end if;
  if (select count(*) from public.qa_record_documents where record_id = r.id and removed_at is null) <> 2 then raise exception 'TESTFAIL: two documents left on the record'; end if;
end; $$;
do $$ begin raise notice 'PASS  3 signed-with never comes off; added after is marked and may'; end $$;

-- 4. Who: a labourer reads none and attaches none; another job's office neither.
set local request.jwt.claims = '{"sub":"11111111-ee84-0000-0000-000000000003","role":"authenticated"}';
do $$ begin
  if (select count(*) from public.qa_record_documents) <> 0 then raise exception 'TESTFAIL: a labourer reads a record''s documents'; end if;
end; $$;
select tests.expect_error($$ insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values ('eeeeeeee-ee84-0000-0000-000000000005', 'dddddddd-ee84-0000-0000-000000000002', 'bbbbbbbb-ee84-0000-0000-000000000001', 'Labourer', 'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000002/eeeeeeee-ee84-0000-0000-000000000005.pdf') $$, 'row-level security');
set local request.jwt.claims = '{"sub":"11111111-ee84-0000-0000-000000000004","role":"authenticated"}';
do $$ begin
  if (select count(*) from public.qa_record_documents) <> 0 then raise exception 'TESTFAIL: another job reads these documents'; end if;
end; $$;
select tests.expect_error($$ insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values ('eeeeeeee-ee84-0000-0000-000000000005', 'dddddddd-ee84-0000-0000-000000000002', 'bbbbbbbb-ee84-0000-0000-000000000001', 'Outsider', 'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000002/eeeeeeee-ee84-0000-0000-000000000005.pdf') $$, 'row-level security');
-- Their own job's id on someone else's record is refused by the trigger, not let through by the policy.
select tests.expect_error($$ insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values ('eeeeeeee-ee84-0000-0000-000000000005', 'dddddddd-ee84-0000-0000-000000000002', 'bbbbbbbb-ee84-0000-0000-000000000002', 'Outsider', 'bbbbbbbb-ee84-0000-0000-000000000002/dddddddd-ee84-0000-0000-000000000002/eeeeeeee-ee84-0000-0000-000000000005.pdf') $$, 'own job');
do $$ begin
  update public.qa_record_documents set removed_at = now() where id = 'eeeeeeee-ee84-0000-0000-000000000003';
  if found then raise exception 'TESTFAIL: another job took a document off'; end if;
end; $$;
do $$ begin raise notice 'PASS  4 a labourer and another job read none, attach none, take none off'; end $$;

-- 5. A voided record takes none and gives none up; a row is never deleted, by anyone.
set local request.jwt.claims = '{"sub":"11111111-ee84-0000-0000-000000000001","role":"authenticated"}';
insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values
  ('eeeeeeee-ee84-0000-0000-000000000006', 'dddddddd-ee84-0000-0000-000000000002', 'bbbbbbbb-ee84-0000-0000-000000000001', 'Docket',
   'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000002/eeeeeeee-ee84-0000-0000-000000000006.pdf');
update public.qa_records set voided_at = now(), void_reason = 'Wrong lot' where id = 'dddddddd-ee84-0000-0000-000000000002';
select tests.expect_error($$ insert into public.qa_record_documents (id, record_id, project_id, title, file_path) values ('eeeeeeee-ee84-0000-0000-000000000007', 'dddddddd-ee84-0000-0000-000000000002', 'bbbbbbbb-ee84-0000-0000-000000000001', 'Late', 'bbbbbbbb-ee84-0000-0000-000000000001/dddddddd-ee84-0000-0000-000000000002/eeeeeeee-ee84-0000-0000-000000000007.pdf') $$, 'voided record');
select tests.expect_error($$ update public.qa_record_documents set removed_at = now() where id = 'eeeeeeee-ee84-0000-0000-000000000006' $$, 'voided record');
reset role;
select tests.expect_error($$ delete from public.qa_record_documents where id = 'eeeeeeee-ee84-0000-0000-000000000001' $$, 'never');
do $$ begin raise notice 'PASS  5 a voided record stays as it stands; no row is ever deleted'; end $$;

-- 6. The bucket and its three rules are in place: PDFs only, read by the record's readers, an unnamed file alone removable.
do $$ begin
  if (select allowed_mime_types from storage.buckets where id = 'qa-documents') <> array['application/pdf'] then raise exception 'TESTFAIL: the bucket takes PDFs only'; end if;
  if (select public from storage.buckets where id = 'qa-documents') then raise exception 'TESTFAIL: the bucket is private'; end if;
  if (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'qa documents %') <> 3 then raise exception 'TESTFAIL: three storage rules'; end if;
  if (select qual from pg_policies where schemaname = 'storage' and policyname = 'qa documents readable by members') not like '%reads_record%' then raise exception 'TESTFAIL: the files follow the record''s read lock'; end if;
  if (select qual from pg_policies where schemaname = 'storage' and policyname = 'qa documents unreferenced removable') not like '%NOT (EXISTS%' then raise exception 'TESTFAIL: only an unnamed file is removable'; end if;
end; $$;
do $$ begin raise notice 'PASS  6 the bucket is private, PDFs only, and follows the record''s read lock'; end $$;

rollback;
