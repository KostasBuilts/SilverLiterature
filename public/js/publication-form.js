// Shows the print size choice only for the kinds that come in both.
//
// The server checks this as well. This is only to keep the form from asking a
// question that makes no sense for, say, a Meeting Workbook.

(function () {
  var kind = document.getElementById('kind');
  var choice = document.getElementById('font-choice');
  if (!kind || !choice) return;

  var withFont = (kind.dataset.withFont || '').split('|');

  function update() {
    var needed = withFont.indexOf(kind.value) !== -1;
    choice.hidden = !needed;

    // A hidden radio must not stay required, or the form silently refuses to
    // submit with nothing on screen to explain why.
    choice.querySelectorAll('input').forEach(function (radio) {
      radio.required = needed;
      if (!needed) radio.checked = false;
    });

    // Default to regular print, which is the common case.
    if (needed && !choice.querySelector('input:checked')) {
      choice.querySelector('input[value="regular"]').checked = true;
    }
  }

  kind.addEventListener('change', update);
  update(); // also run on load, so a rejected form comes back showing the right fields
})();
