-- The company induction, done in the app (README R198).
--
-- Until now an induction in this app meant the SITE induction: a row per person per job, written by hand by whoever
-- runs the site (crew_inductions, R88/R138). The company's own induction — the one every new starter sits through
-- before any site — was a slideshow in a room and nothing in the record.
--
-- Here it is a deck of slides the office uploads once, cut into sections, with questions after each section. A person
-- passes a section only with EVERY answer right; they may go back and try again, and every try is kept. With every
-- section passed they type their name under a declaration and the induction is passed — once, for good: a later
-- version of the deck does not ask them again.
--
-- The rules, all held here rather than on a screen:
--   · an induction is born a draft, is issued only when whole, and is then frozen — a change is the next version;
--   · the right answers are never readable by the people answering: the column is locked and the database grades;
--   · who has been sent it, who passed and when is written only by the functions below and is never removed;
--   · a person new to the company is sent it the moment they are put on their first job; everyone already here is
--     sent it when the office says so;
--   · my_induction_lock() is what the app asks before it opens any screen but the induction and My details.

-- ---------------------------------------------------------------------------
-- The deck: one row per version, per company.
-- ---------------------------------------------------------------------------
create table public.company_inductions (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organisations (id),
  version          integer not null default 0,
  title            text not null default 'Company induction' check (length(btrim(title)) > 0),
  status           text not null default 'draft' check (status in ('draft', 'issued', 'superseded', 'withdrawn')),
  -- The deck as it was uploaded, and each slide as a picture, in order. Both under {org}/ in bucket company-inductions.
  deck_path        text,
  pages            text[] not null default '{}' check (cardinality(pages) <= 300),
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  issued_at        timestamptz,
  issued_by        uuid,
  withdrawn_at     timestamptz,
  withdrawn_by     uuid,
  withdrawn_reason text,
  unique (org_id, version)
);
comment on table public.company_inductions is
  'The company induction as a deck of slides (README R198): one row per version. Draft until issued; issued is frozen and is the one people sit; issuing the next supersedes it; an issued one may be withdrawn with a reason, which switches the induction off.';
create unique index company_inductions_one_issued on public.company_inductions (org_id) where status = 'issued';
create unique index company_inductions_one_draft on public.company_inductions (org_id) where status = 'draft';

create table public.company_induction_sections (
  id           uuid primary key default gen_random_uuid(),
  induction_id uuid not null references public.company_inductions (id) on delete cascade,
  seq          integer not null check (seq > 0),
  title        text not null default '',
  -- The slide this section ends on; it starts on the slide after the section before it.
  last_page    integer not null check (last_page > 0),
  unique (induction_id, seq)
);
comment on table public.company_induction_sections is
  'A section of the induction: its slides run from the one after the previous section''s last to last_page. Written only on a draft.';

create table public.company_induction_questions (
  id            uuid primary key default gen_random_uuid(),
  section_id    uuid not null references public.company_induction_sections (id) on delete cascade,
  seq           integer not null check (seq > 0),
  prompt        text not null default '',
  options       text[] not null default '{}' check (cardinality(options) <= 6),
  -- Which option is right, counted from 0. Never readable by the people answering — see the grants below.
  correct_index integer check (correct_index is null or correct_index >= 0),
  unique (section_id, seq)
);
comment on table public.company_induction_questions is
  'A question asked after a section. correct_index is column-locked: the office reads it through company_induction_answer_key, everyone else is graded by answer_induction_section.';

-- ---------------------------------------------------------------------------
-- What is still missing from a draft. The TS half is draftProblems (src/lib/company-induction/model.ts); this wins.
-- ---------------------------------------------------------------------------
create or replace function app.company_induction_problems(p_id uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  v_n     integer;
  v_out   text[] := '{}';
  v_prev  integer := 0;
  v_count integer := 0;
  v_name  text;
  r       record;
  q       record;
begin
  select cardinality(i.pages) into v_n from public.company_inductions i where i.id = p_id;
  if v_n is null then return array['That induction is not there.']; end if;
  if v_n = 0 then v_out := array_append(v_out, 'Upload the slides.'); end if;
  for r in
    select s.id, s.seq, s.title, s.last_page from public.company_induction_sections s where s.induction_id = p_id order by s.seq
  loop
    v_count := v_count + 1;
    v_name := case when length(btrim(r.title)) > 0 then '“' || btrim(r.title) || '”' else 'Section ' || v_count end;
    if length(btrim(r.title)) = 0 then v_out := array_append(v_out, format('Section %s needs a name.', v_count)); end if;
    if r.last_page <= v_prev then
      v_out := array_append(v_out, format('%s must end after the section before it.', v_name));
    elsif v_n > 0 and r.last_page > v_n then
      v_out := array_append(v_out, format('%s ends on slide %s but there are only %s.', v_name, r.last_page, v_n));
    end if;
    v_prev := greatest(v_prev, r.last_page);
    if not exists (select 1 from public.company_induction_questions x where x.section_id = r.id) then
      v_out := array_append(v_out, format('%s has no questions.', v_name));
    end if;
    for q in
      select row_number() over (order by x.seq) as n, x.prompt, x.options, x.correct_index
        from public.company_induction_questions x where x.section_id = r.id order by x.seq
    loop
      if length(btrim(q.prompt)) = 0 then
        v_out := array_append(v_out, format('%s, question %s: write the question.', v_name, q.n));
      end if;
      if cardinality(q.options) < 2 then
        v_out := array_append(v_out, format('%s, question %s: give at least two answers to choose from.', v_name, q.n));
      elsif exists (select 1 from unnest(q.options) o where length(btrim(o)) = 0) then
        v_out := array_append(v_out, format('%s, question %s: an answer is blank.', v_name, q.n));
      end if;
      if q.correct_index is null or q.correct_index >= cardinality(q.options) then
        v_out := array_append(v_out, format('%s, question %s: mark the right answer.', v_name, q.n));
      end if;
    end loop;
  end loop;
  if v_count = 0 then
    v_out := array_append(v_out, 'Mark where each section ends.');
  elsif v_n > 0 and v_prev < v_n then
    v_out := array_append(v_out, format('The last section must end on the last slide (%s).', v_n));
  end if;
  return v_out;
end;
$$;
grant execute on function app.company_induction_problems(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The deck's own rules.
-- ---------------------------------------------------------------------------
create or replace function app.company_inductions_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('company_induction:' || new.org_id::text, 0));
  if exists (select 1 from public.company_inductions i where i.org_id = new.org_id and i.status = 'draft') then
    raise exception 'There is already a draft of the induction. Finish it or discard it first.';
  end if;
  new.version := coalesce((select max(i.version) from public.company_inductions i where i.org_id = new.org_id), 0) + 1;
  new.status := 'draft';
  new.created_by := coalesce((select auth.uid()), new.created_by);
  new.created_at := now();
  new.issued_at := null; new.issued_by := null;
  new.withdrawn_at := null; new.withdrawn_by := null; new.withdrawn_reason := null;
  if exists (select 1 from unnest(new.pages || array[new.deck_path]) p where p is not null and p not like new.org_id::text || '/%') then
    raise exception 'A slide is filed under its own company.';
  end if;
  return new;
end;
$$;
create trigger a_company_inductions_before_insert before insert on public.company_inductions
  for each row execute function app.company_inductions_before_insert();

create or replace function app.company_inductions_before_update()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_problems text[];
  v_same     boolean;
begin
  if new.id <> old.id or new.org_id <> old.org_id or new.version <> old.version
     or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
    raise exception 'An induction keeps its company and its version number.';
  end if;
  v_same := new.title = old.title and new.deck_path is not distinct from old.deck_path and new.pages = old.pages;

  if old.status = 'draft' then
    if new.status = 'draft' then
      if exists (select 1 from unnest(new.pages || array[new.deck_path]) p where p is not null and p not like new.org_id::text || '/%') then
        raise exception 'A slide is filed under its own company.';
      end if;
      new.issued_at := null; new.issued_by := null;
      new.withdrawn_at := null; new.withdrawn_by := null; new.withdrawn_reason := null;
      return new;
    elsif new.status = 'issued' then
      if not v_same then raise exception 'Save the draft first, then issue it.'; end if;
      v_problems := app.company_induction_problems(new.id);
      if cardinality(v_problems) > 0 then
        raise exception 'The induction cannot be issued yet. %', array_to_string(v_problems, ' ');
      end if;
      -- The one before it steps aside in the same breath, so there is never a moment with two.
      update public.company_inductions set status = 'superseded' where org_id = new.org_id and status = 'issued';
      new.issued_at := now();
      new.issued_by := (select auth.uid());
      new.withdrawn_at := null; new.withdrawn_by := null; new.withdrawn_reason := null;
      return new;
    end if;
    raise exception 'A draft is issued or discarded, nothing else.';
  end if;

  if old.status = 'issued' then
    if new.status = 'superseded' and pg_trigger_depth() > 1 and v_same then
      new.issued_at := old.issued_at; new.issued_by := old.issued_by;
      new.withdrawn_at := null; new.withdrawn_by := null; new.withdrawn_reason := null;
      return new;
    elsif new.status = 'withdrawn' and v_same then
      if new.withdrawn_reason is null or length(btrim(new.withdrawn_reason)) = 0 then
        raise exception 'Say why the induction is being withdrawn.';
      end if;
      new.issued_at := old.issued_at; new.issued_by := old.issued_by;
      new.withdrawn_at := now();
      new.withdrawn_by := (select auth.uid());
      new.withdrawn_reason := btrim(new.withdrawn_reason);
      return new;
    end if;
    raise exception 'An issued induction is frozen. To change it, start a new version.';
  end if;

  raise exception 'This record is never changed or removed.';
end;
$$;
create trigger a_company_inductions_before_update before update on public.company_inductions
  for each row execute function app.company_inductions_before_update();

create or replace function app.company_inductions_before_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'draft' then raise exception 'This record is never changed or removed.'; end if;
  return old;
end;
$$;
create trigger a_company_inductions_before_delete before delete on public.company_inductions
  for each row execute function app.company_inductions_before_delete();

-- Sections and questions are written only while their induction is a draft. A parent that is no longer there was a
-- draft being discarded — nothing else is ever deleted — so its children go with it.
create or replace function app.company_induction_sections_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select i.status into v_status from public.company_inductions i
   where i.id = (case when tg_op = 'DELETE' then old.induction_id else new.induction_id end);
  if v_status is not null and v_status <> 'draft' then
    raise exception 'An issued induction is frozen. To change it, start a new version.';
  end if;
  if tg_op = 'UPDATE' and new.induction_id <> old.induction_id then
    raise exception 'A section stays with its induction.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.title := btrim(coalesce(new.title, ''));
  return new;
end;
$$;
create trigger a_company_induction_sections_guard before insert or update or delete on public.company_induction_sections
  for each row execute function app.company_induction_sections_guard();

create or replace function app.company_induction_questions_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select i.status into v_status
    from public.company_induction_sections s join public.company_inductions i on i.id = s.induction_id
   where s.id = (case when tg_op = 'DELETE' then old.section_id else new.section_id end);
  if v_status is not null and v_status <> 'draft' then
    raise exception 'An issued induction is frozen. To change it, start a new version.';
  end if;
  if tg_op = 'UPDATE' and new.section_id <> old.section_id then
    raise exception 'A question stays with its section.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.prompt := btrim(coalesce(new.prompt, ''));
  new.options := coalesce((select array_agg(btrim(o) order by n) from unnest(new.options) with ordinality as t(o, n)), '{}');
  return new;
end;
$$;
create trigger a_company_induction_questions_guard before insert or update or delete on public.company_induction_questions
  for each row execute function app.company_induction_questions_guard();

-- ---------------------------------------------------------------------------
-- Who has been sent it, and what became of that. One row per person per company — once only.
-- ---------------------------------------------------------------------------
create table public.company_induction_assignments (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations (id),
  user_id      uuid not null references auth.users (id),
  status       text not null default 'pending' check (status in ('pending', 'passed', 'in_person', 'cancelled')),
  sent_at      timestamptz not null default now(),
  sent_by      uuid,
  -- When the link last went out by email or push. The server's.
  notified_at  timestamptz,
  passed_at    timestamptz,
  -- The version they passed.
  induction_id uuid references public.company_inductions (id),
  typed_name   text,
  -- Done in person, or taken back: who decided, when, and why.
  decided_at   timestamptz,
  decided_by   uuid,
  reason       text,
  unique (org_id, user_id),
  check (status <> 'passed' or (passed_at is not null and induction_id is not null and typed_name is not null)),
  check (status not in ('in_person', 'cancelled') or (reason is not null and length(btrim(reason)) > 0))
);
comment on table public.company_induction_assignments is
  'Who has been sent the company induction (README R198): pending until passed in the app, recorded as done in person with a reason, or taken back with a reason. Passed and done-in-person are final; a row is never deleted. Written only by the functions in this migration.';
create index company_induction_assignments_user_idx on public.company_induction_assignments (user_id);

create or replace function app.company_induction_assignments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'This record is never changed or removed.'; end if;
  if old.status in ('passed', 'in_person') then raise exception 'This record is never changed or removed.'; end if;
  if new.id <> old.id or new.org_id <> old.org_id or new.user_id <> old.user_id then
    raise exception 'An induction stays with the person it was sent to.';
  end if;
  if new.status = 'passed' then
    if old.status <> 'pending' then raise exception 'Only an induction that is waiting is passed.'; end if;
    new.passed_at := now();
  else
    new.passed_at := null; new.induction_id := null; new.typed_name := null;
  end if;
  return new;
end;
$$;
create trigger a_company_induction_assignments_guard before update or delete on public.company_induction_assignments
  for each row execute function app.company_induction_assignments_guard();

-- Every try at a section's questions, right or wrong. Written by the grader alone.
create table public.company_induction_attempts (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations (id),
  user_id      uuid not null references auth.users (id),
  induction_id uuid not null references public.company_inductions (id),
  section_id   uuid not null references public.company_induction_sections (id),
  answers      integer[] not null,
  -- Which questions were wrong, by their place in the section (1 = the first).
  wrong        integer[] not null default '{}',
  passed       boolean not null,
  created_at   timestamptz not null default now()
);
comment on table public.company_induction_attempts is
  'Every try at a section of the company induction (README R198), graded by the database. Append-only.';
create index company_induction_attempts_user_idx on public.company_induction_attempts (user_id, section_id);
create index company_induction_attempts_org_idx on public.company_induction_attempts (org_id);
create trigger a_company_induction_attempts_frozen before update or delete on public.company_induction_attempts
  for each row execute function app.frozen_row();

-- ---------------------------------------------------------------------------
-- Reading and writing.
-- ---------------------------------------------------------------------------
alter table public.company_inductions enable row level security;
alter table public.company_induction_sections enable row level security;
alter table public.company_induction_questions enable row level security;
alter table public.company_induction_assignments enable row level security;
alter table public.company_induction_attempts enable row level security;

-- The office reads every version; everyone else in the company reads the one that is issued — the labourer too.
create policy company_inductions_select on public.company_inductions for select to authenticated
  using (app.is_org_office(org_id) or (status = 'issued' and app.is_org_member(org_id)));
create policy company_inductions_insert on public.company_inductions for insert to authenticated
  with check (app.is_org_office(org_id));
create policy company_inductions_update on public.company_inductions for update to authenticated
  using (app.is_org_office(org_id)) with check (app.is_org_office(org_id));
create policy company_inductions_delete on public.company_inductions for delete to authenticated
  using (app.is_org_office(org_id) and status = 'draft');

-- A section or a question is read by whoever reads its induction (the subquery runs under that table's own policy).
create policy company_induction_sections_select on public.company_induction_sections for select to authenticated
  using (exists (select 1 from public.company_inductions i where i.id = induction_id));
create policy company_induction_sections_insert on public.company_induction_sections for insert to authenticated
  with check (exists (select 1 from public.company_inductions i where i.id = induction_id and i.status = 'draft' and app.is_org_office(i.org_id)));
create policy company_induction_sections_update on public.company_induction_sections for update to authenticated
  using (exists (select 1 from public.company_inductions i where i.id = induction_id and i.status = 'draft' and app.is_org_office(i.org_id)))
  with check (exists (select 1 from public.company_inductions i where i.id = induction_id and i.status = 'draft' and app.is_org_office(i.org_id)));
create policy company_induction_sections_delete on public.company_induction_sections for delete to authenticated
  using (exists (select 1 from public.company_inductions i where i.id = induction_id and i.status = 'draft' and app.is_org_office(i.org_id)));

create policy company_induction_questions_select on public.company_induction_questions for select to authenticated
  using (exists (select 1 from public.company_induction_sections s where s.id = section_id));
create policy company_induction_questions_insert on public.company_induction_questions for insert to authenticated
  with check (exists (select 1 from public.company_induction_sections s join public.company_inductions i on i.id = s.induction_id
                       where s.id = section_id and i.status = 'draft' and app.is_org_office(i.org_id)));
create policy company_induction_questions_update on public.company_induction_questions for update to authenticated
  using (exists (select 1 from public.company_induction_sections s join public.company_inductions i on i.id = s.induction_id
                  where s.id = section_id and i.status = 'draft' and app.is_org_office(i.org_id)))
  with check (exists (select 1 from public.company_induction_sections s join public.company_inductions i on i.id = s.induction_id
                       where s.id = section_id and i.status = 'draft' and app.is_org_office(i.org_id)));
create policy company_induction_questions_delete on public.company_induction_questions for delete to authenticated
  using (exists (select 1 from public.company_induction_sections s join public.company_inductions i on i.id = s.induction_id
                  where s.id = section_id and i.status = 'draft' and app.is_org_office(i.org_id)));

-- A person reads their own; the office reads the company's. Nobody writes either table but the functions below.
create policy company_induction_assignments_select on public.company_induction_assignments for select to authenticated
  using (user_id = (select auth.uid()) or app.is_org_office(org_id));
create policy company_induction_attempts_select on public.company_induction_attempts for select to authenticated
  using (user_id = (select auth.uid()) or app.is_org_office(org_id));

revoke all on public.company_inductions, public.company_induction_sections, public.company_induction_questions,
              public.company_induction_assignments, public.company_induction_attempts from anon, authenticated;
grant select, insert, update, delete on public.company_inductions, public.company_induction_sections to authenticated;
-- The right answer is written by the office and read by nobody through the table.
grant select (id, section_id, seq, prompt, options), insert, update, delete on public.company_induction_questions to authenticated;
grant select on public.company_induction_assignments, public.company_induction_attempts to authenticated;
grant all on public.company_inductions, public.company_induction_sections, public.company_induction_questions,
             public.company_induction_assignments, public.company_induction_attempts to service_role;

-- ---------------------------------------------------------------------------
-- The office's moves.
-- ---------------------------------------------------------------------------

-- Save a draft whole: its name, its sections and their questions, replaced in one go. Runs as the caller, so the
-- policies and the guards above are what decide. Returns what is still missing before it can be issued.
create or replace function public.save_company_induction_draft(p_induction uuid, p_title text, p_sections jsonb)
returns text[] language plpgsql set search_path = '' as $$
declare
  s     jsonb;
  q     jsonb;
  v_sec uuid;
  i     integer := 0;
  j     integer;
begin
  update public.company_inductions set title = coalesce(nullif(btrim(p_title), ''), title)
   where id = p_induction and status = 'draft';
  if not found then raise exception 'That draft is not there, or is not yours to change.'; end if;
  delete from public.company_induction_sections where induction_id = p_induction;
  for s in select * from jsonb_array_elements(coalesce(p_sections, '[]'::jsonb)) loop
    i := i + 1;
    insert into public.company_induction_sections (induction_id, seq, title, last_page)
    values (p_induction, i, coalesce(s->>'title', ''), greatest(coalesce((s->>'last_page')::integer, 1), 1))
    returning id into v_sec;
    j := 0;
    for q in select * from jsonb_array_elements(coalesce(s->'questions', '[]'::jsonb)) loop
      j := j + 1;
      insert into public.company_induction_questions (section_id, seq, prompt, options, correct_index)
      values (v_sec, j, coalesce(q->>'prompt', ''),
              coalesce(array(select jsonb_array_elements_text(coalesce(q->'options', '[]'::jsonb))), '{}'),
              (q->>'correct_index')::integer);
    end loop;
  end loop;
  return app.company_induction_problems(p_induction);
end;
$$;
grant execute on function public.save_company_induction_draft(uuid, text, jsonb) to authenticated;

-- The right answers, for the office's editor.
create or replace function public.company_induction_answer_key(p_induction uuid)
returns table (question_id uuid, correct_index integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.company_inductions i where i.id = p_induction and app.is_org_office(i.org_id)) then
    raise exception 'Only the office reads the answers.';
  end if;
  return query
    select x.id, x.correct_index
      from public.company_induction_questions x join public.company_induction_sections s on s.id = x.section_id
     where s.induction_id = p_induction;
end;
$$;
revoke all on function public.company_induction_answer_key(uuid) from public, anon;
grant execute on function public.company_induction_answer_key(uuid) to authenticated;

-- Change the induction: a new draft carrying the last version's slides, sections and questions.
create or replace function public.revise_company_induction(p_org uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_from uuid;
  v_new  uuid;
  r      record;
  v_sec  uuid;
begin
  if not app.is_org_office(p_org) then raise exception 'Only the office changes the induction.'; end if;
  select i.id into v_from from public.company_inductions i
   where i.org_id = p_org and i.status <> 'draft' order by i.version desc limit 1;
  if v_from is null then raise exception 'There is no induction to change yet.'; end if;
  insert into public.company_inductions (org_id, title, deck_path, pages)
  select i.org_id, i.title, i.deck_path, i.pages from public.company_inductions i where i.id = v_from
  returning id into v_new;
  for r in select s.id, s.seq, s.title, s.last_page from public.company_induction_sections s where s.induction_id = v_from order by s.seq loop
    insert into public.company_induction_sections (induction_id, seq, title, last_page)
    values (v_new, r.seq, r.title, r.last_page) returning id into v_sec;
    insert into public.company_induction_questions (section_id, seq, prompt, options, correct_index)
    select v_sec, x.seq, x.prompt, x.options, x.correct_index from public.company_induction_questions x where x.section_id = r.id;
  end loop;
  return v_new;
end;
$$;
revoke all on function public.revise_company_induction(uuid) from public, anon;
grant execute on function public.revise_company_induction(uuid) to authenticated;

-- Send it: to one person, or to everyone with a login on the company's jobs who has not been sent it. Returns who
-- was newly sent, so the server knows whom to email. Someone it was taken back from is sent it again.
create or replace function public.send_company_induction(p_org uuid, p_user uuid default null)
returns setof uuid language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_org_office(p_org) then raise exception 'Only the office sends the induction.'; end if;
  if not exists (select 1 from public.company_inductions i where i.org_id = p_org and i.status = 'issued') then
    raise exception 'Issue the induction before sending it.';
  end if;
  if p_user is not null and not exists (
    select 1 from public.project_members pm join public.projects p on p.id = pm.project_id
     where p.org_id = p_org and pm.user_id = p_user) then
    raise exception 'That person has no login on this company’s jobs.';
  end if;
  return query
    insert into public.company_induction_assignments as a (org_id, user_id, sent_by)
    select p_org, m.user_id, (select auth.uid())
      from (select distinct pm.user_id from public.project_members pm join public.projects p on p.id = pm.project_id
             where p.org_id = p_org and (p_user is null or pm.user_id = p_user)) m
    on conflict (org_id, user_id) do update
       set status = 'pending', sent_at = now(), sent_by = excluded.sent_by, notified_at = null,
           decided_at = null, decided_by = null, reason = null
     where a.status = 'cancelled'
    returning a.user_id;
end;
$$;
revoke all on function public.send_company_induction(uuid, uuid) from public, anon;
grant execute on function public.send_company_induction(uuid, uuid) to authenticated;

-- They did it in a room, with a person. Final, with the reason on the row.
create or replace function public.record_induction_in_person(p_org uuid, p_user uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_org_office(p_org) then raise exception 'Only the office records an induction.'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Say when and with whom it was done.'; end if;
  if not exists (
    select 1 from public.project_members pm join public.projects p on p.id = pm.project_id
     where p.org_id = p_org and pm.user_id = p_user) then
    raise exception 'That person has no login on this company’s jobs.';
  end if;
  insert into public.company_induction_assignments as a (org_id, user_id, status, sent_by, decided_at, decided_by, reason)
  values (p_org, p_user, 'in_person', (select auth.uid()), now(), (select auth.uid()), btrim(p_reason))
  on conflict (org_id, user_id) do update
     set status = 'in_person', decided_at = now(), decided_by = excluded.decided_by, reason = excluded.reason
   where a.status in ('pending', 'cancelled');
  if not found then raise exception 'That person’s induction is already on the record.'; end if;
end;
$$;
revoke all on function public.record_induction_in_person(uuid, uuid, text) from public, anon;
grant execute on function public.record_induction_in_person(uuid, uuid, text) to authenticated;

-- Sent to the wrong person: take it back, with the reason. They are no longer held at the door.
create or replace function public.cancel_company_induction(p_org uuid, p_user uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_org_office(p_org) then raise exception 'Only the office takes an induction back.'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then raise exception 'Say why it is being taken back.'; end if;
  update public.company_induction_assignments
     set status = 'cancelled', decided_at = now(), decided_by = (select auth.uid()), reason = btrim(p_reason)
   where org_id = p_org and user_id = p_user and status = 'pending';
  if not found then raise exception 'Nothing is waiting for that person.'; end if;
end;
$$;
revoke all on function public.cancel_company_induction(uuid, uuid, text) from public, anon;
grant execute on function public.cancel_company_induction(uuid, uuid, text) to authenticated;

-- Everyone with a login on the company's jobs, and where each stands. For the office.
create or replace function public.company_induction_people(p_org uuid)
returns table (
  user_id uuid, full_name text, email text, roles text[], jobs text[], status text, sent_at timestamptz,
  notified_at timestamptz, passed_at timestamptz, version integer, typed_name text, reason text,
  decided_at timestamptz, tries integer, sections_passed integer
) language plpgsql stable security definer set search_path = '' as $$
declare
  v_current uuid;
begin
  if not app.is_org_office(p_org) then raise exception 'Only the office reads who has done the induction.'; end if;
  select i.id into v_current from public.company_inductions i where i.org_id = p_org and i.status = 'issued';
  return query
    select m.user_id, pr.full_name, pr.email, m.roles, m.jobs, a.status, a.sent_at, a.notified_at, a.passed_at,
           i.version, a.typed_name, a.reason, a.decided_at,
           (select count(*)::integer from public.company_induction_attempts t where t.org_id = p_org and t.user_id = m.user_id),
           (select count(distinct t.section_id)::integer from public.company_induction_attempts t
             where t.user_id = m.user_id and t.induction_id = v_current and t.passed)
      from (select pm.user_id, array_agg(distinct pm.role::text) as roles, array_agg(distinct p.code order by p.code) as jobs
              from public.project_members pm join public.projects p on p.id = pm.project_id
             where p.org_id = p_org group by pm.user_id) m
      left join public.profiles pr on pr.id = m.user_id
      left join public.company_induction_assignments a on a.org_id = p_org and a.user_id = m.user_id
      left join public.company_inductions i on i.id = a.induction_id
     order by lower(coalesce(pr.full_name, pr.email, ''));
end;
$$;
revoke all on function public.company_induction_people(uuid) from public, anon;
grant execute on function public.company_induction_people(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The person's moves.
-- ---------------------------------------------------------------------------

-- Answer a section's questions. Every answer right passes the section; anything else names which questions were
-- wrong and never which answer was right. The try is kept either way.
create or replace function public.answer_induction_section(p_section uuid, p_answers integer[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid       uuid := (select auth.uid());
  v_induction uuid;
  v_org       uuid;
  v_status    text;
  v_n         integer;
  v_wrong     integer[];
begin
  select s.induction_id, i.org_id, i.status into v_induction, v_org, v_status
    from public.company_induction_sections s join public.company_inductions i on i.id = s.induction_id
   where s.id = p_section;
  if v_induction is null or v_status <> 'issued' then
    raise exception 'The induction has changed. Open it again from the start.';
  end if;
  if v_uid is null or not exists (
    select 1 from public.company_induction_assignments a where a.org_id = v_org and a.user_id = v_uid and a.status = 'pending') then
    raise exception 'The induction is not waiting for you — it has not been sent to you, or it is already done.';
  end if;
  select count(*)::integer, coalesce(array_agg(x.n order by x.n) filter (where p_answers[x.n] is distinct from x.correct_index), '{}')
    into v_n, v_wrong
    from (select row_number() over (order by q.seq)::integer as n, q.correct_index
            from public.company_induction_questions q where q.section_id = p_section) x;
  if coalesce(array_length(p_answers, 1), 0) <> v_n or exists (select 1 from unnest(p_answers) a where a is null) then
    raise exception 'Answer every question.';
  end if;
  insert into public.company_induction_attempts (org_id, user_id, induction_id, section_id, answers, wrong, passed)
  values (v_org, v_uid, v_induction, p_section, p_answers, v_wrong, cardinality(v_wrong) = 0);
  return jsonb_build_object('passed', cardinality(v_wrong) = 0, 'wrong', to_jsonb(v_wrong), 'questions', v_n);
end;
$$;
revoke all on function public.answer_induction_section(uuid, integer[]) from public, anon;
grant execute on function public.answer_induction_section(uuid, integer[]) to authenticated;

-- Finish: every section of the issued induction passed, and their own name typed under the declaration.
create or replace function public.complete_company_induction(p_org uuid, p_typed_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid       uuid := (select auth.uid());
  v_induction uuid;
  v_missing   text;
begin
  select i.id into v_induction from public.company_inductions i where i.org_id = p_org and i.status = 'issued';
  if v_induction is null then raise exception 'There is no induction to finish at the moment.'; end if;
  if v_uid is null or not exists (
    select 1 from public.company_induction_assignments a where a.org_id = p_org and a.user_id = v_uid and a.status = 'pending') then
    raise exception 'The induction is not waiting for you — it has not been sent to you, or it is already done.';
  end if;
  select s.title into v_missing from public.company_induction_sections s
   where s.induction_id = v_induction
     and not exists (select 1 from public.company_induction_attempts t
                      where t.section_id = s.id and t.user_id = v_uid and t.passed)
   order by s.seq limit 1;
  if v_missing is not null then raise exception 'Section “%” is not passed yet.', v_missing; end if;
  if not app.is_own_name(p_typed_name) then
    raise exception 'Type your own name, as the company has it.';
  end if;
  update public.company_induction_assignments
     set status = 'passed', induction_id = v_induction, typed_name = btrim(p_typed_name)
   where org_id = p_org and user_id = v_uid and status = 'pending';
  return jsonb_build_object('passed', true);
end;
$$;
revoke all on function public.complete_company_induction(uuid, text) from public, anon;
grant execute on function public.complete_company_induction(uuid, text) to authenticated;

-- What the app asks before it opens a screen: the company whose induction this person still has to pass, or null.
-- Only while that company HAS an issued induction (a withdrawn one holds nobody), and never an admin — someone has
-- to be able to reach the induction to mend it.
create or replace function public.my_induction_lock()
returns uuid language sql stable security definer set search_path = '' as $$
  select a.org_id
    from public.company_induction_assignments a
   where a.user_id = (select auth.uid())
     and a.status = 'pending'
     and exists (select 1 from public.company_inductions i where i.org_id = a.org_id and i.status = 'issued')
     and app.is_org_member(a.org_id)
     and not app.is_org_admin(a.org_id)
   order by a.sent_at
   limit 1;
$$;
revoke all on function public.my_induction_lock() from public, anon;
grant execute on function public.my_induction_lock() to authenticated;

-- ---------------------------------------------------------------------------
-- New to the company: sent it the moment they are put on their first job.
-- "First" is no earlier membership in the company — two jobs given in the same breath still count as new, and
-- someone already here who is put on a second job is not caught: they wait for the office to send it.
-- ---------------------------------------------------------------------------
create or replace function app.member_joins_company_induction()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  select p.org_id into v_org from public.projects p where p.id = new.project_id;
  if v_org is null then return new; end if;
  if not exists (select 1 from public.company_inductions i where i.org_id = v_org and i.status = 'issued') then return new; end if;
  if exists (
    select 1 from public.project_members pm join public.projects p on p.id = pm.project_id
     where p.org_id = v_org and pm.user_id = new.user_id and pm.project_id <> new.project_id
       and pm.created_at < new.created_at) then
    return new;
  end if;
  insert into public.company_induction_assignments (org_id, user_id, sent_by)
  values (v_org, new.user_id, (select auth.uid()))
  on conflict (org_id, user_id) do nothing;
  return new;
end;
$$;
create trigger z_member_joins_company_induction after insert on public.project_members
  for each row execute function app.member_joins_company_induction();

-- ---------------------------------------------------------------------------
-- The slides: bucket company-inductions, {org}/{induction}/… — read by the company, filed by the office onto a
-- draft, and removable only while no induction names the file.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-inductions', 'company-inductions', false, 52428800,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create or replace function app.company_induction_file_named(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.company_inductions i where i.deck_path = p_name or p_name = any (i.pages));
$$;
grant execute on function app.company_induction_file_named(text) to authenticated;

create or replace function app.company_induction_is_draft(p_org uuid, p_induction uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.company_inductions i where i.id = p_induction and i.org_id = p_org and i.status = 'draft');
$$;
grant execute on function app.company_induction_is_draft(uuid, uuid) to authenticated;

create policy "company induction slides readable by the company" on storage.objects
  for select to authenticated
  using (bucket_id = 'company-inductions' and app.is_org_member(((storage.foldername(name))[1])::uuid));
create policy "company induction slides filed by the office on a draft" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'company-inductions'
              and app.is_org_office(((storage.foldername(name))[1])::uuid)
              and app.company_induction_is_draft(((storage.foldername(name))[1])::uuid, ((storage.foldername(name))[2])::uuid));
create policy "company induction slides unreferenced removable" on storage.objects
  for delete to authenticated
  using (bucket_id = 'company-inductions'
         and app.is_org_office(((storage.foldername(name))[1])::uuid)
         and not app.company_induction_file_named(name));
