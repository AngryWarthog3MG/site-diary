import type { CheckLine } from '@/lib/assets/board';

/** Its checks in one mark: red is overdue, amber is within the month, green is not due yet, grey is nothing set — which is not a pass. */
export function CheckPill({ check }: { check: CheckLine }) {
  const tone = check.status === 'overdue' ? 'bad' : check.status === 'due_soon' ? 'warn' : check.status === 'upcoming' ? 'ok' : 'none';
  return (
    <span className={`ls__pill ls__pill--${tone}`}>
      {check.label && <span>{check.label}</span>}
      <b>{check.text}</b>
    </span>
  );
}
