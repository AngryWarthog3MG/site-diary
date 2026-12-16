'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { BrandMark } from '@/components/brand-mark';
import { RefreshButton } from '@/components/refresh-button';
import { ROLE_LABEL } from '@/lib/roles';
import { COMPANY_LABEL, SITE_LABEL, HOME_ITEM, SEARCH_ITEM, navFor, showNav } from '@/lib/nav';
import { onJob } from '@/lib/jobs';
import { JobSwitcher, type SwitchableJob } from '@/components/job-switcher';
import type { MemberRole } from '@/types/database';

/**
 * The desktop rail. On a laptop the job's screens are all one click away and
 * you can see where you are; the phone keeps the drawer, because a rail would
 * eat a third of the screen a supervisor is holding in one hand.
 *
 * Same role table as the drawer and the page guards, so a leading hand sees
 * five doors here and five there.
 */

/** A heading as an element id: its name may carry spaces and an ampersand (README R191). */
const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

interface Me {
  name: string | null;
  project: (SwitchableJob & { org: { name: string; code: string } }) | null;
  role: MemberRole | null;
  screens?: string[] | null;
  finance?: boolean | null;
  features?: string[] | null;
  canRecord?: boolean;
  projects?: SwitchableJob[];
}

export function SideNav() {
  const pathname = usePathname();
  const params = useSearchParams();
  const projectParam = params.get('project');
  const [me, setMe] = useState<Me | null>(null);
  // Which headings are open. The one holding the current screen opens on its
  // own; a tap on any heading opens or closes it, and that is remembered for
  // the session so a desk that likes everything open keeps it that way.
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const viewer = { role: me?.role ?? null, screens: me?.screens ?? null, finance: me?.finance ?? null, features: me?.features ?? null, canRecord: Boolean(me?.canRecord), multiJob: (me?.projects?.length ?? 0) > 1 };
  // The rail draws every heading as a dropdown, every door the drawer has — but Settings, which sits in its foot.
  // The job's headings first, then the company's (README R87) — the same split as the drawer and the home bar.
  const groups = navFor(viewer)
    .map((g) => ({ ...g, items: g.items.filter((it) => it.href !== '/settings') }))
    .filter((g) => g.items.length > 0);
  // The longest section address that prefixes the path is where you are — so /swms/sign lights
  // "Sign on: SWMS" under For you, and not "SWMS & JSA" and its heading as well.
  const hereHref = (() => {
    let best = pathname === '/' ? '/' : '';
    for (const g of groups) for (const it of g.items) {
      if (it.href !== '/' && (pathname === it.href || pathname.startsWith(`${it.href}/`)) && it.href.length > best.length) best = it.href;
    }
    if (!best && pathname.startsWith('/settings')) best = '/settings';
    return best;
  })();
  const isHereGroup = (label: string) => groups.find((g) => g.label === label)?.items.some((it) => it.href === hereHref) ?? false;
  useEffect(() => {
    try { const saved = window.sessionStorage.getItem('site-diary-rail'); if (saved) setOpen(JSON.parse(saved) as Record<string, boolean>); } catch { /* no storage */ }
  }, []);
  const toggle = (label: string) => setOpen((prev) => {
    const next = { ...prev, [label]: !(prev[label] ?? isHereGroup(label)) };
    try { window.sessionStorage.setItem('site-diary-rail', JSON.stringify(next)); } catch { /* no storage */ }
    return next;
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/me${projectParam ? `?project=${projectParam}` : ''}`, { cache: 'no-store' });
        if (res.ok && !cancelled) setMe((await res.json()) as Me);
      } catch {
        // Offline: the rail still draws its links.
      }
    })();
    return () => { cancelled = true; };
  }, [projectParam]);

  // Only the doors with no session behind them go without it: the login, the link landing, the
  // visitor's gate, the offline page. Site sign-in (/signin) is a section like any other and keeps
  // the rail — it lost it for a while to this very line (README R116). The company induction (/induction, not
  // /inductions) goes without it too (README R198): it is the one screen someone held at the door may open, and
  // every link in the rail would only send them straight back to it.
  if (/^\/(login|signup|auth|gate|offline|induction)(\/|$)/.test(pathname)) return null;

  const jobId = me?.project?.id ?? projectParam ?? null;
  const q = jobId ? `?project=${jobId}` : '';
  const see = (screen: 'settings') => showNav({ href: '/settings', name: '', what: '', screen }, viewer);
  const here = (href: string) => href === hereHref;
  const isOpen = (label: string) => open[label] ?? isHereGroup(label);

  return (
    <nav className="rail" aria-label="Sections">
      <Link className="rail__brand" href={`/${q}`}>
        <BrandMark size={22} />
        <span>Kooboolong IMS</span>
      </Link>

      {me?.project && (
        <div className="rail__job">
          <JobSwitcher jobs={me.projects ?? [me.project]} currentId={me.project.id} />
        </div>
      )}

      <ul className="rail__list">
        <li>
          <Link className={`rail__item${here('/') ? ' rail__item--here' : ''}`} href={`/${q}`}>{HOME_ITEM.name}</Link>
        </li>
        <li>
          <Link className={`rail__item${here('/search') ? ' rail__item--here' : ''}`} href={`/search${q}`}>{SEARCH_ITEM.name}</Link>
        </li>
        {groups.map((group, i) => {
          const items = group.items;
          const opened = isOpen(group.label);
          const holdsHere = isHereGroup(group.label);
          // Two parts (README R111): "Site · this job" captions the site's headings, "Company · <name>" the company's.
          const firstOfPart = i === 0 || groups[i - 1].scope !== group.scope;
          const caption = !firstOfPart ? null : group.scope === 'company' ? `${COMPANY_LABEL}${me?.project?.org ? ` · ${me.project.org.name}` : ''}` : SITE_LABEL;
          const heading = group.label;
          return (
            <li key={group.label} className={`rail__group${opened ? ' rail__group--open' : ''}${group.scope === 'company' ? ' rail__group--company' : ''}${caption && group.scope === 'company' ? ' rail__group--first-company' : ''}`}>
              {caption && <p className={`rail__scope label${group.scope === 'company' ? ' rail__scope--company' : ''}`}>{caption}</p>}
              <button
                type="button"
                className={`rail__head${holdsHere ? ' rail__head--here' : ''}`}
                aria-expanded={opened}
                aria-controls={`rail-${slug(group.label)}`}
                onClick={() => toggle(group.label)}
              >
                <span>{heading}</span>
                <span className="rail__caret" aria-hidden>▾</span>
              </button>
              {opened && (
                <ul id={`rail-${slug(group.label)}`} className="rail__sub">
                  {items.map((item) => (
                    <li key={item.href}>
                      <Link className={`rail__item${here(item.href) ? ' rail__item--here' : ''}`} href={onJob(item.href, jobId)}>
                        {item.short ?? item.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      <div className="rail__foot">
        {see('settings') && (
          <Link className={`rail__item rail__item--quiet${here('/settings') ? ' rail__item--here' : ''}`} href={`/settings${q}`}>
            Settings
          </Link>
        )}
        <RefreshButton />
        {me?.name && <p className="rail__who mono">{me.name}{me.role ? ` · ${ROLE_LABEL[me.role]}` : ''}</p>}
      </div>
    </nav>
  );
}
