// The source classifier reads messages; the new transport also has typed codes.
// An expired session must not be mistaken for a temporary server outage.
(function(){
 var original=window.sesiAksesWajibLogin;
 window.sesiAksesWajibLogin=function(error){
  return !!error&&['SESSION_EXPIRED','AUTH_REQUIRED'].indexOf(error.code)>=0||typeof original==='function'&&original(error);
 };
})();
// Preserve the existing radar map/list UI; replace only its data source.
(function () {
  'use strict';
  var pending = false;
  function refresh() {
    var view = document.getElementById('radarView');
    if (pending || !view || !view.classList.contains('active-view')) return;
    pending = true;
    google.script.run.withSuccessHandler(function (data) {
      pending = false; radarConnected = true; radarData = data || {};
      renderRadarPengguna();
    }).withFailureHandler(function () {
      pending = false; radarConnected = false;
      renderRadarPengguna();
      var box = document.getElementById('listTeknisiRadar');
      if (box && !Object.keys(radarData || {}).length) box.textContent = 'Lokasi belum dapat dimuat. Sistem akan mencoba kembali.';
    }).getRadarPositions();
  }
  window.mulaiPantauFirebase = function () {
    refresh();
    if (!radarTimer) radarTimer = setInterval(function () {
      refresh(); renderRadarPengguna();
    }, 15000);
  };
}());
