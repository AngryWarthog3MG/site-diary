-- Test reports and other documents on a QA record (README R200).
--
-- Mitchell: "in the ITPs, can you please add a section where I can upload PDFs — for instance I have crush result
-- reports I want to add into the document when I download the overall PDF." A concrete lot record is signed at the
-- pour; the laboratory's 7- and 28-day crush results arrive weeks later, as a PDF, and until now had nowhere to go
-- but a photograph of a printout. A record now carries its own documents: PDFs filed in their own bucket, listed on
-- the record's screen and bound into its PDF behind the record's own pages, each as it was received.
--
-- The rules are the photographs' (R176, R189), in a table of its own so the record's trigger is not touched:
--   · attached by anyone who may write the record (app.can_write_qa), to a record that exists and is not voided;
--   · one attached BEFORE the record was signed is part of what was signed and never comes off;
--   · one attached AFTER is marked so (after_signoff, stamped here, never by the caller) and may be taken off again;
--   · taking one off is a stamp, once — the row stays, and so does the file, which is never deleted;
--   · nothing else about a row ever changes, and no row is ever deleted.

create table public.qa_record_documents (
  id            uuid primary key default gen_random_uuid(),
  record_id     uuid not null references public.qa_records (id) on delete cascade,
  project_id    uuid not null references public.projects (id) on delete cascade,
  title         text not null check (length(title) between 1 and 160),
  file_path     text not null unique,
  file_name     text check (file_name is null or length(file_name) <= 260),
  size_bytes    bigint check (size_bytes is null or size_bytes > 0),
  after_signoff boolean not null default false,
  added_by      uuid references auth.users (id),
  added_at      timestamptz not null default now(),
  removed_at    timestamptz,
  removed_by    uuid references auth.users (id)
);
comment on table public.qa_record_documents is
  'PDFs attached to a QA record — test reports, certificates, dockets — each at {project}/{record}/{id}.pdf in bucket qa-documents, bound into the record''s PDF. One attached before sign-off never comes off; one attached after is marked and may be taken off (a stamp; the row and the file stay). Never deleted. README R200.';
comment on column public.qa_record_documents.after_signoff is
  'Stamped by the database at insert: the record had already been signed by every required party.';
create index qa_record_documents_record_idx on public.qa_record_documents (record_id, added_at);

create or replace function app.qa_record_documents_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  select id, project_id, completed_at, voided_at into r from public.qa_records where id = coalesce(new.record_id, old.record_id);
  if r.id is null then
    raise exception 'Save the record first; a document is attached to a record that exists.' using errcode = 'check_violation';
  end if;
  if r.voided_at is not null then
    raise exception 'A voided record stays as it stands; no document is attached to it or taken off it.' using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' then
    if new.project_id is distinct from r.project_id then
      raise exception 'The document belongs to the record''s own job.' using errcode = 'check_violation';
    end if;
    if new.file_path is distinct from (r.project_id::text || '/' || r.id::text || '/' || new.id::text || '.pdf') then
      raise exception 'A document sits in the record''s own folder, named by its own id ({project}/{record}/{id}.pdf).' using errcode = 'check_violation';
    end if;
    new.title := regexp_replace(btrim(coalesce(new.title, '')), '\s+', ' ', 'g');
    if length(new.title) = 0 then
      raise exception 'A document needs a name.' using errcode = 'check_violation';
    end if;
    new.file_name := nullif(btrim(coalesce(new.file_name, '')), '');
    new.after_signoff := r.completed_at is not null;
    new.added_by := (select auth.uid());
    new.added_at := now();
    new.removed_at := null;
    new.removed_by := null;
    return new;
  end if;

  -- UPDATE: the one change a document takes is coming off, once.
  if old.removed_at is not null then
    raise exception 'That document was already taken off; nothing about it changes.' using errcode = 'check_violation';
  end if;
  if (new.id, new.record_id, new.project_id, new.title, new.file_path, new.file_name, new.size_bytes, new.after_signoff, new.added_by, new.added_at)
     is distinct from (old.id, old.record_id, old.project_id, old.title, old.file_path, old.file_name, old.size_bytes, old.after_signoff, old.added_by, old.added_at)
     or new.removed_at is null then
    raise exception 'A document is never changed; it is taken off, or left.' using errcode = 'check_violation';
  end if;
  if r.completed_at is not null and not old.after_signoff then
    raise exception 'The record was signed with this document attached; it is never removed.' using errcode = 'check_violation';
  end if;
  new.removed_at := now();
  new.removed_by := (select auth.uid());
  return new;
end; $$;
create trigger a_qa_record_documents_before_write before insert or update on public.qa_record_documents
  for each row execute function app.qa_record_documents_before_write();
create trigger a_qa_record_documents_no_delete before delete on public.qa_record_documents
  for each row execute function app.frozen_row();

-- Access: the record's own. The job reads (never the labourer); whoever may write the record attaches and takes off.
alter table public.qa_record_documents enable row level security;
create policy qa_record_documents_select on public.qa_record_documents for select to authenticated using (app.is_project_member(project_id));
create policy qa_record_documents_reads_record on public.qa_record_documents as restrictive for select to authenticated using (app.reads_record(project_id));
create policy qa_record_documents_insert on public.qa_record_documents for insert to authenticated with check (app.can_write_qa(project_id));
create policy qa_record_documents_update on public.qa_record_documents for update to authenticated using (app.can_write_qa(project_id)) with check (app.can_write_qa(project_id));
grant select, insert, update on public.qa_record_documents to authenticated;
grant all on public.qa_record_documents to service_role;

-- The files: PDFs only, {project}/{record}/{id}.pdf. File first, then the row; a file whose row was refused can be
-- cleared by whoever could have attached it — only ever a file no row names. A named file is never deletable.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('qa-documents', 'qa-documents', false, 20971520, array['application/pdf'])
on conflict (id) do nothing;
create policy "qa documents readable by members" on storage.objects
  for select to authenticated
  using (bucket_id = 'qa-documents' and app.is_project_member(app.storage_project_id(name)) and app.reads_record(app.storage_project_id(name)));
create policy "qa documents writable by crew" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'qa-documents' and app.can_write_qa(app.storage_project_id(name)));
create policy "qa documents unreferenced removable" on storage.objects
  for delete to authenticated
  using (bucket_id = 'qa-documents'
         and app.can_write_qa(app.storage_project_id(name))
         and not exists (select 1 from public.qa_record_documents d where d.file_path = name));
