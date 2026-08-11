// Recording who did what, to which record, and when.
//
// Every create, update and status change to a business entity writes an entry
// here, inside the same transaction as the change itself. Audit logging is not
// an optional extra step that can be skipped when a feature is rushed — see
// docs/06_Security.md and docs/Junior_Engineer/08_Definition_of_Done.md.

const auditRepository = require('./../models/audit.repository');

/**
 * Records an action.
 *
 * @param {object|null} tx  transaction to enlist in, or null for a standalone write
 * @param {object} entry
 * @param {object} entry.actor  the acting user, plus request metadata
 * @param {string} entry.action  dotted verb, e.g. 'household.create'
 * @param {string} entry.entityType  table the change applies to
 * @param {number} [entry.entityId]
 * @param {object} [entry.before]  state before the change (null when creating)
 * @param {object} [entry.after]   state after the change (null when deleting)
 */
async function record(tx, { actor, action, entityType, entityId, before = null, after = null }) {
  await auditRepository.insert(tx, {
    congregationId: actor?.congregationId ?? null,
    userId: actor?.id ?? null,
    action,
    entityType,
    entityId,
    before,
    after,
    ipAddress: actor?.ipAddress ?? null,
    userAgent: actor?.userAgent ?? null,
  });
}

/**
 * Builds the `actor` argument from a request.
 *
 * IP and user agent are captured so a suspicious change can be traced back to
 * a device, not only to an account.
 */
function actorFromRequest(req) {
  const user = req.session?.user;
  return {
    id: user?.id ?? null,
    congregationId: user?.congregationId ?? null,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  };
}

async function historyFor(entityType, entityId, limit) {
  return auditRepository.findForEntity(entityType, entityId, limit);
}

module.exports = { record, actorFromRequest, historyFor };
