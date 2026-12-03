const clone=value=>structuredClone(value);
// Cache formatting resources only. Never cache identities, permissions or rows.
const dateFormatters=new Map();
export function decodeCell(value){
 if(value&&typeof value==='object'&&!Array.isArray(value)){
  if(value.__gdapType==='Date')return new Date(value.value);
  if(value.__gdapType==='DateOnly')return new Date(value.value+'T00:00:00+07:00');
  if(value.__gdapType==='Time')return new Date('2000-01-01T'+value.value+'+07:00');
  if(value.__gdapType==='Duration')return value.seconds/86400;
 }return value;
}
export function formatDate(date,timeZone,pattern){
 if(!(date instanceof Date)||!Number.isFinite(date.getTime()))throw Error('Tanggal tidak valid.');
 const zone=/^(GMT\+7|GMT\+07:00)$/.test(timeZone)?'Asia/Jakarta':timeZone;
 let formatter=dateFormatters.get(zone);if(!formatter){formatter=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',weekday:'long'});if(dateFormatters.size<8)dateFormatters.set(zone,formatter);}
 const parts=Object.fromEntries(formatter.formatToParts(date).map(p=>[p.type,p.value]));
 const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
 const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
 const tokens={yyyy:parts.year,yy:parts.year.slice(-2),MMMM:months[Number(parts.month)-1],MMM:months[Number(parts.month)-1].slice(0,3),MM:parts.month,M:String(+parts.month),dd:parts.day,d:String(+parts.day),HH:parts.hour,H:String(+parts.hour),hh:String(+parts.hour%12||12).padStart(2,'0'),h:String(+parts.hour%12||12),a:+parts.hour>=12?'PM':'AM',mm:parts.minute,m:String(+parts.minute),ss:parts.second,s:String(+parts.second),EEEE:parts.weekday,EEE:parts.weekday.slice(0,3),u:String(weekdays.indexOf(parts.weekday)+1)};
 return pattern.replace(/'[^']*'|yyyy|MMMM|EEEE|MMM|EEE|yy|MM|dd|HH|hh|mm|ss|M|d|H|h|m|s|u|a/g,key=>key.startsWith("'")?key.slice(1,-1):tokens[key]);
}
function displayed(raw,format='General'){
 if(raw==null)return '';
 if(raw&&raw.__gdapType==='Time'){
  const [hour,minute,second='00']=raw.value.split(':');const ampm=/am\/pm/i.test(format);
  let h=ampm?String(+hour%12||12):String(+hour);if(/hh/i.test(format))h=h.padStart(2,'0');
  return h+':'+minute+(/[sS]/.test(format)?':'+second.slice(0,2):'')+(ampm?(+hour>=12?' PM':' AM'):'');
 }
 if(raw&&raw.__gdapType==='Duration'){const seconds=Math.round(raw.seconds),sign=seconds<0?'-':'',n=Math.abs(seconds);return sign+Math.floor(n/3600)+':'+String(Math.floor(n/60)%60).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
 const value=decodeCell(raw);if(value instanceof Date){
  const clean=format.replace(/\[\$[^\]]*\]/g,'').replace(/"([^"]*)"/g,"'$1'").replace(/AM\/PM/gi,'a');const hourIndex=clean.search(/[hH]/);
  const pattern=clean.replace(/yyyy|yy|mmmm|mmm|mm|m|dd|d|hh|h|ss|s/gi,(token,offset)=>{
   if(/^m/i.test(token))return hourIndex>=0&&offset>hourIndex?token.toLowerCase():token.toUpperCase();return /^h/i.test(token)?(/am\/pm/i.test(format)?token.toLowerCase():token.toUpperCase()):token.toLowerCase();});
  return formatDate(value,'Asia/Jakarta',format==='General'?'dd/MM/yyyy HH:mm':pattern);
 }
 if(typeof value==='number'&&/^0+$/.test(format))return String(value).padStart(format.length,'0');
 return typeof value==='boolean'?(value?'TRUE':'FALSE'):String(value);
}
function columnIndex(letters){return [...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);}
export function createWorkbook(tables,{mutable=false}={}){
 const sheets=new Map(Object.entries(tables).map(([name,table])=>[name,{name,raw:table.values||[table.headers||[],...(table.rows||[])],formats:table.formats||{}}]));
 if(mutable)for(const sheet of sheets.values()){sheet.raw=clone(sheet.raw);sheet.formats=clone(sheet.formats);}
 const changed=new Set();
 function encoded(value){if(value instanceof Date){if(!Number.isFinite(value.getTime()))throw Error('Invalid date');return {__gdapType:'Date',value:value.toISOString()};}if(value===undefined||value===null)return '';if(['string','number','boolean'].includes(typeof value)){if(typeof value==='number'&&!Number.isFinite(value))throw Error('Invalid number');return typeof value==='string'&&/^'[=+\-@]/.test(value)?value.slice(1):value;}throw Error('A cell must contain text, number, boolean or date');}
 function sheetApi(sheet){
  function width(){return sheet.raw.reduce((max,row)=>Math.max(max,row.length),1);}
  function height(){return Math.max(1,sheet.raw.length);}
  function mark(){changed.add(sheet.name);}
  function range(r=1,c=1,h=1,w=1){
   if(typeof r==='string'){
    const columns=/^([A-Z]+):([A-Z]+)$/.exec(r);
    if(columns){r=1;c=columnIndex(columns[1]);h=height();w=columnIndex(columns[2])-c+1;}
    else{const parsed=/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(r);if(!parsed)throw Error('Unsupported range '+r);
    c=columnIndex(parsed[1]);const row=Number(parsed[2]);h=parsed[4]?Number(parsed[4])-row+1:1;w=parsed[3]?columnIndex(parsed[3])-c+1:1;r=row;}
   }
   if(![r,c,h,w].every(Number.isInteger)||r<1||c<1||h<1||w<1)throw Error('Invalid read range');
   function values(display){return Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>{const raw=sheet.raw[r+i-1]?.[c+j-1]??'';if(display)return displayed(raw,sheet.formats[(r+i-1)+':'+(c+j-1)]);const value=decodeCell(raw);return value&&typeof value==='object'?clone(value):value;}));}
   const api={getValues:()=>values(false),getDisplayValues:()=>values(true),getValue:()=>values(false)[0][0],getDisplayValue:()=>values(true)[0][0],getFormulas:()=>Array.from({length:h},()=>Array(w).fill('')),getNumberFormats:()=>Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>sheet.formats[(r+i-1)+':'+(c+j-1)]||'General'))};
   if(mutable){
    api.setValues=rows=>{if(!Array.isArray(rows)||rows.length!==h||rows.some(row=>!Array.isArray(row)||row.length!==w))throw Error('Invalid write dimensions');for(let i=0;i<h;i++){while(sheet.raw.length<r+i)sheet.raw.push([]);for(let j=0;j<w;j++){while(sheet.raw[r+i-1].length<c+j)sheet.raw[r+i-1].push('');sheet.raw[r+i-1][c+j-1]=encoded(rows[i][j]);}}mark();return api;};
    api.setValue=value=>api.setValues(Array.from({length:h},()=>Array(w).fill(value)));
    api.setNumberFormat=format=>{for(let i=0;i<h;i++)for(let j=0;j<w;j++)sheet.formats[(r+i-1)+':'+(c+j-1)]=format;mark();return api;};
    api.setNumberFormats=rows=>{if(rows.length!==h||rows.some(row=>row.length!==w))throw Error('Invalid format dimensions');for(let i=0;i<h;i++)for(let j=0;j<w;j++)sheet.formats[(r+i-1)+':'+(c+j-1)]=rows[i][j];mark();return api;};
    api.clearContent=()=>api.setValue('');
    // Sheet decoration has no meaning in the HTML app or PostgreSQL storage.
    for(const name of ['setFontWeight','setBackground','setFontColor','setWrap','setHorizontalAlignment'])api[name]=()=>api;
   }
   return Object.freeze(api);
  }
  const api={getName:()=>sheet.name,getLastRow:()=>sheet.raw.length,getLastColumn:width,getMaxRows:height,getMaxColumns:width,getDataRange:()=>range(1,1,height(),width()),getRange:range};
  if(mutable){
   api.appendRow=row=>{if(!Array.isArray(row))throw Error('Invalid row');sheet.raw.push(row.map(encoded));mark();return api;};
   api.deleteRows=(row,count=1)=>{if(!Number.isInteger(row)||!Number.isInteger(count)||row<1||count<1||row+count-1>sheet.raw.length)throw Error('Invalid row deletion');sheet.raw.splice(row-1,count);const moved={};for(const [key,value] of Object.entries(sheet.formats)){const [r,c]=key.split(':').map(Number);if(r<row-1)moved[key]=value;else if(r>=row-1+count)moved[(r-count)+':'+c]=value;}sheet.formats=moved;mark();return api;};
   api.deleteRow=row=>api.deleteRows(row,1);
   api.insertRowsAfter=(row,count)=>{if(!Number.isInteger(row)||!Number.isInteger(count)||row<0||count<1)throw Error('Invalid row insertion');sheet.raw.splice(row,0,...Array.from({length:count},()=>Array(width()).fill('')));mark();return api;};
   api.insertColumnsAfter=(column,count)=>{if(!Number.isInteger(column)||!Number.isInteger(count)||column<0||count<1)throw Error('Invalid column insertion');sheet.raw.forEach(row=>{while(row.length<column)row.push('');row.splice(column,0,...Array(count).fill(''));});mark();return api;};
  }
  return Object.freeze(api);
 }
 const book={getSheetByName:name=>sheets.has(name)?sheetApi(sheets.get(name)):null,getSheets:()=>[...sheets.values()].map(sheetApi)};
 if(mutable)book.insertSheet=name=>{if(sheets.has(name))throw Error('Table already exists');const sheet={name,raw:[],formats:{}};sheets.set(name,sheet);changed.add(name);return sheetApi(sheet);};
 return Object.freeze({workbook:Object.freeze(book),changes:()=>Object.fromEntries([...changed].map(name=>{const sheet=sheets.get(name);return [name,{headers:clone(sheet.raw[0]||[]),rows:clone(sheet.raw.slice(1)),formats:clone(sheet.formats)}];}))});
}
export function createReadWorkbook(tables){return createWorkbook(tables).workbook;}
