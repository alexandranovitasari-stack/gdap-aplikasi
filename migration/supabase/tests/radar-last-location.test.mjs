import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {radarSource} from '../scripts/radar-source.mjs';
const source=radarSource('JS_Radar',readFileSync(new URL('../baseline/JS_Radar.html',import.meta.url),'utf8'));
const start=source.indexOf('function pilihLokasiRadar('),end=source.indexOf('function renderRadarPengguna(',start);
const context=vm.createContext({});vm.runInContext(source.slice(start,end),context);
const now=1800000000000;
const fix={nama:'Fixture',role:'Teknisi',lat:-7.5,lon:112.7,waktu:now-5000,status_sensor:'AKTIF',sumber:'ANDROID',kerja_aktif:true};
test('Radar retains an old working Android location without changing its capture time',()=>{
 const old={...fix,waktu:now-600000,status_sensor:'TIDAK_DIPERBARUI'};
 const rows=context.pilihLokasiRadar({android_fixture:old},now);
 assert.equal(rows.length,1);assert.equal(rows[0].waktu,old.waktu);assert.equal(rows[0].usia,600000);
});
test('Radar still rejects invalid coordinates, excluded roles and obsolete browser fixes',()=>{
 for(const record of [{...fix,lat:91},{...fix,role:'Administrator'},{...fix,role:'NOC'},{...fix,waktu:now-600000,sumber:'BROWSER'}])assert.equal(context.pilihLokasiRadar({fixture:record},now).length,0);
});
test('Radar chooses the newest position for the same account',()=>{
 const rows=context.pilihLokasiRadar({old:{...fix,user_id:'same',waktu:now-600000},fresh:{...fix,user_id:'same'}},now);
 assert.equal(rows.length,1);assert.equal(rows[0].waktu,fix.waktu);
});
test('Radar renders stale positions as last known and excludes them from active count',()=>{
 function element(){return {children:[],style:{},dataset:{},className:'',appendChild(x){this.children.push(x);},replaceChildren(){this.children=[];}};}
 const box=element(),count=element(),markers={};let opacity;
 const ctx=vm.createContext({document:{getElementById(id){return id==='listTeknisiRadar'?box:id==='jumlahRadarAktif'?count:null;},createElement:element,createTextNode(text){return {textContent:text};}},Date:class extends Date {static now(){return now;}},layerGrupTeknisi:{removeLayer(){}},radarData:{key:{...fix,waktu:now-600000}},radarConnected:true,liveMarkers:markers,radarSudahFokus:true,petaRadarAdministrator:null,L:{marker(){return {bindPopup(){return this;},addTo(){return this;},setOpacity(x){opacity=x;}};}},tautanRuteRadar:element,filterRadarTeknisi(){}});
 vm.runInContext(source.slice(start,source.indexOf('function fokusTeknisiRadar(',end)),ctx);vm.runInContext('renderRadarPengguna()',ctx);
 assert.equal(Object.keys(markers).length,1);assert.equal(opacity,0.5);assert.equal(count.textContent,'0 aktif · 1 lokasi terakhir');
 assert.match(box.children[0].children[1].textContent,/Lokasi terakhir/);
});
