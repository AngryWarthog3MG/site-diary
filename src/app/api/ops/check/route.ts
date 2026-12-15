import { buildMatrix, competencies, mergePeople } from '@/lib/training/model';

import { perthToday } from '@/lib/push/decide';
import { compliance, DOC_LABEL, VERDICT_LABEL, type DocFacts } from '@/lib/subcontractors/model';
import { notifyOffice, unnotifiedUrgent } from '@/lib/incidents/notify';
import { notifyOfficeOrder, unnotifiedUrgentOrders, orderWatchSweep } from '@/lib/orders/notify';
import { createAdminClient } from '@/lib/supabase/admin';
import { fetchProduct } from '@/lib/weather/bom';
import { BOM_PRODUCT_IDS } from '@/lib/weather/derive';
import { refreshProjectWeatherDays } from '@/lib/weather/days';
import type { ProjectSite } from '@/lib/weather/resolve';
import { classifyOrphan, isRecent, type EntryFacts, type StoredFile } from '@/lib/ops/orphans';
import { expiring } from '@/lib/crew/tickets';
import { documentReminderSweep } from '@/lib/documents-control/sweep';
import { actionReminderSweep } from '@/lib/actions/notify';
import { formScheduleSweep } from '@/lib/forms/sweep';
import { assetSweep } from '@/lib/assets/sweep';
import { signOutReminderSweep } from '@/lib/signin/sweep';

export const maxDuration = 300;
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Operations endpoint: refresh the BOM cache, and report what this host can
 * actually do.
 *
 * It exists because two capabilities are environment-dependent and fail in
 * ways that look like application bugs from the outside — whether outbound FTP
 * works (BOM permits no other automated channel), and whether a browser can be
 * launched for PDF rendering. Guessing at either from a laptop is how you find
 * out on site.
 *
 * Refreshing here rather than on the request path is the point. One poll per
 * state serves every supervisor, the Bureau sees a sane rate, and a cold
 * function is never the thing standing between a phone and its weather.
 *
 * Gated by CRON_SECRET, sent as a bearer token — the same header Vercel Cron
 * sends, so this doubles as the scheduled job.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: 'CRON_SECRET is not configured.' }, { status: 503 });
  }
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'Not authorised.' }, { status: 401 });
  }

  const url = new URL(request.url);
  const wanted = url.searchParams.get('products');
  const products = wanted
    ? wanted.split(',').filter((p) => (BOM_PRODUCT_IDS as readonly string[]).includes(p))
    : await productsInUse();

  const report: Record<string, unknown> = {
    host: process.env.VERCEL ? `vercel:${process.env.VERCEL_REGION ?? 'unknown'}` : 'local',
    checked_at: new Date().toISOString(),
  };

  report.bom = await refreshProducts(products);
  if (url.searchParams.get('browser') === '1') report.browser = await probeBrowser();
  if (url.searchParams.get('resume') === '1') {
    report.resumed = await resumeStalled();
    report.exports = await backfillExports();
  }
  if (url.searchParams.get('backup') === '1') report.backup = await snapshotRecord();
  if (url.searchParams.get('safety') === '1') {
    report.safety = await resendUrgentIncidents();
    report.orders = await resendUrgentOrders();
  }
  if (url.searchParams.get('orphans') === '1') report.orphans = await reconcileStorage();
  if (url.searchParams.get('tickets') === '1') report.tickets = await ticketDigest();
  if (url.searchParams.get('tickets') === '1') report.subcontractors = await subcontractorDigest();
  if (url.searchParams.get('tickets') === '1') report.training = await trainingGaps();
  if (url.searchParams.get('errors') === '1') report.errors = await errorDigest();
  // Documents waiting to be read and signed: three days out and overdue, once per 48 hours (README R120).
  if (url.searchParams.get('documents') === '1') report.documents = await documentReminderSweep(createAdminClient());
  // Actions on the register (README R177): the assignee is reminded nightly while one is overdue or due within the week.
  if (url.searchParams.get('actions') === '1') report.actions = await actionReminderSweep();
  // Scheduled forms (README R181): the assignee's push when due within three days or overdue, the job's email for the overdue.
  if (url.searchParams.get('forms') === '1') report.forms = await formScheduleSweep();
  // Assets (README R186): a profile that is due within the week, past, or at its meter reading raises its action — once per due day.
  if (url.searchParams.get('assets') === '1') report.assets = await assetSweep();
  // Watchers of orders and plant issues (README R165): the first word where it was missed, a reminder when one is due.
  if (url.searchParams.get('watch') === '1') report.watch = await orderWatchSweep();
  // Still signed in (README R196): 16:00, 17:00 and 18:00 on site — the person on their own phone, then the gate's list.
  if (url.searchParams.get('signout') === '1') report.signout = await signOutReminderSweep();
  if (url.searchParams.get('monthly') === '1') {
    report.monthly = await sendMonthlyBundles(url.searchParams.get('force') === '1');
  }
  if (url.searchParams.get('weekly') === '1') {
    report.weekly = await sendWeeklyReports(url.searchParams.get('force') === '1');
  }
  if (url.searchParams.get('prestart') === '1') {
    report.prestart = await sendPrestartNudges(url.searchParams.get('force') === '1');
  }
  if (url.searchParams.get('weather') === '1') {
    report.weather = await refreshWeatherDays();
  }
  if (url.searchParams.get('talk') === '1') {
    report.talk = await setupWeeklyTalks(url.searchParams.get('dry') === '1');
  }
  if (url.searchParams.get('remind') === '1') {
    // force=1 bypasses the decision rules — drill support only, so the send
    // and dead-subscription cleanup paths can be proven on a weekend.
    report.reminders = await sendKnockOffReminders(url.searchParams.get('force') === '1');
  }

  return Response.json(report);
}

/**
 * The morning nudge (06:30 Perth, weekdays): a supervisor with the reminder
 * on, on an active job with no prestart yet today, gets one push. Its own
 * "told them today" mark, so it never eats the knock-off reminder's.
 */
async function sendPrestartNudges(force = false): Promise<Record<string, number | string>> {
  const [{ perthToday }, { sendPush, PushConfigError }] = await Promise.all([
    import('@/lib/push/decide'),
    import('@/lib/push/send'),
  ]);
  const admin = createAdminClient();
  const today = perthToday();

  const { data: subs, error } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth, last_prestart_notified_on');
  if (error) return { error: error.message };
  if (!subs || subs.length === 0) return { subscriptions: 0, sent: 0 };

  const userIds = [...new Set(subs.map((s) => s.user_id as string))];
  const { data: members } = await admin
    .from('project_members')
    .select('user_id, project_id, role, project:projects!inner(active)')
    .in('user_id', userIds)
    .in('role', ['supervisor', 'admin']);
  const runs = new Map<string, string[]>();
  for (const m of members ?? []) {
    const project = Array.isArray(m.project) ? m.project[0] : m.project;
    if (!(project as { active?: boolean } | null)?.active) continue;
    const list = runs.get(m.user_id as string) ?? [];
    list.push(m.project_id as string);
    runs.set(m.user_id as string, list);
  }
  const projectIds = [...new Set([...runs.values()].flat())];
  const { data: todays } = projectIds.length
    ? await admin.from('prestarts').select('id, project_id, completed_at, prestart_attendees(id)').eq('prestart_date', today).in('project_id', projectIds)
    : { data: [] as Array<{ id: string; project_id: string; completed_at: string | null; prestart_attendees: unknown[] }> };
  const hasPrestart = new Set((todays ?? []).map((r) => r.project_id as string));
  // Prepared the night before and nobody signed on yet: the nudge opens it.
  const readyByProject = new Map<string, string>();
  for (const r of todays ?? []) {
    if (!r.completed_at && ((r.prestart_attendees ?? []) as unknown[]).length === 0) readyByProject.set(r.project_id as string, r.id as string);
  }

  let sent = 0, skipped = 0, removed = 0, failed = 0;
  for (const sub of subs) {
    const projects = runs.get(sub.user_id as string) ?? [];
    const outstanding = projects.filter((id) => !hasPrestart.has(id));
    const ready = projects.filter((id) => readyByProject.has(id));
    const due = force || ((outstanding.length > 0 || ready.length > 0) && sub.last_prestart_notified_on !== today);
    if (!due) { skipped += 1; continue; }
    const message = outstanding.length === 0 && ready.length > 0
      ? {
          title: 'Your prestart is ready',
          body: 'Saved last night. Open it, read it out, and hand the phone around for sign-on.',
          url: ready.length === 1 ? `/prestart/${readyByProject.get(ready[0])}` : '/',
          tag: 'prestart',
        }
      : {
          title: 'No prestart yet today',
          body: 'What is on, what could hurt someone, who is here. Two minutes, then hand the phone around.',
          url: outstanding.length === 1 ? `/prestart/new?project=${outstanding[0]}` : '/',
          tag: 'prestart',
        };
    let outcome: 'sent' | 'gone' | 'failed';
    try {
      outcome = await sendPush(
        { endpoint: sub.endpoint as string, p256dh: sub.p256dh as string, auth: sub.auth as string },
        message,
      );
    } catch (err) {
      if (err instanceof PushConfigError) return { error: err.message };
      outcome = 'failed';
    }
    if (outcome === 'sent') {
      sent += 1;
      await admin.from('push_subscriptions').update({ last_prestart_notified_on: today }).eq('id', sub.id);
    } else if (outcome === 'gone') {
      removed += 1;
      await admin.from('push_subscriptions').delete().eq('id', sub.id);
    } else failed += 1;
  }
  return { subscriptions: subs.length, sent, skipped, removed, failed };
}

/**
 * Monday morning: every active job gets this week's toolbox talk set up,
 * unless one already exists for the week. The topic is the one the job has
 * gone longest without, from the library; the talk is open and editable,
 * exactly as if typed. Whoever ran the last talk is named presenter.
 */
async function setupWeeklyTalks(dry = false): Promise<Record<string, unknown>> {
  const [{ perthToday }, { sendPush }] = await Promise.all([
    import('@/lib/push/decide'),
    import('@/lib/push/send'),
  ]);
  const admin = createAdminClient();
  const today = perthToday();
  const monday = (() => {
    const t = new Date(`${today}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    return t.toISOString().slice(0, 10);
  })();
  const sunday = (() => {
    const t = new Date(`${monday}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + 6);
    return t.toISOString().slice(0, 10);
  })();

  const { data: library } = await admin
    .from('toolbox_library')
    .select('topic, summary, sort_order')
    .order('sort_order');
  if (!library || library.length === 0) return { error: 'The toolbox library is empty.' };

  const { data: projects } = await admin.from('projects').select('id, name').eq('active', true);
  const created: Array<{ project: string; topic: string; id?: string }> = [];
  const skipped: string[] = [];

  for (const project of projects ?? []) {
    const { data: thisWeek } = await admin
      .from('toolbox_talks')
      .select('id')
      .eq('project_id', project.id)
      .gte('talk_date', monday)
      .lte('talk_date', sunday)
      .limit(1);
    if (thisWeek && thisWeek.length > 0) { skipped.push(project.name as string); continue; }

    const { data: past } = await admin
      .from('toolbox_talks')
      .select('topic, talk_date, presenter_name, conducted_by')
      .eq('project_id', project.id)
      .order('talk_date', { ascending: false });
    const lastUsed = new Map<string, string>();
    for (const t of past ?? []) if (!lastUsed.has(t.topic as string)) lastUsed.set(t.topic as string, t.talk_date as string);
    const pick = [...library].sort((a, b) => {
      const la = lastUsed.get(a.topic as string) ?? '';
      const lb = lastUsed.get(b.topic as string) ?? '';
      return la === lb ? (a.sort_order as number) - (b.sort_order as number) : la < lb ? -1 : 1;
    })[0];

    // Who runs it: the last presenter, and a supervisor or admin to own the row.
    const { data: member } = await admin
      .from('project_members')
      .select('user_id')
      .eq('project_id', project.id)
      .in('role', ['supervisor', 'admin'])
      .order('role')
      .limit(1)
      .maybeSingle();
    if (!member) { skipped.push(`${project.name} (no supervisor)`); continue; }
    const presenter = (past?.[0]?.presenter_name as string | undefined) ?? 'Site supervisor';

    if (dry) { created.push({ project: project.name as string, topic: pick.topic as string }); continue; }
    const { data: talk, error } = await admin
      .from('toolbox_talks')
      .insert({
        project_id: project.id,
        talk_date: today,
        topic: pick.topic,
        summary: pick.summary,
        presenter_name: presenter,
        conducted_by: member.user_id,
      })
      .select('id')
      .single();
    if (error) { skipped.push(`${project.name} (${error.message})`); continue; }
    created.push({ project: project.name as string, topic: pick.topic as string, id: talk.id as string });

    // Tell the supervisors on that job.
    const { data: supers } = await admin
      .from('project_members')
      .select('user_id')
      .eq('project_id', project.id)
      .in('role', ['supervisor', 'admin']);
    const ids = (supers ?? []).map((m) => m.user_id as string);
    if (ids.length) {
      const { data: subs } = await admin
        .from('push_subscriptions')
        .select('endpoint, p256dh, auth')
        .in('user_id', ids);
      for (const sub of subs ?? []) {
        await sendPush(
          { endpoint: sub.endpoint as string, p256dh: sub.p256dh as string, auth: sub.auth as string },
          {
            title: `This week's toolbox talk: ${pick.topic}`,
            body: 'Set up and ready to read out. Change it if you want something else this week.',
            url: `/toolbox/${talk.id}`,
            tag: 'toolbox',
          },
        ).catch(() => undefined);
      }
    }
  }
  return { week: `${monday}..${sunday}`, created, skipped, dry };
}

/**
 * The knock-off nudge (scheduled for 4pm Perth on weekdays): anyone with the
 * reminder on and no entry of their own today gets one push. The decision
 * rules live in lib/push/decide and are unit-tested; dead subscriptions are
 * deleted on the spot so the list never fills with ghosts.
 */
async function sendKnockOffReminders(force = false): Promise<Record<string, number | string>> {
  const [{ shouldRemind, perthToday }, { sendPush, PushConfigError }] = await Promise.all([
    import('@/lib/push/decide'),
    import('@/lib/push/send'),
  ]);

  const admin = createAdminClient();
  const today = perthToday();

  const { data: subs, error } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth, last_notified_on');
  if (error) return { error: error.message };
  if (!subs || subs.length === 0) return { subscriptions: 0, sent: 0 };

  const userIds = [...new Set(subs.map((s) => s.user_id as string))];
  const { data: entries } = await admin
    .from('entries')
    .select('author_id')
    .eq('entry_date', today)
    .in('author_id', userIds);
  const recorded = new Set((entries ?? []).map((e) => e.author_id as string));
  // The nudge is about the diary, so it goes to the people who write one (README R196): a labourer who turns
  // reminders on to be told they are still signed in is not also told that nothing was recorded.
  const { data: authors } = await admin
    .from('project_members')
    .select('user_id, project:projects!inner(active)')
    .in('user_id', userIds)
    .in('role', ['supervisor', 'admin', 'pm']);
  const writes = new Set(
    (authors ?? [])
      .filter((m) => ((Array.isArray(m.project) ? m.project[0] : m.project) as { active?: boolean } | null)?.active)
      .map((m) => m.user_id as string),
  );

  let sent = 0;
  let skipped = 0;
  let removed = 0;
  let failed = 0;
  for (const sub of subs) {
    const due =
      force ||
      (writes.has(sub.user_id as string) && shouldRemind({
        perthToday: today,
        hasEntryToday: recorded.has(sub.user_id as string),
        lastNotifiedOn: (sub.last_notified_on as string | null) ?? null,
      }));
    if (!due) {
      skipped += 1;
      continue;
    }
    let outcome: 'sent' | 'gone' | 'failed';
    try {
      outcome = await sendPush(
        {
          endpoint: sub.endpoint as string,
          p256dh: sub.p256dh as string,
          auth: sub.auth as string,
        },
        {
          title: 'Knock-off — nothing recorded today',
          body: 'Ninety seconds now beats a claim fight later. Talk it in before you drive off.',
          url: '/record',
          tag: 'knock-off',
        },
      );
    } catch (err) {
      if (err instanceof PushConfigError) return { error: err.message };
      outcome = 'failed';
    }
    if (outcome === 'sent') {
      sent += 1;
      await admin.from('push_subscriptions').update({ last_notified_on: today }).eq('id', sub.id);
    } else if (outcome === 'gone') {
      removed += 1;
      await admin.from('push_subscriptions').delete().eq('id', sub.id);
    } else {
      failed += 1;
    }
  }

  return { subscriptions: subs.length, sent, skipped, removed, failed };
}

/**
 * The nightly snapshot: every record table as JSON, into a reserved prefix
 * of the exports bucket that no project member can read (the policy reads
 * the first path segment as a project id). Fourteen dailies are kept. Not a
 * substitute for real point-in-time recovery — it is the copy the record
 * owns when the worst happens on a free tier.
 */
async function snapshotRecord(): Promise<Record<string, unknown>> {
  const admin = createAdminClient();
  const tables = [
    'organisations', 'projects', 'project_members', 'project_keywords', 'profiles',
    'entries', 'entry_sections', 'entry_audio', 'entry_text', 'entry_extractions',
    'labour', 'plant', 'work_items', 'variations', 'delays', 'pours', 'quantities',
    'dayworks', 'photos', 'weather', 'push_subscriptions',
  ];
  const snapshot: Record<string, unknown[]> = {};
  for (const table of tables) {
    const rows: unknown[] = [];
    for (let fromRow = 0; ; fromRow += 1000) {
      const { data, error } = await admin.from(table).select('*').range(fromRow, fromRow + 999);
      if (error) return { error: `${table}: ${error.message}` };
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    snapshot[table] = rows;
  }

  const { perthToday } = await import('@/lib/push/decide');
  const today = perthToday();
  const body = Buffer.from(JSON.stringify({ taken_at: new Date().toISOString(), tables: snapshot }));
  const { error: uploadError } = await admin.storage
    .from('exports')
    .upload(`_backups/${today}.json`, body, { contentType: 'application/json', upsert: true });
  if (uploadError) return { error: uploadError.message };

  // Retention: fourteen dailies.
  const { data: existing } = await admin.storage.from('exports').list('_backups', { limit: 100 });
  const stale = (existing ?? [])
    .map((object) => object.name)
    .sort()
    .slice(0, -14);
  if (stale.length > 0) {
    await admin.storage.from('exports').remove(stale.map((name) => `_backups/${name}`));
  }
  return { stored: `_backups/${today}.json`, bytes: body.length, pruned: stale.length };
}

/**
 * Nightly: every file in entry-photos and entry-audio against every table
 * that should reference it. A photo under an unsigned draft that the day does
 * not know about is put back on the day (the supervisor still reviews it
 * before signing). Anything that cannot be put back is emailed to the
 * operator the day it appears, so nothing sits in storage unseen. Thirteen
 * of Matty's photos sat like that for two days before anyone noticed.
 */
async function reconcileStorage(): Promise<Record<string, unknown>> {
  const admin = createAdminClient();
  const referenced = new Set<string>();
  const addRef = (v: unknown) => {
    if (typeof v === 'string' && v) referenced.add(v);
    if (Array.isArray(v)) v.forEach(addRef);
    // Paths inside JSON (an inspection's items carry photo_urls per item) —
    // only under keys that hold paths, so a note that quotes a path does not
    // vouch for a lost file.
    else if (v && typeof v === 'object') {
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (/photo_urls|_path$|^url$|^urls$|^items$/.test(k)) addRef(val);
      }
    }
  };
  const sources: Array<[string, string[]]> = [
    ['photos', ['url']], ['day_photos', ['url']], ['entry_signatures', ['image_path']], ['pours', ['docket_photo_urls']],
    ['variations', ['photo_urls']], ['dayworks', ['photo_urls']], ['site_events', ['photo_urls']], ['daywork_dockets', ['photo_urls']],
    ['prestart_attendees', ['signature_path']], ['toolbox_attendees', ['signature_path']], ['swms_signons', ['signature_path']], ['incidents', ['photo_urls']], ['incident_updates', ['photo_urls']], ['orders', ['photo_urls']], ['inspections', ['signature_path', 'items']], ['permits', ['issuer_signature_path', 'holder_signature_path', 'closeout_signature_path']], ['site_signins', ['signature_path']], ['document_acknowledgements', ['signature_path']],
    ['plant_prestarts', ['signature_path', 'photo_paths']], ['plant_defects', ['photo_path']],
    // QA records (README R166): photographs and signatures; a photograph taken off a record stays in storage and its
    // removal row is what names it (README R189).
    ['qa_records', ['photo_paths', 'signoffs']], ['qa_record_photo_removals', ['paths']],
  ];
  for (const [table, cols] of sources) {
    const { data } = await admin.from(table).select(cols.join(','));
    for (const row of ((data ?? []) as unknown) as Array<Record<string, unknown>>) for (const c of cols) addRef(row[c]);
  }
  const { data: entryRows } = await admin.from('entries').select('id, status, project_id, entry_date');
  const entries = new Map<string, EntryFacts>((entryRows ?? []).map((e) => [e.id as string, e as EntryFacts]));

  const walk = async (bucket: string, prefix = ''): Promise<StoredFile[]> => {
    const out: StoredFile[] = [];
    const { data } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
    for (const item of data ?? []) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id == null) out.push(...(await walk(bucket, path)));
      else out.push({ path, createdAt: (item.created_at as string | null) ?? null });
    }
    return out;
  };

  const photos = await walk('entry-photos');
  const now = Date.now();
  const attached: string[] = [];
  const unrecoverable: Array<{ path: string; reason: string; entryDate: string | null; recent: boolean }> = [];
  for (const file of photos) {
    const action = classifyOrphan(file, referenced, entries);
    if (action.kind === 'attach') {
      const { error } = await admin.from('photos').insert({ entry_id: action.entryId, url: action.path, caption: null, taken_at: action.takenAt });
      if (!error) attached.push(action.path);
    } else if (action.kind === 'unrecoverable') {
      unrecoverable.push({ path: action.path, reason: action.reason, entryDate: action.entryDate, recent: isRecent(file, now) });
    }
  }

  const audio = await walk('entry-audio');
  const { data: segments } = await admin.from('entry_audio').select('url, transcript_status');
  const segUrls = new Set((segments ?? []).map((x) => x.url as string));
  const audioOrphans = audio.filter((f) => !segUrls.has(f.path)).map((f) => f.path);
  const untranscribed = (segments ?? []).filter((x) => x.transcript_status !== 'done').length;

  // Ticket card photos: a file nothing points at is a credential lying loose.
  const ticketFiles = await walk('crew-tickets');
  const { data: ticketRows } = await admin.from('crew_tickets').select('photo_path');
  const ticketPaths = new Set((ticketRows ?? []).map((r) => r.photo_path as string | null).filter(Boolean) as string[]);
  // A photograph sent with a sign-up or a change request is the request's until the office accepts the ticket
  // (README R197) — and stays the request's if it is declined: the record of what was sent is not removed.
  const { data: requestTicketRows } = await admin.from('person_request_tickets').select('photo_path').not('photo_path', 'is', null);
  for (const r of requestTicketRows ?? []) ticketPaths.add(r.photo_path as string);
  const ticketOrphans = ticketFiles.filter((f) => !ticketPaths.has(f.path)).map((f) => f.path);

  // Subcontractor certificates: a file with no document row, or a row whose file is gone.
  const subFiles = await walk('subcontractor-docs');
  const { data: subDocs } = await admin.from('subcontractor_documents').select('file_path').not('file_path', 'is', null);
  const subPaths = new Set((subDocs ?? []).map((r) => r.file_path as string));
  const subFileSet = new Set(subFiles.map((f) => f.path));
  const subOrphans = subFiles.filter((f) => !subPaths.has(f.path)).map((f) => f.path);
  const subMissing = [...subPaths].filter((p) => !subFileSet.has(p));

  // Filed method statements: a file no SWMS names, or a SWMS whose document is gone.
  const swmsFiles = await walk('swms-docs');
  const { data: swmsRows } = await admin.from('swms').select('file_path').not('file_path', 'is', null);
  const swmsPaths = new Set((swmsRows ?? []).map((r) => r.file_path as string));
  const swmsFileSet = new Set(swmsFiles.map((f) => f.path));
  const swmsOrphans = swmsFiles.filter((f) => !swmsPaths.has(f.path)).map((f) => f.path);
  const swmsMissing = [...swmsPaths].filter((p) => !swmsFileSet.has(p));

  // Countersigned dayworks sheets: a file with no sign-off row is a signature
  // that never landed, and a row whose file is gone is worse.
  const signoffFiles = await walk('dayworks-signoffs');
  // A sign-off names up to two files: the countersigned sheet, and the signature drawn on the screen (README R125).
  const { data: signoffRows } = await admin.from('dayworks_signoffs').select('file_path, signature_path');
  const signoffPaths = new Set((signoffRows ?? []).flatMap((r) => [r.file_path as string | null, r.signature_path as string | null]).filter((v): v is string => Boolean(v)));
  const signoffFileSet = new Set(signoffFiles.map((f) => f.path));
  const signoffOrphans = signoffFiles.filter((f) => !signoffPaths.has(f.path)).map((f) => f.path);
  const signoffMissing = [...signoffPaths].filter((p) => !signoffFileSet.has(p));

  // Controlled documents: a file with no version row is an issue that never landed.
  // The programme: a file no upload names, or an upload whose file is gone (README R95).
  const programmeFiles = await walk('programmes');
  const { data: programmeRows } = await admin.from('project_programmes').select('file_path');
  const programmePaths = new Set((programmeRows ?? []).map((r) => r.file_path as string));
  const programmeOrphans = programmeFiles.filter((f) => !programmePaths.has(f.path)).map((f) => f.path);
  const programmeMissing = [...programmePaths].filter((p) => !programmeFiles.some((f) => f.path === p));

  const docFiles = await walk('controlled-docs');
  const { data: versionRows } = await admin.from('document_versions').select('file_path');
  const versionPaths = new Set((versionRows ?? []).map((r) => r.file_path as string));
  const docOrphans = docFiles.filter((f) => !versionPaths.has(f.path)).map((f) => f.path);
  const docMissing = [...versionPaths].filter((p) => !docFiles.some((f) => f.path === p));

  // The company induction's slides (README R198): a file no version names is an upload that never finished — the
  // office's browser files a hundred slides and then names them on the draft, so one filed within the hour may
  // simply be an upload still running. A version whose slide is gone is a hole in what people are shown.
  const inductionFiles = await walk('company-inductions');
  const { data: inductionRows } = await admin.from('company_inductions').select('deck_path, pages');
  const inductionPaths = new Set<string>();
  for (const r of inductionRows ?? []) {
    if (r.deck_path) inductionPaths.add(r.deck_path as string);
    for (const page of (r.pages as string[] | null) ?? []) inductionPaths.add(page);
  }
  const inductionOrphans = inductionFiles
    .filter((f) => !inductionPaths.has(f.path) && (!f.createdAt || now - new Date(f.createdAt).getTime() > 60 * 60 * 1000))
    .map((f) => f.path);
  const inductionMissing = [...inductionPaths].filter((p) => !inductionFiles.some((f) => f.path === p));

  // A QA record's test reports and documents (README R200): the file goes up, then the row that names it, so a file
  // filed within the hour may be an upload still on its way. A row whose file is gone is a hole in a record's PDF —
  // a taken-off document counts too, because its file is kept.
  const qaDocFiles = await walk('qa-documents');
  const { data: qaDocRows } = await admin.from('qa_record_documents').select('file_path');
  const qaDocPaths = new Set((qaDocRows ?? []).map((r) => r.file_path as string));
  const qaDocOrphans = qaDocFiles
    .filter((f) => !qaDocPaths.has(f.path) && (!f.createdAt || now - new Date(f.createdAt).getTime() > 60 * 60 * 1000))
    .map((f) => f.path);
  const qaDocMissing = [...qaDocPaths].filter((p) => !qaDocFiles.some((f) => f.path === p));

  const fresh = unrecoverable.filter((u) => u.recent);
  let emailed = false;
  if (attached.length > 0 || fresh.length > 0 || audioOrphans.length > 0 || ticketOrphans.length > 0 || subOrphans.length > 0 || subMissing.length > 0 || docOrphans.length > 0 || docMissing.length > 0 || programmeOrphans.length > 0 || programmeMissing.length > 0 || inductionOrphans.length > 0 || inductionMissing.length > 0 || qaDocOrphans.length > 0 || qaDocMissing.length > 0) {
    const lines = [
      ...attached.map((p) => `<li>Put back on its day: <code>${p.split('/').pop()}</code> (${entries.get(p.split('/')[1])?.entry_date ?? '?'})</li>`),
      ...fresh.map((u) => `<li><b>Cannot be recovered:</b> ${u.reason} — <code>${u.path.split('/').pop()}</code> (${u.entryDate ?? '?'})</li>`),
      ...audioOrphans.map((p) => `<li><b>Recording with no row:</b> <code>${p}</code></li>`),
      ...ticketOrphans.map((p) => `<li><b>Ticket photo with no ticket:</b> <code>${p}</code></li>`),
      ...subOrphans.map((p) => `<li><b>Subcontractor file with no document:</b> <code>${p}</code></li>`),
      ...subMissing.map((p) => `<li><b>Subcontractor document whose file is gone:</b> <code>${p}</code></li>`),
      ...swmsOrphans.map((p) => `<li><b>SWMS document with no SWMS:</b> <code>${p}</code></li>`),
      ...swmsMissing.map((p) => `<li><b>SWMS whose filed document is gone:</b> <code>${p}</code></li>`),
      ...signoffOrphans.map((p) => `<li><b>Countersigned dayworks sheet with no sign-off row:</b> <code>${p}</code></li>`),
      ...signoffMissing.map((p) => `<li><b>Dayworks sign-off whose signed sheet is gone:</b> <code>${p}</code></li>`),
      ...docOrphans.map((p) => `<li><b>Controlled document file with no version:</b> <code>${p}</code></li>`),
      ...docMissing.map((p) => `<li><b>Document version whose file is gone:</b> <code>${p}</code></li>`),
      ...programmeOrphans.map((p) => `<li><b>Programme file with no upload row:</b> <code>${p}</code></li>`),
      ...programmeMissing.map((p) => `<li><b>Programme upload whose file is gone:</b> <code>${p}</code></li>`),
      ...inductionOrphans.map((p) => `<li><b>Induction slide no version names:</b> <code>${p}</code></li>`),
      ...inductionMissing.map((p) => `<li><b>Induction slide whose file is gone:</b> <code>${p}</code></li>`),
      ...qaDocOrphans.map((p) => `<li><b>QA record document no record names:</b> <code>${p}</code></li>`),
      ...qaDocMissing.map((p) => `<li><b>QA record document whose file is gone:</b> <code>${p}</code></li>`),
    ].join('');
    emailed = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.SMTP_PASS?.trim()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `Kooboolong IMS <${process.env.SMTP_SENDER ?? 'diary@kbsdailydiary.me'}>`,
        to: ['mitchell.vanzyl@gmail.com'],
        subject: `Kooboolong IMS: storage check — ${attached.length} put back, ${fresh.length} to look at`,
        html: `<div style="font-family:Arial,sans-serif"><p>The nightly check compared every stored file against the diary.</p><ul>${lines}</ul></div>`,
      }),
    }).then((r) => r.ok).catch(() => false);
  }

  return {
    files: photos.length,
    attached,
    unrecoverable: unrecoverable.length,
    unrecoverable_recent: fresh.length,
    audio_files: audio.length,
    audio_orphans: audioOrphans,
    untranscribed,
    ticket_photo_orphans: ticketOrphans,
    subcontractor_file_orphans: subOrphans,
    subcontractor_files_missing: subMissing,
    swms_document_orphans: swmsOrphans,
    swms_documents_missing: swmsMissing,
    dayworks_signoff_orphans: signoffOrphans,
    dayworks_signoff_files_missing: signoffMissing,
    document_file_orphans: docOrphans,
    document_files_missing: docMissing,
    programme_file_orphans: programmeOrphans,
    programme_files_missing: programmeMissing,
    induction_file_orphans: inductionOrphans,
    induction_files_missing: inductionMissing,
    qa_document_file_orphans: qaDocOrphans,
    qa_document_files_missing: qaDocMissing,
    emailed,
  };
}

/**
 * Nightly: tickets that have lapsed or lapse within thirty days, emailed to
 * the operator. An expired excavator ticket stops the machine on the plant
 * prestart; better to hear about it a month out.
 */
async function ticketDigest(): Promise<Record<string, unknown>> {
  const admin = createAdminClient();
  const { perthToday } = await import('@/lib/push/decide');
  const today = perthToday();
  const { data, error } = await admin
    .from('crew_tickets')
    .select('person_name, ticket_type, expires_on, active, org:organisations!inner(name)')
    .eq('active', true)
    .not('expires_on', 'is', null);
  if (error) return { error: error.message };
  const rows = (data ?? []) as Array<{ person_name: string; ticket_type: string; expires_on: string | null; active: boolean }>;
  const { expired, soon } = expiring(rows, today, 30);
  if (expired.length === 0 && soon.length === 0) return { expired: 0, soon: 0 };
  const line = (t: { person_name: string; ticket_type: string; expires_on: string | null }, verb: string) =>
    `<li><b>${t.person_name}</b> — ${t.ticket_type.replace(/_/g, ' ')} ${verb} ${t.expires_on}</li>`;
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SMTP_PASS?.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `Kooboolong IMS <${process.env.SMTP_SENDER ?? 'diary@kbsdailydiary.me'}>`,
      to: ['mitchell.vanzyl@gmail.com'],
      subject: `Kooboolong IMS: ${expired.length} ticket${expired.length === 1 ? '' : 's'} expired, ${soon.length} expiring within 30 days`,
      html: `<div style="font-family:Arial,sans-serif"><p>Tickets on record:</p><ul>${expired.map((t) => line(t, 'expired')).join('')}${soon.map((t) => line(t, 'expires')).join('')}</ul><p>Update them under Settings → Crew → Tickets and inductions.</p></div>`,
    }),
  }).then((r) => r.ok).catch(() => false);
  return { expired: expired.length, soon: soon.length, emailed: sent };
}

/**
 * The nightly error digest: anything phones reported in the last 24 hours is
 * summarised and emailed to the operator; rows older than 30 days are
 * trimmed. Finding out from the digest beats finding out from the phone call.
 */
async function errorDigest(): Promise<Record<string, unknown>> {
  const admin = createAdminClient();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: recent, error } = await admin
    .from('client_errors')
    .select('message, path, occurred_at')
    .gte('occurred_at', since)
    .order('occurred_at', { ascending: false })
    .limit(50);
  if (error) return { error: error.message };

  await admin
    .from('client_errors')
    .delete()
    .lt('occurred_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());

  if (!recent || recent.length === 0) return { last24h: 0 };

  const byMessage = new Map<string, { count: number; path: string | null }>();
  for (const row of recent) {
    const key = row.message as string;
    const bucket = byMessage.get(key) ?? { count: 0, path: row.path as string | null };
    bucket.count += 1;
    byMessage.set(key, bucket);
  }
  const lines = [...byMessage.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .map(([message, info]) => `<li><b>${info.count}×</b> ${message.slice(0, 160)} <i>${info.path ?? ''}</i></li>`)
    .join('');

  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SMTP_PASS?.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `Kooboolong IMS <${process.env.SMTP_SENDER ?? 'diary@kbsdailydiary.me'}>`,
      to: ['mitchell.vanzyl@gmail.com'],
      subject: `Kooboolong IMS: ${recent.length} client error${recent.length === 1 ? '' : 's'} in the last 24h`,
      html: `<div style="font-family:Arial,sans-serif"><p>Phones reported these in the last 24 hours:</p><ul>${lines}</ul></div>`,
    }),
  }).catch(() => {});

  return { last24h: recent.length, distinct: byMessage.size, emailed: true };
}

/**
 * First of the month, Perth time: the previous month's bundle goes to the
 * same distribution list as the weekly. Bundles can be heavy, so past 30 MB
 * the email carries a seven-day link instead of the attachment.
 */
async function sendMonthlyBundles(force = false): Promise<Record<string, unknown>> {
  const [{ generateMonthlyBundle }, { perthToday }] = await Promise.all([
    import('@/lib/monthly/generate'),
    import('@/lib/push/decide'),
  ]);
  const admin = createAdminClient();
  const today = perthToday();
  // A heavy month takes more than one night's run to bind (README R71), so the job
  // keeps building through the first week and sends once every part is stored.
  if (!force && Number(today.slice(8, 10)) > 7) return { skipped: 'past the first week of the month' };
  // Parts are STARTED only within this window; one part takes well under a minute once Chromium is warm.
  const deadline = Date.now() + 120_000;

  const previousMonth = (() => {
    const t = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    t.setUTCMonth(t.getUTCMonth() - 1);
    return t.toISOString().slice(0, 7);
  })();

  const { data: projects } = await admin
    .from('projects')
    .select('id, name, code, report_emails, monthly_report_last_sent, org:organisations!inner(code)')
    .eq('active', true);

  const results: Array<Record<string, unknown>> = [];
  for (const project of projects ?? []) {
    const list = (project.report_emails as string[] | null) ?? [];
    if (list.length === 0) continue;
    if (!force && typeof project.monthly_report_last_sent === 'string' && project.monthly_report_last_sent >= `${today.slice(0, 7)}-01`) {
      results.push({ project: project.code, skipped: 'already sent' });
      continue;
    }
    const orgCode = (Array.isArray(project.org) ? project.org[0] : project.org)?.code as string;
    try {
      const generation = await generateMonthlyBundle(
        admin,
        { id: project.id as string, name: project.name as string, code: project.code as string, orgCode },
        previousMonth,
        deadline,
      );
      if ('empty' in generation) {
        results.push({ project: project.code, skipped: 'no signed entries that month' });
        continue;
      }
      const waiting = generation.parts.filter((p) => !p.ready).length;
      if (waiting > 0) {
        results.push({ project: project.code, building: `${generation.parts.length - waiting} of ${generation.parts.length} parts stored; the rest tomorrow` });
        continue;
      }
      // Attached when it is one light part; otherwise a seven-day link per part.
      const totalBytes = generation.parts.reduce((sum, p) => sum + (p.bytes ?? p.estimatedBytes), 0);
      const heavy = generation.parts.length > 1 || totalBytes > 30 * 1024 * 1024;
      const links: Array<{ label: string; url: string }> = [];
      if (heavy) {
        for (const v of generation.parts) {
          const { data: link } = await admin.storage.from('exports').createSignedUrl(v.objectPath, 7 * 24 * 60 * 60);
          if (link?.signedUrl) links.push({ label: v.of > 1 ? `Part ${v.part} of ${v.of} (${v.from} to ${v.to})` : 'Download the bundle', url: link.signedUrl });
        }
        // An email with a part missing is worse than tomorrow's complete one: nothing is sent or marked sent.
        if (links.length !== generation.parts.length) {
          results.push({ project: project.code, error: `links made for ${links.length} of ${generation.parts.length} parts; not sent, tried again tomorrow` });
          continue;
        }
      }
      let attachment: Uint8Array | null = null;
      if (!heavy) {
        const { data: file } = await admin.storage.from('exports').download(generation.parts[0].objectPath);
        if (!file) throw new Error('The bundle was stored but could not be read back to attach.');
        attachment = new Uint8Array(await file.arrayBuffer());
      }
      const send = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.SMTP_PASS?.trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: `Kooboolong IMS <${process.env.SMTP_SENDER ?? 'diary@kbsdailydiary.me'}>`,
          to: list,
          subject: `Monthly diary bundle — ${project.name}, ${previousMonth}`,
          html:
            `<div style="font-family:Arial,sans-serif;max-width:560px">` +
            `<p style="font-size:11px;letter-spacing:.08em;color:#1f5c33;font-weight:bold;text-transform:uppercase">Monthly diary bundle</p>` +
            `<h2 style="margin:.25em 0">${project.name} — ${previousMonth}</h2>` +
            `<p style="margin:.25em 0;color:#555">${generation.data.entries.length} signed dockets behind a cover index of serials and content hashes. Verify any docket at kbsdailydiary.me/verify.</p>` +
            (heavy && links.length ? `<p>Too large to attach${generation.parts.length > 1 ? `, so it is in ${generation.parts.length} parts` : ''}. Links valid seven days:</p>` + links.map((l) => `<p style="margin:.25em 0"><a href="${l.url}">${l.label}</a></p>`).join('') : '') +
            `</div>`,
          attachments: attachment
            ? [
                {
                  filename: `${orgCode}_${project.code}_${previousMonth}.pdf`,
                  content: Buffer.from(attachment).toString('base64'),
                },
              ]
            : [],
        }),
      });
      if (!send.ok) {
        const detail = (await send.json().catch(() => ({}))) as { message?: string };
        results.push({ project: project.code, error: detail.message ?? send.status });
        continue;
      }
      await admin.from('projects').update({ monthly_report_last_sent: today }).eq('id', project.id);
      results.push({ project: project.code, sent: list.length, month: previousMonth, heavy });
    } catch (err) {
      results.push({ project: project.code, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { month: previousMonth, projects: results };
}

/**
 * Friday at Perth knock-off: every active project with a distribution list
 * gets the signed week's PDF by email. The sent-marker keeps a retried cron
 * from double-sending; force is drill support.
 */
/**
 * Any signed entry without a stored export gets one — the safety net behind
 * the sign-time render. Two per run keeps the sweep inside the budget.
 */
async function backfillExports(): Promise<Record<string, unknown>> {
  const [{ loadDocketEntry }, { collectPhotos, collectSignatures }, { renderDailyPdf }] = await Promise.all([
    import('@/lib/pdf/load'),
    import('@/lib/pdf/photos'),
    import('@/lib/pdf/render'),
  ]);
  const admin = createAdminClient();
  const { data: signed } = await admin
    .from('entries')
    .select('id, entry_no, project_id')
    .eq('status', 'signed')
    .order('signed_at', { ascending: false })
    .limit(25);
  // Existence from ONE listing per project — downloading a 7 MB PDF to learn
  // that it exists is how this sweep once timed the whole function out.
  const listed = new Map<string, Set<string>>();
  const exportsOf = async (projectId: string): Promise<Set<string>> => {
    const cached = listed.get(projectId);
    if (cached) return cached;
    const { data } = await admin.storage.from('exports').list(projectId, { limit: 1000 });
    const names = new Set((data ?? []).map((object) => object.name));
    listed.set(projectId, names);
    return names;
  };
  const rendered: string[] = [];
  for (const entry of signed ?? []) {
    if (rendered.length >= 2) break;
    const path = `${entry.project_id}/${entry.entry_no}.pdf`;
    if ((await exportsOf(entry.project_id as string)).has(`${entry.entry_no}.pdf`)) continue;
    try {
      const docket = await loadDocketEntry(admin, entry.id as string);
      if (!docket) continue;
      const pdf = await renderDailyPdf({
        entry: docket,
        photos: await collectPhotos(admin, docket),
        signatures: await collectSignatures(admin, docket),
      });
      await admin.storage
        .from('exports')
        .upload(path, Buffer.from(pdf), { contentType: 'application/pdf', upsert: false });
      rendered.push(entry.entry_no as string);
    } catch (error) {
      console.error(`export backfill failed for ${entry.entry_no}:`, error);
    }
  }
  return { rendered };
}

async function sendWeeklyReports(force = false): Promise<Record<string, unknown>> {
  const [{ generateWeeklyReport }, { perthToday }] = await Promise.all([
    import('@/lib/weekly/generate'),
    import('@/lib/push/decide'),
  ]);
  const admin = createAdminClient();
  const today = perthToday();

  const monday = (() => {
    const t = new Date(`${today}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    return t.toISOString().slice(0, 10);
  })();
  const sunday = (() => {
    const t = new Date(`${monday}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + 6);
    return t.toISOString().slice(0, 10);
  })();

  const { data: projects, error } = await admin
    .from('projects')
    .select('id, name, code, report_emails, weekly_report_last_sent, org:organisations!inner(code)')
    .eq('active', true);
  if (error) return { error: error.message };

  const results: Array<Record<string, unknown>> = [];
  for (const project of projects ?? []) {
    const list = (project.report_emails as string[] | null) ?? [];
    if (list.length === 0) continue;
    if (!force && project.weekly_report_last_sent === today) {
      results.push({ project: project.code, skipped: 'already sent today' });
      continue;
    }
    const orgCode = (Array.isArray(project.org) ? project.org[0] : project.org)?.code as string;
    try {
      const generation = await generateWeeklyReport(
        admin,
        { id: project.id as string, name: project.name as string, code: project.code as string, orgCode },
        monday,
        sunday,
      );
      if ('empty' in generation) {
        results.push({ project: project.code, skipped: 'no signed entries this week' });
        continue;
      }
      // A week of photographs can outgrow an attachment; the monthly already
      // falls back to a link, and the weekly does the same at the same line.
      const weeklyHeavy = generation.pdf.length > 30 * 1024 * 1024;
      let weeklyLink: string | null = null;
      if (weeklyHeavy) {
        const { data: link } = await admin.storage
          .from('exports')
          .createSignedUrl(generation.objectPath, 7 * 24 * 60 * 60);
        weeklyLink = link?.signedUrl ?? null;
      }
      const send = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.SMTP_PASS?.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `Kooboolong IMS <${process.env.SMTP_SENDER ?? 'diary@kbsdailydiary.me'}>`,
          to: list,
          subject: `Weekly site report — ${project.name}, ${monday} to ${sunday}`,
          html:
            `<div style="font-family:Arial,sans-serif;max-width:560px">` +
            `<p style="font-size:11px;letter-spacing:.08em;color:#1f5c33;font-weight:bold;text-transform:uppercase">Weekly site report</p>` +
            `<h2 style="margin:.25em 0">${project.name}</h2>` +
            `<p style="margin:.25em 0">${monday} to ${sunday} · ${generation.data.counts.entryCount} signed ${generation.data.counts.entryCount === 1 ? 'entry' : 'entries'}</p>` +
            `<p style="margin:.25em 0;color:#555">${weeklyHeavy ? 'The report is linked below.' : 'The report is attached.'} Tables are the signed record; the commentary is AI-drafted and labelled as such.</p>` +
            (weeklyHeavy && weeklyLink ? `<p><a href="${weeklyLink}">Download the report</a> (link valid seven days — too large to attach).</p>` : '') +
            `</div>`,
          attachments: weeklyHeavy
            ? []
            : [
                {
                  filename: `${orgCode}_${project.code}_weekly_${monday}.pdf`,
                  content: Buffer.from(generation.pdf).toString('base64'),
                },
              ],
        }),
      });
      if (!send.ok) {
        const detail = (await send.json().catch(() => ({}))) as { message?: string };
        results.push({ project: project.code, error: detail.message ?? send.status });
        continue;
      }
      await admin.from('projects').update({ weekly_report_last_sent: today }).eq('id', project.id);
      results.push({ project: project.code, sent: list.length, commentary: generation.commentary });
    } catch (err) {
      results.push({ project: project.code, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { week: `${monday}..${sunday}`, projects: results };
}

/** Only refresh states that a project actually sits in. */
async function productsInUse(): Promise<string[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from('projects')
    .select('bom_product_id, site_lat, site_lng')
    .eq('active', true);

  const { inferProductId } = await import('@/lib/weather/derive');
  const products = new Set<string>();
  for (const row of (data ?? []) as Array<{
    bom_product_id: string | null;
    site_lat: number | null;
    site_lng: number | null;
  }>) {
    const id =
      row.bom_product_id ??
      (row.site_lat != null && row.site_lng != null
        ? inferProductId(row.site_lat, row.site_lng)
        : null);
    if (id) products.add(id);
  }
  return [...products];
}

async function refreshProducts(products: string[]) {
  if (products.length === 0) {
    return { products: [], note: 'No active project has coordinates, so nothing to fetch.' };
  }

  const admin = createAdminClient();
  const results: Array<Record<string, unknown>> = [];

  for (const productId of products) {
    const started = Date.now();
    try {
      const snapshot = await fetchProduct(productId);
      const { error } = await admin.from('bom_snapshots').upsert(
        {
          product_id: productId,
          issued_at: snapshot.issuedAt,
          fetched_at: new Date().toISOString(),
          station_count: snapshot.stations.length,
          stations: snapshot.stations,
        },
        { onConflict: 'product_id' },
      );
      results.push({
        product: productId,
        ok: !error,
        stations: snapshot.stations.length,
        issued_at: snapshot.issuedAt,
        ms: Date.now() - started,
        ...(error ? { store_error: error.message } : {}),
      });
    } catch (error) {
      results.push({
        product: productId,
        ok: false,
        ms: Date.now() - started,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { products: results };
}

/**
 * Finish work the sync queue started and could not complete.
 *
 * The queue deletes its local copy as soon as a recording is safely on the
 * server, which is right — but it means a transcript that failed (a bad key, a
 * rate limit, a dropped connection) has nothing left to retry it. The Today
 * screen picks that up when someone opens it; this does it without waiting for
 * anyone to look.
 *
 * Runs with the service role, so it is a maintenance job rather than a user
 * action: it only ever touches draft entries, and a signed entry is immutable
 * regardless.
 */
async function resumeStalled() {
  const admin = createAdminClient();
  const { transcribeAudio } = await import('@/lib/transcription/deepgram');
  const { buildKeyterms } = await import('@/lib/transcription/glossary');

  const { data: segments } = await admin
    .from('entry_audio')
    .select('id, entry_id, url, mime_type, entry:entries!inner(id, project_id, status)')
    .in('transcript_status', ['pending', 'processing', 'failed'])
    .limit(20);

  const transcribed: Array<Record<string, unknown>> = [];

  for (const row of (segments ?? []) as Array<Record<string, unknown>>) {
    const entry = (Array.isArray(row.entry) ? row.entry[0] : row.entry) as {
      id: string; project_id: string; status: string;
    };
    if (entry.status !== 'draft') continue;

    try {
      const { data: file } = await admin.storage.from('entry-audio').download(row.url as string);
      if (!file) throw new Error('Audio file is missing from storage.');

      const { data: terms } = await admin.rpc('project_keyterms', {
        p_project_id: entry.project_id,
      });

      const result = await transcribeAudio(
        await file.arrayBuffer(),
        (row.mime_type as string | null) ?? null,
        buildKeyterms((terms as string[] | null) ?? []),
      );

      await admin
        .from('entry_audio')
        .update({
          transcript: result.transcript,
          transcript_status: 'done',
          transcript_provider: result.provider,
          transcript_error: null,
          transcribed_at: new Date().toISOString(),
        })
        .eq('id', row.id as string);

      transcribed.push({
        segment: row.id,
        ok: true,
        words: result.transcript.split(/\s+/).filter(Boolean).length,
        seconds: result.durationSeconds,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await admin
        .from('entry_audio')
        .update({ transcript_status: 'failed', transcript_error: message.slice(0, 500) })
        .eq('id', row.id as string);
      transcribed.push({ segment: row.id, ok: false, error: message.slice(0, 200) });
    }
  }

  // A transcript with no proposal is the other half of the same stall.
  const extracted: Array<Record<string, unknown>> = [];
  const { data: entries } = await admin
    .from('entries')
    .select('id, entry_date, project_id, transcript_raw, status, project:projects!inner(name)')
    .eq('status', 'draft')
    .not('transcript_raw', 'is', null)
    .limit(10);

  for (const entry of (entries ?? []) as Array<Record<string, unknown>>) {
    const { extractEntry } = await import('@/lib/extraction/extract');
    const { reconcileSections } = await import('@/lib/extraction/completeness');
    const { PROMPT_VERSION } = await import('@/lib/extraction/prompt');
    const { createHash } = await import('node:crypto');

    const { data: pending } = await admin
      .from('entry_extractions')
      .select('id, prompt_version')
      .eq('entry_id', entry.id as string)
      .eq('status', 'pending')
      .maybeSingle();

    // A proposal built by a superseded prompt is stale by definition — showing
    // it to a supervisor means showing a worse extraction than the system can
    // now produce, and they would be signing off the older one's mistakes.
    // Nothing is lost: the old proposal is kept as superseded.
    const stale = pending != null && pending.prompt_version !== PROMPT_VERSION;
    if (pending && !stale) continue;

    try {
      if (stale) {
        await admin
          .from('entry_extractions')
          .update({ status: 'superseded' })
          .eq('id', pending.id as string);
      }

      const transcript = (entry.transcript_raw as string).trim();
      const { data: terms } = await admin.rpc('project_keyterms', {
        p_project_id: entry.project_id as string,
      });
      const project = Array.isArray(entry.project) ? entry.project[0] : entry.project;

      const result = await extractEntry({
        transcript,
        entryDate: entry.entry_date as string,
        projectName: (project as { name: string } | null)?.name ?? null,
        vocabulary: (terms as string[] | null) ?? [],
      });
      // The same pipeline as /api/entries/[id]/extract, or the same words
      // would land differently depending on which path reached them first:
      // reconcile → the project's crew and plant lists → the standard day.
      const { applyStandardDay } = await import('@/lib/extraction/completeness');
      const { applyKnownNames } = await import('@/lib/extraction/known-names');
      const { loadPlantOnJob, asKnownPlant } = await import('@/lib/plant/on-job');
      const [{ data: crewRows }, plantOnJob] = await Promise.all([
        admin.from('crew').select('name, role, aliases').eq('project_id', entry.project_id as string).eq('active', true),
        loadPlantOnJob(admin, entry.project_id as string),
      ]);
      const { proposal: named } = applyKnownNames(
        reconcileSections(result.proposal).proposal,
        ((crewRows ?? []) as Array<{ name: string; role: string | null; aliases: string[] | null }>).map((c) => ({
          name: c.name, role: c.role, aliases: c.aliases ?? [],
        })),
        asKnownPlant(plantOnJob),
      );
      const { proposal } = applyStandardDay(named);

      const { error } = await admin.from('entry_extractions').insert({
        entry_id: entry.id as string,
        status: 'pending',
        model: result.model,
        prompt_version: result.promptVersion,
        transcript_sha256: createHash('sha256').update(transcript, 'utf8').digest('hex'),
        proposal,
        raw_response: result.raw as object,
        input_tokens: result.inputTokens,
        output_tokens: result.outputTokens,
      });

      extracted.push({
        entry: entry.id,
        ok: !error,
        reason: stale ? `re-extracted: was ${pending?.prompt_version}` : 'first extraction',
        prompt: result.promptVersion,
        ...(error ? { error: error.message } : {}),
      });
    } catch (error) {
      extracted.push({
        entry: entry.id,
        ok: false,
        error: error instanceof Error ? error.message.slice(0, 200) : String(error),
      });
    }
  }

  return { segments: transcribed, extractions: extracted };
}

async function probeBrowser() {
  const started = Date.now();
  try {
    const { renderDailyPdf } = await import('@/lib/pdf/render');
    // A minimal entry is enough: this is asking whether Chromium starts and
    // lays out a page at all, not whether the docket is right.
    const pdf = await renderDailyPdf({
      entry: {
        id: 'probe', entry_no: 'PROBE', entry_date: '2026-01-01', status: 'draft',
        signed_at: null, content_hash: null, supersedes_entry_id: null, notes: null,
        supersedes_entry_no: null, project_id: 'probe', org_name: 'Probe', org_code: 'PRB',
        project_name: 'Probe', project_code: 'P001', principal_contractor: null,
        author_name: 'Probe', labour: [], plant: [], work_items: [], variations: [], signatures: [],
        signer_name: 'Probe',
        delays: [], pours: [], quantities: [], dayworks: [], site_events: [], photos: [], weather: null, sections: {},
      },
      photos: [],
    });
    return { ok: true, bytes: pdf.length, ms: Date.now() - started };
  } catch (error) {
    return {
      ok: false,
      ms: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Mid-afternoon, every day: every active job's last nine days of site weather,
 * from the Bureau's daily table and the live gauge. Runs after the Bureau
 * re-issues the table (~06:30 GMT), so yesterday's max, min and rain are
 * settled figures by the time anyone looks on Monday — whether or not a diary
 * was written that day.
 */
async function refreshWeatherDays(): Promise<Record<string, unknown>> {
  const { perthToday } = await import('@/lib/push/decide');
  const admin = createAdminClient();
  const { data: projects } = await admin
    .from('projects')
    .select('id, site_lat, site_lng, bom_station_id, bom_product_id')
    .eq('active', true);
  const to = perthToday();
  const since = new Date(`${to}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - 8);
  const from = since.toISOString().slice(0, 10);

  const out: Record<string, unknown> = { from, to };
  for (const project of (projects ?? []) as ProjectSite[]) {
    const outcome = await refreshProjectWeatherDays(project, from, to);
    out[project.id] = outcome.ok
      ? `${outcome.days} days · ${outcome.station} · ${outcome.dailyMonths} table month(s)`
      : outcome.reason;
  }
  return out;
}


/** Urgent reports the office never heard about (the phone's email call failed): send them now. */
/** Urgent orders and plant issues the office has not heard about, emailed now. */
async function resendUrgentOrders(): Promise<Record<string, unknown>> {
  const waiting = await unnotifiedUrgentOrders();
  const results: Array<Record<string, unknown>> = [];
  for (const w of waiting) {
    const outcome = await notifyOfficeOrder(w.id);
    results.push({ project: w.project, ref: `ORD-${String(w.seq).padStart(3, '0')}`, ...outcome });
  }
  return { waiting: waiting.length, results };
}

async function resendUrgentIncidents(): Promise<Record<string, unknown>> {
  const waiting = await unnotifiedUrgent();
  const results: Array<Record<string, unknown>> = [];
  for (const w of waiting) {
    const outcome = await notifyOffice(w.id);
    results.push({ project: w.project, ref: `INC-${String(w.seq).padStart(3, '0')}`, ...outcome });
  }
  return { waiting: waiting.length, results };
}


/** Subcontractors whose paperwork has lapsed or lapses within 30 days, emailed to the operator. */
async function subcontractorDigest(): Promise<Record<string, unknown>> {
  const admin = createAdminClient();
  const today = perthToday();
  const { data, error } = await admin
    .from('subcontractors')
    .select('id, name, org:organisations!inner(code), subcontractor_documents(kind, expires_on, active)')
    .eq('active', true);
  if (error) return { error: error.message };
  const rows = ((data ?? []) as Array<{ name: string; org: unknown; subcontractor_documents: DocFacts[] }>)
    .map((r) => ({ name: r.name, org: ((Array.isArray(r.org) ? r.org[0] : r.org) as { code: string }).code, result: compliance(r.subcontractor_documents ?? [], today) }))
    .filter((r) => r.result.verdict === 'lapsed' || r.result.verdict === 'expiring' || r.result.verdict === 'missing');
  if (rows.length === 0) return { flagged: 0 };
  const lines = rows.map((r) => {
    const parts = [
      ...r.result.lapsed.map((k) => `${DOC_LABEL[k]} lapsed`),
      ...r.result.missing.map((k) => `${DOC_LABEL[k]} missing`),
      ...r.result.expiring.map((e) => `${DOC_LABEL[e.kind]} expires ${e.expires_on}`),
    ];
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<li><b>${esc(r.name)}</b> (${esc(r.org)}) — ${VERDICT_LABEL[r.result.verdict]}: ${esc(parts.join('; '))}</li>`;
  });
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SMTP_PASS?.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `Kooboolong IMS <${process.env.SMTP_SENDER ?? 'diary@kbsdailydiary.me'}>`,
      to: ['mitchell.vanzyl@gmail.com'],
      subject: `Kooboolong IMS: ${rows.length} subcontractor${rows.length === 1 ? '' : 's'} with paperwork to chase`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px"><p>Subcontractor paperwork, as of ${today}:</p><ul>${lines.join('')}</ul></div>`,
    }),
  }).then((r) => r.ok).catch(() => false);
  return { flagged: rows.length, emailed: sent };
}


/** Who is short of a competency their role requires, per organisation — emailed when any. */
async function trainingGaps(): Promise<Record<string, unknown>> {
  const admin = createAdminClient();
  const today = perthToday();
  const { data: orgs } = await admin.from('organisations').select('id, code');
  const results: Array<Record<string, unknown>> = [];
  const lines: string[] = [];
  for (const org of orgs ?? []) {
    const [{ data: reqs }, { data: custom }, { data: tickets }, { data: crew }] = await Promise.all([
      admin.from('competency_requirements').select('role, competency').eq('org_id', org.id),
      admin.from('org_competencies').select('key, label, valid_months, active').eq('org_id', org.id),
      admin.from('crew_tickets').select('person_name, ticket_type, expires_on, active, issued_on').eq('org_id', org.id),
      admin.from('crew').select('name, role, project:projects!inner(org_id, active)').eq('project.org_id', org.id).eq('project.active', true).eq('active', true),
    ]);
    if (!reqs || reqs.length === 0) continue;
    const people = mergePeople((crew ?? []) as Array<{ name: string; role: string | null }>, (tickets ?? []) as Array<{ person_name: string; ticket_type: string; expires_on: string | null; active: boolean; issued_on: string | null }>);
    const { rows } = buildMatrix(people, competencies((custom ?? []) as Array<{ key: string; label: string; valid_months: number | null; active: boolean }>), reqs as Array<{ role: string; competency: string }>, today);
    const short = rows.filter((r) => r.gaps.length > 0);
    results.push({ org: org.code, people: rows.length, short: short.length });
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    for (const r of short) lines.push(`<li><b>${esc(r.name)}</b> (${esc(org.code as string)}${r.role ? `, ${esc(r.role)}` : ''}) — ${esc(r.gaps.join('; '))}</li>`);
  }
  if (lines.length === 0) return { results, emailed: false };
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SMTP_PASS?.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `Kooboolong IMS <${process.env.SMTP_SENDER ?? 'diary@kbsdailydiary.me'}>`,
      to: ['mitchell.vanzyl@gmail.com'],
      subject: `Kooboolong IMS: ${lines.length} ${lines.length === 1 ? 'person is' : 'people are'} short of a required competency`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px"><p>Training gaps against each role's requirements, as of ${today}:</p><ul>${lines.join('')}</ul></div>`,
    }),
  }).then((r) => r.ok).catch(() => false);
  return { results, emailed: sent };
}
