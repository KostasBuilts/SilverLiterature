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
// household's place in the sequence. Someone can decide September is past and
// remove it on the stock page; only then does everyone move on.
//
// A cancelled package does not count as given: its literature went back on the
// shelf, so the issue becomes due again.

const db = require('./db');

// Needs a standing order `so` and an issue `i` in the query around it.
const NOT_YET_GIVEN = `
  NOT EXISTS (
    SELECT 1
    FROM package_items pi
    JOIN packages pk ON pk.id = pi.package_id
    WHERE pi.issue_id = i.id
      AND pk.household_id = so.household_id
      AND pk.status <> 'cancelled'
  )`;

// One row per standing order. `issueId` is null where nothing is due: that
// publication has no issues yet, or the household has had every one of them.
const NEXT_DUE = `
  SELECT
    h.id        AS householdId,
    h.name      AS household,
    so.quantity AS quantity,
    p.name      AS publication,
    p.language  AS language,
    p.font      AS font,
    nx.id       AS issueId,
    nx.label    AS issueLabel,
    IFNULL(nx.stock, 0) AS stock
  FROM standing_orders so
  JOIN households h ON h.id = so.household_id
  JOIN publications p ON p.id = so.publication_id
  LEFT JOIN publication_issues nx ON nx.id = (
    SELECT i.id
    FROM publication_issues i
    WHERE i.publication_id = so.publication_id AND i.is_active = 1 AND ${NOT_YET_GIVEN}
    ORDER BY i.sort_order
    LIMIT 1
  )
  WHERE so.is_active = 1`;

/** Inside a transaction, pass its `run` as the second argument. */
function forHousehold(householdId, query = db.query) {
  return query(`${NEXT_DUE} AND h.id = @householdId ORDER BY p.name, p.language, p.font`, { householdId });
}

/**
 * Everything due to every household, leaving out those with a package already
 * waiting, so the same literature is never picked twice.
 */
function forEveryone() {
  return db.query(
    `${NEXT_DUE}
       AND h.is_active = 1
       AND nx.id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM packages w WHERE w.household_id = h.id AND w.status = 'prepared')
     ORDER BY h.name, p.name, p.language, p.font`
  );
}

/** How many households still expect this issue. */
async function countExpecting(issueId) {
  const [{ n }] = await db.query(
    `SELECT COUNT(*) AS n
     FROM standing_orders so
     JOIN households h ON h.id = so.household_id AND h.is_active = 1
     JOIN publication_issues i ON i.publication_id = so.publication_id
     WHERE i.id = @issueId AND so.is_active = 1 AND ${NOT_YET_GIVEN}`,
    { issueId }
  );
  return n;
}

module.exports = { forHousehold, forEveryone, countExpecting };
