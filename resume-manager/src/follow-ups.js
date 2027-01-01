// Outreach follow-ups that are due today or overdue, one per contact.
// A follow-up is done once a completed interaction with that contact is dated on
// or after it, and is replaced when a later follow-up date is set.
export async function dueFollowUps(env, userId, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT c.id AS contact_id, c.person_name, c.company, MAX(i.follow_up_date) AS follow_up_date
     FROM interactions i
     JOIN contacts c ON c.id = i.contact_id AND c.user_id = i.user_id
     WHERE i.user_id = ?
       AND i.status != 'CANCELLED'
       AND COALESCE(i.follow_up_date, '') != ''
       AND NOT EXISTS (
         SELECT 1 FROM interactions later
         WHERE later.contact_id = i.contact_id AND later.id != i.id AND later.status != 'CANCELLED'
           AND (later.follow_up_date > i.follow_up_date
             OR (later.status = 'COMPLETED' AND later.interaction_date >= i.follow_up_date)))
     GROUP BY c.id
     HAVING MAX(i.follow_up_date) <= ?
     ORDER BY follow_up_date, c.person_name`
  )
    .bind(userId, today)
    .all();
  return results;
}
