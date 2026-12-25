// The fixed list of publication kinds, and what each one implies.
//
// Kept here rather than typed into a form, so the dropdown, the validation and
// the database CHECK constraint can never drift apart. Adding a kind means
// changing this list and the CK_publications_kind constraint in db/schema.sql.

const KINDS = [
  'Watchtower',
  'Watchtower Study Edition',
  'Meeting Workbook',
  'Awake',
  'Books',
  'Other',
];

// These come in both regular and large print, so the form asks which one.
// Everything else is stored with no font at all.
const KINDS_WITH_FONT = ['Watchtower Study Edition', 'Books'];

// A new issue of these arrives every month, so they get issues added month by
// month. The rest are single fixed items and get one 'Standard' issue.
const MONTHLY_KINDS = ['Watchtower', 'Watchtower Study Edition', 'Meeting Workbook', 'Awake'];

const FONTS = [
  { value: 'regular', label: 'Regular print' },
  { value: 'large', label: 'Large print' },
];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const hasFont = (kind) => KINDS_WITH_FONT.includes(kind);
const isMonthly = (kind) => MONTHLY_KINDS.includes(kind);

module.exports = { KINDS, KINDS_WITH_FONT, FONTS, MONTHS, hasFont, isMonthly };
