// Live link for Claude: a private, read-only link to one day of the schedule, so Claude can look up who is working and in
// which truck without anyone's browser. Off until an admin presses "Claude link" and makes one.
//  - each day is its own small record: share/<key>_<YYYY-MM-DD>. The key is 40 random characters, made in the browser and
//    kept in config/share (staff only). It is never in this public code. Anyone who has the whole link can read those days,
//    so treat it like a password. "Turn off" deletes the records; "New link" also makes the old link useless
//  - names, start times, groups and trucks only. People who are off are listed without the reason
//  - written by whoever has the schedule open and may edit it, a few seconds after something changes. No History lines
// Needs one rule in the Firebase console, see "Rules" in the box this opens.
(function(){
  var TICK=4000,key='',known=false,busy=false,last={},cleaned=false,err='';
  var pad=function(n){return ('0'+n).slice(-2)},ymd=function(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
  var add=function(s,n){var a=s.split('-').map(Number);return ymd(new Date(a[0],a[1]-1,a[2]+n))};
  var fs=function(){return window.firebase&&firebase.apps&&firebase.apps.length?firebase.firestore():null};
  var rec=function(k,date){return fs().doc('share/'+k+'_'+date)};
  // the rules accept a config record only when it says who saved it and carries the server's time
  var stamp=function(){var u=firebase.auth().currentUser||{};return {_by:String(u.email||'').toLowerCase(),_name:u.displayName||'',_at:firebase.firestore.FieldValue.serverTimestamp()}};
  var app=function(){var A=window.__nrv;return A&&A.day&&A.spare?A:null};

  /* one day as plain lines: easy to read, small to store */
  function dayText(A,d){
    var x=A.day(d),L=['DRIVERS (start | name | truck | group)'],one=function(v){return String(v==null?'':v).replace(/[|\n\r]+/g,' ').trim()};
    Object.keys(x.cols).forEach(function(k){x.cols[k].forEach(function(e){L.push([A.fmtT(e.c.t),one(e.r.p.name),e.c.u?one(e.c.u):'NO TRUCK',(A.GM[k]||{}).full||k].join(' | ')+(e.c.run?' | '+one(e.c.run.note||'Special run'):'')+(e.c.clash?' | TRUCK DOUBLE BOOKED':''))})});
    L.push('DISPATCHERS (start | name | depot)');x.disp.forEach(function(e){L.push([A.fmtT(e.c.t),one(e.r.p.name),one(e.c.dep)].join(' | '))});
    L.push('OFF: '+x.away.S.concat(x.away.V,x.away.O).map(function(e){return one(e.r.p.name)}).sort().join(', '));
    var sp=A.spare(d),nm=function(s){return one(s.u.unit)+(s.night?' (night '+A.fmtT(s.night.t)+')':'')};
    L.push('SPARE TRUCKS: '+sp.filter(function(s){return !s.out}).map(nm).join(', '));
    L.push('OUT OF SERVICE: '+sp.filter(function(s){return s.out}).map(nm).join(', '));
    return L.join('\n')}
  // the open week, once everything for it has arrived from the server; null = not yet
  function ready(){var A=app(),S=A&&A.S;if(!S||S.canWrite===false||!S.P||!S.P.all||!S.P.all.length)return null;
    if(!(S.ready.p&&S.ready.u&&S.ready.o&&S.wkOk&&S.cfgOk&&S.calOk&&S.tu&&S.tu.w===S.week))return null;return A}
  function tick(){
    mount();if(!key||busy||!fs())return Promise.resolve();var A=ready();if(!A)return Promise.resolve();
    var week=A.S.week,today=ymd(new Date()),k=key,todo=[];
    for(var d=0;d<7;d++){var date=add(week,d);if(date<today)continue;var t=dayText(A,d);if(last[date]!==t)todo.push([date,t])}
    if(!todo.length)return Promise.resolve();busy=true;
    return Promise.all(todo.map(function(x){return rec(k,x[0]).get().then(function(s){if(s.exists&&s.data().text===x[1]){last[x[0]]=x[1];return}
      return rec(k,x[0]).set({date:x[0],text:x[1],changedAt:new Date().toISOString()}).then(function(){last[x[0]]=x[1]})})})).then(function(){err='';
      if(cleaned)return;cleaned=true;var old=[];for(var i=1;i<=14;i++)old.push(rec(k,add(today,-i)).delete());return Promise.all(old)}).catch(function(e){err=String((e&&e.code)||e)}).then(function(){busy=false})}

  function wipe(k){var t=ymd(new Date()),L=[];for(var i=-14;i<=14;i++)L.push(rec(k,add(t,i)).delete());return Promise.all(L)}
  function make(){var a=new Uint8Array(20);crypto.getRandomValues(a);return Array.prototype.map.call(a,function(b){return ('0'+b.toString(16)).slice(-2)}).join('')}
  function change(on){var old=key,n=on?make():'';
    // the old records go first: if that fails the old link is still shown, never lost while it still works
    return (old?wipe(old):Promise.resolve()).then(function(){return fs().doc('config/share').set(Object.assign({key:n},stamp()))}).then(function(){key=n;last={};cleaned=false;err='';return tick()})}
  function url(){var f=firebase.app().options.projectId;return 'https://firestore.googleapis.com/v1/projects/'+f+'/databases/(default)/documents/share/'+key+'_'+ymd(new Date())}

  /* the box, for admins */
  function box(){
    var d=document.createElement('dialog');d.className='fltd';document.body.appendChild(d);d.addEventListener('close',function(){d.remove()});
    var draw=function(msg){
      d.innerHTML='<form method="dialog"><h2>Claude link</h2><p>A private link that lets Claude read who is working and in which truck. Read only. Anyone who has the link can read it, so share it like a password.</p>'+
        (key?'<p><input readonly aria-label="Today\'s link" style="width:100%;box-sizing:border-box" value="'+url()+'"></p>':'<p>It is off now.</p>')+
        '<p class="bad" aria-live="polite">'+(msg||(err?(/permission/.test(err)?'Not saving yet: the rule for "share" is missing in the Firebase console.':'Not saving: '+err):''))+'</p>'+
        '<div class="row">'+(key?'<button type="button" class="btn" data-a="off">Turn off</button><button type="button" class="btn" data-a="new">New link</button><button type="button" class="btn p" data-a="copy">Copy link</button>':'<button type="button" class="btn p" data-a="new">Make the link</button>')+'<button class="btn">Close</button></div></form>'};
    draw();d.addEventListener('click',function(e){var a=e.target.dataset&&e.target.dataset.a;if(!a)return;e.preventDefault();
      if(a==='copy'){navigator.clipboard.writeText(url()).then(function(){e.target.textContent='Copied'},function(){d.querySelector('input').select()});return}
      if(a==='new'&&key&&!confirm('Make a new link? The old one stops working.'))return;
      d.querySelectorAll('button').forEach(function(b){b.disabled=true});
      change(a==='new').then(function(){draw()},function(x){var c=String((x&&x.code)||x);draw(/permission/.test(c)?'Not changed: the rule for "share" is missing in the Firebase console.':'Not changed: '+c)})});
    d.showModal()}
  function mount(){
    var bar=document.getElementById('fbbar');if(!bar)return;
    if(!known&&fs()){known=true;fs().doc('config/share').onSnapshot(function(s){var k=(s.exists&&s.data().key)||'';if(k!==key){key=k;last={}}},function(){known=false})}
    // only admins have the Access card (#fbacc), so only they get the button
    if(!document.getElementById('fbacc')||bar.querySelector('[data-cl]'))return;
    var b=document.createElement('button');b.type='button';b.dataset.cl='1';b.textContent='Claude link';b.title='A private read-only link so Claude can see who is working';b.addEventListener('click',box);bar.insertBefore(b,bar.querySelector('button'))}
  setInterval(tick,TICK);
  window.NRVLive={tick:tick,change:change,url:url,text:function(d){return dayText(app(),d)},state:function(){return {key:key,err:err}}};
})();
