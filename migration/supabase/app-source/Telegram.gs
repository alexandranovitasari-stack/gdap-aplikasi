// =========================================================================
// MODUL MESIN TELEGRAM NOTIFIKASI
// =========================================================================

function escapeHtml_(text) {
  if (!text) return "-";
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// External work notifications are retired. Keep compatibility calls harmless.
function sendTelegramMessage_(){return {disabled:true};}
function kirimTelegramDenganFoto_(){return {disabled:true};}
function kirimTelegramAbsen_(){return {disabled:true};}
function kirimTelegramAlbum_(){return {disabled:true};}
