// What each household should receive next.
//
// This is the rule the whole application exists for, so it lives in one file
// rather than being spread across the screens that use it.
//
// For a household and a publication, the next issue due is the OLDEST issue
// that household has not already been given. Two things follow, and both matter:
//
//   * Issues go out in order. If a household has not had September yet, adding
//     October and November changes nothing — September is still what they get.
//   * Households sit at different points quite legitimately. Someone visited
//     less often is simply further behind, and catches up one issue at a time.
//
// Stock deliberately does not enter into which issue is next. If September is
// the oldest one they have not had, September is what is due, even at zero
// copies — the screen then says so plainly. Skipping to October because
// September ran out would hand out the wrong literature and quietly lose the
// household's place in the sequence.
//
// A cancelled package does not count as given: its literature went back on the
// shelf, so the issue becomes due again.

const db = require('./db');

// "The oldest issue this household has not been given" is needed in two places,
// so the condition is written once. :householdId must be supplied wherever it
// is used.
const NOT_YET_GIVEN = `
  NOT EXISTS (
    SELECT 1
    FROM package_items pi
    JOIN packages pk ON pk.id = pi.package_id
    WHERE pi.issue_id = i.id
      AND pk.household_id = :householdId
      AND pk.status <> 'cancelled'
  )`;

/**
 * Everything a household is owed right now, one row per standing order.
 *
 * `issueId` is null on a row where nothing is due — that publication has no
 * issues yet, or the household has had every one of them.
 */
async function forHousehold(householdId) {
  return db.query(
    `SELECT
       so.quantity AS quantity,
       p.name      AS publication,
       p.language  AS language,
       p.font      AS font,
       nx.id       AS issueId,
       nx.label    AS issueLabel,
       IFNULL(nx.stock, 0) AS stock
     FROM standing_orders so
     JOIN publications p ON p.id = so.publication_id
     -- The subquery picks the next issue for THIS standing order's publication,
     -- and the join then fetches that row's details. LEFT, so a standing order
     -- with nothing due still appears, with empty issue columns.
     LEFT JOIN publication_issues nx ON nx.id = (
       SELECT i.id
       FROM publication_issues i
       WHERE i.publication_id = so.publication_id AND ${NOT_YET_GIVEN}
       ORDER BY i.sort_order
       LIMIT 1
     )
     WHERE so.household_id = :householdId AND so.is_active = 1
     ORDER BY p.name`,
    { householdId }
  );
}

/**
 * Households with something they can actually be given, and no package already
 * waiting — the day's work.
 *
 * Rows whose next issue has no copies left are left out. They are not work that
 * can be done today, and listing them would bury the ones that can.
 */
async function householdsNeedingPackages() {
  return db.query(
    `SELECT h.id, h.name, COUNT(*) AS dueCount
     FROM households h
     JOIN standing_orders so ON so.household_id = h.id AND so.is_active = 1
     -- An inner join, so a standing order with nothing due drops out entirely
     -- and only genuine work is counted.
     JOIN publication_issues nx ON nx.id = (
       SELECT i.id
       FROM publication_issues i
       WHERE i.publication_id = so.publication_id
         AND NOT EXISTS (
           SELECT 1
           FROM package_items pi
           JOIN packages pk ON pk.id = pi.package_id
           WHERE pi.issue_id = i.id
             AND pk.household_id = h.id
             AND pk.status <> 'cancelled'
         )
       ORDER BY i.sort_order
       LIMIT 1
     )
     WHERE h.is_active = 1
       AND nx.stock > 0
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
