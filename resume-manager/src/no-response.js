// Applications that are still APPLIED after 60 days move to NO_RESPONSE.
export const NO_RESPONSE_AFTER_DAYS = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

// updated_at must be as old as the application date, so that reopening or
// editing an application restarts the wait instead of closing it again.
export async function closeUnansweredApplications(env, userId, now = new Date()) {
  const cutoff = new Date(now.getTime() - NO_RESPONSE_AFTER_DAYS * DAY_MS).toISOString().slice(0, 10);
  await env.DB.prepare(
    `UPDATE opportunities SET status = 'NO_RESPONSE', updated_at = ?
     WHERE user_id = ?
       AND status = 'APPLIED'
       AND substr(COALESCE(NULLIF(date_applied, ''), created_at), 1, 10) <= ?
       AND substr(updated_at, 1, 10) <= ?
       AND NOT EXISTS (SELECT 1 FROM interviews i WHERE i.opportunity_id = opportunities.id)`
  )
    .bind(now.toISOString(), userId, cutoff, cutoff)
    .run();
}

// Days left before the rule above closes an application, or null if it never will.
export function daysUntilNoResponse(opportunity, now = new Date()) {
  if (opportunity.status !== 'APPLIED' || opportunity.has_interview) return null;
  const day = (value) => String(value || '').slice(0, 10);
  const applied = day(opportunity.date_applied || opportunity.created_at);
  const updated = day(opportunity.updated_at);
  const lastChange = applied > updated ? applied : updated;
  const waited = Math.round((Date.parse(day(now.toISOString())) - Date.parse(lastChange)) / DAY_MS);
  return Number.isNaN(waited) ? null : Math.max(0, NO_RESPONSE_AFTER_DAYS - waited);
}
