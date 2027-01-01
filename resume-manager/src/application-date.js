// Marking a role Applied records the date, so it counts in "Applications sent".
// Only a move from Considering fills it: reopening an older application must not
// claim it was sent today. A date already entered is never replaced.
// Dates are UTC, matching the Dashboard periods.
export async function updateOpportunityStatus(env, userId, opportunityId, status, now = new Date()) {
  const current = await env.DB.prepare('SELECT status, date_applied FROM opportunities WHERE id = ? AND user_id = ?')
    .bind(opportunityId, userId)
    .first();
  if (!current) return null;

  const fill = status === 'APPLIED' && current.status === 'CONSIDERING' && !current.date_applied;
  const dateApplied = fill ? now.toISOString().slice(0, 10) : current.date_applied;
  const updatedAt = now.toISOString();

  await env.DB.prepare('UPDATE opportunities SET status = ?, date_applied = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .bind(status, dateApplied, updatedAt, opportunityId, userId)
    .run();

  return { id: opportunityId, status, date_applied: dateApplied, updated_at: updatedAt };
}
