/* Supporting forms share the workspace preference without requiring a session. */
(function () {
 'use strict';
 var dark = true;
 try { dark = localStorage.getItem('gdap_darkmode') !== 'false'; } catch (_) {}
 document.body.classList.toggle('dark-mode', dark);
 var toggle = document.createElement('button');
 toggle.type = 'button';
 toggle.className = 'public-theme-toggle';
 function update() {
  var active = document.body.classList.contains('dark-mode');
  toggle.textContent = active ? 'Mode terang' : 'Mode gelap';
  toggle.setAttribute('aria-label', active ? 'Aktifkan mode terang' : 'Aktifkan mode gelap');
 }
 toggle.addEventListener('click', function () {
  document.body.classList.toggle('dark-mode');
  try { localStorage.setItem('gdap_darkmode', String(document.body.classList.contains('dark-mode'))); } catch (_) {}
  update();
 });
 update();
 document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(toggle); });
})();
