-- ============================================================================
-- Signing up, and keeping your own details (README R197).
--
-- Mitchell: "i want to create the system so people can fill in their info and
-- sign up to use the app. Once they have signed up, i need to approve them.
-- then all their info is online."
--
-- Until now a person existed in the app only when the office typed them in.
-- This lets the person type themselves in — name, mobile, email, who they work
-- for, who to call, date of birth, address, anything medical a supervisor
-- should know, and their tickets with a photograph of each — and puts NOTHING
-- on the record until the office approves it:
--
--   * person_requests — one row per thing asked for. kind 'signup' is a
--     stranger asking to join (no account; written only by the server, only
--     while the company's sign-ups are open, at most forty an hour); kind
--     'update' is a member asking to change their OWN details or add a ticket.
--     What was asked is frozen the moment it is written. It ends approved or
--     declined by the office (with a reason), or withdrawn by its owner.
--   * person_request_tickets — the tickets asked for. An accepted one becomes
--     a crew_tickets row under the SAME id, so the photograph is filed once.
--   * staff_details — date of birth, address and medical notes, beside the
--     staff row and readable by the office alone. The person reads their own
--     through my_details(); whoever runs a job reads the crew's emergency
--     contacts and medical notes through crew_emergency_details(), nothing else.
--   * A ticket photograph was readable by every member of the company, the
--     labourer included. With licences arriving from people nobody has met yet
--     that is too wide: it is now the record's readers, and the holder.
--
-- Nothing here makes an account. Sign-ups in the auth service stay off; the
-- account is made at approval, by the same path as Add person (R148).
-- ============================================================================

alter table public.organisations add column signup_open boolean not null default false;
comment on column public.organisations.signup_open is
  'Whether the public sign-up page takes applications for this company. Set by an admin through set_signup_open. README R197.';

create or replace function public.set_signup_open(p_org uuid, p_open boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_org_admin(p_org) then
    raise exception 'Only an admin opens or closes the company''s sign-ups.' using errcode = 'insufficient_privilege';
  end if;
  update public.organisations set signup_open = coalesce(p_open, false) where id = p_org;
  return coalesce(p_open, false);
end;
$$;
revoke all on function public.set_signup_open(uuid, boolean) from public, anon;
grant execute on function public.set_signup_open(uuid, boolean) to authenticated;

-- The caller's own name on the sheets, compared the way the sheets compare names.
create or replace function app.is_own_name(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles pr
     where pr.id = (select auth.uid())
       and pr.full_name is not null
       and lower(regexp_replace(btrim(pr.full_name), '\s+', ' ', 'g'))
         = lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'))
  );
$$;
grant execute on function app.is_own_name(text) to authenticated;

-- ---------------------------------------------------------------------------
-- staff_details: what the office alone reads about a person.
-- ---------------------------------------------------------------------------
create table public.staff_details (
  staff_id      uuid primary key references public.staff (id),
  org_id        uuid not null references public.organisations (id),
  date_of_birth date,
  address       text,
  medical       text,
  updated_by    uuid default auth.uid(),
  updated_at    timestamptz not null default now()
);
comment on table public.staff_details is
  'Date of birth, address and medical notes for a person on the staff list. Office only; the person reads their own through my_details(). README R197.';

create or replace function app.staff_details_tidy()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select s.org_id into v_org from public.staff s where s.id = new.staff_id;
  if v_org is null then
    raise exception 'These details belong to someone on the staff list.' using errcode = 'check_violation';
  end if;
  new.org_id := v_org;
  new.address := nullif(btrim(regexp_replace(coalesce(new.address, ''), '[ \t]+', ' ', 'g')), '');
  new.medical := nullif(btrim(coalesce(new.medical, '')), '');
  if new.date_of_birth is not null
     and (new.date_of_birth < date '1900-01-01' or new.date_of_birth > (now() at time zone 'Australia/Perth')::date) then
    raise exception 'That date of birth cannot be right.' using errcode = 'check_violation';
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;
create trigger staff_details_tidy before insert or update on public.staff_details
  for each row execute function app.staff_details_tidy();
create trigger a_staff_details_no_delete before delete on public.staff_details
  for each row execute function app.frozen_row();

alter table public.staff_details enable row level security;
create policy staff_details_select on public.staff_details for select to authenticated using (app.is_org_office(org_id));
create policy staff_details_insert on public.staff_details for insert to authenticated with check (app.is_org_office(org_id));
create policy staff_details_update on public.staff_details for update to authenticated using (app.is_org_office(org_id)) with check (app.is_org_office(org_id));
grant select, insert, update on public.staff_details to authenticated;
grant all on public.staff_details to service_role;

-- ---------------------------------------------------------------------------
-- person_requests: what someone asked for, and what the office decided.
-- ---------------------------------------------------------------------------
create table public.person_requests (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organisations (id),
  kind               text not null check (kind in ('signup', 'update')),
  status             text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  -- update: who asks. signup: the account made for them at approval.
  user_id            uuid references auth.users (id),
  -- update: whose record. signup: the staff row they became at approval.
  staff_id           uuid references public.staff (id),
  full_name          text not null,
  email              text,
  phone              text,
  -- Who employs them when it is not the company itself. Null = the company's own.
  employer           text,
  emergency_contact  text,
  date_of_birth      date,
  address            text,
  medical            text,
  email_confirmed_at timestamptz,
  decided_by         uuid references auth.users (id),
  decided_at         timestamptz,
  decline_reason     text,
  -- The name a sign-up went onto the sheets under, where the office corrected what was typed.
  approved_name      text,
  created_at         timestamptz not null default now()
);
comment on table public.person_requests is
  'A sign-up (a stranger asking to join) or an update (a member asking to change their own details). Frozen as asked; decided once. README R197.';
create index person_requests_org_status on public.person_requests (org_id, status, created_at desc);
create unique index person_requests_one_pending_signup on public.person_requests (org_id, lower(email)) where kind = 'signup' and status = 'pending';
create unique index person_requests_one_pending_update on public.person_requests (org_id, user_id) where kind = 'update' and status = 'pending';

-- The keys a sign-up is confirmed and its photographs uploaded with. No policy: the server's alone.
create table public.person_request_keys (
  request_id    uuid primary key references public.person_requests (id),
  confirm_token text not null,
  upload_key    text not null
);
alter table public.person_request_keys enable row level security;
revoke all on public.person_request_keys from anon, authenticated;
grant all on public.person_request_keys to service_role;

create or replace function app.person_requests_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_staff  public.staff;
  v_recent integer;
begin
  new.status := 'pending';
  new.decided_by := null; new.decided_at := null; new.decline_reason := null; new.approved_name := null;
  new.email_confirmed_at := null;
  new.created_at := now();
  new.full_name := btrim(regexp_replace(coalesce(new.full_name, ''), '\s+', ' ', 'g'));
  new.email := nullif(lower(btrim(coalesce(new.email, ''))), '');
  new.phone := nullif(btrim(regexp_replace(coalesce(new.phone, ''), '\s+', ' ', 'g')), '');
  new.employer := nullif(btrim(regexp_replace(coalesce(new.employer, ''), '\s+', ' ', 'g')), '');
  new.emergency_contact := nullif(btrim(regexp_replace(coalesce(new.emergency_contact, ''), '\s+', ' ', 'g')), '');
  new.address := nullif(btrim(regexp_replace(coalesce(new.address, ''), '[ \t]+', ' ', 'g')), '');
  new.medical := nullif(btrim(coalesce(new.medical, '')), '');
  if new.date_of_birth is not null
     and (new.date_of_birth < date '1900-01-01' or new.date_of_birth > (now() at time zone 'Australia/Perth')::date) then
    raise exception 'That date of birth cannot be right.' using errcode = 'check_violation';
  end if;

  if new.kind = 'signup' then
    if auth.uid() is not null then
      raise exception 'A sign-up comes through the sign-up page.' using errcode = 'insufficient_privilege';
    end if;
    if length(new.full_name) < 2 then
      raise exception 'A sign-up carries the person''s name.' using errcode = 'check_violation';
    end if;
    if new.email is null or new.email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception 'A sign-up carries an email address.' using errcode = 'check_violation';
    end if;
    if new.phone is null then
      raise exception 'A sign-up carries a mobile number.' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.organisations o where o.id = new.org_id and o.signup_open) then
      raise exception 'Sign-ups are closed.' using errcode = 'check_violation';
    end if;
    new.user_id := null; new.staff_id := null;
    -- One at a time per company, so the hourly limit holds under a flood.
    perform pg_advisory_xact_lock(hashtext('signup:' || new.org_id::text));
    select count(*) into v_recent from public.person_requests r
     where r.org_id = new.org_id and r.kind = 'signup' and r.created_at > now() - interval '1 hour';
    if v_recent >= 40 then
      raise exception 'signups busy' using errcode = 'check_violation';
    end if;
  else
    if auth.uid() is null then
      raise exception 'A change to someone''s details is asked for by that person.' using errcode = 'insufficient_privilege';
    end if;
    new.user_id := auth.uid();
    select * into v_staff from public.staff s where s.id = new.staff_id;
    if v_staff.id is null or v_staff.org_id <> new.org_id or not v_staff.active or not app.is_own_name(v_staff.name) then
      raise exception 'You can only ask to change your own details.' using errcode = 'insufficient_privilege';
    end if;
    -- The name is the office's to change (rename_staff), the login's email is not changed here, and who employs them is the office's.
    new.full_name := v_staff.name;
    new.email := null;
    new.employer := v_staff.employer;
  end if;
  return new;
end;
$$;
create trigger b_person_requests_before_insert before insert on public.person_requests
  for each row execute function app.person_requests_before_insert();

create or replace function app.person_requests_before_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'pending' then
    raise exception 'This request has been decided and is not changed.' using errcode = 'check_violation';
  end if;
  if new.org_id is distinct from old.org_id
     or new.kind is distinct from old.kind
     or new.full_name is distinct from old.full_name
     or new.email is distinct from old.email
     or new.phone is distinct from old.phone
     or new.employer is distinct from old.employer
     or new.emergency_contact is distinct from old.emergency_contact
     or new.date_of_birth is distinct from old.date_of_birth
     or new.address is distinct from old.address
     or new.medical is distinct from old.medical
     or new.created_at is distinct from old.created_at then
    raise exception 'What was asked for is not changed: it is approved, declined or withdrawn as it stands.' using errcode = 'check_violation';
  end if;

  -- The email address is confirmed by whoever opens the link sent to it; the server records that, nobody else.
  if new.email_confirmed_at is distinct from old.email_confirmed_at then
    if auth.uid() is not null or old.email_confirmed_at is not null or old.kind <> 'signup' then
      raise exception 'An email address is confirmed by its owner.' using errcode = 'insufficient_privilege';
    end if;
    new.email_confirmed_at := now();
  end if;

  if new.status = 'pending' then
    if new.decided_by is distinct from old.decided_by or new.decided_at is distinct from old.decided_at
       or new.decline_reason is distinct from old.decline_reason or new.approved_name is distinct from old.approved_name
       or new.user_id is distinct from old.user_id or new.staff_id is distinct from old.staff_id then
      raise exception 'A request is decided in one step.' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.status = 'withdrawn' then
    if old.kind <> 'update' or auth.uid() is null or auth.uid() <> old.user_id then
      raise exception 'Only the person who asked withdraws a request.' using errcode = 'insufficient_privilege';
    end if;
    new.decided_by := auth.uid(); new.decided_at := now();
    new.decline_reason := null; new.approved_name := null;
    new.user_id := old.user_id; new.staff_id := old.staff_id;
    return new;
  end if;

  -- Approved or declined: a person in the office, never the server on its own.
  if auth.uid() is null or not app.is_org_office(old.org_id) then
    raise exception 'A request is approved or declined by the office.' using errcode = 'insufficient_privilege';
  end if;
  new.decided_by := auth.uid(); new.decided_at := now();
  if new.status = 'declined' then
    new.decline_reason := nullif(btrim(coalesce(new.decline_reason, '')), '');
    if new.decline_reason is null then
      raise exception 'Say why it is declined.' using errcode = 'check_violation';
    end if;
    new.user_id := old.user_id; new.staff_id := old.staff_id; new.approved_name := null;
    return new;
  end if;

  new.decline_reason := null;
  if old.kind = 'update' then
    new.user_id := old.user_id; new.staff_id := old.staff_id; new.approved_name := null;
    return new;
  end if;
  if new.staff_id is null or not exists (select 1 from public.staff s where s.id = new.staff_id and s.org_id = old.org_id) then
    raise exception 'An approved sign-up names the person on the staff list.' using errcode = 'check_violation';
  end if;
  select s.name into new.approved_name from public.staff s where s.id = new.staff_id;
  return new;
end;
$$;
create trigger b_person_requests_before_update before update on public.person_requests
  for each row execute function app.person_requests_before_update();
create trigger a_person_requests_no_delete before delete on public.person_requests
  for each row execute function app.frozen_row();

alter table public.person_requests enable row level security;
create policy person_requests_select on public.person_requests for select to authenticated
  using (app.is_org_office(org_id) or user_id = (select auth.uid()));
create policy person_requests_insert_own on public.person_requests for insert to authenticated
  with check (kind = 'update' and user_id = (select auth.uid()) and app.is_org_member(org_id));
create policy person_requests_update on public.person_requests for update to authenticated
  using (status = 'pending' and (app.is_org_office(org_id) or user_id = (select auth.uid())))
  with check (app.is_org_office(org_id) or user_id = (select auth.uid()));
grant select, insert, update on public.person_requests to authenticated;
grant all on public.person_requests to service_role;

-- ---------------------------------------------------------------------------
-- person_request_tickets: the tickets asked for.
-- ---------------------------------------------------------------------------
create table public.person_request_tickets (
  -- Becomes the crew_tickets id when accepted, so the photograph is filed once under one name.
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.person_requests (id),
  org_id      uuid not null references public.organisations (id),
  ticket_type text not null,
  ticket_no   text,
  issued_on   date,
  expires_on  date,
  notes       text,
  photo_path  text,
  -- Null until the office decides: true becomes a ticket, false is left out.
  accepted    boolean,
  created_at  timestamptz not null default now()
);
create index person_request_tickets_request on public.person_request_tickets (request_id);

create or replace function app.person_request_tickets_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_req public.person_requests;
  v_n   integer;
begin
  if tg_op = 'INSERT' then
    select * into v_req from public.person_requests r where r.id = new.request_id;
    if v_req.id is null or v_req.status <> 'pending' then
      raise exception 'A ticket is added to a request that is still waiting.' using errcode = 'check_violation';
    end if;
    if auth.uid() is not null and (v_req.kind <> 'update' or v_req.user_id <> auth.uid()) then
      raise exception 'You can only add tickets to your own request.' using errcode = 'insufficient_privilege';
    end if;
    new.org_id := v_req.org_id;
    new.accepted := null; new.photo_path := null; new.created_at := now();
    new.ticket_type := btrim(coalesce(new.ticket_type, ''));
    if new.ticket_type = '' then
      raise exception 'Say which ticket it is.' using errcode = 'check_violation';
    end if;
    new.ticket_no := nullif(btrim(coalesce(new.ticket_no, '')), '');
    new.notes := nullif(btrim(coalesce(new.notes, '')), '');
    if new.issued_on is not null and new.issued_on > (now() at time zone 'Australia/Perth')::date then
      raise exception 'A ticket is not issued in the future.' using errcode = 'check_violation';
    end if;
    if new.issued_on is not null and new.expires_on is not null and new.expires_on < new.issued_on then
      raise exception 'A ticket does not expire before it is issued.' using errcode = 'check_violation';
    end if;
    select count(*) into v_n from public.person_request_tickets t where t.request_id = new.request_id;
    if v_n >= 15 then
      raise exception 'Fifteen tickets is the most one request carries.' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  select * into v_req from public.person_requests r where r.id = old.request_id;
  if v_req.status <> 'pending' then
    raise exception 'This request has been decided and is not changed.' using errcode = 'check_violation';
  end if;
  if new.request_id is distinct from old.request_id or new.org_id is distinct from old.org_id
     or new.ticket_type is distinct from old.ticket_type or new.ticket_no is distinct from old.ticket_no
     or new.issued_on is distinct from old.issued_on or new.expires_on is distinct from old.expires_on
     or new.notes is distinct from old.notes or new.created_at is distinct from old.created_at then
    raise exception 'A ticket is not changed once it is asked for.' using errcode = 'check_violation';
  end if;
  -- The photograph is filed once, by the server, under the ticket's own name.
  if new.photo_path is distinct from old.photo_path then
    if auth.uid() is not null or old.photo_path is not null
       or new.photo_path is null
       or new.photo_path !~ ('^' || old.org_id::text || '/' || old.id::text || '\.(jpg|jpeg|png|webp)$') then
      raise exception 'A ticket''s photograph is filed once, under the ticket''s own name.' using errcode = 'check_violation';
    end if;
  end if;
  -- Taking a ticket or leaving it out is the office's.
  if new.accepted is distinct from old.accepted then
    if auth.uid() is null or not app.is_org_office(old.org_id) then
      raise exception 'The office decides which tickets are taken.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end;
$$;
create trigger b_person_request_tickets_before_write before insert or update on public.person_request_tickets
  for each row execute function app.person_request_tickets_before_write();
create trigger a_person_request_tickets_no_delete before delete on public.person_request_tickets
  for each row execute function app.frozen_row();

alter table public.person_request_tickets enable row level security;
create policy person_request_tickets_select on public.person_request_tickets for select to authenticated
  using (exists (select 1 from public.person_requests r where r.id = request_id
                  and (app.is_org_office(r.org_id) or r.user_id = (select auth.uid()))));
create policy person_request_tickets_insert_own on public.person_request_tickets for insert to authenticated
  with check (exists (select 1 from public.person_requests r where r.id = request_id
                       and r.kind = 'update' and r.status = 'pending' and r.user_id = (select auth.uid())));
create policy person_request_tickets_update_office on public.person_request_tickets for update to authenticated
  using (app.is_org_office(org_id)) with check (app.is_org_office(org_id));
grant select, insert, update on public.person_request_tickets to authenticated;
grant all on public.person_request_tickets to service_role;

-- ---------------------------------------------------------------------------
-- What a person reads of themselves, and what the job reads in an emergency.
-- ---------------------------------------------------------------------------
create or replace function public.my_details()
returns table (org_id uuid, staff_id uuid, name text, role text, phone text, employer text,
               emergency_contact text, date_of_birth date, address text, medical text)
language sql stable security definer set search_path = '' as $$
  select s.org_id, s.id, s.name, s.role, s.phone, s.employer, s.emergency_contact,
         d.date_of_birth, d.address, d.medical
    from public.staff s
    left join public.staff_details d on d.staff_id = s.id
   where s.active and app.is_org_member(s.org_id) and app.is_own_name(s.name);
$$;
revoke all on function public.my_details() from public, anon;
grant execute on function public.my_details() to authenticated;

-- For whoever runs the job: who to call for each person on its crew, and what to know. Not their address or birthday.
create or replace function public.crew_emergency_details(p_project uuid)
returns table (name text, role text, phone text, emergency_contact text, medical text)
language sql stable security definer set search_path = '' as $$
  select c.name, s.role, s.phone, s.emergency_contact, d.medical
    from public.crew c
    join public.projects p on p.id = c.project_id
    left join public.staff s on s.org_id = p.org_id
         and lower(s.name) = lower(regexp_replace(btrim(c.name), '\s+', ' ', 'g'))
    left join public.staff_details d on d.staff_id = s.id
   where c.project_id = p_project and c.active and app.can_run_talks(p_project)
   order by lower(c.name);
$$;
revoke all on function public.crew_emergency_details(uuid) from public, anon;
grant execute on function public.crew_emergency_details(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Ticket photographs: the record's readers and the holder, not every member.
-- ---------------------------------------------------------------------------
create or replace function app.own_ticket_photo(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.crew_tickets t where t.photo_path = p_path and app.is_own_name(t.person_name))
      or exists (select 1 from public.person_request_tickets rt
                   join public.person_requests r on r.id = rt.request_id
                  where rt.photo_path = p_path and r.user_id = (select auth.uid()));
$$;
grant execute on function app.own_ticket_photo(text) to authenticated;

drop policy if exists "ticket photos readable by the organisation" on storage.objects;
create policy "ticket photos readable by the record and the holder" on storage.objects
  for select to authenticated
  using (bucket_id = 'crew-tickets'
         and (app.reads_org_record(((storage.foldername(name))[1])::uuid) or app.own_ticket_photo(name)));
