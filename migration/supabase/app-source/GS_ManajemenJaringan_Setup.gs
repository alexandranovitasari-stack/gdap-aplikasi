/** Authenticated database initialization; uses the same add permission as CRUD. */
function setupManajemenJaringan(data, token) {
 mjAuthorize_(token,"tambah");
 return setupLogikalJaringan_();
}
/** Private helper for the authenticated database setup API. */
function setupLogikalJaringan_() {
 return mjLocked_(function(){
  var ss=mjDatabase_(),result=[];
  Object.keys(MJ_SCHEMA_).forEach(function(name){
   var headers=MJ_SCHEMA_[name],sheet=ss.getSheetByName(name),created=false;
   if(!sheet){sheet=ss.insertSheet(name);created=true;}
   if(sheet.getLastRow()===0){
    sheet.getRange(1,1,sheet.getMaxRows(),headers.length).setNumberFormat('@');
    sheet.getRange(1,1,1,headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);result.push({sheet:name,status:created?'created':'initialized'});
   }else{mjTable_(name);result.push({sheet:name,status:'existing'});}
  });
  SpreadsheetApp.flush();Logger.log(JSON.stringify(result));return result;
 });
}
