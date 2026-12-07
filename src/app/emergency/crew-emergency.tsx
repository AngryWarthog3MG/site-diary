import { createClient } from '@/lib/supabase/server';
import { Fold } from '@/components/fold';

/**
 * Who to call for each person on this job's crew, and anything medical to know (README R197). Read through
 * crew_emergency_details, which answers only whoever runs the job — the office sees more on People, the rest of
 * the crew sees none of it. A blank is said as a blank: "Not recorded" is not "nothing to declare".
 */
export async function CrewEmergency({ projectId }: { projectId: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('crew_emergency_details', { p_project: projectId });
  if (error) return null;
  const rows = (data ?? []) as Array<{ name: string; role: string | null; phone: string | null; emergency_contact: string | null; medical: string | null }>;
  if (rows.length === 0) return null;
  const missing = rows.filter((r) => !r.emergency_contact).length;
  return (
    <section style={{ marginTop: '1.25rem' }}>
      <hr className="rule" />
      <Fold label="The crew — who to call, and what to know" count={rows.length}>
        <p className="caption">
          For whoever runs the site. {missing ? `${missing} of ${rows.length} have no emergency contact recorded — they can add it themselves under My details.` : 'Everyone has an emergency contact recorded.'}
        </p>
        <ul className="emerg__crew">
          {rows.map((r) => (
            <li key={r.name}>
              <strong>{r.name}</strong>{r.role ? <span className="caption"> · {r.role}</span> : null}
              <br />
              <span className="caption">Call:</span> {r.emergency_contact ?? <span className="md__none">Not recorded</span>}
              <br />
              <span className="caption">Medical:</span> {r.medical ?? <span className="md__none">Not answered</span>}
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}
