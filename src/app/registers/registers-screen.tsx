'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { OTHER_REGISTERS, REGISTER_KINDS, type RegisterKind } from '@/lib/registers/kinds';

/**
 * The three registers edited here, as buttons, and the frame around whichever is chosen (README R118, R203). The choice
 * is in the address, so a register can be bookmarked and sent. Below are the registers that live on their own screens,
 * because their lines are signed, numbered or frozen records.
 */
export function RegistersScreen({ kind, projectId, children }: { kind: RegisterKind; projectId: string; children: ReactNode }) {
  return (
    <>
      <nav className="ls__tabs" aria-label="Which register">
        {REGISTER_KINDS.map((k) => (
          <Link key={k.key} href={`/registers?project=${projectId}&r=${k.key}`} className={`ls__tab${k.key === kind ? ' ls__tab--on' : ''}`} aria-current={k.key === kind ? 'page' : undefined}>
            <b>{k.label}</b><span>{k.what}</span>
          </Link>
        ))}
      </nav>
      {children}
      <section className="ls__group ls__doors">
        <h2 className="label">Other registers</h2>
        <div className="ls__types">
          {OTHER_REGISTERS.map((o) => <Link key={o.href} className="ls__type" href={`${o.href}?project=${projectId}`}><b>{o.label}</b><span>{o.what}</span></Link>)}
        </div>
      </section>
    </>
  );
}
