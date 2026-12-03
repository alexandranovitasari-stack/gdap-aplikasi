export function canonicalRequest(value){
 function sort(item){if(Array.isArray(item))return item.map(sort);if(item&&typeof item==='object')return Object.fromEntries(Object.keys(item).sort().map(key=>[key,sort(item[key])]));return item;}
 return JSON.stringify(sort(JSON.parse(JSON.stringify(value))));
}
export const woCreateMethods=new Set(['createTicket','simpanWOProyek','updateLaporanProyek','updateTicket','updateTicketProyek','deleteTicket','deleteTicketProyek','closeTicket']);
export function validRequestId(value){return typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);}
