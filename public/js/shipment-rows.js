// Adds another blank line to the shipment form.
//
// Copies the last row and clears it, so the list of publications never has to
// be rebuilt here — it stays wherever the server put it.

document.getElementById('add-row')?.addEventListener('click', function () {
  var body = document.querySelector('#lines tbody');
  var copy = body.lastElementChild.cloneNode(true);

  copy.querySelectorAll('select, input').forEach(function (field) {
    field.value = '';
    // Ids have to stay unique, and each label points at its own field by id.
    if (field.id) {
      var fresh = field.id.replace(/\d+$/, '') + body.children.length;
      var label = copy.querySelector('label[for="' + field.id + '"]');
      if (label) label.setAttribute('for', fresh);
      field.id = fresh;
    }
  });

  body.appendChild(copy);
});
