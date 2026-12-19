// The "Load a backup" form: shows what a chosen file holds, asks for
// confirmation, and sends it to the server.
//
// The server checks everything again. This is only so a mistake, such as
// choosing the wrong file, shows up before anything is replaced.

(function () {
  var form = document.getElementById('restore-form');
  if (!form) return;

  var fileInput = document.getElementById('backup-file');
  var preview = document.getElementById('backup-preview');
  var when = document.getElementById('backup-when');
  var list = document.getElementById('backup-counts');
  var agree = document.getElementById('backup-agree');
  var go = document.getElementById('backup-go');
  var result = document.getElementById('backup-result');
  var token = form.querySelector('[name=_token]').value;

  var text = null; // the chosen file, as read

  function say(kind, lines) {
    result.className = 'alert alert--' + kind;
    result.hidden = false;
    // Built from text, never from HTML, so nothing in a file or an error can
    // become markup.
    result.textContent = '';
    lines.forEach(function (line) {
      var p = document.createElement('p');
      p.textContent = line;
      result.appendChild(p);
    });
  }

  function refresh() {
    go.disabled = !(text && agree.checked);
  }

  function reset() {
    text = null;
    preview.hidden = true;
    list.textContent = '';
    agree.checked = false;
    result.hidden = true;
    refresh();
  }

  fileInput.addEventListener('change', function () {
    reset();
    var file = fileInput.files[0];
    if (!file) return;

    file.text().then(function (content) {
      var data;
      try {
        data = JSON.parse(content);
      } catch (e) {
        return say('bad', ['⚠ That file is not valid JSON, so it is not a backup.']);
      }
      if (!data || data.format !== 'silverliterature-backup' || !data.tables) {
        return say('bad', ['⚠ That is not a SilverLiterature backup file.']);
      }

      Object.keys(data.tables).forEach(function (name) {
        var rows = data.tables[name];
        var li = document.createElement('li');
        li.textContent = name.replace(/_/g, ' ') + ': ' + (Array.isArray(rows) ? rows.length : '?');
        list.appendChild(li);
      });
      when.textContent = data.createdAt
        ? 'Made ' + String(data.createdAt).slice(0, 16).replace('T', ' ') + ' UTC.'
        : '';

      text = content;
      preview.hidden = false;
      refresh();
    });
  });

  agree.addEventListener('change', refresh);

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (!text || !agree.checked) return;

    go.disabled = true;
    say('info', ['Loading…']);

    fetch('/backup/restore?confirm=replace', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
      body: text,
    })
      .then(function (response) {
        // An expired sign-in or form token comes back as a page, not JSON.
        return response
          .json()
          .catch(function () { return null; })
          .then(function (body) { return { response: response, body: body }; });
      })
      .then(function (answer) {
        if (answer.response.ok && answer.body && answer.body.ok) {
          var b = answer.body;
          var lines = ['✓ Done. The data has been replaced.'];
          lines.push(Object.keys(b.counts).map(function (n) {
            return n.replace(/_/g, ' ') + ' ' + b.counts[n];
          }).join(', ') + '.');
          if (b.reassigned > 0) {
            lines.push(b.reassigned + ' package(s) were prepared by someone who has no account here, so they now show you as the person who prepared them.');
          }
          if (b.unknownUsers.length > 0) {
            lines.push('No account here for: ' + b.unknownUsers.join(', ') + '. Add them with the same username on the Users page and they will be matched the next time a backup is loaded.');
          }
          lines.push('The data as it was before is kept on the server as ' + b.copy + '.');
          say('good', lines);
          fileInput.value = '';
          text = null;
          preview.hidden = true;
          agree.checked = false;
          refresh();
          return;
        }

        var message = answer.body && answer.body.error
          ? answer.body.error
          : 'The restore did not go through (error ' + answer.response.status + '). Reload the page, sign in again if asked, and try once more.';
        say('bad', ['⚠ ' + message + ' Nothing was changed.']);
        refresh();
      })
      .catch(function () {
        say('bad', ['⚠ Could not reach the server. Nothing was changed.']);
        refresh();
      });
  });
})();
