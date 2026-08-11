// The dashboard: an assistant's daily worklist.
//
// The finished version answers "which households still need a package today?",
// which depends on the next-issue resolution algorithm and the standing-order
// and package tables. Those are the next pieces to build
// (docs/02_Business_Requirements.md).
//
// For now this renders the signed-in shell so the sign-in flow can be
// exercised end to end. The placeholders below are marked as such in the view
// rather than showing invented numbers.

function showDashboard(req, res) {
  res.render('dashboard/index', {
    title: 'Dashboard',
  });
}

module.exports = { showDashboard };
