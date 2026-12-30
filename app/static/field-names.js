/* Accessible names for the fields of an editable table, on every door.
 *
 * A grid of inputs (trades, workflow steps, spec options, standards) has one
 * header per column and no <label> per cell, so a screen reader announces
 * "edit text" and nothing else. Each unnamed field is named after its column,
 * and its row where the row's first cell says which one it is. Fields that
 * already have a name (a label, aria-label or title) are left alone.
 */
(function () {
  'use strict';

  function cellText(cell) {
    if (!cell) return '';
    var field = cell.querySelector('input:not([type="hidden"]), select, textarea');
    var text = field ? (field.value || '') : cell.textContent;
    return text.replace(/\s+/g, ' ').trim().slice(0, 60);
  }
  function columnHead(table, cell) {
    var row = table.tHead && table.tHead.rows[table.tHead.rows.length - 1];
    if (!row) return '';
    var col = 0;
    for (var i = 0; i < cell.cellIndex; i++) col += cell.parentNode.cells[i].colSpan || 1;
    var at = 0;
    for (var j = 0; j < row.cells.length; j++) {
      at += row.cells[j].colSpan || 1;
      if (at > col) return (row.cells[j].getAttribute('aria-label') || row.cells[j].textContent).replace(/\s+/g, ' ').trim();
    }
    return '';
  }
  function nameFields(scope) {
    scope.querySelectorAll('td input:not([type="hidden"]):not([type="submit"]):not([type="button"]), td select, td textarea').forEach(function (field) {
      if (field.getAttribute('aria-label') || field.getAttribute('aria-labelledby') || field.title) return;
      if (field.id && document.querySelector('label[for="' + field.id + '"]')) return;
      if (field.closest('label')) return;
      var cell = field.closest('td'), table = field.closest('table');
      if (!cell || !table) return;
      var head = columnHead(table, cell);
      if (!head) return;
      var first = cell.parentNode.cells[0];
      var which = first && first !== cell ? cellText(first) : '';
      field.setAttribute('aria-label', which ? head + ' — ' + which : head);
    });
  }


  function run() { nameFields(document); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
  // Rows added later (an "add a row" button, a refreshed panel) are named too.
  var queued = false;
  new MutationObserver(function () {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; run(); });
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
