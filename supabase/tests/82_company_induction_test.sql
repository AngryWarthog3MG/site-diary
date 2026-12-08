-- The company induction (README R198): the office builds it, issued is frozen, the right answers are never readable
-- by the people answering, every answer right passes a section, a pass is once and for good, a person new to the
-- company is sent it by the database, and the lock holds everyone but an admin until they pass.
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
create function tests.ok(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'TESTFAIL: %', p_what; end if;
end;
$$;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111182', 'admin82@example.com'),
  ('22222222-2222-2222-2222-222222222282', 'pm82@example.com'),
  ('33333333-3333-3333-3333-333333333382', 'sup82@example.com'),
  ('44444444-4444-4444-4444-444444444482', 'lab82@example.com'),
  ('55555555-5555-5555-5555-555555555582', 'mate82@example.com'),
  ('66666666-6666-6666-6666-666666666682', 'other82@example.com'),
  ('77777777-7777-7777-7777-777777777782', 'new82@example.com'),
  ('88888888-8888-8888-8888-888888888882', 'two82@example.com');
insert into public.organisations (id, name, code) values
  ('aaaaaaaa-0000-0000-0000-000000000082', 'Kingsbridge Civil 82', 'K82'),
  ('aaaaaaaa-0000-0000-0000-000000000182', 'Elsewhere 82', 'E82');
insert into public.projects (id, org_id, name, code) values
  ('bbbbbbbb-0000-0000-0000-000000000082', 'aaaaaaaa-0000-0000-0000-000000000082', 'Northern 82', 'N082'),
  ('bbbbbbbb-0000-0000-0000-000000000182', 'aaaaaaaa-0000-0000-0000-000000000082', 'Southern 82', 'S082'),
  ('bbbbbbbb-0000-0000-0000-000000000282', 'aaaaaaaa-0000-0000-0000-000000000182', 'Away 82', 'A082');
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000082', '11111111-1111-1111-1111-111111111182', 'admin'),
  ('bbbbbbbb-0000-0000-0000-000000000082', '22222222-2222-2222-2222-222222222282', 'pm'),
  ('bbbbbbbb-0000-0000-0000-000000000082', '33333333-3333-3333-3333-333333333382', 'supervisor'),
  ('bbbbbbbb-0000-0000-0000-000000000082', '44444444-4444-4444-4444-444444444482', 'labourer'),
  ('bbbbbbbb-0000-0000-0000-000000000082', '55555555-5555-5555-5555-555555555582', 'labourer'),
  ('bbbbbbbb-0000-0000-0000-000000000282', '66666666-6666-6666-6666-666666666682', 'admin');
insert into public.profiles (id, email, full_name) values
  ('11111111-1111-1111-1111-111111111182', 'admin82@example.com', 'Ada Office'),
  ('22222222-2222-2222-2222-222222222282', 'pm82@example.com', 'Pat Manager'),
  ('33333333-3333-3333-3333-333333333382', 'sup82@example.com', 'Sam Super'),
  ('44444444-4444-4444-4444-444444444482', 'lab82@example.com', 'Mick Tan'),
  ('55555555-5555-5555-5555-555555555582', 'mate82@example.com', 'Jo Marsh'),
  ('66666666-6666-6666-6666-666666666682', 'other82@example.com', 'Olive Other'),
  ('77777777-7777-7777-7777-777777777782', 'new82@example.com', 'Ned New'),
  ('88888888-8888-8888-8888-888888888882', 'two82@example.com', 'Tia Two')
  on conflict (id) do update set full_name = excluded.full_name, email = excluded.email;

-- ── Only the office builds it ────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333382","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$
  insert into public.company_inductions (id, org_id) values ('cccccccc-0000-0000-0000-000000000082', 'aaaaaaaa-0000-0000-0000-000000000082')
$q$, 'row-level security');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111182","role":"authenticated"}', true);
set local role authenticated;
insert into public.company_inductions (id, org_id, status, version) values
  ('cccccccc-0000-0000-0000-000000000082', 'aaaaaaaa-0000-0000-0000-000000000082', 'issued', 9);
select tests.ok((select status = 'draft' and version = 1 and created_by = '11111111-1111-1111-1111-111111111182'
                   from public.company_inductions where id = 'cccccccc-0000-0000-0000-000000000082'),
                'a new induction is a draft, numbered by the database, whatever was asked');
select tests.expect_error($q$
  insert into public.company_inductions (org_id) values ('aaaaaaaa-0000-0000-0000-000000000082')
$q$, 'already a draft');

-- A draft may be half-written; what is missing is named.
select tests.ok(
  (select public.save_company_induction_draft('cccccccc-0000-0000-0000-000000000082', 'Company induction',
    '[{"title":"Welcome","last_page":2,"questions":[{"prompt":"One?","options":["a","b"],"correct_index":1},{"prompt":"","options":["a"],"correct_index":null}]},
      {"title":"","last_page":2,"questions":[]}]'::jsonb))
  @> array['Upload the slides.', 'Section 2 needs a name.', 'Section 2 must end after the section before it.', 'Section 2 has no questions.',
           '“Welcome”, question 2: write the question.', '“Welcome”, question 2: give at least two answers to choose from.', '“Welcome”, question 2: mark the right answer.'],
  'a half-written draft is saved and its gaps are named');
select tests.expect_error($q$
  update public.company_inductions set pages = array['aaaaaaaa-0000-0000-0000-000000000182/x/p-001.jpg'] where id = 'cccccccc-0000-0000-0000-000000000082'
$q$, 'its own company');
update public.company_inductions
   set pages = array['aaaaaaaa-0000-0000-0000-000000000082/cccccccc-0000-0000-0000-000000000082/p-001.jpg',
                     'aaaaaaaa-0000-0000-0000-000000000082/cccccccc-0000-0000-0000-000000000082/p-002.jpg',
                     'aaaaaaaa-0000-0000-0000-000000000082/cccccccc-0000-0000-0000-000000000082/p-003.jpg',
                     'aaaaaaaa-0000-0000-0000-000000000082/cccccccc-0000-0000-0000-000000000082/p-004.jpg'],
       deck_path = 'aaaaaaaa-0000-0000-0000-000000000082/cccccccc-0000-0000-0000-000000000082/deck.pdf'
 where id = 'cccccccc-0000-0000-0000-000000000082';
select tests.expect_error($q$
  update public.company_inductions set status = 'issued' where id = 'cccccccc-0000-0000-0000-000000000082'
$q$, 'cannot be issued yet');

select tests.ok(
  cardinality(public.save_company_induction_draft('cccccccc-0000-0000-0000-000000000082', 'Company induction',
    '[{"title":"Welcome","last_page":2,"questions":[{"prompt":"One?","options":["a","b"],"correct_index":1},{"prompt":"Two?","options":[" x ","y","z"],"correct_index":0}]},
      {"title":"Hazards","last_page":3,"questions":[{"prompt":"Three?","options":["p","q","r"],"correct_index":2}]}]'::jsonb)) = 1,
  'one gap left: the last section stops short of the last slide');
select tests.ok(
  cardinality(public.save_company_induction_draft('cccccccc-0000-0000-0000-000000000082', 'Company induction',
    '[{"title":"Welcome","last_page":2,"questions":[{"prompt":"One?","options":["a","b"],"correct_index":1},{"prompt":"Two?","options":[" x ","y","z"],"correct_index":0}]},
      {"title":"Hazards","last_page":4,"questions":[{"prompt":"Three?","options":["p","q","r"],"correct_index":2}]}]'::jsonb)) = 0,
  'a whole draft has nothing missing');
select tests.ok((select options[1] = 'x' from public.company_induction_questions where prompt = 'Two?'), 'answers are trimmed');
select tests.expect_error($q$
  update public.company_inductions set status = 'issued', title = 'Changed in the same breath' where id = 'cccccccc-0000-0000-0000-000000000082'
$q$, 'Save the draft first');
update public.company_inductions set status = 'issued' where id = 'cccccccc-0000-0000-0000-000000000082';
select tests.ok((select status = 'issued' and issued_at is not null and issued_by = '11111111-1111-1111-1111-111111111182'
                   from public.company_inductions where id = 'cccccccc-0000-0000-0000-000000000082'), 'issued, stamped by the database');

-- ── Issued is frozen ─────────────────────────────────────────────────────────
select tests.expect_error($q$ update public.company_inductions set title = 'New name' where id = 'cccccccc-0000-0000-0000-000000000082' $q$, 'frozen');
select tests.expect_error($q$ update public.company_inductions set status = 'superseded' where id = 'cccccccc-0000-0000-0000-000000000082' $q$, 'frozen');
select tests.expect_error($q$ update public.company_inductions set status = 'draft' where id = 'cccccccc-0000-0000-0000-000000000082' $q$, 'frozen');
select tests.expect_error($q$ select public.save_company_induction_draft('cccccccc-0000-0000-0000-000000000082', 'x', '[]'::jsonb) $q$, 'not there');
select tests.ok((select count(*) = 2 from public.company_induction_sections where induction_id = 'cccccccc-0000-0000-0000-000000000082'), 'the sections stand');
reset role;
-- Even the service role does not rewrite an issued induction's parts.
select tests.expect_error($q$ update public.company_induction_sections set title = 'x' where induction_id = 'cccccccc-0000-0000-0000-000000000082' $q$, 'frozen');
select tests.expect_error($q$ update public.company_induction_questions set correct_index = 0 where prompt = 'One?' $q$, 'frozen');
select tests.expect_error($q$ delete from public.company_induction_questions where prompt = 'One?' $q$, 'frozen');
select tests.expect_error($q$ delete from public.company_inductions where id = 'cccccccc-0000-0000-0000-000000000082' $q$, 'never changed or removed');

-- ── The right answers are not readable ───────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444482","role":"authenticated"}', true);
set local role authenticated;
select tests.ok((select count(*) = 3 from public.company_induction_questions), 'a labourer reads the questions of the issued induction');
select tests.expect_error($q$ select correct_index from public.company_induction_questions $q$, 'permission denied');
select tests.expect_error($q$ select * from public.company_induction_questions $q$, 'permission denied');
select tests.expect_error($q$ select * from public.company_induction_answer_key('cccccccc-0000-0000-0000-000000000082') $q$, 'Only the office');
select tests.expect_error($q$ select * from public.company_induction_people('aaaaaaaa-0000-0000-0000-000000000082') $q$, 'Only the office');
-- Not yet sent it: nothing holds them, and the grader will not mark them.
select tests.ok(public.my_induction_lock() is null, 'nobody is held before it is sent');
select tests.expect_error($q$
  select public.answer_induction_section((select id from public.company_induction_sections where seq = 1), array[1, 0])
$q$, 'not waiting for you');
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666682","role":"authenticated"}', true);
set local role authenticated;
select tests.ok((select count(*) = 0 from public.company_inductions) and (select count(*) = 0 from public.company_induction_questions),
                'another company reads none of it');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111182","role":"authenticated"}', true);
set local role authenticated;
select tests.ok((select count(*) = 3 and sum(correct_index) = 3 from public.company_induction_answer_key('cccccccc-0000-0000-0000-000000000082')),
                'the office reads the answers through the key');
reset role;

-- ── Sending it ───────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333382","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$ select public.send_company_induction('aaaaaaaa-0000-0000-0000-000000000082') $q$, 'Only the office');
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222282","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$
  select public.send_company_induction('aaaaaaaa-0000-0000-0000-000000000082', '66666666-6666-6666-6666-666666666682')
$q$, 'no login on this company');
select tests.ok((select count(*) = 1 from public.send_company_induction('aaaaaaaa-0000-0000-0000-000000000082', '44444444-4444-4444-4444-444444444482')),
                'sent to one person');
select tests.ok((select count(*) = 4 from public.send_company_induction('aaaaaaaa-0000-0000-0000-000000000082')),
                'sent to everyone else with a login — the four who had not been sent it');
select tests.ok((select count(*) = 0 from public.send_company_induction('aaaaaaaa-0000-0000-0000-000000000082')), 'sending again sends to nobody new');
select tests.ok(public.my_induction_lock() = 'aaaaaaaa-0000-0000-0000-000000000082', 'a project manager is held until they pass');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111182","role":"authenticated"}', true);
set local role authenticated;
select tests.ok(public.my_induction_lock() is null, 'an admin is never held');
select tests.ok((select count(*) = 5 and count(*) filter (where status = 'pending') = 5 from public.company_induction_people('aaaaaaaa-0000-0000-0000-000000000082')),
                'the office sees everyone and where they stand');
reset role;

-- ── Sitting it ───────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444482","role":"authenticated"}', true);
set local role authenticated;
select tests.ok(public.my_induction_lock() = 'aaaaaaaa-0000-0000-0000-000000000082', 'a labourer is held');
select tests.expect_error($q$
  insert into public.company_induction_attempts (org_id, user_id, induction_id, section_id, answers, passed)
  select 'aaaaaaaa-0000-0000-0000-000000000082', '44444444-4444-4444-4444-444444444482', induction_id, id, array[1, 0], true
    from public.company_induction_sections where seq = 1
$q$, 'permission denied');
select tests.expect_error($q$
  update public.company_induction_assignments set status = 'passed' where user_id = '44444444-4444-4444-4444-444444444482'
$q$, 'permission denied');
select tests.expect_error($q$
  select public.answer_induction_section((select id from public.company_induction_sections where seq = 1), array[1])
$q$, 'Answer every question');
select tests.ok(
  (select r->>'passed' = 'false' and r->'wrong' = '[1, 2]'::jsonb and not (r ? 'correct')
     from (select public.answer_induction_section((select id from public.company_induction_sections where seq = 1), array[0, 2]) as r) x),
  'both wrong: told which, never what was right');
select tests.ok(
  (select r->>'passed' = 'false' and r->'wrong' = '[2]'::jsonb
     from (select public.answer_induction_section((select id from public.company_induction_sections where seq = 1), array[1, 1]) as r) x),
  'one wrong does not pass');
select tests.ok(
  (select r->>'passed' = 'true'
     from (select public.answer_induction_section((select id from public.company_induction_sections where seq = 1), array[1, 0]) as r) x),
  'every answer right passes the section');
select tests.expect_error($q$ select public.complete_company_induction('aaaaaaaa-0000-0000-0000-000000000082', 'Mick Tan') $q$, 'Hazards');
select public.answer_induction_section((select id from public.company_induction_sections where seq = 2), array[2]);
select tests.expect_error($q$ select public.complete_company_induction('aaaaaaaa-0000-0000-0000-000000000082', 'Jo Marsh') $q$, 'your own name');
select public.complete_company_induction('aaaaaaaa-0000-0000-0000-000000000082', '  mick   tan ');
select tests.ok((select status = 'passed' and passed_at is not null and induction_id = 'cccccccc-0000-0000-0000-000000000082' and typed_name = 'mick   tan'
                   from public.company_induction_assignments where user_id = '44444444-4444-4444-4444-444444444482'), 'passed, naming the version');
select tests.ok(public.my_induction_lock() is null, 'passing lets them in');
select tests.ok((select count(*) = 4 from public.company_induction_attempts), 'every try is kept, and a person reads their own');
select tests.expect_error($q$
  select public.answer_induction_section((select id from public.company_induction_sections where seq = 1), array[1, 0])
$q$, 'not waiting for you');
reset role;
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555582","role":"authenticated"}', true);
set local role authenticated;
select tests.ok((select count(*) = 0 from public.company_induction_attempts) and (select count(*) = 1 from public.company_induction_assignments),
                'a workmate reads nobody else''s tries and only their own assignment');
reset role;
select set_config('request.jwt.claims', '', true);
-- Passed is for good — the service role included.
select tests.expect_error($q$
  update public.company_induction_assignments set status = 'pending' where user_id = '44444444-4444-4444-4444-444444444482'
$q$, 'never changed or removed');
select tests.expect_error($q$ delete from public.company_induction_assignments where user_id = '55555555-5555-5555-5555-555555555582' $q$, 'never changed or removed');
select tests.expect_error($q$ update public.company_induction_attempts set passed = true $q$, 'never changed or removed');

-- ── Done in person, taken back, sent again ───────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222282","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$
  select public.record_induction_in_person('aaaaaaaa-0000-0000-0000-000000000082', '55555555-5555-5555-5555-555555555582', '  ')
$q$, 'when and with whom');
select public.record_induction_in_person('aaaaaaaa-0000-0000-0000-000000000082', '55555555-5555-5555-5555-555555555582', 'In the yard with Ada, 01/12/2026');
select tests.expect_error($q$
  select public.record_induction_in_person('aaaaaaaa-0000-0000-0000-000000000082', '44444444-4444-4444-4444-444444444482', 'again')
$q$, 'already on the record');
select tests.expect_error($q$
  select public.cancel_company_induction('aaaaaaaa-0000-0000-0000-000000000082', '55555555-5555-5555-5555-555555555582', 'mistake')
$q$, 'Nothing is waiting');
select public.cancel_company_induction('aaaaaaaa-0000-0000-0000-000000000082', '33333333-3333-3333-3333-333333333382', 'Sent to the wrong Sam');
reset role;
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555582","role":"authenticated"}', true);
set local role authenticated;
select tests.ok(public.my_induction_lock() is null, 'done in person lets them in');
reset role;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333382","role":"authenticated"}', true);
set local role authenticated;
select tests.ok(public.my_induction_lock() is null, 'taken back lets them in');
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222282","role":"authenticated"}', true);
set local role authenticated;
select tests.ok((select count(*) = 1 from public.send_company_induction('aaaaaaaa-0000-0000-0000-000000000082')), 'the one taken back is sent it again');
reset role;
select set_config('request.jwt.claims', '', true);
select tests.ok((select status = 'pending' and reason is null from public.company_induction_assignments where user_id = '33333333-3333-3333-3333-333333333382'),
                'and is waiting again');

-- ── New to the company: sent it by the database ──────────────────────────────
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000082', '77777777-7777-7777-7777-777777777782', 'labourer');
select tests.ok((select status = 'pending' from public.company_induction_assignments where user_id = '77777777-7777-7777-7777-777777777782'),
                'a person put on their first job is sent it');
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000082', '88888888-8888-8888-8888-888888888882', 'labourer'),
  ('bbbbbbbb-0000-0000-0000-000000000182', '88888888-8888-8888-8888-888888888882', 'labourer');
select tests.ok((select count(*) = 1 from public.company_induction_assignments where user_id = '88888888-8888-8888-8888-888888888882'),
                'two jobs in the same breath is still one induction');
-- Someone already here, put on a second job, is not caught by it: Jo was done in person and stays so.
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000182', '55555555-5555-5555-5555-555555555582', 'labourer');
select tests.ok((select status = 'in_person' from public.company_induction_assignments where user_id = '55555555-5555-5555-5555-555555555582'),
                'a second job changes nothing for someone already here');
-- A company with no issued induction sends nothing.
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000282', '77777777-7777-7777-7777-777777777782', 'labourer');
select tests.ok((select count(*) = 0 from public.company_induction_assignments where org_id = 'aaaaaaaa-0000-0000-0000-000000000182'),
                'no induction issued, nobody sent one');

-- ── The next version ─────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111182","role":"authenticated"}', true);
set local role authenticated;
select tests.ok(public.revise_company_induction('aaaaaaaa-0000-0000-0000-000000000082') is not null, 'the office starts the next version');
select tests.ok((select count(*) = 1 and max(version) = 2 from public.company_inductions where status = 'draft')
                and (select count(*) = 3 from public.company_induction_answer_key((select id from public.company_inductions where status = 'draft'))),
                'it carries the slides, sections, questions and answers across');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444482","role":"authenticated"}', true);
set local role authenticated;
select tests.ok((select count(*) = 1 and max(version) = 1 from public.company_inductions), 'a labourer never sees a draft');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111182","role":"authenticated"}', true);
set local role authenticated;
update public.company_inductions set status = 'issued' where status = 'draft';
select tests.ok((select status = 'superseded' from public.company_inductions where version = 1)
                and (select status = 'issued' from public.company_inductions where version = 2), 'issuing the next supersedes the last');
reset role;
select set_config('request.jwt.claims', '', true);
select tests.ok((select a.status = 'passed' and i.version = 1 from public.company_induction_assignments a join public.company_inductions i on i.id = a.induction_id
                  where a.user_id = '44444444-4444-4444-4444-444444444482'), 'a pass stands when the induction changes — once only');

-- A try at the old version's section is refused; the new one is sat from its own sections.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222282","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$
  select public.answer_induction_section((select s.id from public.company_induction_sections s join public.company_inductions i on i.id = s.induction_id
                                           where i.version = 2 and s.seq = 1), array[1])
$q$, 'Answer every question');
reset role;
select set_config('request.jwt.claims', '', true);
select tests.expect_error($q$
  select public.answer_induction_section((select s.id from public.company_induction_sections s join public.company_inductions i on i.id = s.induction_id
                                           where i.version = 1 and s.seq = 1), array[1, 0])
$q$, 'has changed');

-- ── Withdrawn: the induction is off, and holds nobody ────────────────────────
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111182","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$ update public.company_inductions set status = 'withdrawn' where status = 'issued' $q$, 'Say why');
update public.company_inductions set status = 'withdrawn', withdrawn_reason = 'Being rewritten' where status = 'issued';
select tests.expect_error($q$ select public.send_company_induction('aaaaaaaa-0000-0000-0000-000000000082') $q$, 'Issue the induction');
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222282","role":"authenticated"}', true);
set local role authenticated;
select tests.ok(public.my_induction_lock() is null, 'a withdrawn induction holds nobody');
reset role;
select set_config('request.jwt.claims', '', true);

-- ── The files ────────────────────────────────────────────────────────────────
select tests.ok(app.company_induction_file_named('aaaaaaaa-0000-0000-0000-000000000082/cccccccc-0000-0000-0000-000000000082/p-001.jpg')
                and not app.company_induction_file_named('aaaaaaaa-0000-0000-0000-000000000082/cccccccc-0000-0000-0000-000000000082/p-999.jpg'),
                'a slide an induction names is not removable; one nothing names is');
select tests.ok(not app.company_induction_is_draft('aaaaaaaa-0000-0000-0000-000000000082', 'cccccccc-0000-0000-0000-000000000082'),
                'nothing more is filed under an issued induction');

rollback;
