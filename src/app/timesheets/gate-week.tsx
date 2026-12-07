import { Fold } from '@/components/fold';
import { gateWeekSummary, type GateWeek } from '@/lib/signin/report';

const cell = (n: number, bad = false) => (n === 0 ? <td>·</td> : <td className={bad ? 'gw-bad' : undefined}>{n}</td>);

/**
 * Signing in and out at the gate, per person, for the week on the sheet (README R196). Under the timesheet because
 * that is where the hours are checked: who signs themselves out, who is left for the supervisor, who never is.
 * Counts of what the gate recorded — the hours for pay are the diary's, above.
 */
export function GateWeekBlock({ week, multiJob }: { week: GateWeek; multiJob: boolean }) {
  const summary = gateWeekSummary(week);
  return (
    <section className="gw" aria-label="Signing in and out at the gate">
      <p className="label" style={{ marginTop: '1.5rem' }}>Signing in and out at the gate</p>
      {!summary ? (
        <p className="claims-nil">Nobody signed in at the gate this week.</p>
      ) : (
        <>
          <p className="caption">{summary}</p>
          <Fold label="By person" count={week.people.length} phoneOnly>
            <div className="claims-tablewrap">
              <table className="timesheet gw-table">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Signed in</th>
                    <th>Signed themselves out</th>
                    <th>Signed out, time given</th>
                    <th>Signed out by someone else’s tap</th>
                    <th>Never signed out</th>
                    <th>Over 12 h</th>
                    <th>On a diary, no sign-in</th>
                  </tr>
                </thead>
                <tbody>
                  {week.people.map((p) => (
                    <tr key={p.key}>
                      <td>
                        <span className="ts-name">{p.name}</span>
                        {multiJob && p.jobs.length > 0 && <span className="ts-job">{p.jobs.join(' + ')}</span>}
                        {p.onSite > 0 && <span className="ts-job">on site now</span>}
                      </td>
                      {cell(p.signIns)}
                      {cell(p.self)}
                      {cell(p.given)}
                      {cell(p.other, true)}
                      {cell(p.never, true)}
                      {cell(p.over12, true)}
                      {cell(p.diaryNoGate, true)}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td><span className="ts-name">Everyone</span></td>
                    {cell(week.totals.signIns)}
                    {cell(week.totals.self)}
                    {cell(week.totals.given)}
                    {cell(week.totals.other, true)}
                    {cell(week.totals.never, true)}
                    {cell(week.totals.over12, true)}
                    {cell(week.totals.diaryNoGate, true)}
                  </tr>
                </tfoot>
              </table>
            </div>
          </Fold>
          <p className="caption">
            “Time given” is a sign-out where whoever ran the gate said when the person left. “Someone else’s tap” is a
            sign-out recorded at the moment it was tapped, which is the wrong time when it is tapped late — those are
            the ones that read as over 12 hours. A sign-in nobody closed has no finish, and is never given one.
          </p>
        </>
      )}
    </section>
  );
}
