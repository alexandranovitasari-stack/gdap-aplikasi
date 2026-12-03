// Private delivery of two fixed frontend bundles. No database mutations.
function gisFrontendBundle_(bundle,user){
  var manifests={
    'network-ui-v1':['JS_NetworkVisual','JS_GIS_AssetAudit','JS_GIS_MapSearchLayers','JS_GIS_InventoryViews','JS_GIS_NetworkReadModel','JS_GIS_ManagementViews','JS_GIS_MapInspector','JS_GIS_MapLayout'],
    'core-editor-v1':['JS_GIS_CoreDraft','JS_GIS_CoreRpc','JS_GIS_CoreEditor']
  };
  if(typeof bundle!=='string'||!Object.prototype.hasOwnProperty.call(manifests,bundle))throw new Error('Paket antarmuka tidak dikenal.');
  if(!user||!bolehAkses_(user,'jaringan','lihat'))throw new Error('Akses antarmuka jaringan ditolak.');
  // The caller can select a known bundle, never a filename, path, source or URL.
  var files=manifests[bundle].map(function(name){return {name:name,content:HtmlService.createHtmlOutputFromFile(name).getContent()};});
  var digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(files),Utilities.Charset.UTF_8);
  var revision=digest.map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');
  return {bundle:bundle,revision:revision,files:files};
}
