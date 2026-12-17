/* Master Schedule planner
   ----------------------
   The Create schedule button calls this file to plan the weeks you pick. It works only from three things:
     Roster    people: class, W1/W2 days, days off, start time, Main and Secondary depot, own and backup truck, agency
     Units     trucks: type, where it parks, max pallets, in service
     Settings  config/main: drivers needed, start windows, special runs, dispatch desks, truck size rules,
               standing rules switched off (stdOff) and the added rules made with the form in Settings (frules)
   It never reads or writes the database itself: the page hands the data in and saves what comes back.

   Standing rules (Settings, Planner). Each has an id; putting the id in Settings' stdOff list switches it off.
     source     built in  every schedule comes from the Roster, Units and Settings
     mainwork             Main depot first; Secondary depot only when every Main depot seat that day is taken
     kenown               the driver named Ken / Kenneth always drives OWN and works for Zenway; no one else gets OWN
     zendz                a driver in a Zenway DZ seat starts on a straight truck parked at Zenway
     sh205                unit 205 belongs to Mohammad Shahbazi; others get it only when he is sick or on vacation
     prostart             each day Provincial has drivers, one starts on a Zenway truck and one on a Kelfield truck
     protruck             trucks parked at Provincial are used every Provincial day, only by Provincial drivers
     nrvdays              NRV agency drivers always get their full week
     moveshort            a driver with no seat moves to another day with a seat, otherwise a shorter week
     truck:N              truck size rules (Settings): a group needs N straight trucks with enough pallets
     windows              a driver only works in a group whose start window includes his start time
     runs                 special runs are filled first, by the same driver day to day
     desks                dispatch desks are filled first; dispatchers with a licence drive the other days
     class      built in  AZ drives tractors, DZ straight trucks, AZ/DZ whichever is short
     azonly     built in  Kelfield Fortinos, Zenway Morning AZ and Zenway Night AZ are AZ only
     samegroup            drivers stay in the same group day to day where they can
     shift12    built in  12 hour shifts; a truck is shared only 12 h apart; own truck, then backup, then any
   Added rules (RULE_TYPES) come from Settings, Planner: typed in words (readRule reads them) or made with the boxes.
   They are applied on top of the standing rules.

   In the page:   const P = NRVPlanner.make({people, units, cfg});  P.snapOf('2026-12-20')
   On a PC:       node tools/plan.js "<backup file>.json" 2026-12-20
*/
(function(root){
'use strict';

/* ---------- fixed lists ---------- */
const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const DAYF=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const SH=['AM','PM','NT'];
const DEPS=['KEL','ZEN','PRO'];
const DEPN={KEL:'Kelfield',ZEN:'Zenway',PRO:'Provincial'};
const DEF_TIMES={AM:[6,7,8,9,10],PM:[12,13,14,15],NT:[18,19,20]};
const DISP_START={AM:6,PM:12,NT:18};
const ANCHOR='2026-12-13';// the first W1 week
const CLSO={AZ:0,BOTH:1,DZ:2};
// depot groups: where a driver works on a day
const GRPS=[
  {k:'KF',dep:'KEL',n:'Fortinos',full:'Kelfield Fortinos',s:'FORT'},
  {k:'KD',dep:'KEL',n:'DSD',full:'Kelfield DSD',s:'DSD'},
  {k:'ZMA',dep:'ZEN',n:'Morning AZ',full:'Zenway Morning AZ',s:'AM AZ'},
  {k:'ZMD',dep:'ZEN',n:'Morning DZ',full:'Zenway Morning DZ',s:'AM DZ'},
  {k:'ZNA',dep:'ZEN',n:'Night AZ',full:'Zenway Night AZ',s:'NT AZ'},
  {k:'PRO',dep:'PRO',n:'Provincial',full:'Provincial',s:'PROV'}
];
const GM=Object.fromEntries(GRPS.map(g=>[g.k,g]));
const GPRI={PRO:50,ZNA:40,ZMA:30,ZMD:20,KD:10,KF:0};
const CLS2=['AZ','DZ'];
// standing rule azonly (built in): these groups only use AZ drivers and tractors
const AZONLY=new Set(['KF','ZMA','ZNA']);
const gCls=k=>AZONLY.has(k)?['AZ']:CLS2;
const z7=v=>[v,v,v,v,v,v,v];
const DEF_SEATS={KF:{AZ:z7(8),DZ:z7(0)},KD:{AZ:z7(0),DZ:z7(10)},ZMA:{AZ:z7(2),DZ:z7(0)},ZMD:{AZ:z7(0),DZ:z7(4)},ZNA:{AZ:z7(2),DZ:z7(0)},PRO:{AZ:[0,1,1,1,1,1,0],DZ:z7(0)}};
const DEF_WIN={KF:[6,15],KD:[6,20],ZMA:[6,11],ZMD:[6,11],ZNA:[17,23],PRO:[6,15]};
const DSLOTS=[{k:'KEL',dep:'KEL',n:'Kelfield dispatch'},{k:'ZENAM',dep:'ZEN',n:'Zenway morning dispatch'},{k:'ZENNT',dep:'ZEN',n:'Zenway night dispatch'}];
const DEF_DISP={KEL:1,ZENAM:1,ZENNT:1};
const DEF_RUNS=[{id:'sobeys',g:'ZMA',c:'AZ',t:12,days:z7(true),note:'Sobeys'},{id:'guelph',g:'KF',c:'AZ',t:8,days:[false,false,false,true,false,false,false],note:'Guelph delivery'}];
const DEF_PRULES=[{id:'zdz12',g:'ZMD',n:1,min:12}];
const SH_U='205';

/* ---------- small helpers ---------- */
const has=v=>v!==undefined&&v!==null&&v!=='';
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=s=>{const a=String(s).split('-').map(Number);return new Date(a[0],a[1]-1,a[2])};
const addD=(d,n)=>{const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());x.setDate(x.getDate()+n);return x};
const sunOf=d=>addD(d,-d.getDay());
const fmtT=h=>{if(!has(h))return '';h=Number(h);const hh=Math.floor(h)%24,mm=Math.round((h-Math.floor(h))*60);return (hh%12||12)+(mm?':'+pad(mm):'')+(hh<12?' AM':' PM')};
const shOf=t=>t<12?'AM':t<17?'PM':'NT';
const stamp=()=>{const n=new Date();return ymd(n)+' '+pad(n.getHours())+':'+pad(n.getMinutes())};

/* ---------- Settings, with defaults ---------- */
const dispOf=cfg=>{const c=(cfg||{}).disp||{},m={};for(const s of DSLOTS)m[s.k]=has(c[s.k])?Math.max(0,Number(c[s.k])||0):DEF_DISP[s.k];return m};
const slotOf=(dep,sh)=>dep==='ZEN'?(sh==='NT'?'ZENNT':'ZENAM'):dep==='KEL'?'KEL':'';
function seatsOf(cfg){
  const c=cfg||{},s=c.seats,m={};
  const arr=(a,def)=>Array.isArray(a)&&a.length===7?a.map(x=>Math.max(0,Number(x)||0)):def.slice();
  if(s&&typeof s==='object'){for(const g of GRPS){const x=s[g.k]||{};m[g.k]={AZ:arr(x.AZ,DEF_SEATS[g.k].AZ),DZ:AZONLY.has(g.k)?z7(0):arr(x.DZ,DEF_SEATS[g.k].DZ)}}return m}
  const n=c.need||{};
  for(const g of GRPS){
    const d=DEF_SEATS[g.k];m[g.k]={AZ:d.AZ.slice(),DZ:d.DZ.slice()};
    if(Array.isArray(n[g.k])&&n[g.k].length===7){const main=d.AZ.some(Boolean)?'AZ':'DZ';m[g.k][main]=arr(n[g.k],z7(0));m[g.k][main==='AZ'?'DZ':'AZ']=z7(0)}
  }
  if(Array.isArray(c.proAz)&&c.proAz.length===7){const a=arr(c.proAz,z7(0)),t=m.PRO.AZ;m.PRO={AZ:a,DZ:t.map((x,i)=>Math.max(0,x-a[i]))}}
  return m;
}
const winOf=cfg=>{const w=(cfg||{}).win||{},m={};for(const g of GRPS){const x=w[g.k];m[g.k]=Array.isArray(x)&&x.length===2?[Number(x[0])||0,Number(x[1])||0]:DEF_WIN[g.k].slice()}return m};
const seatTot=(st,k,d)=>st[k].AZ[d]+st[k].DZ[d];
// special runs: one of a group's drivers on chosen days at a set start time (counted inside the group's number)
function runsOf(cfg){
  const c=cfg||{},a=Array.isArray(c.runs)?c.runs:DEF_RUNS;
  return a.filter(x=>x&&GM[x.g]).map((x,i)=>({id:String(x.id||('run'+i)),g:x.g,c:x.c==='DZ'&&!AZONLY.has(x.g)?'DZ':'AZ',t:Math.min(23,Math.max(0,Number(x.t)||0)),days:DAYS.map((_,d)=>!!(Array.isArray(x.days)&&x.days[d])),note:String(x.note||'')}));
}
function runN(runs){const n={};for(const x of runs)x.days.forEach((on,d)=>{if(!on)return;((n[x.g]??={AZ:z7(0),DZ:z7(0)})[x.c])[d]++});return n}
function withRuns(st,runs){const n=runN(runs),m={};for(const k in st)m[k]={AZ:st[k].AZ.map((v,d)=>Math.max(v,n[k]?n[k].AZ[d]:0)),DZ:st[k].DZ.map((v,d)=>Math.max(v,n[k]?n[k].DZ[d]:0))};return m}
function seatsLessRuns(st,runs){const n=runN(runs),m={};for(const k in st)m[k]={AZ:st[k].AZ.map((v,d)=>Math.max(0,v-(n[k]?n[k].AZ[d]:0))),DZ:st[k].DZ.map((v,d)=>Math.max(0,v-(n[k]?n[k].DZ[d]:0)))};return m}
// truck size rules: a group needs at least n straight trucks with at least min pallets each day it has drivers
function pRulesOf(cfg){const c=cfg||{},a=Array.isArray(c.prules)?c.prules:DEF_PRULES;return a.filter(x=>x&&GM[x.g]).map((x,i)=>({id:String(x.id||('pr'+i)),g:x.g,n:Math.max(1,Number(x.n)||1),min:Math.max(1,Number(x.min)||12)}))}
const palOf=u=>u&&u.type==='S'?(Number(u.pallets)||0):0;
const inWin=(w,t)=>w[0]<=w[1]?t>=w[0]&&t<=w[1]:(t>=w[0]||t<=w[1]);

/* ---------- people ---------- */
// a dispatcher's driving licence: '' (dispatch only), AZ, DZ or BOTH. Older rosters only had az true/false.
const dLic=p=>has(p.dcls)?p.dcls:(p.az?'AZ':'');
const canDrive=p=>p.kind!=='dispatcher'||!!dLic(p);
const effCls=p=>p.kind==='dispatcher'?(dLic(p)||'AZ'):p.cls;
const seatCls=p=>{const c=effCls(p);return c==='AZ'?['AZ']:c==='DZ'?['DZ']:['AZ','DZ']};
const typesOf=p=>{const c=effCls(p);return c==='AZ'?['T']:c==='DZ'?['S']:['T','S']};
// days a week: W1 weeks (the week of Dec 13, 2026 and every second week after) and W2 weeks
const altOf=p=>Array.isArray(p.alt)&&p.alt.length===2&&has(p.alt[0])&&has(p.alt[1])?[Number(p.alt[0]),Number(p.alt[1])]:[Number(p.days)||0,Number(p.days)||0];
const wkIdx=(w,cfg)=>Math.round((parse(w)-parse((cfg&&cfg.anchor)||ANCHOR))/6048e5);
const wkType=(w,cfg)=>((wkIdx(w,cfg)%2)+2)%2;// 0 = W1, 1 = W2

/* ---------- added rules ----------
   Made with the form in Settings, Planner (config.frules). Rules turned into planner rules by Claude in the past
   (config.crules) still count. Every rule is checked before use, so a bad rule can never break the planner. */
const RULE_TYPES={
  dayOff:'never works these days', onlyDays:'works only on these days', maxDays:'works at most N days a week',
  maxConsec:'works at most N days in a row', group:'always works in this group or depot', notGroup:'never works in this group or depot',
  start:'always starts at this hour', truck:'always drives this truck', seatsMin:'group needs at least N drivers of a class',
  seatsMax:'group takes at most N drivers of a class', window:'start window for a group', desks:'dispatchers on a desk each day',
  truckSize:'group needs N straight trucks with enough pallets'};

/* ---------- the planner, for one set of Roster, Units and Settings ---------- */
function make(ctx){
  ctx=ctx||{};
  const people=Array.isArray(ctx.people)?ctx.people:[],unitsAll=Array.isArray(ctx.units)?ctx.units:[],cfg=ctx.cfg||{};
  const now=typeof ctx.now==='function'?ctx.now:stamp;
  const agOf=p=>{const q=people.find(x=>x.id===p.id);return String((q&&q.agency)||p.agency||'')};
  const daysFor=(p,w)=>altOf(p)[wkType(w,cfg)];

  // standing rules switched off (stdOff) or reworded (stdEdit, older pages)
  const xRulesOf=()=>{const a=cfg.xrules;return Array.isArray(a)?a.map(String):[]};
  const stdCfg=()=>({off:Array.isArray(cfg.stdOff)?cfg.stdOff.map(String):[],ed:cfg.stdEdit&&typeof cfg.stdEdit==='object'?cfg.stdEdit:{}});
  const crulesOf=()=>{const a=cfg.crules;return Array.isArray(a)?a.filter(x=>x&&typeof x.src==='string'):[]};
  const crOf=t=>crulesOf().find(c=>c.src===t)||null;
  function stdOn(id){const {off,ed}=stdCfg();if(off.includes(id))return false;const t=String(ed[id]||'').trim();if(t){const c=crOf(t);if(c&&c.status==='ok')return false}return true}
  function typedAll(){const {ed}=stdCfg();return [...new Set(xRulesOf().concat(Object.values(ed).map(String)).map(s=>s.trim()).filter(Boolean))]}
  const fRulesOf=()=>Array.isArray(cfg.frules)?cfg.frules.filter(x=>x&&typeof x==='object'):[];

  function cleanRule(x){
    if(!x||typeof x!=='object')return null;const t=String(x.type||'');
    const days=a=>Array.isArray(a)?[...new Set(a.map(Number).filter(d=>Number.isInteger(d)&&d>=0&&d<7))].sort():[];
    const allD=a=>{const v=days(a);return v.length?v:[0,1,2,3,4,5,6]};
    const num=(v,lo,hi)=>{if(v===null||v===undefined||v==='')return null;v=Number(v);return Number.isFinite(v)&&v>=lo&&v<=hi?v:null};
    const who=w=>{if(!w||typeof w!=='object')return {};const o={};
      if(Array.isArray(w.ids)&&w.ids.length){o.ids=w.ids.map(String).filter(id=>people.some(p=>p.id===id));if(!o.ids.length)return null}
      if(w.kind==='driver'||w.kind==='dispatcher')o.kind=w.kind;if(SH.includes(w.shift))o.shift=w.shift;
      if(['AZ','DZ','BOTH'].includes(w.cls))o.cls=w.cls;if(w.agency)o.agency=String(w.agency);return o};
    const W=who(x.who),gOk=g=>!!GM[g]||DEPS.includes(g);
    switch(t){
      case 'dayOff':case 'onlyDays':{const d=days(x.days);return W&&d.length?{type:t,who:W,days:d}:null}
      case 'maxDays':{const n=num(x.n,0,7);return W&&n!==null?{type:t,who:W,n:Math.floor(n)}:null}
      case 'maxConsec':{const n=num(x.n,1,6);return W&&n!==null?{type:t,who:W,n:Math.floor(n)}:null}
      case 'group':case 'notGroup':return W&&gOk(x.g)?{type:t,who:W,g:x.g}:null;
      case 'start':{const h=num(x.t,0,23.75);return W&&h!==null?{type:t,who:W,t:h}:null}
      case 'truck':return W&&unitsAll.some(u=>String(u.unit)===String(x.unit))?{type:t,who:W,unit:String(x.unit)}:null;
      case 'seatsMin':case 'seatsMax':{const n=num(x.n,0,40);return GM[x.g]&&(x.c==='AZ'||x.c==='DZ')&&n!==null?{type:t,g:x.g,c:x.c,n:Math.floor(n),days:allD(x.days)}:null}
      case 'window':{const a=num(x.from,0,23.75),b=num(x.to,0,23.75);return GM[x.g]&&a!==null&&b!==null?{type:t,g:x.g,from:a,to:b}:null}
      case 'desks':{const n=num(x.n,0,5);return DSLOTS.some(s=>s.k===x.k)&&n!==null?{type:t,k:x.k,n:Math.floor(n)}:null}
      case 'truckSize':{const n=num(x.n,1,10),m=num(x.min,1,40);return GM[x.g]&&n!==null&&m!==null?{type:t,g:x.g,n:Math.floor(n),min:m}:null}
    }
    return null;
  }
  // standing rule kenown: the Roster driver whose first name is Ken or Kenneth, and the OWN unit
  function kenP(){return people.find(p=>p.active!==false&&p.kind!=='dispatcher'&&/^ken(neth)?\b/i.test(String(p.name||'').trim()))||null}
  function kenLock(){if(!stdOn('kenown'))return null;const k=kenP();return k&&unitsAll.some(u=>String(u.unit)==='OWN'&&u.active!==false)?k:null}
  // standing rule sh205: unit 205 is Mohammad Shahbazi's
  function shP(){return people.find(p=>p.active!==false&&p.kind!=='dispatcher'&&/shahbazi/i.test(String(p.name||'')))||null}
  function shLock(){if(!stdOn('sh205'))return null;const p=shP();return p&&unitsAll.some(u=>String(u.unit)===SH_U&&u.active!==false)?p:null}
  // the added rules the planner applies now, plus the standing rules written as rules
  let AR=null;
  function activeRules(){
    if(AR)return AR;
    const xr=new Set(typedAll()),o=[];
    for(const c of crulesOf())if(c.status==='ok'&&xr.has(c.src)&&Array.isArray(c.rules))for(const x of c.rules){const y=cleanRule(x);if(y)o.push(y)}
    for(const x of fRulesOf())if(x.on!==false){const y=cleanRule(x);if(y)o.push(y)}
    const k=kenLock();
    if(k){const who={ids:[k.id]},g=GM[k.workFor]&&GM[k.workFor].dep==='ZEN'?k.workFor:'ZEN';
      o.push({type:'truck',who,unit:'OWN'},{type:'group',who,g},{type:'notGroup',who,g:'KEL'},{type:'notGroup',who,g:'PRO'})}
    const sh=shLock();if(sh)o.push({type:'truck',who:{ids:[sh.id]},unit:SH_U});
    return AR=o;
  }
  const whoOk=(p,w)=>{w=w||{};
    if(w.ids&&!w.ids.includes(p.id))return false;
    if(w.kind&&(p.kind==='dispatcher'?'dispatcher':'driver')!==w.kind)return false;
    if(w.shift&&(p.shift||'AM')!==w.shift)return false;
    if(w.cls&&p.cls!==w.cls)return false;
    if(w.agency&&agOf(p).toUpperCase()!==w.agency.toUpperCase())return false;
    return true};
  // a person as the planner sees them once the added rules are applied (the Roster itself is not changed)
  function ruleP(p,CR){
    let q=null;const cur=()=>q||p,set=(k,v)=>{q=q||{...p,_orig:p};q[k]=v};
    for(const x of CR){
      if(!x.who||!whoOk(p,x.who))continue;
      const off=new Set((cur().off||[]).map(Number));
      if(x.type==='dayOff'){x.days.forEach(d=>off.add(d));set('off',[...off])}
      else if(x.type==='onlyDays'){for(let d=0;d<7;d++)if(!x.days.includes(d))off.add(d);set('off',[...off])}
      else if(x.type==='maxDays')set('_max',Math.min(cur()._max??99,x.n));
      else if(x.type==='group'){if(p.kind!=='dispatcher')set('workFor',x.g)}
      else if(x.type==='notGroup')set('_not',(cur()._not||[]).concat(x.g));
      else if(x.type==='start')set('start',x.t);
      else if(x.type==='truck'){if(p.kind!=='dispatcher')set('unit',x.unit)}
    }
    return q||p;
  }
  // seats, start windows, desks, runs and truck size rules with the standing and added rules on top
  function seatsEff(){const st=seatsOf(cfg);for(const x of activeRules())if(x.type==='seatsMin'||x.type==='seatsMax')for(const d of x.days){const v=st[x.g][x.c][d];st[x.g][x.c][d]=x.type==='seatsMin'?Math.max(v,x.n):Math.min(v,x.n)}return st}
  function winEff(){const w=winOf(cfg);for(const x of activeRules())if(x.type==='window')w[x.g]=[x.from,x.to];return w}
  function dispEff(){const m=dispOf(cfg);if(!stdOn('desks'))for(const k in m)m[k]=0;for(const x of activeRules())if(x.type==='desks')m[x.k]=x.n;return m}
  const pRulesEff=()=>pRulesOf(cfg).concat(activeRules().filter(x=>x.type==='truckSize').map((x,i)=>({id:'cr'+i,g:x.g,n:x.n,min:x.min})));
  const runsEff=()=>stdOn('runs')?runsOf(cfg):[];

  // group a person is put in when nothing else says (moved to a depot, older weeks)
  function defGroup(dep,p,t,st,W){
    st=st||seatsEff();W=W||winEff();
    const cs=seatCls(p),tt=has(t)?Number(t):(DISP_START[p.shift]??6),inDep=GRPS.filter(g=>g.dep===dep);
    const ok=g=>cs.some(c=>st[g.k][c].some(Boolean));
    return (inDep.find(g=>ok(g)&&inWin(W[g.k],tt))||inDep.find(ok)||inDep[0]||GM.KF).k;
  }
  // truck type on a day: the seat class (AZ tractor, DZ straight truck); AZ/DZ drivers follow the seat they were given
  function needType(p,gk,d,seat,st){
    const pc=effCls(p);
    if(pc==='AZ')return 'T';
    if(pc==='DZ')return 'S';
    if(AZONLY.has(gk))return 'T';
    if(seat)return seat==='DZ'?'S':'T';
    st=st||seatsEff();const x=gk&&st[gk];return x&&x.DZ[d]>x.AZ[d]?'S':'T';
  }

  /* ---- the week: days, start times, groups, dispatch desks and each driver's truck for the week ---- */
  function base(week){
    const times=cfg.times||DEF_TIMES;
    const CR=activeRules();
    const act=people.filter(p=>p.active!==false&&p.name).map(p=>ruleP(p,CR));
    // standing rules that can be switched off in Settings
    const WON=stdOn('windows'),MWON=stdOn('mainwork'),MOVE=stdOn('moveshort'),SG=stdOn('samegroup');
    const PT=stdOn('protruck'),NRV=stdOn('nrvdays'),KL=kenLock(),SHL=shLock(),notOwn=(u,r)=>(KL&&String(u.unit)==='OWN'&&r.p.id!==KL.id)||(SHL&&String(u.unit)===SH_U&&r.p.id!==SHL.id);
    const runs=runsEff(),st=seatsLessRuns(seatsEff(),runs),W=winEff(),dn=dispEff(),RM=Object.fromEntries(runs.map(x=>[x.id,x]));
    const R={};
    for(const p of act){
      const off=(p.off||[]).map(Number);
      const req=DAYS.map((_,d)=>off.includes(d));
      R[p.id]={p,req,work:req.map(x=>!x),days:Math.min(daysFor(p,week),p._max??99),grp:z7(''),seat:z7(''),run:z7(''),moved:[],short:[]};
    }
    const all=Object.values(R);
    const isD=r=>r.p.kind==='dispatcher';
    const C=r=>effCls(r.p);
    // start times: staggered inside each shift, same time all week
    for(const sh of SH){
      const ts=(times[sh]&&times[sh].length)?times[sh]:DEF_TIMES[sh];let i=0;
      all.filter(r=>!isD(r)&&(r.p.shift||'AM')===sh)
        .sort((a,b)=>(CLSO[a.p.cls]??3)-(CLSO[b.p.cls]??3)||a.p.name.localeCompare(b.p.name))
        .forEach(r=>{r.start=has(r.p.start)?Number(r.p.start):ts[i++%ts.length]});
    }
    all.filter(isD).forEach(r=>{r.start=has(r.p.start)?Number(r.p.start):(DISP_START[r.p.shift]??6)});
    // groups each person can work in: start time inside the group's window (windows), then Main depot; Secondary depot
    // adds groups used only when every Main depot seat that day is taken (mainwork)
    for(const r of all){
      const wf=r.p.workFor||'',wf2=r.p.workFor2||'';
      let gs=GRPS.filter(g=>!WON||inWin(W[g.k],r.start));
      if(!isD(r)&&GM[wf])gs=[GM[wf]];
      else if(!isD(r)&&DEPS.includes(wf))gs=gs.filter(g=>g.dep===wf);
      if(!gs.length){r.outWin=true;gs=GRPS.filter(g=>isD(r)||!DEPS.includes(wf)||g.dep===wf)}
      r.opt=gs.map(g=>g.k);r.cs=seatCls(r.p);
      if(!isD(r)&&wf&&wf2&&wf2!==wf){
        let g2=GM[wf2]?[GM[wf2]]:GRPS.filter(g=>g.dep===wf2&&(!WON||inWin(W[g.k],r.start)));
        if(!g2.length&&DEPS.includes(wf2))g2=GRPS.filter(g=>g.dep===wf2);
        r.main=new Set(r.opt);
        r.opt=r.opt.concat(g2.map(g=>g.k).filter(k=>!r.main.has(k)));
        if(!MWON)delete r.main;// mainwork switched off: Main and Secondary depot count the same
      }
      // added rule: never works in a group or depot
      if(r.p._not){const keep=r.opt.filter(k=>!r.p._not.some(g=>g===k||g===GM[k].dep));if(keep.length)r.opt=keep;if(r.main)r.main=new Set([...r.main].filter(k=>r.opt.includes(k)))}
    }
    // added rule: at most N days in a row. The busiest day in the run is dropped and, when there is one, a free day that
    // keeps every run short enough is given back, so the number of days worked stays the same.
    const MC=CR.filter(x=>x.type==='maxConsec');
    const capOf=r=>MC.reduce((n,x)=>whoOk(r.p,x.who)?Math.min(n,x.n):n,99);
    const runOver=(w,n)=>{let s=-1,len=0;for(let d=0;d<=7;d++){if(d<7&&w[d]){if(!len)s=d;len++}else{if(len>n)return s;len=0}}return -1};
    const streak=(r,dropSc,addSc,onDrop,onAdd)=>{
      const n=capOf(r);if(n>=7)return;
      for(let g=0;g<8;g++){
        const s=runOver(r.work,n);if(s<0)return;
        let bd=-1,bs=-Infinity;for(let d=s;d<=s+n&&d<7;d++){if(!r.work[d])continue;const sc=dropSc(r,d);if(sc>bs){bs=sc;bd=d}}
        if(bd<0)return;r.work[bd]=false;onDrop(r,bd);
        let ad=-1,as=-Infinity;
        for(let d=0;d<7;d++){if(r.work[d]||r.req[d]||d===bd)continue;r.work[d]=true;const ok=runOver(r.work,n)<0;r.work[d]=false;if(!ok)continue;const sc=addSc(r,d);if(sc===-Infinity)continue;if(sc>as){as=sc;ad=d}}
        if(ad>=0){r.work[ad]=true;onAdd(r,ad)}
      }
    };
    // seat keys ("group|class", or "group|class|run" for a special run) a person could take on day d.
    // A special run sets its own start time, so the group's start window does not apply to it; Works for still does.
    const wfOk=(wf,g)=>!wf||(GM[wf]?wf===g:DEPS.includes(wf)?GM[g].dep===wf:true);
    const runOk=(r,x)=>{if(isD(r))return r.opt.includes(x.g);return wfOk(r.p.workFor||'',x.g)||(!!r.p.workFor2&&wfOk(r.p.workFor2,x.g))};
    const pairs=(r,d)=>{const o=[];for(const k of r.opt)for(const c of r.cs)if(st[k][c][d]>0)o.push(k+'|'+c);
      for(const x of runs)if(x.days[d]&&r.cs.includes(x.c)&&runOk(r,x))o.push(x.g+'|'+x.c+'|'+x.id);return o};
    const sk=pk=>pk.split('|');
    const cap=(pk,d)=>{const [k,c,x]=sk(pk);return x?1:st[k][c][d]};
    const tOf=(r,d)=>r.run&&RM[r.run[d]]?RM[r.run[d]].t:r.start;

    // 1) dispatchers: extra days off spread so every desk stays covered
    const load={},dkey=p=>'D'+(slotOf(p.depot,p.shift)||p.depot||'');
    for(const r of all.filter(isD)){const k=dkey(r.p);(load[k]??=z7(0));r.work.forEach((w,d)=>{if(w)load[k][d]++})}
    const over=r=>r.work.filter(Boolean).length-r.days;
    for(const r of all.filter(isD).sort((a,b)=>over(b)-over(a)||a.p.name.localeCompare(b.p.name))){
      const k=dkey(r.p);
      for(let i=over(r);i>0;i--){
        let best=-1,bs=-Infinity;
        for(let d=0;d<7;d++){if(!r.work[d])continue;const adj=(!r.work[(d+6)%7]||!r.work[(d+1)%7])?.5:0;const sc=load[k][d]*100+adj;if(sc>bs){bs=sc;best=d}}
        if(best<0)break;r.work[best]=false;load[k][best]--;
      }
    }
    if(MC.length)for(const r of all.filter(isD)){const k=dkey(r.p);streak(r,(r,d)=>load[k][d],(r,d)=>-load[k][d],(r,d)=>load[k][d]--,(r,d)=>load[k][d]++)}
    // 2) dispatch desks (desks): dispatchers without a driving licence always dispatch; dispatchers with AZ or DZ fill a
    //    desk that is still open (the one who had it the day before keeps it), and drive the other days
    for(const r of all)if(isD(r))r.role=z7('');
    for(let d=0;d<7;d++){
      const open={...dn};
      const on=all.filter(r=>isD(r)&&r.work[d]);
      for(const r of on.filter(r=>!canDrive(r.p))){r.role[d]='dispatch';const k=slotOf(r.p.depot,r.p.shift);if(open[k]>0)open[k]--}
      const prev=r=>d>0&&r.role[d-1]==='dispatch'?0:1;
      for(const r of on.filter(r=>canDrive(r.p)).sort((a,b)=>prev(a)-prev(b)||a.p.name.localeCompare(b.p.name))){
        const k=slotOf(r.p.depot,r.p.shift);
        if(open[k]>0){open[k]--;r.role[d]='dispatch'}else r.role[d]='drive';
      }
    }
    const drvDay=(r,d)=>r.work[d]&&(!isD(r)||r.role[d]==='drive');

    // 3) drivers' extra days off: taken where the seats they could fill are most over-subscribed (a day with no seat for them first)
    const sup=DAYS.map(()=>({}));
    const addSup=(r,d,v)=>{for(const pk of pairs(r,d))sup[d][pk]=(sup[d][pk]||0)+v};
    for(const r of all)for(let d=0;d<7;d++)if(drvDay(r,d))addSup(r,d,1);
    const press=(r,d)=>{const o=pairs(r,d);if(!o.length)return 1000;let s=0;for(const pk of o)s+=(sup[d][pk]||0)/cap(pk,d);return s/o.length};
    const drv=all.filter(r=>!isD(r));
    const isN=r=>NRV&&!isD(r)&&agOf(r.p)==='NRV';// standing rule nrvdays: NRV agency drivers keep their full week
    const left=new Map(drv.map(r=>[r,Math.max(0,over(r))]));
    for(let more=true;more;){
      more=false;
      for(const r of [...drv].sort((a,b)=>left.get(b)-left.get(a)||a.p.name.localeCompare(b.p.name))){
        if(left.get(r)<=0)continue;
        let best=-1,bs=-Infinity;
        for(let d=0;d<7;d++){if(!r.work[d])continue;const adj=(!r.work[(d+6)%7]||!r.work[(d+1)%7])?.01:0;const sc=press(r,d)+adj;if(sc>bs){bs=sc;best=d}}
        if(best<0){left.set(r,0);continue}
        r.work[best]=false;addSup(r,best,-1);left.set(r,left.get(r)-1);more=true;
      }
    }
    if(MC.length)for(const r of drv)streak(r,(r,d)=>press(r,d),(r,d)=>pairs(r,d).length?-press(r,d):-Infinity,(r,d)=>addSup(r,d,-1),(r,d)=>addSup(r,d,1));

    // 4) seats, day by day: the tightest seats fill first, drivers stay in the same group where they can (samegroup)
    const place=d=>{
      const cnt={},extra=[],taken=new Set();
      // special runs first (runs): the same driver as the day before where possible, otherwise the one whose usual start is closest
      for(const x of runs){
        if(!x.days[d])continue;const pk=x.g+'|'+x.c+'|'+x.id;let b=null,bs=-Infinity;
        for(const r of all){
          if(taken.has(r)||!drvDay(r,d)||!pairs(r,d).includes(pk))continue;
          let sc=-Math.abs(r.start-x.t)*10;
          for(let k=1;k<=d;k++)if(r.run[d-k]===x.id){sc+=200-k;break}
          if(r.p.depot===GM[x.g].dep)sc+=5;if(effCls(r.p)===x.c)sc+=3;if(isD(r))sc-=50;
          if(sc>bs){bs=sc;b=r}
        }
        if(b){taken.add(b);b.grp[d]=x.g;b.seat[d]=x.c;b.run[d]=x.id;cnt[pk]=1}
      }
      const L=all.filter(r=>drvDay(r,d)&&!taken.has(r)).map(r=>({r,o:pairs(r,d).filter(pk=>!sk(pk)[2])}))
        .sort((a,b)=>(isD(b.r)?1:0)-(isD(a.r)?1:0)||a.o.length-b.o.length||(CLSO[C(a.r)]??3)-(CLSO[C(b.r)]??3)||a.r.p.name.localeCompare(b.r.p.name));
      const cand={};L.forEach(x=>x.o.forEach(pk=>cand[pk]=(cand[pk]||0)+1));
      for(const {r,o} of L){
        let best=null,bs=-Infinity;
        // Main depot first; Secondary depot only when no Main depot seat is open
        for(let pass=0;pass<(r.main?2:1)&&!best;pass++)for(const pk of o){
          const [k,c]=sk(pk),n=cap(pk,d),def=n-(cnt[pk]||0);
          if(def<=0)continue;
          if(r.main&&(pass===0)!==r.main.has(k))continue;
          let sc=1300-Math.min(290,Math.max(0,cand[pk]-def)*10)+GPRI[k]/10+def/n*5;
          if(SG&&d>0&&r.grp[d-1]===k)sc+=35;
          if(r.p.depot&&r.p.depot===GM[k].dep)sc+=40;
          if(sc>bs){bs=sc;best=pk}
        }
        o.forEach(pk=>cand[pk]--);
        if(best){const [k,c]=sk(best);r.grp[d]=k;r.seat[d]=c;cnt[best]=(cnt[best]||0)+1}
        else if(isD(r)){r.grp[d]=r.opt.find(k=>!AZONLY.has(k)||r.cs.includes('AZ'))||defGroup(r.p.depot||'KEL',r.p,r.start,st,W);r.seat[d]=AZONLY.has(r.grp[d])?'AZ':r.cs[0]}// a dispatcher who drives always gets a group
        else extra.push(r);
      }
      return {cnt,extra};
    };
    const res=DAYS.map((_,d)=>place(d));
    // fair shares: when a day has more drivers than seats, the driver who has lost the fewest days gives up the seat
    const lost=new Map();for(const x of res)for(const r of x.extra)lost.set(r,(lost.get(r)||0)+1);
    const L0=r=>lost.get(r)||0,share=(r,x)=>x/Math.max(1,r.days);
    for(let d=0;d<7;d++)for(let guard=0;guard<60;guard++){
      let did=false;
      for(const e of [...res[d].extra].sort((a,b)=>(isN(b)?1:0)-(isN(a)?1:0)||share(b,L0(b))-share(a,L0(a)))){
        const ps=pairs(e,d);let q=null;
        for(const r of all)if(r!==e&&!isD(r)&&!isN(r)&&drvDay(r,d)&&r.grp[d]&&!r.run[d]&&ps.includes(r.grp[d]+'|'+r.seat[d])&&(isN(e)||share(r,L0(r)+1)<share(e,L0(e)))&&(!q||share(r,L0(r))<share(q,L0(q))))q=r;
        if(!q)continue;
        e.grp[d]=q.grp[d];e.seat[d]=q.seat[d];q.grp[d]='';q.seat[d]='';
        res[d].extra=res[d].extra.filter(x=>x!==e).concat([q]);
        lost.set(e,L0(e)-1);lost.set(q,L0(q)+1);did=true;break;
      }
      if(!did)break;
    }
    // 5) too many drivers for the seats on a day (moveshort): move to a day he can work with an open seat, otherwise a shorter week
    const freeSeat=(r,d)=>{let b=null,bv=0;for(const pk of pairs(r,d)){const v=cap(pk,d)-(res[d].cnt[pk]||0);if(v>bv){bv=v;b=pk}}return [b,bv]};
    const ext=[];for(let d=0;d<7;d++)for(const r of res[d].extra)ext.push([r,d]);
    ext.sort((a,b)=>(isN(b[0])?1:0)-(isN(a[0])?1:0)||share(b[0],L0(b[0]))-share(a[0],L0(a[0]))||a[1]-b[1]);
    const bump=(r,d)=>{
      r.work[d]=false;
      let to=-1,pk=null,bv=0;
      for(let d2=0;d2<7;d2++){
        if(!MOVE)break;// moveshort switched off: no moving to another day
        if(d2===d||r.work[d2]||r.req[d2])continue;
        if(MC.length&&capOf(r)<7){r.work[d2]=true;const bad=runOver(r.work,capOf(r))>=0;r.work[d2]=false;if(bad)continue}
        const [x,v]=freeSeat(r,d2);
        if(x&&(v>bv||(v===bv&&to>=0&&Math.abs(d2-d)<Math.abs(to-d)))){bv=v;to=d2;pk=x}
      }
      if(to>=0){const [k,c,x]=sk(pk);r.work[to]=true;r.grp[to]=k;r.seat[to]=c;if(x)r.run[to]=x;res[to].cnt[pk]=(res[to].cnt[pk]||0)+1;r.moved.push([d,to])}
      else r.short.push(d);
    };
    for(const [r,d] of ext)bump(r,d);
    // standing rule nrvdays: a day an NRV driver lost takes the seat of a driver from another agency in a group they can
    // work (not a special run); that driver moves to another day or gets the shorter week.
    for(const r of drv.filter(isN))for(const d of [...r.short]){
      if(r.req[d])continue;
      if(MC.length&&capOf(r)<7){r.work[d]=true;const bad=runOver(r.work,capOf(r))>=0;r.work[d]=false;if(bad)continue}
      const ps=pairs(r,d);let q=null;
      for(const o of drv)if(o!==r&&!isN(o)&&drvDay(o,d)&&o.grp[d]&&!o.run[d]&&ps.includes(o.grp[d]+'|'+o.seat[d])&&(!q||share(o,L0(o))<share(q,L0(q))))q=o;
      if(!q)continue;
      r.work[d]=true;r.grp[d]=q.grp[d];r.seat[d]=q.seat[d];r.short=r.short.filter(x=>x!==d);
      q.grp[d]='';q.seat[d]='';lost.set(q,L0(q)+1);lost.set(r,Math.max(0,L0(r)-1));
      bump(q,d);
    }

    // 6) home unit for the week (shift12): a unit is shared only when every start is 12 h apart
    const units=unitsAll.filter(u=>u.active!==false).sort((a,b)=>String(a.unit).localeCompare(String(b.unit),undefined,{numeric:true}));
    const UM={};unitsAll.forEach(u=>UM[String(u.unit)]=u);
    const hold={};
    const clash=(arr,h)=>arr.some(x=>Math.abs(x-h)<12);
    const pri=r=>(r.p.depot?0:10)+({AZ:0,DZ:1,BOTH:2}[r.p.cls]??3);
    // trucks assigned in the roster come first and stay with the driver all week
    for(const r of all.filter(r=>!isD(r)&&has(r.p.unit)&&UM[String(r.p.unit)]&&UM[String(r.p.unit)].active!==false)){
      r.home=String(r.p.unit);r.pinned=true;
      hold[r.home]=(hold[r.home]||[]).concat(r.work.map((w,d)=>w?d*24+tOf(r,d):null).filter(x=>x!==null));
    }
    // truck size rules: give drivers in the group a big enough straight truck for the week until every day is covered,
    // using the smallest truck that qualifies
    const hrsOf=r=>r.work.map((w,d)=>drvDay(r,d)?d*24+tOf(r,d):null).filter(x=>x!==null);
    for(const x of pRulesEff()){
      const days=DAYS.map((_,d)=>d).filter(d=>all.some(r=>drvDay(r,d)&&r.grp[d]===x.g));
      const have=d=>all.filter(r=>drvDay(r,d)&&r.grp[d]===x.g&&r.home&&palOf(UM[r.home])>=x.min).length;
      for(let guard=0;guard<30;guard++){
        const open=days.filter(d=>have(d)<x.n);if(!open.length)break;
        let br=null,bu=null,bs=0;
        for(const r of all){
          if(r.home||!typesOf(r.p).includes('S'))continue;
          const cover=open.filter(d=>drvDay(r,d)&&r.grp[d]===x.g).length;if(!cover)continue;
          const hrs=hrsOf(r);
          for(const u of units){
            if(palOf(u)<x.min)continue;
            if(PT&&u.depot==='PRO'&&GM[x.g].dep!=='PRO')continue;// protruck: Provincial trucks stay with Provincial
            if(notOwn(u,r))continue;// kenown / sh205
            if(hrs.some(v=>clash(hold[u.unit]||[],v)))continue;
            const sc=cover*100+(u.depot===GM[x.g].dep?10:0)-palOf(u)*.1;
            if(sc>bs){bs=sc;br=r;bu=u}
          }
        }
        if(!br)break;
        br.home=String(bu.unit);br.byRule=true;hold[bu.unit]=(hold[bu.unit]||[]).concat(hrsOf(br));
      }
    }
    for(const r of all.filter(r=>!r.pinned&&!r.byRule&&(!isD(r)||r.role.includes('drive'))).sort((a,b)=>pri(a)-pri(b)||a.p.name.localeCompare(b.p.name))){
      const hrs=r.work.map((w,d)=>drvDay(r,d)?d*24+tOf(r,d):null).filter(x=>x!==null);
      const ty=typesOf(r.p);
      const days=DAYS.map((_,d)=>d).filter(d=>drvDay(r,d)&&r.grp[d]);
      const sw=days.map(d=>r.seat[d]).filter(Boolean);
      const tPref=effCls(r.p)==='BOTH'&&sw.length?(sw.filter(c=>c==='AZ').length*2>=sw.length?'T':'S'):'';
      const depC={};days.forEach(d=>{const g=GM[r.grp[d]].dep;depC[g]=(depC[g]||0)+1});
      const dPref=Object.keys(depC).sort((a,b)=>depC[b]-depC[a])[0]||'';
      let best=null,bs=-Infinity;
      for(const u of units){
        if(!ty.includes(u.type))continue;
        if(PT&&u.depot==='PRO'&&days.some(d=>GM[r.grp[d]].dep!=='PRO'))continue;// protruck
        if(notOwn(u,r))continue;// kenown / sh205
        const h=hold[u.unit]||[];
        if(hrs.some(x=>clash(h,x)))continue;
        let sc=0;
        if(r.p.depot&&u.depot===r.p.depot)sc+=1000;
        else if(!r.p.depot&&dPref&&u.depot===dPref)sc+=300;
        if(tPref&&u.type===tPref)sc+=500;
        if(!h.length)sc+=100;
        if(ty.length>1)sc+=units.filter(v=>v.type===u.type&&!(hold[v.unit]||[]).length).length;
        sc-=palOf(u);// keep the bigger straight trucks free for the groups that need them
        if(sc>bs){bs=sc;best=u}
      }
      r.home=best?String(best.unit):'';
      if(best)hold[best.unit]=(hold[best.unit]||[]).concat(hrs);
    }
    all.filter(r=>isD(r)&&!r.role.includes('drive')).forEach(r=>r.home='');
    for(const r of all)if(r.p._orig)r.p=r.p._orig;// the Roster stays as typed
    return R;
  }

  // what Create schedule saves for a week (config collection "wk")
  const SNAPF=['name','kind','cls','shift','depot','workFor','workFor2','az','dcls','unit','unit2','note','days','alt'];
  function snapOf(week){
    const R=base(week),rows={};
    for(const [id,r] of Object.entries(R)){
      const p={};for(const f of SNAPF)p[f]=r.p[f]??(f==='az'?false:f==='alt'?null:'');
      rows[id]={...p,days:r.days,work:r.work,req:r.req,start:r.start,home:r.home||'',pinned:!!r.pinned,grp:r.grp||null,role:r.role||null,seat:r.seat||null,run:r.run||null,moved:r.moved||[],short:r.short||[]};
    }
    return {week,created:now(),rows,seats:seatsEff(),win:winEff(),disp:dispEff(),runs:runsEff()};
  }

  /* ---- the days: each person's day with the changes made by hand on top, then a truck for every driver each day ----
     R: the week (from base, or from a created week); opt.ov: changes made by hand ("pid_day" -> change);
     opt.snap: the created week, if any (its seats and start windows count). */
  function planDays(R,opt){
    opt=opt||{};const ov=opt.ov||{},snap=opt.snap||null;
    const all=Object.values(R);
    // seats and start windows this week was made with (created weeks keep their own)
    const tc=snap&&(snap.seats||snap.need)?{seats:snap.seats,need:snap.need,proAz:snap.proAz}:undefined;
    // special runs always come from Settings, also for created weeks
    const RN=runsEff(),RMp=Object.fromEntries(RN.map(x=>[x.id,x]));
    const ST0=tc?seatsOf(tc):seatsEff(),ST=withRuns(ST0,RN),WN=snap&&snap.win?winOf({win:snap.win}):winEff();
    for(const r of all){
      r.cells=DAYS.map((_,d)=>{
        const o=ov[r.p.id+'_'+d]||null;
        const st=o&&o.st?o.st:(r.work[d]?'W':r.req[d]?'R':'O');
        // a run picked on View Schedule (override run: the run's id, or '' for none) wins over the plan's pick
        const xr0=o&&typeof o.run==='string'?(RMp[o.run]||null):(r.run&&RMp[r.run[d]])||null,xr=xr0&&xr0.days[d]?xr0:null;
        const t=o&&has(o.t)?Number(o.t):xr?xr.t:r.start;
        const role=r.p.kind==='dispatcher'?((o&&o.role)||(r.role&&r.role[d])||'dispatch'):'drive';
        let g='';
        if(r.p.kind==='dispatcher')g=o&&GM[o.grp]?o.grp:(r.grp&&r.grp[d])||defGroup(r.p.depot||'KEL',r.p,t,ST,WN);
        else if(o&&GM[o.grp])g=o.grp;
        else if(o&&DEPS.includes(o.wf)&&!(r.grp&&r.grp[d]&&GM[r.grp[d]].dep===o.wf))g=defGroup(o.wf,r.p,t,ST,WN);
        else g=(r.grp&&r.grp[d])||(GM[r.p.workFor]?r.p.workFor:defGroup(DEPS.includes(r.p.workFor)?r.p.workFor:(r.p.depot||'KEL'),r.p,t,ST,WN));
        // a run moved to another group in Settings takes its driver with it (unless the group was picked by hand)
        if(xr&&role==='drive'&&GM[xr.g]&&!(o&&GM[o.grp]))g=xr.g;
        return {d,st,o,base:r.work[d],t,u:'',role,grp:g,ty:needType(r.p,g,d,r.grp&&r.grp[d]===g&&r.seat?r.seat[d]:'',ST),
          note:(o&&o.note)||'',cover:(o&&o.cover)||'',run:xr&&g===xr.g&&role==='drive'?xr:null};
      });
    }
    return Object.assign({all,ST0,ST,WN,RN},trucks(R));
  }

  // a truck for every driver each day: hand-picked trucks stay; then Provincial's trucks (protruck), a Zenway and a Kelfield
  // truck for Provincial (prostart), the driver's own truck, the backup truck, then any free truck of the right type
  function trucks(R){
    const all=Object.values(R);
    const units=unitsAll.filter(u=>u.active!==false).sort((a,b)=>String(a.unit).localeCompare(String(b.unit),undefined,{numeric:true}));
    const UM={};unitsAll.forEach(u=>UM[String(u.unit)]=u);
    const hold={};for(const r of all)if(r.home)hold[r.home]=1;
    const uses={};
    const useAdd=(u,r,c)=>{(uses[u]??=[]).push({h:c.d*24+c.t,r,c})};
    const free=(u,h)=>!(uses[u]||[]).some(x=>Math.abs(x.h-h)<12);
    const PRS=pRulesEff(),PRm={};for(const x of PRS)if(!PRm[x.g]||x.min>PRm[x.g].min)PRm[x.g]=x;
    const PROT=stdOn('protruck')?units.filter(u=>u.depot==='PRO').map(u=>String(u.unit)):[];
    const isPT=u=>PROT.includes(String(u));
    const KL=kenLock();
    const SHL=shLock();
    const shAway=d=>{const c=SHL&&R[SHL.id]&&R[SHL.id].cells[d];return !c||c.st==='S'||c.st==='V'};
    const shNo=(u,r,d)=>!!SHL&&String(u)===SH_U&&r.p.id!==SHL.id&&!shAway(d);
    const PSD=stdOn('prostart');
    const proC=c=>!!GM[c.grp]&&GM[c.grp].dep==='PRO';
    const ZDZ=stdOn('zendz'),zd=c=>ZDZ&&c.ty==='S'&&!!GM[c.grp]&&GM[c.grp].dep==='ZEN';
    const need=[];
    for(const r of all)for(const c of r.cells){
      if(c.st!=='W'||c.role!=='drive')continue;
      if(c.o&&has(c.o.u)){c.u=String(c.o.u);c.fixedU=true;useAdd(c.u,r,c)}else need.push([r,c]);
    }
    need.sort((a,b)=>a[1].d-b[1].d||a[1].t-b[1].t||a[0].p.name.localeCompare(b[0].p.name));
    const okU=(u,c)=>u&&UM[u]&&UM[u].active!==false&&UM[u].type===c.ty&&(!isPT(u)||proC(c))&&(!zd(c)||UM[u].depot==='ZEN');
    // 0) Provincial trucks first: the truck's own driver when he works Provincial that day, otherwise a Provincial driver
    //    without a truck of his own (then the earliest start)
    for(let d=0;d<7;d++)for(const u of PROT){
      const U=UM[u],L=need.filter(([r,c])=>c.d===d&&!c.u&&proC(c)&&c.ty===U.type);if(!L.length)continue;
      const own=L.find(([r])=>r.home===u);
      const pick=own||L.filter(([r])=>!isPT(r.home)).sort((a,b)=>(a[0].pinned?1:0)-(b[0].pinned?1:0)||a[1].t-b[1].t||a[0].p.name.localeCompare(b[0].p.name))[0];
      if(pick&&free(u,d*24+pick[1].t)){pick[1].u=u;pick[1].proT=!own;useAdd(u,pick[0],pick[1])}
    }
    // 0b) prostart: a driver whose own truck already parks there counts; otherwise a Provincial driver (one without a truck
    //     set in the Roster first) is given a free truck from that depot that no one else needs then, the smallest first.
    if(PSD)for(let d=0;d<7;d++){
      const L=need.filter(([r,c])=>c.d===d&&proC(c));if(!L.length)continue;
      const willGet=([r,c])=>c.u?String(c.u):(okU(r.home,c)&&free(r.home,c.d*24+c.t)?r.home:'');
      const sat=dep=>L.filter(x=>{const u=willGet(x);return u&&UM[u]&&UM[u].depot===dep});
      for(const dep of ['ZEN','KEL']){
        if(sat(dep).length)continue;
        const other=dep==='ZEN'?'KEL':'ZEN',keep=new Set(sat(other).length===1?sat(other):[]);
        const cand=L.filter(x=>!x[1].u&&!keep.has(x)).sort((a,b)=>(a[0].pinned?1:0)-(b[0].pinned?1:0)||a[1].t-b[1].t||a[0].p.name.localeCompare(b[0].p.name));
        for(const [r,c] of cand){
          const h=c.d*24+c.t;
          const homeBusy=u=>need.some(([r2,c2])=>r2!==r&&r2.home===u&&Math.abs(c2.d*24+c2.t-h)<12);
          const us=units.filter(u=>u.depot===dep&&u.type===c.ty&&!isPT(u.unit)&&!(KL&&String(u.unit)==='OWN'&&r.p.id!==KL.id)&&!shNo(u.unit,r,c.d)&&free(u.unit,h)&&!homeBusy(String(u.unit)))
            .sort((a,b)=>(hold[a.unit]?1:0)-(hold[b.unit]?1:0)||palOf(a)-palOf(b));
          if(!us.length)continue;
          c.u=String(us[0].unit);c.proStart=dep;useAdd(c.u,r,c);break;
        }
      }
    }
    const rest0=[];
    for(const [r,c] of need){
      if(c.u)continue;
      const h=c.d*24+c.t;
      if(okU(r.home,c)&&free(r.home,h)&&!shNo(r.home,r,c.d)){c.u=r.home;useAdd(c.u,r,c)}else rest0.push([r,c]);
    }
    const rest=[];
    for(const [r,c] of rest0){
      const h=c.d*24+c.t,bk=has(r.p.unit2)?String(r.p.unit2):'';
      if(bk&&bk!==r.home&&okU(bk,c)&&free(bk,h)&&!shNo(bk,r,c.d)){c.u=bk;c.viaBackup=true;useAdd(c.u,r,c)}else rest.push([r,c]);
    }
    const last={};
    rest.sort((a,b)=>(zd(b[1])?1:0)-(zd(a[1])?1:0));// zendz: Zenway DZ seats pick first, so Zenway straight trucks are still free
    for(const [r,c] of rest){
      const h=c.d*24+c.t,ty=[c.ty].concat(typesOf(r.p).filter(x=>x!==c.ty));
      const want=r.p.depot||(r.home&&UM[r.home]?UM[r.home].depot:'');
      let best=null,bs=-Infinity;
      for(const u of units){
        if(!ty.includes(u.type)||!free(u.unit,h)||(isPT(u.unit)&&!proC(c))||(KL&&String(u.unit)==='OWN'&&r.p.id!==KL.id)||shNo(u.unit,r,c.d))continue;
        let sc=u.type===c.ty?100:0;const pr=PRm[c.grp];if(pr&&u.type==='S')sc+=palOf(u)>=pr.min?30:0;if(last[r.p.id]===String(u.unit))sc+=20;if(want&&u.depot===want)sc+=10;if(!hold[u.unit])sc+=5;if(r.home&&UM[r.home]&&u.type===UM[r.home].type)sc+=2;if(isPT(u.unit))sc+=40;if(zd(c)&&u.type==='S'&&u.depot==='ZEN')sc+=1000;
        if(sc>bs){bs=sc;best=u}
      }
      if(best){c.u=String(best.unit);useAdd(c.u,r,c);last[r.p.id]=c.u}else c.nounit=true;
    }
    return {units,UM,uses,PRS,PRm,PROT,isPT,proC,PSD,KL,SHL,shAway,shNo,ZDZ,zd};
  }

  /* ---- an added rule in plain words, for Settings ---- */
  const nameOf=id=>{const p=people.find(x=>x.id===id);return p?p.name:'(someone no longer on the Roster)'};
  function daysText(a){
    const d=[...new Set((a||[]).map(Number))].sort();
    if(d.length===7)return 'every day';
    if(d.length===5&&[1,2,3,4,5].every(x=>d.includes(x)))return 'Monday to Friday';
    if(d.length===2&&d.includes(0)&&d.includes(6))return 'weekends';
    const n=d.map(x=>DAYF[x]+'s');return n.length>1?n.slice(0,-1).join(', ')+' and '+n[n.length-1]:n[0]||'no days';
  }
  function whoText(w){
    w=w||{};
    if(w.ids&&w.ids.length)return {t:w.ids.map(nameOf).join(', '),one:w.ids.length===1};
    const sh={AM:'morning',PM:'afternoon',NT:'night'}[w.shift]||'',cl={AZ:'AZ',DZ:'DZ',BOTH:'AZ/DZ'}[w.cls]||'';
    const k=w.kind==='dispatcher'?'dispatchers':w.kind==='driver'?'drivers':(sh||cl?'drivers':'');
    let t=[sh,cl,k].filter(Boolean).join(' ');
    if(w.agency)t=(t||'everyone')+' from '+w.agency;
    if(!t)return {t:'everyone',one:true};
    return {t:t.charAt(0).toUpperCase()+t.slice(1),one:/^everyone/.test(t)};
  }
  const gText=g=>GM[g]?GM[g].full:DEPN[g]||g;
  function ruleText(x){
    const y=cleanRule(x);if(!y)return null;
    const W=whoText(y.who),v=(a,b)=>W.one?a:b,who=W.t.charAt(0).toUpperCase()+W.t.slice(1);
    switch(y.type){
      case 'dayOff':return `${who} never ${v('works','work')} on ${daysText(y.days)}`;
      case 'onlyDays':return `${who} ${v('works','work')} only on ${daysText(y.days)}`;
      case 'maxDays':return `${who} ${v('works','work')} at most ${y.n} day${y.n===1?'':'s'} a week`;
      case 'maxConsec':return `${who} ${v('works','work')} at most ${y.n} day${y.n===1?'':'s'} in a row`;
      case 'group':return `${who} always ${v('works','work')} in ${gText(y.g)}`;
      case 'notGroup':return `${who} never ${v('works','work')} in ${gText(y.g)}`;
      case 'start':return `${who} always ${v('starts','start')} at ${fmtT(y.t)}`;
      case 'truck':return `${who} always ${v('drives','drive')} truck ${y.unit}`;
      case 'seatsMin':return `${gText(y.g)} needs at least ${y.n} ${y.c} driver${y.n===1?'':'s'} on ${daysText(y.days)}`;
      case 'seatsMax':return `${gText(y.g)} takes at most ${y.n} ${y.c} driver${y.n===1?'':'s'} on ${daysText(y.days)}`;
      case 'window':return `Drivers in ${gText(y.g)} start between ${fmtT(y.from)} and ${fmtT(y.to)}`;
      case 'desks':{const s=DSLOTS.find(s=>s.k===y.k);return `${y.n} dispatcher${y.n===1?'':'s'} on ${s?s.n:y.k} every day`}
      case 'truckSize':return `${gText(y.g)} needs at least ${y.n} straight truck${y.n===1?'':'s'} with ${y.min} or more pallets every day`;
    }
    return null;
  }

  /* ---------- rules in words ----------
     readRule('Sam never works Fridays') reads one rule written in plain words. It returns {rules, texts}: the rule in the
     form's own kinds (RULE_TYPES) and how the planner words it, or {err} saying what it could not read. Nothing is saved
     here: the page shows what was understood, and the rule is added only when you press Add. */
  const hk=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const RW_DAY={sun:0,sunday:0,sundays:0,mon:1,monday:1,mondays:1,tue:2,tues:2,tuesday:2,tuesdays:2,wed:3,weds:3,wednesday:3,wednesdays:3,
    thu:4,thur:4,thurs:4,thursday:4,thursdays:4,fri:5,friday:5,fridays:5,sat:6,saturday:6,saturdays:6};
  const RW_GRP=[['kelfield fortinos','KF'],['fortinos','KF'],['fortino','KF'],['fort','KF'],['kelfield dsd','KD'],['dsd','KD'],
    ['zenway morning az','ZMA'],['morning az','ZMA'],['am az','ZMA'],['zma','ZMA'],['zenway morning dz','ZMD'],['morning dz','ZMD'],['am dz','ZMD'],['zmd','ZMD'],
    ['zenway night az','ZNA'],['night az','ZNA'],['nt az','ZNA'],['zna','ZNA'],['provincial','PRO'],['prov','PRO'],['pro','PRO'],
    ['kelfield','KEL'],['kel','KEL'],['zenway','ZEN'],['zen','ZEN']].map(([p,k])=>[p.split(' '),k]).sort((a,b)=>b[0].length-a[0].length);
  const RW_SHIFT={morning:'AM',mornings:'AM',am:'AM',afternoon:'PM',afternoons:'PM',pm:'PM',night:'NT',nights:'NT',nt:'NT',overnight:'NT',overnights:'NT'};
  const RW_CLS={az:'AZ',dz:'DZ',azdz:'BOTH'};
  const RW_PEOPLE={driver:'driver',drivers:'driver',dispatcher:'dispatcher',dispatchers:'dispatcher',people:'',staff:'',guys:'',workers:'',employees:'',
    everyone:'',everybody:'',anyone:'',anybody:''};
  const RW_NUM={zero:0,none:0,one:1,single:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
  const RW_NEG=['never','not','no','dont','doesnt','cant','cannot','wont','isnt','arent','shouldnt','mustnt','off','without','avoid','nobody','NOT','OFF'];
  const RW_WORDS=('to and or in on at the a an all only just never always not no off from between until till through thru every each week weeks day days '+
    'truck trucks unit units desk dispatch start starts starting work works working max min most least row needs need takes take with for of is are be '+
    'but except he she they will can may who drives drive driving same gets get has have uses use should must as than more less group depot shift '+
    'monday tuesday wednesday thursday friday saturday sunday morning night afternoon nights mornings rule rules please make keep sure if when').split(' ');
  const rwNorm=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[‘’`]/g,"'")
    .replace(/'s\b/g,'').replace(/'/g,'').replace(/-/g,' - ').replace(/\s+/g,' ').trim();
  const rwEsc=t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const isAct=id=>{const p=people.find(x=>x.id===id);return !!p&&p.active!==false};
  function rwAgencies(){
    const a=new Set(['ONSTAFF','MLD','GS','NRV']);
    (Array.isArray(cfg.agencies)?cfg.agencies:[]).forEach(x=>x&&a.add(String(x)));
    people.forEach(p=>p.agency&&a.add(String(p.agency)));
    return [...a];
  }
  const agWord=w=>rwAgencies().find(a=>a.toLowerCase()===w)||null;
  let RWV=null,RWN=null;
  function rwVocab(){
    if(RWV)return RWV;
    return RWV=new Set([...RW_WORDS,...Object.keys(RW_DAY),...Object.keys(RW_SHIFT),...Object.keys(RW_CLS),...Object.keys(RW_PEOPLE),
      ...Object.keys(RW_NUM),...RW_GRP.flatMap(g=>g[0]),...rwAgencies().map(a=>a.toLowerCase())]);
  }
  // every way a person can be named: full name, first name, surname, first and last word. One-word names that are also
  // rule words (like "to") are left out, so only the full name finds that person.
  function rwNames(){
    if(RWN)return RWN;
    const V=rwVocab(),m=new Map();
    const add=(v,id)=>{v=v.trim();if(!v||v==='-')return;if(!v.includes(' ')&&(V.has(v)||v.length<3))return;if(!m.has(v))m.set(v,new Set());m.get(v).add(id)};
    for(const p of people){
      const full=rwNorm(p.name),parts=full.split(' '),words=parts.filter(w=>w!=='-');if(!words.length)continue;
      [full,words.join(' '),parts.slice(1).join(' '),words.slice(1).join(' '),words[0],words.length>1?words[words.length-1]:'',
        words.length>2?words[0]+' '+words[words.length-1]:''].forEach(v=>add(v,p.id));
    }
    return RWN=[...m.entries()].map(([v,s])=>[v,[...s]]).sort((a,b)=>b[0].split(' ').length-a[0].split(' ').length||b[0].length-a[0].length);
  }
  const UNS=x=>`${x} is not a kind of rule the planner knows yet. Ask Claude to add it, or use the boxes below.`;
  const bareHour=h=>h>=1&&h<=5?h+12:h;// "starts at 2" is 2 PM; 6 to 12 stay morning
  function readRule(src){
    const raw=String(src||'').trim();
    if(!raw)return {err:'Type a rule.'};
    let s=' '+raw.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'')+' ';
    s=s.replace(/[‘’`]/g,"'").replace(/[“”"()[\]{}]/g,' ').replace(/&/g,' and ').replace(/\+/g,' and ');
    // times: 6am, 6:30 pm, 18:00, noon, midnight
    const T=[],tm=v=>{T.push(v);return ' §t'+(T.length-1)+' '};
    s=s.replace(/(\d{1,2})(?::([0-5]\d))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?![a-z])(?!\s*(?:drivers?|dispatchers?|people|staff|az|dz)\b)/g,(m,h,mi,ap)=>{h=Number(h);if(h<1||h>12)return m;
      return tm(h%12+(ap[0]==='p'?12:0)+(mi?Number(mi)/60:0))});
    s=s.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g,(m,h,mi)=>tm(Number(h)+Number(mi)/60));
    s=s.replace(/\b(noon|midday)\b/g,()=>tm(12)).replace(/\bmidnight\b/g,()=>tm(0));
    s=s.replace(/'s\b/g,'').replace(/'/g,'').replace(/[,;:!?]|\.(?!\d)/g,' ').replace(/\//g,' / ').replace(/-/g,' - ').replace(/\s+/g,' ');
    // people on the Roster
    const PS=[],AMB=[];
    for(const [v,ids] of rwNames()){
      s=s.replace(new RegExp('(?<= )'+rwEsc(v)+'(?= )','g'),()=>{const act=ids.filter(isAct),use=act.length?act:ids;
        if(use.length>1){AMB.push({v,ids:use});return '§x'}PS.push(use[0]);return '§p'+(PS.length-1)});
    }
    const W=(src,t)=>{s=s.replace(new RegExp('(?<= )(?:'+src+')(?= )','g'),t)};
    W('(?:7|seven) days (?:a|per) week|every ?day|each day|daily|all week|all days|any day','ALLD');
    W('no more than|not more than|no more then|at most|at the most|maximum of|maximum|max of|max|up to|upto','ATMOST');
    W('at least|at the least|minimum of|minimum|min of|min|no less than|not less than|no fewer than|not fewer than','ATLEAST');
    W('days straight','days INROW');W('straight days','INROW days');
    W('in a row|consecutive|consecutively|back - to - back|back to back|in succession|running','INROW');
    W('per week|a week|each week|every week|weekly|a wk|per wk|/ week|/ wk','PERWEEK');
    W('week days|weekdays|weekday','WKDAYS');W('week ends|weekends|weekend','WKENDS');
    W('out of|away from|kept off|keep off','NOT');
    W('days off|day off|off days|off day','OFF');
    W('start window|starting window|start times?|window','WINDOW');
    W('az / dz|az - dz|az dz','azdz');W('az (?:and|or) dz','');
    // dispatch desks
    const K=[],dk=k=>{K.push(k);return '§k'};
    W('(?:zenway|zen) (?:morning|am|day) (?:dispatch|desk)(?: desk)?|(?:morning|am) (?:dispatch|desk)(?: desk)?',()=>dk('ZENAM'));
    W('(?:zenway|zen) (?:night|nt|overnight) (?:dispatch|desk)(?: desk)?|(?:night|nt) (?:dispatch|desk)(?: desk)?',()=>dk('ZENNT'));
    W('(?:kelfield|kel) (?:dispatch|desk)(?: desk)?',()=>dk('KEL'));
    // trucks in Units
    const U=[],UB=[],uOf=c=>unitsAll.find(u=>String(u.unit).toLowerCase()===c);
    s=s.replace(/(?<= )(?:straight truck|truck|unit|tractor|trailer|reefer)s? (?:(?:#|no|number|num) ?)?#?([a-z0-9]+)(?= )/g,(m,c)=>{const u=uOf(c);
      if(u){U.push(String(u.unit));return '§u'}UB.push(c);return m});
    s=s.replace(/(?<= )#([a-z0-9]+)(?= )/g,(m,c)=>{const u=uOf(c);if(u){U.push(String(u.unit));return '§u'}return m});
    let tk=s.trim().split(' ').filter(Boolean);
    // names in the order they were written
    const PO=tk.filter(t=>/^§p\d+$/.test(t)).map(t=>PS[Number(t.slice(2))]);tk=tk.map(t=>/^§p\d+$/.test(t)?'§p':t);
    const PW=w=>hk(RW_PEOPLE,w);
    // groups and depots ("night AZ drivers" are people, not the group)
    const G=[];let gp=false;
    {const o=[];for(let i=0;i<tk.length;){let hit=null;
      for(const g of RW_GRP)if(g[0].every((w,j)=>tk[i+j]===w)){hit=g;break}
      if(hit){const [ph,k]=hit,nx=tk[i+ph.length];
        if(hk(RW_SHIFT,ph[0])&&PW(nx)){o.push(tk[i]);i++;continue}
        if(PW(nx))gp=true;
        G.push(k);o.push('§g');i+=ph.length;continue}
      o.push(tk[i]);i++}
     tk=o}
    // days, ranges (Mon to Fri) and "except"
    const D=new Set(),DX=new Set();let dayAny=false,except=false;
    {const o=[];for(let i=0;i<tk.length;i++){const w=tk[i];
      const dayT=t=>hk(RW_DAY,t)||t==='WKDAYS'||t==='WKENDS';
      if(['except','excluding','besides'].includes(w)||(w==='but'&&(dayT(tk[i+1])||(tk[i+1]==='not'&&dayT(tk[i+2]))))){except=true;if(tk[i+1]==='not')i++;o.push('EXCEPT');continue}
      const tg=except?DX:D;
      if(hk(RW_DAY,w)){const a=RW_DAY[w];
        if(['to','through','thru','till','until','-'].includes(tk[i+1])&&hk(RW_DAY,tk[i+2])){const b=RW_DAY[tk[i+2]];for(let d=a;;d=(d+1)%7){tg.add(d);if(d===b)break}i+=2}
        else tg.add(a);
        dayAny=true;o.push('§d');continue}
      if(w==='WKDAYS'){[1,2,3,4,5].forEach(d=>tg.add(d));dayAny=true;o.push('§d');continue}
      if(w==='WKENDS'){[0,6].forEach(d=>tg.add(d));dayAny=true;o.push('§d');continue}
      if(w==='ALLD'){[0,1,2,3,4,5,6].forEach(d=>tg.add(d));dayAny=true;o.push('§d');continue}
      o.push(w)}
     tk=o}
    if(DX.size&&!D.size)[0,1,2,3,4,5,6].forEach(d=>D.add(d));
    DX.forEach(d=>D.delete(d));
    // kinds of people: night AZ drivers, MLD drivers, drivers from MLD, everyone
    const WH=[];
    {const o=[];for(let i=0;i<tk.length;i++){const w=tk[i];
      if(PW(w)){const who={},k=RW_PEOPLE[w];if(k)who.kind=k;
        while(o.length){const b=o[o.length-1];
          if(hk(RW_SHIFT,b)&&!who.shift){who.shift=RW_SHIFT[b];o.pop();continue}
          if(hk(RW_CLS,b)&&!who.cls){who.cls=RW_CLS[b];o.pop();continue}
          const ag=agWord(b);if(ag&&!who.agency){who.agency=ag;o.pop();continue}
          if(['all','the','our','every','any','of'].includes(b)){o.pop();continue}
          break}
        if(['from','at','with','of'].includes(tk[i+1])&&agWord(tk[i+2])&&!who.agency){who.agency=agWord(tk[i+2]);i+=2}
        WH.push(who);o.push('§w');continue}
      o.push(w)}
     tk=o}
    // counts and hours written as numbers
    const N=[];
    tk=tk.map((w,i)=>{if(/^\d{1,2}(\.\d+)?$/.test(w)){N.push({v:Number(w),i});return '§n'}if(hk(RW_NUM,w)&&!(w==='one'&&tk[i-1]==='no')){N.push({v:RW_NUM[w],i});return '§n'}return w});
    const hw=w=>tk.includes(w),any=a=>a.some(hw);
    const neg=any(RW_NEG),only=any(['only','just','exclusively','solely']);
    const atmost=hw('ATMOST'),atleast=hw('ATLEAST'),inrow=hw('INROW'),perweek=hw('PERWEEK');
    const startW=any(['start','starts','starting','begin','begins','beginning']);
    const needs=any(['needs','need','requires','require','wants','want']),takes=any(['takes','take','allows','allow','fits','holds','capacity','cap']);
    const drive=any(['drives','drive','driving','gets','get','uses','use','has','have','assigned','assign','give','given','keeps','keep']);
    const countIsDays=N.some(n=>['day','days'].includes(tk[n.i+1]));
    // hours: written times first, then bare numbers after at / between / from / to / and
    const hours=()=>{if(T.length)return T.slice();const o=[];N.forEach(n=>{if(['at','between','from','to','and','till','until','-','§g'].includes(tk[n.i-1])||tk[n.i-1]==='WINDOW')o.push(bareHour(n.v))});return o};
    const out=list=>{const rules=list.map(cleanRule);if(rules.some(r=>!r))return {err:'This rule does not fit. Check the names, days and numbers.'};
      return {rules,texts:rules.map(ruleText)}};
    if(AMB.length){const a=AMB[0];return {err:`“${a.v.replace(/ - /g,'-')}” could be ${a.ids.map(nameOf).join(' or ')}. Write the full name.`}}
    if(any(['vacation','vacations','holiday','holidays','sick','leave']))return {err:'Time off on set dates is changed in View Schedule: click the person on that day. Rules here apply every week.'};
    if(any(['together','same','pair','paired','partner','apart','separate','separately']))return {err:UNS('Keeping two people together or apart')};
    if(/ (every other|alternat\w*|week (?:1|2|one|two)|w1|w2) /.test(' '+s+' '))return {err:'Week 1 and Week 2 days are set in the Roster (Days per week, W1 / W2).'};
    if(any(['pallet','pallets','skids']))return {err:'Truck size rules (straight trucks with enough pallets) go in the Truck size rules table.'};
    if(any(['overtime','hours','hour','hrs']))return {err:UNS('A limit on hours')};
    if(any(['before','after','earlier','later','latest','earliest'])&&!G.length&&!K.length)return {err:UNS('A start time range for a person')};
    // dispatch desks
    if(K.length){
      const n=N.length?N[0].v:(neg?0:null);
      if(n===null)return {err:'Say how many dispatchers, for example “2 dispatchers on the Kelfield desk”.'};
      if(dayAny&&D.size<7)return {err:UNS('Dispatch desks on some days only')};
      return out([{type:'desks',k:K[0],n}]);
    }
    // a rule for a group: drivers needed, drivers allowed, start window
    const win=hw('WINDOW')||hw('between')||T.length>=2;
    if(G.length&&!PS.length&&(win||((atleast||atmost||needs||takes)&&!countIsDays&&!inrow))){
      const g=G.find(x=>GM[x]);
      if(!g){const d=G[0];return {err:`Which group at ${DEPN[d]}? ${GRPS.filter(x=>x.dep===d).map(x=>x.full).join(' or ')}.`}}
      if(win){const h=hours();
        if(h.length<2)return {err:`Give the earliest and latest start, for example “${GM[g].full} starts between 6 AM and 11 AM”.`};
        if(h[0]>h[1])return {err:'The earliest start comes after the latest one.'};
        return out([{type:'window',g,from:h[0],to:h[1]}]);
      }
      const n=N.length?N[0].v:null;
      if(n===null)return {err:`Say how many drivers, for example “${GM[g].full} needs at least 3 ${AZONLY.has(g)?'AZ':'DZ'} drivers”.`};
      let c=(WH.find(w=>w.cls==='AZ'||w.cls==='DZ')||{}).cls||tk.map(w=>RW_CLS[w]).find(x=>x==='AZ'||x==='DZ');
      if(!c){const st=seatsOf(cfg)[g]||{},cs=CLS2.filter(k=>(st[k]||[]).some(v=>v>0));c=AZONLY.has(g)?'AZ':cs.length===1?cs[0]:null}
      if(!c)return {err:`AZ or DZ drivers? For example “${GM[g].full} needs at least ${n} DZ drivers”.`};
      if(AZONLY.has(g)&&c==='DZ')return {err:`${GM[g].full} only takes AZ drivers.`};
      return out([{type:atmost||(takes&&!atleast&&!needs)?'seatsMax':'seatsMin',g,c,n,days:D.size?[...D]:[0,1,2,3,4,5,6]}]);
    }
    // who the rule is for
    if(gp)return {err:'Rules cannot pick people by the group they work in yet. Write names, or a kind of driver such as “night AZ drivers”.'};
    let who=null;
    if(PS.length){if(WH.some(w=>w.shift||w.cls||w.agency))return {err:'Write names, or a kind of people (like night drivers), not both.'};who={ids:[...new Set(PO)]}}
    else if(WH.length){who=Object.assign({},...WH)}
    else{const w={};for(const t of tk){if(hk(RW_SHIFT,t))w.shift=w.shift||RW_SHIFT[t];else if(hk(RW_CLS,t))w.cls=w.cls||RW_CLS[t];else{const a=agWord(t);if(a)w.agency=w.agency||a}}
      if(Object.keys(w).length)who=w}
    if(!who){
      const V=rwVocab(),un=raw.split(/[^A-Za-zÀ-ɏ'-]+/).find(w=>/^[A-ZÀ-Þ]/.test(w)&&!V.has(rwNorm(w))&&!rwNames().some(([v])=>v===rwNorm(w)));
      return {err:un?`I could not find “${un}” on the Roster. Check the spelling, or write the full name.`:'Say who the rule is for: a name, or a kind of people (night drivers, AZ drivers, everyone from MLD, everyone).'};
    }
    if(inrow){const n=N.length?N[0].v:null;
      if(n===null||n<1||n>6)return {err:'Say how many days in a row, from 1 to 6, for example “at most 3 days in a row”.'};
      return out([{type:'maxConsec',who,n}])}
    if(countIsDays&&(atmost||only||perweek||atleast)){
      if(atleast)return {err:UNS('A smallest number of days')};
      const n=N.find(n=>['day','days'].includes(tk[n.i+1])).v;
      return out([{type:'maxDays',who,n}])}
    // a truck: "drives truck 203", "always gets 203"
    if(!U.length&&drive){const c=tk.find(t=>uOf(t));if(c)U.push(String(uOf(c).unit))}
    if(U.length){
      if(neg)return {err:UNS('Keeping someone off a truck')};
      if(!who.ids||who.ids.length!==1)return {err:'A truck rule is for one driver: write their name.'};
      return out([{type:'truck',who,unit:U[0]}])}
    if(UB.length&&(drive||any(['truck','unit','tractor'])))return {err:`There is no truck ${UB[0].toUpperCase()} in Units.`};
    // a start time
    const h=hours();
    if((startW||T.length)&&dayAny&&D.size<7)return {err:UNS('A start time for some days only')};
    if((startW||T.length)&&!G.length){
      if(neg)return {err:UNS('A start time someone must not have')};
      if(!h.length)return {err:'Give the start time, for example “starts at 7 AM”.'};
      if(h.length>1)return {err:UNS('A start window for one person')};
      return out([{type:'start',who,t:h[0]}])}
    // a group or depot
    if(G.length){
      if(dayAny&&D.size<7)return {err:UNS('A group rule for some days only')};
      const gs=[...new Set(G)];
      if(!neg&&gs.length>1)return {err:'Someone can always work in only one group or depot. Pick one.'};
      return out(gs.map(g=>({type:neg?'notGroup':'group',who,g})))}
    // days
    if(dayAny){
      if(except&&DX.size&&!neg&&!only)return out([{type:'dayOff',who,days:[...DX].sort()}]);
      if(!D.size)return {err:'No days are left after “except”.'};
      const d=[...D].sort();
      if(neg)return out([{type:'dayOff',who,days:d}]);
      if(only)return out([{type:'onlyDays',who,days:d}]);
      return {err:'Say “only” or “never”, for example “works only on Mondays” or “never works Fridays”. Making someone work a set day is not a kind of rule the planner knows yet.'};
    }
    return {err:'I could not tell what the rule is. Try one of the examples.'};
  }
  // several rules, one per line
  function readRules(text){return String(text||'').split(/\n+/).map(l=>l.trim()).filter(Boolean).map(line=>Object.assign({line},readRule(line)))}

  return {cfg,people,units:unitsAll,agOf,daysFor,stdCfg,stdOn,typedAll,crulesOf,crOf,fRulesOf,cleanRule,ruleText,readRule,readRules,
    kenP,kenLock,shP,shLock,activeRules,whoOk,ruleP,seatsEff,winEff,dispEff,pRulesEff,runsEff,defGroup,needType,
    base,snapOf,planDays,trucks};
}

const API={version:'2026-12-17.2',DAYS,DAYF,SH,DEPS,DEPN,DEF_TIMES,DISP_START,ANCHOR,CLSO,GRPS,GM,GPRI,CLS2,AZONLY,gCls,z7,
  DEF_SEATS,DEF_WIN,DSLOTS,DEF_DISP,DEF_RUNS,DEF_PRULES,SH_U,RULE_TYPES,has,ymd,parse,addD,sunOf,fmtT,shOf,dispOf,slotOf,seatsOf,winOf,
  seatTot,runsOf,runN,withRuns,seatsLessRuns,pRulesOf,palOf,inWin,dLic,canDrive,effCls,seatCls,typesOf,altOf,wkIdx,wkType,make};
root.NRVPlanner=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
