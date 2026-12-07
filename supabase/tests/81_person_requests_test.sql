-- Signing up, and keeping your own details (README R197): a stranger's sign-up is the server's to write and only
-- while sign-ups are open; what was asked is frozen; the office decides once; a member asks only about themselves;
-- date of birth, address and medical notes are the office's, the person's own, and — the medical notes and who to
-- call — whoever runs the job; a ticket photograph is the record's readers' and the holder's.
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
  ('11111111-1111-1111-1111-111111111181', 'admin81@example.com'),
  ('22222222-2222-2222-2222-222222222281', 'sup81@example.com'),
  ('33333333-3333-3333-3333-333333333381', 'mick81@example.com'),
  ('44444444-4444-4444-4444-444444444481', 'jo81@example.com');
insert into public.organisations (id, name, code) values ('aaaaaaaa-0000-0000-0000-000000000081', 'Kingsbridge Civil 81', 'K81');
insert into public.projects (id, org_id, name, code) values
  ('bbbbbbbb-0000-0000-0000-000000000081', 'aaaaaaaa-0000-0000-0000-000000000081', 'Northern 81', 'N081');
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000081', '11111111-1111-1111-1111-111111111181', 'admin'),
  ('bbbbbbbb-0000-0000-0000-000000000081', '22222222-2222-2222-2222-222222222281', 'supervisor'),
  ('bbbbbbbb-0000-0000-0000-000000000081', '33333333-3333-3333-3333-333333333381', 'labourer'),
  ('bbbbbbbb-0000-0000-0000-000000000081', '44444444-4444-4444-4444-444444444481', 'labourer');
insert into public.profiles (id, email, full_name) values
  ('11111111-1111-1111-1111-111111111181', 'admin81@example.com', 'Ada Office'),
  ('22222222-2222-2222-2222-222222222281', 'sup81@example.com', 'Sam Super'),
  ('33333333-3333-3333-3333-333333333381', 'mick81@example.com', 'Mick Tan'),
  ('44444444-4444-4444-4444-444444444481', 'jo81@example.com', 'Jo Marsh')
  on conflict (id) do update set full_name = excluded.full_name, email = excluded.email;
-- On the crew list is on the staff list (the staff trigger).
insert into public.crew (project_id, name, role) values
  ('bbbbbbbb-0000-0000-0000-000000000081', 'Mick Tan', 'Labourer'),
  ('bbbbbbbb-0000-0000-0000-000000000081', 'Jo Marsh', 'Labourer');

-- ── Sign-ups are closed until an admin opens them ───────────────────────────
select tests.expect_error($q$
  insert into public.person_requests (org_id, kind, full_name, email, phone)
  values ('aaaaaaaa-0000-0000-0000-000000000081', 'signup', 'Kel Brady', 'kel81@example.com', '0400 000 081')
$q$, 'Sign-ups are closed');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222281","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$ select public.set_signup_open('aaaaaaaa-0000-0000-0000-000000000081', true) $q$, 'Only an admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111181","role":"authenticated"}', true);
set local role authenticated;
select public.set_signup_open('aaaaaaaa-0000-0000-0000-000000000081', true);
-- An account does not write a sign-up, the office included.
select tests.expect_error($q$
  insert into public.person_requests (org_id, kind, full_name, email, phone)
  values ('aaaaaaaa-0000-0000-0000-000000000081', 'signup', 'Kel Brady', 'kel81@example.com', '0400 000 081')
$q$, 'sign-up page');
reset role;
select set_config('request.jwt.claims', '', true);
do $$ begin
  assert (select signup_open from public.organisations where id = 'aaaaaaaa-0000-0000-0000-000000000081'), 'an admin could not open sign-ups';
  raise notice 'PASS  sign-ups are closed until an admin opens them, and no account writes one';
end $$;

-- ── The server writes a sign-up; it is born waiting, whatever was sent ──────
insert into public.person_requests (id, org_id, kind, status, full_name, email, phone, employer, emergency_contact, date_of_birth, address, medical, decided_by, approved_name, email_confirmed_at)
values ('dddddddd-0000-0000-0000-000000008101', 'aaaaaaaa-0000-0000-0000-000000000081', 'signup', 'approved', '  Kel   Brady ', ' Kel81@Example.com ', '0400 000 081',
        'Brady Earthmoving', 'Pat Brady 0400 111 081', date '1990-04-12', '1 Example St, Perth', 'Allergic to bee stings', '11111111-1111-1111-1111-111111111181', 'Somebody Else', now());
insert into public.person_request_keys (request_id, confirm_token, upload_key) values ('dddddddd-0000-0000-0000-000000008101', 'confirm-81', 'upload-81');
do $$
declare r public.person_requests;
begin
  select * into r from public.person_requests where id = 'dddddddd-0000-0000-0000-000000008101';
  assert r.status = 'pending' and r.decided_by is null and r.approved_name is null, 'a sign-up was born decided';
  assert r.email_confirmed_at is null, 'a sign-up was born with its email confirmed';
  assert r.full_name = 'Kel Brady' and r.email = 'kel81@example.com', 'the name or email was not tidied';
  assert r.user_id is null and r.staff_id is null, 'a sign-up was born with an account';
  raise notice 'PASS  a sign-up is born waiting and unconfirmed, tidied, with no account';
end $$;
select tests.expect_error($q$
  insert into public.person_requests (org_id, kind, full_name, email, phone)
  values ('aaaaaaaa-0000-0000-0000-000000000081', 'signup', 'Kel Brady', 'KEL81@example.com', '0400 000 081')
$q$, 'person_requests_one_pending_signup');
select tests.expect_error($q$
  insert into public.person_requests (org_id, kind, full_name, email, phone)
  values ('aaaaaaaa-0000-0000-0000-000000000081', 'signup', 'No Email', 'not-an-email', '0400 000 081')
$q$, 'email address');
select tests.expect_error($q$
  insert into public.person_requests (org_id, kind, full_name, email, phone, date_of_birth)
  values ('aaaaaaaa-0000-0000-0000-000000000081', 'signup', 'Too Young', 'young81@example.com', '0400 000 081', current_date + 30)
$q$, 'date of birth');

-- Its tickets, and the photograph filed once under the ticket's own name.
insert into public.person_request_tickets (id, request_id, org_id, ticket_type, ticket_no, issued_on, expires_on, accepted, photo_path) values
  ('eeeeeeee-0000-0000-0000-000000008101', 'dddddddd-0000-0000-0000-000000008101', 'aaaaaaaa-0000-0000-0000-000000000081', 'white_card', 'WC81', date '2020-01-01', null, true, 'somewhere/else.jpg'),
  ('eeeeeeee-0000-0000-0000-000000008102', 'dddddddd-0000-0000-0000-000000008101', 'aaaaaaaa-0000-0000-0000-000000000081', 'excavator', null, null, null, null, null);
select tests.expect_error($q$
  insert into public.person_request_tickets (request_id, org_id, ticket_type, issued_on, expires_on)
  values ('dddddddd-0000-0000-0000-000000008101', 'aaaaaaaa-0000-0000-0000-000000000081', 'first_aid', date '2024-01-01', date '2023-01-01')
$q$, 'expire before');
select tests.expect_error($q$
  update public.person_request_tickets set photo_path = 'aaaaaaaa-0000-0000-0000-000000000081/not-this-ticket.jpg' where id = 'eeeeeeee-0000-0000-0000-000000008101'
$q$, 'filed once');
update public.person_request_tickets set photo_path = 'aaaaaaaa-0000-0000-0000-000000000081/eeeeeeee-0000-0000-0000-000000008101.jpg' where id = 'eeeeeeee-0000-0000-0000-000000008101';
select tests.expect_error($q$
  update public.person_request_tickets set photo_path = 'aaaaaaaa-0000-0000-0000-000000000081/eeeeeeee-0000-0000-0000-000000008101.png' where id = 'eeeeeeee-0000-0000-0000-000000008101'
$q$, 'filed once');
select tests.expect_error($q$
  update public.person_request_tickets set ticket_no = 'CHANGED' where id = 'eeeeeeee-0000-0000-0000-000000008101'
$q$, 'not changed once');
select tests.expect_error($q$
  update public.person_request_tickets set accepted = true where id = 'eeeeeeee-0000-0000-0000-000000008101'
$q$, 'office decides');
do $$
declare t public.person_request_tickets;
begin
  select * into t from public.person_request_tickets where id = 'eeeeeeee-0000-0000-0000-000000008101';
  assert t.accepted is null, 'a ticket was born accepted';
  assert t.photo_path = 'aaaaaaaa-0000-0000-0000-000000000081/eeeeeeee-0000-0000-0000-000000008101.jpg', 'the photograph was not filed under the ticket';
  raise notice 'PASS  a ticket is born undecided; its photograph is filed once, by the server, under its own name';
end $$;
insert into storage.objects (bucket_id, name) values
  ('crew-tickets', 'aaaaaaaa-0000-0000-0000-000000000081/eeeeeeee-0000-0000-0000-000000008101.jpg');

-- The email is confirmed by the server, once; what was asked is not rewritten.
select tests.expect_error($q$
  update public.person_requests set phone = '0499 999 999' where id = 'dddddddd-0000-0000-0000-000000008101'
$q$, 'not changed');
update public.person_requests set email_confirmed_at = now() - interval '3 days' where id = 'dddddddd-0000-0000-0000-000000008101';
select tests.expect_error($q$
  update public.person_requests set email_confirmed_at = now() - interval '1 day' where id = 'dddddddd-0000-0000-0000-000000008101'
$q$, 'confirmed by its owner');
-- The server does not decide.
select tests.expect_error($q$
  update public.person_requests set status = 'declined', decline_reason = 'no' where id = 'dddddddd-0000-0000-0000-000000008101'
$q$, 'by the office');
do $$ begin
  assert (select email_confirmed_at from public.person_requests where id = 'dddddddd-0000-0000-0000-000000008101') = now(), 'the confirmation was not stamped by the database';
  raise notice 'PASS  the email is confirmed once, by the server; the server decides nothing';
end $$;

-- ── Who reads a sign-up: the office, nobody else ───────────────────────────
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333381","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  assert (select count(*) from public.person_requests) = 0, 'a labourer read a sign-up';
  assert (select count(*) from public.person_request_tickets) = 0, 'a labourer read a sign-up''s tickets';
  assert (select count(*) from storage.objects where bucket_id = 'crew-tickets') = 0, 'a labourer read a stranger''s ticket photograph';
end $$;
select tests.expect_error($q$ select * from public.person_request_keys $q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222281","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  assert (select count(*) from public.person_requests) = 0, 'a supervisor read a sign-up';
  assert (select count(*) from storage.objects where bucket_id = 'crew-tickets') = 1, 'the record''s readers lost the ticket photographs';
end $$;
-- A supervisor is not the office.
update public.person_requests set status = 'declined', decline_reason = 'no' where id = 'dddddddd-0000-0000-0000-000000008101';
reset role;
do $$ begin
  assert (select status from public.person_requests where id = 'dddddddd-0000-0000-0000-000000008101') = 'pending', 'a supervisor decided a sign-up';
  raise notice 'PASS  a sign-up is read by the office alone; a labourer reads no stranger''s ticket photograph';
end $$;

-- ── The office decides, once ───────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111181","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  assert (select count(*) from public.person_requests) = 1 and (select count(*) from public.person_request_tickets) = 2, 'the office could not read the sign-up';
end $$;
select tests.expect_error($q$
  update public.person_requests set status = 'declined' where id = 'dddddddd-0000-0000-0000-000000008101'
$q$, 'Say why');
select tests.expect_error($q$
  update public.person_requests set status = 'approved' where id = 'dddddddd-0000-0000-0000-000000008101'
$q$, 'names the person');
select tests.expect_error($q$
  update public.person_requests set decided_at = now() where id = 'dddddddd-0000-0000-0000-000000008101'
$q$, 'one step');
-- The person goes on the staff list, the tickets are taken or left, then the request is closed.
insert into public.staff (id, org_id, name, phone, employer, emergency_contact)
values ('cccccccc-0000-0000-0000-000000008101', 'aaaaaaaa-0000-0000-0000-000000000081', 'Kelvin Brady', '0400 000 081', 'Brady Earthmoving', 'Pat Brady 0400 111 081');
insert into public.staff_details (staff_id, org_id, date_of_birth, address, medical)
values ('cccccccc-0000-0000-0000-000000008101', 'aaaaaaaa-0000-0000-0000-000000000081', date '1990-04-12', '1 Example St, Perth', 'Allergic to bee stings');
update public.person_request_tickets set accepted = true where id = 'eeeeeeee-0000-0000-0000-000000008101';
update public.person_request_tickets set accepted = false where id = 'eeeeeeee-0000-0000-0000-000000008102';
insert into public.crew_tickets (id, org_id, person_name, ticket_type, ticket_no, issued_on, photo_path)
values ('eeeeeeee-0000-0000-0000-000000008101', 'aaaaaaaa-0000-0000-0000-000000000081', 'Kelvin Brady', 'white_card', 'WC81', date '2020-01-01',
        'aaaaaaaa-0000-0000-0000-000000000081/eeeeeeee-0000-0000-0000-000000008101.jpg');
update public.person_requests set status = 'approved', staff_id = 'cccccccc-0000-0000-0000-000000008101', approved_name = 'whatever', decided_by = '22222222-2222-2222-2222-222222222281'
 where id = 'dddddddd-0000-0000-0000-000000008101';
do $$
declare r public.person_requests;
begin
  select * into r from public.person_requests where id = 'dddddddd-0000-0000-0000-000000008101';
  assert r.status = 'approved' and r.decided_by = '11111111-1111-1111-1111-111111111181' and r.decided_at = now(), 'the decision was not stamped by the database';
  assert r.approved_name = 'Kelvin Brady', 'the name it went onto the sheets under was not kept';
  assert r.full_name = 'Kel Brady', 'what the person typed was rewritten';
  raise notice 'PASS  the office approves once: who, when and the name on the sheets are the database''s';
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
select tests.expect_error($q$
  update public.person_requests set status = 'declined', decline_reason = 'changed my mind' where id = 'dddddddd-0000-0000-0000-000000008101'
$q$, 'has been decided');
select tests.expect_error($q$
  update public.person_request_tickets set accepted = true where id = 'eeeeeeee-0000-0000-0000-000000008102'
$q$, 'has been decided');
select tests.expect_error($q$ delete from public.person_requests where id = 'dddddddd-0000-0000-0000-000000008101' $q$, 'never changed or removed');
select tests.expect_error($q$
  insert into public.person_request_tickets (request_id, org_id, ticket_type) values ('dddddddd-0000-0000-0000-000000008101', 'aaaaaaaa-0000-0000-0000-000000000081', 'roller')
$q$, 'still waiting');
do $$ begin raise notice 'PASS  a decided request and its tickets are frozen, and never removed'; end $$;

-- A declined one keeps its reason.
insert into public.person_requests (id, org_id, kind, full_name, email, phone)
values ('dddddddd-0000-0000-0000-000000008102', 'aaaaaaaa-0000-0000-0000-000000000081', 'signup', 'Nobody Known', 'nobody81@example.com', '0400 222 081');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111181","role":"authenticated"}', true);
set local role authenticated;
update public.person_requests set status = 'declined', decline_reason = '  Not someone we know  ' where id = 'dddddddd-0000-0000-0000-000000008102';
do $$ begin
  assert (select decline_reason from public.person_requests where id = 'dddddddd-0000-0000-0000-000000008102') = 'Not someone we know', 'the reason was not kept';
  raise notice 'PASS  a sign-up is declined with its reason';
end $$;
reset role;

-- ── A member asks about themselves, and only themselves ────────────────────
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333381","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$
  insert into public.person_requests (org_id, kind, user_id, staff_id, full_name, phone)
  values ('aaaaaaaa-0000-0000-0000-000000000081', 'update', '33333333-3333-3333-3333-333333333381', 'cccccccc-0000-0000-0000-000000008101', 'x', '0400 333 081')
$q$, 'your own details');
insert into public.person_requests (id, org_id, kind, user_id, staff_id, full_name, email, phone, employer, emergency_contact, medical)
select 'dddddddd-0000-0000-0000-000000008103', 'aaaaaaaa-0000-0000-0000-000000000081', 'update', '33333333-3333-3333-3333-333333333381', d.staff_id,
       'King Mick', 'new81@example.com', '0400 333 081', 'My Own Company', 'Lee Tan 0400 444 081', 'Asthma — carries a puffer'
  from public.my_details() d;
insert into public.person_request_tickets (id, request_id, org_id, ticket_type, expires_on)
values ('eeeeeeee-0000-0000-0000-000000008103', 'dddddddd-0000-0000-0000-000000008103', 'aaaaaaaa-0000-0000-0000-000000000081', 'first_aid', current_date + 400);
do $$
declare r public.person_requests;
begin
  select * into r from public.person_requests where id = 'dddddddd-0000-0000-0000-000000008103';
  assert r.full_name = 'Mick Tan', 'a member renamed themselves through a request';
  assert r.email is null and r.employer is null, 'a member changed their login email or their employer through a request';
  assert r.phone = '0400 333 081' and r.medical is not null, 'what the member asked for was not kept';
  assert (select count(*) from public.person_requests) = 1, 'a labourer read someone else''s request';
  raise notice 'PASS  a member asks to change their own details; the name, the login email and the employer are not theirs to change';
end $$;
select tests.expect_error($q$
  insert into public.person_requests (org_id, kind, user_id, staff_id, full_name, phone)
  select 'aaaaaaaa-0000-0000-0000-000000000081', 'update', '33333333-3333-3333-3333-333333333381', d.staff_id, 'x', '0400 555 081' from public.my_details() d
$q$, 'person_requests_one_pending_update');
-- They do not approve it themselves.
select tests.expect_error($q$
  update public.person_requests set status = 'approved' where id = 'dddddddd-0000-0000-0000-000000008103'
$q$, 'by the office');
reset role;

-- Somebody else on the job reads none of it and adds nothing to it.
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444481","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  assert (select count(*) from public.person_requests) = 0, 'a labourer read another labourer''s request';
end $$;
select tests.expect_error($q$
  insert into public.person_request_tickets (request_id, org_id, ticket_type) values ('dddddddd-0000-0000-0000-000000008103', 'aaaaaaaa-0000-0000-0000-000000000081', 'roller')
$q$, 'your own request');
reset role;

-- The office does not withdraw it; the person does, and may then ask again.
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111181","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$
  update public.person_requests set status = 'withdrawn' where id = 'dddddddd-0000-0000-0000-000000008103'
$q$, 'Only the person who asked');
reset role;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333381","role":"authenticated"}', true);
set local role authenticated;
update public.person_requests set status = 'withdrawn' where id = 'dddddddd-0000-0000-0000-000000008103';
insert into public.person_requests (id, org_id, kind, user_id, staff_id, full_name, phone, emergency_contact, date_of_birth, address, medical)
select 'dddddddd-0000-0000-0000-000000008104', 'aaaaaaaa-0000-0000-0000-000000000081', 'update', '33333333-3333-3333-3333-333333333381', d.staff_id,
       'x', '0400 333 081', 'Lee Tan 0400 444 081', date '1988-02-03', '9 Sample Rd, Perth', 'Asthma — carries a puffer'
  from public.my_details() d;
do $$ begin
  assert (select status from public.person_requests where id = 'dddddddd-0000-0000-0000-000000008103') = 'withdrawn', 'the person could not withdraw their own request';
  raise notice 'PASS  only the person who asked withdraws a request, and may then ask again';
end $$;
-- The private details are not theirs to write, nor to read from the table.
select tests.expect_error($q$
  insert into public.staff_details (staff_id, org_id, medical) select d.staff_id, d.org_id, 'self-written' from public.my_details() d
$q$, 'row-level security');
do $$ begin
  assert (select count(*) from public.staff_details) = 0, 'a labourer read the private details table';
end $$;
reset role;

-- The office approves it and writes the record.
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111181","role":"authenticated"}', true);
set local role authenticated;
update public.staff set phone = '0400 333 081', emergency_contact = 'Lee Tan 0400 444 081' where org_id = 'aaaaaaaa-0000-0000-0000-000000000081' and lower(name) = 'mick tan';
insert into public.staff_details (staff_id, org_id, date_of_birth, address, medical)
select s.id, s.org_id, date '1988-02-03', '9 Sample Rd, Perth', 'Asthma — carries a puffer' from public.staff s
 where s.org_id = 'aaaaaaaa-0000-0000-0000-000000000081' and lower(s.name) = 'mick tan';
update public.person_requests set status = 'approved' where id = 'dddddddd-0000-0000-0000-000000008104';
select tests.expect_error($q$
  insert into public.staff_details (staff_id, org_id, date_of_birth) values ('cccccccc-0000-0000-0000-000000008101', 'aaaaaaaa-0000-0000-0000-000000000081', date '1800-01-01')
$q$, 'date of birth');
-- The policy gives nobody a row to remove …
delete from public.staff_details;
reset role;
-- … and the trigger refuses whoever the policy does not stop.
do $$ begin
  assert (select count(*) from public.staff_details where org_id = 'aaaaaaaa-0000-0000-0000-000000000081') = 2, 'private details were removed';
end $$;
select tests.expect_error($q$ delete from public.staff_details where org_id = 'aaaaaaaa-0000-0000-0000-000000000081' $q$, 'never changed or removed');

-- ── What each person then reads ────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333381","role":"authenticated"}', true);
set local role authenticated;
do $$
declare d record;
begin
  select * into d from public.my_details();
  assert d.name = 'Mick Tan' and d.date_of_birth = date '1988-02-03' and d.address = '9 Sample Rd, Perth' and d.medical like 'Asthma%', 'a person could not read their own details';
  assert (select count(*) from public.my_details()) = 1, 'a person read somebody else''s details';
  assert (select count(*) from public.crew_emergency_details('bbbbbbbb-0000-0000-0000-000000000081')) = 0, 'a labourer read the crew''s medical notes';
  raise notice 'PASS  a person reads their own details and nobody else''s; a labourer reads no crew medical notes';
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222281","role":"authenticated"}', true);
set local role authenticated;
do $$
declare m record;
begin
  select * into m from public.crew_emergency_details('bbbbbbbb-0000-0000-0000-000000000081') where name = 'Mick Tan';
  assert m.emergency_contact = 'Lee Tan 0400 444 081' and m.medical like 'Asthma%', 'whoever runs the job could not read who to call and what to know';
  assert (select count(*) from public.crew_emergency_details('bbbbbbbb-0000-0000-0000-000000000081')) = 2, 'the crew list was not the job''s';
  assert (select count(*) from public.staff_details) = 0, 'a supervisor read a date of birth or an address';
  raise notice 'PASS  whoever runs the job reads who to call and the medical notes — not the address or the birthday';
end $$;
reset role;

-- The holder of a ticket reads its photograph; another labourer does not.
select set_config('request.jwt.claims', '', true);
update public.profiles set full_name = 'Kelvin Brady' where id = '44444444-4444-4444-4444-444444444481';
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444481","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'crew-tickets') = 1, 'the holder could not read their own ticket photograph';
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333381","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'crew-tickets') = 0, 'a labourer read another person''s ticket photograph';
  raise notice 'PASS  a ticket photograph is read by the record''s readers and its holder';
end $$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ── Forty an hour, and no more ─────────────────────────────────────────────
insert into public.person_requests (org_id, kind, full_name, email, phone)
select 'aaaaaaaa-0000-0000-0000-000000000081', 'signup', 'Flood ' || g, 'flood' || g || '@example.com', '0400 000 000'
  from generate_series(1, 38) g;
select tests.expect_error($q$
  insert into public.person_requests (org_id, kind, full_name, email, phone)
  values ('aaaaaaaa-0000-0000-0000-000000000081', 'signup', 'One Too Many', 'toomany81@example.com', '0400 000 000')
$q$, 'signups busy');
do $$ begin raise notice 'PASS  a company takes forty sign-ups an hour and refuses the next'; end $$;

do $$ begin raise notice 'ALL PERSON REQUEST TESTS PASSED'; end $$;
rollback;
