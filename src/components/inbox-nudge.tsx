import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';

/** A line on the home page when the office has sent something not yet opened (README R112). Draws nothing otherwise. */
export async function InboxNudge({ userId }: { userId: string }) {
  const supabase = await createClient();
  const { count } = await supabase.from('messages').select('id', { count: 'exact', head: true }).eq('recipient_id', userId).is('read_at', null);
  if (!count) return null;
  return (
    <Link href="/inbox" className="inbox-nudge">
      <span className="inbox-nudge__dot" aria-hidden />
      <span><strong>{count} new message{count === 1 ? '' : 's'} from the office</strong> · tap to read</span>
    </Link>
  );
}

/**
 * A line on the office's home when someone has signed up, or asked to change their own details, and nobody has
 * decided it yet (README R197). A sign-up counts once its email is confirmed. Draws nothing otherwise.
 */
export async function ApprovalsNudge({ orgId, projectId }: { orgId: string; projectId: string }) {
  const supabase = await createClient();
  const { count } = await supabase.from('person_requests').select('id', { count: 'exact', head: true })
    .eq('org_id', orgId).eq('status', 'pending').or('kind.eq.update,email_confirmed_at.not.is.null');
  if (!count) return null;
  return (
    <Link href={`/staff/approvals?project=${projectId}`} className="inbox-nudge">
      <span className="inbox-nudge__dot" aria-hidden />
      <span><strong>{count} waiting for your approval</strong> · sign-ups and changes to people&rsquo;s details</span>
    </Link>
  );
}
