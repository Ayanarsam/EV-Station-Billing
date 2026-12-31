/* A stand-in for Google Apps Script and the Sheet, so the backend can be tested without Google.
   The backend script is private and not in this repository: put a copy at ./Code.gs or set CODE_GS. */
const vm=require('vm'),fs=require('fs'),path=require('path');
const CODE=process.env.CODE_GS||path.join(__dirname,'..','Code.gs');
if(!fs.existsSync(CODE)){console.error('Code.gs not found. Run with CODE_GS=/path/to/Code.gs');process.exit(2)}
const stats={cells:0};
function load(){const files=[1,2,3].map(()=>({a:'A',getSharingAccess(){return this.a},setSharing(a){this.a=a}}));
const tabs={},cache={},props={folderId:'f'};
function mk(rows){return{rows,getLastRow:()=>rows.length,appendRow:r=>rows.push([...r]),deleteRow:r=>rows.splice(r-1,1),setFrozenRows(){},setRowHeight(){},setColumnWidth(){},
getRange(r,c,h=1,w=1){if(typeof r==='string'){const m=/^([A-Z])(\d+)(?::([A-Z])(\d+))?$/.exec(r);if(!m)return{setNumberFormat(){}};r=+m[2];c=m[1].charCodeAt(0)-64;h=m[3]?+m[4]-r+1:1;w=m[3]?m[3].charCodeAt(0)-64-c+1:1;}
const o={clearContent:()=>{for(let i=0;i<h;i++)rows[r-1+i][c-1]=''},getValues:()=>(stats.cells+=h*w,rows.slice(r-1,r-1+h).map(x=>x.slice(c-1,c-1+w))),getDisplayValues:()=>o.getValues(),getValue:()=>rows[r-1]?.[c-1]??'',getDisplayValue:()=>String(rows[r-1]?.[c-1]??''),getFormulas:()=>o.getValues().map(x=>x.map(()=>'')),getFormula:()=>'',setValue:v=>((rows[r-1]=rows[r-1]||[])[c-1]=v,o),setValues:v=>{v.forEach((x,i)=>{const row=rows[r-1+i]=rows[r-1+i]||[];x.forEach((y,j)=>row[c-1+j]=y)});return o},setFontWeight:()=>o,setBackground:()=>o,setFontColor:()=>o,setFormula:()=>o,setNumberFormat:()=>o};return o}}}
tabs.Settings=mk([['Station name','S'],['Rate',100],['Currency','Rs'],['Owner','1234']]);
tabs.Bills=mk([Array(14).fill('h')]);
const pk=(d,f)=>{const s=new Date(d.getTime()+5*3600e3).toISOString();const mo='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[+s.slice(5,7)-1];return f==='yyyy-MM-dd'?s.slice(0,10):f==='dd MMM yyyy'?`${s.slice(8,10)} ${mo} ${s.slice(0,4)}`:s.slice(11,16)+' PM'};
const x={console,Date,CacheService:{getScriptCache:()=>({get:k=>cache[k],put:(k,v)=>cache[k]=v,remove:k=>delete cache[k],removeAll:a=>a.forEach(k=>delete cache[k])})},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v})},
DriveApp:{Access:{PRIVATE:'P',ANYONE_WITH_LINK:'A'},Permission:{NONE:'N'},getFileById:id=>{if(id==='nope-nope-1')throw 1;let done=false;return{getParents:()=>({hasNext:()=>!done,next:()=>{done=true;return{getId:()=>id.startsWith('other')?'x':'FOLDER'}}}),getBlob:()=>({getBytes:()=>[1]})}},getFolderById:()=>({getId:()=>'FOLDER',getFiles:()=>{let i=0;return{hasNext:()=>i<files.length,next:()=>files[i++]}},createFile:()=>({setSharing(){},getId:()=>'id123456789',getUrl:()=>'https://drive.google.com/file/d/id1234567890/view'})})},
Utilities:{formatDate:(d,z,f)=>pk(d,f),base64Decode:v=>v.startsWith('/9j')?[-1,-40,-1]:[1,2],base64Encode:()=>'/9j/AAAA',getUuid:()=>require('crypto').randomUUID(),newBlob:()=>0},
SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheetByName:n=>tabs[n],insertSheet:n=>tabs[n]=mk([])})},ContentService:{createTextOutput:s=>({s,setMimeType(){return this}}),MimeType:{}}};
vm.createContext(x);vm.runInContext(fs.readFileSync(CODE,'utf8'),x);
const key=vm.runInContext('APP_KEY',x);
const post=b=>JSON.parse(x.doPost({postData:{contents:JSON.stringify(b)}}).s);
const get=p=>JSON.parse(x.doGet({parameter:p}).s);
let n=0;const bill=e=>post({key,id:'entry-'+String(++n).padStart(6,'0'),car:'ABC123',units:5,device:'device-aaaa-1111',photo:'data:image/jpeg;base64,/9j/AAAA',staff:'Ali',...e});
return {files,x,tabs,cache,props,key,post,get,bill};
}

module.exports={load,stats,CODE};
