/* Reading only part of the Sheet must give the same answers as reading all of it. */
const {load,stats}=require('./mock');
let pass=0,fail=0;const ok=(n,c,v)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(v))};
const s=load(),key=s.key,d={key,device:'device-aaaa-1111'},rows=s.tabs.Bills.rows;
let seed=7;const rnd=n=>(seed=(seed*48271)%2147483647)%n;
s.bill({});   // registers the phone
rows.length=1;
const cars=['ABC123','LEA-1234','LE 77','XYZ9','MN 4005'],pays=['Cash','JazzCash'];
const now=Date.now(),DAY=864e5,all=[];
for(let i=0;i<20000;i++){
  let age=Math.floor((19999-i)/40);                 // about 40 bills a day, 500 days
  if(rnd(100)===0)age+=rnd(14);                     // some were sent late by a phone that was offline
  const when=new Date(now-age*DAY),car=cars[rnd(cars.length)],amount=(1+rnd(60))*100,pay=pays[rnd(2)],bill=rnd(500)?'EV-'+String(i+1).padStart(5,'0'):'';
  rows.push([bill,when,'1:00 PM',car,amount/100,100,amount,pay,'','Ali','','','','id-'+i]);
  if(bill)all.push({bill,iso:new Date(when.getTime()+5*3600e3).toISOString().slice(0,10),car,amount,pay});
}
all.reverse();
const iso=k=>new Date(now-k*DAY+5*3600e3).toISOString().slice(0,10);
const same=(a,b)=>JSON.stringify(a.map(r=>r.bill))===JSON.stringify(b.map(r=>r.bill));
const admin=b=>{stats.cells=0;return s.post({action:'admin',pin:'1234',device:'owner-000001',...b})};

let r=admin({from:iso(0),to:iso(0)});ok('one day',same(r.rows,all.filter(x=>x.iso===iso(0))),r.rows.length);
ok('one day reads under a quarter of the Sheet',stats.cells<20000*14/4,stats.cells);
r=admin({from:iso(60),to:iso(31),car:'LEA1234',payment:'Cash'});ok('old month with filters',same(r.rows,all.filter(x=>x.iso>=iso(60)&&x.iso<=iso(31)&&x.car==='LEA-1234'&&x.pay==='Cash'))&&r.rows.length>0,r.rows.length);
r=admin({});ok('everything',same(r.rows,all.slice(0,20000)));
r=admin({from:'2001-01-01',to:'2001-01-31'});ok('a range with no bills',r.ok&&r.rows.length===0,r);
stats.cells=0;r=s.get({...d,action:'today'});ok('today',same(r.rows,all.filter(x=>x.iso===iso(0))),r.rows.length);
for(const q of ['LE','LEA-1234','xyz9','NOPE']){
  const k=q.toUpperCase().replace(/[^A-Z0-9]/g,''),m=all.filter(x=>x.car.replace(/[^A-Z0-9]/g,'').includes(k));
  stats.cells=0;r=s.get({...d,action:'search',car:q});
  ok('search '+q,same(r.rows,m.slice(0,50))&&r.count===m.length&&r.total===m.reduce((t,x)=>t+x.amount,0),[r.count,m.length]);
  ok('search '+q+' reads under 60% of the Sheet',stats.cells<20000*14*0.6,stats.cells);
}
rows.length=1;ok('empty Sheet',admin({}).rows.length===0&&s.get({...d,action:'search',car:'AB'}).count===0&&s.get({...d,action:'today'}).rows.length===0);
console.log(pass,'passed',fail,'failed');process.exit(fail?1:0);
