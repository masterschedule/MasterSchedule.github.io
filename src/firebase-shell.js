// Fleet link: shows the Burnac fleet app's repair status on the schedule.
// The fleet app keeps one small public record (public/status): flagged unit numbers, their status and open issues.
// Here it is laid over the trucks as they load:
//  - "oos" (out of service in Fleet): the truck counts as out of service on the schedule (active:false), with the reason
//  - "minor": the truck stays usable and carries a caution with the issue
// The schedule's own records never get the fleet status: every save of a truck strips it off first.
// It works both ways: putting a truck in or out of service here changes it in the Fleet app (setService below).
// That needs the fleet team password, once per device; a device already signed in to the Fleet app is not asked.
(function(){
  var MAP={},ok=false,fapp=null,WR=null,PREV={},LSK='nrv_fleet_status';
  // last known status, so a truck stays blocked when the Fleet app cannot be reached
  function lastMap(){try{return JSON.parse(localStorage.getItem(LSK)||'{}')||{}}catch(e){return {}}}
  function keyOf(id,v){return String((v&&v.unit!=null)?v.unit:id)}
  // the truck as the schedule sees it: its own record plus the fleet status
  function overlay(id,v){
    var st=MAP[keyOf(id,v)];if(!st||!v)return v;
    var o=Object.assign({},v,{fleet:{s:st.s,r:st.r||'',since:st.since||''}});
    if(st.s==='oos'){o._fleetOff=true;o._activeRaw=v.active;o.active=false}
    return o;
  }
  // what gets saved: never the fleet layer. If the fleet made the truck read as out of service and the save still
  // says so, keep the schedule's own in-service setting.
  function clean(id,data,raw){
    if(!data||typeof data!=='object')return data;
    var d=Object.assign({},data);delete d.fleet;delete d._fleetOff;delete d._activeRaw;
    var st=MAP[String((d.unit!=null)?d.unit:id)];
    if(st&&st.s==='oos'&&d.active===false&&raw&&raw.active!==false)d.active=raw.active===undefined?true:raw.active;
    return d;
  }
  function wrap(db,subscribe){
    var raw={},subs=[],healed={};
    function redo(){subs.forEach(function(s){if(s.last)try{s.cb(snapOf(s.last))}catch(e){}})}
    // the Fleet app decides for its trucks: the schedule's own setting goes back to in service, so the truck is free
    // here as soon as the Fleet app releases it
    function heal(){if(!ok||!window.NRVFleet.canWrite)return;Object.keys(raw).forEach(function(id){var v=raw[id],st=v&&MAP[keyOf(id,v)];
      if(st&&st.s==='oos'&&v.active===false&&!healed[id]){healed[id]=1;db.collection('units').doc(id).update({active:true}).catch(function(){})}})}
    WR={raw:raw,own:function(id){return raw[id]&&raw[id].active===false?db.collection('units').doc(id).update({active:true}):Promise.resolve()},
      put:function(k,e){MAP=Object.assign({},MAP);if(e)MAP[k]=e;else delete MAP[k];redo()}};
    function snapOf(s){
      var docs=s.docs.map(function(x){var v=x.data();raw[x.id]=v;return {id:x.id,exists:true,metadata:x.metadata,data:function(){return overlay(x.id,v)},get:function(f){var o=overlay(x.id,v);return o?o[f]:undefined}}});
      return {docs:docs,size:docs.length,empty:!docs.length,metadata:s.metadata,docChanges:function(){return s.docChanges?s.docChanges():[]},forEach:function(f){docs.forEach(f)}};
    }
    function unitsColl(c){
      return Object.assign({},c,{
        onSnapshot:function(cb,err){var sub={cb:cb,last:null};subs.push(sub);
          var un=c.onSnapshot(function(s){sub.last=s;cb(snapOf(s));heal()},err);
          return function(){var i=subs.indexOf(sub);if(i>=0)subs.splice(i,1);if(typeof un==='function')un()}},
        doc:function(id){var r=c.doc(id);return Object.assign({},r,{
          set:function(d){return r.set(clean(id,d,raw[id]))},
          update:function(f){return r.update(clean(id,f,raw[id]))}})}
      });
    }
    MAP=lastMap();
    subscribe(function(map){MAP=map||{};ok=true;try{localStorage.setItem(LSK,JSON.stringify(MAP))}catch(e){}redo();heal()});
    return Object.assign({},db,{
      collection:function(n){var c=db.collection(n);return n==='units'?unitsColl(c):c},
      doc:function(p){var r=db.doc(p),a=String(p).split('/');if(a[0]!=='units')return r;var id=a[1];
        return Object.assign({},r,{set:function(d){return r.set(clean(id,d,raw[id]))},update:function(f){return r.update(clean(id,f,raw[id]))}})}
    });
  }
  // live source: the fleet app's Firebase project. Reading the status needs no sign-in; changing a truck does.
  var FLEET_CFG={apiKey:"AIzaSyAKiUbBMinxWNXFcYXVD1vxURPAzs-oWNw",authDomain:"burnac-fleet.firebaseapp.com",projectId:"burnac-fleet",storageBucket:"burnac-fleet.firebasestorage.app",messagingSenderId:"110113706857",appId:"1:110113706857:web:97f6ba16c21ab4c91223f8"};
  function source(cb){try{fapp=firebase.initializeApp(FLEET_CFG,'fleet');fapp.firestore().doc('public/status').onSnapshot(function(s){cb(s.exists?((s.data()||{}).units||{}):{})},function(){})}catch(e){}}

  /* ---------- from the schedule to the Fleet app ---------- */
  var TEAM='team@burnac-fleet.app';
  function h(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function say(t){try{toast(t)}catch(e){}}
  // a small question box; act returns a promise: resolved = close, rejected = show why and stay open
  function ask(body,okText,act){return new Promise(function(done){
    var d=document.createElement('dialog');d.className='fltd';
    d.innerHTML='<form>'+body+'<p class="bad" aria-live="polite"></p><div class="row"><button type="button" class="btn">Cancel</button><button type="submit" class="btn p">'+h(okText)+'</button></div></form>';
    document.body.appendChild(d);var res=false,b=d.querySelectorAll('button');
    b[0].onclick=function(){d.close()};d.addEventListener('close',function(e){e.stopPropagation();d.remove();done(res)});
    d.querySelector('form').addEventListener('submit',function(e){e.preventDefault();e.stopPropagation();b[1].disabled=true;
      Promise.resolve(act?act(d):0).then(function(){res=true;d.close()},function(m){b[1].disabled=false;d.querySelector('.bad').textContent=m})});
    d.showModal()})}
  function user(){return new Promise(function(r){var un=fapp.auth().onAuthStateChanged(function(u){setTimeout(function(){un()},0);r(u)},function(){r(null)})})}
  function signIn(){return user().then(function(u){if(u)return true;
    return ask('<h2>Fleet password</h2><p>This also changes the truck in the Fleet app. Enter the fleet team password once on this device.</p><input type="password" autocomplete="current-password" aria-label="Fleet team password" required>','Continue',function(d){
      return fapp.auth().signInWithEmailAndPassword(TEAM,d.querySelector('input').value).catch(function(e){var c=(e&&e.code)||'';
        throw /credential|password/.test(c)?'Wrong password.':/too-many/.test(c)?'Too many tries. Wait a few minutes and try again.':/network/.test(c)?'No internet connection.':'Could not sign in ('+c+').'})})})}
  function openIss(u){if(Array.isArray(u.issueList))return u.issueList.filter(function(i){return i&&i.status!=='Completed'});return u.issues?[{text:String(u.issues),start:''}]:[]}
  // on = in service. Gives 'own' when the Fleet app has no part in it (the schedule saves its own setting), 'done' or 'no'.
  // the day a truck goes out of service is kept with it in the Fleet app; an Undo within 10 minutes brings the old day back
  var BACK={};
  function dayOf(){var d=new Date();return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2)}
  function setService(id,on){
    var st=MAP[String(id)],out=!!(st&&st.s==='oos'),v=WR&&WR.raw[id],k=v?keyOf(id,v):String(id);
    if(!fapp||!WR||(on&&!out))return Promise.resolve('own');
    if(!on&&out)return Promise.resolve('done');
    var fs=fapp.firestore(),ref=fs.doc('units/'+k),pub=fs.doc('public/status');
    function run(again){return signIn().then(function(yes){if(!yes)return 'no';
      return ref.get({source:'server'}).then(function(s){var u=s.exists&&s.data();
        if(!u||!/tractor|straight/i.test(u.type||''))return 'own';
        var iss=openIss(u).map(function(i){return i.text}).filter(Boolean);
        var go=on&&iss.length&&!PREV[k]?ask('<h2>Put '+h(k)+' back in service?</h2><p>The Fleet app still has '+(iss.length===1?'an open issue':iss.length+' open issues')+' on it:</p><ul>'+iss.map(function(t){return '<li>'+h(t)+'</li>'}).join('')+'</ul><p>The truck can be used again and shows as Minor. The issues stay open in the Fleet app until they are marked Fixed.</p>','Put back in service'):Promise.resolve(true);
        return go.then(function(y){if(!y)return 'no';var ent=null,prev='';
          return fs.runTransaction(function(t){return Promise.all([t.get(ref),t.get(pub)]).then(function(a){
            var u=a[0].data(),L=openIss(u),m=Object.assign({},(a[1].exists&&a[1].data().units)||{});prev=u.flag||'N/A';
            var flag=on?(PREV[k]&&PREV[k]!=='Flagged - Out of Service'?PREV[k]:L.length?'Flagged - Minor':'N/A'):'Flagged - Out of Service';
            if(flag==='Flagged - Minor'&&!L.length)flag='N/A';
            ent=!on||(flag==='Flagged - Minor')?{s:on?'minor':'oos',r:L.map(function(i){return i.text}).filter(Boolean).join('; '),since:L.map(function(i){return i.start}).filter(Boolean).sort()[0]||''}:null;
            if(ent)m[k]=ent;else delete m[k];var now=new Date().toISOString();
            var b=BACK[k],since=on?'':prev==='Flagged - Out of Service'?(u.outSince||''):(b&&Date.now()-b.t<600000&&b.d)||dayOf();
            if(on)BACK[k]={d:u.outSince||'',t:Date.now()};
            t.update(ref,{flag:flag,outSince:since,updatedAt:now,updatedByName:(window.NRVFleet.who||'Schedule')+' (schedule)'});
            t.set(pub,{units:m,updatedAt:now})})
          }).then(function(){if(on)delete PREV[k];else PREV[k]=prev;return WR.own(id).catch(function(){})}).then(function(){WR.put(k,ent);return 'done'})})})
    }).catch(function(e){var c=String((e&&e.code)||'');
      if(!again&&/permission|unauth|token|user-/.test(c))return fapp.auth().signOut().then(function(){return run(true)});
      say('Not changed: the Fleet app could not be updated ('+(c||'no connection')+'). Try again.');return 'no'})}
    return run(false)}
  window.NRVFleet={wrap:wrap,overlay:overlay,source:source,setMap:function(m){MAP=m||{}},status:function(){return ok},setService:setService,canWrite:false,who:''};
})();
// Auto update: when a new version of this page is put live, an open copy reloads itself,
// so an old copy left open on a computer or phone never misses the Fleet link.
// It checks every 2 minutes and when the tab is shown again, and reloads only when nothing is being typed
// and no form is open, so no unsaved work is lost.
// tools/build.js gives every build an id, kept in this page (meta "build") and in version.txt. Only a different id
// counts as a new version. Never compare file dates or etags: GitHub's servers give different ones for the same file,
// which made open pages reload again and again (Dec 22 2026).
(function(){
  var KEY='nrv_au',WAIT=15*60000,m=document.querySelector('meta[name="build"]'),own=m&&m.content,newer='',busy=false;
  if(!own)return;
  function idle(){var a=document.activeElement,t=a&&a.tagName;
    return !document.querySelector('dialog[open],.dragging')&&!(t==='INPUT'||t==='TEXTAREA'||t==='SELECT'||(a&&a.isContentEditable))}
  function check(){if(busy)return;busy=true;
    fetch(location.pathname+'version.txt?au='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.text():''}).then(function(t){
      t=t.trim();if(/^[0-9a-f]{12}$/.test(t))newer=t===own?'':t;
    }).catch(function(){}).then(function(){busy=false;tryReload()})}
  // one reload for each new version. If the server still hands out the old page, wait 15 minutes before trying again.
  function tryReload(){if(!newer||!idle())return;
    try{var l=JSON.parse(sessionStorage.getItem(KEY)||'{}');if(l.v===newer&&Date.now()-l.t<WAIT)return;
      sessionStorage.setItem(KEY,JSON.stringify({v:newer,t:Date.now()}))}catch(e){return}
    location.reload()}
  check();setInterval(check,120000);setInterval(tryReload,5000);
  document.addEventListener('visibilitychange',function(){if(!document.hidden)check()});
})();

// Master Schedule on GitHub Pages: data lives in Firebase (Cloud Firestore), shared live with everyone signed in.
// This file gives the schedule app the same small database interface it used inside Claude, plus:
//  - sign-in with an emailed link (each person uses their own email address)
//  - every saved record is stamped with who saved it and when (_by, _name, _at)
//  - every change is added to the change log (collection "log"), shown in History
//  - Access lists (admins, editors, viewers, email domains) kept in access/main, edited by admins
// Security rules (firestore.rules) enforce all of this on Google's side, not just in this page.
(function(){
  var CFG={apiKey:"AIzaSyA9MT0u3U6kYrqoIxABf1ZBZwfdyLvw7oY",authDomain:"master-schedule-98b9c.firebaseapp.com",projectId:"master-schedule-98b9c",storageBucket:"master-schedule-98b9c.firebasestorage.app",messagingSenderId:"64313005187",appId:"1:64313005187:web:10a1f39d77a2ed5c2677b6"};
  var EMKEY='nrv-signin-email';
  firebase.initializeApp(CFG);
  var auth=firebase.auth(),fs=firebase.firestore(),FV=firebase.firestore.FieldValue;
  fs.settings({ignoreUndefinedProperties:true,merge:true});

  var me=null,myEmail='',role='',acc=null,bulk=0,resolveDb,started=false;
  var dbReady=new Promise(function(r){resolveDb=r});
  var cache={};
  var clone=function(x){return x==null?null:JSON.parse(JSON.stringify(x))};
  var strip=function(o){if(!o)return null;var x=clone(o);delete x._by;delete x._name;delete x._at;return x};
  var fixErr=function(e){var n=new Error((e&&e.message)||String(e));n.code=String((e&&e.code)||'').replace(/-/g,'_');throw n};
  var stampOf=function(){return {_by:myEmail,_name:(me&&me.displayName)||'',_at:FV.serverTimestamp()}};
  var logEntry=function(col,id,op,before,after){return {at:FV.serverTimestamp(),by:myEmail,name:(me&&me.displayName)||'',col:col,id:id,op:op,before:strip(before),after:strip(after)}};

  // one save = the record (stamped) + its change-log entry, written together
  function write(col,id,op,data){
    var ref=fs.collection(col).doc(id),key=col+'/'+id,before=cache[key]||null,after=null,b=fs.batch();
    if(op==='set'){after=clone(data);var d=Object.assign({},data,stampOf());delete d.id;b.set(ref,d)}
    else if(op==='update'){after=Object.assign({},clone(before)||{},clone(data));b.update(ref,Object.assign({},data,stampOf()))}
    else b.delete(ref);
    // automatic backups (config/bk_…, their text in bkd_…): one short History line, never the whole backup a second time
    var bk=col==='config'&&/^bkd?_/.test(id);
    if(bk){if(op==='set'&&id.indexOf('bk_')===0)b.set(fs.collection('log').doc(),logEntry('backup','auto','save',null,{why:data.why||'',counts:data.counts||null}));
      return b.commit().then(function(){delete cache[key]},fixErr)}
    // locked days: History only needs the date, not the copy of the day
    var lk=col==='config'&&id.indexOf('lock_')===0;
    if(col==='config'&&id.indexOf('tu_')===0){}// the planner's truck picks of a week: no History line
    else if(lk)b.set(fs.collection('log').doc(),logEntry('lock',id.slice(5),op,null,null));
    else if(!bulk)b.set(fs.collection('log').doc(),logEntry(col,id,op==='delete'?'delete':(before?'change':'add'),before,after));
    return b.commit().then(function(){if(op==='delete')delete cache[key];else cache[key]=after},fixErr);
  }
  var remember=function(col,s){s.docChanges().forEach(function(c){var k=col+'/'+c.doc.id;if(c.type==='removed')delete cache[k];else cache[k]=c.doc.data()});return s};
  // The app waits for a snapshot that came from the server. When the server only confirms what the browser
  // already held, Firestore sends that confirmation as a metadata-only event, so listen for those too and
  // pass one on only when it turns "from cache" into "from the server" (otherwise the page stayed "Still loading").
  function watchQ(q,col,cb,err){
    var wasCache=true,first=true;
    return q.onSnapshot({includeMetadataChanges:true},function(s){
      var fromCache=s.metadata.fromCache,changed=s.docChanges().length>0;
      if(first||changed||(wasCache&&!fromCache)){first=false;wasCache=fromCache;cb(remember(col,s))}
    },err);
  }
  function coll(col){
    var c=fs.collection(col);
    return {
      doc:function(id){return {set:function(d){return write(col,id,'set',d)},update:function(f){return write(col,id,'update',f)},delete:function(){return write(col,id,'delete')},get:function(o){return c.doc(id).get(o).then(function(d){return d},fixErr)}}},
      where:function(f,op,v){return {get:function(o){return c.where(f,op,v).get(o).then(function(s){return s},fixErr)},onSnapshot:function(cb,err){return watchQ(c.where(f,op,v),col,cb,err)}}},
      get:function(o){return c.get(o).then(function(s){s.docs.forEach(function(d){cache[col+'/'+d.id]=d.data()});return s},fixErr)},
      onSnapshot:function(cb,err){return watchQ(c,col,cb,err)}
    };
  }
  var db={collection:coll,doc:function(p){var a=p.split('/'),col=a[0],id=a[1],r=fs.doc(p);return {
    set:function(d){return write(col,id,'set',d)},update:function(f){return write(col,id,'update',f)},delete:function(){return write(col,id,'delete')},get:function(o){return r.get(o).then(function(d){return d},fixErr)},
    onSnapshot:function(cb,err){return r.onSnapshot(function(s){if(s.exists)cache[p]=s.data();else delete cache[p];cb(s)},err)}
  }}};
  // Print PDF and Export Backup: files go straight to the Downloads folder
  var downloads={save:function(x){var a=document.createElement('a'),u=URL.createObjectURL(x.data);a.href=u;a.download=x.filename||'download';document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u)},60000);return Promise.resolve({status:'saved'})}};
  window.claude={use:function(n){return n==='db'?dbReady:n==='downloads'?Promise.resolve(downloads):Promise.resolve(null)}};

  /* ---------- small UI helpers ---------- */
  var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
  var css=document.createElement('style');
  css.textContent=
   '#fbgate{position:fixed;inset:0;z-index:10000;background:var(--bg,#f4f5f7);color:var(--ink,#1e2731);display:flex;align-items:center;justify-content:center;padding:20px;font-family:inherit}'+
   '#fbgate .box{width:min(440px,100%);background:var(--card,#fff);border:1px solid var(--line,#dbe0e6);border-radius:14px;padding:26px 26px 22px;box-shadow:0 10px 30px rgba(0,0,0,.12)}'+
   '#fbgate h1{margin:0 0 4px;font-size:24px}#fbgate p{margin:10px 0;line-height:1.45;color:var(--mut,#5d6873)}#fbgate p.ok{color:#1f7a3a}#fbgate p.bad{color:#c0392b}'+
   '#fbgate input{width:100%;box-sizing:border-box;min-height:44px;font:inherit;padding:0 12px;border:1.5px solid var(--line,#ccc);border-radius:9px;background:transparent;color:inherit;margin:6px 0 12px}'+
   '#fbgate .row{display:flex;gap:8px;flex-wrap:wrap}#fbgate button{min-height:44px;padding:0 16px;border-radius:9px;font:inherit;font-weight:600;cursor:pointer;border:1.5px solid var(--ink,#1e2731);background:transparent;color:inherit}'+
   '#fbgate button.p{background:var(--ink,#1e2731);color:var(--card,#fff)}'+
   '#fbbar{position:fixed;left:10px;bottom:10px;z-index:9000;display:flex;gap:6px;align-items:center;flex-wrap:wrap;font:600 12.5px/1.2 system-ui,sans-serif;background:var(--card,#fff);color:var(--ink,#1e2731);border:1px solid var(--line,#dbe0e6);border-radius:999px;padding:4px 6px 4px 12px;box-shadow:0 2px 10px rgba(0,0,0,.12)}'+
   '#fbbar button{font:inherit;border:1px solid var(--line,#ccc);background:transparent;color:inherit;border-radius:999px;padding:5px 10px;cursor:pointer}#fbbar .who{color:var(--mut,#5d6873);font-weight:600}'+
   '#fbpanel{position:fixed;inset:0;z-index:9500;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;padding:16px}'+
   '#fbpanel .box{width:min(900px,100%);max-height:90vh;display:flex;flex-direction:column;background:var(--card,#fff);color:var(--ink,#1e2731);border-radius:14px;border:1px solid var(--line,#dbe0e6);overflow:hidden}'+
   '#fbpanel .hd{display:flex;gap:10px;align-items:center;padding:14px 18px;border-bottom:1px solid var(--line,#dbe0e6);flex-wrap:wrap}#fbpanel .hd h2{margin:0;font-size:20px;flex:1}'+
   '#fbpanel .bd{overflow:auto;padding:12px 18px 18px}#fbpanel select,#fbpanel input,#fbpanel textarea{font:inherit;color:inherit;background:transparent;border:1.5px solid var(--line,#ccc);border-radius:8px;padding:6px 8px}'+
   '#fbpanel button{font:inherit;font-weight:600;border:1.5px solid var(--ink,#1e2731);background:transparent;color:inherit;border-radius:9px;padding:7px 14px;cursor:pointer}#fbpanel button.p{background:var(--ink,#1e2731);color:var(--card,#fff)}'+
   '#fbpanel table{border-collapse:collapse;width:100%;font-size:14px}#fbpanel td,#fbpanel th{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line,#dbe0e6);vertical-align:top}#fbpanel th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut,#5d6873)}'+
   '#fbpanel td.t{white-space:nowrap;color:var(--mut,#5d6873)}#fbpanel td.w{white-space:nowrap;font-weight:600}#fbpanel .hint{color:var(--mut,#5d6873);font-size:13px;margin:6px 0 12px}'+
   '#fbpanel .acc{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px}#fbpanel .acc label{display:flex;flex-direction:column;gap:4px;font-weight:600}#fbpanel textarea{min-height:150px;resize:vertical;font-size:13.5px}'+
  // phones: who is signed in becomes a slim strip at the top of the page, and History opens as a sheet from the bottom
  '@media (max-width:640px){body:has(#fbbar){padding-top:40px}'+
  '#fbbar{position:absolute;top:0;left:0;right:0;bottom:auto;z-index:30;flex-wrap:nowrap;gap:6px;height:40px;padding:0 10px 0 12px;border:0;border-bottom:1px solid var(--line,#dbe0e6);border-radius:0;box-shadow:none;background:var(--sea,var(--card,#fff));font-size:12px}'+
  '#fbbar .who{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#fbbar button{flex:none;padding:5px 10px}'+
  '#fbpanel{padding:0;align-items:flex-end}#fbpanel .box{width:100%;max-height:94dvh;border-radius:14px 14px 0 0;border-width:1px 0 0}'+
  '#fbpanel .hd{padding:12px 14px}#fbpanel .bd{padding:10px 14px 16px}#fbpanel table{font-size:13px}#fbpanel td,#fbpanel th{padding:6px 5px}#fbpanel td.t,#fbpanel td.w{white-space:normal}'+
  '#fbpanel select,#fbpanel input{font-size:16px;max-width:100%}#fbpanel .acc{grid-template-columns:1fr}}';
  document.head.appendChild(css);

  var gate=null;
  function show(state,info){
    if(!document.body){document.addEventListener('DOMContentLoaded',function(){show(state,info)});return}
    if(!gate){gate=document.createElement('div');gate.id='fbgate';document.body.appendChild(gate)}
    gate.hidden=false;info=info||{};
    var h='<div class="box"><h1>Master Schedule</h1>';
    if(state==='loading')h+='<p>Checking your sign-in…</p>';
    else if(state==='email')h+='<p>Sign in with your work email. We email you a link: open it on this computer to sign in. No password needed.</p>'+
      '<form id="fbf"><input id="fbe" type="email" required autocomplete="email" placeholder="you@company.com" value="'+esc(localStorage.getItem(EMKEY)||'')+'"><div class="row"><button class="p" type="submit">Email me a sign-in link</button></div></form>'+(info.msg?'<p class="bad">'+esc(info.msg)+'</p>':'');
    else if(state==='sent')h+='<p class="ok">Sign-in link sent to <b>'+esc(info.email)+'</b>.</p><p>Open that email on this computer and click the link. It may take a minute to arrive; check Junk if you do not see it. You can close this tab.</p><div class="row"><button type="button" data-a="again">Use a different email</button></div>';
    else if(state==='confirm')h+='<p>To finish signing in, type the email address the link was sent to.</p><form id="fbc"><input id="fbe" type="email" required autocomplete="email" placeholder="you@company.com"><div class="row"><button class="p" type="submit">Sign in</button></div></form>'+(info.msg?'<p class="bad">'+esc(info.msg)+'</p>':'');
    else if(state==='noaccess')h+='<p>You are signed in as <b>'+esc(info.email)+'</b>, but this email has not been given access to the schedule yet.</p><p>Ask the schedule admin to add your email under <b>Access</b>, then reload this page.</p><div class="row"><button type="button" data-a="reload">Reload</button><button type="button" data-a="out">Sign out</button></div>';
    else h+='<p class="bad">'+esc(info.msg||'Something went wrong.')+'</p><div class="row"><button type="button" data-a="reload">Try again</button><button type="button" data-a="out">Sign out</button></div>';
    gate.innerHTML=h+'</div>';
    var f=gate.querySelector('#fbf');
    if(f)f.addEventListener('submit',function(e){e.preventDefault();var em=gate.querySelector('#fbe').value.trim().toLowerCase();if(!em)return;
      var btn=f.querySelector('button');btn.disabled=true;btn.textContent='Sending…';
      auth.sendSignInLinkToEmail(em,{url:location.origin+location.pathname,handleCodeInApp:true}).then(function(){localStorage.setItem(EMKEY,em);show('sent',{email:em})},
        function(err){show('email',{msg:'Could not send the link ('+((err&&err.code)||'error')+'). Check the address and try again.'})})});
    var c=gate.querySelector('#fbc');
    if(c)c.addEventListener('submit',function(e){e.preventDefault();finishLink(gate.querySelector('#fbe').value.trim().toLowerCase())});
    gate.querySelectorAll('[data-a]').forEach(function(b){b.addEventListener('click',function(){var a=b.dataset.a;
      if(a==='again')show('email');else if(a==='reload')location.reload();else if(a==='out')auth.signOut().then(function(){location.reload()})})});
    var inp=gate.querySelector('#fbe');if(inp)setTimeout(function(){inp.focus()},50);
  }
  function finishLink(em){
    show('loading');
    return auth.signInWithEmailLink(em,location.href).then(function(){
      localStorage.setItem(EMKEY,em);
      history.replaceState(null,'',location.pathname+location.hash);
      listen();
    },function(err){
      var c=(err&&err.code)||'';
      if(c==='auth/invalid-email')show('confirm',{msg:'That is not the email the link was sent to.'});
      else if(c==='auth/invalid-action-code'||c==='auth/expired-action-code'){history.replaceState(null,'',location.pathname+location.hash);show('email',{msg:'That sign-in link has expired or was already used. Send a new one.'})}
      else show('error',{msg:'Could not sign in ('+c+').'});
    });
  }
  function listen(){if(started)return;started=true;auth.onAuthStateChanged(onUser)}

  function onUser(u){
    if(!u){me=null;show('email');return}
    me=u;myEmail=(u.email||'').toLowerCase();
    var L=function(k){return ((acc&&acc[k])||[]).map(function(x){return String(x).toLowerCase()})};
    fs.doc('access/main').get().then(function(d){
      acc=d.exists?d.data():null;
      if(acc)cache['access/main']=acc;
      // The three admins are named only in firestore.rules, never in this public page. Only they can read the
      // access lists without being on them, so an admin who is not yet listed adds themself to "admins" here
      // (the rules refuse this for anyone else).
      if(!acc){var first={admins:[myEmail],editors:[],viewers:[]};return write('access','main','set',first).then(function(){acc=first},function(){})}
      if(L('admins').indexOf(myEmail)<0&&L('editors').indexOf(myEmail)<0&&L('viewers').indexOf(myEmail)<0){
        var next=Object.assign({},acc,{admins:L('admins').concat([myEmail])});
        return write('access','main','set',next).then(function(){acc=next},function(){acc=null});
      }
    }).then(function(){
      if(!acc){show('noaccess',{email:myEmail});return}
      role=L('admins').indexOf(myEmail)>=0?'admin':L('editors').indexOf(myEmail)>=0?'editor':'viewer';
      if(gate)gate.hidden=true;
      try{if(role==='viewer'&&window.__nrv)window.__nrv.S.canWrite=false}catch(e){}
      wrapRestore();
      bar();
      mountAcc();
      if(window.NRVFleet){window.NRVFleet.canWrite=role!=='viewer';window.NRVFleet.who=me.displayName||myEmail.split('@')[0]}
      resolveDb(window.NRVFleet?window.NRVFleet.wrap(db,window.NRVFleet.source):db);
    }).catch(function(err){
      var c=(err&&err.code)||'';
      if(c==='permission-denied'||c==='permission_denied')show('noaccess',{email:myEmail});
      else show('error',{msg:'Could not reach the schedule database ('+(c||err)+'). Check your connection and try again.'});
    });
  }

  // a whole backup restore is one History entry, not hundreds
  function wrapRestore(){
    try{
      var A=window.__nrv;if(!A)return;
      var orig=A.getRestore();if(typeof orig!=='function'||orig.__fb)return;
      var w=function(b){bulk++;var n={people:Object.keys(b.people||{}).length,units:Object.keys(b.units||{}).length,weeks:Object.keys(b.weeks||{}).length,changes:Object.keys(b.changes||{}).length,from:b.exported||''};
        return Promise.resolve(orig(b)).then(function(r){bulk--;return fs.collection('log').add(logEntry('backup','restore','restore',null,n)).then(function(){return r},function(){return r})},function(e){bulk--;throw e})};
      w.__fb=1;A.setRestore(w);
    }catch(e){}
  }

  function bar(){
    var b=document.getElementById('fbbar');if(!b){b=document.createElement('div');b.id='fbbar';document.body.appendChild(b)}
    b.innerHTML='<span class="who" title="Signed in as '+esc(myEmail)+'">'+esc(myEmail)+' · '+(role==='admin'?'Admin':role==='editor'?'Editor':'View only')+'</span>'+
      '<button type="button" data-b="hist" title="Who changed what, and when">History</button>'+
      '<button type="button" data-b="out" title="Sign out of the Master Schedule on this computer">Sign out</button>';
    b.querySelectorAll('[data-b]').forEach(function(x){x.addEventListener('click',function(){var a=x.dataset.b;
      if(a==='hist')history_();else if(a==='out')auth.signOut().then(function(){location.reload()})})});
  }

  function panel(title,head,body){
    closePanel();var p=document.createElement('div');p.id='fbpanel';
    p.innerHTML='<div class="box" role="dialog" aria-label="'+esc(title)+'"><div class="hd"><h2>'+esc(title)+'</h2>'+head+'<button type="button" data-x="1">Close</button></div><div class="bd">'+body+'</div></div>';
    p.addEventListener('click',function(e){if(e.target===p||e.target.closest('[data-x]'))closePanel()});
    document.body.appendChild(p);return p;
  }
  function closePanel(){var p=document.getElementById('fbpanel');if(p)p.remove()}
  document.addEventListener('keydown',function(e){if(e.key==='Escape')closePanel()});

  /* ---------- History ---------- */
  // the app's names, handed over by the build (window.__nrv); undefined until the app script has run
  var gv=function(n){var a=window.__nrv;try{return a?a[n]:undefined}catch(e){return undefined}};
  function personName(pid){var Sx=gv('S');var p=Sx&&Sx.people&&Sx.people.find(function(x){return x.id===pid});return p?p.name:pid}
  function hour(t){var f=gv('fmtT');return typeof f==='function'?f(t):String(t)}
  function grp(g){var G=gv('GM');return G&&G[g]?G[g].full:g}
  function dayOf(w,d){var x=new Date(w+'T12:00:00');x.setDate(x.getDate()+Number(d));return x.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'})}
  var LBL={name:'name',days:'days per week',alt:'days (week 1 / week 2)',start:'start time',shift:'shift',unit:'truck',unit2:'backup truck',workFor:'main depot',workFor2:'secondary depot',off:'days off',agency:'agency',cls:'licence',dcls:'licence (driving)',active:'status',note:'note',depot:'truck parks at',kind:'role',az:'can drive AZ',type:'type',pallets:'pallets',
    runs:'special runs',seats:'drivers needed',win:'start time windows',agMail:'agency emails',disp:'dispatch desks',xrules:'added rules',crules:'planner rules',prules:'truck size rules',stdOff:'standing rules switched off',stdEdit:'standing rule wording',agencies:'agency list',frules:'added planner rules',svc:'service dates',hos:'hours and rest limits',hol:'holidays'};
  var DN=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  function val(k,v){if(k==='active')return v===false?'inactive':'active';if(v==null||v==='')return '–';if(k==='svc'&&Array.isArray(v))return v.length?v.map(function(x){return x.from+(x.to!==x.from?' to '+x.to:'')+(x.note?' ('+x.note+')':'')}).join(', '):'none';if(k==='off'&&Array.isArray(v))return v.length?v.map(function(i){return DN[i]||i}).join(', '):'none';if(k==='start'&&typeof v==='number')return hour(v);
    if(Array.isArray(v))return v.join(' / ');if(typeof v==='boolean')return v?'yes':'no';if(typeof v==='object')return '…';return String(v)}
  function stab(v){return JSON.stringify(v,function(_,o){return o&&typeof o==='object'&&!Array.isArray(o)?Object.keys(o).sort().reduce(function(r,q){r[q]=o[q];return r},{}):o})}
  function same(x,y){return stab(x)===stab(y)}
  function diff(a,b,keysOnly){a=a||{};b=b||{};var ks={};Object.keys(a).concat(Object.keys(b)).forEach(function(k){if(k.charAt(0)!=='_'&&k!=='id'&&k!=='set0')ks[k]=1});
    // compare values with their fields in a fixed order: Firestore can hand back the same Settings in another order
    return Object.keys(ks).filter(function(k){return !same(a[k],b[k])&&!(k==='active'&&(a[k]===false)===(b[k]===false))}).map(function(k){return keysOnly?(LBL[k]||k):(LBL[k]||k)+' '+val(k,a[k])+' → '+val(k,b[k])})}
  function cell(o){if(!o)return 'back to the plan';var s=o.st;
    if(s==='W'){var t=o.role==='dispatch'?'dispatching'+(o.dep?' at '+o.dep:''):'working';if(o.t!=null&&o.t!=='')t+=' from '+hour(o.t);if(o.grp)t+=', '+grp(o.grp);if(o.u)t+=', truck '+o.u;if(o.run)t+=', special run';if(o.note)t+=' ('+o.note+')';return t}
    if(s==='O')return 'off';if(s==='S')return 'sick'+(o.cover?', covered by '+personName(o.cover):'');if(s==='V')return 'on vacation';return s||'changed'}
  // added planner rules (Settings, Planner form): the rules added or removed, in the planner's own words
  function ruleDiff(b,a){
    var A=(b&&Array.isArray(b.frules))?b.frules:[],B=(a&&Array.isArray(a.frules))?a.frules:[];
    if(same(A,B)||!window.NRVPlanner)return null;
    var col=function(c){return Object.keys(cache).filter(function(k){return k.indexOf(c+'/')===0}).map(function(k){var x=Object.assign({},cache[k]);x.id=k.slice(c.length+1);if(c==='units')x.unit=String(x.unit==null?x.id:x.unit);return x})};
    var X=window.NRVPlanner.make({people:col('people'),units:col('units'),cfg:{}}),key=function(x){return (x&&x.id)||JSON.stringify(x)};
    var ka=A.map(key),kb=B.map(key),out=[];
    B.forEach(function(x){if(ka.indexOf(key(x))<0)out.push('Added planner rule: '+(X.ruleText(x)||'(a rule)'))});
    A.forEach(function(x){if(kb.indexOf(key(x))<0)out.push('Removed planner rule: '+(X.ruleText(x)||'(a rule)'))});
    return out.length?out:['Planner rules changed'];
  }
  // holidays (Calendar): the days marked, changed or removed
  function holDiff(b,a){
    var A=(b&&Array.isArray(b.hol))?b.hol:[],B=(a&&Array.isArray(a.hol))?a.hol:[];if(same(A,B))return null;
    var t=function(x){return new Date(x.date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})+(x.name?' ('+x.name+')':'')+', '+(x.type==='closed'?'closed':'short-staffed')},
      f=function(L,x){return L.filter(function(y){return y.date===x.date})[0]},out=[];
    B.forEach(function(x){var o=f(A,x);if(!o)out.push('Holiday added: '+t(x));else if(!same(o,x))out.push('Holiday changed: '+t(x))});
    A.forEach(function(x){if(!f(B,x))out.push('Holiday removed: '+t(x))});
    return out.length?out:null;
  }
  function describe(e){
    var a=e.after,b=e.before,id=e.id||'';
    if(e.col==='ov'){var p=id.split('_');return personName(p[1])+', '+dayOf(p[0],p[2])+': '+(e.op==='delete'?'back to the plan':cell(a))}
    if(e.col==='people'){var n=(a&&a.name)||(b&&b.name)||id;if(e.op==='delete')return 'Removed '+n+' from the roster';if(e.op==='add')return 'Added '+n+' to the roster';var d=diff(b,a);return n+': '+(d.length?d.join('; '):'saved')}
    if(e.col==='units'){if(e.op==='delete')return 'Removed truck '+id;if(e.op==='add')return 'Added truck '+id;var d2=diff(b,a);return 'Truck '+id+': '+(d2.length?d2.join('; '):'saved')}
    if(e.col==='wk'){var wl=new Date(id+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});return e.op==='delete'?'Removed the created week of '+wl:e.op==='add'?'Created the schedule for the week of '+wl:a&&a.upd&&a.updated!==(b&&b.updated)?'Updated part of the week of '+wl+': '+a.upd:'Changed the created week of '+wl}
    // time off in the Calendar tab: config docs "cal_…"
    if(e.col==='config'&&id.indexOf('cal_')===0){var CT={V:'Vacation',S:'Sick',R:'Requested off'},x=a||b||{},nm=x.name||personName(x.pid),
      dt=function(s){return new Date(s+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'})},
      sp=function(y){return y&&y.from?(CT[y.type]||'Time off')+' '+(y.from===y.to?dt(y.from):dt(y.from)+' – '+dt(y.to)):''};
      return 'Calendar: '+nm+', '+(e.op==='delete'?'removed '+sp(b):e.op==='add'?sp(a):sp(b)+' → '+sp(a))+(a&&a.note?' ('+a.note+')':'')}
    if(e.col==='config'){var fr=ruleDiff(b,a),hd=holDiff(b,a),d3=diff(b,a,true).filter(function(k){return !(fr&&k===LBL.frules)&&!(hd&&k===LBL.hol)}),out3=(fr||[]).concat(hd||[]);
      if(d3.length||!out3.length)out3=out3.concat('Settings: '+(d3.length?d3.join(', ')+' changed':'saved'));return out3.join('; ')}
    if(e.col==='lock')return (e.op==='delete'?'Unlocked ':'Locked ')+new Date(id+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric',year:'numeric'});
    if(e.col==='access'){var out=[],RL={admins:'admin',editors:'can edit',viewers:'view only'},rl=function(o,v){var r='';['admins','editors','viewers'].forEach(function(k){if(((o&&o[k])||[]).indexOf(v)>=0)r=r||RL[k]});return r};
      var all={};['admins','editors','viewers'].forEach(function(k){((b&&b[k])||[]).concat((a&&a[k])||[]).forEach(function(v){all[v]=1})});
      Object.keys(all).forEach(function(v){var x=rl(b,v),y=rl(a,v);if(x===y)return;out.push(!x?'gave '+v+' access ('+y+')':!y?'removed '+v:'changed '+v+' from '+x+' to '+y)});
      return 'Access: '+(out.length?out.join('; '):'saved')}
    if(e.col==='backup'&&id==='auto')return a&&a.why==='restore'?'Saved a copy of the data before a restore':'Saved the automatic daily backup';
    if(e.col==='backup')return 'Restored a backup'+(a?' ('+a.people+' people, '+a.units+' trucks, '+a.weeks+' created weeks, '+a.changes+' day changes'+(a.from?', from '+a.from:'')+')':'');
    return e.col+'/'+id+' '+e.op;
  }
  function history_(){
    var p=panel('History','<select id="fbr" title="How far back to look"><option value="2">Last 2 days</option><option value="14" selected>Last 2 weeks</option><option value="62">Last 2 months</option><option value="400">Last year</option></select><input id="fbq" type="search" placeholder="Filter by name, driver, day…" title="Shows only rows containing this text">',
      '<p class="hint" id="fbh">Loading…</p><table><thead><tr><th>When</th><th>Who</th><th>What changed</th></tr></thead><tbody id="fbt"></tbody></table>');
    var rows=[];
    function draw(){var q=(p.querySelector('#fbq').value||'').toLowerCase();var L=rows.filter(function(r){return !q||r.txt.toLowerCase().indexOf(q)>=0});
      p.querySelector('#fbt').innerHTML=L.map(function(r){return '<tr><td class="t">'+esc(r.when)+'</td><td class="w" title="'+esc(r.by)+'">'+esc(r.who)+'</td><td>'+esc(r.what)+'</td></tr>'}).join('')||'<tr><td colspan="3">No changes in this period.</td></tr>';
      p.querySelector('#fbh').textContent=L.length+' change'+(L.length===1?'':'s')+(rows.length>=500?' (newest 500 shown: pick a shorter period or filter)':'')+'. Newest first. Entries cannot be edited or deleted.'}
    // live: new changes (yours or anyone's) appear while the panel is open; stops listening once it is closed
    var unsub=null;
    function load(){var days=Number(p.querySelector('#fbr').value),since=new Date(Date.now()-days*864e5);p.querySelector('#fbh').textContent='Loading…';
      if(unsub)unsub();
      unsub=fs.collection('log').where('at','>=',since).orderBy('at','desc').limit(500).onSnapshot(function(s){
        if(!p.isConnected){unsub();return}
        rows=s.docs.map(function(d){var e=d.data({serverTimestamps:'estimate'}),t=e.at&&e.at.toDate?e.at.toDate():new Date();var what=describe(e);
          return {when:t.toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),by:e.by||'',who:e.name||e.by||'',what:what,txt:[e.name,e.by,what].join(' ')}});draw()},
        function(err){p.querySelector('#fbh').textContent='Could not load the history ('+((err&&err.code)||err)+').'})}
    new MutationObserver(function(_,o){if(!p.isConnected){if(unsub)unsub();o.disconnect()}}).observe(document.body,{childList:true});
    p.querySelector('#fbr').addEventListener('change',load);p.querySelector('#fbq').addEventListener('input',draw);load();
  }

  /* ---------- Who has access: a card at the top of the Settings tab, admins only ---------- */
  var accCss=document.createElement('style');
  accCss.textContent='#fbacc{margin:0 0 22px}#fbacc .card{background:var(--card,#fff);border:1px solid var(--line,#dbe0e6);border-radius:12px;padding:14px 16px}'+
    '#fbacc .add{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0 12px}#fbacc input[type=email]{flex:1 1 260px;min-height:40px;font:inherit;padding:0 10px;border:1.5px solid var(--line,#ccc);border-radius:9px;background:transparent;color:inherit}'+
    '#fbacc select{min-height:40px;font:inherit;padding:0 8px;border:1.5px solid var(--line,#ccc);border-radius:9px;background:transparent;color:inherit}#fbacc table{border-collapse:collapse;width:100%;max-width:760px}'+
    '#fbacc td,#fbacc th{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line,#dbe0e6)}#fbacc th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut,#5d6873)}#fbacc .msg{min-height:1.2em;color:var(--mut,#5d6873)}#fbacc .msg.bad{color:#c0392b}';
  document.head.appendChild(accCss);
  var EMAIL=/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/;
  function accLists(){var a=cache['access/main']||acc||{};var f=function(k){return ((a[k]||[])).map(function(x){return String(x).toLowerCase()})};return {admins:f('admins'),editors:f('editors'),viewers:f('viewers')}}
  function saveAcc(next,msg,box){
    box.querySelectorAll('button,select,input').forEach(function(x){x.disabled=true});
    return write('access','main','set',next).then(function(){acc=next;drawAcc();try{toast(msg)}catch(e){}},
      function(err){drawAcc();var m=document.querySelector('#fbacc .msg');if(m){m.textContent='Could not save ('+(err.code||err.message)+').';m.className='msg bad'}});
  }
  function drawAcc(){
    var sec=document.getElementById('fbacc');if(!sec)return;
    var a=accLists(),rows=[];
    a.admins.forEach(function(e){rows.push({e:e,r:'admin'})});
    a.editors.forEach(function(e){if(a.admins.indexOf(e)<0)rows.push({e:e,r:'edit'})});
    a.viewers.forEach(function(e){if(a.admins.indexOf(e)<0&&a.editors.indexOf(e)<0)rows.push({e:e,r:'view'})});
    sec.innerHTML='<div class="rh"><h2>Who can open the schedule</h2><p>Only the people listed here can sign in and see the schedule. Each person signs in with their own email: they type it on the sign-in screen and get a sign-in link by email. To remove someone, press Remove: they lose access straight away. Every change here is recorded in History.</p></div>'+
      '<div class="card"><form class="add" id="fbadd"><input type="email" id="fbnew" placeholder="name@nrvdistributors.com" aria-label="Email address to give access" required>'+
      '<select id="fbnewr" aria-label="What they can do"><option value="view">View only</option><option value="edit">Can edit</option></select><button class="btn" type="submit" title="Gives this email address access to the schedule">Give access</button></form>'+
      '<p class="msg" aria-live="polite"></p><table><thead><tr><th>Email</th><th>Access</th><th></th></tr></thead><tbody>'+
      rows.map(function(x){return '<tr><td>'+esc(x.e)+(x.e===myEmail?' <small>(you)</small>':'')+'</td><td>'+(x.r==='admin'?'<b>Admin</b>':
        '<select data-e="'+esc(x.e)+'" aria-label="Access for '+esc(x.e)+'"><option value="view"'+(x.r==='view'?' selected':'')+'>View only</option><option value="edit"'+(x.r==='edit'?' selected':'')+'>Can edit</option></select>')+
        '</td><td>'+(x.r==='admin'?'':'<button class="btn sm" type="button" data-rm="'+esc(x.e)+'" title="Takes away this person\'s access">Remove</button>')+'</td></tr>'}).join('')+
      '</tbody></table></div>';
    var box=sec.querySelector('.card');
    sec.querySelector('#fbadd').addEventListener('submit',function(ev){ev.preventDefault();
      var em=sec.querySelector('#fbnew').value.trim().toLowerCase(),r=sec.querySelector('#fbnewr').value,m=sec.querySelector('.msg');
      if(!EMAIL.test(em)){m.textContent='That does not look like an email address.';m.className='msg bad';return}
      var cur=accLists();if(cur.admins.indexOf(em)>=0){m.textContent=em+' is already an admin.';m.className='msg bad';return}
      var next={admins:cur.admins,editors:cur.editors.filter(function(x){return x!==em}),viewers:cur.viewers.filter(function(x){return x!==em})};
      (r==='edit'?next.editors:next.viewers).push(em);
      saveAcc(next,em+' can now '+(r==='edit'?'edit':'view')+' the schedule',box);
    });
    sec.querySelectorAll('select[data-e]').forEach(function(s){s.addEventListener('change',function(){var em=s.dataset.e,cur=accLists();
      var next={admins:cur.admins,editors:cur.editors.filter(function(x){return x!==em}),viewers:cur.viewers.filter(function(x){return x!==em})};
      (s.value==='edit'?next.editors:next.viewers).push(em);saveAcc(next,em+(s.value==='edit'?' can now edit':' is now view only'),box)})});
    sec.querySelectorAll('[data-rm]').forEach(function(b){b.addEventListener('click',function(){var em=b.dataset.rm,cur=accLists();
      saveAcc({admins:cur.admins,editors:cur.editors.filter(function(x){return x!==em}),viewers:cur.viewers.filter(function(x){return x!==em})},em+' no longer has access',box)})});
  }
  // The Settings tab is redrawn by the app, so the card sits just above it and shows whenever Settings shows.
  function mountAcc(){
    if(role!=='admin')return;
    var vs=document.getElementById('v-settings');if(!vs)return;
    var sec=document.createElement('section');sec.id='fbacc';vs.parentNode.insertBefore(sec,vs);
    var sync=function(){sec.hidden=vs.hidden};sync();
    new MutationObserver(sync).observe(vs,{attributes:true,attributeFilter:['hidden']});
    drawAcc();
    fs.doc('access/main').onSnapshot(function(d){if(d.exists){acc=d.data();cache['access/main']=acc;var f=document.activeElement;if(!f||!sec.contains(f))drawAcc()}},function(){});
  }

  /* ---------- start ---------- */
  function start(){
    show('loading');
    if(auth.isSignInWithEmailLink(location.href)){
      var em=localStorage.getItem(EMKEY);
      if(em)finishLink(em);else show('confirm');
      return;
    }
    listen();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
