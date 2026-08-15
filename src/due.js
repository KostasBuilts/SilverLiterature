// What each household should receive next.
//
// This is the rule the whole application exists for, so it lives in one file
// rather than being spread across the screens that use it.
//
// For a household and a publication, the next issue due is the OLDEST issue
// that has arrived in a shipment and that the household has not already been
// given. Two things follow from that, and both matter:
//
//   * Issues go out in order. If a household has not had September yet, the
//     arrival of October and November changes nothing — September is still what
//     they get next.
//   * Households sit at different points quite legitimately. Someone visited
//     less often is simply further behind, and catches up one issue at a time.
//
// A cancelled package does not count as given: its literature went back on the
// shelf, so the issue becomes due again.

const db = require('./db');

// Finding "the oldest issue not yet given to this household" is needed in three
// places, so the condition is written once here.
//
// @householdId must be supplied wherever this is used.
const NOT_YET_GIVEN = `
  NOT EXISTS (
    SELECT 1
    FROM package_items pi
    JOIN packages pk ON pk.id = pi.package_id
    WHERE pi.issue_id = i.id
      AND pk.household_id = @householdId
      AND pk.status <> 'cancelled'
  )`;

const HAS_ARRIVED = `EXISTS (SELECT 1 FROM shipment_items si WHERE si.issue_id = i.id)`;

/**
 * Everything a household is owed right now, one row per standing order.
 *
 * `issueId` is null on a row where nothing is due — either that publication has
 * never arrived, or the household is up to date with every issue we hold.
 */
async function forHousehold(householdId) {
  return db.query(
    `SELECT
       so.quantity           AS quantity,
       p.name                AS publication,
       p.language            AS language,
       nx.id                 AS issueId,
       nx.label              AS issueLabel,
       ISNULL(st.on_hand, 0) AS onHand
     FROM standing_orders so
     JOIN publications p ON p.id = so.publication_id
     -- OUTER APPLY runs the inner query once per standing order, which is how
     -- each one gets its own "next issue" rather than a single shared answer.
     OUTER APPLY (
       SELECT TOP 1 i.id, i.label
       FROM publication_issues i
       WHERE i.publication_id = so.publication_id
         AND ${HAS_ARRIVED}
         AND ${NOT_YET_GIVEN}
       ORDER BY i.sort_order
     ) nx
     LEFT JOIN issue_stock st ON st.issue_id = nx.id
     WHERE so.household_id = @householdId AND so.is_active = 1
     ORDER BY p.name`,
    { householdId }
  );
}

/**
 * Households with something due and no package already waiting — the day's work.
 */
async function householdsNeedingPackages() {
  return db.query(
    `SELECT h.id, h.name, COUNT(*) AS dueCount
     FROM households h
     JOIN standing_orders so ON so.household_id = h.id AND so.is_active = 1
     -- CROSS APPLY, so a standing order with nothing due drops out entirely and
     -- only genuine work is counted.
     CROSS APPLY (
       SELECT TOP 1 i.id
       FROM publication_issues i
       WHERE i.publication_id = so.publication_id
         AND ${HAS_ARRIVED}
         AND NOT EXISTS (
           SELECT 1
           FROM package_items pi
           JOIN packages pk ON pk.id = pi.package_id
           WHERE pi.issue_id = i.id
             AND pk.household_id = h.id
             AND pk.status <> 'cancelled'
         )
       ORDER BY i.sort_order
     ) nx
     WHERE h.is_active = 1
       -- Skip anyone who already has a package made up and waiting, so the same
       -- literature is never picked twice.
       AND NOT EXISTS (
         SELECT 1 FROM packages p WHERE p.household_id = h.id AND p.status = 'prepared'
       )
     GROUP BY h.id, h.name
     ORDER BY h.name`
  );
}

module.exports = { forHousehold, householdsNeedingPackages };
