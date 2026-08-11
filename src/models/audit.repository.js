// All SQL for the `audit_log` table.
//
// Audit rows are only ever inserted and read — never updated or deleted. A
// history that can be quietly edited is not a history.

const db = require('./../db/pool');

/**
 * Writes one audit entry.
 *
 * Takes an optional `tx` so the audit row is written inside the same
 * transaction as the change it describes. If the business change rolls back,
 * its audit entry rolls back with it, and the two can never disagree.
 */
async function insert(tx, { congregationId, userId, action, entityType, entityId, before, after, ipAddress, userAgent }) {
  const runner = tx ?? db;
  await runner.query(
    `INSERT INTO audit_log
       (congregation_id, user_id, action, entity_type, entity_id, before_data, after_data, ip_address, user_agent)
     VALUES
       (@congregationId, @userId, @action, @entityType, @entityId, @beforeData, @afterData, @ipAddress, @userAgent);`,
    {
      congregationId: congregationId ?? null,
      userId: userId ?? null,
      action,
      entityType,
      entityId: entityId ?? null,
      beforeData: before ? JSON.stringify(before) : null,
      afterData: after ? JSON.stringify(after) : null,
      ipAddress: ipAddress ?? null,
      userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
    }
  );
}

/** Recent entries for one record, newest first — powers "history of this household". */
async function findForEntity(entityType, entityId, limit = 50) {
  return db.query(
    `SELECT TOP (@limit)
        a.id, a.action, a.before_data AS beforeData, a.after_data AS afterData,
        a.created_at AS createdAt, u.full_name AS userName
     FROM audit_log a
     LEFT JOIN users u ON u.id = a.user_id
     WHERE a.entity_type = @entityType AND a.entity_id = @entityId
     ORDER BY a.created_at DESC;`,
    { entityType, entityId, limit }
  );
}

module.exports = { insert, findForEntity };
