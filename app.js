'use strict';
/* $('#id') goes through getElementById, which uses the browser's id index.
   Same element as querySelector('#id'), but querySelector walks the page,
   and the hidden pixel-art sprite sheet alone is ~12,000 elements. Anything
   that is not a plain id (classes, descendants, a scoped el) still uses
   querySelector. What breaks if you change it: nothing visible, the UI tests
   just get much slower again. */
var ID_ONLY=/^#[A-Za-z0-9_-]+$/;
var $ = function(s,el){ return (!el && ID_ONLY.test(s)) ? document.getElementById(s.slice(1)) : (el||document).querySelector(s); };
var A = RPG.actions;
var state = RPG.load(localStorage);
/* bumped every time #overlay is (re)opened; a delayed reveal (chest rattle,
   first-quest celebration) checks its own snapshot against this before
   writing, so a DIFFERENT overlay that opened in the meantime is never
   stomped by a stale timer firing late. */
var overlaySeq=0;
var tab='today', shopTab='market', pendingMood=null, pendingQuality=null;
var pendingNote=null, pendingHours=null; // journal drafts, preserved across re-renders
var focusDraft={label:'',skill:'',goal:''}; // focus form draft - selecting music/mode must never wipe typed text
/* Set by the Focus button on a quest row, read once by renderFocus and then
   cleared. It is a handoff, not state: leave it set and every later visit to
   Focus would silently re-link the same quest. */
var focusPreselect=null;
/* Today's dashboard state. sageLineDay is the day key for which Sage's daily
   line shows under the greeting (set by mascotDailyGreet, compared against
   todayKey at render time, so it goes away by itself at midnight). logOpen is
   whether the "Log your day" card is expanded; logAnim plays the 160ms expand
   once, on the tap that opened it, and not again on every mood re-render.
   None of this is saved: it is screen state, and persisting it would reopen
   the card on every device. */
var sageLineDay=null, logOpen=false, logAnim=false;
var editDays=[];                 // weekday picker state inside the edit-quest modal
var focusSpan=7;                 // Stats focus chart: 7 = week, 30 = month
var boardView='global';          // Stats leaderboard: 'global' | 'friends'
var lastBoardRows=[], lastBoardMe=null;   // cached so a board row can open a friend's profile
var SKILL_PALETTE=['#5aa2ff','#f5c542','#3ddc84','#b07bff','#ff7854','#59c2ff','#ff5fa2','#7bd88f','#ffb454','#a78bfa','#4dd0e1','#ffd166'];
function skillColorById(id){
  if(id==='__none') return '#6c6690';
  var idx=state.skills.findIndex(function(s){return s.id===id;});
  return SKILL_PALETTE[(idx>=0?idx:0)%SKILL_PALETTE.length];
}
function skillLabelById(id){
  if(id==='__none') return 'Untagged';
  var s=state.skills.find(function(k){return k.id===id;}); return s? esc(s.icon)+' '+esc(s.name) : '?';
}
function fmtHm(min){ var h=Math.floor(min/60), m=Math.round(min%60); return (h?h+'h ':'')+m+'m'; }
var focusMode={work:50,brk:10,custom:false};
var navAnim=false, navTimer=null;   // cascade the view only on tab changes, not in-tab updates
var lastTap={x:0,y:0};               // where the user last tapped - anchors the completion burst
try{ lastTap={x:window.innerWidth/2,y:window.innerHeight*0.42}; }catch(e){}
document.addEventListener('pointerdown',function(e){ if(e.clientX||e.clientY){ lastTap={x:e.clientX,y:e.clientY}; } if(typeof unlockAudio==='function') unlockAudio(); },true);
function reduceMotion(){ try{ return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }catch(e){ return false; } }
function popCheck(x,y){
  if(reduceMotion()) return;
  var b=document.createElement('div'); b.className='cburst'; b.style.left=(x||lastTap.x)+'px'; b.style.top=(y||lastTap.y)+'px';
  var html='<span class="cb-ring"></span><span class="cb-core">✓</span>';
  for(var i=0;i<8;i++){ var a=(i/8)*6.2832; html+='<i style="--tx:'+(Math.cos(a)*30).toFixed(1)+'px;--ty:'+(Math.sin(a)*30).toFixed(1)+'px"></i>'; }
  b.innerHTML=html; document.body.appendChild(b);
  setTimeout(function(){ b.remove(); }, 720);
}
var DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
var MON_ORDER=[1,2,3,4,5,6,0];   // display weekdays Monday-first -> letters M T W T F S S
var pendingDays=[];              // weekday ints picked for a new recurring quest
var pickedPaths=['general'];     // onboarding paths (you can be several things at once)
/* Kept for older code paths only: the wizard has no path step any more and
   every new board starts from Balanced ('general'). Each call re-renders
   step 2 of the wizard, which is now Your day. */
function togglePath(id){
  if(id==='general'){ pickedPaths=['general']; onboarding(2); return; }   // Balanced stands alone
  var at=pickedPaths.indexOf(id);
  if(at>=0) pickedPaths.splice(at,1); else pickedPaths.push(id);
  pickedPaths=pickedPaths.filter(function(p){return p!=='general';});
  if(!pickedPaths.length) pickedPaths=['general'];
  onboarding(2);
}

var RANK_COLORS={E:'#9a94b8',D:'#5aa2ff',C:'#3ddc84',B:'#b07bff',A:'#ff9d47',S:'#f5c542',SS:'#ff5fa2'};
var THEMES={
  /* Dungeon: near-black with an Ember accent (chosen Nov 2026, replacing the
     purple-navy). ink and muted are set here too, so the text greys are
     neutral instead of the old lavender. */
  dungeon:  {name:'Dungeon',  bg:'#0b0b0e',panel:'#141418',panel2:'#1c1c22',line:'#2a2a33',accent:'#f49d70',ink:'#ecebf2',muted:'#8d8b99'},
  synthwave:{name:'Synthwave',bg:'#170b22',panel:'#221030',panel2:'#2c1440',line:'#45215e',accent:'#ff5fa2'},
  forest:   {name:'Forest',   bg:'#0d1712',panel:'#14231b',panel2:'#1a2f23',line:'#28492f',accent:'#7bd88f',muted:'#9c96c3'},
  crimson:  {name:'Crimson',  bg:'#1a0d12',panel:'#26141b',panel2:'#321a23',line:'#4a2532',accent:'#ff7854'},
  ocean:    {name:'Ocean',    bg:'#0a1220',panel:'#101c30',panel2:'#15263f',line:'#22395c',accent:'#59c2ff'},
  daylight: {name:'Daylight', bg:'#f1ece1',panel:'#ffffff',panel2:'#f5f0e6',line:'#d9cfba',accent:'#b4740a',
             ink:'#20192b',muted:'#5c5468',light:true}
};
/* Study music for the Focus timer. icon and label make the tile on the
   Focus screen; group is the row it sits in. id is a YouTube video played in
   the docked player; gen is a sound made in the browser itself (works
   offline, no video). The videos are long uploads meant for studying; if one
   is taken down or stops embedding, swap its id. name (icon + label) is
   what the docked player shows. */
var MUSIC={
  none:{icon:'🔇',label:'Silence',group:'other',id:null},
  lofi:{icon:'🎧',label:'Lofi',group:'music',id:'lTRiuFIWV54'},
  jazz:{icon:'☕',label:'Jazz café',group:'music',id:'rO1WZ98A-_w'},
  piano:{icon:'🎹',label:'Piano',group:'music',id:'Fd_Ey5FcrIQ'},
  classical:{icon:'🎻',label:'Classical',group:'music',id:'Y5Qtd2cFqkY'},
  synth:{icon:'🌆',label:'Synthwave',group:'music',id:'4xDzrJKXOOY'},
  epic:{icon:'🏮',label:'Epic Chinese',group:'music',id:'hjQ0q6lz-pY'},
  valhalla:{icon:'🪓',label:'Valhalla',group:'music',id:'x67GelOetvo'},
  craft:{icon:'🧱',label:'Minecraft',group:'music',id:'vCTRNKPJr40'},
  rain:{icon:'🌧️',label:'Rain',group:'sounds',id:'mXM94Y4jp4M'},
  brown:{icon:'🟤',label:'Brown noise',group:'sounds',gen:'brown'},
  custom:{icon:'🔗',label:'Your link',group:'other',id:null}
};
Object.keys(MUSIC).forEach(function(k){ MUSIC[k].name=MUSIC[k].icon+' '+MUSIC[k].label; });

var pickedTheme=null;            // onboarding live preview (no state yet)
function applyTheme(){
  var t=THEMES[(state&&state.settings.theme)||pickedTheme||'dungeon']||THEMES.dungeon;
  var r=document.documentElement.style;
  r.setProperty('--bg',t.bg); r.setProperty('--panel',t.panel);
  r.setProperty('--panel2',t.panel2); r.setProperty('--line',t.line); r.setProperty('--gold',t.accent);
  r.setProperty('--ink',t.ink||'#e8e4ff'); r.setProperty('--muted',t.muted||'#8f88b8');
  document.body.classList.toggle('light',!!t.light);
  if(window.SMLGradient) window.SMLGradient.setColors();
}
/* Legend mode: at rank S/SS the whole interface shifts to a refined, gilded look */
function applyLegend(){
  var w=$('#wrap'); if(!w||!state) return;
  var code=RPG.rankFor(state.hero.level).code;
  w.classList.toggle('legend', code==='S'||code==='SS');
  w.classList.toggle('ss', code==='SS');
}
function persist(){
  state.updatedAt=new Date().toISOString();
  RPG.save(state, localStorage);
  scheduleCloudPush();
}

/* ---------- cloud sync (Supabase via cloud.js) ---------- */
var cloudPushTimer=null;
function cloudOn(){ return typeof SMLCloud!=='undefined' && SMLCloud.configured() && !!SMLCloud.session(); }
function boardProfile(){
  var w=RPG.weekStats(state), r=RPG.rankFor(state.hero.level);
  return { name:state.hero.name, avatar:state.hero.avatar, level:state.hero.level, rank:r.code,
    title:state.hero.title||'', weekXp:w.tot.xp, bestStreak:state.hero.bestStreak||0, ascension:state.hero.ascension||0 };
}
var cloudSyncErr=false;   // true when the last push failed - surfaced as a retry chip
function pushCloudNow(){
  if(!cloudOn()) return;
  SMLCloud.push(state).then(function(r){                                    // full save (private)
    var was=cloudSyncErr; cloudSyncErr=!(r&&r.ok);
    if(cloudSyncErr!==was && state) renderHUD();
  });
  if(state.settings.board || state.settings.friends)                        // tiny profile snapshot
    SMLCloud.pushBoard(boardProfile(), !!state.settings.board);             // on_board only if opted in
}
function scheduleCloudPush(){
  if(!cloudOn()) return;
  clearTimeout(cloudPushTimer);
  cloudPushTimer=setTimeout(pushCloudNow, 4000); // debounced; fails soft offline
}
/* flush any pending push immediately (on tab hide / close) so a quick exit
   after levelling up doesn't strand the newest save on this device only */
function flushCloudPush(){
  if(!cloudOn()) return;
  if(cloudPushTimer){ clearTimeout(cloudPushTimer); cloudPushTimer=null; }
  try{ pushCloudNow(); }catch(e){}
}
/* which save is more advanced: +1 cloud, -1 local, 0 tie (then break by time) */
function cloudAheadOf(cloudData){
  var p=RPG.compareProgress(cloudData, state);
  if(p!==0) return p;
  return (cloudData.updatedAt||'') > (state.updatedAt||'') ? 1 : ((cloudData.updatedAt||'') < (state.updatedAt||'') ? -1 : 0);
}
function adoptCloud(data){
  localStorage.setItem(RPG.KEY+'.pre-cloud', JSON.stringify(state)); // safety copy
  state=RPG.migrate(data);
  // don't resume a focus timer that was running on another device and is long over
  if(state.activeFocus && !state.activeFocus.pausedAt && (Date.now()-state.activeFocus.phaseEnd) > 6*3600000) state.activeFocus=null;
  cloudSyncErr=false;
  RPG.save(state, localStorage);   // persist locally WITHOUT re-pushing (it's already the cloud's)
  applyTheme(); render();
}
/* on boot with a live session: adopt the cloud save if it is more advanced */
function cloudBootPull(){
  if(!cloudOn() || !state) return;
  SMLCloud.pull().then(function(r){
    if(!r.ok || !r.exists || !r.data || !r.data.hero) return;
    if(cloudAheadOf(r.data) > 0){
      adoptCloud(r.data);
      toast('☁️ <span class="p">Loaded your more recent cloud save</span>');
    }
  });
}
/* Tester analytics (PostHog). window.posthog only exists on a device that
   opened the app once with ?tester=1 (see index.html), so for everyone else
   track() does nothing at all.
   PRIVACY RULE: props are numbers, booleans or fixed ids only. Never a title,
   note, hero name or anything else the player typed. privacy.html promises
   that, and breaking it would send people's quests and journal to PostHog.
   What breaks if you change it: renaming an event splits its history in the
   PostHog dashboard ("Friends test") into two events. */
function track(name, props){
  try{ if(window.posthog && typeof window.posthog.capture==='function') window.posthog.capture(name, props||{}); }catch(e){}
}
function esc(s){ var d=document.createElement('div'); d.textContent=s; return d.innerHTML.replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

/* ---------- sound ---------- */
var AC=null;
function beep(freq,when,dur,type,vol){
  if(!state || !state.settings.sound) return;
  try{
    AC = AC || new (window.AudioContext||window.webkitAudioContext)();
    if(AC.state==='suspended' && AC.resume) AC.resume();  // browsers suspend it when idle/backgrounded - wake it so alarms actually ring
    var t=AC.currentTime+when, o=AC.createOscillator(), g=AC.createGain();
    o.type=type||'square'; o.frequency.value=freq;
    g.gain.setValueAtTime(vol||0.06,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur);
    o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t+dur);
  }catch(e){}
}
/* keep the audio context unlocked: browsers only allow it to run after a user
   gesture, and re-suspend it when idle. Resume on any tap so the break alarm rings. */
function unlockAudio(){ try{ if(!AC && (window.AudioContext||window.webkitAudioContext)) AC=new (window.AudioContext||window.webkitAudioContext)(); if(AC&&AC.state==='suspended'&&AC.resume) AC.resume(); }catch(e){} }
function buzz(p){ try{ if(state&&state.settings.sound&&navigator.vibrate) navigator.vibrate(p); }catch(e){} }
var SND={
  earn:function(){ beep(660,0,.09); beep(880,.09,.12); buzz(12); },
  levelup:function(){ [523,659,784,1047].forEach(function(f,i){ beep(f,i*.12,.22,'square',.07); }); buzz([20,40,20,40,90]); },
  rankup:function(){ [392,523,659,784,1047,1319,1568].forEach(function(f,i){ beep(f,i*.13,.3,'square',.08); }); buzz([30,50,30,50,30,50,120]); },
  dmg:function(){ beep(120,0,.28,'sawtooth',.09); beep(90,.1,.25,'sawtooth',.07); buzz([60,40,80]); },
  buy:function(){ beep(880,0,.08,'triangle',.08); beep(1320,.08,.14,'triangle',.08); buzz(15); },
  chest:function(){ [660,880,1174,1568].forEach(function(f,i){ beep(f,i*.09,.14,'triangle',.08); }); buzz([15,25,15,25,40]); },
  ach:function(){ [784,988,1175].forEach(function(f,i){ beep(f,i*.1,.18,'square',.06); }); buzz([10,30,25]); },
  brk:function(){ [880,660,523].forEach(function(f,i){ beep(f,i*.15,.3,'triangle',.07); }); buzz(25); },
  resume:function(){ [523,784,1047].forEach(function(f,i){ beep(f,i*.1,.18,'triangle',.08); }); buzz(25); },
  /* a warm, coherent little ringtone for "break time" - two rising bell arpeggios */
  alarm:function(){
    var seq=[523,659,784,1047,784,1047];
    seq.forEach(function(f,i){ beep(f,i*.16,.28,'triangle',.09); });
    seq.forEach(function(f,i){ beep(f,1.15+i*.16,.28,'triangle',.09); });
    buzz([120,80,120,80,200]);
  }
};

/* ---------- visual fx ---------- */
/* One toast style for the whole app. Copy rules (the consistency sweep):
   no full stop at the end; two parts are joined by ". " or ": ", never " - ".
   cls: 'dmg' for an error or a refusal (red edge, with a <span class="h">),
   'ach' for an achievement, none for anything good or neutral. How long it
   stays follows its length, so a long instruction can be read: 3 seconds
   for a short line, about 55 ms more per character past 60, errors at
   least 4.5 seconds, never over 8. */
function toastMs(text, cls){
  var n=String(text||'').length, ms=3000+Math.max(0,n-60)*55;
  if(cls==='dmg') ms=Math.max(ms,4500);
  return Math.min(ms,8000);
}
function toast(parts, cls){
  var t=document.createElement('div'); t.className='toast'+(cls?' '+cls:'');
  t.innerHTML=parts; $('#toasts').appendChild(t);
  setTimeout(function(){ t.remove(); }, toastMs(t.textContent, cls));
}
function sparks(ch){
  for(var i=0;i<5;i++){
    var s=document.createElement('div'); s.className='spark'; s.textContent=ch;
    s.style.left=(45+Math.random()*10)+'%'; s.style.top=(30+Math.random()*20)+'%';
    s.style.animationDelay=(i*0.06)+'s';
    document.body.appendChild(s); setTimeout(function(el){return function(){el.remove();}}(s),1300);
  }
}
function confetti(gold){
  var colors=gold?['#f5c542','#ffe08a','#fff2c4','#cf9f22']:['#f5c542','#3ddc84','#8f7bff','#ff5470','#5aa2ff','#ff9d47'];
  for(var i=0;i<(gold?40:28);i++){
    var c=document.createElement('div'); c.className='confetti';
    c.style.left=(15+Math.random()*70)+'%';
    c.style.background=colors[i%colors.length];
    c.style.animationDuration=(1.4+Math.random()*1.4)+'s';
    c.style.animationDelay=(Math.random()*.4)+'s';
    if(i%3===0) c.style.borderRadius='50%';
    document.body.appendChild(c); setTimeout(function(el){return function(){el.remove();}}(c),3400);
  }
}
function flyCoins(n){
  var target=$('#coinCounter'); if(!target) return;
  var r=target.getBoundingClientRect();
  var count=Math.min(6,Math.max(2,Math.round(n/15)));
  for(var i=0;i<count;i++){
    (function(i){
      var c=document.createElement('div'); c.className='flycoin'; c.textContent='💰';
      c.style.left=(window.innerWidth/2-40+Math.random()*80)+'px';
      c.style.top=(window.innerHeight*0.45)+'px';
      document.body.appendChild(c);
      setTimeout(function(){ c.style.left=(r.left+r.width/2)+'px'; c.style.top=r.top+'px'; c.style.opacity='0'; c.style.transform='scale(.5)'; }, 30+i*90);
      setTimeout(function(){ c.remove(); var cc=$('#coinCounter'); if(cc){cc.classList.remove('pop'); void cc.offsetWidth; cc.classList.add('pop');} }, 780+i*90);
    })(i);
  }
}
/* The screen shake moves the header and the cards, not #wrap: a transform on
   #wrap would detach the fixed tab bar and quick actions inside it. */
function shake(){ var b=document.body; b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); setTimeout(function(){ b.classList.remove('shake'); },450); }
function hurtBar(){ var b=$('.bar.hp'); if(b){ b.classList.add('hurt'); setTimeout(function(){ b.classList.remove('hurt'); },600); } }

function fx(res){
  if(!res) return;
  /* While the Market is still locked (a staged hero before level 2) coins are
     earned but never shown: the purse fills quietly and is revealed in one go
     when the Market opens. coinsOn is that switch. */
  var coinsOn=sysOn('rewards');
  var bits=[];
  if(res.xp>0) bits.push('<span class="p">+'+res.xp+' XP</span>');
  if(res.coins>0 && coinsOn) bits.push('<span class="c">+'+res.coins+' 💰</span>');
  if(res.coins<0) bits.push('<span class="c">'+res.coins+' 💰</span>');
  if(res.hp>0 && sysOn('stakes')) bits.push('<span class="hg">+'+res.hp+' HP</span>');
  if(res.hp<0) bits.push('<span class="h">'+res.hp+' HP</span>');
  if(res.mult>1.001) bits.push('<span style="color:var(--orange)">×'+res.mult.toFixed(2)+' streak</span>');
  if(res.wounded) bits.push('<span class="h">🩸 ×0.5 wounded</span>');
  if(bits.length) toast(bits.join(''), (res.hp<0)?'dmg':'');
  if(res.hp<0){ shake(); hurtBar(); SND.dmg(); sparks('💢'); }
  else if(res.coins<0){ SND.buy(); sparks('🛍️'); }
  else if(res.xp>0){
    SND.earn(); sparks('✨'); if(res.coins>0 && coinsOn) flyCoins(res.coins);
    /* the "+25 XP" chip that flies from the tap into the XP bar (fx.js) */
    if(window.FX) FX.flyText('+'+res.xp+' XP', lastTap.x, lastTap.y, $('#hud .bar.xp'), 'xp');
  }
  (res.skillUps||[]).forEach(function(u){ toast('<span class="p">'+esc(u.icon)+' '+esc(u.name)+' → Lv.'+u.level+'</span>'); });
  if(res.newRank){ rankUp(res.newRank, res.levelUps[res.levelUps.length-1]); }
  else if(res.levelUps && res.levelUps.length){ levelUp(res.levelUps[res.levelUps.length-1]); }
  if(res.ko) defeatScreen(res);
}
function announceAchievements(list, titleWas){
  list=list||[];
  list.forEach(function(a,i){
    setTimeout(function(){ toast('🏆 <span style="color:var(--purple)">'+a.icon+' '+esc(a.name)+'</span> unlocked!','ach'); SND.ach(); }, 400+i*700);
  });
  /* checkAchievements re-picks the title (RPG.bestTitle); say so when it moved */
  var now=state.hero.title;
  if(now && now!==titleWas) setTimeout(function(){ toast('✦ <span class="c">New title: '+esc(now)+'</span>','ach'); }, 400+list.length*700);
}
/* ---------- ceremonies: one layout for every big moment ----------
   Level up, rank up, a system opening and a won day all draw through
   ceremony(): slow rays behind, a medallion that pops in, a small kicker, a
   title, then reward rows that arrive one after another (each row carries its
   index as --i and the stylesheet turns that into its delay), then the
   buttons. One layout means one place to restyle, and a new kind of moment
   is a dozen lines, not a new screen.

   o = { cls, badge (html), kicker, title, sub, rows:[html], primary:{label,act},
         secondary:{label,act} }. Every string in o is already HTML: escape
   user text with esc() BEFORE passing it in.
   The .levelbox and .big classes stay on purpose: older styles and the tests
   find a celebration through them. */
function ceremony(o){
  var ov=$('#overlay'); ov.className='show'+(o.cls?' '+o.cls:''); ov.dataset.seq=++overlaySeq;
  /* While a ceremony is up, #overlay is a modal dialog named after its kicker,
     and its main button takes focus once the card has arrived, so a keyboard
     or screen-reader user lands on the way out. closeOverlay() turns it back
     into the polite status region it is the rest of the time. */
  ov.setAttribute('role','dialog'); ov.setAttribute('aria-modal','true'); ov.setAttribute('aria-label',String(o.kicker||'').toLowerCase());
  var seqNow=overlaySeq;
  setTimeout(function(){ if(overlaySeq!==seqNow) return; var b=ov.querySelector('.cer-act .btn'); if(b&&b.focus){ try{ b.focus(); }catch(e){} } },450);
  ov.innerHTML='<div class="levelbox cer"><div class="cer-rays" aria-hidden="true"></div>'+
    '<div class="cer-badge">'+o.badge+'</div>'+
    '<div class="cer-kicker">'+o.kicker+'</div>'+
    '<div class="big cer-title">'+o.title+'</div>'+
    (o.sub?'<div class="sub cer-sub">'+o.sub+'</div>':'')+
    ((o.rows&&o.rows.length)?'<div class="cer-rows">'+o.rows.map(function(r,i){ return '<div class="cer-row" style="--i:'+i+'">'+r+'</div>'; }).join('')+'</div>':'')+
    '<div class="cer-act"><button class="btn go wide" '+((o.primary&&o.primary.attrs)||'')+' onclick="'+((o.primary&&o.primary.act)||'closeOverlay()')+'">'+((o.primary&&o.primary.label)||'Continue')+'</button>'+
    (o.secondary?'<button class="btn ghost" onclick="'+o.secondary.act+'">'+o.secondary.label+'</button>':'')+'</div></div>';
}
/* one reward row: an emoji, a bold line and an optional small line under it.
   `title` and `small` are HTML, so escape user text before passing it in */
function cerRow(icon,title,small){
  return '<span class="ri" aria-hidden="true">'+icon+'</span><span class="rt"><b>'+title+'</b>'+(small?'<small>'+small+'</small>':'')+'</span>';
}
function cerBadge(icon){ return '<span class="cer-ring" aria-hidden="true"></span><span class="cer-ico" aria-hidden="true">'+icon+'</span>'; }
/* A queue for moments that arrive while another one is on screen (the chest
   pays out AND the Market opens; a level-up AND a won day). Each waits its
   turn: closeOverlay() calls cerPump(), which shows the next. Without the
   queue the later overlay would overwrite the earlier one and the user would
   never see it. */
var cerQueue=[];
function cerPump(){
  if(!cerQueue.length) return;
  if($('#overlay').classList.contains('show')) return;
  cerQueue.shift()();
}
/* The rows a level-up adds beyond the level itself: every system that opens
   at this level (RPG.checkUnlocks marks them opened, so each is announced
   once) and every hero skin that becomes wearable. Shared by levelUp and
   rankUp so a rank-up level announces what it opens too. */
function levelRows(lv){
  var rows=[];
  var hadHp=sysOn('stakes');     // read BEFORE the stage check: on the level that opens HP, "HP restored" would be noise
  var opened=RPG.checkUnlocks(state);
  if(opened.length) persist();
  opened.forEach(function(st){
    rows.push('<span class="ri" aria-hidden="true">'+st.icon+'</span><span class="rt"><b>New: '+esc(st.name)+'</b><small>'+esc(st.line)+'</small></span>');
  });
  if(hadHp) rows.push('<span class="ri" aria-hidden="true">❤️</span><span class="rt"><b>HP fully restored</b></span>');
  skinsAt(lv).forEach(function(k){
    rows.push('<span class="ri av" aria-hidden="true">'+avHtml(k)+'</span><span class="rt"><b>New hero skin: '+esc(SVG_AVATARS[k].name)+'</b><small>Wear it from your hero sheet</small></span>');
  });
  var nx=RPG.nextUnlock(state);
  if(nx) rows.push('<span class="ri" aria-hidden="true">🔒</span><span class="rt"><b>Next: '+esc(nx.name)+'</b><small>'+esc(nx.how)+'</small></span>');
  return {rows:rows, opened:opened};
}
function levelUp(lv){
  track('level_up',{level:lv});
  SND.levelup(); confetti();
  var lr=levelRows(lv), one=lr.opened.length===1?lr.opened[0]:null;
  ceremony({
    badge:'<span class="cer-ring" aria-hidden="true"></span><span class="cer-num">'+lv+'</span>',
    kicker:'LEVEL UP',
    title:'Level '+lv,
    rows:lr.rows,
    primary:one?{label:'Open '+esc(one.name),act:'closeOverlay();go(\''+one.tab+'\')'}:null,
    secondary:one?{label:'Later',act:'closeOverlay()'}:null
  });
}
function rankUp(rank, lv){
  track('level_up',{level:lv,rank:rank&&rank.code||null});
  SND.rankup(); confetti(true); setTimeout(function(){confetti(true);},600);
  var col=RANK_COLORS[rank.code]||'#f5c542';
  var lr=levelRows(lv);
  ceremony({
    cls:'rankcer',
    badge:'<div class="rankbig" style="color:'+col+'">'+rank.code+'</div>',
    kicker:'RANK UP',
    title:'<span class="rankname" style="color:'+col+'">'+esc(rank.name).toUpperCase()+'</span>',
    sub:esc(state.hero.name)+' hit Level '+lv+' and earned a new class.',
    rows:['<span class="ri" aria-hidden="true">🎖</span><span class="rt"><b>Rank badge added</b></span>'].concat(lr.rows),
    primary:{label:'Rise',act:'closeOverlay()'}
  });
}
function defeatScreen(res){
  track('defeated',{coins_lost:(res&&res.cost)||0});
  SND.dmg(); shake(); hurtBar(); if(!reduceMotion()) sparks('💀');
  var cost=(res&&res.cost)||0, rows=[];
  if(cost>0) rows.push(cerRow('💰','You lost '+cost+' coins in the fall'));
  rows.push(cerRow('⚖️','While downed: half XP, no coins','Nothing you built is lost. No levels, no streak.'));
  rows.push(cerRow('🛏️','Rest back to full HP to rise','Sleep well, or heal at the Hotel.'));
  ceremony({
    cls:'defeat',
    badge:cerBadge('💀'),
    kicker:'DEFEATED',
    title:'You are downed',
    sub:'The monsters dragged you down.',
    rows:rows,
    primary:{label:'Go rest',act:'closeOverlay();goMarket(\'hotel\')'},
    secondary:{label:'Not now',act:'closeOverlay()'}
  });
}
function riseScreen(cb){
  SND.rankup(); confetti(true); if(!reduceMotion()){ setTimeout(function(){confetti(true);},400); }
  ceremony({
    cls:'daywon',
    badge:'<span class="cer-flame" aria-hidden="true">🔥</span>',
    kicker:'YOU ROSE AGAIN',
    title:'Back to full strength',
    rows:[cerRow('🔥','Comeback #'+((cb&&cb.comebacks)||1)), cerRow('✨','+'+((cb&&cb.xp)||0)+' XP comeback bonus')],
    primary:{label:'Rise',act:'closeOverlay()'}
  });
}
function maybeRise(){
  if(state.hero.downed && state.hero.hp>=RPG.maxHpOf(state)){
    var cb=RPG.rise(state); persist(); render();
    if(cb && cb.comeback){ riseScreen(cb); }
    return true;
  }
  return false;
}
function chestScreen(res){
  SND.chest(); confetti();
  var coinsOn=sysOn('rewards');
  var rows=[cerRow('✨','+'+res.xp+' XP')];
  if(coinsOn) rows.push(cerRow('💰','+'+res.coins+' coins'));
  if(res.loot){
    confetti(true);
    /* .lootline marks the rare drop; a test finds the loot through it */
    if(res.loot.type==='jackpot') rows.push(cerRow('🧞','<span class="lootline gold">Coin jackpot'+(coinsOn?': +'+res.loot.coins+' bonus coins':'')+'</span>',coinsOn?'':'Waiting for you when the Market opens'));
    else if(res.loot.type==='potion') rows.push(cerRow('🧪','<span class="lootline">Rare drop: Focus Elixir</span>','Drink it any day for double XP'));
    else if(res.loot.type==='frame') rows.push(cerRow('🖼','<span class="lootline" style="color:'+res.loot.frame.color+'">Rare drop: '+esc(res.loot.frame.name)+' frame</span>','Equip it on your avatar'));
  }
  ceremony({
    badge:cerBadge('🎁'),
    kicker:'DAILY CHEST',
    title:'All dailies cleared',
    rows:rows,
    primary:{label:'Nice',act:'closeOverlay()'}
  });
}
function usePotion(){
  var r=RPG.usePotion(state); persist(); render();
  if(r){ SND.chest(); sparks('🧪'); toast('🧪 <span class="p">Focus Elixir: XP ×'+r.mult+' for the rest of today</span>'); }
}
function closeOverlay(){
  var ov=$('#overlay'); ov.className='';
  ov.setAttribute('role','status'); ov.removeAttribute('aria-modal'); ov.removeAttribute('aria-label');
  render(); cerPump();
}
/* Is a staged game system open for this hero? One short name for the check
   every screen makes before drawing the Market, HP, monsters, the boss or the
   leaderboard. With no hero yet (the wizard) nothing is open. */
function sysOn(id){ return !!state && RPG.isUnlocked(state,id); }

/* ---------- rendering ---------- */
/* Both parts are typed by the user (life-area name and its emoji override) and
   both callers drop the result straight into HTML, so escape here, once. */
/* "300xp/150💰" in copy, without the coin half while the Market is still
   closed (staged heroes): coins are earned quietly until then */
function payTxt(xp,c){ return xp+'xp'+(sysOn('rewards')?'/'+c+'💰':''); }
/* a life area as "🧠 Mind", or just "Mind" with plain (a row whose title already
   leads with its own icon, so the area does not add a second one) */
function skillName(id, plain){ var s=state.skills.find(function(k){return k.id===id;}); return s? (plain?'':esc(s.icon)+' ')+esc(s.name) : null; }

/* The compact header: two slim rows on a phone, one line from 860px up.
   Row 1 is identity (avatar, name, rank, level, coins, streak), row 2 is the
   two bars. Anything that is not glanceable every single screen belongs in the
   Hero sheet (openCharacter), not here: the header is what stands between the
   user and the first real card on Today. Every selector below is under test:
   .avatar keeps its aria-label and openCharacter, .rank keeps role/tabindex,
   .bar.hp keeps role/tabindex and openDefeatInfo, #coinCounter is where
   flyCoins() lands, and hurtBar() flashes .bar.hp. */
/* ---------- the avatar frame ----------
   An equipped frame (RPG FRAMES in core.js: a colour and a paler glow) draws
   as two layers around the avatar, both in styles.css under .avwrap:
   - a soft blurred halo that turns once every 4 s and breathes in strength
     on its own 2.2 s rhythm, so it reads alive rather than spinning;
   - a crisp 2px ring over the avatar's border with a light running around it.
   With reduced motion both stop and the frame is a still double ring.
   The header is rebuilt on every render, which would restart the turn from
   0 each time and make the ring jump: the negative delays (--avd, --avb)
   start each new ring where the clock says the old one was.
   `r` is the avatar's corner radius in px, so the ring follows its shape.
   Unframed, the avatar is returned untouched. */
function avFrame(h,r,avatarHtml){
  var fr=h.frame?RPG.frameById(h.frame):null;
  if(!fr) return avatarHtml;
  var t=Date.now();
  return '<div class="avwrap framed'+(h.downed?' downed':'')+'" style="--fc:'+fr.color+';--fg:'+fr.glow+';--avr:'+r+'px;--avd:-'+((t%4000)/1000)+'s;--avb:-'+((t%4400)/1000)+'s">'+
    '<span class="avring" aria-hidden="true"></span>'+avatarHtml+'</div>';
}
function renderHUD(){
  var h=state.hero, need=RPG.xpForLevel(h.level), r=RPG.rankFor(h.level);
  var col=RANK_COLORS[r.code]||'var(--gold)';
  var maxHp=RPG.maxHpOf(state);
  var fr=h.frame?RPG.frameById(h.frame):null;
  /* a frame draws as a ring around the avatar (avFrame); unframed, the
     border takes the rank's colour as before */
  var avStyle='border-color:'+(fr?fr.color:col);
  var asc=(h.ascension||0)>0?'<span class="season" title="Season '+h.ascension+' - you have ascended '+h.ascension+' time'+(h.ascension===1?'':'s')+'">✦ S'+h.ascension+'</span>':'';
  var cloudChip=cloudOn()
    ?(cloudSyncErr
      ?'<span class="cloudchip err" title="Last cloud save failed - tap to retry" onclick="event.stopPropagation();cloudSyncNow()">⚠ retry</span>'
      :'<span class="cloudchip on" title="Cloud sync on - tap for status" onclick="event.stopPropagation();openSettings()">☁✓</span>')
    :'';
  var buffM=RPG.buffXpMult(state);
  var buff=buffM>1?'<span class="buffpill" title="Focus Elixir active - XP boosted for the rest of today">🧪 ×'+(+buffM.toFixed(2))+'</span>':'';
  var hpPct=Math.max(0,Math.min(100,h.hp/maxHp*100));
  $('#hud').innerHTML=
    '<div class="hdrow">'+
      avFrame(h,14,'<div class="avatar'+(fr?' framed':'')+(h.downed?' downed':'')+'" style="'+avStyle+'" role="button" tabindex="0" onclick="openCharacter()" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();openCharacter()}" title="Your hero: rank, title, HP and life areas" aria-label="Customize character">'+avHtml(h.avatar)+'</div>')+
      /* the hero banner (look A): the name alone on line 1 so it never gets
         cut, the earned title on line 2, level and rank on line 3. The coins
         and streak stay on the right. */
      '<div class="who"><div class="name"><span class="nm">'+esc(h.name)+'</span>'+asc+cloudChip+'</div>'+
        /* the earned title (RPG.bestTitle) */
        (h.title?'<div class="htitle">✦ '+esc(h.title)+'</div>':'')+
        '<div class="hlv"><span class="lvl">LV.'+h.level+'</span>'+
        '<span class="rank" role="button" tabindex="0" style="color:'+col+';border-color:'+col+';cursor:pointer" title="Rank '+r.code+', '+esc(r.name)+' - see all ranks & how prestige works" aria-label="Rank '+r.code+', '+esc(r.name)+'. See all ranks and how prestige works" onclick="openRanks()" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();openRanks()}">'+r.code+'</span>'+
        '<span class="hrank">'+esc(r.name)+'</span></div></div>'+
      '<div class="side">'+
        (h.woundedOn===RPG.todayKey()?'<span class="wound" title="Wounded today: you earn half XP until you heal">🩸 wounded</span>':'')+
        buff+
        /* no purse before the Market opens (staged heroes): see fx() */
        (sysOn('rewards')?'<span class="coin" id="coinCounter" title="Coins to spend in Rewards">💰 '+h.coins+'</span>':'')+
        /* no "0" in the corner on day one: the pill appears with the first day kept */
        (h.streak>0||(h.shields||0)>0?'<span class="flame" id="streakPill" title="'+h.streak+' day streak'+((h.shields||0)>0?' - a Streak Shield is held':'')+'">🔥 '+h.streak+((h.shields||0)>0?' <span aria-label="Streak Shield held">🛡</span>':'')+'</span>':'')+
      '</div>'+
    '</div>'+
    '<div class="bars">'+
      '<div class="bar xp"><i style="width:'+Math.min(100,h.xp/need*100)+'%"></i><b>XP '+h.xp+' / '+need+'</b></div>'+
      /* no HP bar until HP and monsters open (and never in Calm) */
      (sysOn('stakes')?'<div class="bar hp'+(h.hp>=maxHp?' full':'')+'" role="button" tabindex="0" style="cursor:pointer" title="Health '+h.hp+' of '+maxHp+' - what happens if my HP hits zero?" aria-label="Health '+h.hp+' of '+maxHp+'. Learn what happens at zero HP." onclick="openDefeatInfo()" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();openDefeatInfo()}"><i style="width:'+hpPct+'%"></i></div>':'')+
    '</div>';
  hudMotion(h, need);
}
/* The header is rebuilt from scratch on every render, so on its own nothing in
   it can animate: a new XP bar would simply appear at its new width. hudPrev
   remembers the last values drawn, and this compares them with the new ones:
   the XP bar grows from where it was, and the streak pill pulses on the first
   action of a day. Same hero and same level only, so loading another save or
   levelling up (the bar wraps to zero) never animates backwards. Purely
   visual: delete this function and the header still shows the right numbers. */
var hudPrev=null;
function hudMotion(h, need){
  var now={name:h.name, level:h.level, xpPct:Math.min(100,h.xp/need*100), streak:h.streak};
  var prev=hudPrev; hudPrev=now;
  if(!prev || !window.FX || prev.name!==now.name) return;
  if(prev.level===now.level && now.xpPct>prev.xpPct) FX.grow($('#hud .bar.xp>i'), prev.xpPct);
  if(now.streak>prev.streak) FX.bump($('#streakPill'),'fx-ignite');
}

function renderSkills(){
  var html = state.skills.map(function(s){
    var need=RPG.skillXpForLevel(s.level);
    var tier=RPG.skillTier(s.level);
    var tierChip=tier.name?'<span class="tier" title="'+tier.name+' - +'+Math.round((tier.xp-1)*100)+'% XP'+(tier.coins>1?', +'+Math.round((tier.coins-1)*100)+'% coins':'')+' on this area’s actions">'+tier.name+'</span>':'';
    /* what feeds this area: every quest and habit tagged with it */
    var nq=state.quests.filter(function(q){ return q.skillId===s.id && (!q.doneOn||q.recurring); }).length;
    var nh=state.habits.filter(function(h){ return h.skillId===s.id && h.type==='good'; }).length;
    var feeds=(nq||nh)?(nq?nq+' quest'+(nq===1?'':'s'):'')+(nq&&nh?' · ':'')+(nh?nh+' habit'+(nh===1?'':'s'):''):'Nothing feeds it yet';
    return '<div class="skillcard"><div class="t"><span>'+esc(s.icon)+' '+esc(s.name)+'</span><small>Lv.'+s.level+'</small></div>'+
      '<div class="bar"><i style="width:'+Math.min(100,s.xp/need*100)+'%"></i></div>'+
      '<div class="skmeta">'+feeds+'</div>'+tierChip+
      '<button class="del" aria-label="Remove life area" onclick="delSkill(\''+s.id+'\')">✕</button></div>';
  }).join('');
  if(state.skills.length<RPG.MAX_SKILLS) html += '<button class="addskill" onclick="addSkillPrompt()">+ Add a life area</button>';
  $('#skillsRow').innerHTML = html;
}

/* Tab bar. Column 2 is a sprite icon name, not an emoji: emoji render at a
   different size and hue on every platform, which is exactly what a navigation
   bar cannot afford. Emoji stay everywhere they carry meaning (life areas,
   rewards, avatars, monsters, Sage). A name with no matching <symbol> in
   index.html draws nothing, so keep the two in sync.

   Five destinations, no more. Focus and Journal kept their views and their
   go() ids but left the bar: seven buttons on a 375px phone gave every label
   about 50px, which is why the labels were down at 9px. Focus is reached from
   a quest row or from Today, Journal from Today. The ids here are what go()
   receives, so 'market' and 'stats' stay as written even though the labels
   read Rewards and Progress. Renaming an id silently breaks every saved
   onclick string in the app. */
var TABS=[['today','home','TODAY','pri home'],['quests','scroll-text','QUESTS','pri'],['habits','sprout','HABITS','pri'],['market','gift','REWARDS','sec'],['stats','bar-chart-3','PROGRESS','sec']];
function renderTabs(){
  var chest=A.chestStatus(state);
  $('#tabs').innerHTML = TABS.map(function(t){
    /* A running focus session used to light the Focus tab. That tab is gone,
       and #focuspill already follows the user across every screen, so the
       chest is the only thing left worth a dot. */
    var dot=(t[0]==='quests'||t[0]==='today')&&chest.eligible?'<span class="dot"></span>':'';
    /* Rewards carries a small lock until the Market opens (staged heroes).
       The tab still works: it shows what the Market is and what opens it. */
    var lock=(t[0]==='market'&&!sysOn('rewards'))?'<span class="tlock" aria-hidden="true">'+svgIcon('lock','sm')+'</span><span class="sr-only"> (locked)</span>':'';
    /* t-<id> gives each tab its own colour (--tc in styles.css) */
    return '<button class="'+t[3]+' t-'+t[0]+(tab===t[0]?' on':'')+(lock?' locked':'')+'" onclick="go(\''+t[0]+'\')"><span class="ti">'+svgIcon(t[1])+'</span><span class="tl">'+t[2]+'</span>'+dot+lock+'</button>';
  }).join('');
}
/* Focus and Journal are off the tab bar, so each one carries its own way back.
   Without this row the only exit on a phone PWA is the browser gesture, which
   an installed app does not have. go('today') and not history.back(): the app
   never pushes history entries. */
function viewBackHead(title){
  return '<div class="vhead"><button class="btn ghost back" title="Back to Today" aria-label="Back to Today" onclick="go(\'today\')">'+svgIcon('chevron-left')+'</button>'+
    '<h2>'+esc(title)+'</h2></div>';
}
/* Tags every later PostHog event, survey answers included, with the screen
   the tester is on, so feedback says where it was written without asking.
   The value is a fixed tab id (today, quests, focus...), never typed text. */
function trackScreen(t){
  try{ if(window.posthog && typeof window.posthog.register==='function') window.posthog.register({screen:t}); }catch(e){}
}
function go(t){ if(t!==tab) track('screen_viewed',{screen:t}); trackScreen(t); tab=t; pendingNote=null; pendingHours=null; pendingDays=[]; logOpen=false; navAnim=true; render(); }
/* Rewards is one scrolling page now (revamp 7), so shopTab no longer picks
   which grid renders - all three (market/hotel/black) are always on the
   page. It still names which section a link should land on: the "Rest"
   buttons on the defeat/wounded banners call this instead of hand-rolling
   go('market');shopTab=...;render(), and it scrolls the matching #shop-*
   panel into view once the page is up. */
function goMarket(section){
  go('market');
  shopTab=section;
  var el=document.getElementById('shop-'+section);
  if(el) el.scrollIntoView({block:'start'});
}

/* One interface icon, drawn in pixel tiles by art.js. `cls` adds a modifier,
   'sm' for the 14px version used inside meta text. Icons take the surrounding
   text colour (currentColor), so they never need a colour of their own. Named
   svgIcon, not icon, because emptyState() already takes an `icon` argument and
   a shadowed name here would be a silent failure.
   The names on the left are the ones the code has always used (they came from
   the old line-icon set); the right side is the drawing in art.js. A name
   missing from this map falls back to the same name in art.js, then to a
   sparkle, so a typo shows a sparkle instead of nothing. */
var UI_ICON={'scroll-text':'sword','bar-chart-3':'chart','book-open':'book',settings:'gear','chevron-right':'chevR',
  'chevron-left':'chevL','chevron-down':'chevD','trash-2':'trash',coins:'coin',sparkles:'sparkle',zap:'bolt',
  'more-horizontal':'more','arrow-up-right':'upRight'};
function svgIcon(name,cls){
  if(!window.PX) return '';
  return PX.icon(UI_ICON[name]||name,'i'+(cls?' '+cls:''));
}
/* Kept for the creation flows (difficulty is a real choice there, and shows its
   payout). List rows use the meta sentence in questRow instead. */
function diffChip(d){ return '<span class="chip '+d+'">'+RPG.DIFF[d].label+' · '+RPG.DIFF[d].xp+'xp/'+RPG.DIFF[d].coins+'💰</span>'; }
/* illustrated empty state: a friendly scene instead of a bare line of text */
function emptyState(icon,title,hint,cta){
  return '<div class="ebox"><div class="eicon" aria-hidden="true">'+icon+'</div>'+
    '<div class="etitle">'+title+'</div>'+(hint?'<div class="ehint">'+hint+'</div>':'')+(cta||'')+'</div>';
}
function skillOptions(sel){
  return '<option value="">No life area</option>'+state.skills.map(function(s){
    return '<option value="'+s.id+'"'+(sel===s.id?' selected':'')+'>'+esc(s.icon)+' '+esc(s.name)+'</option>';}).join('');
}

/* ---------- presets ---------- */
var PRESETS={
  quest:[
    ['Organize photo library','easy'],['Book a dentist appointment','easy'],['Draft the report outline','normal'],
    ['Deep clean the kitchen','normal'],['Reply to overdue emails','easy'],['Fix that one nagging task','hard'],['Plan the week ahead','easy']
  ],
  good:['Read 20 pages','Gym / 30 min walk','Study / practice 20 min','Plan tomorrow (5 min)','In bed by 23:30','Drink 2L water','Batch-cook Sunday'],
  bad:['Instagram before 1 PM','Doomscrolling','Late-night YouTube','Snoozing alarm','Gaming before work is done'],
  /* market items carry a 6th element, tags: path ids (student/athlete/founder/
     coder/gamer/creative), 'all' for anything universal, or a struggle id
     (phone/procrastination/sleep/junk) the item answers. suggestedRewards()
     in the Rewards screen reads this; hotel/black never needed it so they
     stay 5-wide. Keep the Streak Shield at market[0] - the shield-purchase
     flow (usePreset('shop',0,'market')) and its test depend on that index. */
  shop:{
    market:[['🛡 Streak Shield - auto-saves one missed day',200,0,0,'shield'],
      ['Gaming: 1 hour',60,0,0,null,['gamer','coder']],
      ['Gaming: full evening',150,0,0,null,['gamer']],
      ['1 episode of a series',40,0,0,null,['all']],
      ['Movie night',80,0,0,null,['all']],
      ['Café treat',35,0,0,null,['all']],
      ['Sweet treat',30,0,0,null,['all']],
      ['Takeaway',120,0,0,null,['junk']],
      ['Sleep-in Saturday',100,0,0,null,['sleep','procrastination']],
      ['New game (save up!)',600,0,0,null,['gamer']],
      ['Phone-free evening treat',50,0,0,null,['phone']],
      ['New book',35,0,0,null,['student','creative']],
      ['Post-workout treat',45,0,0,null,['athlete']],
      ['New tool or plugin',90,0,0,null,['coder','founder']],
      ['Night out with friends',150,0,0,null,['founder','student']]],
    hotel:[['Power nap (20 min)',25,15],['Walk outside',15,10],['Long shower / bath',40,20],['Full rest evening',90,40],['Massage / spa',200,60]],
    black:[['Instagram before 1 PM (1h)',120,0,8],['Gaming before work is done (1h)',100,0,8],['Junk food feast',90,0,10],['Netflix past midnight',110,0,12],['Skip-the-gym pass',70,0,6]]
  }
};
/* tabId picks which PRESETS.shop.{market,hotel,black} array a 'shop' kind
   reads; the other kinds (quest/good/bad) ignore it. Rewards now shows all
   three shop forms on one page at once, so each one passes its own tabId
   instead of relying on the single shared shopTab global. Omitting tabId
   (the Quests/Habits call sites below never pass one) falls back to shopTab
   for backward compatibility. */
function presetChips(kind,tabId){
  var arr = kind==='shop' ? PRESETS.shop[tabId||shopTab] : PRESETS[kind];
  var chips = arr.map(function(p,i){
    return '<button onclick="usePreset(\''+kind+'\','+i+(kind==='shop'?',\''+(tabId||shopTab)+'\'':'')+')">+ '+esc(kind==='quest'||kind==='shop'?p[0]:p)+(kind==='shop'?' · '+p[1]+'💰':'')+'</button>';
  }).join('');
  return '<div class="presets"><span class="plabel">Quick add</span>'+chips+'</div>';
}
function usePreset(kind,i,tabId){
  if(kind==='quest'){ var p=PRESETS.quest[i]; if(dupe(state.quests,p[0]))return; A.addQuest(state,{title:p[0],diff:p[1]}); }
  if(kind==='good'){ var t=PRESETS.good[i]; if(dupe(state.habits,t))return; A.addHabit(state,{title:t,type:'good'}); }
  if(kind==='bad'){ var t2=PRESETS.bad[i]; if(dupe(state.habits,t2))return; A.addHabit(state,{title:t2,type:'bad'}); }
  if(kind==='shop'){ var tb=tabId||shopTab; var s=PRESETS.shop[tb][i]; if(dupe(state.shop,s[0]))return; A.addShopItem(state,{title:s[0],price:s[1],tab:tb,hp:s[2]||0,dmg:s[3]||0,special:s[4]||null}); }
  persist(); render();
}
function dupe(list,title){ return list.some(function(x){return x.title===title;}); }

/* "due Fri" reads; "due 2026-09-25" does not. Inside a week it is the
   weekday; further out a weekday name would be ambiguous, so it is the month
   and day ("due Dec 24"), with the year only when it is not this year. */
function dueLabel(due,today){
  if(due<today) return 'late';
  if(due===today) return 'due today';
  var d=new Date(due+'T00:00:00'), now=new Date(today+'T00:00:00');
  var days=Math.round((d-now)/86400000);
  if(isNaN(days)) return 'due '+due;
  if(days===1) return 'due tomorrow';
  if(days<7) return 'due '+DOW[d.getDay()];
  var o={month:'short',day:'numeric'}; if(d.getFullYear()!==now.getFullYear()) o.year='numeric';
  return 'due '+d.toLocaleDateString('en-US',o);
}
/* A quest row shows ONE meta sentence ("Hard, Work, every day") and at most one
   state chip. The old row stacked up to five coloured chips, which is five
   things asking for attention on a line whose real job is the title and the
   Clear button. The payout lives in the tooltip and in the toast on completion.
   Do not add a second chip here: pick the more urgent state instead. */
function questRow(q){
  var today=RPG.todayKey(), done=q.doneOn===today || (!q.recurring && q.doneOn);
  var activeToday=RPG.questActiveOn(q,new Date());
  var d=RPG.DIFF[q.diff], bits=[], chip='';
  if(q.diff==='hard'||q.diff==='epic') bits.push(d.label);
  if(q.due){
    var lbl=dueLabel(q.due,today);
    if(lbl==='late') chip='<span class="chip late">Late</span>';
    else if(lbl==='due today') chip='<span class="chip due">Due today</span>';
    else bits.push(esc(lbl));   // an unparseable date comes back as-is: migrate clears bad ones, esc() is the second guard
  }
  /* a step drawn on Today (the plan, Now) says which main quest it belongs to;
     on the Quests tab steps live inside their goal card and never come here.
     One context is enough: the main quest wins over the life area. */
  var stepOf=q.main?state.goals.find(function(g){return g.id===q.main;}):null;
  if(stepOf) bits.push('🏆 '+esc(stepOf.title));
  else if(q.skillId&&skillName(q.skillId)) bits.push(skillName(q.skillId, !ROW_ICONS || !!questIcon(q.title)));   // plain name: no icon repeated down the list
  /* on Today everything listed is due today, so the repeat rule is left out */
  if(q.recurring && tab!=='today'){
    bits.push(q.days&&q.days.length
      ? MON_ORDER.filter(function(n){return q.days.indexOf(n)>=0;}).map(function(n){return DOW[n];}).join(' ')
      : 'every day');
  }
  if((q.focusMin||0)>0) bits.push(fmtHm(q.focusMin)+' focused');
  var dormant=q.recurring && !activeToday;
  if(dormant) bits.unshift('not today');
  var meta=(bits.length||chip)?'<div class="meta" title="'+d.label+': '+d.xp+' XP'+(sysOn('rewards')?', '+d.coins+' coins':'')+'">'+chip+bits.join(' · ')+'</div>':'';
  return '<div class="item q'+(done?' done':'')+(dormant?' dormant':'')+(flashIds[q.id]?' fresh':'')+'">'+
    tickHtml(done, dormant, 'doQuest(\''+q.id+'\')', 'Clear '+q.title)+
    '<div class="grow"><div class="title">'+subjIcon(q.title)+esc(q.title)+'</div>'+meta+'</div>'+
    moreBtn('q',q.id,'quest')+'</div>';
}
/* The row control on the left of every quest, step and habit. One tap clears.
   A cleared row shows a filled check (with "Done today" for screen readers),
   a daily that is not on today's schedule shows an empty dashed tile. It is a
   real <button class="btn tick">, so lockDraft() can still focus the first
   control of the plan with '.item .btn'. */
function tickHtml(done, dormant, act, label, cls){
  if(done) return '<span class="tick on'+(cls?' '+cls:'')+'">'+svgIcon('check')+'<span class="sr-only">Done today</span></span>';
  if(dormant) return '<span class="tick off'+(cls?' '+cls:'')+'" title="Scheduled for another day"></span>';
  return '<button type="button" class="btn tick'+(cls?' '+cls:'')+'" onclick="'+act+'" aria-label="'+esc(label)+'"></button>';
}
/* The one ⋯ button a row keeps. Everything else a row used to show (Focus,
   upgrade, edit, delete, the payout) opens from here, in rowMenu(). */
function moreBtn(kind,id,what){
  return '<button type="button" class="btn ghost more" aria-label="More for this '+what+'" title="More" onclick="rowMenu(\''+kind+'\',\''+id+'\')">'+svgIcon('more-horizontal')+'</button>';
}
/* The small sheet behind ⋯. kind is q (quest or step), h (good habit),
   m (monster) or g (main quest). Each entry closes the sheet first and then
   calls the same function the old row button called, so editing, deleting
   and focusing behave exactly as before. */
function rowMenu(kind,id){
  var acts=[], head='', info='';
  function a(icon,label,call,cls){ acts.push('<button type="button" class="rmact'+(cls?' '+cls:'')+'" onclick="closeModal();'+call+'">'+svgIcon(icon)+'<span>'+label+'</span></button>'); }
  if(kind==='q'){
    var q=state.quests.find(function(x){return x.id===id;}); if(!q) return;
    var done=q.doneOn===RPG.todayKey()||(!q.recurring&&q.doneOn), active=RPG.questActiveOn(q,new Date()), d=RPG.DIFF[q.diff];
    head=esc(q.title); info=d.label+' · '+payTxt(d.xp,d.coins)+((q.focusMin||0)>0?' · '+fmtHm(q.focusMin)+' focused':'');
    if(!done&&(!q.recurring||active)) a('timer','Focus on it','focusOnQuest(\''+id+'\')');
    if(!q.recurring&&!done&&!q.main) a('arrow-up-right','Make it a main quest','promoteQ(\''+id+'\')');
    if(!q.main) a('folder',q.folder?'Move to another folder':'Move to a folder','folderPicker(\'q\',\''+id+'\')');
    a('pencil','Edit','editQuestModal(\''+id+'\')');
    a('trash-2','Delete','delQuest(\''+id+'\')','danger');
  } else if(kind==='h'||kind==='m'){
    var h=state.habits.find(function(x){return x.id===id;}); if(!h) return;
    head=esc(h.title);
    if(kind==='m'){ var cd=A.cleanDays(h); info=cd+' day'+(cd===1?'':'s')+' clean · best '+Math.max(h.bestClean||0,cd)+' · slips '+h.slips; }
    else info=(h.target>=7?'Every day':h.target+'× a week')+' · '+(h.target<7?A.weekStreak(h)+' week streak':h.streak+' day streak');
    a('pencil','Edit','editHabitModal(\''+id+'\')');
    a('trash-2','Delete','delHabit(\''+id+'\')','danger');
  } else if(kind==='g'){
    var g=state.goals.find(function(x){return x.id===id;}); if(!g) return;
    var p=A.goalProgress(state,g.id);
    head='🏆 '+esc(g.title);
    if(g.doneOn) info='Finished '+dayShort(g.doneOn)+(p.total?' · '+p.total+' step'+(p.total===1?'':'s'):'');
    else { info=p.done+' of '+p.total+' steps done · completing pays '+payTxt(300,150); a('check','Complete it','doGoal(\''+id+'\')'); }
    a('folder',g.folder?'Move to another folder':'Move to a folder','folderPicker(\'g\',\''+id+'\')');
    a('pencil','Edit','editGoalModal(\''+id+'\')');
    a('trash-2','Delete','delGoal(\''+id+'\')','danger');
  } else if(kind==='f'){
    var fo=(state.folders||[]).find(function(x){return x.id===id;}); if(!fo) return;
    head=esc(fo.name); info='Deleting a folder keeps its quests: they go back to their usual sections.';
    if(unfiledCount()) a('plus','Add quests','folderFill(\''+id+'\')');
    a('pencil','Rename','folderRename(\''+id+'\')');
    a('trash-2','Delete the folder','delFolder(\''+id+'\')','danger');
  } else return;
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box rowmenu"><div class="rmhead">'+head+'</div>'+(info?'<div class="rminfo">'+info+'</div>':'')+
    '<div class="rmacts">'+acts.join('')+'</div>'+
    '<button type="button" class="btn ghost wide" onclick="closeModal()">Cancel</button></div>';
  m.setAttribute('aria-label','Options');
  var f=m.querySelector('.rmact'); if(f&&f.focus){ try{ f.focus(); }catch(e){} }
}
function chestChip(){
  var c=A.chestStatus(state);
  if(c.total===0) return '';
  if(c.claimed) return '<span class="chestchip claimed">🎁 claimed ✓</span>';
  if(c.eligible) return '<button class="chestchip ready" onclick="claimChest()">🎁 OPEN CHEST!</button>';
  return '<button class="chestchip" onclick="openChestPreview()" title="What could be inside?">🎁 '+c.done+'/'+c.total+'</button>';
}
/* A small progress ring, the Focus ring's technique at chip size. Starts at
   12 o'clock (the rotate), which the Focus ring does not need because it
   counts down. No id on the foreground circle on purpose: checkFocus() finds
   the Focus ring by #ringFg, and a second element with that id would make the
   countdown redraw the wrong circle. `w` is the stroke width (3.5 at chip size,
   6 on the Progress rings) and `cls` an extra class on the svg; the Progress
   test counts its three rings by that class, so it goes on the svg itself. */
function miniRing(pct,size,stroke,w,cls){
  w=w||3.5;
  var r=(size-w)/2, c=size/2, C=2*Math.PI*r;
  pct=Math.max(0,Math.min(1,pct||0));
  return '<svg class="ring'+(cls?' '+cls:'')+'" width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" aria-hidden="true" focusable="false">'+
    '<circle cx="'+c+'" cy="'+c+'" r="'+r+'" fill="none" stroke="var(--line)" stroke-width="'+w+'"/>'+
    '<circle cx="'+c+'" cy="'+c+'" r="'+r+'" fill="none" stroke="'+stroke+'" stroke-width="'+w+'" stroke-linecap="round" stroke-dasharray="'+C+'" stroke-dashoffset="'+(C*(1-pct))+'" transform="rotate(-90 '+c+' '+c+')"/></svg>';
}
/* The chest on Today: the same three states as chestChip() (counting, ready,
   claimed) drawn as a ring with a label. The label keeps the .chestchip class
   and its .ready / .claimed states because the tests, and the tab-bar dot,
   read the chest through those. The tap does what the chip does: preview
   while counting, claim when ready. */
function chestRing(){
  var c=A.chestStatus(state);
  if(c.total===0) return '';
  var pct=c.total?c.done/c.total:0;
  if(c.claimed) return '<span class="chestring claimed" title="Chest claimed today">'+miniRing(1,30,'var(--good)')+'<span class="chestchip claimed">🎁 claimed</span></span>';
  if(c.eligible) return '<button class="chestring ready" onclick="claimChest()" aria-label="All dailies cleared. Open the chest">'+miniRing(1,30,'var(--brand)')+'<span class="chestchip ready">🎁 Open</span></button>';
  /* while counting, the gift sits inside the ring and the fraction is left
     out: Now's own count says the same number right beside it. The count is
     in the label and in the preview a tap opens. */
  return '<button class="chestring count" onclick="openChestPreview()" title="Daily chest: '+c.done+' of '+c.total+' dailies. What could be inside?" aria-label="Daily chest, '+c.done+' of '+c.total+' dailies cleared. See what is inside">'+miniRing(pct,30,'var(--brand)')+'<span class="chestchip">🎁</span></button>';
}
/* peek inside: what the chest can drop today, with live odds (Fortune shifts them) */
function openChestPreview(){
  var c=A.chestStatus(state);
  var lucky=RPG.boonCount(state,'fortune')>0;
  var jack=lucky?20:14, pot=lucky?18:12, fr=lucky?12:8;
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2>🎁 DAILY CHEST</h2>'+
    '<div class="hint">Clear <b>all '+c.total+'</b> of today’s dailies ('+c.done+'/'+c.total+' done) and the chest opens. Inside:</div>'+
    '<div class="ranklist" style="margin-top:10px">'+
      /* coin amounts only once the Market is open (staged heroes) */
      (sysOn('rewards')
        ?'<div class="rankrow"><span class="rk" style="color:var(--gold);border-color:var(--gold)">💰</span><div class="grow"><b>25 XP + 20-50 coins</b> - every chest, guaranteed</div><span class="rl">100%</span></div>'+
         '<div class="rankrow"><span class="rk" style="color:var(--gold);border-color:var(--gold)">🧞</span><div class="grow"><b>Coin jackpot</b> - an extra 40-100 💰 on top</div><span class="rl">'+jack+'%</span></div>'
        :'<div class="rankrow"><span class="rk" style="color:var(--gold);border-color:var(--gold)">✨</span><div class="grow"><b>25 XP</b> - every chest, guaranteed</div><span class="rl">100%</span></div>')+
      '<div class="rankrow"><span class="rk" style="color:var(--skill);border-color:var(--skill)">🧪</span><div class="grow"><b>Focus Elixir</b> - ×2 XP for a whole day</div><span class="rl">'+pot+'%</span></div>'+
      '<div class="rankrow"><span class="rk" style="color:var(--hp);border-color:var(--hp)">🖼</span><div class="grow"><b>Glowing avatar frame</b> - rare cosmetic, collect all 6</div><span class="rl">'+fr+'%</span></div>'+
    '</div>'+
    (lucky?'<div class="hint" style="margin-top:8px">🍀 Fortune boon active - the good stuff drops more often.</div>':'')+
    '<div class="setrow" style="margin-top:14px"><button class="btn go" onclick="closeModal()">Back to the grind</button></div></div>';
}

/* main quest card with nested steps */
function goalCard(g){
  var p=A.goalProgress(state,g.id), pct=p.total?Math.round(p.done/p.total*100):0;
  var steps=state.quests.filter(function(q){return q.main===g.id && !q.recurring;});
  /* the card shows the next three open steps; "Show all" opens the rest and
     the finished ones. goalOpen survives re-renders, so clearing a step from
     the open list does not snap it shut. */
  var all=!!goalOpen[g.id];
  var open=steps.filter(function(q){return !q.doneOn;});
  var shown=all?steps:open.slice(0,3);
  var more=steps.length-shown.length;
  var finished=p.total>0&&p.done===p.total;
  return '<div class="goal'+(flashIds[g.id]?' fresh':'')+'"><div class="t"><div class="title">🏆 '+esc(g.title)+'</div>'+moreBtn('g',g.id,'main quest')+'</div>'+
    (g.note?'<div class="hint">'+esc(g.note)+'</div>':'')+
    '<div class="bar"><i style="width:'+pct+'%"></i></div>'+
    /* no percentage: the bar right above already shows it. The main quest's
       own deadline sits at the end of this line, the way a step's date sits
       at the end of its row: red when late, orange today or tomorrow. */
    '<div class="pct"><span>'+p.done+'/'+p.total+' steps</span>'+goalDueHtml(g)+'</div>'+
    goalFocusHtml(g)+
    '<div class="steps">'+stepsHtml(g.id,shown)+'</div>'+
    (more>0?'<button type="button" class="btn ghost small stepsmore" onclick="goalOpen[\''+g.id+'\']=true;render()">Show all '+steps.length+' steps</button>'
      :(all&&steps.length>3?'<button type="button" class="btn ghost small stepsmore" onclick="goalOpen[\''+g.id+'\']=false;render()">Show less</button>':''))+
    (finished?'<button class="btn go wide" onclick="doGoal(\''+g.id+'\')">Complete · '+payTxt(300,150)+'</button>':'')+
    addForm('step_'+g.id,'Add a step',
      /* name, difficulty and date, then the optional phase, then Add: the
         button comes last so on a phone (where the row stacks) the phase is
         filled before Add, not after it. Enter in the name adds too. */
      '<div class="stepadd"><input id="step_'+g.id+'" placeholder="Next step…" onkeydown="if(event.key===\'Enter\'){event.preventDefault();addStep(\''+g.id+'\')}">'+
      '<select id="stepd_'+g.id+'" aria-label="Difficulty"><option value="easy">Easy</option><option value="normal" selected>Normal</option><option value="hard">Hard</option><option value="epic">Epic</option></select>'+
      '<input type="date" id="stepdue_'+g.id+'" title="Due date (optional)" aria-label="Due date"></div>'+
      phaseField('stepph_'+g.id,g.id,stepPhase[g.id]||'','stepPhase[\''+g.id+'\']=this.value')+
      '<button class="btn go small stepgo" onclick="addStep(\''+g.id+'\')">Add step</button>')+'</div>';
}
/* ---------- phases on a main quest's steps ----------
   Optional stages ("Research", "Build", "Launch"). A goal whose steps carry
   no phase draws exactly as before: one flat list, no headings. Once any
   step has one, the steps shown on the card are drawn under a small heading
   per phase, in the order the phases first appear (A.goalPhases), with the
   steps that have none under "Ungrouped" last. Only the drawing groups:
   which steps are shown (the next three open, or all) and the X/Y steps bar
   stay goal-wide. */
function stepsHtml(gid,shown){
  var phases=A.goalPhases(state,gid);
  if(!phases.length) return shown.map(stepRow).join('');
  var out='';
  phases.forEach(function(ph){
    var rows=shown.filter(function(q){ return q.phase===ph; });
    if(rows.length) out+='<div class="sphase">'+esc(ph)+'</div>'+rows.map(stepRow).join('');
  });
  var loose=shown.filter(function(q){ return !q.phase || phases.indexOf(q.phase)<0; });
  if(loose.length) out+='<div class="sphase loose">Ungrouped</div>'+loose.map(stepRow).join('');
  return out;
}
/* The phase you last typed or picked in a goal's Add a step, kept for the
   next step (this visit only), so five Build steps mean typing Build once. */
var stepPhase={};
/* A phase box with the goal's existing phases as chips under it: a tap
   fills the box, so a phase is never retyped. The chips are picked by
   position in A.goalPhases (phasePick), so no phase text goes into an
   onclick. `keep` is the oninput code that remembers the value. */
function phaseField(inputId,gid,val,keep){
  var phases=A.goalPhases(state,gid);
  return '<div class="phaserow"><input id="'+inputId+'" maxlength="24" value="'+esc(val)+'" placeholder="Phase, optional (Research, Build…)" aria-label="Phase (optional)"'+
      (keep?' oninput="'+keep+'"':'')+'>'+
    (phases.length?'<div class="phchips" role="group" aria-label="Phases on this main quest">'+phases.map(function(ph,j){ var on=ph===val;
      return '<button type="button" class="phchip'+(on?' on':'')+'" aria-pressed="'+on+'" onclick="phasePick(\''+inputId+'\',\''+gid+'\','+j+')">'+esc(ph)+'</button>'; }).join('')+'</div>':'')+
  '</div>';
}
function phasePick(inputId,gid,j){
  var ph=A.goalPhases(state,gid)[j]; if(ph==null) return;
  var el=$('#'+inputId); if(!el) return;
  el.value=(el.value===ph)?'':ph;   // tapping the picked phase again clears it
  if(inputId==='stepph_'+gid) stepPhase[gid]=el.value;
  var row=el.parentNode; if(row) [].forEach.call(row.querySelectorAll('.phchip'),function(b,k){ var on=A.goalPhases(state,gid)[k]===el.value; b.classList.toggle('on',on); b.setAttribute('aria-pressed',String(on)); });
}
/* ---------- finished main quests ----------
   A completed main quest used to vanish everywhere but the log. It now sits
   in a folded "Completed" list where it lived: in its folder, or under Main
   quests when it is not filed. Newest first. doneOpen remembers which lists
   are open for this visit only, so every list starts folded. */
var doneOpen={};
function dayShort(key){
  /* returns '' for anything that is not a real day: the result goes into
     innerHTML unescaped, so it must never echo its input back */
  var d=new Date(key+'T00:00:00'); if(isNaN(d.getTime())) return '';
  var o={month:'short',day:'numeric'}; if(d.getFullYear()!==new Date().getFullYear()) o.year='numeric';
  return d.toLocaleDateString('en-US',o);
}
function doneGoalRow(g){
  var p=A.goalProgress(state,g.id), bits=['Finished '+dayShort(g.doneOn)];
  if(p.total) bits.push(p.total+' step'+(p.total===1?'':'s'));
  if(g.focusMin) bits.push(fmtHm(g.focusMin)+' of focus');
  return '<div class="item gdone"><span class="gdoneic" aria-hidden="true">🏆</span>'+
    '<div class="grow"><div class="title">'+esc(g.title)+'</div><div class="meta">'+bits.join(' · ')+'</div></div>'+
    moreBtn('g',g.id,'finished main quest')+'</div>';
}
/* key names the list in doneOpen: 'main', or 'f_' plus a folder id (an id
   migrate has checked is letters, digits, _ or -) */
function doneFold(list,key){
  if(!list.length) return '';
  list=list.slice().sort(function(a,b){ return a.doneOn<b.doneOn?1:a.doneOn>b.doneOn?-1:0; });
  return '<details class="fold gdonefold"'+(doneOpen[key]?' open':'')+' ontoggle="doneOpen[\''+key+'\']=this.open">'+
    '<summary>'+svgIcon('chevron-down','sm')+'<span>Completed</span><span class="cnt">'+list.length+'</span></summary>'+
    '<div class="gdonelist">'+list.map(doneGoalRow).join('')+'</div></details>';
}
function goalDueHtml(g){
  if(!g.due||g.doneOn) return '';
  var today=RPG.todayKey(), lbl=dueLabel(g.due,today);
  var cls=g.due<today?' late':(lbl==='due today'||lbl==='due tomorrow')?' soon':'';
  return '<span class="gdue'+cls+'" title="Deadline '+esc(g.due)+'">'+svgIcon('calendar','sm')+esc(lbl.charAt(0).toUpperCase()+lbl.slice(1))+'</span>';
}
var goalOpen={};
function stepRow(q){
  var done=!!q.doneOn, today=RPG.todayKey();
  var when=q.due?(done?'':(q.due<today?'<span class="when late">late</span>':'<span class="when">'+esc(dueLabel(q.due,today).replace('due ',''))+'</span>')):'';
  return '<div class="step'+(done?' done':'')+'">'+tickHtml(done,false,'doQuest(\''+q.id+'\')','Clear step '+q.title,'sm')+
    '<div class="grow">'+subjIcon(q.title)+esc(q.title)+(q.diff==='hard'||q.diff==='epic'?' <span class="chip '+q.diff+'">'+RPG.DIFF[q.diff].label+'</span>':'')+'</div>'+when+
    moreBtn('q',q.id,'step')+'</div>';
}
/* A typed add form, folded behind one "+ ..." row. The fields stay in the
   page while folded (the tests and addQuest() read them by id), and which
   folds are open survives re-renders, so adding three dailies in a row does
   not mean reopening the fold each time. */
var openForms={};
/* A closed "+ New ..." row that opens its form. With `explain` (one line
   saying what the thing is) it draws as a dashed card a new player cannot
   miss: .addform.big in styles.css. Without it, it stays the quiet row used
   inside cards (Add a step, Name your own boss). */
function addForm(key,label,inner,explain){
  return '<details class="addform'+(explain?' big':'')+'"'+(openForms[key]?' open':'')+' ontoggle="openForms[\''+key+'\']=this.open"><summary>'+
    (explain?'<span class="afplus">'+svgIcon('plus','sm')+'</span><span class="aftext"><b>'+label+'</b><small>'+explain+'</small></span>':svgIcon('plus','sm')+' '+label)+
    '</summary><div class="form">'+inner+'</div></details>';
}
/* ---------- quest folders ----------
   The user's own groups (School, Admin, Internship...). A folder holds side
   quests, dailies and main quests (a main quest brings its steps). Filed
   items show only in their folder; the usual sections keep the rest. The
   engine side (state.folders, A.addFolder and friends) is in core.js.
   Every id that goes into an onclick here (folder, quest, main quest) is one
   migrate has checked is letters, digits, _ or -. */
function folderForm(){
  return '<div class="row"><input id="fName" maxlength="40" placeholder="School, Admin, Internship…" '+
    'onkeydown="if(event.key===\'Enter\'){event.preventDefault();addFolderUI()}"><button class="btn go" onclick="addFolderUI()">Create</button></div>';
}
/* the folder choice in an add form, only once a folder exists */
function folderSelect(sel){
  var fs=state.folders||[]; if(!fs.length) return '';
  return '<div class="row"><select id="'+sel+'" aria-label="Folder"><option value="">No folder</option>'+
    fs.map(function(f){ return '<option value="'+f.id+'">📁 '+esc(f.name)+'</option>'; }).join('')+'</select></div>';
}
function folderPicked(sel){ var el=$('#'+sel); return (el&&el.value)||null; }
function folderItems(fid){
  return {
    goals:state.goals.filter(function(g){ return !g.doneOn && g.folder===fid; }),
    dailies:state.quests.filter(function(q){ return q.recurring && q.folder===fid; }),
    sides:state.quests.filter(function(q){ return !q.recurring && !q.doneOn && !q.main && q.folder===fid; })
  };
}
/* The quests not in any folder, by kind (the usual sections show these) */
function unfiledItems(){
  return {
    goals:state.goals.filter(function(g){ return !g.doneOn && !g.folder; }),
    dailies:state.quests.filter(function(q){ return q.recurring && !q.folder; }),
    sides:state.quests.filter(function(q){ return !q.recurring && !q.doneOn && !q.main && !q.folder; })
  };
}
function unfiledCount(){ var u=unfiledItems(); return u.goals.length+u.dailies.length+u.sides.length; }
/* Folders are offered at the top of Quests once the list is long enough to
   need them (FOLDER_HINT_AT open quests, main quests and dailies included);
   on a short list the New folder card stays at the foot of Side quests, so
   a new player is not handed a feature before the problem it solves. */
var FOLDER_HINT_AT=6;
function foldersPanel(){
  var fs=state.folders||[];
  if(!fs.length){
    return unfiledCount()>=FOLDER_HINT_AT
      ?'<div class="fintro">'+addForm('folder','New folder',folderForm(),'Group quests that belong together, like School or Admin. Each folder folds away.')+'</div>'
      :'';
  }
  return '<div class="panel folders"><h3>Folders <span class="cnt">'+fs.length+'</span></h3>'+
    fs.map(folderBox).join('')+
    addForm('folder','New folder',folderForm())+'</div>';
}
/* One folder: a card with its own header (folder icon, name, how many,
   ⋯), its quests inside under small kind labels when it holds more than
   one kind, and two ways in at the foot: a new side quest typed here, or
   quests you already have (folderFill). */
function folderBox(f){
  var it=folderItems(f.id), n=it.goals.length+it.dailies.length+it.sides.length;
  var kinds=(it.goals.length?1:0)+(it.dailies.length?1:0)+(it.sides.length?1:0);
  function grp(label,html){ return html&&kinds>1?'<div class="fgl">'+label+'</div>'+html:html; }
  var spare=unfiledCount();
  /* What was finished in this folder. With nothing open left, a folder that
     had work in it reads as done (fdone), not as "Empty for now": the empty
     invitation is only for a folder that never held anything. */
  var finG=state.goals.filter(function(g){ return g.doneOn && g.folder===f.id; });
  var finS=state.quests.filter(function(q){ return !q.recurring && q.doneOn && !q.main && q.folder===f.id; });
  var allDone=!n && (finG.length+finS.length)>0;
  function cnt(c,one,many){ return c?c+' '+(c===1?one:many):''; }
  var doneTxt=[cnt(finG.length,'main quest','main quests'),cnt(finS.length,'side quest','side quests')].filter(function(x){return !!x;}).join(' and ')+' finished';
  /* focus spent on this folder this week and month, the same line a main
     quest card shows (projFocusLine; RPG.focusByProject counts a session for
     the folder it was started on, and for the folder its main quest or quest
     is in now). '' when there is none, so a folder with no focus adds nothing. */
  var ffocus=projFocusLine('folder',f.id);
  return '<details class="fold qfolder"'+(f.open?' open':'')+' ontoggle="folderToggle(\''+f.id+'\',this.open)">'+
    '<summary>'+svgIcon('chevron-down','sm')+'<span class="ficon" aria-hidden="true">'+svgIcon('folder')+'</span><span class="fname">'+esc(f.name)+'</span>'+(allDone?'<span class="cnt fdonecnt" aria-label="All done">'+svgIcon('check','sm')+'</span>':'<span class="cnt">'+n+'</span>')+
      '<button type="button" class="btn ghost more" aria-label="More for this folder" title="More" onclick="event.preventDefault();event.stopPropagation();rowMenu(\'f\',\''+f.id+'\')">'+svgIcon('more-horizontal')+'</button></summary>'+
    '<div class="fbody">'+
      (ffocus?'<div class="ffocus">⏳ '+ffocus+'</div>':'')+
      grp('Main quests',it.goals.map(goalCard).join(''))+grp('Daily quests',it.dailies.map(questRow).join(''))+grp('Side quests',it.sides.map(questRow).join(''))+
      (n?'':allDone
        ?'<div class="fdone"><span class="fdoneic" aria-hidden="true">🏆</span><div class="grow"><b>All done</b><small>'+doneTxt+'</small></div>'+
          (spare?'<button type="button" class="btn small ghost" onclick="folderFill(\''+f.id+'\')">Add more</button>':'')+'</div>'
        :'<div class="fempty"><span>Empty for now.</span>'+(spare?'<button type="button" class="btn small go" onclick="folderFill(\''+f.id+'\')">Add quests</button>':'')+'</div>')+
      doneFold(finG,'f_'+f.id)+
      (n&&spare?'<button type="button" class="linkbtn fmovein" onclick="folderFill(\''+f.id+'\')">'+svgIcon('plus','sm')+' Move quests in</button>':'')+
      addForm('fq_'+f.id,'Add a side quest here','<div class="row"><input id="fqIn_'+f.id+'" placeholder="A task for '+esc(f.name)+'…" '+
        'onkeydown="if(event.key===\'Enter\'){event.preventDefault();addToFolder(\''+f.id+'\')}"><button class="btn go" onclick="addToFolder(\''+f.id+'\')">Add</button></div>')+
    '</div></details>';
}
/* the toggle event also fires when a folder is drawn open, so only a real
   change is saved (otherwise every redraw would queue a cloud save) */
function folderToggle(id,open){
  var f=(state.folders||[]).find(function(x){return x.id===id;});
  if(f && f.open!==open){ A.toggleFolder(state,id,open); persist(); }
}
function addFolderUI(){
  var el=$('#fName'), f=A.addFolder(state, el?el.value:'');
  if(!f){ if(el) el.focus(); return; }
  openForms.folder=false; persist(); render();
  /* a new folder is filled straight away, from the quests you already have */
  if(unfiledCount()) folderFill(f.id);
  else toast('📁 <span class="p">Folder “'+esc(f.name)+'” created</span>');
}
/* Fill a folder: every quest not in a folder yet, as tick rows in three
   groups, so a folder gets its quests in one go instead of one ⋯ menu at a
   time. Opens after New folder, from a folder's ⋯ menu, and from its empty
   state or "Move quests in". The ticks live in fillPick until Add. */
var fillPick={};
function folderFill(fid){
  var f=(state.folders||[]).find(function(x){return x.id===fid;}); if(!f) return;
  fillPick={};
  var u=unfiledItems();
  var groups=[['Main quests',u.goals.map(function(g){ return ['g',g.id,'🏆 '+g.title]; })],
    ['Daily quests',u.dailies.map(function(q){ return ['q',q.id,q.title]; })],
    ['Side quests',u.sides.map(function(q){ return ['q',q.id,q.title]; })]];
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box ffill"><h2>Fill “'+esc(f.name)+'”</h2>'+
    '<p class="ffsub">Tick the quests that belong here. You can move one later from its ⋯ menu.</p>'+
    '<div class="fflist">'+groups.filter(function(g){ return g[1].length; }).map(function(g){
      return '<div class="fflabel">'+g[0]+'</div>'+g[1].map(function(r){
        return '<button type="button" class="ffrow" aria-pressed="false" data-k="'+r[0]+':'+r[1]+'" onclick="folderFillTick(this)">'+
          '<span class="tick sm" aria-hidden="true">'+svgIcon('check','sm')+'</span><span class="fft">'+esc(r[2])+'</span></button>';
      }).join('');
    }).join('')+'</div>'+
    '<div class="setrow"><button type="button" class="btn" onclick="closeModal()">Not now</button>'+
    '<button type="button" class="btn go" id="ffGo" disabled onclick="folderFillSave(\''+fid+'\')">Add quests</button></div></div>';
  m.setAttribute('aria-label','Fill '+f.name);
}
function folderFillTick(el){
  var k=el.getAttribute('data-k'), on=el.getAttribute('aria-pressed')!=='true';
  el.setAttribute('aria-pressed',on?'true':'false');
  if(on) fillPick[k]=1; else delete fillPick[k];
  var n=Object.keys(fillPick).length, go=$('#ffGo');
  if(go){ go.disabled=!n; go.textContent=n?'Add '+n+' quest'+(n===1?'':'s'):'Add quests'; }
}
function folderFillSave(fid){
  var keys=Object.keys(fillPick), f=(state.folders||[]).find(function(x){return x.id===fid;});
  if(!f || !keys.length) return;
  keys.forEach(function(k){ A.setFolder(state,k.slice(0,1)==='g'?'goal':'quest',k.slice(2),fid); });
  A.toggleFolder(state,fid,true);
  fillPick={}; persist(); closeModal(); render();
  toast('📁 <span class="p">'+keys.length+' quest'+(keys.length===1?'':'s')+' moved to “'+esc(f.name)+'”</span>');
}
function addToFolder(fid){
  var el=$('#fqIn_'+fid), t=el?el.value.trim():''; if(!t) return;
  A.addQuest(state,{title:t,diff:'normal',folder:fid}); persist(); render();
  var again=$('#fqIn_'+fid); if(again){ try{ again.focus(); }catch(e){} }
}
/* Move to folder: the folders, "take it out", and a new folder in one go */
function folderPicker(kind,id){
  var it=(kind==='g'?state.goals:state.quests).find(function(x){return x.id===id;}); if(!it) return;
  var fs=state.folders||[];
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box rowmenu fpick"><div class="rmhead">Move to a folder</div><div class="rminfo">'+esc(it.title)+'</div>'+
    '<div class="rmacts">'+fs.map(function(f){ var on=it.folder===f.id;
      return '<button type="button" class="rmact'+(on?' on':'')+'" aria-pressed="'+on+'" onclick="moveToFolder(\''+kind+'\',\''+id+'\',\''+f.id+'\')">'+svgIcon('folder')+'<span>'+esc(f.name)+'</span></button>'; }).join('')+
      (it.folder?'<button type="button" class="rmact" onclick="moveToFolder(\''+kind+'\',\''+id+'\',null)">'+svgIcon('x')+'<span>Take it out of its folder</span></button>':'')+
    '</div>'+
    '<div class="flabel">'+(fs.length?'Or a new folder':'New folder')+'</div>'+
    '<div class="row"><input id="fpNew" maxlength="40" placeholder="School, Admin, Internship…" onkeydown="if(event.key===\'Enter\'){event.preventDefault();moveToNewFolder(\''+kind+'\',\''+id+'\')}">'+
      '<button class="btn go" onclick="moveToNewFolder(\''+kind+'\',\''+id+'\')">Create and move</button></div>'+
    '<button type="button" class="btn ghost wide" onclick="closeModal()">Cancel</button></div>';
  m.setAttribute('aria-label','Move to a folder');
}
function moveToFolder(kind,id,fid){
  var it=A.setFolder(state,kind==='g'?'goal':'quest',id,fid); if(!it) return;
  /* open the folder it went into, so the quest is where the eye goes next */
  if(fid) A.toggleFolder(state,fid,true);
  persist(); closeModal(); render();
  var f=fid?(state.folders||[]).find(function(x){return x.id===fid;}):null;
  toast('📁 <span class="p">'+(f?'Moved to “'+esc(f.name)+'”':'Out of its folder')+'</span>');
}
function moveToNewFolder(kind,id){
  var el=$('#fpNew'), f=A.addFolder(state, el?el.value:'');
  if(!f){ if(el) el.focus(); return; }
  moveToFolder(kind,id,f.id);
}
function folderRename(id){
  var f=(state.folders||[]).find(function(x){return x.id===id;}); if(!f) return;
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box rowmenu"><div class="rmhead">Rename folder</div>'+
    '<div class="row"><input id="frName" maxlength="40" value="'+esc(f.name)+'" onkeydown="if(event.key===\'Enter\'){event.preventDefault();folderSaveName(\''+id+'\')}">'+
    '<button class="btn go" onclick="folderSaveName(\''+id+'\')">Save</button></div>'+
    '<button type="button" class="btn ghost wide" onclick="closeModal()">Cancel</button></div>';
  m.setAttribute('aria-label','Rename folder');
  var el=$('#frName'); if(el){ try{ el.focus(); el.select(); }catch(e){} }
}
function folderSaveName(id){
  var el=$('#frName'); if(!A.renameFolder(state,id,el?el.value:'')){ if(el) el.focus(); return; }
  persist(); closeModal(); render();
}
function delFolder(id){
  var f=(state.folders||[]).find(function(x){return x.id===id;});
  withUndo('📁 Folder deleted'+(f?': '+esc(f.name):'')+'. Its quests are back in their sections.', function(){ A.deleteFolder(state,id); });
}
function renderQuests(){
  /* a quest or main quest in a folder is shown in its folder (foldersPanel),
     not in its usual section below */
  var dailies=state.quests.filter(function(q){return q.recurring && !q.folder;});
  var chest=A.chestStatus(state);
  var sides=state.quests.filter(function(q){return !q.recurring && !q.doneOn && !q.main && !q.folder;});
  var goalsOpen=state.goals.filter(function(g){return !g.doneOn && !g.folder;});
  var goalsDone=state.goals.filter(function(g){return g.doneOn && !g.folder;});
  /* when a section is empty only because its quests are filed, say so
     instead of the "nothing yet" invitation */
  var filedNote=function(what){ return '<div class="hint fnote">'+svgIcon('folder','sm')+' Your '+what+' are in your folders above.</div>'; };
  var goalHtml=goalsOpen.map(goalCard).join('') ||
    (state.goals.some(function(g){ return !g.doneOn && g.folder; })?filedNote('main quests'):
    goalsDone.length?'<div class="hint gallset">Every main quest here is finished. Start the next one below.</div>':
    emptyState('🏆','No main quest yet',''));
  goalHtml+=doneFold(goalsDone,'main');
  /* with folders, the rest sit under one plain heading, so it is clear
     they are simply not filed yet */
  var nf=unfiledCount(), hasF=(state.folders||[]).length>0;
  $('#view').innerHTML=(sysOn('boss')?bossStrip():'')+
    foldersPanel()+
    (hasF?'<h2 class="qsechead">Not in a folder <span class="cnt">'+nf+'</span></h2>':'')+
    '<div class="panel mains"><h3>Main quests'+(goalsOpen.length?' <span class="cnt">'+goalsOpen.length+'</span>':'')+'</h3>'+goalHtml+
      addForm('g','New main quest','<input id="gTitle" placeholder="Pass my driving test…" onkeydown="if(event.key===\'Enter\'){event.preventDefault();addGoal()}">'+
      '<div class="row gdueset"><label class="plabel" for="gDue">Deadline</label><input type="date" id="gDue" aria-label="Deadline (optional)"><span class="hint">optional</span></div>'+
      folderSelect('gFolder')+'<button class="btn wide go" onclick="addGoal()">Add main quest</button>','A big goal you split into steps, like an exam or an internship hunt.')+'</div>'+
    '<div class="grid two">'+
    '<div><div class="panel"><h3>Daily quests'+chestChip()+'</h3>'+
      (dailies.map(questRow).join('')||(state.quests.some(function(q){ return q.recurring && q.folder; })?filedNote('dailies'):emptyState('🔁','No dailies yet','A task that resets every morning and feeds the daily chest.')))+
      addForm('d','New daily','<input id="dTitle" placeholder="Stretch every weekday…" oninput="quickParse(\'d\')"><div class="hint" id="dHint"></div>'+
      '<div class="row"><select id="dDiff" aria-label="Difficulty"><option value="easy">Easy</option><option value="normal" selected>Normal</option><option value="hard">Hard</option><option value="epic">Epic</option></select>'+
      '<select id="dSkill" aria-label="Life area">'+skillOptions()+'</select></div>'+folderSelect('dFolder')+
      '<div class="daysrow"><span class="plabel">Repeat on</span>'+MON_ORDER.map(function(i){
        var on=pendingDays.indexOf(i)>=0;
        return '<button type="button" class="dow'+(on?' on':'')+'" aria-pressed="'+on+'" aria-label="'+DOW[i]+'" onclick="toggleDow('+i+')">'+DOW[i][0]+'</button>';
      }).join('')+'<span class="hint">none = every day</span></div>'+
      '<button class="btn wide go" onclick="addDaily()">Add daily</button>','Repeats every day, or on the days you pick. Clear them all to open the daily chest.')+'</div>'+
    '<details class="panel deadlines"'+(openForms.deadlines?' open':'')+' ontoggle="openForms.deadlines=this.open">'+agendaPanel()+'</details></div>'+
    '<div class="panel"><h3>Side quests'+(sides.length?' <span class="cnt">'+sides.length+'</span>':'')+'</h3>'+
      (sides.map(questRow).join('')||(state.quests.some(function(q){ return !q.recurring && !q.doneOn && !q.main && q.folder; })?filedNote('side quests'):emptyState('📌','No side quests','')))+
      addForm('q','New side quest','<input id="qTitle" placeholder="Book dentist by friday hard…" oninput="quickParse(\'q\')"><div class="hint" id="qHint"></div>'+
      '<div class="row"><select id="qDiff" aria-label="Difficulty"><option value="easy">Easy</option><option value="normal" selected>Normal</option><option value="hard">Hard</option><option value="epic">Epic</option></select>'+
      '<select id="qSkill" aria-label="Life area">'+skillOptions()+'</select>'+
      '<input type="date" id="qDue" title="Due date (optional)" aria-label="Due date"></div>'+folderSelect('qFolder')+
      '<button class="btn wide go" onclick="addQuest()">Add side quest</button>','A one-off task, with a due date if it has one.')+
      /* before the first folder exists and while the list is short, the way
         to make one sits here (a long list gets it at the top: foldersPanel) */
      ((state.folders||[]).length||nf>=FOLDER_HINT_AT?'':addForm('folder','New folder',folderForm(),'Group quests that belong together, like School or Admin.'))+
      '</div></div>';
}
/* toggle a weekday chip in place - must NOT re-render, or it wipes the half-typed quest form */
function toggleDow(n){
  var i=pendingDays.indexOf(n); if(i>=0) pendingDays.splice(i,1); else pendingDays.push(n);
  var btns=document.querySelectorAll('.daysrow .dow');
  for(var k=0;k<btns.length;k++){ var day=MON_ORDER[k], on=pendingDays.indexOf(day)>=0; btns[k].className='dow'+(on?' on':''); btns[k].setAttribute('aria-pressed',on); }
}

function bossStrip(){
  var b=state.boss;
  if(b && !b.doneOn){
    var days=A.bossDaysLeft(state);
    var when=days<0?'escaped':days===0?'due TODAY':days+' day'+(days===1?'':'s')+' left';
    var dueTxt=new Date(b.due+'T00:00:00').toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'});
    return '<div class="boss"><span class="ic">🐲</span><div class="grow">'+
      '<div class="t">WEEKLY BOSS: '+esc(b.title)+'</div>'+
      '<div class="sub"><b>'+when+'</b> · slay it for 500xp / 250💰 · due '+dueTxt+'</div></div>'+
      '<button class="btn slip" onclick="slayBoss()">🗡️ SLAY</button>'+
      '<button class="btn ghost" aria-label="Abandon boss" onclick="abandonBoss()">✕</button></div>';
  }
  /* No boss yet: one line, Sage's pick as a one-tap button, and the typed
     form folded away. #bossTitle and #bossDue stay in the page while folded
     (setBoss() and the tests read them). */
  var s0=RPG.bossSunday(), s1=RPG.bossSunday(null,1);
  function sunTxt(k){ return 'Sunday '+new Date(k+'T00:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'}); }
  return '<div class="boss calm"><span class="ic" style="animation:none;opacity:.6">🐲</span><div class="grow">'+
    '<div class="t">Weekly boss</div>'+
    '<div class="sub">THE task of the week, worth '+payTxt(500,250)+'</div>'+bossPick()+
    addForm('boss','Name your own','<div class="bossform"><input id="bossTitle" placeholder="This week I will slay…">'+
      '<select id="bossDue" title="Which week does this boss close?" aria-label="Due">'+
        '<option value="'+s0+'">by '+sunTxt(s0)+'</option>'+
        '<option value="'+s1+'">by '+sunTxt(s1)+'</option></select>'+
      '<button class="btn go" onclick="setBoss()">Name it</button></div>')+'</div></div>';
}
function setBoss(){
  var t=$('#bossTitle').value.trim(); if(!t) return;
  var dueEl=$('#bossDue');
  A.setBoss(state,{title:t,due:(dueEl&&dueEl.value)||null}); persist(); render(); SND.dmg();
  toast('🐲 <span class="h">The weekly boss awaits</span>');
}
function slayBoss(){
  askConfirm({ icon:'🐲', title:'Slain for real?', body:'The dragon knows if you lie.', ok:'Yes, it’s slain', cancel:'Not yet', onOk:function(){
    var r=A.slayBoss(state); persist(); render();
    if(r){ bossKillScreen(r); flyCoins(r.coins); } afterAction();
  }});
}
function abandonBoss(){
  askConfirm({ icon:'🏳️', title:'Let the boss go?', body:'No reward, no penalty. Just the shame.', ok:'Let it go', cancel:'Keep fighting', danger:true, onOk:function(){
    A.abandonBoss(state); persist(); render();
  }});
}
function bossKillScreen(r){
  SND.rankup(); confetti(true); shake();
  var rows=[cerRow('✨','+'+r.xp+' XP')];
  if(sysOn('rewards')) rows.push(cerRow('💰','+'+r.coins+' coins'));
  ceremony({
    badge:cerBadge('🐲'),
    kicker:'BOSS SLAIN',
    title:esc(r.title),
    sub:'The task of the week is done.',
    rows:rows,
    primary:{label:'Glory',act:'closeOverlay()'}
  });
}

function clearStepDates(){
  var n=A.clearSuggestedStepDates(state); persist(); render();
  if(n) toast('🗓️ <span class="p">'+n+' date'+(n===1?'':'s')+' cleared. The steps are still there.</span>');
}
function agendaPanel(){
  var items=A.agenda(state);
  var names={overdue:'Late',today:'Due today',week:'This week',later:'Later'};
  var exportBtn='<button class="btn small ghost right" onclick="event.preventDefault();exportICS()" title="Download an .ics file of quests with due dates for Apple/Google Calendar">'+svgIcon('calendar','sm')+' Export</button>';
  if(!items.length) return '<summary><h3>Deadlines'+exportBtn+'</h3>'+svgIcon('chevron-down','sm')+'</summary>'+emptyState('🗓️','Nothing scheduled','Give a quest or a main quest a due date and it lines up here.');
  var out='<summary><h3>Deadlines <span class="cnt">'+items.length+'</span>'+exportBtn+'</h3>'+svgIcon('chevron-down','sm')+'</summary>', last='';
  /* dates the app put on its own suggested steps before they became undated */
  var auto=A.suggestedStepDates(state);
  if(auto) out+='<div class="agclean"><span>'+auto+' of these dates were added by the app to suggested steps, not by you.</span>'+
    '<button type="button" class="btn small" onclick="clearStepDates()">Clear them</button></div>';
  items.forEach(function(it){
    if(it.bucket!==last){ out+='<div class="logday">'+names[it.bucket]+'</div>'; last=it.bucket; }
    out+=agRow(it);
  });
  return out;
}
/* One dated row, shared by Deadlines and the Today strip: the tick, the
   title (and the main quest a step belongs to), and when. A main quest with
   its own deadline (it.goal, see RPG agenda) is the same row with the trophy,
   its steps count, and a tick that completes the main quest (doGoal asks
   first when steps are still open). .ag and .ag.overdue are what the tests
   read. */
function agRow(it){
  var mainG=!it.goal&&it.q.main?state.goals.find(function(g){return g.id===it.q.main;}):null;
  var when=it.days<0?(-it.days)+'d late':it.days===0?'today':it.days===1?'tomorrow':it.days<7?DOW[new Date(it.q.due+'T00:00:00').getDay()]:'in '+it.days+'d';
  var sub='';
  if(it.goal){ var p=A.goalProgress(state,it.q.id); sub='<div class="submeta">Main quest'+(p.total?' · '+p.done+'/'+p.total+' steps':'')+'</div>'; }
  else if(mainG) sub='<div class="submeta">🏆 '+esc(mainG.title)+'</div>';
  return '<div class="ag '+it.bucket+(it.goal?' agoal':'')+'">'+tickHtml(false,false,(it.goal?'doGoal':'doQuest')+'(\''+it.q.id+'\')',(it.goal?'Complete ':'Clear ')+it.q.title,'sm')+
    '<div class="grow">'+(it.goal?'🏆 ':subjIcon(it.q.title))+esc(it.q.title)+sub+'</div>'+
    '<span class="when">'+when+'</span></div>';
}
/* ---------- Today: the productivity dashboard ----------
   The order IS the product. Greeting, then only what is on fire (downed,
   wounded, atonement), today's focus line once there is focus, the
   deadlines line when there is one, the quick
   actions, then the day: Now and Habits today together, then the "what
   opens next" line, one reminder
   slot (install or cloud) and the log card. Sage's draft and line are
   paused (SAGE_PLAN), so a new hero lands straight on Now.
   The first row of Now has to be on screen at 375x812 without scrolling;
   anything added above it costs exactly that height, so new banners go
   below Now or into a slot, never above it. The exceptions: Sage's draft
   (draftCard), which is itself the list of what to do now and shows only
   until the plan is locked; and the two one-row lines (focus, deadlines),
   which together still leave Now's first row in view at 375x812. Every class the tests read
   (.todayhead, .downbar, .woundbar, .redeembar, .nudgebar, .chestchip,
   .ag.overdue, .quick button.potion, #jNote, .hrbtn, #slHours) still renders
   here; move one and grep test-ui.js first. */
function renderToday(){
  var today=RPG.todayKey();
  var h=new Date().getHours();
  var greet=h<12?'Good morning':h<18?'Good afternoon':'Good evening';
  var wounded=state.hero.woundedOn===today;
  var boss=state.boss&&!state.boss.doneOn?state.boss:null;
  $('#view').innerHTML=
    '<div class="todayhead"><span class="hi">'+greet+'</span>'+
      '<span class="dt">'+new Date().toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'})+'</span>'+
      (boss?'<button class="bosschip" onclick="go(\'quests\')" title="Weekly boss: '+esc(boss.title)+'. Tap to see it">🐲 '+esc(boss.title)+' · '+A.bossDaysLeft(state)+'d</button>':'')+'</div>'+
    (state.hero.downed&&sysOn('stakes')?'<div class="downbar">💀 <b>Downed</b> - half XP &amp; no coins. Heal to full HP to <b>Rise</b> and earn normally again. <b>HP '+state.hero.hp+'/'+RPG.maxHpOf(state)+'</b>'+
      '<span class="nb"><button class="btn small go" onclick="goMarket(\'hotel\')" title="What happens when you’re defeated?">🛏️ Rest</button><button class="btn small ghost" onclick="openDefeatInfo()" aria-label="How defeat works">ⓘ</button></span></div>'
      :(wounded&&sysOn('stakes')?'<div class="woundbar">🩸 <b>Wounded</b> - XP halved today. Rest at the Hotel or log good sleep to recover.</div>':''))+
    redemptionBar()+
    /* today's worked time sits right under the greeting (after the rare
       on-fire bars above): seeing it at a glance is the point of the line.
       It is one 44px row and only exists once focus was logged today. */
    focusTodayLine()+
    deadlineStrip()+
    sageLine()+
    quickActions()+
    /* the two lists of what to do today sit together; what is coming later
       and what opens next come after them, so nothing splits the day */
    nowPanel()+
    habitsToday()+
    nextLine()+
    /* the cloud nudge is a reminder, not today's work, so it sits under the
       habits. One line: the text truncates, the two buttons never do. The
       .ghost dismiss and the cloudNudgeOff flag are what the test clicks.
       The install card takes the same slot and wins when both are due, so
       Today never shows two reminders at once. */
    installCard()+
    (!installDue()&&cloudNudgeDue()?'<div class="nudgebar">☁️ <span class="grow"><b>Protect your progress.</b> Your save lives only in this browser; free cloud sync keeps it safe.</span>'+
      '<span class="nb"><button class="btn small go" onclick="openAuth(\'signup\',\'nudge\')">Set up</button>'+
      '<button class="btn small ghost" onclick="state.settings.cloudNudgeOff=true;persist();render()">Later</button></span></div>':'')+
    logCard()+
    /* On a phone the quick actions row is fixed above the tab bar, so the
       last card needs this much room to scroll clear of it. Empty on desktop
       (see .qaspace in styles.css). */
    '<div class="qaspace" aria-hidden="true"></div>';
}
/* Sage's daily line: the once-a-day greeting that used to pop the bubble over
   the screen. One line, the first briefing line, and More opens the bubble
   with the rest. sageLineDay is set by mascotDailyGreet() and only ever
   equals today, so the line disappears by itself at midnight. */
function sageLine(){
  if(!SAGE_PLAN || sageLineDay!==RPG.todayKey() || !mascotOn()) return '';   // paused: see SAGE_PLAN
  var b=RPG.briefing(state), l=b.lines[0];
  if(!l) return '';
  return '<div class="sageline"><span class="sowl" aria-hidden="true">🦉</span>'+
    '<span class="grow" title="'+esc(l.text)+'">'+l.icon+' '+esc(l.text)+'</span>'+
    '<button class="btn ghost small" onclick="toggleMascot(true)" aria-label="More from Sage">More</button></div>';
}
/* Two 44px buttons, plus the Focus Elixir when one is held (a test looks
   for .quick button.potion). Add is the primary one: it opens the capture
   sheet, which is the fastest way anything gets onto the board. There is no
   Ask Sage button here: the owl in the corner opens Sage, and its bubble
   leads to the chat when the user is signed in. A third button only made
   the labels too narrow to read on a phone. */
function quickActions(){
  var potion=state.inventory.potion||0;
  return '<div class="quick qa" role="group" aria-label="Quick actions">'+
    '<button class="qab primary" onclick="quickAdd()">'+svgIcon('plus')+'<span>Add</span></button>'+
    '<button class="qab" onclick="go(\'focus\')">'+svgIcon('timer')+'<span>Focus timer</span></button>'+
    (potion>0?'<button class="qab potion" onclick="usePotion()" title="Focus Elixir: ×2 XP for the rest of today">🧪<span>Elixir ×'+potion+'</span></button>':'')+
    '</div>';
}
/* Add opens the capture sheet (talk, paste or type; Sage sorts it). The
   typed forms are still on the Quests and Habits tabs for anyone who wants
   to fill every field by hand. The name quickAdd is kept because the empty
   Now panel and older markup call it. */
function quickAdd(){ openCapture(); }
/* Now: today's active dailies and the one-offs due today, as full quest rows
   (Clear, Focus, edit, delete all come from questRow). A one-off cleared today
   stays in the list with its check so the count reads 3/3 instead of the row
   vanishing under the user's thumb. */
/* A long list shows its first five rows and one "Show n more" line. The
   cut is per list (key), and opening one survives re-renders until the day
   changes, so clearing a row in the open list does not fold it again. */
var foldOpen={}, foldDay=null;
function foldRows(html,key){
  if(foldDay!==RPG.todayKey()){ foldDay=RPG.todayKey(); foldOpen={}; }
  if(html.length<=6 || foldOpen[key]) return html.join('');
  return html.slice(0,5).join('')+'<button type="button" class="btn ghost small foldmore" onclick="foldOpen[\''+key+'\']=true;render()">Show '+(html.length-5)+' more</button>';
}
function nowPanel(){
  var today=RPG.todayKey(), now=new Date();
  var dailies=state.quests.filter(function(q){return q.recurring && RPG.questActiveOn(q,now);});
  var due=state.quests.filter(function(q){return !q.recurring && q.due===today && (!q.doneOn||q.doneOn===today);});
  var rows=dailies.concat(due);
  /* a plan locked today takes over the panel (planPanel, further down) */
  var st=A.planStatus(state);
  if(st.active && !st.skipped && st.total) return planPanel(st, rows);
  /* No plan yet today: Sage's draft is the list. Whatever else is due today
     waits under one closed "Also today" line, so Today never shows two
     different lists of what to do now. A pick switched off in the draft is
     still a draft row, which is why every draft ref is left out of the fold. */
  var draft=draftCard();
  if(draft){
    var inDraft={}; RPG.dailyDraft(state).items.forEach(function(it){ inDraft[it.ref]=1; });
    return '<div class="panel now drafting"><h3><span class="sowl" aria-hidden="true">🦉</span>Sage’s draft for today'+chestRing()+'</h3>'+
      draft+alsoToday(rows.filter(function(q){ return !inDraft['q:'+q.id]; }))+'</div>';
  }
  var done=rows.filter(function(q){return q.doneOn===today;}).length;
  var body=rows.length?foldRows(rows.map(questRow),'now')
    :emptyState('☀️','Nothing due right now','Add a quest, or bank some deep work.',
      '<div class="erow"><button class="btn go" onclick="quickAdd()">'+svgIcon('plus')+' Add a quest</button>'+
      '<button class="btn" onclick="go(\'focus\')">'+svgIcon('timer')+' Start focus</button></div>');
  /* after "Not today" the draft stays away; this is the way back to it */
  var replan=(SAGE_PLAN && st.active && st.skipped && RPG.dailyDraft(state).items.length)?'<button class="btn ghost small planedit" onclick="editPlan()">Plan today</button>':'';
  return '<div class="panel now"><h3>Now'+(rows.length?' <span class="cnt">'+done+'/'+rows.length+'</span>':'')+replan+chestRing()+'</h3>'+body+'</div>';
}
/* Coming up: Late (only when something is overdue), Tomorrow, This week. The
   Today group the spec lists is deliberately not here: a quest due today is
   already a full row in Now, and the same title twice on one screen makes
   both counts lie. Anything past seven days stays on the Quests tab agenda,
   which has the room for it. .ag and .ag.overdue are what the tests read. */
/* ---------- Deadlines on Today ----------
   One line under the greeting, and only when something with a date is late
   or falls in the next DEADLINE_DAYS days; otherwise nothing at all. Two
   things it must never blur: what is due today (or late) reads as urgent, in
   red, counted, and listed first; anything later is a calm look-ahead that
   names the nearest one ("Marketing exam in 3 days"), so an exam is visible
   days before it, not only on the day. A tap opens the whole list, nearest
   first (Late, Today, Tomorrow, then the week), with each row's tick to
   clear it. It replaced the Coming up panel, which sat under the lists where
   it was easy to miss. Due-today quests are also rows in Now (they are
   today's work); here they are counted as deadlines. Dates come from
   A.agenda (side quests, steps and main quests with a date). deadlinesOpen survives
   re-renders, and the strip opens by itself when something is late. */
var DEADLINE_DAYS=7, deadlinesOpen=false;
function deadlineToggle(el){
  if(el.hasAttribute('data-auto')){ el.removeAttribute('data-auto'); if(el.open) return; }
  deadlinesOpen=el.open;
}
function deadlineStrip(){
  var items=A.agenda(state).filter(function(it){ return it.days<=DEADLINE_DAYS; });
  if(!items.length) return '';
  var late=items.filter(function(it){ return it.days<0; }), due=items.filter(function(it){ return it.days===0; });
  var soon=items.filter(function(it){ return it.days>0; }), next=soon[0], hot=late.length+due.length;
  function inTxt(d){ return d===1?'tomorrow':'in '+d+' days'; }
  var nextTxt=next?'<span class="dlnext"><b>'+esc(next.q.title)+'</b> '+inTxt(next.days)+'</span>':'';
  var line=hot
    ? '<span class="dlhot">'+(late.length?late.length+' late':'')+(late.length&&due.length?' · ':'')+(due.length?due.length+' due today':'')+'</span>'+nextTxt
    : nextTxt+(soon.length>1?'<span class="dlmore">+'+(soon.length-1)+'</span>':'');
  var rows='', last='';
  items.forEach(function(it){
    var grp=it.days<0?'Late':it.days===0?'Today':it.days===1?'Tomorrow':'This week';
    if(grp!==last){ rows+='<div class="logday'+(it.days<=0?' hot':'')+'">'+grp+'</div>'; last=grp; }
    rows+=agRow(it);
  });
  var aria=(hot?(late.length?late.length+' late, ':'')+(due.length?due.length+' due today, ':''):'')+(soon.length?soon.length+' coming up':'');
  /* opened only because something is late: the browser reports that opening
     as a toggle too, and it must not be remembered as the player's choice
     (the line would then stay open on every later day). data-auto marks it,
     and the first toggle that follows is ignored. */
  var auto=late.length && !deadlinesOpen;
  return '<details class="dlstrip'+(hot?' hot':'')+'"'+(deadlinesOpen||late.length?' open':'')+(auto?' data-auto="1"':'')+' ontoggle="deadlineToggle(this)">'+
    '<summary aria-label="Deadlines: '+aria.replace(/, $/,'')+'"><span class="dlic" aria-hidden="true">'+svgIcon('calendar','sm')+'</span>'+
      '<span class="dlline">'+line+'</span>'+svgIcon('chevron-down','sm')+'</summary>'+
    '<div class="dlbody">'+rows+'</div></details>';
}
/* Habits today: the good habits as the same rows the Habits tab draws, then
   the monsters folded behind one "Slipped?" row. slippedOpen survives the
   re-render that follows a logged slip, so two slips in a row do not mean
   reopening the fold in between. */
var slippedOpen=false, paceOpen=false;
function habitsToday(){
  var today=RPG.todayKey();
  /* a habit that is in today's plan is drawn there, not twice on one screen */
  var st=A.planStatus(state), inPlan={};
  if(st.active && !st.skipped) st.items.forEach(function(it){ if(it.kind==='habit') inPlan[it.id]=1; });
  var allGood=state.habits.filter(function(x){return x.type==='good';});
  var good=allGood.filter(function(x){return !inPlan[x.id];});
  /* What asks for today stays in view: daily habits, weekly ones that can no
     longer wait (RPG.habitWeek, the same rule the draft uses), and anything
     already ticked today, so a tick never makes a row jump into the fold.
     Weekly habits with room left this week sit in one closed fold. */
  var now=new Date();
  var asks=good.filter(function(x){ return x.lastDoneOn===today || RPG.habitWeek(x,now).pressing; });
  var later=good.filter(function(x){ return asks.indexOf(x)<0; });
  /* monsters appear here only once HP and monsters are open (never in Calm) */
  var bad=sysOn('stakes')?state.habits.filter(function(x){return x.type==='bad';}):[];
  var kept=asks.filter(function(x){return x.lastDoneOn===today;}).length;
  return '<div class="panel habits"><h3>Habits today'+(asks.length?' <span class="cnt">'+kept+'/'+asks.length+'</span>':'')+'</h3>'+
    ((asks.length?foldRows(asks.map(goodHabitRow),'habits'):'')||(good.length
      ?'<div class="empty">Nothing needed today. You are on pace for the week.</div>'
      :allGood.length
      ?'<div class="empty">Your habits for today are in the plan above.</div>'
      :emptyState('🌱','No habits yet','Something small you want to do most days.','<button class="btn" onclick="go(\'habits\')">Plant one</button>')))+
    (later.length?'<details class="fold onpace"'+(paceOpen?' open':'')+' ontoggle="paceOpen=this.open"><summary>'+svgIcon('chevron-down','sm')+
      later.length+' weekly habit'+(later.length===1?'':'s')+', not due today</summary>'+later.map(goodHabitRow).join('')+'</details>':'')+
    (bad.length?'<details class="slipped"'+(slippedOpen?' open':'')+' ontoggle="slippedOpen=this.open"><summary>'+svgIcon('chevron-down','sm')+'Slipped? <span class="hint">'+bad.length+' monster'+(bad.length===1?'':'s')+', log it honestly</span></summary>'+
      bad.map(monsterRow).join('')+'</details>':'')+
    '</div>';
}
/* Log your day. Three looks for one card: collapsed to a row while nothing is
   logged, the form while open, a summary with Edit once something is saved.
   The form itself is dailyLogForm(), shared with the Journal view, which is
   why saveDailyLog() can read the same ids from either screen. */
function logCard(){
  var today=RPG.todayKey(), entry=state.journal[today], sl=state.sleep[today];
  /* Archive appears with the first entry: before that it opened an empty list */
  var archive=Object.keys(state.journal||{}).length?'<button class="btn ghost small archivebtn" onclick="openJournalArchive()">Archive</button>':'';
  var open=logOpen || pendingMood!=null || pendingNote!=null || pendingHours!=null || pendingQuality!=null;
  if(open){
    var anim=logAnim?' anim':''; logAnim=false;
    return '<div class="panel logcard open'+anim+'"><h3>Log your day'+(entry?' <span class="cnt">saved ✓</span>':'')+'<span class="right">'+archive+'</span></h3>'+dailyLogForm()+'</div>';
  }
  if(entry||sl){
    var mo=entry?RPG.MOODS.find(function(m){return m.key===entry.mood;}):null;
    var bits=[];
    if(sl) bits.push(sl.hours+'h sleep'+(sl.quality?' '+Array(sl.quality+1).join('⭐'):''));
    if(entry&&entry.note) bits.push(esc(entry.note));
    return '<div class="panel logcard logged"><div class="logrow"><span class="lmood" aria-hidden="true">'+(mo?mo.emoji:'🌙')+'</span>'+
      '<div class="grow"><div class="title">'+(mo?'Mood: '+esc(mo.label):'Sleep logged')+'</div><div class="meta">'+(bits.join(' · ')||'logged')+'</div></div>'+
      '<button class="btn ghost" title="Edit" aria-label="Edit today\'s log" onclick="openLog()">'+svgIcon('pencil','sm')+'</button>'+archive+'</div></div>';
  }
  /* From the reminder hour on (6pm unless changed), and once something was
     done today, the same row reads as the Evening Debrief: Sage's line is
     ready, so logging is a mood tap and Save. "+15 XP" stays in both
     wordings, a test reads it. */
  var deb=RPG.debrief(state), hr=(state.settings.reminderHour==null?18:state.settings.reminderHour);
  var evening=!deb.empty && (new Date().getHours()>=hr || A.planStatus(state).complete);
  return '<div class="panel logcard'+(evening?' evening':'')+'"><div class="logrow"><button class="logmain" onclick="'+(evening?'closeTheDay()':'openLog()')+'"><span class="lmood" aria-hidden="true">'+(evening?'🦉':'📔')+'</span>'+
    '<span class="grow"><span class="title">'+(evening?'Close the day':'Log your day')+'</span><span class="meta">'+(evening?'Sage wrote your line. Pick a mood and save · +15 XP':'Mood, one honest line, sleep · +15 XP')+'</span></span>'+svgIcon('chevron-down')+'</button>'+archive+'</div></div>';
}
function openLog(){ logOpen=true; logAnim=true; render(); }
function openJournalArchive(){
  var n=Object.keys(state.journal).length;
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2>📔 ARCHIVE</h2><div class="hint" style="margin-bottom:8px">'+n+' entr'+(n===1?'y':'ies')+'</div>'+
    journalArchive()+
    '<div class="setrow" style="margin-top:14px"><button class="btn" onclick="closeModal()">Close</button></div></div>';
}

function habitDots(h){
  var out='';
  for(var i=6;i>=0;i--){
    var d=new Date(); d.setDate(d.getDate()-i);
    var k=RPG.todayKey(d);
    var hit=(h.history||[]).indexOf(k)>=0;
    out+='<span class="hd'+(hit?' on':'')+(i===0?' today':'')+'" title="'+k+'"></span>';
  }
  return '<span class="hdots">'+out+'</span>';
}
/* One good-habit row, drawn identically on the Habits tab and on Today. Same
   rule as questRow: the 7-day dots, one meta sentence, one state chip (the
   weekly count, with a small ring once the habit has a weekly target). The
   payout sits in the tooltip. "n/N this wk" is asserted by a test. */
function goodHabitRow(h){
  var today=RPG.todayKey(), done=h.lastDoneOn===today;
  var bits=[], st=h.target<7?A.weekStreak(h):h.streak;
  if(h.target<7) bits.push(A.weekCount(h)+'/'+h.target+' this wk');
  if(st>0) bits.push('🔥 '+st+(h.target<7?' wk'+(st===1?'':'s'):' day'+(st===1?'':'s')));
  else if(h.target>=7 && tab!=='today') bits.push('every day');
  /* the rolling figure (A.habitConsistency) sits right after the streak on
     the Habits tab, so a single miss no longer reads as starting from zero.
     Today keeps its rows short, so it is not shown there. */
  var cons=tab!=='today'?A.habitConsistency(h):null;
  if(cons) bits.push(cons.unit==='days'?'kept '+cons.kept+' of '+cons.of+' days':'met '+cons.kept+' of '+cons.of+' weeks');
  /* the 7-day tiles stay on the Habits tab: on Today (and on day one, when
     they are seven empty tiles) they only add noise next to the tick */
  return '<div class="item h'+(done?' done':'')+(flashIds[h.id]?' fresh':'')+'">'+
    tickHtml(done,false,'doHabit(\''+h.id+'\')','Done today: '+h.title)+
    '<div class="grow"><div class="title">'+subjIcon(h.title)+esc(h.title)+'</div>'+
    '<div class="meta" title="Keeping it pays +'+(12+Math.min(10,h.streak+1))+' XP'+(sysOn('rewards')?' and 6 coins':'')+'">'+bits.join(' · ')+'</div></div>'+
    (tab==='today'?'':habitDots(h))+moreBtn('h',h.id,'habit')+'</div>';
}
/* One monster row: clean days, the honest cost of a slip, the menace meter
   once it has grown, and the I slipped control. Shared by the Habits tab and
   Today's "Slipped?" fold. */
function monsterRow(h){
  var days=A.cleanDays(h);
  var men=RPG.menaceOf(h);
  var damp=Math.max(0.5,1-0.2*RPG.boonCount(state,'warden'));
  var dmg=Math.round(12*men*damp);
  var menPct=Math.round((men-1)/(2.5-1)*100);
  var menClass=men>=2?' hot':men>1.3?' warm':'';
  return '<div class="item monster"><div class="grow"><div class="title">'+subjIcon(h.title)+esc(h.title)+(men>1?' <span class="menaceTag'+menClass+'">menace ×'+men.toFixed(1)+'</span>':'')+'</div>'+
    '<div class="meta"><span class="cost" title="What one honest slip costs you right now">a slip costs −'+dmg+' ❤️'+(sysOn('rewards')?' −10 💰':'')+'</span> · '+
    '<span class="clean">🛡 '+days+' day'+(days===1?'':'s')+' clean</span></div>'+
    (men>1?'<div class="menacebar"><i class="'+menClass.trim()+'" style="width:'+menPct+'%"></i></div>':'')+'</div>'+
    '<button class="btn slip small" onclick="slip(\''+h.id+'\')">I slipped</button>'+moreBtn('m',h.id,'monster')+'</div>';
}
function renderHabits(){
  var good=state.habits.filter(function(h){return h.type==='good';});
  var bad=state.habits.filter(function(h){return h.type==='bad';});
  $('#view').innerHTML='<div class="grid two">'+
    '<div class="panel"><h3>Good habits'+(good.length?' <span class="cnt">'+good.filter(function(h){return h.lastDoneOn===RPG.todayKey();}).length+'/'+good.length+'</span>':'')+'</h3>'+
    (good.map(goodHabitRow).join('')||emptyState('🌱','Plant your first habit','Something small you want to do most days.'))+
    addForm('hg','New habit','<input id="hgTitle" placeholder="Read 20 pages…">'+
    '<div class="row"><select id="hgSkill" aria-label="Life area">'+skillOptions()+'</select>'+
    '<select id="hgTarget" style="max-width:130px" aria-label="How often"><option value="7">Every day</option><option value="6">6×/week</option><option value="5">5×/week</option><option value="4">4×/week</option><option value="3">3×/week</option><option value="2">2×/week</option><option value="1">1×/week</option></select>'+
    '<button class="btn go" onclick="addHabit(\'good\')">Add</button></div>'+presetChips('good'),'Something you want to do a few times a week.')+'</div>'+
    /* monsters: the full panel once HP and monsters are open, the locked
       teaser while a staged hero is still below level 3, nothing in Calm.
       "Bad habits" is read by a test. */
    (sysOn('stakes')
      ?'<div class="panel"><h3>Bad habits <button class="btn small ghost right" onclick="openDefeatInfo()" title="What happens if a monster knocks you out?">💀 What if I lose?</button></h3>'+
        (bad.map(monsterRow).join('')||emptyState('👾','No monsters named','The habits you are fighting. An honest slip costs HP.'))+
        addForm('hb','New monster','<input id="hbTitle" placeholder="Doomscrolling…">'+
        '<button class="btn wide slip" style="background:var(--panel)" onclick="addHabit(\'bad\')">Add monster</button>'+presetChips('bad'),'A bad habit you are fighting. Log a slip honestly and it costs HP.')+'</div>'
      :(state.settings.intensity==='calm'?'':lockedPanel('stakes')))+
    '</div>';
}
/* ---------- focus tab (pomodoro) ---------- */
function fmtTime(ms){
  var s=Math.max(0,Math.ceil(ms/1000)), m=Math.floor(s/60), r=s%60;
  return (m<10?'0':'')+m+':'+(r<10?'0':'')+r;
}
function musicId(){
  var m=state.settings.music;
  if(m==='custom'){
    var match=(state.settings.musicUrl||'').match(/(?:v=|youtu\.be\/|embed\/|live\/)([\w-]{11})/);
    return match?match[1]:null;
  }
  return (MUSIC[m]||{}).id||null;
}
/* A small in-view note; the actual player is docked and persistent (below) so it
   keeps playing across tab switches instead of reloading and erroring. */
function focusMusicNote(){
  var id=musicId();
  if(!id) return '';
  if(location.protocol==='file:'){
    return '<div class="hint" style="margin-top:12px">Music can’t embed on local files - use the pop-out, which keeps playing while you focus:</div>'+
      '<button class="btn small" style="margin-top:6px" onclick="openMusicWin()">🎵 Pop-out player</button>';
  }
  /* on the web the docked player says it all (its title, its own pop-out
     button), so the timer carries no note about it */
  return '';
}
/* Persistent docked music player: created once, only rebuilt when the track
   changes, and living OUTSIDE #view so navigating tabs never reloads it. */
/* Brown noise made in the browser: 20 seconds of smoothed random noise,
   looped. The last sample is bent back to the first so the loop has no
   click. No video and no network, so it plays offline too. */
var noiseCtx=null, noiseSrc=null;
function noiseStart(){
  if(noiseSrc) return;
  var AC=window.AudioContext||window.webkitAudioContext; if(!AC) return;
  try{
    noiseCtx=noiseCtx||new AC();
    var rate=noiseCtx.sampleRate, len=rate*20, buf=noiseCtx.createBuffer(1,len,rate), d=buf.getChannelData(0), last=0, i;
    for(i=0;i<len;i++){ last=(last+0.02*(Math.random()*2-1))/1.02; d[i]=last*3.5; }
    var gap=d[len-1]-d[0];
    for(i=0;i<len;i++) d[i]-=gap*i/(len-1);
    noiseSrc=noiseCtx.createBufferSource(); noiseSrc.buffer=buf; noiseSrc.loop=true;
    var g=noiseCtx.createGain(); g.gain.value=0.55; noiseSrc.connect(g); g.connect(noiseCtx.destination);
    if(noiseCtx.state==='suspended') noiseCtx.resume();
    noiseSrc.start();
  }catch(e){ noiseSrc=null; }
}
function noiseStop(){ if(noiseSrc){ try{ noiseSrc.stop(); }catch(e){} noiseSrc=null; } }
/* hiding the player (its x) lasts for the rest of that session */
var musicHiddenFor=null;
/* what the docked player should show right now: { id, gen } or null */
function musicWanted(){
  var f=state&&state.activeFocus, k=state&&state.settings.music;
  var hidden=f && musicHiddenFor===f.startedAt;
  var gen=f && !hidden && MUSIC[k] && MUSIC[k].gen;
  var id=f && !hidden ? (gen ? 'gen-'+gen : musicId()) : null;
  return (id && (gen || location.protocol!=='file:')) ? { id:id, gen:gen } : null;
}
function syncMusicPlayer(){
  var mw=musicWanted(), k=state&&state.settings.music;
  var gen=mw && mw.gen, id=mw && mw.id;
  if(gen) noiseStart(); else noiseStop();
  var host=document.getElementById('smlmusic');
  if(!mw){ if(host) host.remove(); return; }
  if(gen){
    /* no video: a small bar with the sound's name and its x */
    if(!host){ host=document.createElement('div'); host.id='smlmusic'; document.body.appendChild(host); }
    if(host.getAttribute('data-id')!==id){
      host.setAttribute('data-id',id); host.className='genonly';
      host.innerHTML='<div class="mp-bar"><span class="mp-t">'+esc(MUSIC[k].name)+'</span>'+
        '<button aria-label="Stop the sound" title="Stop" onclick="hideMusicPlayer()">✕</button></div>';
    }
    return;
  }
  if(!host){ host=document.createElement('div'); host.id='smlmusic'; document.body.appendChild(host); }
  if(host.getAttribute('data-id')!==id){
    host.setAttribute('data-id',id); host.className='';
    /* each MUSIC name already starts with its own icon (🎧 Lofi...), so no
       extra one here: two side by side read as a doubled headphone */
    host.innerHTML='<div class="mp-bar" title="Drag to move"><span class="mp-t">'+esc((MUSIC[state.settings.music]||{}).name||'Music')+'</span>'+
      '<button aria-label="Pop out" title="Pop out to its own window" onclick="openMusicWin()">⧉</button>'+
      '<button aria-label="Hide music" title="Hide" onclick="hideMusicPlayer()">✕</button></div>'+
      '<iframe src="https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&playsinline=1&rel=0" allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen title="study music"></iframe>';
    musicDragInit(host);
  }
  musicPlace();
}
/* On the Focus screen the player sits in a slot under the timer (#mpSlot)
   instead of the bottom-left corner, where on a phone it covered Pause.
   It is never moved in the page: moving an iframe reloads it and stops the
   music. It is laid over the slot instead, in page coordinates, so the
   page scrolls it along. checkFocus() calls this every tick, which keeps it
   on the slot when the layout shifts. Elsewhere, or once you have dragged
   it, it docks where it was. */
function musicSlotHtml(){
  var mw=musicWanted(); if(!mw) return '';
  return '<div class="mpslot'+(mw.gen?' gen':'')+'" id="mpSlot" aria-hidden="true"></div>';
}
function musicPlace(){
  var host=document.getElementById('smlmusic'); if(!host) return;
  var slot=tab==='focus' && host.getAttribute('data-moved')!=='1' && document.getElementById('mpSlot');
  if(slot){
    var r=slot.getBoundingClientRect();
    var want={ top:Math.round(r.top+window.scrollY)+'px', left:Math.round(r.left+window.scrollX)+'px', width:Math.round(r.width)+'px', height:Math.round(r.height)+'px', bottom:'auto', right:'auto' };
    if(!host.classList.contains('inslot')) host.classList.add('inslot');
    for(var k in want) if(host.style[k]!==want[k]) host.style[k]=want[k];
  } else if(host.classList.contains('inslot')){
    host.classList.remove('inslot');
    ['top','left','width','height','bottom','right'].forEach(function(k){ host.style[k]=''; });
  }
}
/* drag the docked player anywhere by its title bar (size via the CSS resize
   corner). Position lives on the host element, so track changes keep it. */
function musicDragInit(host){
  var bar=host.querySelector('.mp-bar'); if(!bar) return;
  bar.style.cursor='move'; bar.style.touchAction='none';
  bar.addEventListener('pointerdown',function(e){
    if(e.target.tagName==='BUTTON') return;
    var r=host.getBoundingClientRect(), ox=e.clientX-r.left, oy=e.clientY-r.top;
    /* dragged once, it stays where you put it, also on the Focus screen */
    host.setAttribute('data-moved','1');
    if(host.classList.contains('inslot')){ host.classList.remove('inslot'); host.style.left=r.left+'px'; host.style.top=r.top+'px'; }
    function mv(ev){
      var x=Math.max(4,Math.min(window.innerWidth-r.width-4,ev.clientX-ox));
      var y=Math.max(4,Math.min(window.innerHeight-36,ev.clientY-oy));
      host.style.left=x+'px'; host.style.top=y+'px'; host.style.bottom='auto'; host.style.right='auto';
    }
    function up(){ document.removeEventListener('pointermove',mv); document.removeEventListener('pointerup',up); }
    document.addEventListener('pointermove',mv); document.addEventListener('pointerup',up);
    e.preventDefault();
  });
}
function hideMusicPlayer(){ var h=document.getElementById('smlmusic'); if(h) h.remove(); var sl=document.getElementById('mpSlot'); if(sl) sl.remove(); noiseStop(); if(state&&state.activeFocus) musicHiddenFor=state.activeFocus.startedAt; }
function openMusicWin(){
  var id=musicId(); if(!id) return;
  window.open('https://www.youtube.com/watch?v='+id,'smlMusic','width=520,height=340,menubar=no,toolbar=no,location=no');
}
function ringSvg(pct,cls,size){
  size=size||190;
  var r=Math.round(size/2-9), c=size/2, C=2*Math.PI*r;
  return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'">'+
    '<circle cx="'+c+'" cy="'+c+'" r="'+r+'" fill="none" stroke="var(--line)" stroke-width="9"/>'+
    '<circle id="ringFg" data-r="'+r+'" cx="'+c+'" cy="'+c+'" r="'+r+'" fill="none" stroke="'+(cls==='brk'?'var(--orange)':'var(--xp)')+'" stroke-width="9" stroke-linecap="round" stroke-dasharray="'+C+'" stroke-dashoffset="'+(C*(1-pct))+'" style="transition:stroke-dashoffset 1s linear"/></svg>';
}
/* ---------- the gold mine (focus reward, batch 7) ----------
   Every 5 hours of focus digs one gold ingot (RPG.mine in core.js; the
   drawings are PX.mine and PX.vault in art.js). The vein fills live while a
   session runs, the ingot is banked when the session is collected, and the
   vault shows them all, on the Focus screen and on Progress. Nothing is saved
   for it: it reads lifetime focus, so it carries over days and devices. */
/* the mine including the session still running (its worked minutes) */
function mineNow(){
  var f=state.activeFocus;
  return RPG.mine(state, f?Math.floor(A.focusWorkedMs(state)/60000):0);
}
/* "1h 31m", "2h" (no "0m"), "45m" */
function mineLeftTxt(m){ var h=Math.floor(m.left/60), mm=m.left%60; return h?(h+'h'+(mm?' '+mm+'m':'')):mm+'m'; }
/* "1 gold bar", "7 gold bars". The screens say gold bar, not ingot or vein:
   plainer words for a new player. The code keeps its own names (ingots). */
function barsTxt(n){ return n+' gold bar'+(n===1?'':'s'); }
/* the scene alone (the timer box and full focus both draw it) */
function mineArt(m, still){
  return window.PX&&PX.mine?PX.mine(m.pct, still, 'Gold mine: next gold bar '+Math.floor(m.pct*100)+' percent dug', m.pick&&m.pick.id):'';
}
/* the live scene on the running timer: the miner swings unless paused. The
   share dug sits on the rock, top right (#minePct), with the mine sounds
   switch beside it (#mineSnd); when the next gold bar comes is in the line
   under the scene (focusMetaHtml). mineTick() updates them in place. */
function minePctHtml(m){
  return (window.PX&&PX.ingot?PX.ingot('mini'):'')+'<b>'+Math.floor(m.pct*100)+'%</b>';
}
function mineBoxHtml(m, still){
  var art=mineArt(m, still);
  return '<div class="minebox" id="mineBox"><div class="minestage">'+art+
    '<div class="minehud">'+mineSndBtn()+'<span class="minepct" id="minePct" title="Next gold bar: share dug">'+minePctHtml(m)+'</span></div></div></div>';
}
/* The one quiet line under the scene: when the next gold bar comes (on the
   work screen) and today's focus, against the daily goal when one is set.
   It counts the session still running. On a break it adds the HP the break
   gives back, where HP is in play. */
function focusMetaInner(withMine){
  var f=state.activeFocus, live=f?Math.floor(A.focusWorkedMs(state)/60000):0;
  var g=RPG.focusGoal(state, live), parts=[];
  if(withMine) parts.push('Next gold bar in <b class="au">'+mineLeftTxt(RPG.mine(state, live))+'</b>');
  parts.push(g.met?'<span class="dgok">Goal met:</span> <b>'+fmtHmShort(g.today)+'</b> today'
                  :'Today <b>'+fmtHmShort(g.today)+'</b>'+(g.on?' of '+fmtHmShort(g.goal):''));
  if(f && f.phase==='break' && !f.awaitingBreak && sysOn('stakes')) parts.push('<b class="ok">+3 ❤️</b> when the break ends');
  return parts.map(function(p){ return '<span>'+p+'</span>'; }).join('');
}
function focusMetaHtml(withMine){
  return '<div class="fmeta" id="focusMeta" data-mine="'+(withMine?1:0)+'">'+focusMetaInner(withMine)+'</div>';
}
/* the vault drawing with its one line, for the setup screen and Progress */
function vaultHtml(m){
  var art=window.PX&&PX.vault?PX.vault(m.ingots, barsTxt(m.ingots)+' in your vault'):'';
  var line=m.ingots
    ?'<b>'+barsTxt(m.ingots)+'</b> in your vault · next in <b>'+mineLeftTxt(m)+'</b>'
    :'Your first gold bar in <b>'+mineLeftTxt(m)+'</b> of focus';
  return '<div class="vault">'+art+'<div class="vaultline">'+line+'</div>'+vaultGoalHtml(m)+'</div>';
}
/* What filling the vault is for: the pickaxe the miner swings now and the
   next one, with how many gold bars are left to reach it (RPG.MINE_PICKS). */
function vaultGoalHtml(m){
  if(!m.pick) return '';
  var dot='<span class="pickdot pk-'+m.pick.id+'" aria-hidden="true"></span>';
  return '<div class="vaultgoal">'+dot+'<span>'+esc(m.pick.name)+'</span>'+
    (m.next?'<span class="vgnext">Next: <b>'+esc(m.next.name)+'</b> in '+barsTxt(m.next.more)+'</span>'
           :'<span class="vgnext">The best pickaxe there is</span>')+'</div>';
}
/* Progress: the vault and the vein, with the rule said once */
function goldMinePanel(){
  var m=RPG.mine(state);
  return '<div class="panel minepanel"><h3>Gold mine</h3>'+
    vaultHtml(m)+'<div class="hint">Every 5h of focus digs out one gold bar. Gold bars earn better pickaxes and titles.</div></div>';
}
/* The moment an ingot is banked (stopFocus). Queued, so a level-up paid by the
   same session shows first and this follows when it closes. */
function ingotScreen(before, after){
  var chest=after.chests>before.chests;
  var ingot=window.PX&&PX.ingot?'<span class="cer-ingot" aria-hidden="true">'+PX.ingot()+'</span>':'';
  confetti(true);
  ceremony({
    badge:'<span class="cer-ring" aria-hidden="true"></span>'+ingot,
    kicker:'GOLD MINE',
    title:chest?'A chest of gold':'Gold bar mined',
    sub:chest?'Ten gold bars, packed into chest number '+after.chests+'.':'Five hours of focus, dug out of the rock.',
    rows:['<div class="cer-vault">'+(window.PX&&PX.vault?PX.vault(after.ingots):'')+'</div>',
      cerRow('⏳','Your vault holds '+barsTxt(after.ingots),'The next one starts now')].concat(
      /* a new pickaxe earned with this gold bar */
      after.pick && before.pick && after.pick.id!==before.pick.id
        ?[cerRow('⛏️','New: '+esc(after.pick.name),'Your miner swings it from now on')]
        :(after.next?[cerRow('🎯','Next: '+esc(after.next.name),barsTxt(after.next.more)+' to go')]:[]))
  });
}
/* The Focus button on a quest row. It cannot touch the form directly, because
   the form does not exist yet: go() re-renders the whole view. So it parks the
   id and lets renderFocus pick it up. */
function focusOnQuest(id){ focusPreselect=id; go('focus'); }
function renderFocus(){
  var f=state.activeFocus;
  /* Turn the parked id into the pick the chips read (focusDraft.goal). Doing
     it here, before the markup is built, is the only moment the chips and the
     pick are guaranteed to agree. A quest that was deleted in between leaves
     no pick, which is the honest result. */
  if(focusPreselect){
    var pre=state.quests.find(function(q){return q.id===focusPreselect;});
    if(pre) focusDraft.goal='q:'+pre.id;
    focusPreselect=null;
  }
  /* Every branch below writes #view from scratch, so the back row is prefixed
     to each one rather than injected afterwards. Drop it from a branch and that
     state of the timer becomes a dead end. */
  var head=viewBackHead('Focus');
  if(f){
    var paused=!!f.pausedAt;
    var refNow=f.pausedAt||Date.now();
    var phaseTotal=(f.phase==='work'?f.work:f.brk)*60000;
    var left=f.phaseEnd-refNow, pct=RPG.clamp(1-left/phaseTotal,0,1);
    var ot=f.awaitingBreak?A.focusOvertime(state):null;
    if(ot && ot.ask){
      $('#view').innerHTML=head+overtimeCardHtml(f, ot);
    } else if(f.awaitingBreak){
      /* work phase finished - wait for the user to start the break (the alarm
         already rang). The bell stands upright and centred and pulses; it used
         to swing, and a still frame of the swing read as a crooked icon.
         data-ot: see otKey(). */
      $('#view').innerHTML=head+'<div class="panel focusbox break" data-ot="'+otKey(ot)+'">'+
        '<div class="phase brk">TIME FOR A BREAK</div>'+
        '<div class="bellbox" aria-hidden="true">🔔</div>'+
        focusMetaHtml(false)+
        (ot && ot.stale?'<p class="othelp">Your break waited over '+fmtHmShort(RPG.FOCUS_OVERTIME_STALE_MIN)+', too long to count as overtime.</p>':'')+
        '<div class="fbtns"><button class="btn go" aria-keyshortcuts="Space" title="Start the break (Space)" onclick="startBreakBtn()">▶ Start '+f.brk+'-min break</button>'+
        '<button class="btn buy" onclick="stopFocus()">⏹ Stop &amp; collect</button></div>'+
        '<div class="fextra"><button type="button" class="linkbtn" onclick="skipToWork()">Skip the break, keep working</button></div></div>';
    } else if(f.phase==='work'){
      /* The work screen, kept to what you need while you work. Top to bottom:
         what you are on (Switch changes it), the time left, a thin bar for
         the phase, the mine, one quiet line (next gold bar, today against
         the daily goal), Pause and Stop & collect, then the view options as
         plain links. The keys still work (Space, F, S, P, M, ?): they are in
         each button's tooltip and under Shortcuts, not printed on the buttons.
         #countdown and #phaseBar are what checkFocus() updates every second,
         #focusMeta is what mineTick() updates every minute. */
      $('#view').innerHTML=head+'<div class="panel focusbox work'+(paused?' paused':'')+'">'+
        focusTaskLine(f, paused)+
        '<div class="ftime" id="countdown">'+fmtTime(left)+'</div>'+
        '<div class="bar phasebar" aria-hidden="true"><i id="phaseBar" style="width:'+(pct*100).toFixed(1)+'%"></i></div>'+
        mineBoxHtml(mineNow(), paused)+
        focusMetaHtml(true)+
        focusMusicNote()+
        '<div class="fbtns">'+
        (paused?'<button class="btn go" aria-keyshortcuts="Space" title="Resume (Space)" onclick="resumeFocusUI()">▶ Resume</button>'
               :'<button class="btn" aria-keyshortcuts="Space" title="Pause (Space)" onclick="pauseFocusUI()">⏸ Pause</button>')+
        '<button class="btn buy" onclick="stopFocus()">⏹ Stop &amp; collect</button></div>'+
        '<div class="fextra">'+
        (paused?'':'<button type="button" class="linkbtn zenbtn" aria-keyshortcuts="F" title="Only the mine and the time, full screen (F)" onclick="zenOpen()">Full focus</button>'+
          (pipSupported()?'<button type="button" class="linkbtn pipbtn" aria-keyshortcuts="P" title="The time stays on top of your other windows (P)" onclick="pipOpen()">Floating timer</button>':''))+
        '<button type="button" class="linkbtn kbonly" onclick="openFocusKeys()" title="Keyboard shortcuts (?)">Shortcuts</button></div></div>';
      /* get the floating timer's video ready now, so its button works on the
         first tap; and pick up a bat or visitor already on their way */
      setTimeout(pipPrepare,0);
      if(!paused) mineLifeResume();
    } else {
      /* the break: same layout as the work screen, with the miner resting
         by a campfire (PX.camp) where the mine was */
      $('#view').innerHTML=head+'<div class="panel focusbox break rest'+(paused?' paused':'')+'">'+
        '<div class="ftask">'+(paused?'<span class="fpz">Paused</span>':'')+'<span class="ftn">Break</span></div>'+
        '<div class="ftime" id="countdown">'+fmtTime(left)+'</div>'+
        '<div class="bar phasebar" aria-hidden="true"><i id="phaseBar" style="width:'+(pct*100).toFixed(1)+'%"></i></div>'+
        '<div class="minebox campbox">'+(window.PX&&PX.camp?PX.camp(paused):'')+'</div>'+
        focusMetaHtml(false)+focusMusicNote()+
        '<div class="fbtns">'+
        (paused?'<button class="btn go" aria-keyshortcuts="Space" title="Resume (Space)" onclick="resumeFocusUI()">▶ Resume</button>':'<button class="btn" aria-keyshortcuts="Space" title="Pause (Space)" onclick="pauseFocusUI()">⏸ Pause</button>')+
        '<button class="btn" onclick="skipBreak()">⏭ Skip break</button>'+
        '<button class="btn buy" onclick="stopFocus()">⏹ Stop &amp; collect</button></div></div>';
    }
    /* room for the music player under the timer (musicPlace) */
    $('#view').insertAdjacentHTML('beforeend', musicSlotHtml());
  } else {
    var modes=[[25,5,'25 / 5'],[50,10,'50 / 10'],[90,15,'90 / 15'],[50,0,'No breaks']];
    /* No how-to list: the rhythm chips, the two chip rows and the Start label
       say what they do. The 5-minute minimum is told by the toast when a
       session stops short. */
    $('#view').innerHTML=head+'<div class="panel focusbox setup">'+
      /* the title, with today's focus against the daily goal on its right */
      '<div class="fsetup-top"><h3 class="fsetup-h">Focus session</h3>'+dayGoalHtml()+'</div>'+
      focusDoneCard()+
      /* each rhythm: the work time big, the break small under it. The Start
         button spells the chosen one out in full. */
      '<div class="durchips">'+modes.map(function(m){
        var on=!focusMode.custom&&focusMode.work===m[0]&&focusMode.brk===m[1];
        return '<button class="'+(on?'on':'')+'" aria-pressed="'+on+'" aria-label="'+m[0]+' minutes of work, '+(m[1]?m[1]+' minute break':'no breaks')+'" onclick="focusMode={work:'+m[0]+',brk:'+m[1]+',custom:false};render()"><b>'+m[0]+' min</b><small>'+(m[1]?'+'+m[1]+' break':'no break')+'</small></button>';}).join('')+
        '<button class="'+(focusMode.custom?'on':'')+'" aria-pressed="'+!!focusMode.custom+'" onclick="focusMode={work:focusMode.work,brk:focusMode.brk,custom:true};render()"><b>Custom</b><small>your times</small></button>'+
      '</div>'+
      '<div class="form fform">'+
      (focusMode.custom?'<div class="row fcustom"><label style="font-size:12px;color:var(--muted)">Work<input id="fWork" type="number" inputmode="numeric" min="'+FOCUS_LIMITS.work[0]+'" max="'+FOCUS_LIMITS.work[1]+'" value="'+focusMode.work+'" placeholder="work min" style="max-width:90px" aria-describedby="fCustHint" oninput="focusCustomIn(this,\'work\')" onchange="focusCustomIn(this,\'work\',true)"></label>'+
        '<label style="font-size:12px;color:var(--muted)">Break<input id="fBrk" type="number" inputmode="numeric" min="'+FOCUS_LIMITS.brk[0]+'" max="'+FOCUS_LIMITS.brk[1]+'" value="'+focusMode.brk+'" placeholder="break" style="max-width:80px" aria-describedby="fCustHint" oninput="focusCustomIn(this,\'brk\')" onchange="focusCustomIn(this,\'brk\',true)"></label>'+
        '<span class="fcusthint" id="fCustHint" aria-live="polite"></span></div>':'')+
      '<input id="fLabel" placeholder="What are you working on? (e.g. Essay draft)" value="'+esc(focusDraft.label)+'" oninput="focusDraft.label=this.value">'+
      focusSkillChips()+
      focusProjectChips()+
      '<div class="hint fproj" id="fProj" aria-live="polite">'+focusProjText(focusDraft.goal)+'</div>'+
      musicPickerHtml()+
      '<div class="fstartbar"><button class="btn wide go fstart" aria-keyshortcuts="Enter" title="Start (Enter)" onclick="startFocus()">▶ <span>Start <span id="fStartMin">'+focusMode.work+'</span> min focus</span></button></div></div>'+
      /* the vault replaces the old "Lifetime focus" line: it is the same
         number, turned into gold (the hours are in its tooltip) */
      '<div class="payline vaultwrap" title="Lifetime focus: '+fmtHm(state.counters.focusMin)+'">'+vaultHtml(RPG.mine(state))+'</div></div>';
  }
}
/* ---------- the music picker ----------
   On the Focus screen it is one row: the current choice and Change. Change
   opens a sheet with every choice as a tile, in three groups (Music, Sounds,
   Other), so the screen never grows and Start stays in reach. A pick closes
   the sheet. The MUSIC list (top of the file) is the only place to add one. */
function musicPickerHtml(){
  var k=MUSIC[state.settings.music]?state.settings.music:'none', cur=MUSIC[k];
  var url=k==='custom'?'<input id="fUrl" placeholder="Paste a YouTube link" value="'+esc(state.settings.musicUrl)+'" onchange="state.settings.musicUrl=this.value;persist()">':'';
  return '<button type="button" class="mcur" aria-haspopup="dialog" onclick="openMusicSheet()">'+
    '<span class="mlab">Music</span><span class="mi" aria-hidden="true">'+cur.icon+'</span><span class="mn">'+esc(cur.label)+'</span><span class="mchg">Change</span></button>'+url;
}
function openMusicSheet(){
  var k=MUSIC[state.settings.music]?state.settings.music:'none';
  var groups=[['music','Music'],['sounds','Sounds'],['other','Other']];
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box musicsheet"><h2>Music while you work</h2>'+groups.map(function(g){
    return '<div class="mgl">'+g[1]+'</div><div class="mtiles" role="radiogroup" aria-label="'+g[1]+'">'+
      Object.keys(MUSIC).filter(function(id){ return MUSIC[id].group===g[0]; }).map(function(id){
        var on=id===k;
        return '<button type="button" role="radio" aria-checked="'+on+'" class="mtile'+(on?' on':'')+'" onclick="pickMusic(\''+id+'\')">'+
          '<span class="mi" aria-hidden="true">'+MUSIC[id].icon+'</span><span class="mn">'+esc(MUSIC[id].label)+'</span></button>';
      }).join('')+'</div>';
  }).join('')+'<div class="setrow" style="margin-top:14px"><button class="btn" onclick="closeModal()">Close</button></div></div>';
}
function pickMusic(k){ if(!MUSIC[k]) return; state.settings.music=k; persist(); closeModal(); render(); }
/* ---------- what the session is for: chips, not drop-downs ----------
   Life areas are one tap each (a second tap clears): there are at most
   MAX_SKILLS of them, so the row stays bounded. Projects and quests can run
   into dozens, so only FOCUS_CHIPS of them show as chips: the one already
   picked, then the projects with focus this month, then open main quests,
   then folders. "More" opens the full list (focusMoreList) in place of the
   row, drawn with the same chips. Every chip writes focusDraft, and
   startFocus() reads focusDraft, so the chips and the list can never
   disagree. Ids go into onclick strings, which is safe because migrate keeps
   every id to [A-Za-z0-9_-] (fixIds). Above FOCUS_FILTER_AT choices the
   list gets a Find field (about where the list starts to scroll on a phone). */
var FOCUS_CHIPS=4, FOCUS_FILTER_AT=12, focusMoreOpen=false;
function focusPick(kind,v){
  focusDraft[kind]=focusDraft[kind]===v?'':v;
  if(kind==='goal') focusAutoSkill();
  focusChipsRefresh();
}
/* a step chip: pick it, or (tapped again) go back to its main quest */
function focusPickStep(v){ focusDraft.goal=v; focusAutoSkill(); focusChipsRefresh(); }
/* picking a quest also picks its life area, when none is chosen yet, so its
   XP lands where the quest already says it belongs */
function focusAutoSkill(){
  if(!focusDraft.goal || focusDraft.skill) return;
  var q=focusDraft.goal.slice(0,2)==='q:'?state.quests.find(function(x){return x.id===focusDraft.goal.slice(2);}):null;
  if(q && q.skillId && state.skills.some(function(sk){return sk.id===q.skillId;})) focusDraft.skill=q.skillId;
}
/* the main quest a choice belongs to: 'g:X' itself, or a step of X */
function focusGoalOf(v){
  v=String(v||'');
  if(v.slice(0,2)==='g:') return v.slice(2);
  if(v.slice(0,2)==='q:'){ var q=state.quests.find(function(x){return x.id===v.slice(2);}); return q&&q.main?q.main:''; }
  return '';
}
/* the chips live on the setup screen or in the Switch task sheet: redraw
   whichever is showing */
function focusChipsRefresh(){ if(document.querySelector('#modal.show .switchsheet')) drawSwitchSheet(); else render(); }
function focusSkillChips(){
  if(!state.skills.length) return '';
  return '<div class="flabel">Life area</div><div class="fchips" role="group" aria-label="Life area">'+
    state.skills.map(function(s){
      var on=focusDraft.skill===s.id;
      return '<button type="button" class="fchip'+(on?' on':'')+'" aria-pressed="'+on+'" onclick="focusPick(\'skill\',\''+s.id+'\')">'+esc(s.icon)+' '+esc(s.name)+'</button>';
    }).join('')+'</div>';
}
/* the label of a 'g:'/'q:'/'f:' choice, '' when it is gone or finished */
function focusLinkLabel(v){
  v=String(v||''); var k=v.slice(0,2), id=v.slice(2), x;
  if(k==='g:'){ x=state.goals.find(function(g){return g.id===id && !g.doneOn;}); return x?'🏆 '+x.title:''; }
  if(k==='f:'){ x=(state.folders||[]).find(function(f){return f.id===id;}); return x?'📁 '+x.name:''; }
  if(k==='q:'){ x=state.quests.find(function(q){return q.id===id && (q.recurring || !q.doneOn);}); return x?(x.main?'↳ ':x.recurring?'🔁 ':'📌 ')+x.title:''; }
  return '';
}
/* how many choices the full list holds (focusMoreGroups). A main quest's
   steps are not in it: they show under the main quest once it is picked. */
function focusLinkCount(){
  return focusMoreGroups().reduce(function(n,g){ return n+g[1].length; },0);
}
/* the full list, in groups: [label, ['g:id'|'f:id'|'q:id', ...]] */
function focusMoreGroups(){
  var t=RPG.todayKey(), now=new Date();
  return [
    ['Main quests', state.goals.filter(function(g){ return !g.doneOn; }).map(function(g){ return 'g:'+g.id; })],
    ['Folders', (state.folders||[]).map(function(f){ return 'f:'+f.id; })],
    ['Side quests', state.quests.filter(function(q){ return !q.recurring && !q.doneOn && !q.main; }).map(function(q){ return 'q:'+q.id; })],
    ['Today’s dailies', state.quests.filter(function(q){ return q.recurring && q.doneOn!==t && RPG.questActiveOn(q,now); }).map(function(q){ return 'q:'+q.id; })]
  ];
}
/* one project chip; lit when it is the pick, or the main quest of a picked
   step. In the full list a tap also folds the list back to the row. */
function focusChipHtml(v, inList){
  var on=focusDraft.goal===v || (v.slice(0,2)==='g:' && focusGoalOf(focusDraft.goal)===v.slice(2));
  return '<button type="button" class="fchip proj'+(on?' on':'')+'" aria-pressed="'+on+'" data-v="'+v+'" onclick="'+(inList?'focusMoreOpen=false;':'')+'focusPick(\'goal\',\''+v+'\')">'+esc(focusLinkLabel(v))+'</button>';
}
function focusChipLinks(){
  var seen={}, out=[];
  function add(v){ if(!v||seen[v]||!focusLinkLabel(v)) return; seen[v]=1; out.push(v); }
  /* a picked step shows as its main quest here, with the step in the row under it */
  var g=focusGoalOf(focusDraft.goal);
  add(g?'g:'+g:focusDraft.goal);
  projFocus().list.forEach(function(r){ add((r.kind==='folder'?'f:':'g:')+r.id); });
  state.goals.forEach(function(g){ add('g:'+g.id); });
  (state.folders||[]).forEach(function(f){ add('f:'+f.id); });
  /* spare slots go to open side quests, then today's dailies */
  state.quests.forEach(function(q){ if(!q.recurring && !q.main && !q.doneOn) add('q:'+q.id); });
  state.quests.forEach(function(q){ if(q.recurring && q.doneOn!==RPG.todayKey() && RPG.questActiveOn(q,new Date())) add('q:'+q.id); });
  return out.slice(0,FOCUS_CHIPS);
}
/* With a main quest picked, its open steps (five at most) as small chips:
   pick the one you are on and the minutes count for that step as well as
   for the main quest. Tapping the step again goes back to the main quest. */
function focusStepChips(){
  var g=focusGoalOf(focusDraft.goal); if(!g) return '';
  var all=state.quests.filter(function(q){ return q.main===g && !q.doneOn; }), steps=all.slice(0,5);
  /* a step picked from its row ("Focus on it") stays in sight even past the fifth */
  all.slice(5).forEach(function(q){ if(focusDraft.goal==='q:'+q.id) steps.push(q); });
  if(!steps.length) return '';
  return '<div class="fsteps" role="group" aria-label="Step"><span class="fsl">Step</span>'+steps.map(function(q){
    var on=focusDraft.goal==='q:'+q.id;
    return '<button type="button" class="fchip step'+(on?' on':'')+'" aria-pressed="'+on+'" onclick="focusPickStep(\''+(on?'g:'+g:'q:'+q.id)+'\')">'+esc(q.title)+'</button>';
  }).join('')+'</div>';
}
function focusProjectChips(){
  var all=focusLinkCount(); if(!all) return '';
  var links=focusChipLinks(), more=all>links.length, open=more&&focusMoreOpen;
  return '<div class="flabel">Project or quest <span class="opt">optional</span></div>'+
    (open?focusMoreList(all)
      :'<div class="fchips" role="group" aria-label="Project or quest">'+
        links.map(function(v){ return focusChipHtml(v,false); }).join('')+
        (more?'<button type="button" class="fchip more" aria-expanded="false" onclick="focusMoreOpen=true;focusChipsRefresh()">More ('+(all-links.length)+')</button>':'')+
      '</div>')+
    focusStepChips();
}
/* More: every choice as the same chips, in groups (focusMoreGroups), in
   place of the row so no chip shows twice. Less stays under the list, out
   of the scroll, so it is always in reach. Above FOCUS_FILTER_AT choices a
   Find field filters in place (focusFilter). No autofocus: on a phone it
   would pop the keyboard up. */
function focusMoreList(all){
  var find=all>FOCUS_FILTER_AT;
  return '<div class="fmore">'+
    (find?'<input type="search" class="fmfind" placeholder="Find a project or quest" aria-label="Find a project or quest" oninput="focusFilter(this)">':'')+
    '<div class="fmlist'+(find?' scroll':'')+'">'+
      focusMoreGroups().filter(function(g){ return g[1].length; }).map(function(g){
        return '<div class="fmg" role="group" aria-label="'+g[0]+'"><div class="fmgl">'+g[0]+'</div>'+
          '<div class="fchips">'+g[1].map(function(v){ return focusChipHtml(v,true); }).join('')+'</div></div>';
      }).join('')+
      '<div class="fmnone" hidden>Nothing matches</div>'+
    '</div>'+
    '<button type="button" class="fchip more" aria-expanded="true" onclick="focusMoreOpen=false;focusChipsRefresh()">Less</button></div>';
}
/* Find: hides chips in place, without a redraw, so the field keeps focus
   and the phone keyboard stays up. A group with nothing left hides too. */
function focusFilter(el){
  var q=String(el.value||'').trim().toLowerCase(), box=el.closest('.fmore'), any=false;
  if(!box) return;
  [].forEach.call(box.querySelectorAll('.fmg'), function(g){
    var shown=0;
    [].forEach.call(g.querySelectorAll('.fchip'), function(c){
      var hit=!q || c.textContent.toLowerCase().indexOf(q)>=0;
      c.hidden=!hit; if(hit) shown++;
    });
    g.hidden=!shown; if(shown) any=true;
  });
  box.querySelector('.fmnone').hidden=any;
}
/* Which project a focus choice counts for: a main quest directly, a step's
   main quest, else the folder (of the quest, or picked directly). The same
   rule stopFocus applies in core.js. */
function focusProjectOf(link){
  var id=String(link||'').slice(2), k=String(link||'').slice(0,2);
  if(k==='g:'){ var g=state.goals.find(function(x){return x.id===id;}); return g?{kind:'goal',id:g.id,name:g.title}:null; }
  if(k==='f:'){ var f=(state.folders||[]).find(function(x){return x.id===id;}); return f?{kind:'folder',id:f.id,name:f.name}:null; }
  if(k==='q:'){
    var q=state.quests.find(function(x){return x.id===id;}); if(!q) return null;
    if(q.main) return focusProjectOf('g:'+q.main);
    if(q.folder) return focusProjectOf('f:'+q.folder);
  }
  return null;
}
/* the line under the picker: how much focus this project has had */
function focusProjText(link){
  var p=focusProjectOf(link);
  if(!p){
    /* a quest that is in no project still says where its time goes */
    var q=String(link||'').slice(0,2)==='q:'?state.quests.find(function(x){return x.id===String(link).slice(2);}):null;
    return q?'📌 <b>'+esc(q.title)+'</b>: '+((q.focusMin||0)>0?fmtHm(q.focusMin)+' focused so far':'its first focus session'):'';
  }
  var line=projFocusLine(p.kind,p.id);
  return (p.kind==='folder'?'📁 ':'🏆 ')+'<b>'+esc(p.name)+'</b>: '+(line||'no focus yet this month');
}
function focusProjHint(){ var el=$('#fProj'); if(el) el.innerHTML=focusProjText(focusDraft.goal); }
/* ---------- the daily focus goal (Focus screen) ----------
   On the setup screen, one small button on the title's right: today's focus
   against the goal (RPG.focusGoal) with a thin bar under it. It opens the
   choices (RPG.FOCUS_GOALS), where the streak of days in a row is shown.
   The running timer says the same in its quiet line (focusMetaInner) and
   mineTick says so the moment the goal is reached. Collecting the session
   that reaches it brings the "Goal reached" moment (dayGoalScreen). */
function fmtHmShort(min){ var h=Math.floor(min/60), m=Math.round(min%60); return h?h+'h'+(m?' '+m+'m':''):m+'m'; }
function dayGoalHtml(){
  var g=RPG.focusGoal(state, 0);
  if(!g.on) return '<button type="button" class="dgbtn off" onclick="openGoalSheet()">Set a daily goal</button>';
  return '<button type="button" class="dgbtn'+(g.met?' met':'')+'" id="dayGoal" onclick="openGoalSheet()" title="Daily focus goal. Tap to change it">'+
    '<span class="dgt"><b>'+fmtHmShort(g.today)+'</b> / '+fmtHmShort(g.goal)+' today</span>'+
    '<span class="dgbar" aria-hidden="true"><i style="width:'+Math.round(g.pct*100)+'%"></i></span></button>';
}
function openGoalSheet(){
  var cur=state.settings.focusGoal||0, m=$('#modal'); m.className='modal show';
  var g=RPG.focusGoal(state, 0);
  m.innerHTML='<div class="box goalsheet"><h2>Daily focus goal</h2>'+
    '<div class="hint">Reach it on days in a row to build a streak.</div>'+
    (g.on && (g.streak || g.best)?'<div class="dgstreak">Streak <b>'+g.streak+' day'+(g.streak===1?'':'s')+'</b> · best '+g.best+'</div>':'')+
    '<div class="fchips" role="radiogroup" aria-label="Daily focus goal">'+RPG.FOCUS_GOALS.map(function(v){
      var on=v===cur;
      return '<button type="button" role="radio" aria-checked="'+on+'" class="fchip'+(on?' on':'')+'" onclick="pickFocusGoal('+v+')">'+(v?fmtHmShort(v):'Off')+'</button>';
    }).join('')+'</div>'+
    '<div class="setrow" style="margin-top:14px"><button class="btn" onclick="closeModal()">Close</button></div></div>';
}
function pickFocusGoal(v){ A.setFocusGoal(state,v); persist(); closeModal(); render(); }
/* the moment a collected session reaches the goal (queued like the others) */
function dayGoalScreen(dg){
  SND.chest(); confetti();
  ceremony({
    badge:'<span class="cer-flame" aria-hidden="true">🔥</span><span class="cer-num">'+dg.streak+'</span>',
    kicker:'DAILY FOCUS GOAL',
    title:'Goal reached',
    sub:fmtHmShort(dg.goal)+' of focus today.',
    rows:[cerRow('🔥', dg.streak+' day'+(dg.streak===1?'':'s')+' in a row', dg.streak>1?'Keep it alive tomorrow':'Reach it again tomorrow to start a streak')]
  });
}
/* the running session reaching the goal mid-way: said once a day. The day
   it was said is kept in this browser, so a reload does not say it again
   (a convenience only: if storage is blocked it may repeat, nothing else). */
var dayGoalToldOn=(function(){ try{ return localStorage.getItem('sml.dayGoalTold'); }catch(e){ return null; } })();
function dayGoalTick(){
  var g=RPG.focusGoal(state, Math.floor(A.focusWorkedMs(state)/60000)), today=RPG.todayKey();
  if(g.on && g.met && state.counters.focusGoalDay!==today && dayGoalToldOn!==today){
    dayGoalToldOn=today; SND.chest();
    try{ localStorage.setItem('sml.dayGoalTold', today); }catch(e){}
    toast('<span class="c">Daily focus goal reached. Collect the session to count it</span>');
  }
}
/* ---------- "Done with it?" ----------
   A session linked to a quest (a side quest, a step or a daily) ends with one
   question at the top of the Focus screen: did you finish it? Mark it done
   clears the quest right there with its usual XP and coins (doQuest), so
   there is no trip to the Quests tab. The Switch task sheet asks the same as
   a tick box. Main quests and folders are not asked: a main quest is done
   when its steps are, and a folder never is. focusDoneAsk holds the quest id
   until it is answered; it is not saved. */
var focusDoneAsk=null, switchDoneChecked=false;
/* the quest if it is still open: not done, or for a daily not done today */
function focusOpenQuest(id){
  var q=state.quests.find(function(x){ return x.id===id; }); if(!q) return null;
  return (q.recurring ? q.doneOn===RPG.todayKey() : !!q.doneOn) ? null : q;
}
function focusDoneCard(){
  var q=focusDoneAsk&&focusOpenQuest(focusDoneAsk);
  if(!q){ focusDoneAsk=null; return ''; }
  return '<div class="doneask" role="group" aria-label="Done with it?"><span class="dq">Done with <b>'+esc(q.title)+'</b>?</span>'+
    '<span class="da"><button class="btn go small" onclick="focusDoneYes()">✓ Mark it done</button>'+
    '<button class="btn ghost small" onclick="focusDoneNo()">Not yet</button></span></div>';
}
function focusDoneYes(){ var id=focusDoneAsk; focusDoneAsk=null; if(id && focusOpenQuest(id)) doQuest(id); else render(); }
function focusDoneNo(){ focusDoneAsk=null; render(); }
/* ---------- switching task mid-session ----------
   "Switch task" under the timer opens a sheet with the same chips as the
   setup screen. Switching collects the minutes so far for the old task (as
   Stop & collect would) and keeps the same timer running for the new one
   (A.switchFocus in core.js). focusDraft holds the sheet's choices while it
   is open; it starts from what the session is for now. */
function focusLinkOf(f){ return f.goalId?'g:'+f.goalId:f.questId?'q:'+f.questId:f.folderId?'f:'+f.folderId:''; }
/* The top line of the running timer: what you are on (the session's label,
   else its project or quest, else just "Focus") and Switch beside it.
   Paused says so in front. */
function focusTaskLine(f, paused){
  var name=f.label||focusLinkLabel(focusLinkOf(f));
  return '<div class="ftask">'+(paused?'<span class="fpz">Paused</span>':'')+
    '<span class="ftn">'+(name?esc(name):'Focus')+'</span>'+
    '<button type="button" class="swbtn" aria-keyshortcuts="S" title="Switch task (S)" onclick="openSwitchTask()">Switch</button></div>';
}
function openSwitchTask(){
  var f=state.activeFocus; if(!f) return;
  focusDraft={label:f.label||'', skill:f.skillId||'', goal:focusLinkOf(f)}; focusMoreOpen=false; switchDoneChecked=false;
  drawSwitchSheet();
}
function drawSwitchSheet(){
  var f=state.activeFocus; if(!f) return;
  var m=$('#modal'); m.className='modal show';
  var mins=Math.floor(A.focusWorkedMs(state)/60000);
  var cur=f.questId?focusOpenQuest(f.questId):null;
  m.innerHTML='<div class="box switchsheet"><h2>Switch task</h2>'+
    '<div class="hint">'+(mins>=5?'The '+mins+' min so far are collected for the current task. ':'')+'The timer keeps running.</div>'+
    /* finished the current quest? tick it and it is cleared as you switch */
    /* the real checkbox stays (keyboard, screen readers, #swDone in tests),
       drawn as the same tick tile a quest row uses */
    (cur?'<label class="swdone"><input type="checkbox" id="swDone" class="sr-only"'+(switchDoneChecked?' checked':'')+' onchange="switchDoneChecked=this.checked"><span class="tick sm" aria-hidden="true">'+svgIcon('check','sm')+'</span><span>I finished <b>'+esc(cur.title)+'</b></span></label>':'')+
    '<input id="swLabel" placeholder="What are you working on now?" value="'+esc(focusDraft.label)+'" oninput="focusDraft.label=this.value">'+
    focusSkillChips()+focusProjectChips()+
    '<div class="setrow" style="margin-top:14px"><button class="btn go" onclick="doSwitchTask()">Switch</button>'+
    '<button class="btn" onclick="closeSwitchTask()">Cancel</button></div></div>';
}
function closeSwitchTask(){ focusDraft={label:'',skill:'',goal:''}; focusMoreOpen=false; closeModal(); }
function doSwitchTask(){
  if(!state.activeFocus) return closeSwitchTask();
  var link=focusLinkLabel(focusDraft.goal)?focusDraft.goal:'';
  var skill=state.skills.some(function(s){return s.id===focusDraft.skill;})?focusDraft.skill:null;
  var label=(($('#swLabel')||{}).value||focusDraft.label||'').trim();
  var mineBefore=RPG.mine(state);
  var was=state.activeFocus.questId, finished=switchDoneChecked && was && focusOpenQuest(was) ? was : null;
  var r=A.switchFocus(state,{skillId:skill, label:label,
    goalId:link.slice(0,2)==='g:'?link.slice(2):null,
    questId:link.slice(0,2)==='q:'?link.slice(2):null,
    folderId:link.slice(0,2)==='f:'?link.slice(2):null});
  closeSwitchTask(); persist(); render(); mineSeen=null;
  var now=label||focusLinkLabel(link)||'a new task';
  if(r && r.collected){
    fx(r.collected);
    toast('⏳ <span class="p">'+r.collected.minutes+' min collected. Now: '+esc(now)+'</span>');
    var mineAfter=RPG.mine(state);
    if(mineAfter.ingots>mineBefore.ingots){ cerQueue.push(function(){ ingotScreen(mineBefore, mineAfter); }); cerPump(); }
    if(r.collected.dayGoal){ var dg=r.collected.dayGoal; cerQueue.push(function(){ dayGoalScreen(dg); }); cerPump(); }
    afterAction();
  } else toast('🎯 <span class="p">Now working on: '+esc(now)+'</span>');
  if(finished) doQuest(finished);   // the quest just finished, cleared with its usual pay
}
/* Custom times. Work runs 5 to 180 minutes (5 is the least that pays,
   FOCUS_MIN_PAY in core.js, and startFocus there clamps to the same range),
   a break 0 to 60. While you type, a number out of range is marked red with
   a line saying the range, and Start keeps the last good number; leaving the
   field (or pressing Start, which leaves it) puts it back in range, so a
   session under 5 minutes cannot be started. Change these and change the
   clamps in RPG.actions.startFocus with them. */
var FOCUS_LIMITS={work:[5,180], brk:[0,60]};
function focusCustomIn(el, kind, done){
  var lim=FOCUS_LIMITS[kind], v=el.value===''?NaN:Math.round(Number(el.value));
  var good=isFinite(v) && v>=lim[0] && v<=lim[1];
  if(done && !good){ v=isFinite(v)?RPG.clamp(v,lim[0],lim[1]):focusMode[kind]; el.value=v; good=true; }
  el.classList.toggle('bad', !good);
  el.setAttribute('aria-invalid', good?'false':'true');
  var hint=$('#fCustHint');
  if(hint) hint.textContent=good?'':(kind==='work'?'Work: '+lim[0]+' to '+lim[1]+' min':'Break: '+lim[0]+' to '+lim[1]+' min');
  if(good){ focusMode[kind]=v; var sm=$('#fStartMin'); if(sm) sm.textContent=focusMode.work; }
}
function startFocus(){
  var wEl=$('#fWork'), bEl=$('#fBrk');
  if(wEl) focusCustomIn(wEl,'work',true);
  if(bEl) focusCustomIn(bEl,'brk',true);
  var w=focusMode.work, b=focusMode.brk;
  /* the chips write focusDraft; a choice that has since been finished or
     deleted (focusLinkLabel '') counts for nothing rather than a dead id */
  var link=focusLinkLabel(focusDraft.goal)?focusDraft.goal:'';
  var skill=state.skills.some(function(s){return s.id===focusDraft.skill;})?focusDraft.skill:null;
  A.startFocus(state,{work:w,brk:b,skillId:skill,
    goalId:link.slice(0,2)==='g:'?link.slice(2):null,
    questId:link.slice(0,2)==='q:'?link.slice(2):null,
    folderId:link.slice(0,2)==='f:'?link.slice(2):null,
    label:($('#fLabel')||{}).value||focusDraft.label});
  focusDraft={label:'',skill:'',goal:''}; focusMoreOpen=false;
  persist(); render(); track('focus_started',{work_min:w,break_min:b,linked:!!link});
}
function stopFocus(){
  var mineBefore=RPG.mine(state);   // read before the session is banked
  var qid=state.activeFocus&&state.activeFocus.questId;
  zenClose(); pipTeardown();
  var r=A.stopFocus(state);
  focusDoneAsk=qid && focusOpenQuest(qid) ? qid : null;   // the Focus screen asks "Done with it?"
  persist(); render(); updateDocTitle();
  mineSeen=null;
  if(!r) return;
  if(r.tooShort){ track('focus_stopped_early',{minutes:r.minutes}); toast('<span class="h">Stopped at '+r.minutes+' min: under 5, nothing earned</span>','dmg'); return; }
  track('focus_completed',{minutes:r.minutes,linked:!!(qid||r.goalTitle||r.questTitle)});
  SND.chest(); confetti(); fx(r);
  toast('⏳ <span class="p">'+r.minutes+' min of real work collected</span>');
  focusPaidAfter(r, mineBefore);
}
/* What follows any paid focus (Stop & collect, Collect overtime): the time
   banked on its main quest or quest, a new gold bar, the daily goal reached. */
function focusPaidAfter(r, mineBefore){
  if(r.goalTitle) toast('🏆 <span class="c">'+fmtHm(r.minutes)+' banked on “'+esc(r.goalTitle)+'”</span>');
  if(r.questTitle) toast('📌 <span class="c">'+fmtHm(r.minutes)+' banked on “'+esc(r.questTitle)+'”</span>');
  var mineAfter=RPG.mine(state);
  if(mineAfter.ingots>mineBefore.ingots){ cerQueue.push(function(){ ingotScreen(mineBefore, mineAfter); }); cerPump(); }
  if(r.dayGoal){ var dg=r.dayGoal; cerQueue.push(function(){ dayGoalScreen(dg); }); cerPump(); }
  afterAction();
}
function startBreakBtn(){ A.startBreak(state); persist(); render(); SND.resume(); }
/* ----- overtime: "Still working?" -----
   A work phase ended and its break has waited long enough that you may have
   kept working (RPG.actions.focusOvertime; the limits are constants at the
   top of core.js). The Focus screen then asks instead of offering the break.
   otKey() names what the break card shows: the question with its minutes,
   the plain break card ('n'), or the plain card with the too-late line
   ('s'). Each card carries it as data-ot, and checkFocus() redraws when it
   no longer matches, so the question appears on its own while you look. */
function otKey(ot){ if(!ot) return ''; return ot.ask?'a'+ot.counted+(ot.min>ot.counted?'c':''):ot.stale?'s':'n'; }
function overtimeAsked(){ var ot=state&&A.focusOvertime(state); return !!(ot&&ot.ask); }
/* "23 min" in a sentence, "1h" from an hour */
function otMinTxt(min){ return min<60?min+' min':fmtHmShort(min); }
function overtimeCardHtml(f, ot){
  var capped=ot.min>ot.counted;
  return '<div class="panel focusbox break otask" data-ot="'+otKey(ot)+'">'+
    '<div class="phase brk">STILL WORKING?</div>'+
    '<div class="bellbox" aria-hidden="true">⏳</div>'+
    '<p class="otline">'+(capped
      ?'Your break has waited over '+otMinTxt(ot.counted)+'. Up to <b>'+otMinTxt(ot.counted)+'</b> can count.'
      :'Your break has waited <b>'+otMinTxt(ot.min)+'</b>.')+'</p>'+
    '<div class="fbtns"><button class="btn go" onclick="collectOvertimeUI()">Collect overtime</button>'+
    '<button class="btn" onclick="keepWorkingUI()">Keep working</button></div>'+
    '<p class="othelp">Collect pays it now and starts your '+f.brk+'-min break. Keep working adds it to this session.</p>'+
    '<div class="fextra"><button type="button" class="linkbtn" onclick="noOvertimeUI()">I wasn’t working</button></div></div>';
}
function collectOvertimeUI(){
  var mineBefore=RPG.mine(state);
  var r=A.collectOvertime(state);
  persist(); render(); updateDocTitle();
  if(!r) return;
  SND.chest(); fx(r); SND.resume();
  toast('⏳ <span class="p">'+otMinTxt(r.minutes)+' of overtime collected. Enjoy the break</span>');
  focusPaidAfter(r, mineBefore);
}
function keepWorkingUI(){
  var r=A.keepWorkingOvertime(state);
  persist(); render(); updateDocTitle(); SND.resume();
  if(r) toast('🎯 <span class="p">'+otMinTxt(r.minutes)+' added to this session. Back to work</span>');
}
function noOvertimeUI(){ A.declineOvertime(state); persist(); render(); }
/* Coming back to the app while the question waits: open Focus, where it is.
   Runs at start-up and each time the app returns to the foreground, never
   over an open dialog. checkFocus() first, because a work phase may have
   ended while the app was away. */
function overtimeGo(){
  if(!state || !state.activeFocus) return;
  checkFocus();
  if(overtimeAsked() && tab!=='focus' && !$('#modal').classList.contains('show')) go('focus');
}
function skipToWork(){ if(state.activeFocus){ state.activeFocus.awaitingBreak=false; state.activeFocus.cycles++; state.activeFocus.phaseEnd=Date.now()+state.activeFocus.work*60000; persist(); render(); SND.resume(); toast('🎯 <span class="p">Straight back to work</span>'); } }
function pauseFocusUI(){ A.pauseFocus(state); persist(); render(); updateDocTitle(); }
function resumeFocusUI(){ A.resumeFocus(state); persist(); render(); updateDocTitle(); SND.resume(); }
function skipBreak(){ var ev=A.skipBreak(state); persist(); render(); if(ev&&ev.healed) toast('<span class="hg">+'+ev.healed+' HP, rested</span>'); SND.resume(); }
function updateDocTitle(){
  var base='ScaleMyLife', f=state&&state.activeFocus;
  if(!f){ if(document.title!==base) document.title=base; return; }
  var t;
  if(f.awaitingBreak) t=overtimeAsked()?'⏳ Still working?':'🔔 Break time!';
  else if(f.pausedAt) t='⏸ Paused · Focus';
  else { var left=Math.max(0,f.phaseEnd-Date.now()); t=(f.phase==='work'?'🎯 ':'🏕 ')+fmtTime(left)+(f.phase==='work'?' · Focus':' · Break'); }
  if(document.title!==t) document.title=t;
}
/* a small persistent badge, on every tab, so you never lose track of a running
   focus session (tapping it jumps back to Focus). Hidden while on the Focus tab. */
function syncFocusPill(){
  var host=document.getElementById('focuspill');
  var f=state&&state.activeFocus;
  if(!f || tab==='focus'){ if(host) host.remove(); return; }
  if(!host){
    host=document.createElement('button'); host.id='focuspill';
    host.setAttribute('aria-label','Focus session running - go to Focus');
    host.onclick=function(){ go('focus'); };
    document.body.appendChild(host);
  }
  var txt, cls;
  if(f.awaitingBreak){ txt=overtimeAsked()?'⏳ Still working?':'🔔 Break time!'; cls='fp-brk'; }
  else if(f.pausedAt){ txt='⏸ Focus paused'; cls='fp-pause'; }
  else { var left=Math.max(0,f.phaseEnd-Date.now()); txt=(f.phase==='work'?'🎯 ':'🏕 ')+fmtTime(left); cls=f.phase==='work'?'fp-work':'fp-brk'; }
  host.className=cls;
  host.innerHTML='<span class="fp-dot"></span>'+txt;
}
function checkFocus(){
  var f=state.activeFocus;
  /* full focus only lives through a running work phase */
  if(zenOn && (!f || f.awaitingBreak || f.phase!=='work')) zenClose();
  mineSoundsSync();
  if(!f){ updateDocTitle(); syncFocusPill(); return; }
  var ev=A.tickFocus(state);
  if(ev){
    if(zenOn) zenClose();     // the break alarm takes the screen back
    persist(); render(); updateDocTitle();
    if(ev.event==='breakReady'){
      /* a break found long after it came due (the app was closed or asleep)
         does not ring: the Focus screen asks "Still working?" instead */
      if(!overtimeAsked()){ SND.alarm(); toast('🔔 <span style="color:var(--orange)">Time for a break. Start it when you’re ready</span>'); if(document.hidden&&state.settings.reminders) notifyNow('ScaleMyLife','🔔 Break time - tap to start your break.'); }
    }
    else { SND.resume(); if(ev.healed>0){ fx({hp:ev.healed}); } toast('🎯 <span class="p">Back to work: cycle '+state.activeFocus.cycles+'</span>'); if(document.hidden&&state.settings.reminders) notifyNow('ScaleMyLife','🎯 Break over - back to the quest.'); }
    return;
  }
  updateDocTitle(); syncFocusPill(); musicPlace();
  /* the break card redraws when what it should show changes (otKey) */
  if(tab==='focus' && f.awaitingBreak){
    var bc=$('#view .focusbox.break');
    if(bc && bc.getAttribute('data-ot')!==otKey(A.focusOvertime(state))) render();
    return;
  }
  if(tab==='focus' && !f.pausedAt && !f.awaitingBreak){
    var left=f.phaseEnd-Date.now();
    var total=(f.phase==='work'?f.work:f.brk)*60000, pct=RPG.clamp(1-left/total,0,1);
    var cd=$('#countdown'); if(cd) cd.textContent=fmtTime(left);
    var zt=$('#zenTime'); if(zt) zt.textContent=fmtTime(left);
    var pb=$('#phaseBar'); if(pb) pb.style.width=(pct*100).toFixed(1)+'%';
    var ring=$('#ringFg');
    if(ring){
      var C=2*Math.PI*Number(ring.getAttribute('data-r')||86);
      ring.setAttribute('stroke-dashoffset',C*(1-pct));
    }
    mineTick();
    if(f.phase==='work') mineLife();
  }
}
/* Once a worked minute: redraw the vein (only when the minute changed, so
   the swing animation is not restarted every second), on the timer and in
   full focus, and say so when the vein runs out mid-session. The ingot
   itself is banked at Stop & collect. */
var mineSeen=null;
function mineTick(){
  var box=$('#mineBox'), zs=$('#zenScene');
  if(!box && !zs) return;
  var m=mineNow(), key=m.ingots+':'+m.min;
  if(mineSeen && mineSeen.key===key) return;
  if(mineSeen && m.ingots>mineSeen.ingots){
    SND.chest();
    toast('<span class="c">Gold! A gold bar is dug out. Collect the session to keep it</span>');
  }
  mineSeen={key:key, ingots:m.ingots};
  /* only the vein, the percent and the line change: the svg stays, so the
     swing, the bats and a visitor halfway through his hello carry on */
  [box,zs].forEach(function(host){
    var v=host&&host.querySelector('.mvein');
    if(v&&window.PX&&PX.mineVein) v.innerHTML=PX.mineVein(m.pct);
  });
  var pc=$('#minePct'); if(pc) pc.innerHTML=minePctHtml(m);
  var fm=$('#focusMeta'); if(fm) fm.innerHTML=focusMetaInner(fm.getAttribute('data-mine')==='1');
  dayGoalTick();
}

/* ---------- life in the mine: the bat and the visiting miner ----------
   Timed by the session's worked minutes, not by a clock in the stylesheet:
   the bat first comes 3 minutes in, then every 5; the other miner first
   comes 10 minutes in, then every 15. mineLife() runs every second while
   the timer is on screen (checkFocus) and, when a new slot is reached,
   adds go-bat or go-visit to the scene for one play of its animation
   (styles.css). A slot reached while you were on another screen plays when
   you come back. Nothing here is saved. */
var MINE_LIFE={bat:{first:180, every:300, ms:7200}, visit:{first:600, every:900, ms:10200}};
var mineLifeSeen={sess:null, bat:-1, visit:-1}, mineLastLine='';
/* when the bat and the visitor last set off (Date.now()) and his line, so a
   scene drawn again mid-visit picks them up (mineLifeResume) */
var mineEvents={bat:null, visit:null, line:''};
/* What the visitor says. Lines that fit the moment come first (see
   minerMomentLines), else one of these, which are true at any time. Never
   the same line twice in a row. Keep them short (18 characters or so): the
   bubble sits above two heads. */
var MINER_LINES=['hi!','Nice swing!','Shiny!','Keep going!','Gold rush!','Coffee later?','Deep work, huh?','Rock on!',
  'Dig dig dig!','You found gold?','Strong arms!','Mind the bats','So focused!','That seam is rich','Hey, partner!',
  'Heard a rumble','Nice lantern','Steady hands','Good rhythm!','Don\u2019t stop now'];
/* Lines that are only true right now: the gold bar nearly dug, the break
   close, the daily goal reached or near, a long session, the hour, a
   pickaxe better than iron, a full vault. Each visit picks one of these two
   times in three when any apply, so the visitor reacts to your session
   instead of saying "Almost a bar!" at 2%. */
function minerMomentLines(){
  var f=state.activeFocus; if(!f) return [];
  var live=Math.floor(A.focusWorkedMs(state)/60000), m=RPG.mine(state, live), g=RPG.focusGoal(state, live);
  var left=f.phaseEnd-Date.now(), hr=new Date().getHours(), out=[];
  if(m.pct>=0.85) out.push('Almost a bar!','So close to gold!');
  if(f.brk>0 && left<=5*60000) out.push('Break soon?','Almost break time');
  if(g.on && g.met) out.push('Goal done today!');
  else if(g.on && g.left<=15) out.push('Nearly at your goal');
  if(live>=120) out.push('Two hours? Wow.'); else if(live>=60) out.push('An hour in. Nice!');
  if(hr>=5 && hr<9) out.push('Early bird!');
  if(hr>=22 || hr<4) out.push('Late shift, huh?');
  if(m.pick && m.pick.id!=='iron') out.push('Nice '+(m.pick.id==='star'?'starmetal':m.pick.id)+' pick!');
  if(m.ingots>=10) out.push('What a vault!');
  return out;
}
function minerLine(){
  var notLast=function(t){ return t!==mineLastLine; };
  var moment=minerMomentLines().filter(notLast), pool=moment.length && Math.random()<0.67 ? moment : MINER_LINES.filter(notLast);
  return pool[Math.floor(Math.random()*pool.length)];
}
function mineLife(){
  var f=state.activeFocus;
  if(!f || f.phase!=='work' || f.pausedAt || f.awaitingBreak) return;
  var secs=A.focusWorkedMs(state)/1000;
  if(mineLifeSeen.sess!==f.startedAt) mineLifeSeen={sess:f.startedAt, bat:-1, visit:-1};
  Object.keys(MINE_LIFE).forEach(function(k){
    var e=MINE_LIFE[k], slot=secs<e.first?-1:Math.floor((secs-e.first)/e.every);
    if(slot>mineLifeSeen[k]){ mineLifeSeen[k]=slot; mineGo(k); }
  });
}
function mineGo(k){
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(reduce) return;
  var line='';
  if(k==='visit'){
    line=mineLastLine=minerLine();
    mineEvents.line=line;
  }
  mineEvents[k]=Date.now();
  document.querySelectorAll('#mineBox svg.minescene, #zenScene svg.minescene').forEach(function(svg){
    mineLifePlay(svg, k, 0, line);
  });
}
/* start (or pick up, `e` ms in) the bat's flight or the visit on one drawing
   of the scene. A scene drawn again mid-visit (any re-render, opening full
   focus) calls mineLifeResume, so a visitor is never cut off halfway. */
function mineLifePlay(svg, k, e, line){
  var cls='go-'+k;
  if(k==='visit'){
    var t=svg.querySelector('.mbubt'), r=svg.querySelector('.mbubr');
    if(t && line){
      t.textContent=line;
      var w=0; try{ w=t.getComputedTextLength(); }catch(err){}
      if(!w) w=line.length*0.95;
      if(r) r.setAttribute('width', (w+2.2).toFixed(2));
    }
  }
  svg.style.setProperty(k==='visit'?'--ve':'--be', Math.max(0,Math.round(e))+'ms');
  svg.classList.remove(cls); void svg.getBoundingClientRect(); svg.classList.add(cls);
  setTimeout(function(){ svg.classList.remove(cls); }, Math.max(0, MINE_LIFE[k].ms-e));
}
function mineLifeResume(){
  var now=Date.now();
  document.querySelectorAll('#mineBox svg.minescene, #zenScene svg.minescene').forEach(function(svg){
    if(svg.classList.contains('still')) return;
    ['bat','visit'].forEach(function(k){
      var at=mineEvents[k]; if(at==null) return;
      var e=now-at, len=k==='visit'?10000:7000;
      if(e>=0 && e<len && !svg.classList.contains('go-'+k)) mineLifePlay(svg, k, e, mineEvents.line);
    });
  });
}

/* ---------- mine sounds (off by default) ----------
   The speaker on the mine (#mineSnd, or the M key) turns them on: a pickaxe
   clink on every hit and, now and then, a drop of water in the cave. They
   are made in the browser with WebAudio, like the Brown noise: nothing is
   downloaded. Each clink lands on the hit you see. The swing is locked to
   the wall clock (PX.mine in art.js) and lasts 1.4s with the hit halfway
   (@keyframes mineSwing in styles.css), so a hit falls whenever
   Date.now() % 1400 is 700. Change the swing's length or its hit and change
   MINE_SWING_MS / MINE_HIT_AT with it, or the clinks drift off the picture.
   They play while a work phase runs, also while you are in another window
   or tab, and stop on a pause, the break and Stop. They do not follow the
   Sound setting: turning the speaker on is the choice. Saved in
   state.settings.mineSounds (core.js migrate keeps it true or false). */
var MINE_SWING_MS=1400, MINE_HIT_AT=700;
var mineSnd={timer:null, out:null, next:0, drip:0, noise:null};
function mineSndBtn(){
  var on=!!(state && state.settings.mineSounds);
  return '<button type="button" class="minesnd'+(on?' on':'')+'" id="mineSnd" aria-pressed="'+on+'" aria-label="Mine sounds" aria-keyshortcuts="M" title="Mine sounds '+(on?'on':'off')+' (M)" onclick="toggleMineSounds()">'+
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 9.5v5h4l5 4.5v-14L7 9.5z" fill="currentColor"/>'+
    (on?'<path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
       :'<path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>')+'</svg></button>';
}
function toggleMineSounds(){
  state.settings.mineSounds=!state.settings.mineSounds; persist();
  unlockAudio();   // straight from the tap, so the browser lets the sound out
  mineSoundsSync();
  var b=$('#mineSnd'); if(b) b.outerHTML=mineSndBtn();
}
function mineSoundsWanted(){
  var f=state && state.activeFocus;
  return !!(f && state.settings.mineSounds && f.phase==='work' && !f.awaitingBreak && !f.pausedAt);
}
/* called four times a second by checkFocus, and on the speaker */
function mineSoundsSync(){
  if(mineSoundsWanted()){ if(!mineSnd.timer) mineSoundsStart(); }
  else if(mineSnd.timer) mineSoundsStop();
}
function mineSoundsStart(){
  if(!AC) unlockAudio();
  if(!AC) return;
  try{ mineSnd.out=AC.createGain(); mineSnd.out.gain.value=1; mineSnd.out.connect(AC.destination); }catch(e){ return; }
  mineSnd.next=0; mineSnd.drip=Date.now()+6000+Math.random()*8000;
  mineSnd.timer=setInterval(mineSoundsPlan, 250);
  mineSoundsPlan();
}
/* cutting the output silences the clinks already scheduled, at once */
function mineSoundsStop(){
  clearInterval(mineSnd.timer); mineSnd.timer=null;
  try{ if(mineSnd.out) mineSnd.out.disconnect(); }catch(e){}
  mineSnd.out=null;
}
/* Schedule, on the audio clock, every hit in the next 1.6 seconds that is
   not scheduled yet. The look-ahead is longer than a second because a
   browser may slow this timer to once a second in a background tab. */
function mineSoundsPlan(){
  if(!mineSoundsWanted()){ mineSoundsStop(); return; }
  if(!AC || !mineSnd.out) return;
  if(AC.state==='suspended' && AC.resume){ try{ AC.resume(); }catch(e){} }
  var now=Date.now(), hit=now-(now%MINE_SWING_MS)+MINE_HIT_AT;
  if(hit<=now) hit+=MINE_SWING_MS;
  for(; hit<now+1600; hit+=MINE_SWING_MS){
    if(hit<=mineSnd.next) continue;
    mineClink(AC.currentTime+(hit-now)/1000);
    mineSnd.next=hit;
  }
  if(now>=mineSnd.drip){ mineDrip(AC.currentTime+0.05); mineSnd.drip=now+9000+Math.random()*12000; }
}
/* a pick on rock: two metal partials ringing out (pitch moved a little each
   time, so it never sounds like a loop) over a short low thud */
function mineClink(t){
  var out=mineSnd.out; if(!out) return;
  try{
    var k=0.95+Math.random()*0.1;
    [[1760,0.045,0.24],[1760*2.76,0.02,0.12],[880,0.03,0.1]].forEach(function(p){
      var o=AC.createOscillator(), g=AC.createGain();
      o.type='sine'; o.frequency.value=p[0]*k;
      g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(p[1],t+0.004); g.gain.exponentialRampToValueAtTime(0.0001,t+p[2]);
      o.connect(g); g.connect(out); o.start(t); o.stop(t+p[2]+0.02);
    });
    if(!mineSnd.noise){
      var len=Math.floor(AC.sampleRate*0.12), b=AC.createBuffer(1,len,AC.sampleRate), d=b.getChannelData(0);
      for(var i=0;i<len;i++) d[i]=(Math.random()*2-1)*(1-i/len);
      mineSnd.noise=b;
    }
    var n=AC.createBufferSource(), lp=AC.createBiquadFilter(), ng=AC.createGain();
    n.buffer=mineSnd.noise; lp.type='lowpass'; lp.frequency.value=650;
    ng.gain.setValueAtTime(0.14,t); ng.gain.exponentialRampToValueAtTime(0.0001,t+0.1);
    n.connect(lp); lp.connect(ng); ng.connect(out); n.start(t); n.stop(t+0.12);
  }catch(e){}
}
/* a drop of water: a short tone that bends upward */
function mineDrip(t){
  var out=mineSnd.out; if(!out) return;
  try{
    var o=AC.createOscillator(), g=AC.createGain();
    o.type='sine'; o.frequency.setValueAtTime(800+Math.random()*500,t); o.frequency.exponentialRampToValueAtTime(2100,t+0.07);
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.03,t+0.006); g.gain.exponentialRampToValueAtTime(0.0001,t+0.16);
    o.connect(g); g.connect(out); o.start(t); o.stop(t+0.18);
  }catch(e){}
}

/* ---------- full focus ----------
   The Full focus button on the running timer hides everything but the mine
   and the time left: no header, no tabs, no XP, no toasts. It is a layer over
   the page (#zen), so the timer, the music and the save keep running
   underneath, and it asks the browser for full screen where that is allowed
   (not on an iPhone, where the layer alone does the job). It closes on its
   x button, on Esc, on leaving the browser's full screen, when the session
   stops, and when the work phase ends: the break alarm takes the screen
   back. checkFocus() keeps #zenTime and #zenScene current. */
var zenOn=false, zenFs=false;
function zenOpen(){
  var f=state.activeFocus;
  if(!f || f.phase!=='work' || f.awaitingBreak || f.pausedAt) return;
  var z=document.getElementById('zen');
  if(!z){ z=document.createElement('div'); z.id='zen'; document.body.appendChild(z); }
  z.setAttribute('role','dialog'); z.setAttribute('aria-modal','true'); z.setAttribute('aria-label','Full focus');
  z.innerHTML='<button class="zenx" onclick="zenClose()" aria-label="Leave full focus" title="Leave full focus (Esc)">✕</button>'+
    '<div class="zenwrap"><div class="zenscene" id="zenScene">'+mineArt(mineNow(),false)+'</div>'+
    '<div class="zentime" id="zenTime">'+fmtTime(f.phaseEnd-Date.now())+'</div></div>';
  zenOn=true; zenFs=false; document.body.classList.add('zenon');
  mineLifeResume();
  var root=document.documentElement;
  try{
    if(root.requestFullscreen && !document.fullscreenElement){
      var p=root.requestFullscreen();
      if(p && p.then) p.then(function(){ zenFs=true; }).catch(function(){});
    }
  }catch(e){}
  var x=z.querySelector('.zenx'); if(x&&x.focus){ try{ x.focus(); }catch(e){} }
}
function zenClose(){
  if(!zenOn) return;
  zenOn=false; document.body.classList.remove('zenon');
  var z=document.getElementById('zen'); if(z) z.remove();
  try{ if(zenFs && document.fullscreenElement && document.exitFullscreen){ var p=document.exitFullscreen(); if(p&&p.catch) p.catch(function(){}); } }catch(e){}
  zenFs=false;
}
document.addEventListener('keydown',function(e){ if(zenOn && e.key==='Escape') zenClose(); });
/* ---------- keyboard shortcuts (Focus) ----------
   On the Focus screen, or in full focus:
     Space   pause / resume (on "Time for a break": start the break)
     F       full focus, in or out
     S       Switch task
     P       floating timer (where the browser can float one)
     M       mine sounds on or off
     Enter   start a session (setup screen, also from the task field)
     ?       the list of shortcuts
   Esc already leaves full focus and closes sheets (see above and the modal
   handler). Nothing fires while you type in a field, while a sheet or a
   celebration is open, or with Ctrl, Cmd or Alt held, so browser shortcuts
   are untouched. Space and Enter on a focused button are left to the button
   itself. The keys are not printed on the buttons (that made the timer
   busy): each button's tooltip names its key, and Shortcuts under the
   timer opens this list (on a computer only, styles.css .kbonly). */
var FOCUS_KEYS=[['Space','Pause or resume (starts the break when it is break time)'],['F','Full focus, in or out'],
  ['S','Switch task'],['P','Floating timer'],['M','Mine sounds on or off'],['Enter','Start the session'],['Esc','Leave full focus, close a sheet'],['?','This list']];
function openFocusKeys(){
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box keysheet"><h2>Keyboard shortcuts</h2><dl class="keylist">'+
    FOCUS_KEYS.map(function(k){ return '<dt><kbd>'+k[0]+'</kbd></dt><dd>'+k[1]+'</dd>'; }).join('')+
    '</dl><div class="setrow" style="margin-top:14px"><button class="btn" onclick="closeModal()">Close</button></div></div>';
}
function focusKeys(e){
  if(!state || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  if(tab!=='focus' && !zenOn) return;
  if(document.querySelector('#modal.show') || document.querySelector('#overlay.show')) return;
  var el=e.target||{}, tag=el.tagName, k=e.key, f=state.activeFocus;
  /* Enter in the task field starts the session; any other typing is typing */
  if(tag==='INPUT' && el.id==='fLabel' && k==='Enter' && !f){ e.preventDefault(); startFocus(); return; }
  if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||el.isContentEditable) return;
  var onButton=tag==='BUTTON'||tag==='A'||tag==='SUMMARY'||(el.getAttribute&&el.getAttribute('role')==='button');
  if((k===' '||k==='Spacebar'||k==='Enter') && onButton) return;
  var key=k.length===1?k.toLowerCase():k;
  if(key==='?'){ e.preventDefault(); openFocusKeys(); return; }
  if(!f){
    if(key==='Enter' && tab==='focus'){ e.preventDefault(); startFocus(); }
    return;
  }
  if(key===' '||key==='Spacebar'){
    e.preventDefault();
    if(f.awaitingBreak){ if(!overtimeAsked()) startBreakBtn(); }   // "Still working?" is answered with a button, never by Space
    else if(f.pausedAt) resumeFocusUI();
    else { zenClose(); pauseFocusUI(); }   // full focus has no pause button, so leave it
    return;
  }
  if(key==='f'){ e.preventDefault(); if(zenOn) zenClose(); else zenOpen(); return; }
  if(key==='s'){ e.preventDefault(); zenClose(); openSwitchTask(); return; }
  if(key==='p' && pipSupported() && f.phase==='work'){ e.preventDefault(); pipOpen(); return; }
  if(key==='m'){ e.preventDefault(); toggleMineSounds(); return; }
}
document.addEventListener('keydown', focusKeys);

/* ---------- floating timer (picture in picture) ----------
   "Floating timer" keeps the time left on top of your other windows while
   you work elsewhere. Only the time: what you are on, the digits and a thin
   bar for the phase. The mine stays in the app, where watching it is the
   point; next to your work it would only pull your eyes. Browsers only
   float videos (Safari has nothing else, and it works the same in Chrome
   and Edge), so the timer is painted onto a canvas (pipDraw), the canvas
   is streamed into a muted video, and that video is floated.
   - The video is set up and playing as soon as the running timer shows
     (pipPrepare), because a browser only floats a video that has frames, and
     only straight from the tap.
   - pipworker.js ticks ten times a second. While the page is in the
     background its own timers are slowed down; a worker's are not. Until the
     window is open, it paints only twice a second.
   - The floating window's play/pause button pauses and resumes the session
     (Media Session, plus the video's own pause event for older Safari).
   - It closes itself when the session stops. Firefox lets no page start
     picture in picture, so the button does not show there. */
var PIP_W=480, PIP_H=240;
var pip={canvas:null, ctx:null, video:null, worker:null, on:false, n:0, t0:0, selfPlay:false};
function pipSupported(){
  try{
    var c=document.createElement('canvas'), v=document.createElement('video');
    if(!c.captureStream) return false;
    return !!((document.pictureInPictureEnabled && v.requestPictureInPicture) ||
      (v.webkitSupportsPresentationMode && v.webkitSupportsPresentationMode('picture-in-picture')));
  }catch(e){ return false; }
}
function pipPrepare(){
  if(pip.video || !pipSupported()) return;
  try{
    var c=document.createElement('canvas'); c.width=PIP_W; c.height=PIP_H;
    pip.canvas=c; pip.ctx=c.getContext('2d'); pip.t0=Date.now();
    pipDraw();
    var v=document.createElement('video');
    v.muted=true; v.playsInline=true; v.setAttribute('playsinline',''); v.setAttribute('muted','');
    v.className='pipvideo'; v.setAttribute('aria-hidden','true'); v.setAttribute('tabindex','-1');
    /* Safari 17 floated no window for a streamed video unless the controls
       were on while the stream was attached (WebKit bug 262479, fixed in
       Safari 18); turning them on and straight back off costs nothing */
    v.controls=true; v.srcObject=c.captureStream(10); v.controls=false;
    document.body.appendChild(v); pip.video=v;
    var pr=v.play(); if(pr&&pr.catch) pr.catch(function(){});
    v.addEventListener('leavepictureinpicture', pipLeft);
    v.addEventListener('webkitpresentationmodechanged', function(){ if(v.webkitPresentationMode!=='picture-in-picture') pipLeft(); else pipEntered(); });
    /* the window's own pause button pauses the video (older Safari); turn
       that into pausing the session, and keep the video running so the
       window still shows the paused timer */
    v.addEventListener('pause', function(){
      if(!pip.on || pip.selfPlay) return;
      var f=state.activeFocus; if(f && !f.pausedAt && !f.awaitingBreak) pauseFocusUI();
      pipReplay();
    });
    v.addEventListener('play', function(){
      if(!pip.on || pip.selfPlay) return;
      var f=state.activeFocus; if(f && f.pausedAt) resumeFocusUI();
    });
    pip.worker=new Worker('pipworker.js');
    pip.worker.onmessage=pipTick;
  }catch(e){ pipTeardown(); }
}
function pipReplay(){
  var v=pip.video; if(!v) return;
  pip.selfPlay=true;
  var pr=v.play(); var done=function(){ setTimeout(function(){ pip.selfPlay=false; },50); };
  if(pr&&pr.then) pr.then(done,done); else done();
}
function pipTick(){
  if(!state || !state.activeFocus){ pipTeardown(); return; }
  pip.n++;
  if(pip.on || pip.n%5===0) pipDraw();
}
/* one frame: what you are on, the time, a thin bar for the phase */
function pipDraw(){
  var ctx=pip.ctx, f=state&&state.activeFocus; if(!ctx) return;
  ctx.fillStyle='#0c0a12'; ctx.fillRect(0,0,PIP_W,PIP_H);
  if(!f) return;
  var now=Date.now(), work=f.phase==='work' && !f.awaitingBreak;
  var left=f.awaitingBreak?0:Math.max(0,f.phaseEnd-(f.pausedAt||now));
  var total=(f.phase==='work'?f.work:f.brk)*60000, pct=f.awaitingBreak?1:Math.max(0,Math.min(1,1-left/total));
  var color=f.pausedAt?'#9a93a8':work?'#7fe0a8':'#f49d70';
  ctx.textAlign='center'; ctx.textBaseline='middle';
  /* the top line: Paused, Break, or the task (cut to fit) */
  ctx.font='600 20px Karla, system-ui, sans-serif'; ctx.fillStyle='#bdb5cc';
  var top=f.awaitingBreak?'Time for a break':f.phase==='break'?'Break':(f.label||focusLinkLabel(focusLinkOf(f))||'Focus');
  if(f.pausedAt) top='Paused · '+top;
  while(top.length>4 && ctx.measureText(top).width>PIP_W-48) top=top.slice(0,-2)+'…';
  ctx.fillText(top, PIP_W/2, 40);
  /* the same digits as the page: while the timer is on screen, its own text */
  ctx.font='64px "Press Start 2P", monospace'; ctx.fillStyle=color;
  var cd=document.visibilityState==='visible'&&tab==='focus'?document.getElementById('countdown'):null;
  ctx.fillText(f.awaitingBreak?'BREAK':(cd&&cd.textContent)||fmtTime(left), PIP_W/2, 124);
  /* the phase bar */
  var bx=60, by=196, bw=PIP_W-120, bh=8;
  ctx.fillStyle='#2a2433'; pipRound(ctx, bx, by, bw, bh);
  if(pct>0){ ctx.fillStyle=color; pipRound(ctx, bx, by, Math.max(bh, bw*pct), bh); }
  pipMediaState();
}
function pipRound(ctx, x, y, w, h){
  ctx.beginPath();
  if(ctx.roundRect) ctx.roundRect(x, y, w, h, h/2); else ctx.rect(x, y, w, h);
  ctx.fill();
}
function pipMediaState(){
  if(!('mediaSession' in navigator)) return;
  var f=state&&state.activeFocus;
  try{ navigator.mediaSession.playbackState=(f&&f.pausedAt)?'paused':'playing'; }catch(e){}
}
/* the Floating timer button: straight from the tap, as the browsers require */
function pipOpen(){
  pipPrepare();
  var v=pip.video; if(!v){ toast('<span class="h">This browser cannot float the timer</span>','dmg'); return; }
  if(document.fonts && document.fonts.load){ try{ document.fonts.load('64px "Press Start 2P"'); }catch(e){} }
  try{
    if(document.pictureInPictureEnabled && v.requestPictureInPicture){
      v.requestPictureInPicture().then(pipEntered).catch(function(){
        toast('<span class="h">The floating timer is not ready yet. Tap it again in a second</span>','dmg');
      });
    } else if(v.webkitSetPresentationMode){ v.webkitSetPresentationMode('picture-in-picture'); }
  }catch(e){ toast('<span class="h">This browser would not float the timer</span>','dmg'); }
}
function pipEntered(){
  if(pip.on) return;
  pip.on=true; pipDraw();
  if('mediaSession' in navigator){
    try{
      navigator.mediaSession.metadata=window.MediaMetadata?new MediaMetadata({title:'Focus session', artist:'ScaleMyLife'}):null;
      navigator.mediaSession.setActionHandler('pause', function(){ var f=state.activeFocus; if(f && !f.pausedAt && !f.awaitingBreak) pauseFocusUI(); pipReplay(); pipDraw(); });
      navigator.mediaSession.setActionHandler('play', function(){ var f=state.activeFocus; if(f && f.pausedAt) resumeFocusUI(); pipReplay(); pipDraw(); });
    }catch(e){}
  }
}
function pipLeft(){ pip.on=false; }
function pipTeardown(){
  try{
    if(pip.video){
      if(document.pictureInPictureElement===pip.video && document.exitPictureInPicture){ var p=document.exitPictureInPicture(); if(p&&p.catch) p.catch(function(){}); }
      else if(pip.video.webkitPresentationMode==='picture-in-picture' && pip.video.webkitSetPresentationMode) pip.video.webkitSetPresentationMode('inline');
      var st=pip.video.srcObject; if(st&&st.getTracks) st.getTracks().forEach(function(t){ t.stop(); });
      pip.video.remove();
    }
    if(pip.worker) pip.worker.terminate();
    if('mediaSession' in navigator){ try{ navigator.mediaSession.setActionHandler('pause',null); navigator.mediaSession.setActionHandler('play',null); }catch(e){} }
  }catch(e){}
  pip={canvas:null, ctx:null, video:null, worker:null, on:false, n:0, t0:0, selfPlay:false};
}

document.addEventListener('fullscreenchange',function(){ if(zenOn && zenFs && !document.fullscreenElement) zenClose(); });

/* ---------- an icon from a quest's or habit's own words ----------
   Rows used to start with the same empty tick and carry the same life-area
   icon down the list, so nothing told one row from the next at a glance.
   questIcon() reads the title ("Email...", "Pay rent", "Read 20 pages") and
   returns the emoji of an existing drawing for its subject; the row shows it
   before the title (subjIcon). There is no fallback on purpose: an unmatched
   title gets no icon rather than one more copy of a generic one. A title
   that already starts with the player's own emoji keeps that instead. First
   match wins, so a specific subject sits above a broad one. Every emoji
   here must have a drawing in art.js (a test checks), or it would show as a
   system emoji. */
var QUEST_ICONS=[
  [/\b(gift|present|birthday)\b/i,'🎁'],
  /* bad habits (the monsters) read their names the same way */
  [/\b(doomscroll\w*|scroll\w*|instagram|tiktok|social media|reels)\b/i,'📱'],
  [/\b(youtube|netflix|tv|binge\w*|series)\b/i,'📺'],
  [/\b(snooz\w*|alarm|oversleep\w*)\b/i,'⏰'],
  [/\b(junk|sugar|snack\w*|fast ?food|takeaway|soda|fries)\b/i,'🍔'],
  [/\b(late-night|late night|stay(ing)? up)\b/i,'🌙'],
  [/\b(procrastinat\w*)\b/i,'⏳'],
  [/\b(deep work|focus|focused)\b/i,'⏳'],
  [/\b(ship|publish|launch|release)\b/i,'🚀'],
  [/\b(metrics|analytics|kpis?|numbers)\b/i,'📈'],
  [/\b(must-do|priority|top task)\b/i,'🎯'],
  [/\b(ideas?|reference|inspiration)\b/i,'✨'],
  [/\b(e-?mails?|mail|reply|inbox|message|text)\b/i,'📨'],
  [/\b(call|phone|ring)\b/i,'📞'],
  [/\b(pay|rent|bills?|bank|budget|invoice|tax(es)?|spending|savings?|money)\b/i,'💰'],
  [/\b(cv|resume|application|apply|interview|internship|job|career|linkedin)\b/i,'💼'],
  [/\b(write|writing|essay|draft|report|thesis|journal|notes?)\b/i,'✍️'],
  [/\b(read|reading|books|chapters?|novel|pages?)\b/i,'📚'],   /* not "book": "Book the train" is a verb */
  [/\b(study|exam|revise|revision|homework|problem set|course|class|lecture|quiz)\b/i,'🎓'],
  [/\b(solve|problem|puzzle|riddle|leetcode)\b/i,'🧠'],
  /* a named sport before the generic gym: "Climbing gym session" is climbing */
  [/\b(swim|swimming|pool)\b/i,'🏊'],
  [/\b(bike|biking|cycling|cycle|ride)\b/i,'🚴'],
  [/\b(climb|climbing|bouldering)\b/i,'🧗'],
  [/\b(gym|workout|lift|lifting|training|exercise|push-?ups?)\b/i,'💪'],
  [/\b(run|running|jog|walk|steps|hike|cardio)\b/i,'🏃'],
  [/\b(yoga|meditate|meditation|stretch|stretching|breathe|mindful)\b/i,'🧘'],
  [/\b(cook|cooking|meal|lunch|dinner|breakfast|groceries|grocery|food|recipe)\b/i,'🥗'],
  [/\b(clean|cleaning|tidy|laundry|dishes|vacuum|declutter)\b/i,'🧹'],
  [/\b(doctor|dentist|meds|medicine|pharmacy|vitamins?|appointment|checkup)\b/i,'🩺'],
  [/\b(train|flight|trip|travel|tickets?|passport|visa|holiday|hotel)\b/i,'✈️'],
  [/\b(code|coding|commit|website|app|deploy|bug|program|github)\b/i,'💻'],
  [/\b(friends?|family|mum|mom|dad|parents|date|party|reach out)\b/i,'🤝'],
  [/\b(meet|meeting|team|networking|coffee chat)\b/i,'🤝'],
  [/\b(plan|planning|schedule|calendar|agenda|weekly review)\b/i,'📅'],
  [/\b(sleep|bed|bedtime|nap)\b/i,'😴'],
  [/\b(water|hydrate)\b/i,'💧'],
  [/\b(piano|keyboard)\b/i,'🎹'],
  [/\b(music|guitar|violin|drums|sing|song)\b/i,'🎵'],
  [/\b(photos?|camera|film)\b/i,'📷'],
  [/\b(draw|drawing|paint|painting|design|sketch|create|make|share)\b/i,'🎨'],
  [/\b(fix|repair|build|diy)\b/i,'🔨'],
  [/\b(car|drive|driving)\b/i,'🚗'],
  [/\b(dog|cat|pet|vet)\b/i,'🐶'],
  [/\b(shop|shopping|buy|order)\b/i,'🛍️'],
  [/\b(gaming|games?)\b/i,'🎮']
];
function questIcon(title){
  var t=String(title||'');
  if(/^\s*([\uD800-\uDBFF]|[\u2600-\u27BF])/.test(t)) return '';   // the player's own emoji comes first
  for(var i=0;i<QUEST_ICONS.length;i++){ if(QUEST_ICONS[i][0].test(t)) return QUEST_ICONS[i][1]; }
  return '';
}
/* ROW_ICONS: whether quest, step, habit and dated rows draw the icon matched
   from their title (questIcon). Off since Dec 2026: the dictionary can only
   cover wording it knows, so on a real list some rows had an icon and their
   neighbours did not, and the titles no longer lined up. Rows are now the
   tick, the title and a plain meta line. Set it back to true and every row
   that matches a word gets its icon again (and its life area shows without
   the area's icon, as before). Rewards keep their pictures (shopIcon). */
var ROW_ICONS=false;
/* the icon before a row's title, drawn straight from its pixel symbol (no
   emoji text, so the title's text and what a screen reader hears stay
   exactly the title); aria-hidden, since the title says it all */
function subjIcon(title){
  if(!ROW_ICONS) return '';
  var e=questIcon(title), name=e&&window.PX&&PX.forEmoji(e);
  return name?'<span class="qic" aria-hidden="true">'+PX.color(name)+'</span>':'';
}

/* pick a storefront icon from the reward's title (fallback per shop tab) */
/* First match wins. Each emoji must have a drawing in art.js (a test checks).
   The consistency pass added the second line onwards from rewards people
   typically write (about half fell back to the gift), and moved headphones
   above "phone", which used to match inside it. */
var SHOP_ICONS=[[/(headphones?|earbuds|airpods)/i,'🎧'],[/(gaming|game(?!.*gear)|play)/i,'🎮'],[/(episode|series|netflix|show|youtube|twitch|video)/i,'📺'],[/(movie|cinema|film)/i,'🎬'],
  [/(trip|travel|holiday|vacation|beach|flight|getaway)/i,'✈️'],[/(hike|hiking|mountain)/i,'⛰️'],[/(football|soccer|basketball|match|bowling|tennis)/i,'⚽'],
  [/(lego|bricks)/i,'🧱'],[/(bubble tea|tea|smoothie)/i,'☕'],[/(brunch|breakfast|croissant)/i,'🥗'],[/(beer|wine|drinks?|cocktail|pub|bar\b)/i,'🎉'],
  [/(haircut|manicure|nails|barber|beauty)/i,'🛁'],[/(museum|gallery|exhibition|art\b)/i,'🎨'],[/(plant|garden|flowers?)/i,'🪴'],[/(candle)/i,'🕯️'],
  [/(karaoke|sing)/i,'🎤'],[/(lie-in|sleep in)/i,'😴'],[/(sneakers|shoes|clothes|outfit|shopping|order )/i,'🛍️'],
  [/(café|cafe|coffee|latte)/i,'☕'],[/(sweet|dessert|cake|chocolate|ice ?cream|treat)/i,'🍰'],[/(nap|sleep|sleep-in)/i,'😴'],
  [/(rest|evening off|weekend|day off)/i,'🛌'],[/(walk|outside|park)/i,'🚶'],[/(shower|bath|spa|massage)/i,'🛁'],
  [/(instagram|scroll|social|tiktok|\bphone\b)/i,'📱'],[/(pizza)/i,'🍕'],[/(junk|takeaway|fast ?food|feast|burger|cheat meal)/i,'🍔'],
  [/(dinner|restaurant|meal out|night out|party)/i,'🎉'],[/(book|read)/i,'📚'],[/(gear|buy|save up|new )/i,'🎁'],[/(shield)/i,'🛡️'],[/(music|concert|vinyl)/i,'🎵']];
/* An emoji the player typed in the reward's name ("🎸 New strings") picks the
   picture when it has a drawing; otherwise the title's words do (SHOP_ICONS),
   then the section's fallback. The pattern is a plain ES5 one (surrogate
   pairs and the BMP symbol block) so older Safari still parses the file. */
var EMOJI_IN_TEXT=/([\uD83C-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF])\uFE0F?/g;
function shopIcon(title,tab){
  var t=String(title||''), m;
  if(window.PX){ EMOJI_IN_TEXT.lastIndex=0; while((m=EMOJI_IN_TEXT.exec(t))){ if(PX.forEmoji(m[0])) return m[0]; } }
  for(var i=0;i<SHOP_ICONS.length;i++){ if(SHOP_ICONS[i][0].test(t)) return SHOP_ICONS[i][1]; }
  return tab==='hotel'?'🛏️':tab==='black'?'🕶️':'🎁';
}
/* Rewards (revamp 7): one scrolling page of sections instead of a tab
   switcher. market/hotel/black stay as internal ids (shopTab, item.tab,
   PRESETS.shop.*) but every section is always on the page at once now - see
   goMarket() for how a link still lands on one of them. */
function renderMarket(){
  /* Before the Market opens (staged heroes) this screen explains what it is
     and what opens it. Guilty pleasures and Rest both act on HP, so they
     wait for HP and monsters and never show in Calm. */
  if(!sysOn('rewards')){ $('#view').innerHTML='<div>'+lockedPanel('rewards')+'</div>'; return; }
  var hp=sysOn('stakes');
  $('#view').innerHTML='<div>'+balanceHero()+suggestedSection()+yourRewardsSection()+protectionSection()+(hp?guiltyPleasuresSection()+restSection():'')+'</div>';
}
function toggleEscalate(){ state.settings.escalate=state.settings.escalate===false; persist(); tglSet('surgeTgl',state.settings.escalate); tglLater('surgeTgl',render); }   // the prices below change: redraw after the slide

/* Balance hero: the coin total plus what moved today. Both read straight off
   state.log - actions.buy() (core.js) logs every purchase with a negative
   coins field, same log entry type XP/coin grants use with a positive one,
   so earned/spent both fall out of one pass with no extra bookkeeping. Surge
   lives here as a small toggle: it changes prices in every section below, so
   it belongs with the balance, not repeated three times. */
function balanceHero(){
  var today=RPG.todayKey(), earned=0, spent=0;
  state.log.forEach(function(e){
    if(e.day!==today) return;
    if(e.coins>0) earned+=e.coins; else if(e.coins<0) spent+=-e.coins;
  });
  var escOn=state.settings.escalate!==false;
  return '<div class="panel" id="shop-balance"><h3>Reward shop'+
    '<span class="right">'+switchHtml('surgeTgl','📈 Price surge',escOn,'toggleEscalate()','Price surge raises the price each time you buy the same treat in one day, so a coin hoard cannot buy the whole shelf at once')+'</span></h3>'+
    '<div class="balnum" id="balCoins">💰 '+state.hero.coins+'</div>'+
    '<div class="balrow"><span>Earned today <b style="color:var(--ok)">+'+earned+' 💰</b></span>'+
    '<span>Spent today <b style="color:var(--text-2)">'+spent+' 💰</b></span></div>'+
    /* how rewards work, until the first reward is bought: three short steps */
    (state.counters.purchases?'':'<ol class="howsteps">'+
      '<li><b>Earn coins</b><span>Every quest and habit pays some.</span></li>'+
      '<li><b>Add your treats</b><span>Real rewards, priced in coins.</span></li>'+
      '<li><b>Buy one, guilt free</b><span>If you can pay, you earned it.</span></li>'+
    '</ol>')+
    (escOn?'<div class="hint">Price surge is on: buying the same treat twice in one day costs more.</div>':'')+
    '</div>';
}

/* Suggested for you: PRESETS.shop.market items whose tags overlap the
   user's onboarding picks. state.settings.onboard ({paths,struggle}) is
   written by the onboarding wizard (phase 5); until that phase is merged
   into this branch, or for a save made before it existed, there is no such
   record, so this falls back to guessing which paths are active from the
   life areas already on the board - RPG.PATHS[n].skills lists the names
   each path renames the board to. The Streak Shield is excluded (it lives
   in Protection) and anything already stocked is hidden so the row only
   ever offers something new. Returns indices into PRESETS.shop.market,
   capped at six. */
function suggestedRewards(){
  var ob=state.settings&&state.settings.onboard;
  var paths=ob&&ob.paths?ob.paths:null;
  var struggle=ob&&ob.struggle?ob.struggle:null;
  if(!paths){
    paths=RPG.PATHS.filter(function(p){
      return p.skills && p.skills.some(function(n){ return state.skills.some(function(s){ return s.name===n; }); });
    }).map(function(p){ return p.id; });
  }
  var out=[];
  for(var i=0;i<PRESETS.shop.market.length;i++){
    var it=PRESETS.shop.market[i];
    if(it[4]) continue; // special (Streak Shield) - shown in Protection, not here
    if(dupe(state.shop,it[0])) continue;
    var tags=it[5]||[];
    var match=tags.indexOf('all')>=0 || (struggle&&tags.indexOf(struggle)>=0) || paths.some(function(p){return tags.indexOf(p)>=0;});
    if(match){ out.push(i); if(out.length>=6) break; }
  }
  return out;
}
function suggestedSection(){
  var idxs=suggestedRewards();
  if(!idxs.length) return '';
  return '<div class="panel" id="shop-suggested" style="margin-top:14px"><h3>✨ Suggested for you</h3>'+

    '<div class="shopgrid">'+idxs.map(function(i){
      var it=PRESETS.shop.market[i];
      return '<div class="scard sugg"><div class="sicon" aria-hidden="true">'+shopIcon(it[0],'market')+'</div>'+
        '<div class="stitle">'+esc(it[0])+'</div>'+
        '<div class="srow"><span class="price">💰 '+it[1]+'</span>'+
        '<button class="btn buy small" onclick="usePreset(\'shop\','+i+',\'market\')">Add</button></div></div>';
    }).join('')+'</div></div>';
}

/* One reward card: shared by Your rewards, Guilty pleasures, Rest and the
   Streak Shield in Protection once it has a real state.shop row. i.tab picks
   the shady tint, so the same function always renders the right look no
   matter which section calls it. */
function shopCard(i){
  var isShield=i.special==='shield';
  var info=isShield?{price:i.price,capped:false,limit:0,count:0,surge:0}:A.buyInfo(state,i);
  var haveS=isShield&&(state.hero.shields||0)>=1;
  var can=state.hero.coins>=info.price && !info.capped && !haveS;
  var effects=[];
  if(isShield) effects.push('<span style="color:var(--brand)">auto-saves one missed day</span>');
  if(i.hp) effects.push('<span style="color:var(--ok)">+'+i.hp+' ❤️</span>');
  if(i.dmg) effects.push('<span style="color:var(--danger)">−'+i.dmg+' ❤️</span>');
  if(info.limit>0) effects.push('<span class="cap'+(info.capped?' hit':'')+'">'+(info.capped?'daily cap hit':info.count+'/'+info.limit+' today')+'</span>');
  else if(info.count>0 && info.surge>0) effects.push('<span class="cap">'+info.count+'× today</span>');
  var surgedPrice=info.price>i.price;
  // affordability meter: how close your purse is to this price
  var aff=can||haveS?'':'<div class="affbar" title="'+(info.price-state.hero.coins)+' 💰 to go"><i style="width:'+Math.min(100,Math.round(state.hero.coins/info.price*100))+'%"></i></div>';
  var art=rewardArt(i);
  return '<div class="scard'+(can?'':' locked')+(i.tab==='black'?' shady':'')+(art?'':' noart')+'">'+
    '<button class="del" aria-label="Delete reward" onclick="delShop(\''+i.id+'\')">✕</button>'+
    (art?'<div class="sicon" aria-hidden="true">'+esc(art)+'</div>':'')+
    '<div class="stitle">'+esc(i.title)+'</div>'+
    (effects.length?'<div class="sfx">'+effects.join(' · ')+'</div>':'')+
    aff+
    '<div class="srow"><span class="price'+(surgedPrice?' surged':'')+'">💰 '+info.price+(surgedPrice?'<small> ('+i.price+')</small>':'')+'</span>'+
    '<button class="btn buy small" '+(can?'':'disabled')+' onclick="buy(\''+i.id+'\')">'+(haveS?'Held':info.capped?'Capped':'Buy')+'</button></div></div>';
}

function yourRewardsSection(){
  var items=state.shop.filter(function(i){return i.tab==='market' && !i.special;});
  return '<div class="panel" id="shop-market" style="margin-top:14px"><h3>🛒 Your rewards</h3>'+
    (items.length?'<div class="shopgrid">'+items.map(shopCard).join('')+'</div>'
      :emptyState('🛒','Empty shelf','Stock a reward you actually want. It is what makes coins matter.'))+
    /* no preset chips here: Suggested for you, above, offers the same list */
    addForm('s-market','Add your own reward',rewardFormHtml(),'Something you enjoy, priced in coins.')+'</div>';
}
/* ---------- adding your own reward ----------
   A size instead of a blank price box, so nobody has to invent a price:
   Small, Medium or Big treat, each priced by RPG.treatTiers from what a day
   of real effort pays (the player's own typical day once there is enough of
   it). There is no default size on purpose: a quick "New sneakers" must not
   land on the cheapest one by accident. The exact price and a daily cap sit
   in a fold underneath for anyone who wants them; a price typed there wins
   over the size. The icon is optional and starts on None: a picture guessed
   from the title was often wrong (see rewardArt). The picks live in
   rewardTier / rewardIconPick and change in place, so a half-typed name
   survives them. #sPrice-market and #sLimit-market keep their ids. */
var rewardTier=null, rewardIconPick='';
function rewardFormHtml(){
  var tt=RPG.treatTiers(state);
  return '<input id="sTitle-market" placeholder="Cinema night…">'+
    '<div class="flabel">How big a treat?</div>'+
    '<div class="durchips tierchips" role="radiogroup" aria-label="How big a treat">'+tt.tiers.map(function(t){
      var on=rewardTier===t.id;
      return '<button type="button" role="radio" aria-checked="'+on+'" class="'+(on?'on':'')+'" data-tier="'+t.id+'" onclick="pickTier(\''+t.id+'\')"><b>'+t.label.replace(' treat','')+'</b><small>💰 '+t.price+'</small></button>';
    }).join('')+'</div>'+
    '<div class="hint tierhint" id="tierHint" aria-live="polite">'+tierHintText(tt)+'</div>'+
    '<div class="flabel">Icon <span class="opt">optional</span></div>'+
    '<div class="ricons" role="radiogroup" aria-label="Icon">'+[''].concat(RPG.REWARD_ICONS).map(function(e){
      var on=rewardIconPick===e;
      return '<button type="button" role="radio" aria-checked="'+on+'" class="'+(e?'':'none ')+(on?'on':'')+'" data-icon="'+e+'" onclick="pickRewardIcon(\''+e+'\')"'+(e?' aria-label="'+e+'"':'')+'>'+(e||'None')+'</button>';
    }).join('')+'</div>'+
    '<details class="advprice"><summary>Set an exact price and daily cap</summary>'+
      '<div class="row"><input id="sPrice-market" type="number" min="1" placeholder="price" aria-label="Price in coins" style="max-width:110px">'+
      '<input id="sLimit-market" type="number" min="0" placeholder="max/day" aria-label="Most per day (optional)" style="max-width:150px" title="0 = unlimited"></div></details>'+
    '<button class="btn buy wide" onclick="addShop(\'market\')">Add reward</button>';
}
function tierHintText(tt, warn){
  if(warn) return '<span class="h">Pick a size first, or set an exact price below.</span>';
  var t=rewardTier&&tt.tiers.find(function(x){return x.id===rewardTier;});
  if(t) return '<b>'+t.label+'</b>: about '+t.effort+(t.limit?', once a day':'')+'.';
  return tt.source==='you'
    ? 'Priced from your typical day, about '+tt.anchor+' 💰.'
    : 'Priced from a solid day of quests, habits and focus, about '+tt.anchor+' 💰.';
}
function pickTier(id){
  rewardTier=rewardTier===id?null:id;
  [].forEach.call(document.querySelectorAll('.tierchips button'), function(b){ var on=b.getAttribute('data-tier')===rewardTier; b.className=on?'on':''; b.setAttribute('aria-checked',on); });
  var h=$('#tierHint'); if(h) h.innerHTML=tierHintText(RPG.treatTiers(state));
}
function pickRewardIcon(e){
  rewardIconPick=e;
  [].forEach.call(document.querySelectorAll('.ricons button'), function(b){ var v=b.getAttribute('data-icon'), on=v===e; b.className=(v?'':'none ')+(on?'on':''); b.setAttribute('aria-checked',on); });
}
/* A reward's card picture. Curated rewards (the starter pack, the onboarding
   paths' rewards, the Rest and Guilty presets) draw one from their title, as
   they always did: those titles are hand-picked to match. A reward the player
   added shows the icon they chose, or none. Older custom rewards (no icon
   field) show none too, so no guessed picture is left anywhere. */
var CURATED_REWARDS=null;
function curatedReward(title){
  if(!CURATED_REWARDS){
    CURATED_REWARDS={};
    ['market','hotel','black'].forEach(function(t){ PRESETS.shop[t].forEach(function(x){ CURATED_REWARDS[x[0]]=1; }); });
    (RPG.PATHS||[]).forEach(function(p){ (p.market||[]).forEach(function(m){ CURATED_REWARDS[m[0]]=1; }); });
  }
  return !!CURATED_REWARDS[title];
}
function rewardArt(i){
  if(i.special) return shopIcon(i.title,i.tab);
  if(typeof i.icon==='string') return i.icon;
  return curatedReward(i.title)?shopIcon(i.title,i.tab):'';
}

/* Protection: the Streak Shield always shows here, even before it has ever
   been stocked - a fresh seed() hero has no state.shop row for it yet (only
   seedPreset() adds one up front), so this falls back to the PRESETS price
   and usePreset() (which calls addShopItem) until a real row exists, then
   switches to the live buy/Held card like any other reward. */
function protectionSection(){
  var shieldItem=state.shop.find(function(i){return i.special==='shield';});
  var shieldCard=shieldItem?shopCard(shieldItem):
    '<div class="scard"><div class="sicon" aria-hidden="true">🛡️</div>'+
    '<div class="stitle">Streak Shield</div>'+
    '<div class="srow"><span class="price">💰 '+PRESETS.shop.market[0][1]+'</span>'+
    '<button class="btn buy small" onclick="usePreset(\'shop\',0,\'market\')">Add</button></div></div>';
  var potion=state.inventory.potion||0;
  var elixirCard=potion<=0?'':
    '<div class="scard"><div class="sicon" aria-hidden="true">🧪</div>'+
    '<div class="stitle">Focus Elixir ×'+potion+'</div>'+
    '<div class="sfx">×2 XP for the rest of today</div>'+
    '<div class="srow"><span></span><button class="btn buy small" onclick="usePotion()">Use</button></div></div>';
  return '<div class="panel" id="shop-protection" style="margin-top:14px"><h3>🛡️ Protection</h3>'+
    '<div class="hint" style="margin-bottom:10px">Used automatically the first day you miss, so the streak survives.</div>'+
    '<div class="shopgrid">'+shieldCard+elixirCard+'</div></div>';
}

function guiltyPleasuresSection(){
  var items=state.shop.filter(function(i){return i.tab==='black';});
  return '<div class="panel" id="shop-black" style="margin-top:14px"><h3>🕶️ Guilty pleasures</h3>'+
    '<div class="hint" style="margin-bottom:10px">Costs coins and HP, twice a day at most.</div>'+
    (items.length?'<div class="shopgrid">'+items.map(shopCard).join('')+'</div>'
      :emptyState('🕶️','Nothing stocked here','Add the treat you already reach for anyway - naming it is more honest than pretending.'))+
    addForm('s-black','Add a guilty pleasure','<input id="sTitle-black" placeholder="Netflix past midnight…">'+
    '<div class="row"><input id="sPrice-black" type="number" min="1" placeholder="price" aria-label="Price in coins" style="max-width:110px">'+
    '<input id="sDmg" type="number" min="0" placeholder="−HP" aria-label="HP it costs" style="max-width:90px">'+
    '<input id="sLimit-black" type="number" min="0" placeholder="max/day" aria-label="Most per day (optional)" style="max-width:150px" title="0 = unlimited">'+
    '<button class="btn buy" onclick="addShop(\'black\')">Stock it</button></div>'+presetChips('shop','black'))+'</div>';
}

function restSection(){
  var items=state.shop.filter(function(i){return i.tab==='hotel';});
  return '<div class="panel" id="shop-hotel" style="margin-top:14px"><h3>🛏️ Rest</h3>'+
    '<div class="hint" style="margin-bottom:10px">Heals HP, never surges, never capped.</div>'+
    (items.length?'<div class="shopgrid">'+items.map(shopCard).join('')+'</div>'
      :emptyState('🛏️','Nothing stocked here','A nap, a walk, an early night.'))+
    addForm('s-hotel','Add a way to rest','<input id="sTitle-hotel" placeholder="Power nap…">'+
    '<div class="row"><input id="sPrice-hotel" type="number" min="1" placeholder="price" aria-label="Price in coins" style="max-width:110px">'+
    '<input id="sHp" type="number" min="0" placeholder="+HP" aria-label="HP it heals" style="max-width:90px">'+
    '<button class="btn buy" onclick="addShop(\'hotel\')">Stock it</button></div>'+presetChips('shop','hotel'))+'</div>';
}

/* The daily log form: mood faces, the note, the sleep row (quick hours, the
   free field, the stars) and the one Save. Today embeds it inside the log
   card and the Journal view draws it in its panel; saveDailyLog() reads
   #jNote and #slHours by id, which is why only one of the two screens can be
   on the page at a time and why these ids must not change. The pending*
   drafts keep typed text alive across the re-render every mood tap causes. */
function dailyLogForm(){
  var today=RPG.todayKey(), entry=state.journal[today], sl=state.sleep[today];
  var hrs=pendingHours!=null?String(pendingHours):((sl||{}).hours!=null?String(sl.hours):'');
  var q=pendingQuality!=null?pendingQuality:((sl||{}).quality||3);
  return '<div class="logform">'+
    '<div class="flabel">Mood</div>'+
    '<div class="moods">'+RPG.MOODS.map(function(m){
      var on=(pendingMood||((entry||{}).mood))===m.key;
      return '<button class="'+(on?'on':'')+'" title="'+m.label+'" aria-label="Mood: '+m.label+'" aria-pressed="'+(on?'true':'false')+'" onclick="pendingMood=\''+m.key+'\';render()">'+m.emoji+'</button>';
    }).join('')+'</div>'+
    sageNoteChip()+
    '<textarea id="jNote" rows="3" placeholder="One honest line about today… (optional)" oninput="pendingNote=this.value">'+esc(pendingNote!=null?pendingNote:((entry||{}).note||''))+'</textarea>'+
    '<div class="flabel">🌙 Sleep last night '+(sl?'<span class="cnt" style="font-size:10px">logged ✓</span>':'')+'</div>'+
    '<div class="row sleeprow">'+
    sleepQuick().map(function(n){
      var on=hrs!==''&&Number(hrs)===n;
      return '<button type="button" class="hrbtn'+(on?' on':'')+'" aria-pressed="'+(on?'true':'false')+'" onclick="pendingHours='+n+';render()">'+n+'h</button>';
    }).join('')+
    '<input id="slHours" type="number" step="0.5" min="0" max="16" value="'+esc(hrs)+'" placeholder="other…" oninput="pendingHours=this.value" style="max-width:90px">'+
    '<div class="stars">'+[1,2,3,4,5].map(function(n){
      var on=n<=q;
      return '<button class="'+(on?'on':'')+'" title="Sleep quality '+n+'/5" aria-pressed="'+(on?'true':'false')+'" onclick="pendingQuality='+n+';render()">⭐</button>';}).join('')+'</div></div>'+
    '<div class="hint" style="margin-top:2px">Pick a quick 7-9h button or type your own. Stars = how rested you feel.</div>'+
    '<button class="btn wide go" style="margin-top:10px" onclick="saveDailyLog()">'+((entry||sl)?'Update entry':'Log entry')+'</button></div>';
}
function renderJournal(){
  var entry=state.journal[RPG.todayKey()];
  $('#view').innerHTML=viewBackHead('Journal')+'<div class="grid two">'+
    '<div class="panel"><h3>📔 Daily log '+(entry?'<span class="cnt">saved ✓</span>':'· +'+payTxt(15,5)+(sysOn('stakes')?' · sleep heals ❤️':''))+'</h3>'+
    dailyLogForm()+'</div>'+
    '<div class="panel"><h3>📔 Archive <span class="cnt">'+Object.keys(state.journal).length+' entr'+(Object.keys(state.journal).length===1?'y':'ies')+'</span></h3>'+
    journalArchive()+'</div></div>';
}
/* one button logs the whole day: mood + note, and sleep when hours are set */
function saveDailyLog(){
  var today=RPG.todayKey();
  var mood=pendingMood||((state.journal[today]||{}).mood);
  if(!mood){ toast('<span class="h">Pick a mood first</span>','dmg'); return; }
  var r=A.logJournal(state,mood,$('#jNote').value);
  var hrsEl=$('#slHours'), hrs=hrsEl?hrsEl.value:'';
  var r2=null;
  if(hrs!==''){
    var sl=state.sleep[today];
    var q=pendingQuality!=null?pendingQuality:((sl||{}).quality||3);
    r2=A.logSleep(state,hrs,q);
  }
  pendingMood=null; pendingNote=null; pendingHours=null; pendingQuality=null;
  logOpen=false;   /* Today's card folds back to its summary row after a save */
  persist(); render(); fx(r); if(r2&&r2.hp) fx({hp:r2.hp}); afterAction();
}

/* ---------- Progress (tab id 'stats') ----------
   Every panel below is a plain function returning HTML, and renderStats()
   stacks them. The class names inside (.insight, .frow, .fseg, .heatmap,
   .hc.lN, .trophy, .brow, .review, .rv.suggest, .chart .col, .stat .v,
   .achgrid .ach) are what the tests query; rename one and a test goes red. */
/* The energy finding names clock hours: print them in the device's 12 or
   24 hour format (fmtHour), like every other time in the app. Any other
   finding is shown as the engine wrote it. */
function insightText(f){
  if(f.kind!=='energy'||!f.hours) return f.text;
  function at(h){ var d=new Date(); d.setHours(h,0,0,0); return fmtHour(d.getTime()); }
  return 'On your best-mood days, most of your focus happens between '+at(f.hours[0])+' and '+at(f.hours[1])+'.'+
    (f.loHours?' On low days it shifts to '+at(f.loHours[0])+' to '+at(f.loHours[1])+'.':'');
}
function insightsPanel(){
  var iv=RPG.insights(state);
  var body;
  if(!iv.enough){
    body='<div class="empty">Log your mood on '+Math.max(0,6-iv.sampleSize)+' more day'+((6-iv.sampleSize)===1?'':'s')+' to see what moves it.</div>';
  } else if(!iv.findings.length){
    body='<div class="empty">No clear pattern yet. Keep logging.</div>';
  } else {
    body=iv.findings.map(function(f){ return '<div class="insight"><span class="ic">'+f.icon+'</span><span>'+esc(insightText(f))+'</span></div>'; }).join('');
  }
  /* the heading says what the panel is, so it needs no subtitle */
  return '<div class="panel insights"><h3>What moves your mood</h3>'+body+'</div>';
}
/* Your board: what the open quests are made of, right now (RPG.questMix).
   A snapshot, so it means something from day one and needs no Detailed
   stats: one stacked bar, then each kind with its share and count. The
   shares are rounded so they always add up to 100. */
var MIX_KINDS=[['side','Side quests','one-off','var(--info)'],['steps','Main quest steps','','var(--gold)'],['daily','Dailies','repeating','var(--ok)']];
function questMixPanel(){
  var mx=RPG.questMix(state);
  if(!mx.total) return '<div class="panel qmix"><h3>Your board</h3><div class="empty">No open quests yet. Add one and its kind shows here.</div></div>';
  var pct={}, left=100, order=MIX_KINDS.slice().sort(function(a,b){ return mx[b[0]]-mx[a[0]]; });
  order.forEach(function(k,i){ pct[k[0]]=i===order.length-1?left:Math.round(mx[k[0]]/mx.total*100); left-=pct[k[0]]; });
  var bar=MIX_KINDS.map(function(k){ return mx[k[0]]?'<i style="width:'+(mx[k[0]]/mx.total*100)+'%;background:'+k[3]+'" title="'+k[1]+': '+pct[k[0]]+'%"></i>':''; }).join('');
  var rows=MIX_KINDS.map(function(k){
    return '<div class="qmrow'+(mx[k[0]]?'':' none')+'"><span class="qmdot" style="background:'+k[3]+'"></span><span class="qmname">'+k[1]+(k[2]?' <small>'+k[2]+'</small>':'')+'</span>'+
      '<span class="qmpct">'+pct[k[0]]+'%</span><span class="qmn">'+mx[k[0]]+'</span></div>';
  }).join('');
  return '<div class="panel qmix"><h3>Your board <span class="cnt">'+mx.total+' open</span></h3><div class="qmbar" aria-hidden="true">'+bar+'</div>'+rows+'</div>';
}
/* Focus by project: each main quest and folder that had focus this calendar
   week or month, with both totals side by side (RPG.focusByProject). */
function projectFocusPanel(){
  var list=projFocus().list, body;
  if(!list.length) body='<div class="empty">Tag a focus run with a main quest or a folder to see its time here.</div>';
  else body='<div class="pfhead"><span></span><span>This week</span><span>This month</span></div>'+list.map(function(r){
    return '<div class="pfrow"><span class="pfname">'+(r.kind==='folder'?svgIcon('folder','sm'):'🏆')+' '+esc(r.name)+'</span>'+
      '<span class="pfw">'+(r.week?fmtHm(r.week):'-')+'</span><span class="pfm">'+(r.month?fmtHm(r.month):'-')+'</span></div>';
  }).join('');
  return '<div class="panel projfocus"><h3>Focus by project</h3>'+body+'</div>';
}
function focusPanel(){
  var month=focusSpan===30;
  var f=RPG.focusByDay(state,focusSpan);
  var toggle='<span class="spantoggle right"><button class="'+(month?'':'on')+'" onclick="focusSpan=7;render()">Week</button><button class="'+(month?'on':'')+'" onclick="focusSpan=30;render()">Month</button></span>';
  var body;
  if(!f.totalMin){
    body='<div class="empty">No focus runs in the last '+(month?'30':'7')+' days.</div>';
  } else {
    var legend='<div class="focuslegend">'+f.skills.map(function(id){
      return '<span><i style="background:'+skillColorById(id)+'"></i>'+skillLabelById(id)+'</span>';
    }).join('')+'</div>';
    var rows=f.days.map(function(d){
      var day=f.per[d], total=day.total;
      var dt=new Date(d+'T00:00:00');
      var lbl=month?String(dt.getDate()):['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dt.getDay()];
      var segs=f.skills.map(function(id){
        var m=day.bySkill[id]||0; if(!m) return '';
        return '<span class="fseg" style="width:'+(m/f.maxMin*100)+'%;background:'+skillColorById(id)+'" title="'+skillLabelById(id)+': '+fmtHm(m)+'"></span>';
      }).join('');
      return '<div class="frow'+(month?' slim':'')+'"><span class="fdl">'+lbl+'</span><div class="ftrack">'+segs+'</div>'+
        '<span class="ftt">'+(total?fmtHm(total):'')+'</span></div>';
    }).join('');
    body=legend+'<div class="focusbars">'+rows+'</div>';
  }
  /* the total alone: the Week/Month toggle beside it already names the span */
  var total=f.totalMin?'<span class="cnt">'+fmtHm(f.totalMin)+'</span>':'';
  return '<div class="panel"><h3>Focus by life area'+total+toggle+'</h3>'+body+'</div>';
}
/* ---------- Today's focus timeline ----------
   When you worked today, not only how much. RPG.focusBlocks gives each paid
   session as a block from start to end; the panel on Progress draws them on
   one clock-time track (one segment per session, coloured by life area like
   Focus by life area), the line on Today (focusTodayLine) only sums them up
   and jumps here. Times follow the device's own clock format (3:40 PM, or
   15:40 on a French phone). */
/* Dates and times are always English, like the rest of the app (a French
   browser used to turn "Today" / "Yesterday" rows into "jeu. 3 déc."), with
   only the 12 or 24 hour clock taken from the device: 3:40 PM or 15:40. */
function use12h(){ try{ var hc=new Intl.DateTimeFormat([],{hour:'numeric'}).resolvedOptions(); return hc.hourCycle?(hc.hourCycle==='h11'||hc.hourCycle==='h12'):!!hc.hour12; }catch(e){ return true; } }
function fmtClock(ts){ return new Date(ts).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:use12h()}); }
function fmtHour(ts){ var h12=use12h(); return new Date(ts).toLocaleTimeString('en-US',h12?{hour:'numeric',hour12:true}:{hour:'2-digit',minute:'2-digit',hour12:false}); }
function skillPlain(id){ var k=id&&state.skills.find(function(x){return x.id===id;}); return k?k.name:''; }
/* what one block says on hover, on a tap and to a screen reader */
function ftlInfo(bl){
  var what=bl.label||skillPlain(bl.skillId);
  return fmtClock(bl.start)+' to '+fmtClock(bl.end)+' · '+fmtHm(bl.min)+(what?' · '+what:'');
}
/* The window the track shows: 7:00 to 23:00 by default, stretched in whole
   hours to hold every block with an hour to spare, never past midnight
   either way, and at least 6 hours wide so one short session is not a wall. */
function ftlWindow(blocks,now){
  var d0=new Date(now); d0.setHours(0,0,0,0);
  var day0=d0.getTime(), H=3600000, a=7, b=23;
  blocks.forEach(function(bl){
    a=Math.min(a,Math.floor((bl.start-day0)/H)-1);
    b=Math.max(b,Math.ceil((bl.end-day0)/H)+1);
  });
  /* late in the evening the window reaches past now, so the Now line always
     has somewhere to stand (23:30 widens it to midnight) */
  b=Math.max(b,Math.ceil((now-day0)/H));
  a=Math.max(0,a); b=Math.min(24,b);
  if(b-a<6){ b=Math.min(24,a+6); a=Math.max(0,b-6); }
  return {from:day0+a*H, to:day0+b*H, a:a, b:b};
}
/* Lanes for overlaps: a block that starts before the previous one ended (a
   stale or doubled timer) drops to the next lane instead of being drawn on
   top of it. Three lanes at most; anything beyond shares the third. */
var FTL_LANE=18;
function ftlLanes(blocks){
  var ends=[];
  return blocks.map(function(bl){
    var lane=0; while(lane<ends.length && ends[lane]>bl.start) lane++;
    if(lane>2) lane=2;
    ends[lane]=Math.max(ends[lane]||0,bl.end);
    return lane;
  });
}
var ftlPick=-1;   // the block whose times are shown under the track (screen state)
function focusTimelinePanel(){
  var now=new Date(), blocks=RPG.focusBlocks(state,now);
  var head='<h3>Today\'s focus</h3>';
  if(!blocks.length){ ftlPick=-1; return '<div class="panel ftl" id="ftl">'+head+'<div class="empty">No focus logged yet today.</div></div>'; }
  if(ftlPick>=blocks.length) ftlPick=-1;
  var total=0, last=0;
  blocks.forEach(function(bl){ total+=bl.min; last=Math.max(last,bl.end); });
  var w=ftlWindow(blocks,now), span=w.to-w.from, lanes=ftlLanes(blocks), nl=Math.max.apply(null,lanes)+1;
  var step=(w.b-w.a)<=12?2:3, lines='', labels='';
  for(var hr=Math.ceil(w.a/step)*step; hr<=w.b; hr+=step){
    var x=(hr-w.a)/(w.b-w.a)*100, edge=hr===w.a?' first':hr===w.b?' last':'';
    lines+='<i class="ftlgl" style="left:'+x+'%"></i>';
    labels+='<span class="ftllab'+edge+'" style="left:'+x+'%">'+esc(fmtHour(w.from+(hr-w.a)*3600000))+'</span>';
  }
  var segs=blocks.map(function(bl,i){
    var s0=Math.max(bl.start,w.from), e0=Math.min(bl.end,w.to), info=ftlInfo(bl);
    return '<button type="button" class="ftlseg'+(ftlPick===i?' on':'')+'" data-i="'+i+'" '+
      'style="left:'+((s0-w.from)/span*100)+'%;width:'+(Math.max(0,e0-s0)/span*100)+'%;top:'+(lanes[i]*FTL_LANE+3)+'px;background:'+skillColorById(bl.skillId||'__none')+'" '+
      'title="'+esc(info)+'" aria-label="'+esc(info)+'" aria-pressed="'+(ftlPick===i)+'" onclick="ftlShow('+i+')"></button>';
  }).join('');
  /* the orange line is the time right now: a small "Now 22:31" tag sits
     above it (kept inside the panel near either edge), and the line gets a
     dot on top, so it never reads as just another session or gridline */
  var inNow=now>=w.from&&now<=w.to, nx=(now-w.from)/span*100;
  var nowMark=inNow?'<i class="ftlnow" style="left:'+nx+'%" aria-hidden="true"></i>':'';
  var nowTag=inNow?'<div class="ftlnowrow"><span class="ftlnowlab'+(nx>82?' end':nx<18?' start':'')+'" style="left:'+nx+'%">Now '+esc(fmtClock(now))+'</span></div>':'';
  return '<div class="panel ftl" id="ftl">'+head+
    '<div class="ftlsum"><b>'+fmtHm(total)+'</b> · '+blocks.length+' session'+(blocks.length===1?'':'s')+' · last ended '+esc(fmtClock(last))+'</div>'+
    nowTag+'<div class="ftltrack" style="height:'+(nl*FTL_LANE+6)+'px">'+lines+nowMark+segs+'</div>'+
    '<div class="ftlaxis">'+labels+'</div>'+
    '<div class="ftldet" id="ftlDet" aria-live="polite">'+(ftlPick>=0?esc(ftlInfo(blocks[ftlPick])):'Tap a session for its times')+'</div>'+
  '</div>';
}
/* a tap shows that block's times under the track (a second tap hides
   them), in place: no redraw, so nothing on the page moves */
function ftlShow(i){
  var blocks=RPG.focusBlocks(state); if(!blocks[i]) return;
  ftlPick=ftlPick===i?-1:i;
  [].forEach.call(document.querySelectorAll('#ftl .ftlseg'),function(b){ var on=Number(b.getAttribute('data-i'))===ftlPick; b.classList.toggle('on',on); b.setAttribute('aria-pressed',String(on)); });
  var det=$('#ftlDet'); if(det) det.textContent=ftlPick>=0?ftlInfo(blocks[ftlPick]):'Tap a session for its times';
}
/* The one line on Today: total and when the last session ended, hidden until
   something is logged today. It is a button that opens Progress at the
   timeline; the timeline itself stays off Today. */
function focusTodayLine(){
  var blocks=RPG.focusBlocks(state); if(!blocks.length) return '';
  var total=0, last=0; blocks.forEach(function(bl){ total+=bl.min; last=Math.max(last,bl.end); });
  /* two lines: "You worked 1h 35m today" leads, plainly, and when the last
     session ended sits under it in small type (on one line it was cut off
     on a phone) */
  var txt='You worked '+fmtHm(total)+' today, last session ended '+fmtClock(last);
  return '<button type="button" class="ftline" onclick="goFocusTimeline()" aria-label="'+esc(txt)+'. Open the timeline on Progress">'+
    '<span class="ftlic" aria-hidden="true">⏳</span><span class="ftltxt"><span class="ftlmain">You worked <b>'+fmtHm(total)+'</b> today</span>'+
      '<span class="ftlsub">Last session ended '+esc(fmtClock(last))+'</span></span>'+svgIcon('chevron-right','sm')+'</button>';
}
function goFocusTimeline(){
  go('stats');
  var p=$('#ftl'); if(!p) return;
  try{ p.scrollIntoView({block:'start',behavior:reduceMotion()?'auto':'smooth'}); }catch(e){ if(p.scrollIntoView) p.scrollIntoView(); }
}
/* GitHub-style consistency grid: 12 weeks of days, one square each, lit by XP.
   Returns the grid, its key and a one-line caption; streakPanel() puts the
   streak numbers above it. The grid always draws (an empty wall is the promise
   of a full one), only the caption changes. */
function heatmapPanel(){
  var h=RPG.heatmap(state,12);
  var cells=h.cells.map(function(c){
    return '<i class="hc l'+c.level+(c.future?' fut':'')+'" title="'+c.day+(c.future?'':' · '+c.xp+' XP')+'"></i>';
  }).join('');
  /* the active-day count is a big number in streakPanel(); the caption only
     names the period, or explains the empty grid */
  var cap=h.total?'Last 12 weeks':'Every day you earn XP lights a square.';
  return '<div class="heatwrap"><div class="heatmap">'+cells+'</div></div>'+
    '<div class="heatfoot"><span class="heatcap">'+cap+'</span>'+
    '<span class="heatkey"><span>less</span><i class="hc l0"></i><i class="hc l1"></i><i class="hc l2"></i><i class="hc l3"></i><i class="hc l4"></i><span>more</span></span></div>';
}
/* Streak: the running streak and the best one as big mono numbers, then the
   consistency grid. "best streak" (lower case) is asserted by a test. */
function streakPanel(){
  var h=state.hero, best=Math.max(h.bestStreak||0,h.streak||0);
  var act=RPG.heatmap(state,12).activeDays;
  var shield=(h.shields||0)>0?'<span class="cnt shieldon" title="Used automatically the first day you miss, so the streak survives">'+svgIcon('shield','sm')+' shield held</span>':'';
  /* .streakbody puts the numbers beside the grid on a wide screen (they
     stack on a phone), so the grid no longer sits alone in an empty panel */
  return '<div class="panel streakcard"><h3>Streak'+shield+'</h3><div class="streakbody">'+
    '<div class="streaknums">'+
      '<div class="sn cur"><span class="snn">'+svgIcon('flame')+'<b class="v">'+h.streak+'</b></span><span class="k">day'+(h.streak===1?'':'s')+' running</span></div>'+
      '<div class="sn"><b class="v">'+best+'</b><span class="k">best streak</span></div>'+
      '<div class="sn"><b class="v">'+act+'</b><span class="k">active day'+(act===1?'':'s')+'</span></div>'+
    '</div><div class="streakgrid">'+heatmapPanel()+'</div></div></div>';
}
/* trophy shelf: every weekly boss slain */
function trophyShelf(){
  var t=RPG.bossTrophies(state);
  if(!t.length || !sysOn('boss')) return '';
  return '<div class="panel"><h3>Trophy shelf <span class="cnt">'+t.length+' boss'+(t.length===1?'':'es')+' slain</span></h3>'+
    '<div class="trophies">'+t.map(function(x){
      return '<div class="trophy"><span class="ti">🏆</span><div><div class="tt">'+esc(x.title)+'</div><div class="td">'+x.day+'</div></div></div>';
    }).join('')+'</div></div>';
}
/* ---------- leaderboard (Stats) ---------- */
function boardRowsHtml(rows, me){
  lastBoardRows=rows||[]; lastBoardMe=me||null;
  var medals=['🥇','🥈','🥉'];
  return rows.map(function(r,i){
    var mine=me&&r.user_id===me;
    var tap=r.user_id?' role="button" tabindex="0" aria-label="View '+esc(r.name||'hero')+'’s profile" onclick="showProfile(\''+r.user_id+'\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();showProfile(\''+r.user_id+'\')}"':'';
    return '<div class="brow'+(mine?' me':'')+(r.user_id?' tap':'')+'"'+tap+'><span class="bpos">'+(medals[i]||('#'+(i+1)))+'</span>'+
      '<span class="bav">'+avHtml(r.avatar)+'</span>'+
      '<div class="grow"><div class="bname">'+esc(r.name||'Hero')+(mine?' <span class="chip muted">you</span>':'')+'</div>'+
      (r.title?'<div class="bmeta" style="color:var(--gold)">✦ '+esc(r.title)+'</div>':'')+
      '<div class="bmeta">'+esc(r.rank_code||'E')+' · Lv.'+(r.level||1)+((r.ascension||0)>0?' · ✦S'+r.ascension:'')+' · 🔥best '+(r.best_streak||0)+'</div></div>'+
      '<span class="bxp">'+(r.week_xp||0)+' <small>xp/wk</small></span></div>';
  }).join('')||'<div class="empty">The board is empty. Be the first hero on it.</div>';
}
function renderBoardInto(el, rows, me){ if(el) el.innerHTML=boardRowsHtml(rows, me); }
function boardSkeleton(n){
  var rows=''; n=n||5;
  for(var i=0;i<n;i++){ rows+='<div class="brow skel" aria-hidden="true"><span class="sk sk-pos"></span><span class="sk sk-av"></span>'+
    '<div class="grow"><span class="sk sk-name"></span><span class="sk sk-meta"></span></div><span class="sk sk-xp"></span></div>'; }
  return '<span class="sr-only">Loading…</span>'+rows;
}
function leaderboardPanel(){
  if(typeof SMLCloud==='undefined'||!SMLCloud.configured()) return '';
  var friends=boardView==='friends';
  var toggle='<span class="spantoggle right"><button class="'+(friends?'':'on')+'" onclick="boardView=\'global\';render()">Global</button><button class="'+(friends?'on':'')+'" onclick="boardView=\'friends\';render()">Friends</button></span>';
  /* no "weekly XP" subtitle: every row ends in "xp/wk" */
  var head='<div class="panel"><h3>Leaderboard'+toggle+'</h3>';
  if(!cloudOn()) return head+'<div class="empty">Sign in (⚙️ → Account) and join to race other heroes on weekly XP.</div></div>';
  if(friends){
    if(!state.settings.friends) return head+'<div class="empty">Enable friends in ⚙️ Settings, share your code, and race your friends here.</div><button class="btn wide" onclick="openSettings(\'friends\')">🤝 Enable friends</button></div>';
    setTimeout(function(){
      SMLCloud.fetchFriendsBoard(boardProfile()).then(function(r){
        var el=document.getElementById('boardBody'); if(!el) return;
        if(!r.ok){ el.innerHTML='<div class="empty">Friends board unavailable right now.</div>'; return; }
        el.innerHTML = r.rows.length>1 ? boardRowsHtml(r.rows, r.me) : '<div class="empty">Just you so far. Add friends by code in ⚙️ Settings.</div>';
      });
      SMLCloud.listInvites().then(function(inv){
        var el=document.getElementById('boardInv');
        if(el && inv.ok && inv.rows.length) el.innerHTML='<button class="btn wide" onclick="openSettings(\'friends\')">📨 '+inv.rows.length+' friend invite'+(inv.rows.length===1?'':'s')+' waiting - open Settings</button>';
      });
    },0);
    return head+'<div id="boardInv"></div><div id="boardBody">'+boardSkeleton(4)+'</div></div>';
  }
  if(!state.settings.board) return head+'<div class="empty">You\u2019re synced but not on the global board. Join from ⚙️ → Friends and leaderboard - only name, avatar, title, level, rank, weekly XP and best streak are shared.</div>'+
    '<button class="btn wide" onclick="openSettings(\'friends\')">🏆 Join the leaderboard</button></div>';
  setTimeout(function(){
    SMLCloud.fetchBoard(25).then(function(r){
      var el=document.getElementById('boardBody'); if(!el) return;
      if(!r.ok){ el.innerHTML='<div class="empty">Leaderboard unavailable right now. It\u2019ll be back.</div>'; return; }
      renderBoardInto(el, r.rows, r.me);
    });
  },0);
  return head+'<div id="boardBody">'+boardSkeleton(6)+'</div></div>';
}
/* The encouraging line under the three rings: the engine's suggestion for next
   week, then the week's two facts in one muted line. .review and .rv.suggest
   are queried by a test and by the tour. */
/* The best day is left out of the facts line: the tallest bar in XP by day
   already shows it. The toughest monster is shown nowhere else. */
function reviewBox(){
  var rev=RPG.weeklyReview(state);
  return '<div class="review">'+
    '<div class="rv suggest"><span class="k">'+svgIcon('target')+'</span><span class="v">'+esc(rev.suggestion)+'</span></div>'+
    (rev.worstMonster?'<div class="rv facts">Toughest monster '+esc(rev.worstMonster)+', <b>'+rev.worstN+' slip'+(rev.worstN===1?'':'s')+'</b></div>':'')+'</div>';
}
/* full journal history, grouped by month, filtered in place */
function journalArchive(){
  var all=Object.keys(state.journal).sort().reverse();
  if(!all.length) return '<div class="empty">Your story starts with the first entry.</div>';
  var months=[], by={};
  all.forEach(function(d){ var m=d.slice(0,7); if(!by[m]){ by[m]=[]; months.push(m); } by[m].push(d); });
  var cur=RPG.todayKey().slice(0,7);
  return '<input id="jSearch" placeholder="Search your entries…" oninput="filterJournal(this.value)" style="margin-bottom:8px">'+
    months.map(function(m){
      var label=new Date(m+'-01T00:00:00').toLocaleDateString('en-US',{month:'long',year:'numeric'});
      var rows=by[m].map(function(d){
        var e=state.journal[d], mo=RPG.MOODS.find(function(x){return x.key===e.mood;});
        var s=state.sleep[d];
        return '<div class="jrow jarch"><span class="d">'+d.slice(5)+'</span><span>'+(mo?mo.emoji:'')+'</span>'+
          '<span style="flex:1">'+esc(e.note||'-')+'</span>'+
          (s?'<span class="hint">🌙'+s.hours+'h'+(s.quality?' <span style="color:var(--gold)">'+Array((s.quality||0)+1).join('⭐')+'</span>':'')+'</span>':'')+'</div>';
      }).join('');
      return '<details class="jmonth"'+(m===cur?' open':'')+'><summary>'+label+' <span class="cnt">'+by[m].length+'</span></summary>'+rows+'</details>';
    }).join('');
}
function filterJournal(q){
  q=(q||'').toLowerCase().trim();
  document.querySelectorAll('.jrow.jarch').forEach(function(r){
    r.style.display = !q || r.textContent.toLowerCase().indexOf(q)>=0 ? '' : 'none';
  });
  document.querySelectorAll('details.jmonth').forEach(function(dt){ if(q) dt.open=true; });
}

/* ---------- the 7-day charts (XP, sleep) ----------
   One bar per day. The value sits above the bar and the weekday letter below,
   both plain HTML; the bar is an SVG rect. The svg has no viewBox, so the
   rect's percentage units follow the svg's own size and the corner radius
   stays 4px whatever the column height. The rect runs 10% past the bottom
   edge on purpose: the svg clips it, which leaves only the top corners
   rounded. Fills point at the gradients in chartDefs(), which has to sit in the
   same panel. A test counts the .col elements (7) and expects an svg in each,
   so keep both, and keep the sleep chart on .chart.sleepchart. */
function dayLetter(d){ return ['S','M','T','W','T','F','S'][new Date(d+'T00:00:00').getDay()]; }
function chartCol(v,pct,lbl,grad){
  var h=v>0?Math.max(4,Math.round(pct*100)):0;
  return '<div class="col"><div class="cl v">'+(v||'')+'</div>'+
    '<svg class="cbar" aria-hidden="true" focusable="false">'+
    (h?'<rect x="0" y="'+(100-h)+'%" width="100%" height="'+(h+10)+'%" rx="4" fill="url(#'+grad+')"/>'
      :'<rect class="nil" x="0" y="97%" width="100%" height="10%" rx="2"/>')+
    '</svg><div class="cl">'+lbl+'</div></div>';
}
/* The two vertical gradients the bars use: brand for XP, info blue for sleep.
   Stops take their colour through CSS variables, so the six themes recolour
   the bars for free. A 0x0 svg, not display:none: browsers ignore gradients
   defined inside a hidden svg. */
function chartDefs(){
  function g(id,c){ return '<linearGradient id="'+id+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:'+c+'"/><stop offset="1" style="stop-color:'+c+';stop-opacity:.35"/></linearGradient>'; }
  return '<svg class="chartdefs" width="0" height="0" aria-hidden="true" focusable="false"><defs>'+g('pgXp','var(--brand)')+g('pgSleep','var(--info)')+'</defs></svg>';
}
/* third chart row: sleep hours per day, weekly total + long-run average */
function sleepChartHtml(w){
  var slMax=9, slWeek=0, nights=0, logged=false;
  w.days.forEach(function(d){ var s=state.sleep[d]; if(s&&s.hours>slMax) slMax=s.hours; });
  var cols=w.days.map(function(d){
    var s=state.sleep[d], v=s?s.hours:0; slWeek+=v; if(v){ logged=true; nights++; }
    return chartCol(v,v/slMax,dayLetter(d),'pgSleep');
  }).join('');
  /* average over the nights logged this week, not over all seven: a night
     with no entry is a gap, not zero hours of sleep */
  var nightAvg=nights?Math.round(slWeek/nights*10)/10:0;
  /* no sleep logged this week: no chart and no nudge, the XP chart stands alone */
  if(!logged) return '';
  return '<div class="chart sleepchart">'+cols+'</div>'+
    '<div class="chartcap">Sleep · <b>'+nightAvg+'h</b> a night</div>';
}
/* ---------- Last 7 days: three rings ----------
   Focus, habit days and XP (weekRings). Each is a plain number the user can
   act on, which is why the rings do not share a scale. */
/* XP earned in the seven days before the current seven. weekStats() only
   covers the current window, so this walks state.log the same way it does. */
function lastWeekXp(){
  var keys={};
  for(var i=13;i>=7;i--){ var d=new Date(); d.setDate(d.getDate()-i); keys[RPG.todayKey(d)]=true; }
  var xp=0; state.log.forEach(function(e){ if(keys[e.day]) xp+=e.xp||0; });
  return xp;
}
/* How many of the last seven days this hero has actually been playing: from
   the oldest day in the log or in a habit's history, up to 7. A hero who
   started three days ago is measured on three days, so an early week never
   reads as four missed days. */
function playDays(){
  var oldest=null;
  function see(k){ if(typeof k==='string'&&/^\d{4}-\d\d-\d\d$/.test(k)&&(!oldest||k<oldest)) oldest=k; }
  state.log.forEach(function(e){ see(e.day); });
  state.habits.forEach(function(h){ (h.history||[]).forEach(see); });
  if(!oldest) return 1;
  var n=Math.round((new Date(RPG.todayKey()+'T00:00:00')-new Date(oldest+'T00:00:00'))/86400000)+1;
  return Math.max(1,Math.min(7,n));
}
/* Days, among the days played this week, on which at least one good habit
   was kept. It replaced "kept/possible check-ins" (1/17 on a first week read
   as failure): a day counts once whichever habits it holds. */
function habitDaysWeek(){
  var den=playDays(), keys={}, hit={};
  for(var i=den-1;i>=0;i--){ var d=new Date(); d.setDate(d.getDate()-i); keys[RPG.todayKey(d)]=true; }
  var good=state.habits.filter(function(h){ return h.type==='good'; });
  good.forEach(function(h){ (h.history||[]).forEach(function(k){ if(keys[k]) hit[k]=true; }); });
  var days=Object.keys(hit).length;
  return {any:good.length>0, days:days, of:den, pct:days/den};
}
/* cap is the one grey line under a ring; '' leaves it out */
function ringCard(pct,stroke,num,label,cap,cls){
  return '<div class="wring'+(cls?' '+cls:'')+'">'+miniRing(pct,88,stroke,6,'pring')+
    '<b class="wv">'+num+'</b><span class="wl">'+label+'</span>'+(cap?'<span class="wd">'+cap+'</span>':'')+'</div>';
}
/* The three rings, lead first: focus, habit days, then XP. XP comes last on
   purpose: a raw total is the least telling of the three, its ring only
   compares with last week.
   - Focus: against the player's own daily goal times seven, only when they
     chose one on the Focus screen (settings.focusGoalSet). Otherwise no target
     is implied: the ring is the days with any focus, among the days played.
   - Habit days: see habitDaysWeek. A hero with no habit yet sees a dash.
   Each caption says only what the big number cannot. */
function weekRings(w){
  var xpNow=w.tot.xp, xpPrev=lastWeekXp(), diff=xpNow-xpPrev;
  /* XP is the quiet ring: grey, and filled only against last week. With no
     last week to compare with it stays an empty track, where it used to be
     a full orange ring that looked like a goal met. */
  var xpPct=xpPrev>0?Math.min(1,xpNow/xpPrev):0;
  var xpCap=xpPrev>0?(diff===0?'same as last week':(diff>0?'+':'-')+Math.abs(diff)+' vs last week'):'';
  var hd=habitDaysWeek();
  var fm=w.tot.focusMin, fg=state.settings.focusGoal||0, chosen=!!state.settings.focusGoalSet&&fg>0, focusRing;
  if(chosen) focusRing=ringCard(Math.min(1,fm/(fg*7)),'var(--info)',fmtHm(fm),'focus','your goal: '+fmtHmShort(fg)+' a day');
  else {
    var fb=RPG.focusByDay(state,hd.of), fdays=fb.days.filter(function(d){ return fb.per[d].total>0; }).length;
    focusRing=ringCard(fdays/hd.of,'var(--info)',fmtHm(fm),'focus','on '+fdays+' of '+hd.of+' day'+(hd.of===1?'':'s'));
  }
  return '<div class="rings">'+
    focusRing+
    (hd.any?ringCard(hd.pct,'var(--ok)',hd.days+'/'+hd.of,'habit days','kept at least one'):ringCard(0,'var(--ok)','-','habit days','no habit yet'))+
    ringCard(xpPct,'var(--text-2)',String(xpNow),'XP',xpCap,diff>0&&xpPrev>0?'up':'')+
    '</div>';
}
/* The Progress screen, top to bottom: header row, hero card, life areas (the
   slot render() fills with #skillsRow), This week, Streak, the compact stat
   tiles, the 7-day charts, then the panels that were already here. Every
   .panel is a sibling inside .progress, which is a grid with the gap between
   them, so no panel carries its own margin. */
var achAll=false, logAll=false;
/* adventure log helpers (see the log in renderStats) */
/* advOpen, not logOpen: logOpen is Today's log card (a boolean go() resets) */
var advOpen={};
function logShift(d,n){ var x=new Date(d+'T00:00:00'); x.setDate(x.getDate()+n); return RPG.todayKey(x); }
function logMonday(d){ var x=new Date(d+'T00:00:00'); return logShift(d,-((x.getDay()+6)%7)); }
function logDate(d,withDay){ return new Date(d+'T00:00:00').toLocaleDateString('en-US',withDay?{weekday:'short',day:'numeric',month:'short'}:{day:'numeric',month:'short'}); }
function logDayHtml(d, entries){
  var today=RPG.todayKey(), xp=0, coins=0;
  entries.forEach(function(e){ xp+=e.xp||0; if(e.coins>0) coins+=e.coins; });
  var name=d===today?'Today':d===logShift(today,-1)?'Yesterday':logDate(d,true);
  var meta=entries.length+(entries.length===1?' entry':' entries')+(xp?' · +'+xp+' XP':'')+(coins&&sysOn('rewards')?' · +'+coins+' coins':'');
  var rows=entries.map(function(e){
    var t=new Date(e.t), tm=('0'+t.getHours()).slice(-2)+':'+('0'+t.getMinutes()).slice(-2);
    var dd=[];
    if(e.xp) dd.push('<span class="p">+'+e.xp+'xp</span>');
    if(e.coins>0) dd.push('<span class="c">+'+e.coins+'💰</span>');
    if(e.coins<0) dd.push('<span class="c">'+e.coins+'💰</span>');
    if(e.hp>0) dd.push('<span class="hg">+'+e.hp+'hp</span>');
    if(e.hp<0) dd.push('<span class="h">'+e.hp+'hp</span>');
    /* the icon is text from the save like the line itself, so it is escaped too */
    return '<div class="logrow"><span class="tm">'+tm+'</span><span>'+esc(e.icon)+'</span>'+
      '<span>'+esc(e.text)+'</span><span class="delta">'+dd.join(' ')+'</span></div>';
  }).join('');
  return '<details class="fold logfold"'+(advOpen[d]?' open':'')+' ontoggle="advOpen[\''+d+'\']=this.open">'+
    '<summary>'+svgIcon('chevron-down','sm')+'<span class="lfname">'+name+'</span><span class="lfmeta">'+meta+'</span></summary>'+rows+'</details>';
}
function renderStats(){
  var w=RPG.weekStats(state), detailed=!!state.settings.detailedStats;
  var maxXp=Math.max.apply(null,w.days.map(function(d){return w.per[d].xp;}).concat([1]));
  var chart=w.days.map(function(d){
    var v=w.per[d].xp;
    return chartCol(v,v/maxXp,dayLetter(d),'pgXp');
  }).join('');
  /* Achievements: the earned ones, then only the next four to aim for. The
     full list of thirty is one tap away (achAll), so the page does not end in
     a wall of greyed-out badges. */
  var achGot=[], achNext=[];
  RPG.ACHIEVEMENTS.forEach(function(a){
    var got=state.achievements.find(function(u){return u.id===a.id;});
    var row='<div class="ach '+(got?'unlocked':'locked')+'"><span class="ic">'+a.icon+'</span>'+
      '<div><div class="n">'+a.name+'</div><div class="d">'+a.desc+(got?' · '+got.on:'')+'</div></div></div>';
    (got?achGot:achNext).push(row);
  });
  var achShown=achAll?achGot.concat(achNext):achGot.concat(achNext.slice(0,4));
  var achHtml=achShown.join('');
  var achMore=achShown.length<RPG.ACHIEVEMENTS.length
    ?'<button type="button" class="btn ghost small foldmore" onclick="achAll=true;render()">Show all '+RPG.ACHIEVEMENTS.length+'</button>':'';
  /* Adventure log, folded twice so it stays short however long the save:
     by week (This week, Last week, then "Week of ..."), and inside each week
     one closed line per day with that day's totals. Opening a day shows its
     entries. Four weeks show; older ones wait behind "Show older weeks"
     (logAll). advOpen remembers which days are open across re-renders. */
  var byDay={};
  state.log.forEach(function(e){
    /* the day goes into an ontoggle handler below, so only a real date key
       is used (migrate already drops log lines without one) */
    if(!/^\d{4}-\d\d-\d\d$/.test(e.day)) return;
    (byDay[e.day]=byDay[e.day]||[]).push(e);
  });
  var weeks=[], byWeek={};
  Object.keys(byDay).sort().reverse().forEach(function(d){
    var wk=logMonday(d);
    if(!byWeek[wk]){ byWeek[wk]=[]; weeks.push(wk); }
    byWeek[wk].push(d);
  });
  var shownWeeks=logAll?weeks:weeks.slice(0,4);
  var logMore=shownWeeks.length<weeks.length?'<button type="button" class="btn ghost small foldmore" onclick="logAll=true;render()">Show older weeks</button>':'';
  var thisWk=logMonday(RPG.todayKey()), lastWk=logMonday(logShift(thisWk,-7));
  var logHtml=shownWeeks.map(function(wk){
    var wxp=0; byWeek[wk].forEach(function(d){ byDay[d].forEach(function(e){ wxp+=e.xp||0; }); });
    var label=wk===thisWk?'This week':wk===lastWk?'Last week':'Week of '+logDate(wk,false);
    return '<div class="logweek"><span>'+label+'</span>'+(wxp?'<span class="lwxp">+'+wxp+' XP</span>':'')+'</div>'+
      byWeek[wk].map(function(d){ return logDayHtml(d, byDay[d]); }).join('');
  }).join('')||'<div class="empty">Nothing logged yet. Clear a quest and it lands here.</div>';
  /* The week's tiles sit inside the Last 7 days panel, so their period is
     never in doubt. Coin tiles wait for the Market and the monster tile for
     HP and monsters, like everywhere else (staged heroes, Calm). */
  var tiles='<div class="statgrid">'+
    /* coins earned is gone (it only restated the XP); rewards bought counts
       purchases, not coins: the same ones Detailed stats counts all-time */
    (sysOn('rewards')?'<div class="stat"><div class="v">'+w.tot.bought+'</div><div class="k">rewards bought</div></div>':'')+
    '<div class="stat"><div class="v b">'+w.tot.quests+'</div><div class="k">quests cleared</div></div>'+
    (sysOn('stakes')?'<div class="stat"><div class="v r">'+w.tot.slips+'</div><div class="k">monster hits</div></div>':'')+
    '</div>';
  /* Defeats and comebacks are all-time counts, so they stay out of the week
     panel, in their own row under the streak, once there has been a defeat
     (a test looks for both words). */
  var lifeTiles=(state.counters.deaths||0)>0?'<div class="statgrid">'+
    '<div class="stat"><div class="v r">'+state.counters.deaths+'</div><div class="k">defeats</div></div>'+
    '<div class="stat"><div class="v w">'+(state.counters.comebacks||0)+'</div><div class="k">comebacks</div></div></div>':'';
  /* the mood row only shows once a mood was logged this week: a row of dots
     says nothing. The faces need no caption. */
  var moodRow=w.moods.some(function(m){ return m.emoji!=='·'; })
    ?'<div class="moodstrip" aria-label="Mood, last 7 days">'+w.moods.map(function(m){return '<span>'+m.emoji+'</span>';}).join('')+'</div>':'';

  $('#view').innerHTML='<div class="progress">'+
    '<div class="proghead"><span class="hi">Progress</span>'+
      '<button class="btn small" onclick="shareRecap()" title="Create a shareable image of your week">'+svgIcon('arrow-up-right','sm')+' Share my week</button></div>'+
    '<div class="panel herocard">'+heroSheetTop('card')+'</div>'+
    /* render() swaps #skillsRow into this slot right after the view is built */
    '<div class="panel lifeareas"><h3>Life areas <span class="cnt">'+state.skills.length+'</span></h3>'+
      '<div id="skillsSlot"></div></div>'+
    /* "Last 7 days", not "This week": the Focus by project panel uses the
       calendar week, and both reading "this week" would mean two things */
    /* the week's one tip (reviewBox) stands on its own: the chronicle's
       named title ("The Uneven Road") above one sentence read as a section */
    '<div class="panel thisweek"><h3>Last 7 days</h3>'+weekRings(w)+tiles+reviewBox()+'</div>'+
    ladderPanel()+
    streakPanel()+
    questMixPanel()+
    lifeTiles+
    /* XP by day (with the mood strip and sleep chart inside it), Focus by
       life area and the Adventure log are for the data-curious: they show
       only with Detailed stats on (Settings, Appearance; off by default) */
    (detailed?'<div class="panel xpchart"><h3>XP by day</h3>'+
    chartDefs()+
    '<div class="chart">'+chart+'</div>'+
    moodRow+
    sleepChartHtml(w)+'</div>':'')+
    detailedStatsHtml()+
    focusTimelinePanel()+
    (detailed?focusPanel():'')+
    projectFocusPanel()+
    goldMinePanel()+
    insightsPanel()+
    trophyShelf()+
    (sysOn('social')?leaderboardPanel():'')+
    '<div class="panel"><h3>Achievements <span class="cnt">'+state.achievements.length+'/'+RPG.ACHIEVEMENTS.length+'</span></h3>'+
    /* titles are earned (RPG.bestTitle); until the first one, say how */
    (state.hero.title?'':'<div class="hint achhint">Your first achievement earns you a title.</div>')+
    '<div class="achgrid">'+achHtml+'</div>'+achMore+'</div>'+
    (detailed?'<div class="panel"><h3>Adventure log</h3><div class="advlog">'+logHtml+'</div>'+logMore+'</div>':'')+
    '</div>';
}

var seenDay = null;
/* ---------- Detailed stats (Settings → Appearance, off by default) ----------
   For the data-curious: the last STATS_DAYS days, one row each (XP, coins
   in and out, quests, habits, focus), and all-time totals. The default
   Progress page stays as decluttered as it is: none of this shows unless
   the switch is on. Days come from RPG.metricsByDay (the log, the same
   rules as the week panel), all-time from state.counters, which the log's
   1,000-line cap cannot trim. Coin columns and tiles wait for the Market. */
var STATS_DAYS=14;
function statDayLabel(d){ var x=new Date(d+'T00:00:00'); return DOW[x.getDay()]+' '+x.getDate(); }
function detailedStatsHtml(){
  if(!state.settings.detailedStats) return '';
  var m=RPG.metricsByDay(state,STATS_DAYS), coins=sysOn('rewards'), today=RPG.todayKey();
  var cols=[['xp','XP','XP'],['earned','+💰','Coins earned'],['spent','−💰','Coins spent'],['quests','⚔️','Quests cleared'],['habits','🌱','Habits ticked'],['focus','⏳','Focus']]
    .filter(function(c){ return coins || (c[0]!=='earned' && c[0]!=='spent'); });
  var tot={};
  function cell(k,v){ return v?'<td>'+(k==='focus'?fmtHmShort(v):v)+'</td>':'<td class="z">·</td>'; }
  var rows=m.days.slice().reverse().map(function(d){
    var p=m.per[d];
    return '<tr'+(d===today?' class="today"':'')+'><th scope="row">'+(d===today?'Today':statDayLabel(d))+'</th>'+
      cols.map(function(c){ tot[c[0]]=(tot[c[0]]||0)+(p[c[0]]||0); return cell(c[0],p[c[0]]); }).join('')+'</tr>';
  }).join('');
  var c=state.counters||{}, best=Math.max(state.hero.bestStreak||0,state.hero.streak||0);
  function tile(v,k){ return '<div class="stat"><div class="v">'+v+'</div><div class="k">'+k+'</div></div>'; }
  return '<div class="panel daybyday"><h3>Day by day</h3>'+
      '<div class="dtwrap"><table class="daytable"><thead><tr><th scope="col"><span class="sr-only">Day</span></th>'+
        cols.map(function(col){ return '<th scope="col" title="'+col[2]+'"><span aria-hidden="true">'+col[1]+'</span><span class="sr-only">'+col[2]+'</span></th>'; }).join('')+'</tr></thead>'+
      '<tbody>'+rows+'</tbody>'+
      '<tfoot><tr><th scope="row">'+STATS_DAYS+' days</th>'+cols.map(function(col){ return cell(col[0],tot[col[0]]||0); }).join('')+'</tr></tfoot></table></div></div>'+
    '<div class="panel alltime"><h3>All time</h3><div class="statgrid">'+
      tile(c.quests||0,'quests cleared')+
      tile(fmtHmShort(c.focusMin||0),'of focus')+
      tile(best,'best streak')+
      tile(c.daysWon||0,'days won')+
      tile(c.chests||0,'chests opened')+
      (sysOn('boss')?tile(c.bosses||0,'bosses slain'):'')+
      (coins?tile(c.purchases||0,'rewards bought'):'')+   // the same name as the week tile on Last 7 days
      (c.ascensions?tile(c.ascensions,'ascensions'):'')+
    '</div></div>';
}
/* Focus time per project (RPG.focusByProject), worked out once per redraw:
   render() clears it, the first card or panel that asks fills it. */
var projFocusMemo=null;
function projFocus(){ return projFocusMemo||(projFocusMemo=RPG.focusByProject(state)); }
/* The focus line on a main quest card: this week and this month, then the
   all-time total only when it adds something (time from before this month).
   Older saves have all-time minutes but no tagged log lines, so they get the
   all-time figure alone. */
function goalFocusHtml(g){
  var r=projFocus().goals[g.id]||{week:0,month:0}, all=g.focusMin||0, line=projFocusLine('goal',g.id);
  if(!line && !all) return '';
  if(!line) return '<div class="gfocus">⏳ '+fmtHm(all)+' invested in all</div>';
  return '<div class="gfocus">⏳ '+line+(all>r.month?' · '+fmtHm(all)+' in all':'')+'</div>';
}
/* "1h 10m this week · 3h this month" for a main quest or folder, '' if none */
function projFocusLine(kind,id){
  var r=projFocus()[kind==='folder'?'folders':'goals'][id];
  if(!r||(!r.week&&!r.month)) return '';
  return fmtHm(r.week)+' this week · '+fmtHm(r.month)+' this month';
}
function render(){
  document.body.classList.remove('firstrun');
  projFocusMemo=null;
  if(RPG.dailyReset(state) && seenDay){ toast('🌅 <span class="p">New day: dailies are fresh</span>'); }
  seenDay = state.lastSeenDay;
  persist();
  applyLegend();
  /* Park #skillsRow back in the shell BEFORE the view is rebuilt. On Progress
     it lives inside #view (see below), and the view render replaces #view's
     innerHTML wholesale, which would destroy the element for good. Moving it
     home first costs nothing and there is no paint in between, so the user
     never sees it flicker. */
  var wrapEl=$('#wrap'), skillsEl=$('#skillsRow'), tabsEl=$('#tabs');
  if(wrapEl && skillsEl && tabsEl && skillsEl.parentNode!==wrapEl) wrapEl.insertBefore(skillsEl, tabsEl);
  renderHUD(); renderSkills(); renderTabs();
  /* Life areas belong to Progress. renderSkills() keeps filling #skillsRow on
     every render so it is ready the instant the class flips; this class is the
     only thing that shows it. Remove it and six cards land back on top of
     Today, which is the first screen the revamp was trying to clear. */
  if(wrapEl) wrapEl.classList.toggle('show-skills', tab==='stats');
  ({today:renderToday,quests:renderQuests,habits:renderHabits,focus:renderFocus,market:renderMarket,journal:renderJournal,stats:renderStats}[tab])();
  /* On Progress the life areas become content, not chrome. Left in the shell
     they sit between the header and the tab bar and push the bar down the
     screen, which on a phone is the one row that must not move. renderStats()
     leaves an empty #skillsSlot inside its Life areas panel and the element
     takes that spot, so the screen order is decided in one place (there). No
     slot means the row goes to the end rather than nowhere. renderSkills()
     writes into the element by id, so it keeps working wherever it lands. */
  if(tab==='stats' && skillsEl){
    var viewEl=$('#view'), slot=viewEl?viewEl.querySelector('#skillsSlot'):null;
    if(slot) slot.parentNode.replaceChild(skillsEl, slot);
    else if(viewEl) viewEl.appendChild(skillsEl);
  }
  if(typeof mascotMoodSync==='function') mascotMoodSync();
  if(typeof syncMusicPlayer==='function') syncMusicPlayer();
  if(typeof syncFocusPill==='function') syncFocusPill();
  // Satisfying cascade only when the tab actually changes; in-tab updates stay calm (no flicker).
  var vw=$('#view');
  if(vw && navAnim){ vw.classList.add('view-nav'); clearTimeout(navTimer); navTimer=setTimeout(function(){ vw.classList.remove('view-nav'); }, 520); }
  navAnim=false;
}

function afterAction(){
  if(state.hero.downed && state.hero.hp>=RPG.maxHpOf(state)){ maybeRise(); }
  var titleWas=state.hero.title;
  var fresh=RPG.checkAchievements(state);
  if(fresh.length){ persist(); renderTabs(); announceAchievements(fresh, titleWas); }
  gmAfter();   // was the day just won, did a system just open? (see "Sage as game master (UI)")
}

/* ---------- action handlers ---------- */
/* ---------- the in-app question (replaces the browser's confirm()) ----------
   askConfirm({ icon, title, body, ok, cancel, danger, onOk }) opens a small
   dialog in the app's own look (.modal .box), above everything else, the
   Settings sheet included, so cancelling leaves the sheet under it exactly
   as it was. onOk runs on the confirm button; Cancel, Esc or a tap outside
   only close it. A danger question (deleting, resetting) draws its button
   in red and puts the keyboard on Cancel first, so a stray Enter never
   destroys anything. title and body are HTML the caller builds: escape
   anything a user typed (names, titles) with esc() before passing it in. */
var askOkFn=null, askBackFocus=null;
function askOpen(){ var el=document.getElementById('ask'); return !!(el && el.classList.contains('show')); }
function askConfirm(o){
  var el=document.getElementById('ask');
  if(!el){ el=document.createElement('div'); el.id='ask'; document.body.appendChild(el); }
  askOkFn=o.onOk||null; askBackFocus=document.activeElement;
  el.className='modal show ask';
  el.setAttribute('role','alertdialog'); el.setAttribute('aria-modal','true');
  el.setAttribute('aria-labelledby','askT');
  if(o.body) el.setAttribute('aria-describedby','askB'); else el.removeAttribute('aria-describedby');
  el.innerHTML='<div class="box askbox">'+
    (o.icon?'<div class="askic" aria-hidden="true">'+o.icon+'</div>':'')+
    '<h2 id="askT">'+o.title+'</h2>'+
    (o.body?'<p id="askB">'+o.body+'</p>':'')+
    '<div class="setrow"><button type="button" class="btn" id="askNo" onclick="askClose()">'+(o.cancel||'Cancel')+'</button>'+
    '<button type="button" class="btn '+(o.danger?'danger':'go')+'" id="askYes" onclick="askYes()">'+o.ok+'</button></div></div>';
  el.onclick=function(e){ if(e.target===el) askClose(); };
  var first=document.getElementById(o.danger?'askNo':'askYes');
  if(first) try{ first.focus(); }catch(e){}
}
function askYes(){ var fn=askOkFn; askClose(); if(fn) fn(); }
function askClose(){
  var el=document.getElementById('ask');
  if(el){ el.className='modal ask'; el.innerHTML=''; el.onclick=null; }
  askOkFn=null;
  var back=askBackFocus; askBackFocus=null;
  if(back && back.focus && document.body.contains(back)) try{ back.focus(); }catch(e){}
}
/* While the question is up it owns the keyboard: Esc cancels, Tab stays on
   its two buttons, and no app shortcut (Focus keys, the Esc that closes a
   sheet) reaches the page under it. Enter and Space still press the button
   that has focus, which is the browser's own job. */
document.addEventListener('keydown', function(e){
  if(!askOpen()) return;
  if(e.key==='Escape'){ e.preventDefault(); e.stopImmediatePropagation(); askClose(); return; }
  if(e.key==='Tab'){
    var no=document.getElementById('askNo'), yes=document.getElementById('askYes');
    if(no && yes){ e.preventDefault(); (document.activeElement===no?yes:no).focus(); }
  }
  e.stopImmediatePropagation();
}, true);

/* ---------- undo (replaces scary confirm() on destructive taps) ---------- */
var undoSnap=null;
function withUndo(label, fn){
  undoSnap=JSON.stringify(state);
  fn(); persist(); render();
  var t=document.createElement('div'); t.className='toast undo';
  t.innerHTML='<span>'+label+'</span><button onclick="doUndo(this)">↩ Undo</button>';
  $('#toasts').appendChild(t);
  setTimeout(function(){ t.remove(); },6000);
}
function doUndo(btn){
  if(!undoSnap) return;
  state=RPG.migrate(JSON.parse(undoSnap)); undoSnap=null;
  persist(); applyTheme(); render();
  if(btn&&btn.parentElement) btn.parentElement.remove();
  toast('<span class="p">↩ Restored</span>');
}

/* A tick tapped by mistake can be taken back: the toast the clear shows
   gets an Undo button, which restores the save from just before the tap
   (the same snapshot undo that deleting and slipping use). */
function offerUndo(snap){
  var box=$('#toasts'), last=box&&box.lastElementChild;
  if(!last || last.querySelector('.undobtn')) return;
  undoSnap=snap;
  last.classList.add('undo');
  var b=document.createElement('button'); b.type='button'; b.className='undobtn'; b.textContent='↩ Undo';
  b.onclick=function(){ doUndo(b); };
  last.appendChild(b);
}
function doQuest(id){
  var wasFirst=(state.counters.quests||0)===0, snap=JSON.stringify(state);
  var q0=state.quests.find(function(x){return x.id===id;});
  var r=A.completeQuest(state,id); persist(); render(); fx(r);
  if(r&&r.xp>0) track('quest_completed',{xp:r.xp,difficulty:q0&&q0.diff||null,daily:!!(q0&&q0.recurring),step:!!(q0&&q0.main),first_ever:wasFirst}); if(r&&r.xp>0){ popCheck(); comboHit(); offerUndo(snap); } afterAction();
  if(wasFirst && r && state.counters.quests===1 && !state.firstQuestCelebrated){
    state.firstQuestCelebrated=true; persist();
    /* It used to be dropped when anything else opened first (a won day, a
       level). It now waits in the ceremony queue and shows after the rest.
       The short delay lets the completion burst play first. */
    setTimeout(function(){ cerQueue.push(firstQuestScreen); cerPump(); }, 650);
  }
}
function firstQuestScreen(){
  SND.ach(); if(!reduceMotion()) confetti();
  ceremony({
    badge:cerBadge('🎉'),
    kicker:'FIRST QUEST DONE',
    title:'That is the whole game',
    rows:[
      sysOn('rewards')
        ? cerRow('✨','You earned XP and coins','XP fills your bar and levels you up. Coins buy real rewards in the Market.')
        : cerRow('✨','You earned XP','Fill the bar to level up. Each of the next levels opens a new part of the game.'),
      cerRow('🎁','Clear every daily','All of a day’s dailies done opens the chest.'),
      cerRow('🔥','Come back tomorrow','A daily streak multiplies all your XP, up to 1.5 times.')],
    primary:{label:'Let’s go <span id="fqCd">3</span>',act:'closeOverlay()',attrs:'id="fqGo" disabled style="opacity:.5"'}
  });
  /* 3-second unlock so the explanation actually gets read */
  var left=3;
  var iv=setInterval(function(){
    left--;
    var cd=$('#fqCd'), btn=$('#fqGo');
    if(!btn){ clearInterval(iv); return; }
    if(left<=0){ clearInterval(iv); btn.disabled=false; btn.style.opacity=''; if(cd) cd.textContent=''; }
    else if(cd) cd.textContent=String(left);
  },1000);
}
function delQuest(id){
  var q=state.quests.find(function(x){return x.id===id;});
  withUndo('🗑 Quest deleted'+(q?': '+esc(q.title):''), function(){ A.deleteQuest(state,id); });
}
function promoteQ(id){
  var g=A.promoteQuest(state,id);
  if(g){ persist(); render(); toast('⬆️ <span class="c">Promoted to MAIN QUEST</span>'); SND.ach(); }
}
/* Plain-phrase quick add. As you type "Finish the essay by friday hard" the
   difficulty, due date and repeat days fill themselves from RPG.parseTask;
   you can still change any control before adding. The phrases are stripped
   from the title on add. kind is 'q' (side quest) or 'd' (daily). */
var quickParsed={q:'',d:''};   // the exact text the parser last saw per form; add only strips phrases from that text
function quickParse(kind){
  var inp=$(kind==='q'?'#qTitle':'#dTitle'); if(!inp) return;
  var p=RPG.parseTask(inp.value, new Date()), bits=[];
  quickParsed[kind]=inp.value;
  var diffSel=$(kind==='q'?'#qDiff':'#dDiff');
  if(p.diff && diffSel){ diffSel.value=p.diff; bits.push(p.diff); }
  if(kind==='q'){ var due=$('#qDue'); if(p.due && due){ due.value=p.due; bits.push('due '+p.due); } }
  else if(p.recurring){
    pendingDays=Array.isArray(p.days)?p.days.slice():[];
    var btns=document.querySelectorAll('.daysrow .dow');
    for(var k=0;k<btns.length && k<MON_ORDER.length;k++) btns[k].classList.toggle('on', pendingDays.indexOf(MON_ORDER[k])>=0);
    bits.push(pendingDays.length?'repeats on '+pendingDays.length+' days':'every day');
  }
  var hint=$(kind==='q'?'#qHint':'#dHint');
  if(hint) hint.textContent=bits.length?('Understood: '+bits.join(', ')+(p.title&&p.title!==inp.value.trim()?' (title: '+p.title+')':'')):'';
}
function addQuest(){
  var raw=$('#qTitle').value.trim(); if(!raw) return;
  var t=(quickParsed.q.trim()===raw)?(RPG.parseTask(raw, new Date()).title||raw):raw; quickParsed.q='';
  A.addQuest(state,{title:t,diff:$('#qDiff').value,skillId:$('#qSkill').value||null,
    due:$('#qDue').value||null,recurring:false,days:null,main:null,folder:folderPicked('qFolder')});
  persist(); render(); track('quest_added',{kind:'side'});
}
function addDaily(){
  var raw=$('#dTitle').value.trim(); if(!raw) return;
  var t=(quickParsed.d.trim()===raw)?(RPG.parseTask(raw, new Date()).title||raw):raw; quickParsed.d='';
  A.addQuest(state,{title:t,diff:$('#dDiff').value,skillId:$('#dSkill').value||null,
    due:null,recurring:true,days:pendingDays.slice(),main:null,folder:folderPicked('dFolder')});
  pendingDays=[];
  persist(); render(); track('quest_added',{kind:'daily'});
}
function addStep(goalId){
  var el=$('#step_'+goalId), t=el?el.value.trim():''; if(!t) return;
  var dueEl=$('#stepdue_'+goalId);
  var phEl=$('#stepph_'+goalId);
  A.addQuest(state,{title:t,diff:$('#stepd_'+goalId).value,due:(dueEl&&dueEl.value)||null,main:goalId,phase:phEl?phEl.value:''});
  persist(); render(); track('quest_added',{kind:'step'});
}
function addGoal(){ var t=$('#gTitle').value.trim(); if(!t) return;
  A.addGoal(state,{title:t,note:'',due:($('#gDue')||{}).value||null,folder:folderPicked('gFolder')}); persist(); render(); track('main_quest_added'); }
function doGoal(id){
  var p=A.goalProgress(state,id);
  function finish(){ var r=A.completeGoal(state,id); persist(); render(); if(r){ confetti(); fx(r); track('main_quest_completed',{steps_done:p.done,steps_total:p.total}); } afterAction(); }
  if(p.total>0 && p.done<p.total){
    askConfirm({ icon:'🏆', title:'Complete the main quest?', body:'Its steps are at <b>'+p.done+'/'+p.total+'</b>. You can finish it anyway.', ok:'Complete it', cancel:'Not yet', onOk:finish });
    return;
  }
  finish();
}
function delGoal(id){
  var g=state.goals.find(function(x){return x.id===id;});
  withUndo('🗑 Main quest deleted'+(g?': '+esc(g.title):'')+' (steps kept as side quests)', function(){ A.deleteGoal(state,id); });
}
function doHabit(id){
  var snap=JSON.stringify(state);
  var r=A.doHabit(state,id); persist(); render(); fx(r); if(r&&r.xp>0){ popCheck(); comboHit(); offerUndo(snap); track('habit_done',{all_kept_today:!!r.allHabits}); }
  if(r&&r.allHabits){ confetti(); toast('🌟 <span class="c">Every habit kept today: +'+r.bonusCoins+' bonus 💰</span>'); }
  afterAction();
}
function slip(id){
  undoSnap=JSON.stringify(state); // misclicks happen - honesty still wins
  var r=A.slipHabit(state,id); persist(); render(); fx(r); afterAction(); track('habit_slipped');
  var t=document.createElement('div'); t.className='toast undo';
  t.innerHTML='<span>👾 Slip logged</span><button onclick="doUndo(this)">↩ Misclick? Undo</button>';
  $('#toasts').appendChild(t);
  setTimeout(function(){ t.remove(); },6000);
}
function addHabit(type){
  var el=$(type==='good'?'#hgTitle':'#hbTitle'), t=el.value.trim(); if(!t) return;
  A.addHabit(state,{title:t,type:type,skillId:type==='good'?($('#hgSkill').value||null):null,
    target:type==='good'?Number(($('#hgTarget')||{}).value||7):7});
  persist(); render(); track('habit_added',{type:type==='good'?'good':'bad'});
}
function delHabit(id){
  var h=state.habits.find(function(x){return x.id===id;});
  withUndo('🗑 '+(h&&h.type==='bad'?'Monster':'Habit')+' deleted'+(h?': '+esc(h.title):''), function(){ A.deleteHabit(state,id); });
}
function buy(id){
  var r=A.buy(state,id);
  if(r&&r.fail==='coins'){ toast('<span class="h">Not enough coins. Go earn them</span>','dmg'); return; }
  if(r&&r.fail==='shield'){ toast('<span class="h">You already carry a Streak Shield</span>','dmg'); return; }
  if(r&&r.fail==='limit'){ toast('<span class="h">Daily cap reached. Come back tomorrow</span>','dmg'); return; }
  if(r&&!r.fail) track('reward_bought',{shield:!!r.shield});
  if(r&&r.shield){ persist(); render(); toast('🛡 <span class="c">Streak Shield equipped: one missed day is covered</span>'); SND.buy(); afterAction(); return; }
  persist(); render(); fx(r); afterAction();
}
/* tabId comes from which of the three add forms was submitted (Rewards now
   shows all three - market/hotel/black - on one page, so there is no single
   ambient "current tab" left to read). #sTitle/#sPrice/#sLimit are suffixed
   per section for that reason; #sHp and #sDmg stay bare since only one
   section (Rest, Guilty pleasures) ever has one on the page. */
function addShop(tabId){
  if(tabId==='market') return addRewardUI();
  var t=$('#sTitle-'+tabId).value.trim(), p=Number($('#sPrice-'+tabId).value); if(!t||!p) return;
  var hp=tabId==='hotel'?Number(($('#sHp')||{}).value||0):0;
  var dmg=tabId==='black'?Number(($('#sDmg')||{}).value||0):0;
  var limEl=$('#sLimit-'+tabId), lim=limEl&&limEl.value!==''?Number(limEl.value):undefined;
  A.addShopItem(state,{title:t,price:p,tab:tabId,hp:hp,dmg:dmg,limit:lim}); persist(); render();
}
/* Your rewards: the size's price and cap, or the exact ones from the fold */
function addRewardUI(){
  var tEl=$('#sTitle-market'), t=tEl?tEl.value.trim():'';
  if(!t){ if(tEl) tEl.focus(); return; }
  var pEl=$('#sPrice-market'), lEl=$('#sLimit-market');
  var exact=pEl&&pEl.value!==''?Math.round(Number(pEl.value)):0;
  var tt=RPG.treatTiers(state), tier=rewardTier&&tt.tiers.find(function(x){return x.id===rewardTier;});
  if(!(exact>0) && !tier){ var h=$('#tierHint'); if(h) h.innerHTML=tierHintText(tt,true); return; }
  var lim=lEl&&lEl.value!==''?Number(lEl.value):(exact>0?undefined:tier.limit);
  A.addShopItem(state,{title:t,price:exact>0?exact:tier.price,tab:'market',limit:lim,icon:rewardIconPick});
  rewardTier=null; rewardIconPick='';
  persist(); render();
}
function delShop(id){
  var it=state.shop.find(function(x){return x.id===id;});
  withUndo('🗑 Reward removed'+(it?': '+esc(it.title):''), function(){ A.deleteShopItem(state,id); });
}
function claimChest(){ var r=A.claimChest(state); persist(); render(); if(r){ track('chest_claimed'); chestAnim(r); flyCoins(r.coins); } afterAction(); }
/* the claim itself is instant (state-wise); this is just the shake-then-reveal */
function chestAnim(r){
  if(reduceMotion()){ chestScreen(r); return; }
  var o=$('#overlay'); o.className='show'; var mySeq=(o.dataset.seq=++overlaySeq);
  o.innerHTML='<div class="levelbox cer"><div class="cer-rays" aria-hidden="true"></div><div class="chestshake" aria-hidden="true">🎁</div>'+
    '<div class="cer-kicker">DAILY CHEST</div><div class="sub cer-sub">The chest rattles…</div></div>';
  /* only reveal if THIS rattle is still the overlay showing - a different
     overlay opening in the meantime (achievement, level-up, first-quest...)
     must never get overwritten by a stale reveal firing 1.7s late */
  setTimeout(function(){ var live=$('#overlay'); if(live.classList.contains('show') && live.dataset.seq===String(mySeq)) chestScreen(r); },1700);
}
function saveJournal(){
  var mood=pendingMood||((state.journal[RPG.todayKey()]||{}).mood);
  if(!mood){ toast('<span class="h">Pick a mood first</span>','dmg'); return; }
  var r=A.logJournal(state,mood,$('#jNote').value); pendingMood=null; pendingNote=null; persist(); render(); fx(r); afterAction();
}
function saveSleep(){
  var sl=state.sleep[RPG.todayKey()];
  var q=pendingQuality!=null?pendingQuality:((sl||{}).quality||3);
  var r=A.logSleep(state,$('#slHours').value,q); pendingHours=null; pendingQuality=null; persist(); render(); fx(r); afterAction(); }
function addSkillPrompt(){
  if(state.skills.length>=RPG.MAX_SKILLS){ toast('<span class="h">Life-area limit reached ('+RPG.MAX_SKILLS+'). Remove one first</span>','dmg'); return; }
  openSkillModal();
}
/* curated emoji grid so creating an area never needs a copy-paste trip */
/* one tile per drawing (a test checks): 🏀 and 🍳 stay out because they draw
   the same ball and bowl as ⚽ and 🥗. 🏊 🚴 🧗 🎹 have their own drawings
   now (swim, bike, climb, piano in art.js). Saves using 🏀 or 🍳 still draw. */
var SKILL_EMOJIS=['🧠','💪','📚','💼','🤝','💎','🎨','🎸','🎹','🎬','📷','✍️','💻','🔬','📈','🛠️','🎯','⚽','🏃','🏊','🚴','🧗','🧘','⛰️','🥗','🌱','🌍','✈️','🚗','🏠','🐶','♟️','🗣️','🇫🇷','🇪🇸','🇩🇪','🇮🇹','🇯🇵','🇰🇷'];
var skIconSel=null;
function skPickEmoji(btn,e){
  skIconSel=e;
  var all=document.querySelectorAll('#skEmojiGrid button');
  for(var i=0;i<all.length;i++) all[i].className=all[i]===btn?'on':'';
}
function openSkillModal(){
  skIconSel=null;
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2>✨ NEW LIFE AREA</h2>'+
    '<div class="flabel">Name</div><input id="skName" maxlength="20" placeholder="e.g. French, Driving, Music">'+
    /* every entry here has a pixel drawing in art.js (EMOJI). The value
       saved is still the emoji, so older app versions and friends' devices
       keep showing something sensible; the swap draws it here. There is no
       free-text field any more: a typed emoji would have no drawing. */
    '<div class="flabel">Pick an icon</div><div class="avpick" id="skEmojiGrid">'+SKILL_EMOJIS.map(function(e){
      return '<button type="button" onclick="skPickEmoji(this,\''+e+'\')">'+e+'</button>';}).join('')+'</div>'+
    '<div class="setrow" style="margin-top:12px"><button class="btn go" onclick="saveSkill()">Create</button>'+
    '<button class="btn" onclick="closeModal()">Cancel</button></div></div>';
  $('#skName').focus();
}
function saveSkill(){
  var n=$('#skName').value.trim(); if(!n){ toast('<span class="h">Give it a name</span>','dmg'); return; }
  var ic=skIconSel||'✨';
  var s=A.addSkill(state,n,ic);
  if(!s){ toast('<span class="h">Life-area limit reached ('+RPG.MAX_SKILLS+')</span>','dmg'); return; }
  persist(); closeModal(); render();
}
function delSkill(id){
  var sk=state.skills.find(function(k){return k.id===id;});
  var n=state.quests.filter(function(q){return q.skillId===id;}).length + state.habits.filter(function(h){return h.skillId===id;}).length;
  askConfirm({ title:'Delete '+(sk?esc(sk.icon+' '+sk.name):'this life area')+'?',
    body:(n>0?n+' quest'+(n===1?'':'s')+'/habit'+(n===1?'':'s')+' will keep working but lose this tag (and its mastery bonus). ':'')+'This can’t be undone.',
    ok:'Delete', danger:true, onOk:function(){
      A.deleteSkill(state,id); persist(); render(); toast('🗑 <span class="c">Life area removed</span>');
    }});
}
function exportICS(){
  var ics=RPG.buildICS(state);
  if(!ics){ toast('<span class="h">No quests with due dates to export</span>','dmg'); return; }
  var blob=new Blob([ics],{type:'text/calendar'});
  var a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='scalemylife-quests.ics'; a.click();
  toast('<span class="p">📅 Calendar file downloaded. Open it to import</span>');
}

/* ---------- character customization ----------
   Heroes are pixel portraits drawn in art.js (PX.hero). The save stores a
   short token ('@knight'), which fits the 8-character avatar column, so it
   syncs and shows on friends' devices too. `emoji` is only the plain-text
   stand-in for places a drawing cannot go (a notification, the share card's
   alt text). Renaming a token breaks every save that wears it: add new heroes,
   never rename old ones. */
var SVG_AVATARS={
  '@knight':{name:'Knight',emoji:'🛡️'},   '@mage':{name:'Mage',emoji:'🧙'},
  '@rogue':{name:'Rogue',emoji:'🥷'},     '@ranger':{name:'Ranger',emoji:'🏹'},
  '@paladin':{name:'Paladin',emoji:'✨'}, '@witch':{name:'Witch',emoji:'🪄'},
  '@monk':{name:'Monk',emoji:'🧘'},       '@bard':{name:'Bard',emoji:'🎸'},
  '@samurai':{name:'Samurai',emoji:'🥋'}, '@viking':{name:'Viking',emoji:'🪓'},
  '@druid':{name:'Druid',emoji:'🌿'},     '@pirate':{name:'Pirate',emoji:'🏴‍☠️'},
  '@valkyr':{name:'Valkyrie',emoji:'🕊️'}, '@alchem':{name:'Alchemist',emoji:'🧪'},
  '@robot':{name:'Automaton',emoji:'🤖'}, '@kitsune':{name:'Kitsune',emoji:'🦊'}
};
/* Saves from before the pixel heroes may still wear an emoji avatar ('🥷').
   Those are drawn as the closest hero, so nobody wakes up to a broken face.
   Anything not listed here gets a free hero picked from the emoji itself,
   which keeps it the same on every device. The save is never rewritten. */
var LEGACY_AV={'🧙':'@mage','🥷':'@rogue','🤺':'@knight','🛡️':'@knight','🛡':'@knight','⚔️':'@knight',
  '🏹':'@ranger','🧝':'@ranger','🧘':'@monk','🎸':'@bard','🤖':'@robot','🦊':'@kitsune','🪓':'@viking',
  '🧪':'@alchem','🧑‍🔬':'@alchem','🪄':'@witch','🧚':'@witch','🌿':'@druid','🏴‍☠️':'@pirate',
  '🕊️':'@valkyr','🦅':'@valkyr','🥋':'@samurai','✨':'@paladin','👑':'@paladin'};
var FREE_HEROES=['@knight','@mage','@rogue','@ranger','@monk','@bard'];
function legacyHero(av){
  var s=String(av||'');
  if(LEGACY_AV[s]) return LEGACY_AV[s];
  var n=0; for(var i=0;i<s.length;i++) n=(n*31+s.charCodeAt(i))%9973;
  return FREE_HEROES[n%FREE_HEROES.length];
}
/* "design your own" heroes from the old builder: 5 layers encoded as a
   sync-safe token like #03214. No new ones can be made, but saves that wear
   one still draw it (PX.customHero in art.js). */
function isCustomAv(av){ return /^#[0-9a-z]{5}$/i.test(String(av||'')); }
function customDigits(t){ return String(t).toLowerCase().slice(1).split('').map(function(c){ return parseInt(c,36)||0; }); }
/* avatar -> safe HTML. Always a drawing: a hero token, a custom design, or a
   legacy emoji shown as its closest hero. Nothing typed by a user reaches the
   page from here, so there is nothing to escape. */
function avHtml(av){
  if(!window.PX) return esc(avPlain(av));
  if(SVG_AVATARS[av]) return '<span class="svgav">'+PX.hero(String(av).slice(1))+'</span>';
  if(isCustomAv(av)) return '<span class="svgav">'+PX.customHero(customDigits(av))+'</span>';
  var ic=legacyIcon(av);
  if(ic) return '<span class="svgav">'+PX.icon(ic,'i')+'</span>';
  return '<span class="svgav">'+PX.hero(legacyHero(av).slice(1))+'</span>';
}
/* An old emoji avatar that art.js has a picture for (🐲 and 🐉 are the
   dragon) draws as that picture. Before this, both dragons were drawn as the
   Samurai, so the leaderboard showed one face for players who never chose
   it. Emoji listed in LEGACY_AV still become their hero; anything else with
   no picture falls back to a free hero (legacyHero). */
function legacyIcon(av){
  var s=String(av||'');
  if(!window.PX || !PX.forEmoji || LEGACY_AV[s] || SVG_AVATARS[s] || isCustomAv(s)) return null;
  return PX.forEmoji(s);
}
function avPlain(av){ var d=SVG_AVATARS[av]; if(d) return d.emoji; if(isCustomAv(av)) return '🧑'; return av||'🧙'; }  // canvas + notifications

/* There is no design-your-own builder any more: heroes are earned by
   levelling up, which is what makes the rarer ones worth having. A hero
   someone designed before (a "#xxxxx" token) still draws (avHtml) and stays
   wearable, it just cannot be made or edited. */
var pickedAv=null;
/* avatar picker: every hero in the order they open (the free ones first,
   then by level), each card framed in its rarity colour. A locked hero is
   shown greyed with the level that opens it: something to climb to. A hero
   designed with the old builder is offered as well while it is worn. */
var RARITY={common:'Common',rare:'Rare',epic:'Epic',legendary:'Legendary'};
function heroTier(k){ return window.PX?PX.tier(String(k).slice(1)):'common'; }
function avPickerHtml(from){
  var keys=Object.keys(SVG_AVATARS).sort(function(a,b){ return skinNeed(a)-skinNeed(b); });
  return '<div class="avpick svgrow">'+keys.map(function(k){
      var t=heroTier(k), name=SVG_AVATARS[k].name, tag=t==='common'?'':' · '+RARITY[t];
      if(skinLocked(k)) return '<button type="button" data-k="'+k+'" class="locked t-'+t+'" disabled title="'+name+tag+', opens at level '+skinNeed(k)+'" aria-label="'+name+tag+', opens at level '+skinNeed(k)+'">'+avHtml(k)+'<span class="lk">Lv '+skinNeed(k)+'</span></button>';
      return '<button type="button" data-k="'+k+'" class="t-'+t+(pickedAv===k?' on':'')+'" title="'+name+tag+'" aria-label="'+name+tag+'" onclick="pickedAv=\''+k+'\';'+from+'()">'+avHtml(k)+'</button>';
    }).join('')+
    /* the token is checked by isCustomAv (# and five letters or digits), so it
       is safe inside the onclick */
    (function(){ var own=isCustomAv(pickedAv)?pickedAv:(state&&isCustomAv(state.hero.avatar)?state.hero.avatar:null);
      return own?'<button type="button" class="'+(pickedAv===own?'on':'')+'" title="Your design" aria-label="Your design" onclick="pickedAv=\''+own+'\';'+from+'()">'+avHtml(own)+'</button>':''; })()+'</div>'+
    '<div class="avlegend"><span class="t-rare">Rare</span><span class="t-epic">Epic</span><span class="t-legendary">Legendary</span></div>';
}
/* The top of the Hero sheet, and since Revamp 8 the hero card on Progress too.
   This is where everything the compact header stopped showing now lives: the
   worn title (and the picker behind it), the level in pixel type, the rank
   chip, XP to the next level, how far the next rank is, HP with the defeat
   explainer, and what today has paid so far. If you ever want one of these
   back in the header, weigh it against the first card on Today being visible
   without scrolling on a phone.
   `where` is 'sheet' (the default, inside openCharacter) or 'card' (Progress).
   The only difference is the Customize button: the sheet IS the customize
   screen, so there it would just reopen itself. */
function heroSheetTop(where){
  var card=where==='card';
  var h=state.hero, r=RPG.rankFor(h.level), nr=RPG.nextRank(h.level), maxHp=RPG.maxHpOf(state);
  var col=RANK_COLORS[r.code]||'var(--gold)';
  var need=RPG.xpForLevel(h.level), left=Math.max(0,need-h.xp);
  var asc=(h.ascension||0)>0?' · Season '+h.ascension:'';
  /* The Progress card ('card') sits right under the hero banner, which already
     shows the avatar, name, title, level, rank and XP bar. So the card skips
     all of that and leads with what is next: XP to the next level, the next
     rank, HP. The Hero sheet (openCharacter) gets only the identity block
     below. */
  if(card) return '<div class="herotop card">'+
    '<div class="nextlv"><span class="nlv"><b>'+left+'</b> XP to Lv.'+(h.level+1)+'</span>'+
    (nr
      ?'<button class="btn ghost small ranknext" aria-label="Next rank '+nr.code+' at level '+nr.min+'. See all ranks" onclick="openRanks()">▲ Rank '+nr.code+' at Lv.'+nr.min+' '+svgIcon('chevron-right','sm')+'</button>'
      :'<button class="btn ghost small ranknext" aria-label="Max rank reached. Ascend into a new season" onclick="openAscend()">✦ Max rank. Ascend into a new season '+svgIcon('chevron-right','sm')+'</button>')+
    '</div>'+
    /* one quiet row under the lead line: HP with its explainer, and
       Customize, as text links rather than three boxed buttons */
    '<div class="hpline">'+(sysOn('stakes')?'<span class="hpv">❤️ HP '+h.hp+' / '+maxHp+'</span>'+
      '<button class="linkbtn" onclick="openDefeatInfo()">What happens at zero HP?</button>':'')+
      '<button class="linkbtn" onclick="openCharacter()" title="Name, avatar, theme">'+svgIcon('pencil','sm')+' Customize</button>'+
    '</div>'+
    /* no "today +XP · coins · focus" line any more: the week rings, the focus
       line on Today and Today's focus already say it */
    '</div>';
  /* The Hero sheet is for who you are: the banner previews the avatar, frame
     and name being picked (charAvHtml, #charName), and nothing is saved until
     Save. XP, the next rank, HP and today's totals live on the Progress card
     ('card' above) and the header, so the sheet no longer repeats them. */
  return '<div class="herotop sheet">'+
    '<div class="heroid"><span id="charAv">'+charAvHtml()+'</span>'+
      '<div class="grow"><div class="heroname" id="charName">'+esc(charName||h.name)+'</div>'+
      /* the pixel font is allowed here because the number is 14px or larger;
         the same chip as the header, so it opens the same ranks sheet */
      '<div class="herometa"><span class="lvbig">LV.'+h.level+'</span>'+
        '<span class="rank" role="button" tabindex="0" style="color:'+col+';border-color:'+col+';cursor:pointer" title="Rank '+r.code+', '+esc(r.name)+' - see all ranks & how prestige works" aria-label="Rank '+r.code+', '+esc(r.name)+'. See all ranks and how prestige works" onclick="openRanks()" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();openRanks()}">'+r.code+'</span>'+
        '<span class="hint">'+esc(r.name)+asc+'</span></div>'+
      /* titles are earned, not picked (RPG.bestTitle): no button here */
      (h.title
        ?'<div><span class="herotitle" title="Earned title: your best achievement. It changes by itself as you earn better ones.">✦ '+esc(h.title)+' ✦</span></div>'
        :'<div><span class="herotitle empty">Your first achievement earns you a title</span></div>')+
      '</div></div>'+
    '<div class="charstate" id="charState" aria-live="polite">'+charStateTxt()+'</div>'+
    '</div>';
}
/* ---------- the Character sheet's picks ----------
   pickedAv (shared with onboarding) and charFrame hold the avatar and frame
   being tried; charName the typed name. openCharacter() starts them from the
   saved hero; openCharacter(true) is a redraw that keeps them (a theme tap).
   Save writes all three; Cancel, Esc or a tap outside drops them. */
var charFrame='', charName='';
function charAvHtml(){
  var h=state.hero, fr=charFrame?RPG.frameById(charFrame):null;
  return avFrame({frame:fr?charFrame:null,downed:h.downed},16,
    '<div class="heroav"'+(fr?' style="border-color:'+fr.color+'"':'')+'>'+avHtml(pickedAv||h.avatar)+'</div>');
}
function charDirty(){
  var h=state.hero;
  return (pickedAv||h.avatar)!==h.avatar || (charFrame||'')!==(h.frame||'') || (charName.trim()&&charName.trim()!==h.name);
}
function charStateTxt(){ return charDirty()?'Preview. Save to keep it':''; }
/* redraw only what a pick changes, in place: the banner, the picker's
   highlight, the frame row and the preview line. Redrawing the whole sheet
   would jump it back to the top on a phone. Focus goes back to the button
   that is now picked, for keyboard users. */
function charPreviewAv(){ charPreview('av'); }
function charPreview(what){
  var a=$('#charAv'); if(a) a.innerHTML=charAvHtml();
  var n=$('#charName'); if(n) n.textContent=charName.trim()||state.hero.name;
  var st=$('#charState'); if(st) st.textContent=charStateTxt();
  if(what==='av'){ var p=$('#charPick'); if(p){ p.innerHTML=avPickerHtml('charPreviewAv'); var on=p.querySelector('button.on'); if(on&&on.focus){ try{ on.focus(); }catch(e){} } } }
  if(what==='frame'){ var f=$('#charFrames'); if(f){ f.innerHTML=frameChips(); var fo=f.querySelector('button.on'); if(fo&&fo.focus){ try{ fo.focus(); }catch(e){} } } }
}
function openCharacter(keep){
  if(!keep){ pickedAv=state.hero.avatar; charFrame=state.hero.frame||''; charName=state.hero.name; }
  else if($('#chName')) charName=$('#chName').value;   // a half-typed name survives a theme tap
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box charsheet"><h2>🧝 CHARACTER</h2>'+
    heroSheetTop()+
    '<div class="flabel">Avatar</div><div id="charPick">'+avPickerHtml('charPreviewAv')+'</div>'+
    '<div class="flabel">Name</div><input id="chName" maxlength="24" value="'+esc(charName)+'" oninput="charName=this.value;charPreview()">'+
    '<div class="flabel">Theme</div><div class="themes">'+Object.keys(THEMES).map(function(k){
      var t=THEMES[k];
      return '<button class="'+(state.settings.theme===k?'on':'')+'" title="'+t.name+'" style="background:'+t.panel+'" onclick="setTheme(\''+k+'\')"><i style="background:'+t.accent+'"></i></button>';
    }).join('')+'</div>'+
    '<div id="charFrames">'+frameChips()+'</div>'+
    boonChips()+
    (RPG.ascendReady(state)?'<div class="ascendbox"><b>♻️ Ready to ascend</b><span>You’re Lv.'+state.hero.level+' - start a new season for a permanent boon.</span><button class="btn ascend" onclick="closeModal();openAscend()">Ascend to Season '+((state.hero.ascension||0)+1)+' ▶</button></div>':'')+
    '<div class="setrow" style="margin-top:14px"><button class="btn go" onclick="saveCharacter()">Save</button>'+
    '<button class="btn" onclick="closeModal()">Cancel</button></div></div>';
}
function frameChips(){
  var owned=(state.cosmetics&&state.cosmetics.frames)||[];
  if(!owned.length) return '<div class="flabel">Avatar frame</div><div class="hint">Win glowing avatar frames as rare loot from daily chests.</div>';
  return '<div class="flabel">Avatar frame</div><div class="framepick">'+
    '<button class="'+(!charFrame?'on':'')+'" aria-pressed="'+!charFrame+'" onclick="setFrame(\'\')">none</button>'+
    owned.map(function(id){ var f=RPG.frameById(id); if(!f) return '';
      return '<button class="frsw'+(charFrame===id?' on':'')+'" aria-pressed="'+(charFrame===id)+'" style="--fc:'+f.color+';--fg:'+f.glow+'" onclick="setFrame(\''+id+'\')">'+esc(f.name)+'</button>';
    }).join('')+'</div>';
}
/* try a frame on in the banner; Save equips it (saveCharacter) */
function setFrame(id){ charFrame=id||''; charPreview('frame'); }
function boonChips(){
  var b=(state.hero.boons)||{}; var keys=Object.keys(b).filter(function(k){return b[k]>0;});
  if(!keys.length) return '';
  return '<div class="flabel">Ascension boons · Season '+(state.hero.ascension||0)+'</div><div class="boonchips">'+
    keys.map(function(k){ var bo=RPG.boonById(k); return bo?'<span class="boonchip" title="'+esc(bo.desc)+'">'+bo.icon+' '+esc(bo.name)+(b[k]>1?' ×'+b[k]:'')+'</span>':''; }).join('')+'</div>';
}
/* ---------- ascension (prestige) ---------- */
function openRanks(){
  var lvl=state.hero.level, cur=RPG.rankFor(lvl).code;
  var rows=RPG.RANKS.map(function(rk,i){
    var next=RPG.RANKS[i+1];
    var span=next?('Lv.'+rk.min+'-'+(next.min-1)):('Lv.'+rk.min+'+');
    var isCur=rk.code===cur;
    var c=RANK_COLORS[rk.code]||'var(--gold)';
    return '<div class="rankrow'+(isCur?' cur':'')+'"><span class="rk" style="color:'+c+';border-color:'+c+'">'+rk.code+'</span>'+
      '<div class="grow"><b>'+esc(rk.name)+'</b>'+(isCur?' <span class="chip muted">you are here</span>':'')+'</div>'+
      '<span class="rl">'+span+'</span></div>';
  }).join('');
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2>🎖️ RANKS & PRESTIGE</h2>'+
    '<div class="hint">Every level you gain lifts your rank. Ranks run from <b>E</b> (Novice) up to <b>SS</b> (Legend). Your rank shows on your card and the leaderboard.</div>'+
    '<div class="ranklist">'+rows+'</div>'+
    '<div class="flabel" style="margin-top:14px">♻️ Prestige (Ascension)</div>'+
    '<div class="hint">At <b>Lv.'+RPG.ASCEND_LEVEL+' (rank S)</b> you can <b>Ascend</b> into a new season: your level and rank reset to the bottom for a fresh climb, but you keep everything else - coins, quests, habits, streak, titles and cosmetics. Each ascension grants a <b>permanent boon</b> (like +8% XP forever) that stacks every season. The ✦S badge on your card shows how many times you have ascended.</div>'+
    '<div class="setrow" style="margin-top:14px"><button class="btn go" onclick="closeModal()">Got it</button></div></div>';
}
function openDefeatInfo(){
  var hard=state.settings.hardcore;
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2 style="color:var(--hp)">💀 IF YOU LOSE</h2>'+
    '<div class="hint">Slips from bad habits chip your ❤️ HP. If it hits zero you’re <b style="color:var(--hp)">Defeated</b> - but never wiped:</div>'+
    '<div class="ranklist" style="margin-top:8px">'+
      '<div class="rankrow"><span class="rk" style="color:var(--good);border-color:var(--good)">✓</span><div class="grow"><b>Progress stays.</b> No lost levels, XP or streak.</div></div>'+
      '<div class="rankrow"><span class="rk" style="color:var(--hp);border-color:var(--hp)">💰</span><div class="grow">You drop <b>'+(hard?'half':'a quarter')+' of your coins.</b></div></div>'+
      '<div class="rankrow"><span class="rk" style="color:var(--hp);border-color:var(--hp)">▼</span><div class="grow"><b>Downed:</b> half XP and no coins earned.</div></div>'+
      '<div class="rankrow"><span class="rk" style="color:var(--orange);border-color:var(--orange)">🔥</span><div class="grow"><b>Comeback:</b> heal back to full HP (sleep or the 🛏️ Hotel) and you instantly <b>Rise</b> - fully healed, a bonus, and earning normally again.</div></div>'+
    '</div>'+
    '<div class="hint" style="margin-top:8px">Once down, more slips can’t re-KO you that day. Want it harder? <b>Hardcore</b> in ⚙️ Settings.</div>'+
    '<div class="setrow" style="margin-top:14px"><button class="btn go" onclick="closeModal()">Got it</button></div></div>';
}
function openAscend(){
  if(!RPG.ascendReady(state)){ toast('<span class="h">Reach Lv.'+RPG.ASCEND_LEVEL+' (rank S) to ascend</span>','dmg'); return; }
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2>♻️ ASCEND - SEASON '+((state.hero.ascension||0)+1)+'</h2>'+
    '<div class="hint">You’re Lv.'+state.hero.level+'. Ascending resets your level and rank for a fresh climb - but you keep your coins, quests, habits, streak, titles, badges and cosmetics. In return you choose a <b>permanent boon</b> that stacks every season.</div>'+
    '<div class="boonpick">'+RPG.BOONS.map(function(bo){
      var have=(state.hero.boons&&state.hero.boons[bo.id])||0;
      return '<button onclick="doAscend(\''+bo.id+'\')"><span class="bi">'+bo.icon+'</span><b>'+esc(bo.name)+(have?' · owned ×'+have:'')+'</b><small>'+esc(bo.desc)+'</small></button>';
    }).join('')+'</div>'+
    '<div class="setrow"><button class="btn" onclick="closeModal()">Not yet</button></div></div>';
}
function doAscend(boonId){
  askConfirm({ icon:'✨', title:'Ascend now?', body:'Your level resets to 1, but you keep everything else and gain a permanent boon.', ok:'Ascend', cancel:'Not yet', onOk:function(){
    var r=RPG.ascend(state,boonId); persist(); closeModal();
    if(r){ track('ascended'); ascendScreen(r); }
    render(); afterAction();
  }});
}
function ascendScreen(r){
  SND.rankup(); confetti(true); setTimeout(function(){confetti(true);},500); shake();
  ceremony({
    badge:cerBadge('♻️'),
    kicker:'ASCENDED',
    title:'Season '+r.ascension,
    sub:'A new climb begins from level 1.',
    rows:[cerRow(r.boon.icon,'Permanent boon: '+esc(r.boon.name),esc(r.boon.desc))],
    primary:{label:'Begin',act:'closeOverlay()'}
  });
}
function setTheme(k){ state.settings.theme=k; persist(); applyTheme(); openCharacter(true); }
function saveCharacter(){
  var n=$('#chName').value.trim(); if(n) state.hero.name=n;
  state.hero.avatar=pickedAv||state.hero.avatar;
  /* only a frame this hero owns (or none) is ever equipped */
  var owned=(state.cosmetics&&state.cosmetics.frames)||[];
  state.hero.frame=(charFrame&&owned.indexOf(charFrame)>=0)?charFrame:(charFrame?state.hero.frame:'');
  pickedAv=null; charFrame=''; charName='';
  persist(); closeModal(); render();
}

/* ---------- settings ---------- */
/* ----- the on/off switch -----
   One look for every on/off setting (Sound, Reminders, Sage, the leaderboard,
   Friends, Price surge): the label on the left, a track and knob on the
   right, role="switch" with aria-checked as the state, which the CSS (.tgl
   in styles.css) reads. tglSet() flips the attribute in place, so the knob
   slides. When a choice also changes what sits around it (the nudge time
   row, the friends box, the shop's prices), tglLater() redraws after the
   slide, and only while that switch is still on screen: redraw at once and
   the slide never shows. Find the switch by id, so a toggle called with the
   sheet closed (tests do) simply does nothing on screen. */
function switchHtml(id, label, on, act, title){
  return '<button type="button" class="tgl" id="'+id+'" role="switch" aria-checked="'+(on?'true':'false')+'" onclick="'+act+'"'+(title?' title="'+esc(title)+'"':'')+'>'+
    '<span class="tgl-l">'+label+'</span><span class="tgl-t" aria-hidden="true"><span class="tgl-k"></span></span></button>';
}
function tglSet(id, on){ var el=document.getElementById(id); if(el){ el.setAttribute('aria-checked', on?'true':'false'); el.removeAttribute('aria-busy'); } }
function tglLater(id, fn){
  setTimeout(function(){
    var el=document.getElementById(id), m=$('#modal');
    if(el && (!m.contains(el) || m.classList.contains('show'))) fn();
  }, 220);
}
/* the nudge time, under Reminders while they are on */
function remHourHtml(){
  var cur=state.settings.reminderHour==null?18:state.settings.reminderHour;
  return '<div class="tglsub"><label for="remHour" title="Today’s unfinished dailies get a friendly reminder at this time">Daily nudge at</label>'+
    '<select id="remHour" onchange="setReminderHour(this.value)">'+[16,17,18,19,20,21,22].map(function(h){
      return '<option value="'+h+'"'+(cur===h?' selected':'')+'>'+(h%12||12)+':00 '+(h<12?'AM':'PM')+'</option>';
    }).join('')+'</select></div>';
}
/* ---------- Settings: one sheet in sections ----------
   Eight sections, each a small title over a card of rows (the product-design
   review): Account, Appearance, Sound and reminders, Game rules, Friends and
   leaderboard (signed in only), Help, Your save, and Start over set apart in
   red at the bottom. Your save sits just above Start over on purpose: the
   reset question points to "Export save, just above". Close is the x in the
   sticky header, never next to Reset. Rows are one language: a switch
   (switchHtml), a button row (setLink, a chevron when it opens another
   sheet), or a block holding a wider control (setBlock). Nothing folds:
   every toggle redraws the sheet through openSettings(), which would snap a
   fold shut, so the redraw keeps the scroll position and the focused control
   instead. openSettings('friends') opens it scrolled to that section. */
function setSec(id,title,inner,sub,cls){
  return '<section class="setsec'+(cls?' '+cls:'')+'" id="setsec-'+id+'" aria-labelledby="setsec-'+id+'-h">'+
    '<h3 class="sethead" id="setsec-'+id+'-h">'+title+'</h3>'+(sub?'<p class="setsub">'+sub+'</p>':'')+inner+'</section>';
}
function setCard(rows){ return '<div class="setcard">'+rows+'</div>'; }
function setLink(label,act,meta,chev,cls,title){
  return '<button type="button" class="setlink'+(cls?' '+cls:'')+'" onclick="'+act+'"'+(title?' title="'+esc(title)+'"':'')+'>'+
    '<span class="sl-l">'+label+'</span>'+(meta?'<span class="sl-m">'+meta+'</span>':'')+
    (chev?'<span class="sl-c" aria-hidden="true">'+svgIcon('chevron-right','sm')+'</span>':'')+'</button>';
}
function setBlock(inner){ return '<div class="setblock">'+inner+'</div>'; }
function openSettings(jump){
  var m=$('#modal');
  /* a redraw keeps where you were: the scroll and the control you used */
  var old=m.classList.contains('show') && m.querySelector('.setsheet');
  var keepY=old?old.scrollTop:0, keepId=(old && old.contains(document.activeElement) && document.activeElement.id)||'';
  m.className='modal show';
  var errs=clientErrors().length, th=THEMES[state.settings.theme]||THEMES.dungeon;
  m.innerHTML='<div class="box setsheet">'+
    '<div class="sethd"><h2>⚙️ SETTINGS</h2>'+
      '<button type="button" class="btn ghost setx" id="setClose" aria-label="Close" onclick="closeModal()">'+svgIcon('x')+'</button></div>'+
    accountSection()+
    setSec('look','Appearance', setCard(
      setLink('🧝 Character & theme','closeModal();openCharacter()',esc(th.name),true)+
      switchHtml('setSage','🦉 Sage, your guide',state.settings.mascot!==false,'toggleMascotSetting()')+
      switchHtml('setStats','📊 Detailed stats',!!state.settings.detailedStats,'toggleDetailedStats()')+
      '<div class="tglsub tglnote">Day-by-day numbers and all-time totals on Progress.</div>'))+
    setSec('notify','Sound and reminders', setCard(
      switchHtml('setSound','🔊 Sound',!!state.settings.sound,'toggleSound()')+
      switchHtml('setRem','🔔 Reminders',!!state.settings.reminders,'toggleReminders()')+
      /* checkReminders only runs in an open tab: say so, or reminders look broken */
      (state.settings.reminders?remHourHtml()+'<div class="tglsub tglnote">Arrives while ScaleMyLife is open.</div>':'')))+
    setSec('rules','Game rules', setCard(
      setBlock('<div class="sb-l">Game intensity</div>'+intensityControl(state.settings.intensity||'classic','setIntensity'))+
      setBlock('<div class="sb-l">🌙 Rest days</div><div class="sb-s">Your streak won’t break on these</div>'+
        '<div class="daysrow">'+MON_ORDER.map(function(i){
          var on=(state.settings.restDays||[]).indexOf(i)>=0;
          return '<button type="button" class="dow'+(on?' on':'')+'" aria-pressed="'+on+'" aria-label="'+DOW[i]+'" onclick="toggleRestDay('+i+')">'+DOW[i][0]+'</button>';
        }).join('')+'</div>')))+
    friendsSection()+
    setSec('help','Help', setCard(
      setLink('❓ How it works','tut(0)','',true)+
      setLink('🎯 Interactive tour','closeModal();startTour()','',true)+
      (errs?setLink('🩺 Diagnostics','closeModal();openDiagnostics()',errs+' error'+(errs===1?'':'s'),true):'')))+
    setSec('save','Your save', setCard(
      setLink('⬇ Export save','exportSave()','.json')+
      setLink('⬆ Import save','$(\'#importFile\').click()','.json')+
      (hasPreCloudBackup()?setLink('↩ Restore save','restorePreCloud()','before last sync',false,'','Bring back the save from just before the last cloud load'):''))+
      '<input type="file" id="importFile" accept=".json" style="display:none" onchange="importSave(this)">')+
    setSec('reset','Start over', setCard(setLink('Reset everything','resetAll()','',false,'danger')),
      'Deletes your hero and all progress. Asks twice before anything goes.','danger')+
    '<div class="legal"><a href="privacy.html" target="_blank" rel="noopener">Privacy</a><span aria-hidden="true">·</span><a href="terms.html" target="_blank" rel="noopener">Terms</a></div></div>';
  var box=m.querySelector('.setsheet'), j=jump && document.getElementById('setsec-'+jump);
  if(j && j.scrollIntoView) j.scrollIntoView({block:'start'}); else if(keepY && box) box.scrollTop=keepY;
  var kept=keepId && document.getElementById(keepId);
  if(kept) try{ kept.focus({preventScroll:true}); }catch(e){}
  if(state.settings.friends && cloudOn()) setTimeout(loadFriendList,0);
}
/* Detailed stats: Progress gains Day by day and All time (detailedStatsHtml).
   The page under the sheet is redrawn after the knob's slide. */
function toggleDetailedStats(){ state.settings.detailedStats=!state.settings.detailedStats; persist(); tglSet('setStats',state.settings.detailedStats); tglLater('setStats',render); }
function toggleSound(){ state.settings.sound=!state.settings.sound; persist(); tglSet('setSound',state.settings.sound); if(state.settings.sound) SND.earn(); }
/* Kept as a shortcut between Classic and Hardcore (older markup and a test
   call it). The real control is the Game intensity row, see setIntensity. */
function toggleHardcore(){ setIntensity(state.settings.hardcore?'classic':'hardcore'); }
function toggleRestDay(i){
  var rd=state.settings.restDays=state.settings.restDays||[];
  var at=rd.indexOf(i); if(at>=0) rd.splice(at,1); else rd.push(i);
  persist();
  var btns=document.querySelectorAll('.modal .daysrow .dow');   // update in place (don't rebuild the modal)
  for(var k=0;k<btns.length;k++){ var day=MON_ORDER[k], on=rd.indexOf(day)>=0; btns[k].className='dow'+(on?' on':''); btns[k].setAttribute('aria-pressed',on); }
}
function setReminderHour(v){
  var h=parseInt(v,10); if(isNaN(h)||h<0||h>23) return;
  state.settings.reminderHour=h;
  state.remindedOn=null; // let the new time fire today if it has already passed
  persist();
  toast('🕕 <span class="p">Evening nudge set to '+(h%12||12)+':00 '+(h<12?'AM':'PM')+'</span>');
}
function toggleReminders(){
  if(state.settings.reminders){ state.settings.reminders=false; persist(); tglSet('setRem',false); tglLater('setRem',openSettings); return; }
  if(typeof Notification==='undefined'){
    // iPhone/iPad Safari only exposes notifications to apps installed on the Home Screen
    var ios=/iPhone|iPad|iPod/.test(navigator.userAgent);
    if(ios && !navigator.standalone) toast('📲 <span class="h">On iPhone: first add ScaleMyLife to your Home Screen (Share button → Add to Home Screen), open it from there, then turn on reminders</span>','dmg');
    else toast('<span class="h">This browser does not support notifications</span>','dmg');
    return;
  }
  if(Notification.permission==='denied'){ toast('<span class="h">Notifications are blocked for this site. Allow them in your browser settings, then try again</span>','dmg'); return; }
  var done=false, rb=document.getElementById('setRem');
  if(rb) rb.setAttribute('aria-busy','true');     // waiting on the browser's permission prompt
  var after=function(p){
    if(done) return; done=true;
    if(rb) rb.removeAttribute('aria-busy');
    if(p==='granted'){
      state.settings.reminders=true; persist(); tglSet('setRem',true); tglLater('setRem',openSettings);
      toast('🔔 <span class="p">Reminders on: evening nudge and focus alerts</span>');
      setTimeout(function(){ notifyNow('ScaleMyLife','🔔 Reminders are working! You’ll get your daily nudge at '+((state.settings.reminderHour||18)%12||12)+'pm.'); },400);
    }
    else toast('<span class="h">Permission not granted. Reminders stay off</span>','dmg');
  };
  try{
    var ret=Notification.requestPermission(after);        // old Safari: callback form
    if(ret && ret.then) ret.then(after);                  // modern browsers: promise form
  }catch(e){ toast('<span class="h">Could not request permission ('+esc(String(e.message||e))+')</span>','dmg'); }
}

/* quest of atonement: a freshly broken streak can be mended before midnight */
function redemptionBar(){
  var e=A.redeemEligible(state);
  if(!e.active) return '';
  var progress=e.total>0?('Clear all of today\u2019s dailies ('+e.done+'/'+e.total+')'):'Earn some XP today';
  return '<div class="redeembar">🕯 <b>Quest of Atonement</b> - your '+e.streak+'-day streak lies broken. '+progress+' and mend it before midnight.'+
    '<span class="nb">'+(e.eligible
      ?'<button class="btn small go" onclick="mendStreak()">🕯 Mend the streak</button>'
      :'<span class="chip muted">'+(e.total>0?e.done+'/'+e.total+' done':'no XP yet')+'</span>')+'</span></div>';
}
function mendStreak(){
  var r=A.redeemStreak(state); persist(); render();
  if(!r||r.fail) return;
  SND.rankup(); confetti(true); sparks('🕯');
  ceremony({
    cls:'daywon',
    badge:'<span class="cer-flame" aria-hidden="true">🕯</span><span class="cer-num">'+r.streak+'</span>',
    kicker:'STREAK MENDED',
    title:r.streak+' days and counting',
    sub:'The flame burns again, as if it never went out.',
    primary:{label:'Onward',act:'closeOverlay()'}
  });
  afterAction();
}

/* ---------- install card: put the app on the Home Screen ----------
   On iPhone, Safari can erase a website's saved data after seven days of
   browsing without opening it. An app added to the Home Screen is exempt,
   so a tester who skips a week still finds their hero. It also puts the app
   one tap away, which is most of what brings people back.
   Android Chrome fires beforeinstallprompt: we hold on to it and replay it
   from the card's Install button. iPhone has no such event, so the card
   spells out the Share steps instead. Elsewhere (desktop, Firefox) there is
   nothing to offer and the card stays away.
   The card waits for the hero's first XP so day one stays clean, never
   shows inside the installed app, and Got it / Later hides it for good
   (state.settings.installOff, which syncs with the save). */
var installEvt=null;
window.addEventListener('beforeinstallprompt',function(e){ e.preventDefault(); installEvt=e; if(state) render(); });
window.addEventListener('appinstalled',function(){ installEvt=null; if(state){ state.settings.installOff=true; persist(); render(); } });
function isStandalone(){
  try{ return !!(navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)); }catch(e){ return false; }
}
/* iPadOS reports itself as a Mac, so a touch screen on "MacIntel" counts too */
function isIOS(){ var u=navigator.userAgent||''; return /iPhone|iPad|iPod/.test(u) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1); }
function installDue(){
  return !!state && !state.settings.installOff && !isStandalone() &&
    (state.hero.xp>0 || state.hero.level>1) && (!!installEvt || isIOS());
}
function installCard(){
  if(!installDue()) return '';
  var ios=!installEvt;
  return '<div class="nudgebar installcard">'+svgIcon('phone')+'<span class="grow"><b>Put ScaleMyLife on your Home Screen.</b> '+
    (ios?'Tap Share (the square with an arrow), then Add to Home Screen. iPhone keeps your save safe there.':'It opens like an app, one tap away.')+'</span>'+
    '<span class="nb">'+(ios?'':'<button class="btn small go" onclick="installApp()">Install</button>')+
    '<button class="btn small ghost" onclick="installHide()">'+(ios?'Got it':'Later')+'</button></span></div>';
}
/* the browser lets a held prompt be shown once, so it is dropped either way */
function installApp(){
  var e=installEvt; if(!e) return; installEvt=null;
  try{ e.prompt(); }catch(err){ render(); return; }
  if(e.userChoice && e.userChoice.then) e.userChoice.then(function(c){ if(c && c.outcome==='accepted'){ state.settings.installOff=true; persist(); } render(); });
  else render();
}
function installHide(){ state.settings.installOff=true; persist(); render(); }

function cloudNudgeDue(){
  return typeof SMLCloud!=='undefined' && !SMLCloud.session() && !state.settings.cloudNudgeOff &&
    (state.hero.level>=3 || state.hero.streak>=3);
}

/* ---------- reminders (Notification API - fires while the app is open) ---------- */
function notifyNow(title, body){
  try{
    if(typeof Notification==='undefined' || Notification.permission!=='granted') return;
    var opts={body:body,icon:'icon-192.png',badge:'icon-192.png',tag:'sml'};
    // Prefer the service worker's notification (required on Android/Chrome and more
    // reliable on mobile); fall back to a page Notification where that's allowed.
    if(navigator.serviceWorker && navigator.serviceWorker.ready){
      navigator.serviceWorker.ready.then(function(reg){ if(reg&&reg.showNotification) reg.showNotification(title,opts); else new Notification(title,opts); }).catch(function(){ try{ new Notification(title,opts); }catch(e){} });
    } else { new Notification(title,opts); }
  }catch(e){}
}
function checkReminders(){
  if(!state || !state.settings.reminders) return;
  if(typeof Notification==='undefined' || Notification.permission!=='granted') return;
  var today=RPG.todayKey();
  var hr=(state.settings.reminderHour==null?18:state.settings.reminderHour);
  if(new Date().getHours()>=hr && state.remindedOn!==today){
    state.remindedOn=today;
    var c=A.chestStatus(state), j=state.journal[today];
    if(c.total>0 && c.done<c.total) notifyNow('ScaleMyLife','🎁 '+(c.total-c.done)+' dail'+((c.total-c.done)===1?'y':'ies')+' left before the chest closes for today.');
    else if(!j) notifyNow('ScaleMyLife','📔 One honest line before the day ends? Mood log pays +15xp.');
    var b=state.boss;
    if(b && !b.doneOn && A.bossDaysLeft(state)===1) notifyNow('ScaleMyLife','🐲 The weekly boss escapes tomorrow: '+b.title);
    persist();
  }
}

/* ---------- shareable weekly recap card ---------- */
function shareRecap(){
  var cv=document.createElement('canvas'); cv.width=1080; cv.height=1080;
  var ctx=cv.getContext&&cv.getContext('2d');
  if(!ctx){ toast('<span class="h">Sharing not supported in this browser</span>','dmg'); return; }
  var css=getComputedStyle(document.documentElement);
  var C={bg:css.getPropertyValue('--bg').trim()||'#12101f',panel:css.getPropertyValue('--panel').trim()||'#1b1830',
    gold:css.getPropertyValue('--gold').trim()||'#f5c542',ink:css.getPropertyValue('--ink').trim()||'#e8e4ff',
    muted:css.getPropertyValue('--muted').trim()||'#8f88b8',xp:'#3ddc84',hp:'#ff5470',blue:'#5aa2ff'};
  var w=RPG.weekStats(state), h=state.hero, r=RPG.rankFor(h.level);
  // backdrop
  var grad=ctx.createLinearGradient(0,0,1080,1080);
  grad.addColorStop(0,C.bg); grad.addColorStop(.55,C.panel); grad.addColorStop(1,C.bg);
  ctx.fillStyle=grad; ctx.fillRect(0,0,1080,1080);
  ctx.globalAlpha=.16;
  var rg=ctx.createRadialGradient(880,160,10,880,160,520); rg.addColorStop(0,C.gold); rg.addColorStop(1,'transparent');
  ctx.fillStyle=rg; ctx.fillRect(0,0,1080,1080);
  var rg2=ctx.createRadialGradient(140,940,10,140,940,560); rg2.addColorStop(0,C.blue); rg2.addColorStop(1,'transparent');
  ctx.fillStyle=rg2; ctx.fillRect(0,0,1080,1080);
  ctx.globalAlpha=1;
  // frame
  ctx.strokeStyle=C.gold; ctx.lineWidth=3; ctx.strokeRect(36,36,1008,1008);
  // header
  ctx.textAlign='center'; ctx.fillStyle=C.gold;
  ctx.font='700 44px "IBM Plex Mono", monospace';
  ctx.fillText('S C A L E   M Y   L I F E',540,120);
  ctx.fillStyle=C.muted; ctx.font='500 30px "IBM Plex Mono", monospace';
  var d0=new Date(w.days[0]+'T00:00:00'), d1=new Date(w.days[6]+'T00:00:00');
  ctx.fillText(d0.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' - '+d1.toLocaleDateString('en-US',{month:'short',day:'numeric'}),540,168);
  // avatar + name
  /* the hero as pixel tiles, painted straight onto the canvas (art.js) */
  if(window.PX){
    var av=h.avatar;
    if(SVG_AVATARS[av]) PX.paint(ctx,'hero',String(av).slice(1),455,200,170);
    else if(isCustomAv(av)) PX.paint(ctx,'custom',customDigits(av),455,200,170);
    else if(legacyIcon(av)) PX.paint(ctx,'icon',legacyIcon(av),455,200,170);
    else PX.paint(ctx,'hero',legacyHero(av).slice(1),455,200,170);
  } else { ctx.font='150px serif'; ctx.fillText(avPlain(h.avatar),540,340); }
  ctx.fillStyle=C.ink; ctx.font='700 56px Karla, sans-serif'; ctx.fillText(h.name,540,430);
  ctx.fillStyle=C.gold; ctx.font='700 34px "IBM Plex Mono", monospace';
  ctx.fillText(r.code+' · '+r.name.toUpperCase()+'   LV.'+h.level+((h.ascension||0)>0?'   S'+h.ascension:''),540,478);
  if(h.title){ ctx.fillStyle=C.muted; ctx.font='italic 30px Karla, sans-serif'; ctx.fillText('“'+h.title+'”',540,522); }
  // stat tiles
  var tiles=[['XP EARNED',w.tot.xp,C.xp],['QUESTS',w.tot.quests,C.blue],['FOCUS',Math.floor(w.tot.focusMin/60)+'h'+(w.tot.focusMin%60?String(w.tot.focusMin%60).padStart(2,'0'):''),C.gold],
             ['HABITS KEPT',w.tot.habits,C.xp],['STREAK',h.streak+'d',C.hp],
             /* coins only once the Market is open (staged heroes); before that the
                sixth tile is the number of days the hero showed up this week */
             sysOn('rewards')?['COINS',w.tot.earned,C.gold]:['DAYS ACTIVE',w.days.filter(function(d){return w.per[d].xp>0;}).length+'/7',C.gold]];
  var tw=300, th=150, gap=24, x0=(1080-3*tw-2*gap)/2, y0=590;
  tiles.forEach(function(t,i){
    var x=x0+(i%3)*(tw+gap), y=y0+Math.floor(i/3)*(th+gap);
    ctx.fillStyle='rgba(255,255,255,0.05)'; ctx.strokeStyle='rgba(255,255,255,0.14)'; ctx.lineWidth=1.5;
    ctx.beginPath(); ctx.roundRect(x,y,tw,th,18); ctx.fill(); ctx.stroke();
    ctx.fillStyle=t[2]; ctx.font='700 58px "IBM Plex Mono", monospace'; ctx.fillText(String(t[1]),x+tw/2,y+82);
    ctx.fillStyle=C.muted; ctx.font='600 24px Karla, sans-serif'; ctx.fillText(t[0],x+tw/2,y+122);
  });
  // mood strip
  ctx.font='44px serif';
  w.moods.forEach(function(m,i){ var nm=window.PX&&PX.forEmoji(m.emoji); if(nm) PX.paint(ctx,'icon',nm,340+i*68-22,937,44); else ctx.fillText(m.emoji,340+i*68,975); });
  ctx.fillStyle=C.muted; ctx.font='500 26px "IBM Plex Mono", monospace';
  ctx.fillText('scale-my-life.vercel.app',540,1032);
  // export
  cv.toBlob(function(blob){
    if(!blob){ toast('<span class="h">Could not create the image</span>','dmg'); return; }
    var file; try{ file=new File([blob],'scalemylife-week.png',{type:'image/png'}); }catch(e){}
    if(file && navigator.canShare && navigator.canShare({files:[file]}) && navigator.share){
      navigator.share({files:[file],title:'My week in ScaleMyLife'}).catch(function(){});
    } else {
      var a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='scalemylife-week.png'; a.click();
      toast('📸 <span class="p">Recap image saved. Post it anywhere</span>');
    }
    SND.chest();
  },'image/png');
}

/* ---------- cloud sync UI ---------- */
/* Settings → Account: where the save lives, and the account buttons
   (openAuth holds the email and password fields). */
function accountSection(){
  if(typeof SMLCloud==='undefined') return '';
  var inner;
  if(!SMLCloud.configured()){
    inner=setBlock('<div class="sb-l">☁️ Cloud sync</div><div class="sb-s">One free account = your save on every device. Paste your Supabase <b>publishable key</b> once to enable (Dashboard → Settings → API keys).</div>'+
      '<div class="setrow"><input id="cKey" placeholder="sb_publishable_… or anon key"><button class="btn" onclick="cloudSaveKey()">Enable</button></div>');
  } else if(!SMLCloud.session()){
    inner=setBlock('<div class="sb-l">Saved in this browser only</div><div class="sb-s">A free account keeps a copy safe and syncs your devices.</div>'+
      '<div class="setrow"><button class="btn go" onclick="openAuth(\'signup\',\'settings\')">Create account</button>'+
      '<button class="btn" onclick="openAuth(\'signin\',\'settings\')">Sign in</button></div>');
  } else {
    var sess=SMLCloud.session(), ls=SMLCloud.lastSync();
    inner=setBlock('<div class="sb-l">Synced as <b>'+esc(sess.user.email||'')+'</b></div>'+
      (ls?'<div class="sb-s">Last sync '+new Date(ls).toLocaleString()+'</div>':'')+
      '<div class="setrow"><button class="btn go" onclick="cloudSyncNow()">⟳ Sync now</button>'+
      '<button class="btn" onclick="cloudSignOut()">Sign out</button></div>'+
      '<div class="hint" id="cMsg"></div>');
  }
  return setSec('account','Account', setCard(inner));
}
/* Settings → Friends and leaderboard: only once signed in. The leaderboard
   and friends are a staged system (level 5). */
function friendsSection(){
  if(typeof SMLCloud==='undefined' || !SMLCloud.configured() || !SMLCloud.session()) return '';
  if(!sysOn('social')) return setSec('friends','Friends and leaderboard', setCard('<div class="setnote">Leaderboard and friends open at level 5.</div>'));
  return setSec('friends','Friends and leaderboard',
    setCard(
      switchHtml('setBoard','🏆 Global leaderboard',!!state.settings.board,'toggleBoard()')+
      '<div class="tglsub tglnote">'+(state.settings.board?'On the global board - sharing name, avatar, title, level, rank, weekly XP, best streak.':'Global board is opt-in. Only ever shares those seven small fields - never your save.')+'</div>'+
      switchHtml('setFriends','🤝 Friends',!!state.settings.friends,'toggleFriends()')+
      (state.settings.friends?'':'<div class="tglsub tglnote">Enable friends to get a shareable code and add people to a private Friends board.</div>'))+
    (state.settings.friends?friendsBox():''));
}
function cloudMsg(t,bad){ var el=$('#cMsg'); if(el) el.innerHTML=bad?'<span class="h">'+esc(t)+'</span>':'<span class="p">'+esc(t)+'</span>'; }
function cloudSaveKey(){
  var k=($('#cKey').value||'').trim(); if(!k) return;
  SMLCloud.setKey(k); openSettings();
  toast('☁️ <span class="p">Cloud sync enabled. Now create your account</span>');
}
/* ---------- account sheet: sign in, create account, reset, new password ----------
   Every account step is one sheet in #modal, in the app's own style, so the
   browser's prompt() and confirm() boxes are gone from the sign-in path.
   authMode picks what the sheet shows:
     'signin', 'signup', 'forgot'  the three forms
     'newpw'     arriving from a reset email: choose a new password
     'conflict'  this device and the account both hold a save: pick one
     'linkcheck' an email link this device did not ask for: whose account?
   authFrom remembers who opened it ('wizard', 'settings', 'owl', 'nudge',
   'recovery') so Back and the finish land in the right place.
   The handlers read #cEmail, #cPw and #cPw2 by id: rename an input and its
   button silently stops working. #cMsg is where every message lands. */
var authMode='signin', authFrom='settings', authEmail='', authCloud=null;
var AUTH_TITLE={signin:'Sign in',signup:'Create your account',forgot:'Reset your password',newpw:'Choose a new password',conflict:'Two saves found',linkcheck:'Is this your account?'};
function authAvailable(){ return typeof SMLCloud!=='undefined' && SMLCloud.configured(); }
function openAuth(mode, from){
  authMode=AUTH_TITLE[mode]?mode:'signin';
  if(from) authFrom=from; else if(!state) authFrom='wizard';
  var m=$('#modal'); m.className='modal show';
  m.removeAttribute('aria-labelledby'); m.setAttribute('aria-label',AUTH_TITLE[authMode]);
  /* .locked: Escape cannot close these two. Closing the conflict question
     without an answer would let the next autosave overwrite the account's
     save; newpw has its own Not now button that runs the same check. */
  var locked=authMode==='conflict'||authMode==='newpw';
  m.innerHTML='<div class="box authsheet'+(locked?' locked':'')+'">'+authBody()+'</div>';
  var f=authMode==='newpw'?$('#cPw'):$('#cEmail');
  if(f && !f.value){ try{ f.focus(); }catch(e){} }
  else if($('#cPw')){ try{ $('#cPw').focus(); }catch(e){} }
}
function authBody(){
  var mode=authMode, h='<h2>'+AUTH_TITLE[mode]+'</h2>';
  if(mode==='conflict') return h+authConflictBody();
  if(mode==='linkcheck'){
    var le=(authLinkSess&&authLinkSess.user&&authLinkSess.user.email)||'an account';
    return h+'<p class="authcopy">This link signs you in as <b>'+esc(le)+'</b>. Continue only if that is your own email. Nothing syncs until you say yes.</p>'+
      '<div class="authpick"><button type="button" class="btn go wide" onclick="authLinkAccept()">Yes, it is mine</button>'+
      '<button type="button" class="btn wide" onclick="authLinkReject()">No, cancel</button></div>';
  }
  var email='<label class="flabel" for="cEmail">Email</label>'+
    '<input id="cEmail" type="email" autocomplete="username" autocapitalize="off" spellcheck="false" inputmode="email" value="'+esc(authEmail)+'" oninput="authEmail=this.value">';
  function pw(id,label,ac){ return '<label class="flabel" for="'+id+'">'+label+'</label><input id="'+id+'" type="password" autocomplete="'+ac+'">'; }
  /* password managers file a new password under the account's email, so the
     newpw form carries it in a hidden username field */
  var who=(SMLCloud.session()&&SMLCloud.session().user&&SMLCloud.session().user.email)||'';
  var copy={signin:'Your save follows you to every device.',
    signup:'Free. Keeps a copy of your save safe and on every device you use.',
    forgot:'We email you a link. Open it on this device to choose a new password.',
    newpw:(who?'For <b>'+esc(who)+'</b>. ':'')+'Use 8 characters or more.'}[mode];
  var fields={signin:email+pw('cPw','Password','current-password'),
    signup:email+pw('cPw','Password (8+ characters)','new-password'),
    forgot:email,
    newpw:'<input type="email" autocomplete="username" value="'+esc(who)+'" hidden>'+pw('cPw','New password','new-password')+pw('cPw2','Type it again','new-password')}[mode];
  var go={signin:'Sign in',signup:'Create account',forgot:'Send the link',newpw:'Save password'}[mode];
  var links={signin:authLink('forgot','Forgot password?')+authLink('signup','Create an account'),
    signup:authLink('signin','I already have an account'),
    forgot:authLink('signin','Back to sign in'),
    newpw:''}[mode];
  var back=mode==='newpw'
    ?'<button type="button" class="btn ghost" onclick="afterCloudSignIn()">Not now</button>'
    :'<button type="button" class="btn ghost" onclick="authBack()">'+svgIcon('chevron-left','sm')+' Back</button>';
  /* a real <form>: Enter submits from any field, and phones and password
     managers treat it as a sign-in form. onsubmit returns false, so the page
     never navigates (the CSP's form-action would block it anyway). */
  return h+'<p class="authcopy">'+copy+'</p>'+
    '<form class="authform" novalidate onsubmit="authSubmit();return false">'+fields+
    '<div class="hint authmsg" id="cMsg" role="status"></div>'+
    '<button type="submit" class="btn go wide">'+go+'</button></form>'+
    (links?'<div class="authlinks">'+links+'</div>':'')+
    '<div class="obnav">'+back+'</div>';
}
function authLink(mode,label){ return '<button type="button" class="btn ghost" onclick="openAuth(\''+mode+'\')">'+label+'</button>'; }
function authSubmit(){
  if(authMode==='signin') cloudSignIn();
  else if(authMode==='signup') cloudSignUp();
  else if(authMode==='forgot') cloudForgot();
  else if(authMode==='newpw') cloudNewPw();
}
/* Back: to the wizard when there is no hero yet, to Settings when that is
   where the sheet was opened, otherwise just close it */
function authBack(){
  if(!state){ onboarding(obStep||1); return; }
  if(authFrom==='settings') openSettings(); else closeModal();
}
/* the finish after a successful sign-in: the owl's link opens the chat it
   promised, Settings shows "Synced as", anything else closes */
function authDone(){
  if(authFrom==='owl'){ closeModal(); openSageChat(); }
  else if(authFrom==='settings') openSettings();
  else closeModal();
}
function cloudForgot(){
  var e=($('#cEmail').value||'').trim(); authEmail=e;
  if(!e){ cloudMsg('Type your email first', true); return; }
  cloudMsg('Sending the link…');
  SMLCloud.resetPassword(e, location.origin+location.pathname).then(function(r){
    if(r.ok) authMarkPending(e);
    cloudMsg(r.ok?'Link sent. Open it on this device to choose a new password.':(r.error||'Could not send the reset email'), !r.ok);
  });
}
/* ---------- email links (sign-up confirmation, password reset) ----------
   Arriving from an email link, the URL hash holds a session. Anyone can mint
   such a link for THEIR OWN account and send it around, so a link is never
   trusted on sight: opened blindly, it would sign this device into the
   sender's account and the next autosave would copy the player's whole save
   (journal included) into it.
   So the link's session is checked (whoAmI), then set aside straight away and
   the previous session put back. It is used only once accepted:
   - automatically, when this device asked for that link with the same email
     (authMarkPending, set by sign-up and Forgot password, kept 3 days);
   - otherwise by the player, on a sheet that names the account's email.
   A reset link (type=recovery) then opens the new-password sheet; any other
   link just signs in. The hash is wiped first so a reload cannot replay it.
   Change the order of whoAmI / restoreSession here and the protection goes. */
var AUTH_PENDING='sml.auth.pending', authLinkSess=null, authLinkRecovery=false;
function authMarkPending(email){
  try{ localStorage.setItem(AUTH_PENDING, JSON.stringify({ email:String(email||'').toLowerCase(), at:Date.now() })); }catch(e){}
}
/* one use: the marker is cleared whether it matches or not */
function authPendingMatches(email){
  var p=null;
  try{ p=JSON.parse(localStorage.getItem(AUTH_PENDING)||'null'); localStorage.removeItem(AUTH_PENDING); }catch(e){}
  return !!(p && email && p.email===String(email).toLowerCase() && (Date.now()-p.at) < 3*86400000);
}
function handleRecoveryHash(){
  if(!authAvailable()) return false;
  var prev=SMLCloud.session();
  var r=SMLCloud.recoverFromHash(location.hash);
  if(!r.signedIn) return false;
  try{ history.replaceState(null,'',location.pathname+location.search); }catch(e){ location.hash=''; }
  authLinkRecovery=!!r.recovery;
  SMLCloud.whoAmI().then(function(w){
    var link=SMLCloud.session();
    SMLCloud.restoreSession(prev);   // nothing runs on the link's account until it is accepted
    if(!w.ok){
      toast('<span class="h">That link has expired or was already used. Sign in, or ask for a new one</span>','dmg');
      if(!state) onboarding();
      return;
    }
    authLinkSess=link;
    if(authPendingMatches(w.user && w.user.email)) authLinkAccept();
    else openAuth('linkcheck','recovery');
  });
  return true;
}
function authLinkAccept(){
  var s=authLinkSess; authLinkSess=null; if(!s) return;
  SMLCloud.restoreSession(s); authFrom='recovery';
  if(authLinkRecovery){ openAuth('newpw','recovery'); return; }
  toast('☁️ <span class="p">Email confirmed. You are signed in</span>');
  afterCloudSignIn();
}
function authLinkReject(){
  authLinkSess=null;
  toast('☁️ Not signed in. Nothing was synced');
  if(!state) onboarding(); else closeModal();
}
function cloudNewPw(){
  var p1=$('#cPw').value||'', p2=$('#cPw2').value||'';
  if(p1.length<8){ cloudMsg('Use 8 characters or more', true); return; }
  if(p1!==p2){ cloudMsg('The two passwords are different', true); return; }
  cloudMsg('Saving…');
  SMLCloud.updatePassword(p1).then(function(u){
    if(!u.ok){ cloudMsg(u.error||'Could not update the password', true); return; }
    toast('🔑 <span class="p">Password updated. You are signed in</span>'); SND.ach();
    afterCloudSignIn();
  });
}
function cloudSignUp(){
  var e=($('#cEmail').value||'').trim(), p=$('#cPw').value||''; authEmail=e;
  if(!e||p.length<8){ cloudMsg('Enter an email and a password of 8 characters or more', true); return; }
  cloudMsg('Creating your account…');
  SMLCloud.signUp(e,p).then(function(r){
    if(!r.ok){ cloudMsg(r.error,true); return; }
    if(r.needsConfirm){ authMarkPending(e); openAuth('signin'); cloudMsg('Almost there. Confirm the email we sent you, then sign in here.'); return; }
    afterCloudSignIn();
  });
}
function cloudSignIn(){
  var e=($('#cEmail').value||'').trim(), p=$('#cPw').value||''; authEmail=e;
  if(!e||!p){ cloudMsg('Enter your email and password', true); return; }
  cloudMsg('Signing in…');
  SMLCloud.signIn(e,p).then(function(r){
    if(!r.ok){ cloudMsg(r.error,true); return; }
    afterCloudSignIn();
  });
}
/* After any sign-in, decide which save wins.
   - No hero on this device yet (the wizard's "I already have an account", or
     a link opened on a new phone): take the account's save as it is, or go
     make a hero, which then syncs from its first save.
   - Both sides hold a save: ask, with the progress-keeping side marked
     recommended so nobody overwrites a more advanced hero by accident.
   - Only this device has one: push it up. */
function afterCloudSignIn(){
  track('cloud_signed_in');
  cloudMsg('Loading your save…');
  SMLCloud.pull().then(function(r){
    var has=r.ok && r.exists && r.data && r.data.hero;
    if(!state){
      /* a failed pull must not lead to a new hero: its first autosave would
         replace the save in the account */
      if(!r.ok){ if(!$('#cMsg')) openAuth('signin'); cloudMsg('Signed in, but your save did not load. Check your connection and sign in again.', true); return; }
      if(has){ loadCloudFresh(r.data); return; }
      onboarding(obStep||1);
      toast('☁️ <span class="p">Signed in. Create your hero and it syncs from the start</span>');
      return;
    }
    if(has && cloudAheadOf(r.data)!==0){ authCloud=r.data; openAuth('conflict'); return; }
    authKeepDevice();
  });
}
/* a device with no hero takes the account's save: nothing local to protect,
   so no question and no backup copy */
function loadCloudFresh(data){
  state=RPG.migrate(data);
  if(state.activeFocus && !state.activeFocus.pausedAt && (Date.now()-state.activeFocus.phaseEnd) > 6*3600000) state.activeFocus=null;
  RPG.save(state, localStorage);
  seenDay=state.lastSeenDay;
  closeModal(); applyTheme(); render(); mascotMoodSync();
  toast('☁️ <span class="p">Welcome back, '+esc(state.hero.name)+'</span>'); SND.ach();
}
function authConflictBody(){
  var c=authCloud, ahead=cloudAheadOf(c)>0;
  /* every value here comes from a save, so all of it is escaped */
  function line(label,s){
    var hh=s.hero||{};
    return '<div class="authsave"><span>'+label+'</span><b>'+esc(hh.name||'Hero')+'</b> Lv.'+esc(String(hh.level||1))+
      (s.updatedAt?' <span class="hint">'+esc(String(s.updatedAt).slice(0,10))+'</span>':'')+'</div>';
  }
  var load='<button type="button" class="btn '+(ahead?'go ':'')+'wide" onclick="authLoadCloud()">Load my account’s save'+(ahead?' (recommended)':'')+'</button>';
  var keep='<button type="button" class="btn '+(ahead?'':'go ')+'wide" onclick="authKeepDevice()">Keep this device'+(ahead?'':' (recommended)')+'</button>';
  return '<p class="authcopy">'+(ahead?'Your account is further along than this device.':'This device is further along than your account.')+' Pick the one to keep.</p>'+
    line('In your account',c)+line('On this device',state)+
    '<div class="authpick">'+(ahead?load+keep:keep+load)+'</div>'+
    '<div class="hint">Loading your account keeps a copy of this device’s save that Settings can bring back. Keeping this device replaces the save in your account.</div>';
}
function authLoadCloud(){
  var d=authCloud; authCloud=null; if(!d) return;
  adoptCloud(d); authDone();
  toast('☁️ <span class="p">Your account’s save is loaded</span>'); SND.ach();
}
function authKeepDevice(){
  authCloud=null;
  persist(); pushCloudNow(); applyTheme(); render(); authDone();
  toast('☁️ <span class="p">Cloud sync is on</span>'); SND.ach();
}
function cloudSignOut(){ SMLCloud.signOut().then(function(){ openSettings(); toast('☁️ Signed out. Your save stays on this device'); }); }
function toggleBoard(){
  if(!sysOn('social')) return;
  if(!cloudOn()){ toast('<span class="h">Sign in first to join the leaderboard</span>','dmg'); return; }
  if(state.settings.board){
    state.settings.board=false; persist(); tglSet('setBoard',false); tglLater('setBoard',openSettings);
    SMLCloud.leaveBoard().then(function(){ toast('🏆 Left the leaderboard. Your row is gone'); });
  } else {
    state.settings.board=true; persist(); tglSet('setBoard',true); tglLater('setBoard',openSettings);
    SMLCloud.pushBoard(boardProfile()).then(function(r){
      toast(r.ok?'🏆 <span class="c">You are on the board!</span>':'<span class="h">'+esc(r.error||'Could not join')+'</span>', r.ok?'':'dmg');
    });
  }
}
/* Two-way sync: pull first, adopt the cloud save if it's more advanced,
   otherwise push this device up. (Previously this only pushed - which could
   overwrite a newer save made on another device.) */
function cloudSyncNow(){
  cloudMsg('Syncing…');
  SMLCloud.pull().then(function(r){
    if(r.ok && r.exists && r.data && r.data.hero && cloudAheadOf(r.data)>0){
      adoptCloud(r.data); openSettings();
      cloudMsg('Loaded your more advanced cloud save ✓'); SND.ach(); return;
    }
    SMLCloud.push(state).then(function(p){ cloudSyncErr=!(p&&p.ok); openSettings(); if(state) renderHUD(); cloudMsg(p.ok?'This device is now saved to the cloud ✓':(p.error||'Sync failed'), !p.ok); });
  });
}
function toggleFriends(){
  if(!sysOn('social')) return;
  if(!cloudOn()){ toast('<span class="h">Sign in first to use friends</span>','dmg'); return; }
  state.settings.friends=!state.settings.friends; persist(); tglSet('setFriends',state.settings.friends); tglLater('setFriends',openSettings);
  if(state.settings.friends){ SMLCloud.pushBoard(boardProfile(), !!state.settings.board).then(function(){ toast('🤝 <span class="c">Friends on. Share your code!</span>'); }); }
}
function friendsBox(){
  if(!state.settings.friends) return '<div class="hint">Enable friends to get a shareable code and add people to a private Friends board.</div>';
  var code=SMLCloud.friendCode();
  return '<div class="friendbox"><div class="flabel">Your friend code</div>'+
    '<div class="codebox"><b id="myCode">'+esc(code)+'</b><button class="btn small" onclick="copyCode()">Copy</button></div>'+
    '<div class="flabel">Add a friend by code</div>'+
    '<div class="setrow"><input id="frCode" maxlength="8" placeholder="e.g. A1B2C3D4" style="text-transform:uppercase"><button class="btn go" onclick="addFriendByCode()">Add</button></div>'+
    '<div class="hint" id="frMsg"></div><div id="frInvites"></div><div id="frList"></div></div>';
}
function copyCode(){
  var c=SMLCloud.friendCode();
  try{ navigator.clipboard&&navigator.clipboard.writeText(c); }catch(e){}
  toast('📋 <span class="c">Code copied: '+esc(c)+'</span>');
}
function frMsg(t,bad){ var el=$('#frMsg'); if(el) el.innerHTML=bad?'<span class="h">'+esc(t)+'</span>':'<span class="p">'+esc(t)+'</span>'; }
function addFriendByCode(){
  var code=($('#frCode')&&$('#frCode').value||'').toUpperCase().trim();
  if(code.length<4){ frMsg('Enter a friend code',true); return; }
  if(code===SMLCloud.friendCode()){ frMsg('That’s your own code 🙂',true); return; }
  frMsg('Looking up…');
  SMLCloud.findByCode(code).then(function(r){
    if(!r.ok){ frMsg(r.error,true); return; }
    if(!r.found){ frMsg('No hero with that code',true); return; }
    SMLCloud.addFriend(r.profile.user_id).then(function(a){
      if(!a.ok){ frMsg(a.error,true); return; }
      frMsg('Added '+(r.profile.name||'a hero')+' ✓ - they’ll see your invite and can add you back with one tap'); SND.ach();
      if($('#frCode')) $('#frCode').value='';
      loadFriendList();
    });
  });
}
function loadInvites(){
  var host=$('#frInvites'); if(!host) return;
  SMLCloud.listInvites().then(function(r){
    if(!r.ok || !host || !r.rows.length){ if(host) host.innerHTML=''; return; }
    host.innerHTML='<div class="flabel">📨 Invites - these heroes added you ('+r.rows.length+')</div>'+r.rows.map(function(x){
      return '<div class="frrow inv"><span class="bav">'+avHtml(x.avatar)+'</span><span class="grow">'+esc(x.name||'Hero')+' <span class="bmeta">'+esc(x.rank_code||'E')+' · Lv.'+(x.level||1)+'</span></span>'+
        '<button class="btn small go" onclick="acceptInvite(\''+x.user_id+'\')">✓ Add back</button>'+
        '<button class="btn ghost small" aria-label="Decline invite" onclick="declineInvite(\''+x.user_id+'\')">✕</button></div>';
    }).join('');
  });
}
function acceptInvite(id){
  SMLCloud.addFriend(id).then(function(a){
    if(!a.ok){ frMsg(a.error,true); return; }
    frMsg('Friend added ✓'); SND.ach(); loadInvites(); loadFriendList();
  });
}
function declineInvite(id){
  SMLCloud.declineInvite(id).then(function(){ loadInvites(); });
}
function loadFriendList(){
  var host=$('#frList'); if(!host) return;
  loadInvites();
  /* the same skeleton rows as the leaderboard while it loads, and a plain
     line if it cannot (it used to stay blank either way) */
  if(!host.innerHTML) host.innerHTML=boardSkeleton(2);
  SMLCloud.fetchFriendsBoard(boardProfile()).then(function(r){
    if(!host) return;
    if(!r.ok){ host.innerHTML='<div class="hint">Your friends list is unavailable right now.</div>'; return; }
    var others=r.rows.filter(function(x){return x.user_id!==r.me;});
    host.innerHTML=others.length?('<div class="flabel">Following ('+others.length+')</div>'+others.map(function(x){
      return '<div class="frrow"><span class="bav">'+avHtml(x.avatar)+'</span><span class="grow">'+esc(x.name||'Hero')+' <span class="bmeta">'+esc(x.rank_code||'E')+' · Lv.'+(x.level||1)+'</span></span><button class="btn ghost small" aria-label="Remove friend" onclick="unfriend(\''+x.user_id+'\')">✕</button></div>';
    }).join('')):'<div class="hint">No friends yet. Add someone by code above.</div>';
  });
}
function unfriend(id){ SMLCloud.removeFriend(id).then(function(){ loadFriendList(); }); }
/* ---------- friend profile (tap a board row) ---------- */
function h2hRow(label, them, you){
  var lead=them>you?'them':(you>them?'you':'tie');
  return '<div class="hrow"><span class="hlabel">'+label+'</span>'+
    '<span class="hval'+(lead==='them'?' win':'')+'">'+them+'</span>'+
    '<span class="hvs">vs</span>'+
    '<span class="hval'+(lead==='you'?' win':'')+'">'+you+'</span></div>';
}
function showProfile(id){
  var r=null; for(var i=0;i<lastBoardRows.length;i++){ if(lastBoardRows[i].user_id===id){ r=lastBoardRows[i]; break; } }
  if(!r) return;
  var mine=(id===lastBoardMe);
  var canRemove=!mine && boardView==='friends';
  var me=boardProfile();
  var stars=(r.ascension||0)>0?' <span class="asc">✦S'+r.ascension+'</span>':'';
  var head='<div class="pcard"><div class="pav">'+avHtml(r.avatar)+'</div>'+
    '<div class="pname">'+esc(r.name||'Hero')+(mine?' <span class="chip muted">you</span>':'')+'</div>'+
    (r.title?'<div class="herotitle" style="cursor:default;animation:none">✦ '+esc(r.title)+' ✦</div>':'')+
    '<div class="pmeta"><span class="chip">'+esc(r.rank_code||'E')+'</span> Lv.'+(r.level||1)+stars+'</div></div>';
  var body;
  if(mine){
    body='<div class="hint" style="text-align:center">This is your card exactly as friends see it - only these stats are ever shared, never your save.</div>';
  } else {
    body='<div class="h2h"><div class="hrow head"><span class="hlabel"></span><span class="hval">'+avHtml(r.avatar)+'</span><span class="hvs"></span><span class="hval">you</span></div>'+
      h2hRow('Level', r.level||1, me.level)+
      h2hRow('Weekly XP', r.week_xp||0, me.weekXp)+
      h2hRow('Best streak', r.best_streak||0, me.bestStreak)+
      (((r.ascension||0)||me.ascension)?h2hRow('Ascension', r.ascension||0, me.ascension):'')+
      '</div>';
  }
  var foot='<div class="setrow" style="margin-top:14px">'+
    (canRemove?'<button class="btn ghost" onclick="unfriendFrom(\''+id+'\')">Remove friend</button>':'')+
    '<button class="btn go" onclick="closeModal()">Close</button></div>';
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box">'+head+body+foot+'</div>';
}
function unfriendFrom(id){ SMLCloud.removeFriend(id).then(function(){ closeModal(); toast('🤝 <span class="c">Friend removed</span>'); render(); }); }
/* capStop: the capture sheet may have the microphone running, and Escape or a
   tap elsewhere closes the sheet through here, so the recording must end here
   too or it would keep listening behind a closed sheet. */
function closeModal(){ var m=$('#modal'); m.className='modal'; m.removeAttribute('aria-labelledby'); m.setAttribute('aria-label','Dialog'); if(typeof capStop==='function') capStop(); }
/* modal accessibility: Escape closes, Tab stays trapped inside, and focus moves
   into the dialog when it opens */
function modalFocusables(m){
  var f=m.querySelectorAll('button,[href],input:not([type=file]),select,textarea,[tabindex]:not([tabindex="-1"])');
  return Array.prototype.filter.call(f, function(el){ return !el.disabled && (el.offsetParent!==null || !('offsetParent' in el)); });
}
document.addEventListener('keydown', function(e){
  var ov=document.getElementById('overlay');
  if(e.key==='Escape' && ov && ov.classList.contains('show') && ov.getAttribute('role')==='dialog'){
    /* a disabled main button (the first-quest countdown) means "read this
       first", so Escape waits for it like the button does */
    var main=ov.querySelector('.cer-act .btn');
    if(!main || !main.disabled){ e.preventDefault(); closeOverlay(); }
    return;
  }
  var m=document.getElementById('modal');
  if(!m || !m.classList.contains('show')) return;
  /* Escape closes a sheet, but never the wizard before a hero exists: there
     would be nothing behind it but an empty app until a reload. Nor a sheet
     marked .locked (see openAuth): those need a real answer. */
  if(e.key==='Escape'){ e.preventDefault(); if(state && !m.querySelector('.locked')) closeModal(); return; }
  if(e.key!=='Tab') return;
  var f=modalFocusables(m); if(!f.length) return;
  var first=f[0], last=f[f.length-1];
  if(e.shiftKey && document.activeElement===first){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
});
(function(){
  var m=document.getElementById('modal');
  if(!m || typeof MutationObserver==='undefined') return;
  new MutationObserver(function(){
    if(!m.classList.contains('show')) return;
    setTimeout(function(){
      if(m.contains(document.activeElement)) return;   // an opener already focused an input
      var f=modalFocusables(m); if(f.length) try{ f[0].focus(); }catch(e){}
    }, 30);
  }).observe(m, { attributes:true, attributeFilter:['class'] });
})();

/* ---------- edit modals ---------- */
function toggleEditDow(n){
  var i=editDays.indexOf(n); if(i>=0) editDays.splice(i,1); else editDays.push(n);
  var btns=document.querySelectorAll('#editDaysRow .dow');
  for(var k=0;k<btns.length;k++){ var on=editDays.indexOf(k)>=0; btns[k].className='dow'+(on?' on':''); btns[k].setAttribute('aria-pressed',on); }
}
function editQuestModal(id){
  var q=state.quests.find(function(x){return x.id===id;}); if(!q) return;
  editDays=(q.recurring&&q.days)?q.days.slice():[];
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2>✎ EDIT QUEST</h2>'+
    '<div class="flabel">Title</div><input id="eqTitle" maxlength="80" value="'+esc(q.title)+'">'+
    '<div class="flabel">Difficulty</div><select id="eqDiff">'+['easy','normal','hard','epic'].map(function(dd){return '<option value="'+dd+'"'+(q.diff===dd?' selected':'')+'>'+RPG.DIFF[dd].label+' · '+RPG.DIFF[dd].xp+' XP, '+RPG.DIFF[dd].coins+' coins</option>';   /* words, not 💰: the emoji swap leaves option text without it, which read "25xp/12" */}).join('')+'</select>'+
    '<div class="flabel">Life area</div><select id="eqSkill">'+skillOptions(q.skillId)+'</select>'+
    (q.recurring
      ? '<div class="flabel">Repeat on <span class="hint">(none = every day)</span></div><div class="daysrow" id="editDaysRow">'+DOW.map(function(dn,idx){var on=editDays.indexOf(idx)>=0; return '<button type="button" class="dow'+(on?' on':'')+'" aria-pressed="'+on+'" aria-label="'+dn+'" onclick="toggleEditDow('+idx+')">'+dn[0]+'</button>';}).join('')+'</div>'
      : '<div class="flabel">Due date</div><input type="date" id="eqDue" value="'+esc(q.due||'')+'">')+
    (q.main?'<div class="flabel">Phase</div>'+phaseField('eqPhase',q.main,q.phase||'','')+'<div class="hint">Empty puts the step under Ungrouped.</div>':'')+
    '<div class="setrow" style="margin-top:14px"><button class="btn go" onclick="saveEditQuest(\''+id+'\')">Save</button>'+
    '<button class="btn" onclick="closeModal()">Cancel</button></div></div>';
  $('#eqTitle').focus();
}
function saveEditQuest(id){
  var q=state.quests.find(function(x){return x.id===id;}); if(!q) return;
  var o={title:$('#eqTitle').value,diff:$('#eqDiff').value,skillId:$('#eqSkill').value||null};
  if(q.recurring) o.days=editDays.slice(); else if($('#eqDue')) o.due=$('#eqDue').value||null;
  if(q.main && $('#eqPhase')) o.phase=$('#eqPhase').value;
  A.editQuest(state,id,o); persist(); closeModal(); render();
  toast('<span class="p">✎ Quest updated</span>');
}
function editGoalModal(id){
  var g=state.goals.find(function(x){return x.id===id;}); if(!g) return;
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2>✎ EDIT MAIN QUEST</h2>'+
    '<div class="flabel">Title</div><input id="egTitle" maxlength="80" value="'+esc(g.title)+'">'+
    '<div class="flabel">Why it matters</div><input id="egNote" maxlength="120" value="'+esc(g.note||'')+'">'+
    '<div class="flabel">Deadline</div><input type="date" id="egDue" value="'+esc(g.due||'')+'" aria-label="Deadline (optional)">'+
    '<div class="hint">The date the whole main quest is due. Empty means none.</div>'+
    '<div class="setrow" style="margin-top:14px"><button class="btn go" onclick="saveEditGoal(\''+id+'\')">Save</button>'+
    '<button class="btn" onclick="closeModal()">Cancel</button></div></div>';
  $('#egTitle').focus();
}
function saveEditGoal(id){
  A.editGoal(state,id,{title:$('#egTitle').value,note:$('#egNote').value,due:($('#egDue')||{}).value||null});
  persist(); closeModal(); render(); toast('<span class="p">✎ Main quest updated</span>');
}
function editHabitModal(id){
  var h=state.habits.find(function(x){return x.id===id;}); if(!h) return;
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2>✎ EDIT '+(h.type==='bad'?'MONSTER':'HABIT')+'</h2>'+
    '<div class="flabel">Title</div><input id="ehTitle" maxlength="60" value="'+esc(h.title)+'">'+
    (h.type==='good'
      ? '<div class="flabel">Life area</div><select id="ehSkill">'+skillOptions(h.skillId)+'</select>'+
        '<div class="flabel">Frequency</div><select id="ehTarget">'+[7,6,5,4,3,2,1].map(function(t){return '<option value="'+t+'"'+(h.target===t?' selected':'')+'>'+(t===7?'Every day':t+'×/week')+'</option>';}).join('')+'</select>'
      : '')+
    '<div class="setrow" style="margin-top:14px"><button class="btn go" onclick="saveEditHabit(\''+id+'\')">Save</button>'+
    '<button class="btn" onclick="closeModal()">Cancel</button></div></div>';
  $('#ehTitle').focus();
}
function saveEditHabit(id){
  var h=state.habits.find(function(x){return x.id===id;}); if(!h) return;
  var o={title:$('#ehTitle').value};
  if(h.type==='good'){ o.skillId=$('#ehSkill').value||null; o.target=Number(($('#ehTarget')||{}).value||h.target); }
  A.editHabit(state,id,o); persist(); closeModal(); render();
  toast('<span class="p">✎ Updated</span>');
}

/* ---------- interactive spotlight tour ---------- */
/* Seven steps, one line each. The old ten-step version narrated features; this
   one only shows where things are, because the app teaches the rest in place.
   Two rules hold it together. Every `sel` must match something that is on
   screen once `tab` has rendered, or the tooltip floats in the middle of the
   viewport pointing at nothing (a test walks the list and checks each one).
   And nothing here targets #skillsRow any more: that element moves between the
   shell and #view depending on the tab, so it is the one selector that cannot
   be trusted to sit still. */
var tourStep=0;
var TOUR=[
  {tab:'today', sel:'#hud', title:'Your hero', body:'Your hero, level and XP live here, and your streak once it starts'},
  {tab:'today', sel:'#tabs', title:'Getting around', body:'Five places: Today, Quests, Habits, Rewards, Progress'},
  {tab:'today', sel:'#view .panel', title:'Today', body:'Today shows what to do now'},
  {tab:'quests', sel:'#view .panel', title:'Quests', body:'Big goals with steps, side quests and dailies'},
  {tab:'market', sel:'#view .panel', title:'Rewards', body:'Earn coins by doing real things, spend them here'},
  {tab:'stats', sel:'.review,#view .panel', title:'Progress', body:'Your week, streak and life areas'},
  {tab:'stats', sel:'#mascot', title:'Sage', body:'Ask Sage when you are stuck'}
];
function startTour(){ closeModal(); tourStep=0; showTourStep(); }
function showTourStep(){
  if(tourStep<0){ tourStep=0; }
  if(tourStep>=TOUR.length){ endTour(true); return; }
  var s=TOUR[tourStep];
  /* the Rewards stop talks about spending coins: skip it while the Market is closed */
  if(s.tab==='market' && !sysOn('rewards')){ tourStep+=(tourStep>0&&tourDir<0)?-1:1; showTourStep(); return; }
  var run=function(){
    var el=null; s.sel.split(',').some(function(sel){ el=document.querySelector(sel.trim()); return !!el; });
    if(el&&el.scrollIntoView){ try{ el.scrollIntoView({block:'center'}); }catch(e){} }
    setTimeout(function(){ positionTour(el); }, 130);
  };
  if(s.tab && tab!==s.tab){ go(s.tab); setTimeout(run, 90); } else run();
}
function positionTour(el){
  var host=document.getElementById('tour');
  if(!host){ host=document.createElement('div'); host.id='tour'; document.body.appendChild(host); }
  host.className='show';
  var s=TOUR[tourStep];
  var vw=window.innerWidth, vh=window.innerHeight, pad=8;
  var r=el&&el.getBoundingClientRect?el.getBoundingClientRect():{top:vh/2-40,left:16,width:vw-32,height:80};
  if(!r.width && !r.height){ r={top:vh/2-40,left:16,width:vw-32,height:80}; }
  var hole='<div class="tourhole" style="top:'+(r.top-pad)+'px;left:'+(r.left-pad)+'px;width:'+(r.width+pad*2)+'px;height:'+(r.height+pad*2)+'px"></div>';
  var below=(r.top+r.height+220)<vh;
  var tipTop=below?(r.top+r.height+pad+12):(r.top-pad-12);
  var tip='<div class="tourtip'+(below?'':' above')+'" style="top:'+tipTop+'px">'+
    '<div class="tt">'+esc(s.title)+'</div><div class="tb">'+esc(s.body)+'</div>'+
    '<div class="tnav"><span class="tprog">'+(tourStep+1)+' / '+TOUR.length+'</span>'+
    '<button class="btn small" onclick="endTour()">Skip</button>'+
    (tourStep>0?'<button class="btn small" onclick="tourPrev()">◀ Back</button>':'')+
    '<button class="btn small go" onclick="tourNext()">'+(tourStep===TOUR.length-1?'Done ✓':'Next ▶')+'</button></div></div>';
  host.innerHTML=hole+tip;
}
var tourDir=1;   // which way a skipped stop moves on (Back walks back over it)
function tourNext(){ tourDir=1; tourStep++; showTourStep(); }
function tourPrev(){ tourDir=-1; tourStep--; showTourStep(); }
function endTour(done){
  var h=document.getElementById('tour'); if(h){ h.className=''; h.innerHTML=''; }
  if(done===true){ toast('🎉 <span class="p">You’re all set. Go clear a quest!</span>'); go('today'); }
}

function exportSave(){
  var blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
  var a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='scalemylife-save-'+RPG.todayKey()+'.json'; a.click();
}
/* Import replaces the hero, so it asks first and names both heroes. The
   file is untrusted: its hero name goes through esc() like any other text,
   and RPG.migrate repairs the rest only once you say yes. */
function importSave(input){
  var f=input.files[0]; if(!f) return;
  var r=new FileReader();
  r.onload=function(){
    var s=null; try{ s=JSON.parse(r.result); }catch(e){}
    if(!s || typeof s!=='object' || !s.hero){ toast('<span class="h">That file is not a valid save</span>','dmg'); return; }
    var lv=Math.floor(Number(s.hero.level)); if(!isFinite(lv)||lv<1) lv=1;
    askConfirm({ icon:'⬆', title:'Replace your hero with this save?',
      body:'<b>'+esc(String(s.hero.name||'Hero'))+', Lv.'+lv+'</b> takes the place of <b>'+esc(state.hero.name)+', Lv.'+state.hero.level+'</b>. Export your current save first if you might want it back.',
      ok:'Import it', danger:true, onOk:function(){
        try{ state=RPG.migrate(s); persist(); applyTheme(); closeModal(); render(); toast('<span class="p">Save imported</span>'); }
        catch(e){ toast('<span class="h">That file is not a valid save</span>','dmg'); }
      }});
  };
  r.readAsText(f);
  try{ input.value=''; }catch(e){}   // so the same file can be picked again after a Cancel
}
/* two questions, as before: the second one is the point of no return */
function resetAll(){
  askConfirm({ title:'Delete all progress?', body:'Your hero, quests, habits and history go, and you start over.', ok:'Continue', danger:true, onOk:function(){
    askConfirm({ title:'Really delete everything?', body:'This can’t be undone, unless you exported a backup (Export save, just above).', ok:'Delete everything', cancel:'Keep my save', danger:true, onOk:function(){
      localStorage.removeItem(RPG.KEY); state=null; closeModal(); boot();
    }});
  }});
}
/* safety net: before any cloud save is adopted we stash the previous one under
   KEY.pre-cloud. This lets the user roll back if a sync loaded the wrong side. */
function hasPreCloudBackup(){ try{ return !!localStorage.getItem(RPG.KEY+'.pre-cloud'); }catch(e){ return false; } }
function restorePreCloud(){
  var raw; try{ raw=localStorage.getItem(RPG.KEY+'.pre-cloud'); }catch(e){}
  if(!raw){ toast('<span class="h">No previous save to restore</span>','dmg'); return; }
  var prev; try{ prev=JSON.parse(raw); }catch(e){}
  if(!prev||!prev.hero){ toast('<span class="h">Backup is unreadable</span>','dmg'); return; }
  askConfirm({ icon:'↩', title:'Restore your previous save?', body:'The save from just before your last sync (<b>'+esc(prev.hero.name||'Hero')+', Lv.'+esc(String(prev.hero.level||1))+'</b>) comes back, and the one you have now is kept as the backup, so you can swap back.', ok:'Restore it', onOk:function(){
    localStorage.setItem(RPG.KEY+'.pre-cloud', JSON.stringify(state)); // swap so a mistaken restore is itself undoable
    state=RPG.migrate(prev); persist(); applyTheme(); render(); openSettings();
    toast('↩ <span class="p">Previous save restored</span>');
  }});
}

/* ---------- tutorial ---------- */
var TUT=[
  {icon:'🎮',title:'YOUR LIFE IS THE GAME',body:'ScaleMyLife turns real life into a game (an "RPG" - a role-playing game where a character grows stronger over time). Here, that character is you. Doing real things - tasks, habits, focused study - earns points. The more you do, the more your character levels up.'},
  {icon:'⭐',title:'XP, LEVELS & COINS',body:'XP means "experience points" - you earn them for every task you finish, and enough XP bumps you up a level (and a rank, from E all the way to SS). You also earn coins, which you spend on real-world treats you choose yourself - guilt-free, because you earned them.'},
  {icon:'❤️',title:'HABITS & HP',body:'HP means "health points" - your energy bar. Good habits build streaks. Bad habits you want to quit are treated like monsters: each time you slip and log it honestly, they knock down your HP. Rest and good sleep heal it back. If your HP ever hits zero you are Defeated - you lose some coins and earn less until you rest and rise, but you never lose your levels or progress. Being honest is what makes it all work.'},
  {icon:'⏳',title:'FOCUS & THE MARKET',body:'The Focus tab runs a "Pomodoro" timer - a simple technique of working in focused blocks (say 25 minutes) with short breaks between. You get paid in XP and coins for every minute you focus. Spend those coins in the Market on rewards you set yourself.'},
  {icon:'🏠',title:'EVERY DAY',body:'The Today tab is your home base: daily tasks, habit check-ins and quick actions in one place. Log your mood and sleep and keep your daily streak alive - each day in a row multiplies all your XP, up to 1.5 times. That is the whole loop. Ready?'}
];
function tut(i){
  var m=$('#modal'); m.className='modal show';
  var t=TUT[i], last=i===TUT.length-1;
  m.innerHTML='<div class="box" style="text-align:center"><div class="tutbig">'+t.icon+'</div>'+
    '<h2 style="justify-content:center">'+t.title+'</h2>'+
    '<div style="font-size:14.5px;line-height:1.6;color:var(--ink)">'+t.body+'</div>'+
    '<div class="tdots">'+TUT.map(function(_,j){return '<i class="'+(j===i?'on':'')+'"></i>';}).join('')+'</div>'+
    '<div class="setrow" style="margin-top:14px">'+
    '<button class="btn" onclick="tutSkip()">Skip</button>'+
    (i>0?'<button class="btn" onclick="tut('+(i-1)+')">◀ Back</button>':'')+
    '<button class="btn go" onclick="'+(last?'tutSkip()':'tut('+(i+1)+')')+'">'+(last?(state?'Done ✓':'▶ Create my hero'):'Next ▶')+'</button>'+
    '</div></div>';
}
function tutSkip(){ if(state){ closeModal(); } else { onboarding(); } }

/* ---------- onboarding: the four-step wizard ----------
   boot() opens this when there is no save. Steps: 1 hero, 2 day (time,
   struggle, game intensity, each explained in plain words), 3 plate (the
   capture sheet: packs and a list of what is really going on), 4 board
   (everything Sage will set up, grouped by where it came from, as toggles)
   with the Start button, which is createHero(). There is no path step any
   more: the plate step personalises the board far better, so every new
   board starts from the Balanced preset ('general'). Each tap re-renders
   the current step (onboarding(obStep)), so every pick lives in the
   module-level `ob` object, not in the DOM: a re-render that read its values
   back from the DOM would lose them. The plate step keeps its state in `cap`
   (see "capture" further down), which is why going Back and forward again
   shows the same text and cards.

   What is NOT here any more, on purpose: a rewards step (the Market opens
   later with its own moment and its own suggestions), a Ready screen, and
   the automatic tour. A new hero starts with a small game and each system
   introduces itself when it opens (see STAGES in core.js). The tour is still
   in Settings.

   Three picks are still owned by older variables because the controls that
   write them are shared with the Character sheet: pickedAv (the avatar
   picker), pickedTheme (previewTheme, also read by applyTheme before a save
   exists) and pickedPaths (always Balanced now; togglePath stays for older
   code paths). obSync() copies those three into `ob` before every
   render and inside createHero, so createHero reads one object. If you add a
   pick, add it to obFresh() as well or it will leak into the next hero after
   a reset. */
/* Three steps: hero, your day, your plate. The old fourth step ("Your
   board") only repeated the plate, so the plate step now holds everything,
   the starter set included, and every card on it can be edited there. */
var OB_STEPS=3;
/* Game intensity, written for someone who has never seen the app: no word
   here (HP, monster) is assumed known. Keep it in step with INTENSITY, the
   Settings version further down. */
var OB_MODES=[
  ['calm','🌿','Calm','Just progress. Tasks and habits earn XP and levels, and nothing can go wrong.'],
  ['classic','⚔️','Classic','A health bar from level 3. Bad habits become monsters: a slip costs health, rest brings it back. Run out and you earn less for a while.'],
  ['hardcore','💀','Hardcore','Classic with real stakes: running out of health also costs half your coins.']
];
var OB_MINUTES=[[15,'15 min'],[30,'30 min'],[60,'1 hour or more']];
/* what the time answer changes: the size of Sage's morning plan (draftTarget
   in core.js: 3, 4 or 5 picks) and how many daily quests start switched on
   (obBudget below). Keep the numbers here in step with those two. */
var OB_MINUTE_HINT={15:'Sage suggests 3 small things each morning, and you start with 2 daily quests.',
  30:'Sage suggests 4 things each morning, and you start with 3 daily quests.',
  60:'Sage suggests 5 things each morning, and you start with every daily quest.'};
var OB_STRUGGLES=[['phone','Phone'],['procrastination','Procrastination'],['sleep','Sleep'],['junk','Junk food'],
  ['gaming','Gaming'],['spending','Spending'],['workout','Skipping workouts'],['none','Nothing in particular']];
/* the monster (bad habit to fight) a struggle adds. The ids are stored on
   state.settings.onboard.struggle and the Rewards screen matches on them, so
   renaming an id here means renaming it there too. */
var OB_MONSTERS={phone:'Doomscrolling',procrastination:'Putting off the hard task',sleep:'Late-night scrolling',junk:'Junk food binge',
  gaming:'Gaming instead of working',spending:'Impulse buying',workout:'Skipping the workout'};
/* edits: renames and difficulty changes to starter rows, keyed by
   kind+':'+the row's ORIGINAL title (like habitsOff and targets), so a
   rename never loses the row's other choices. createHero applies them. */
function obFresh(){ return {name:'',avatar:null,paths:['general'],theme:null,minutes:30,struggle:'none',intensity:'classic',habitsOff:{},questsOff:{},targets:{},edits:{}}; }
var ob=obFresh(), obStep=1, obSug=null;
function obSync(){
  ob.avatar=pickedAv||ob.avatar||'🧙';
  ob.paths=(pickedPaths&&pickedPaths.length?pickedPaths:['general']).slice();
  ob.theme=pickedTheme;
}
/* how many dailies start switched on for a time budget: 15 min two, 30 min
   three, 60 min all of them. Infinity is deliberate: "all" must stay true
   however many quests a blend of paths seeds. */
function obBudget(min){ return min===15?2:(min===30?3:Infinity); }
/* The suggestions ARE the board the picked paths would seed, read off a
   throwaway state. Running the real seeder keeps the board step in step with
   PATHS in core.js without a second copy of the presets. createHero runs the
   same function over the real state, so the row order shown is the row order
   kept: change the filter here and the two go out of sync. */
function obLists(st){
  var habits=[], quests=[], rewards=[], di=0;
  /* area: the life area's NAME, not its id. The preview board and the real
     hero get different ids for the same areas, and obCovers compares the two. */
  function area(id){ var n=''; st.skills.forEach(function(k){ if(k.id===id) n=k.name; }); return n; }
  st.habits.forEach(function(h){ if(h.type==='good') habits.push({id:h.id,title:h.title,target:h.target,area:area(h.skillId)}); });
  st.quests.forEach(function(q){ quests.push({id:q.id,title:q.title,diff:q.diff||'normal',recurring:!!q.recurring,di:q.recurring?di++:-1,area:area(q.skillId)}); });
  /* market items only, minus the protection items (Streak Shield): those are
     not "rewards you picked", the Rewards screen shows them under Protection */
  st.shop.forEach(function(s){ if(s.tab==='market'&&!s.special) rewards.push({id:s.id,title:s.title,price:s.price}); });
  /* skills: the life areas this blend of paths produces. The plate step reads
     them (capSkills) to guess an area for each task before a hero exists. */
  return {habits:habits,quests:quests,rewards:rewards,skills:st.skills};
}
function obSuggest(){ return obLists(RPG.seedPreset(RPG.newState('preview', ob.avatar||'🧙'), ob.paths)); }
/* Is a suggested item switched on? ob.<kind>Off[title] true means the user
   turned it off, false means turned it back on; absent means the default:
   habits on, dailies inside the time budget on. */
function obOn(kind,it,i){
  var off=ob[kind+'Off'], t=it.title;
  if(off && Object.prototype.hasOwnProperty.call(off,t)) return !off[t];
  if(obCovers(kind,it)) return false;
  if(kind==='quests') return it.di<0 || it.di<obBudget(ob.minutes);
  return true;
}
/* A starter habit, or a starter daily quest, starts switched off when the
   user's own list already has one of that kind in the same life area:
   whoever typed "Gym 3 times a week" does not also need "Workout / walk 30
   min" on day one. Returns the user's title (for the "you added" note) or ''.
   obCover is rebuilt from the plate every time the board step draws, and
   createHero reads the last one, which is the board the user just saw. A
   row the user ticks back on is decided by ob.<kind>Off before this runs. */
var obCover={habits:{},quests:{}};
function obCovers(kind,it){
  if(kind==='quests' && !it.recurring) return '';
  var m=obCover[kind];
  return (m && it.area && Object.prototype.hasOwnProperty.call(m,it.area)) ? m[it.area] : '';
}
function obCoverFrom(plate,skills){
  obCover={habits:{},quests:{}};
  plate.forEach(function(it){
    var k=it.kind==='habit'?'habits':it.kind==='daily'?'quests':null;
    if(!k || it.off) return;
    var a=''; skills.forEach(function(s){ if(s.id===it.skillId) a=s.name; });
    if(a && !Object.prototype.hasOwnProperty.call(obCover[k],a)) obCover[k][a]=it.title;
  });
}
/* the "you added" note on a starter row that obCovers switched off */
function obCoverNote(kind,it,i){
  var t=obCovers(kind,it);
  return (t && !obOn(kind,it,i)) ? 'Off: you added “'+esc(t)+'”' : '';
}
/* the toggles pass an index into obSug rather than the title, so no title
   ever lands inside an onclick attribute (an apostrophe would break it) */
function obToggle(kind,i){ var it=obSug&&obSug[kind]&&obSug[kind][i]; if(!it||!ob[kind+'Off']) return; ob[kind+'Off'][it.title]=obOn(kind,it,i); obRefresh(); }
function obToggleMonster(){ var t=OB_MONSTERS[ob.struggle]; if(!t) return; ob.habitsOff[t]=!ob.habitsOff[t]; obRefresh(); }
function obTarget(i,n){ var it=obSug&&obSug.habits[i]; if(!it) return; ob.targets[it.title]=n; obRefresh(); }
/* redraw just the starter set on the plate step, so the text box and the
   cards above keep their state (and the keyboard stays up on a phone) */
function obRefresh(){ if($('#obStarter')) obStarterRender(); else onboarding(obStep); }
/* ---- editing a starter row: rename it, or change a daily's difficulty ---- */
var obEditing=null;   // 'habits:2' while that row's editor is open
function obEdKey(kind,it){ return kind+':'+it.title; }
function obShown(kind,it){ var e=ob.edits[obEdKey(kind,it)]; return (e&&e.title&&e.title.trim())?e.title.trim():it.title; }
function obEdit(kind,i){
  var k=kind+':'+i; obEditing=obEditing===k?null:k; obRefresh();
  var f=$('#obEd'); if(f){ try{ f.focus(); f.select(); }catch(e){} }
}
/* typing stores the name without a redraw, so the cursor stays put */
function obRename(kind,i,v){ var it=obSug&&obSug[kind]&&obSug[kind][i]; if(!it) return; var k=obEdKey(kind,it); (ob.edits[k]=ob.edits[k]||{}).title=String(v).slice(0,80); }
function obDiff(kind,i,d){ var it=obSug&&obSug[kind]&&obSug[kind][i]; if(!it||!RPG.DIFF[d]) return; var k=obEdKey(kind,it); (ob.edits[k]=ob.edits[k]||{}).diff=d; obRefresh(); }
function obPick(key,val){ ob[key]=val; onboarding(obStep); }
function obNext(){
  if(obStep===1){
    if(!obNameCheck()){ var e=$('#obNameErr'); if(e) e.style.display=''; var i=$('#obName'); if(i) i.focus(); return; }
    ob.name=$('#obName').value.trim();
  }
  obKeepPack();
  onboarding(Math.min(OB_STEPS,obStep+1));
}
function obBack(){ onboarding(Math.max(1,obStep-1)); }
function obSkip(){ obKeepPack(); onboarding(OB_STEPS); }
/* Leaving the plate step with a pack's little form still open (a date or a
   name asked, "Add this plan" not pressed yet) used to drop the pack without
   a word. Tapping the pack was the intent, so it is added with whatever the
   form holds; both fields are optional. */
function obKeepPack(){ if(obStep===3 && cap && cap.packForm) capPackAdd(); }
/* one question on the Your day step: the question, its answers, and a line
   saying what the answer changes in the app */
function obQ(q,controls,hint){ return '<div class="obq"><div class="obqt">'+q+'</div>'+controls+(hint?'<div class="hint obqh">'+hint+'</div>':'')+'</div>'; }
function obModes(){
  return '<div class="obmodes" role="group" aria-label="Game intensity">'+OB_MODES.map(function(o){ var on=ob.intensity===o[0];
    return '<button type="button" class="obmode'+(on?' on':'')+'" aria-pressed="'+on+'" onclick="obPick(\'intensity\',\''+o[0]+'\')">'+
      '<span class="omi" aria-hidden="true">'+o[1]+'</span><span class="grow"><b>'+o[2]+(o[0]==='classic'?' <span class="omrec">Recommended</span>':'')+'</b><small>'+o[3]+'</small></span></button>';
  }).join('')+'</div>';
}
function obStruggleHint(){
  var mon=OB_MONSTERS[ob.struggle];
  if(!mon) return 'Nothing to track for now. You can add a bad habit any time from the Habits tab.';
  if(ob.intensity==='calm') return 'Calm has no monsters, so this only tunes the rewards Sage suggests. Pick Classic below to fight it.';
  return 'Sage adds “'+esc(mon)+'” as a bad habit to fight. When you slip, you log it honestly; every clean day builds a streak. It also tunes the rewards Sage suggests.';
}
function obGroup(head,sub,rows){
  return '<section class="obgroup"><div class="obghead">'+head+'</div>'+(sub?'<div class="obgsub">'+sub+'</div>':'')+'<div class="oblist">'+rows+'</div></section>';
}
function obDots(step){
  var h='';
  for(var j=1;j<=OB_STEPS;j++) h+='<i class="'+(j<step?'done':(j===step?'on':''))+'"></i>';
  return '<div class="tdots" role="img" aria-label="'+(step>OB_STEPS?'All steps done':'Step '+step+' of '+OB_STEPS)+'">'+h+'</div>';
}
function obChips(key,opts){
  return '<div class="obchips" role="group">'+opts.map(function(o){ var on=ob[key]===o[0], v=typeof o[0]==='number'?o[0]:'\''+o[0]+'\'';
    return '<button type="button" class="chip'+(on?' on':'')+'" aria-pressed="'+on+'" onclick="obPick(\''+key+'\','+v+')">'+o[1]+'</button>'; }).join('')+'</div>';
}
/* weekly target chips under a habit: 3x, 5x, daily, plus the preset's own
   value when it is none of those (Meal prep starts at 2x), so what is shown
   is always what the engine will use */
function obTargets(i,it){
  var cur=ob.targets[it.title]||it.target||7, vals=[3,5,7];
  if(vals.indexOf(cur)<0) vals.push(cur);
  vals.sort(function(a,b){ return a-b; });
  return '<div class="obchips targets" role="group" aria-label="Times per week">'+vals.map(function(n){ var on=n===cur;
    return '<button type="button" class="chip'+(on?' on':'')+'" aria-pressed="'+on+'" onclick="obTarget('+i+','+n+')">'+(n===7?'daily':n+'x')+'</button>'; }).join('')+'</div>';
}
/* One starter row: the tick (drop it), the name, a pencil that opens the
   editor (rename; difficulty for a daily), and a habit's weekly target.
   Only `kind` (a constant) and the index go into the onclick handlers. */
function obRow(kind,i,it,on,meta){
  var name=obShown(kind,it), editing=obEditing===kind+':'+i;
  var e=ob.edits[obEdKey(kind,it)]||{}, d=e.diff||it.diff;
  if(kind==='quests'&&d&&RPG.DIFF[d]) meta=(meta?meta+' · ':'')+RPG.DIFF[d].label;
  var editor='';
  if(editing){
    editor='<div class="obeditor"><input id="obEd" maxlength="80" value="'+esc(name)+'" aria-label="Name" '+
      'oninput="obRename(\''+kind+'\','+i+',this.value)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();obEdit(\''+kind+'\','+i+')}">'+
      (kind==='quests'?'<div class="obchips" role="group" aria-label="Difficulty">'+Object.keys(RPG.DIFF).map(function(k){ var o=k===(d||'normal');
        return '<button type="button" class="chip'+(o?' on':'')+'" aria-pressed="'+o+'" onclick="obDiff(\''+kind+'\','+i+',\''+k+'\')">'+RPG.DIFF[k].label+'</button>'; }).join('')+'</div>':'')+
      '<button type="button" class="btn small go" onclick="obEdit(\''+kind+'\','+i+')">Done</button></div>';
  }
  return '<div class="obitem'+(on?' on':'')+(editing?' editing':'')+'">'+
    '<div class="obrowline"><button type="button" class="obtog" aria-pressed="'+on+'" onclick="obToggle(\''+kind+'\','+i+')">'+
      '<span class="obbox">'+svgIcon('check','sm')+'</span><span class="obname">'+esc(name)+'</span>'+(meta?'<span class="obmeta">'+meta+'</span>':'')+'</button>'+
    '<button type="button" class="btn ghost small obedit" aria-label="Rename or change '+esc(name)+'" aria-expanded="'+editing+'" onclick="obEdit(\''+kind+'\','+i+')">'+svgIcon('pencil','sm')+'</button></div>'+
    editor+(kind==='habits'&&on?obTargets(i,it):'')+'</div>';
}
/* the starter set, drawn into #obStarter on the plate step by capRender */
function obStarterHtml(){
  var mon=OB_MONSTERS[ob.struggle], calm=ob.intensity==='calm';
  return obGroup('🌱 Starter set','A few basics so day one is not empty. Untick or rename any of them.',
    '<div class="obsub">Habits</div><div class="oblist">'+obSug.habits.map(function(it,i){ return obRow('habits',i,it,obOn('habits',it,i),obCoverNote('habits',it,i)); }).join('')+'</div>'+
    (mon&&!calm?'<div class="obsub">Bad habit to fight</div><div class="oblist"><div class="obitem'+(ob.habitsOff[mon]?'':' on')+'"><div class="obrowline">'+
      '<button type="button" class="obtog" aria-pressed="'+!ob.habitsOff[mon]+'" onclick="obToggleMonster()">'+
      '<span class="obbox">'+svgIcon('check','sm')+'</span><span class="obname">'+esc(mon)+'</span><span class="obmeta">from level 3</span></button></div></div></div>':'')+
    '<div class="obsub">Daily quests</div><div class="oblist">'+obSug.quests.map(function(it,i){ return obRow('quests',i,it,obOn('quests',it,i),obCoverNote('quests',it,i)||(it.recurring?'Daily':'')); }).join('')+'</div>');
}
function obStarterRender(){
  var el=$('#obStarter'); if(!el||!obSug) return;
  /* a starter habit or daily in a life area the plate already covers starts
     off (obCovers): recomputed from the cards on every redraw */
  obCoverFrom(cap?(cap.items||[]):[], obSug.skills);
  el.innerHTML=obStarterHtml();
}
function obThemesHtml(){
  return '<div class="obthemes">'+Object.keys(THEMES).map(function(k){ var t=THEMES[k];
    return '<button type="button" class="obtheme'+((pickedTheme||'dungeon')===k?' on':'')+'" onclick="previewTheme(\''+k+'\')" aria-pressed="'+((pickedTheme||'dungeon')===k)+'">'+
      '<span class="sw" style="background:'+t.bg+'"><i style="background:'+t.panel+'"></i><i style="background:'+t.accent+'"></i></span>'+esc(t.name)+'</button>';
  }).join('')+'</div>';
}
var obTracked=0;   // last onboarding step sent to analytics, so re-renders don't repeat it
function onboarding(step){
  obStep=Math.max(1,Math.min(OB_STEPS,step||1)); obSync();
  if(obStep!==obTracked){ obTracked=obStep; track('onboarding_step',{step:obStep}); }
  pickedAv=pickedAv||'🧙';
  /* the plate step owns `cap`; it is created once per wizard run and survives
     Back and Continue. Leaving the step stops a running microphone. */
  if(!cap) cap=capFresh();
  capStop();
  var s=obStep, title='', copy='', body='', nav='', mon=OB_MONSTERS[ob.struggle];
  if(s===1){
    title='Your hero'; copy='Name your character and pick a look.';
    body='<input id="obName" placeholder="Hero name" maxlength="24" autocomplete="off" enterkeyhint="next" value="'+esc(ob.name)+'" oninput="obNameCheck()" onkeydown="if(event.key===\'Enter\'){event.preventDefault();obNext();}">'+
      '<div class="hint" id="obNameErr" style="color:var(--danger);display:none">Give your hero a name to continue.</div>'+
      '<div class="flabel">Avatar</div>'+avPickerHtml('onboarding')+
      '<div class="hint">More heroes open as you level up.</div>'+
      '<div class="flabel">Look</div>'+obThemesHtml();
  } else if(s===2){
    title='Your day'; copy='Three quick questions so Sage can plan days that fit you.';
    body=obQ('How much time can you give your goals on a normal day?',obChips('minutes',OB_MINUTES),OB_MINUTE_HINT[ob.minutes]||'')+
      obQ('What gets in your way the most?',obChips('struggle',OB_STRUGGLES),obStruggleHint())+
      obQ('How much game do you want?',obModes(),'You can change this any time in Settings.');
  } else {
    /* The whole board on one step: the plate (type a task, tap a pack) on
       the left, every card on the right, the starter set included. On a
       phone the two columns stack (.obsplit in styles.css; .obplate is an older, unrelated rule). */
    obSug=obSuggest();
    title='What is on your plate?'; copy='Type your tasks or tap a pack. Everything ticked goes on your board.';
    body='<div class="obsplit"><div class="obpin">'+capBody('wizard')+'</div>'+
      '<div class="obpout"><div class="capmeta"><span id="capCount" aria-live="polite"></span></div>'+
      '<div id="capList" class="caplist"></div><div id="obStarter"></div></div></div>';
  }
  /* The first-run stage (the product-design review): not a sheet over an
     empty app but a screen of its own, on the intro's mosaic. The wordmark
     and progress sit on top, the step in .obmain, and every action in .obfoot,
     pinned to the bottom so Continue is always in reach. Skip lives in that
     bar, not at the top: the modal focuses its first control, and a Skip up
     there would be one stray Enter away. .obstage on #modal is what styles it
     (styles.css "onboarding stage"); closeModal() resets the class, so no
     other dialog carries it. Ids and classes the tests use are unchanged. */
  var top='<div class="obtop">'+(window.PX?PX.text('SCALE MY LIFE','obmark'):'')+obDots(s)+'</div>';
  var back='<button type="button" class="btn ghost" onclick="obBack()">'+svgIcon('chevron-left','sm')+' Back</button>';
  var row=s===OB_STEPS
    ? back+'<button class="btn go wide" id="obStart" onclick="createHero()">Start my adventure</button>'
    : (s>1?back+'<button type="button" class="btn ghost" onclick="obSkip()">Skip</button>':'')+
      '<button class="btn go wide" id="obNext" onclick="obNext()">Continue</button>';
  nav='<div class="obfrow">'+row+'</div>'+
    /* step 1 only: a returning player signs in instead of making a hero */
    (s===1&&authAvailable()?'<div class="obnav obacct"><button type="button" class="btn ghost" onclick="openAuth(\'signin\',\'wizard\')">I already have an account</button></div>':'');
  var m=$('#modal'); m.className='modal show obstage';
  m.innerHTML='<div class="box obwiz'+(s===3?' obplatestep':'')+'"><div class="obmain">'+top+'<h2>'+title+'</h2>'+
    (copy?'<p class="obcopy">'+copy+'</p>':'')+body+'</div><div class="obfoot">'+nav+'</div></div>';
  if(s===1){ var inp=$('#obName'); if(inp && !inp.value) inp.focus(); obNameCheck(); }
  if(s===3) capRender();
}
function previewTheme(k){
  if(!THEMES[k]) return;
  pickedTheme=k; ob.theme=k; applyTheme();
  var btns=document.querySelectorAll('.modal .obthemes .obtheme'), keys=Object.keys(THEMES);
  for(var i=0;i<btns.length;i++){ var on=keys[i]===k; btns[i].className='obtheme'+(on?' on':''); btns[i].setAttribute('aria-pressed',on); }
}
/* Continue on step 1 waits for a non-blank name. Returns true when there is
   no name field on screen (later steps), so callers can use it as a plain
   "is the name fine" check. */
function obNameCheck(){
  var inp=$('#obName'), btn=$('#obNext'); if(!inp||!btn) return true;
  var ok=inp.value.trim().length>0; ob.name=inp.value;
  btn.disabled=!ok; btn.style.opacity=ok?'':'0.5'; btn.style.cursor=ok?'':'not-allowed';
  if(ok){ var e=$('#obNameErr'); if(e) e.style.display='none'; }
  return ok;
}
/* Turns `ob` into the real save. The board is seeded exactly as before and
   the picks are then applied through the engine's own actions (delete, edit,
   add): editing the arrays here directly would skip the bookkeeping those
   actions do. */
function createHero(){
  obKeepPack();   // a pack form still open on the plate step is kept, not dropped
  obSync();
  var inp=$('#obName');
  var raw=((inp?inp.value:ob.name)||'').trim();
  if(!raw){
    /* the name lives on step 1: if we are elsewhere, go back there so the
       error has an input to point at (inline error plus focus, as before) */
    if(!inp){ onboarding(1); inp=$('#obName'); }
    var e=$('#obNameErr'); if(e) e.style.display=''; obNameCheck(); if(inp) inp.focus(); return;
  }
  var n=raw, paths=ob.paths;
  state=RPG.seedPreset(RPG.newState(n,ob.avatar||'🧙'), paths);
  var L=obLists(state);
  L.habits.forEach(function(it,i){
    if(!obOn('habits',it,i)){ A.deleteHabit(state,it.id); return; }
    var e=ob.edits['habits:'+it.title]||{}, o={};
    if(ob.targets[it.title]) o.target=ob.targets[it.title];
    if(e.title && e.title.trim()) o.title=e.title;
    if(o.target||o.title) A.editHabit(state,it.id,o);
  });
  L.quests.forEach(function(it,i){
    if(!obOn('quests',it,i)){ A.deleteQuest(state,it.id); return; }
    var e=ob.edits['quests:'+it.title];
    if(e) A.editQuest(state,it.id,{title:e.title,diff:e.diff});   // editQuest ignores an empty title or an unknown difficulty
  });
  /* The path's rewards all stay on the shelf. Nobody picks them here any
     more: the Market is closed on day one and opens with them already in it. */
  A.setIntensity(state, ob.intensity||'classic');
  var mon=OB_MONSTERS[ob.struggle];
  if(mon && state.settings.intensity!=='calm'){
    /* a path may already seed the same monster (Doomscrolling): keep that one
       rather than adding a twin, and drop it if the user switched the row off */
    var twins=state.habits.filter(function(h){ return h.type==='bad'&&h.title.toLowerCase()===mon.toLowerCase(); });
    if(ob.habitsOff[mon]) twins.forEach(function(h){ A.deleteHabit(state,h.id); });
    else if(!twins.length) A.addHabit(state,{title:mon,type:'bad'});
  }
  /* The plate. The cards were drawn against throwaway life areas (no hero
     existed yet), so they are rebuilt here against the real ones before being
     added. Same text, same corrections, real ids. */
  if(cap){
    var plate=capBuild(state.skills).filter(function(it){ return !it.off; });
    if(plate.length) A.addCaptured(state, plate);
  }
  capStop(); cap=null;
  /* A hero made here plays the staged game: a small first day, the rest of
     the systems arriving as events (STAGES in core.js). Delete this line and
     every new hero gets all fifteen systems at once again. */
  state.stage={on:true,got:{}};
  /* the Rewards screen and the Daily Draft read this; keep exactly this shape */
  state.settings.onboard={paths:paths.slice(),struggle:ob.struggle,minutes:ob.minutes};
  if(ob.theme&&THEMES[ob.theme]) state.settings.theme=ob.theme;
  pickedAv=null; pickedTheme=null; pickedPaths=['general']; ob=obFresh(); obStep=1; obSug=null; obEditing=null;
  hudPrev=null;
  RPG.addLog(state,'🎮','A new adventure begins. Welcome, '+n+'!');
  persist(); applyTheme(); closeModal(); render(); confetti();
  track('hero_created',{paths:paths.join(',')});
  /* No tour here. Today opens on Sage's draft, which is the next thing to do,
     and each system explains itself the day it opens. */
}
/* ====================================================================
   Sage as game master (UI)
   --------------------------------------------------------------------
   Everything in this section is the user-facing side of the engine block
   with the same name in core.js. The split is strict: core.js decides
   (what a sentence means, what today's plan should be, which system
   opens when); this file only draws those decisions and passes the
   user's taps back through RPG.actions. If a rule about WHAT happens
   seems to be missing here, it is in core.js.

   Contents, in order: hero skins by level, the capture sheet, the Daily
   Draft and the plan, the day-won and now-open ceremonies, the Evening
   Debrief helpers, the "what opens next" pieces, game intensity.
   ==================================================================== */

/* ---------- hero skins that open with level ----------
   The level a designed hero becomes wearable. Six are free from the start;
   the rest arrive one at a time, the rarer-looking ones last, so a level-up
   regularly hands over something to wear. Only heroes on the staged game see
   locks: a save from before stages keeps all sixteen (skinLocked returns false
   for it), and whatever a hero already wears is never taken away.
   To move a skin, change its number. A skin missing from this table is free. */
var SKIN_LEVEL={'@knight':1,'@mage':1,'@rogue':1,'@ranger':1,'@monk':1,'@bard':1,
  '@witch':2,'@druid':3,'@pirate':4,'@viking':5,'@alchem':6,'@paladin':8,'@valkyr':10,'@robot':12,'@samurai':15,'@kitsune':20};
function skinNeed(k){ return SKIN_LEVEL[k]||1; }
function skinLocked(k){
  var need=skinNeed(k);
  if(need<=1) return false;
  if(!state) return true;                    // the wizard, before a hero exists: starters only
  /* every hero earns them by level, older saves included: the hero a save
     already wears stays wearable */
  return state.hero.level<need && state.hero.avatar!==k;
}
/* the skins that open exactly at this level, for the level-up screen */
function skinsAt(lv){
  if(!state || !RPG.staged(state) || lv<2) return [];
  return Object.keys(SKIN_LEVEL).filter(function(k){ return SKIN_LEVEL[k]===lv; });
}

/* ---------- capture: one button, no task types ----------
   The sheet behind the Add button. The user talks, pastes or types several
   things at once; RPG.parseDump turns the text into items and this draws
   them as cards whose chips can be tapped to change the guess.

   `cap` is the open sheet's state and is null when no sheet is open:
     text      what is in the box
     over      the user's corrections, keyed by item (see capBuild)
     packs     quest packs added, each {id,name,date}
     packForm  id of the pack whose little form is open, or null
     items     the cards as last drawn (handlers look items up by index here)
     rec       the running speech recognition, or null

   Corrections are stored separately from the items on purpose. The items are
   rebuilt from the text on every keystroke, so a correction written onto an
   item would be lost on the next letter typed. Keyed corrections survive.
   A life-area correction is stored by NAME, not id: the onboarding wizard
   uses this same code before a save exists, when ids are throwaway. */
var cap=null;
var CAP_KIND={side:['📌','Side quest'],daily:['🔁','Daily'],habit:['🌱','Habit'],main:['🏆','Main quest'],monster:['👾','Monster']};
var CAP_TARGETS=[7,5,3,2,1];
var CAP_DIFFS=['easy','normal','hard','epic'];
/* lines: tasks already added with Enter (or the Add button); text: what is
   still in the box; pick: the chip whose option list is open, {key,what};
   note: the "pack added" line, {pi,n,name} */
function capFresh(){ return {text:'',lines:[],over:{},packs:[],packForm:null,items:[],rec:null,base:'',seen:{},pick:null,note:null,editing:null,folder:'',fpick:false}; }
/* Calm has no monsters, so a "stop doomscrolling" is offered as a plain quest
   instead. Reads the wizard's pick when there is no hero yet. */
function capCalm(){ return state ? state.settings.intensity==='calm' : (ob.intensity==='calm'); }
function capKinds(){ return RPG.CAPTURE_KINDS.filter(function(k){ return k!=='monster' || !capCalm(); }); }
function capSkills(){ return state ? state.skills : ((obSug&&obSug.skills)||[]); }
function capMicOk(){ return !!(window.SpeechRecognition||window.webkitSpeechRecognition); }
function capHas(o,k){ return Object.prototype.hasOwnProperty.call(o,k); }
function capApply(it,o,skills,now){
  /* a rename from the card (capRename); the key stays the original text */
  if(capHas(o,'title') && String(o.title).trim()) it.title=String(o.title).trim().slice(0,80);
  if(o.diff && RPG.DIFF[o.diff]) it.diff=o.diff;
  if(capHas(o,'area')){ it.skillId=null; skills.forEach(function(k){ if(k.name===o.area) it.skillId=k.id; }); }
  if(o.target && it.kind==='habit') it.target=o.target;
  /* a pack's main quest takes its date from the pack (capPackDate re-plans
     its steps); any other dated card takes the date set on its chip */
  if(capHas(o,'due') && (it.kind==='side'||(it.kind==='main'&&!it.pack))) RPG.captureDue(it,o.due,now);
  /* Suggested steps are opt-in: a main quest arrives alone and its card
     offers "Add n suggested steps" (o.steps, set by capSteps). The engine
     only builds steps it is handed, so an empty list here means none are
     created. it.suggested keeps the list for the card to offer. The steps
     never carry a date (RPG pdSteps). */
  if(it.kind==='main' && it.steps && it.steps.length){ it.suggested=it.steps; if(!o.steps) it.steps=[]; }
  it.off=!!o.off;
}
/* The cards for the current text, packs and corrections, against a given set
   of life areas. Called on every change by capRender, and once more by
   createHero with the real hero's areas. */
function capBuild(skills){
  var now=new Date(), out=[];
  if(!cap) return out;
  RPG.parseDump(cap.lines.concat([cap.text]).join('\n'), now, skills).forEach(function(it){
    var key='t:'+it.text.toLowerCase(), o=cap.over[key]||{};
    var want=o.kind || ((it.kind==='monster'&&capCalm())?'side':null);
    if(want==='monster'&&capCalm()) want='side';   // Calm has no monsters, even one picked by hand earlier
    if(want && want!==it.kind){ var re=RPG.captureItem(it.text, now, skills, want); if(re) it=re; }
    it.key=key; capApply(it,o,skills,now); out.push(it);
  });
  cap.packs.forEach(function(pk,pi){
    RPG.buildPack(pk.id,{name:pk.name,date:pk.date},now,skills).forEach(function(it,i){
      if(it.kind==='monster' && capCalm()) return;
      it.key='p:'+pi+':'+i; it.pack=pk.id; it.packIndex=pi;
      capApply(it,cap.over[it.key]||{},skills,now); out.push(it);
    });
  });
  return out;
}
function capDateLabel(due){
  var d=new Date(due+'T00:00:00');
  return isNaN(d.getTime()) ? due : d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
}
/* One card. data-i and data-w are how capRefocus finds the chip that was just
   tapped after the list is redrawn; without them a keyboard user would be
   thrown back to the top of the sheet on every change. Chips on a pack card
   show its type as plain text: a pack is a planned set, and turning its main
   quest into a habit would leave the rest of the pack making no sense. */
function capCard(it,i){
  var K=CAP_KIND[it.kind], sk=null, chips='', extra='';
  capSkills().forEach(function(k){ if(k.id===it.skillId) sk=k; });
  var open=cap.pick&&cap.pick.key===it.key?cap.pick.what:null;
  /* a chip that opens its list of options; the ▾ says there is a list */
  function chip(what,cls,label,aria){
    return '<button type="button" class="capchip '+cls+(open===what?' open':'')+'" data-w="'+what+'" aria-expanded="'+(open===what)+'" onclick="capPickOpen('+i+',\''+what+'\')" aria-label="'+aria+'. Tap to choose">'+label+svgIcon('chevron-down','sm')+'</button>';
  }
  chips+=it.pack
    ? '<span class="capchip kind">'+K[0]+' '+K[1]+'</span>'
    : chip('kind','kind',K[0]+' '+K[1],'Type: '+K[1]);
  if(it.kind==='side'||it.kind==='daily') chips+=chip('diff',it.diff,RPG.DIFF[it.diff].label,'Difficulty: '+RPG.DIFF[it.diff].label);
  if(it.kind==='habit'){ var often=it.target>=7?'Every day':it.target+'× a week'; chips+=chip('target','',often,'How often: '+often); }
  if(it.kind!=='monster') chips+=chip('area',sk?'area':'',sk?esc(sk.icon)+' '+esc(sk.name):'No area','Life area: '+(sk?esc(sk.name):'none'));
  if(it.kind==='daily' && it.days && it.days.length)
    chips+='<span class="capchip">'+MON_ORDER.filter(function(n){return it.days.indexOf(n)>=0;}).map(function(n){return DOW[n];}).join(' ')+'</span>';
  if(it.kind==='side'||it.kind==='main'){
    var dl=it.due?capDateLabel(it.due):'';
    /* the real date input is stretched invisibly over the chip, so a tap on
       the chip opens the phone's own date picker. On a pack's main quest the
       date belongs to the pack: changing it re-plans every step. */
    var onch=(it.pack&&it.kind==='main')?'capPackDate('+it.packIndex+',this.value)':'capDue('+i+',this.value)';
    chips+='<label class="capchip date'+(dl?'':' bare')+'" data-w="due" title="'+(dl?'Change the date':'Add a date')+'">'+svgIcon('calendar','sm')+(dl?'<span>'+dl+'</span>':'')+'<input type="date" min="'+RPG.todayKey()+'" value="'+(it.due||'')+'" aria-label="'+(dl?'Due date':'Add a due date')+'" onchange="'+onch+'"></label>';
  }
  var picker='';
  if(open){
    var opts=capOpts(open), cur=capCur(open,it,sk);
    picker='<div class="cappick" role="group" aria-label="Choose">'+opts.map(function(o,j){ var on=String(o[0])===String(cur);
      return '<button type="button" class="'+(on?'on':'')+'" aria-pressed="'+on+'" onclick="capPickSet('+i+',\''+open+'\','+j+')">'+o[1]+'</button>'; }).join('')+'</div>';
  }
  if(it.kind==='main' && it.suggested && it.suggested.length) extra=capStepsOffer(it,'capSteps('+i+')');
  if(it.kind==='monster' && !sysOn('stakes'))
    extra='<div class="capsteps">Stays out of sight until monsters appear at level 3</div>';
  /* .new plays the slide-in once per card: the list is redrawn on every
     keystroke and every chip tap, and replaying it each time made the whole
     list blink */
  var fresh=!cap.seen[it.key]; cap.seen[it.key]=1;
  return '<div class="capcard'+(it.off?' off':'')+(fresh?' new':'')+'" data-i="'+i+'">'+
    '<button type="button" class="capbox" data-w="box" aria-pressed="'+(!it.off)+'" aria-label="Include: '+esc(it.title)+'" onclick="capToggle('+i+')">'+svgIcon('check','sm')+'</button>'+
    /* the name is a button that turns into a text box: rename in place */
    '<div class="grow">'+(cap.editing===i
      ?'<input class="captitlein" id="capTitleIn" maxlength="80" value="'+esc(it.title)+'" aria-label="Name" '+
        'onkeydown="if(event.key===\'Enter\'){event.preventDefault();capRename('+i+',this.value)}else if(event.key===\'Escape\'){event.stopPropagation();cap.editing=null;capRender()}" onblur="capRename('+i+',this.value)">'
      :'<div class="captitle" role="button" tabindex="0" title="Rename" onclick="capEditTitle('+i+')" onkeydown="if(event.key===\'Enter\'){event.preventDefault();capEditTitle('+i+')}">'+esc(it.title)+svgIcon('pencil','sm')+'</div>')+
    '<div class="capchips">'+chips+'</div>'+picker+extra+'</div></div>';
}
/* The choices behind each chip, as [value, label]. Labels can hold a life
   area's own name, which is why they are escaped. */
function capOpts(what){
  if(what==='kind') return capKinds().map(function(k){ return [k, CAP_KIND[k][0]+' '+CAP_KIND[k][1]]; });
  if(what==='diff') return CAP_DIFFS.map(function(d){ return [d, RPG.DIFF[d].label]; });
  if(what==='target') return CAP_TARGETS.map(function(n){ return [n, n>=7?'Every day':n+'× a week']; });
  if(what==='area') return [['','No area']].concat(capSkills().map(function(k){ return [k.name, esc(k.icon)+' '+esc(k.name)]; }));
  return [];
}
function capCur(what,it,sk){ return what==='kind'?it.kind:what==='diff'?it.diff:what==='target'?it.target:(sk?sk.name:''); }
function capPickOpen(i,what){
  var it=cap&&cap.items[i]; if(!it) return;
  cap.pick=(cap.pick&&cap.pick.key===it.key&&cap.pick.what===what)?null:{key:it.key,what:what};
  cap.fpick=false; capRender();
  var first=document.querySelector('#capList [data-i="'+i+'"] .cappick button.on')||document.querySelector('#capList [data-i="'+i+'"] .cappick button');
  if(first&&first.focus){ try{ first.focus(); }catch(e){} } else capRefocus(i,what);
}
function capPickSet(i,what,j){
  var x=capOver(i); if(!x) return;
  var o=capOpts(what)[j]; if(!o) return;
  if(what==='kind'){ x.o.kind=o[0]; delete x.o.target; }
  else if(what==='diff') x.o.diff=o[0];
  else if(what==='target') x.o.target=o[0];
  else if(what==='area') x.o.area=o[0];
  cap.pick=null; capRender(); capRefocus(i,what);
}
/* Redraws the parts of the sheet that change (the cards and the Add button)
   and never the text box: rewriting the box while someone types would throw
   the cursor to the end on every letter. */
function capRender(){
  if(!cap) return;
  cap.items=capBuild(capSkills());
  var list=$('#capList'); if(!list) return;
  var html='', lastPack=-1;
  cap.items.forEach(function(it,i){
    if(it.pack && it.packIndex!==lastPack){
      lastPack=it.packIndex;
      var pk=RPG.packById(it.pack), pm=cap.packs[it.packIndex]||{};
      html+='<div class="cappackhead'+(cap.note&&cap.note.pi===it.packIndex?' flash':'')+'" data-pack="'+it.packIndex+'"><span>'+pk.icon+' '+esc(pk.name)+(pm.name?' · '+esc(pm.name):'')+'</span>'+
        '<button type="button" class="btn ghost small" aria-label="Remove the '+esc(pk.name)+' pack" onclick="capPackRemove('+it.packIndex+')">'+svgIcon('x','sm')+'</button></div>';
    }
    html+=capCard(it,i);
  });
  list.innerHTML=html || (cap.text.trim()?'<div class="capempty">Nothing Sage can turn into a task yet. Keep going.</div>':'');
  var note=$('#capNote');
  if(note) note.innerHTML=cap.note?'<div class="capnote">'+svgIcon('check','sm')+'<span><b>'+esc(cap.note.name)+'</b> added: '+cap.note.n+' item'+(cap.note.n===1?'':'s')+' in your list below.</span>'+
    '<button type="button" class="btn ghost small" onclick="capSeePack()">See them</button></div>':'';
  var n=cap.items.filter(function(it){return !it.off;}).length;
  capFileDraw();
  var f=capFolder(), nf=capFileable().length, go='Nothing to add yet';
  if(n) go=(f&&nf)?(nf===n?'Add '+n+' to '+esc(capShort(f.name)):'Add '+n+' ('+nf+' in '+esc(capShort(f.name))+')'):'Add '+n+' to my board';
  var foot=$('#capFoot');
  if(foot) foot.innerHTML='<button class="btn go wide" id="capGo"'+(n?'':' disabled')+' onclick="capAdd()">'+go+'</button>';
  var cnt=$('#capCount'); if(cnt) cnt.textContent=n?n+' on the list':'';
  if(!state && $('#obStarter')) obStarterRender();
}
/* ---- File in: one folder for everything added from the sheet ----
   Main quests, side quests and dailies can sit in a folder; habits and
   monsters cannot (they live on the Habits tab), so the control only appears
   when a folder exists and at least one card on the list can be filed. The
   choice is made once for the whole list rather than per card: what is
   captured in one go usually belongs together, and a single quest can still
   be moved later from its ⋯ menu. The folder is picked by its position in
   state.folders (capFileSet), so no name or id is ever written into an
   onclick. capAdd stamps it on each card; RPG addCaptured files it. */
function capFolder(){
  if(!cap||!cap.folder||!state) return null;
  return (state.folders||[]).find(function(f){ return f.id===cap.folder; })||null;
}
function capFileable(){
  return cap ? cap.items.filter(function(it){ return !it.off && (it.kind==='main'||it.kind==='side'||it.kind==='daily'); }) : [];
}
/* a long folder name would push the Add button onto two lines */
function capShort(name){ return name.length>18 ? name.slice(0,17)+'…' : name; }
function capFileDraw(){
  var box=$('#capFile'), pick=$('#capFilePick'); if(!box) return;
  var fs=(state&&state.folders)||[];
  if(!fs.length || !capFileable().length){ box.innerHTML=''; if(pick) pick.innerHTML=''; cap.fpick=false; return; }
  var f=capFolder();
  box.innerHTML='<span class="capfile"><span>File in</span>'+
    '<button type="button" class="capchip'+(f?' fold':'')+(cap.fpick?' open':'')+'" id="capFileChip" aria-expanded="'+cap.fpick+'" '+
      'aria-label="Folder: '+(f?esc(f.name):'none')+'. Tap to choose" onclick="capFileOpen()">'+
      svgIcon('folder','sm')+'<span class="fn">'+(f?esc(f.name):'No folder')+'</span>'+svgIcon('chevron-down','sm')+'</button></span>';
  if(pick) pick.innerHTML=cap.fpick
    ? '<div class="cappick capfpick" role="group" aria-label="File in">'+
        '<button type="button" class="'+(f?'':'on')+'" aria-pressed="'+!f+'" onclick="capFileSet(-1)">No folder</button>'+
        fs.map(function(x,j){ var on=!!f&&f.id===x.id;
          return '<button type="button" class="'+(on?'on':'')+'" aria-pressed="'+on+'" onclick="capFileSet('+j+')">'+svgIcon('folder','sm')+esc(x.name)+'</button>'; }).join('')+
      '</div>'
    : '';
}
function capFileOpen(){
  if(!cap) return;
  cap.fpick=!cap.fpick; cap.pick=null; capRender();
  var first=document.querySelector('#capFilePick button.on')||document.querySelector('#capFileChip');
  if(first&&first.focus){ try{ first.focus(); }catch(e){} }
}
function capFileSet(j){
  if(!cap) return;
  var f=(state&&state.folders||[])[j];
  cap.folder=f?f.id:''; cap.fpick=false; capRender();
  var c=$('#capFileChip'); if(c&&c.focus){ try{ c.focus(); }catch(e){} }
}
function capRefocus(i,what){
  var el=document.querySelector('#capList [data-i="'+i+'"] [data-w="'+what+'"]');
  if(el && el.tagName==='LABEL') el=el.querySelector('input');   // the date chip: focus its input
  if(el && el.focus){ try{ el.focus(); }catch(e){} }
}
/* Typing while the microphone runs stops it first: dictation rewrites the box
   from where it started listening, which would wipe what was just typed. */
function capInput(v){ if(!cap) return; if(cap.rec) capStop(); cap.text=String(v||''); capRender(); }
/* One task at a time: Enter (or the Add button) moves what is in the box into
   the list and empties the box for the next one. Shift+Enter still makes a
   new line, and a pasted list is split by Sage as before. */
var capShift=false;
function capKey(e){
  capShift=!!e.shiftKey;
  /* keyCode 229 is the Enter that confirms Japanese or Chinese input in Safari */
  if(e.key==='Enter' && !e.shiftKey && !e.isComposing && e.keyCode!==229){ e.preventDefault(); capCommit(); }
}
/* Phone keyboards do not always send a keydown for Enter (Android often
   reports key 229), but they do announce the line break they are about to
   insert. Catching it here makes Enter add the task on a phone as well. */
function capBefore(e){
  if((e.inputType==='insertLineBreak'||e.inputType==='insertParagraph') && !capShift){ e.preventDefault(); capCommit(); }
}
function capCommit(fromVoice){
  if(!cap) return;
  if(cap.rec) capStop();
  var t=String(cap.text||'').trim(); if(!t) { if(!fromVoice) capFocusBox(true); return; }
  /* text that adds no card (just "ok", a duplicate, or a list already at its
     limit of 20) stays in the box with the reason, instead of vanishing */
  var now=new Date(), sk=capSkills();
  var had=RPG.parseDump(cap.lines.join('\n'), now, sk).length, got=RPG.parseDump(cap.lines.concat([t]).join('\n'), now, sk).length;
  if(got<=had){
    var cnt=$('#capCount'); if(cnt) cnt.textContent=had>=20?'The list is full: add these first':'Nothing new in that line';
    if(!fromVoice) capFocusBox(true);
    return;
  }
  cap.lines.push(t); cap.text='';
  var box=$('#capText'); if(box) box.value='';
  capRender(); if(!fromVoice) capFocusBox(true);
}
/* the "pack added" line: scroll its cards into view and light them up */
function capSeePack(){
  var h=cap&&cap.note?document.querySelector('#capList .cappackhead[data-pack="'+cap.note.pi+'"]'):null;
  if(h&&h.scrollIntoView){ try{ h.scrollIntoView({block:'start',behavior:'smooth'}); }catch(e){ h.scrollIntoView(); } }
}
function capNoted(pi){
  var pk=RPG.packById(cap.packs[pi].id);
  cap.note={pi:pi,name:pk?pk.name:'Pack',n:0};
  capRender();
  cap.note.n=cap.items.filter(function(it){ return it.pack&&it.packIndex===pi; }).length;
  capRender();
  var h=document.querySelector('#capList .cappackhead[data-pack="'+pi+'"]');
  if(h&&h.scrollIntoView){ try{ h.scrollIntoView({block:'nearest',behavior:'smooth'}); }catch(e){} }
  /* the line goes away by itself, or the highlight would replay on every
     keystroke (the list is redrawn as you type) */
  var note=cap.note, mine=cap;
  setTimeout(function(){ if(cap===mine&&cap.note===note){ cap.note=null; capRender(); } },5000);
}
/* a pack's own date (exam day, application deadline): changing it re-plans
   the main quest's steps backward from the new date */
function capPackDate(pi,v){ if(!cap||!cap.packs[pi]) return; cap.packs[pi].date=v||''; capRender(); }
function capOver(i){
  var it=cap&&cap.items[i]; if(!it) return null;
  return {it:it, o:(cap.over[it.key]=cap.over[it.key]||{})};
}
function capToggle(i){ var x=capOver(i); if(!x) return; x.o.off=!x.it.off; capRender(); capRefocus(i,'box'); }
/* rename a card in place: the name becomes a text box (capCard) and the
   new name is kept as an override (o.title, applied by capApply) */
function capEditTitle(i){
  if(!cap) return; cap.editing=i; capRender();
  var f=$('#capTitleIn'); if(f){ try{ f.focus(); f.select(); }catch(e){} }
}
function capRename(i,v){
  if(!cap || cap.editing!==i) return;   // Enter already saved it; the blur that follows does nothing
  var x=capOver(i); cap.editing=null;
  v=String(v||'').trim();
  if(x && v && v!==x.it.title) x.o.title=v.slice(0,80);
  capRender();
}
/* add or drop a main quest's suggested steps (see capApply) */
function capSteps(i){ var x=capOver(i); if(!x) return; x.o.steps=!(x.it.steps&&x.it.steps.length); capRender(); }
/* The offer on a main quest card, shared by the capture sheet and the
   wizard's board: off, one line to add the steps; on, the first three and a
   line to drop them. `act` is the onclick, built from a card index only. */
function capStepsOffer(it,act){
  var n=it.suggested.length, on=!!(it.steps&&it.steps.length), s=n===1?'':'s';
  return '<div class="capstepsoffer'+(on?' on':'')+'">'+
    '<button type="button" class="btn small ghost" aria-pressed="'+on+'" onclick="'+act+'">'+
      (on?svgIcon('check','sm')+' Adding '+n+' suggested step'+s:svgIcon('plus','sm')+' Add '+n+' suggested step'+s)+'</button>'+
    (on?'<ol class="obsteps">'+it.suggested.slice(0,3).map(function(st){ return '<li>'+esc(st.title)+'</li>'; }).join('')+
      (n>3?'<li class="more">and '+(n-3)+' more</li>':'')+'</ol>':'<span class="hint">Optional, with no dates</span>')+
  '</div>';
}
function capCycle(i,what){
  var x=capOver(i); if(!x) return;
  var it=x.it, o=x.o;
  if(what==='kind'){ var ks=capKinds(); o.kind=ks[(ks.indexOf(it.kind)+1)%ks.length]; delete o.target; }
  else if(what==='diff') o.diff=CAP_DIFFS[(CAP_DIFFS.indexOf(it.diff)+1)%CAP_DIFFS.length];
  else if(what==='target') o.target=CAP_TARGETS[(CAP_TARGETS.indexOf(it.target)+1)%CAP_TARGETS.length];
  else if(what==='area'){
    var names=[''].concat(capSkills().map(function(k){return k.name;})), cur='';
    capSkills().forEach(function(k){ if(k.id===it.skillId) cur=k.name; });
    o.area=names[(names.indexOf(cur)+1)%names.length];
  }
  capRender(); capRefocus(i,what);
}
function capDue(i,v){ var x=capOver(i); if(!x) return; x.o.due=v||''; capRender(); capRefocus(i,'due'); }
/* packs: a pack with a question opens its small form first, the others are
   added in one tap */
function capPackFormDraw(){
  var pf=$('#capPackForm'); if(!pf) return;
  var pk=cap&&cap.packForm?RPG.packById(cap.packForm):null;
  pf.innerHTML=pk?'<div class="packform"><div class="pfhead">'+pk.icon+' <b>'+esc(pk.name)+'</b></div>'+
    (pk.ask?'<label class="pflabel" for="pkName">'+esc(pk.ask)+'</label><input id="pkName" maxlength="60" autocomplete="off" placeholder="'+esc(pk.eg||'')+'…">':'')+
    (pk.date?'<label class="pflabel" for="pkDate">'+esc(pk.date)+'</label><input id="pkDate" type="date" min="'+RPG.todayKey()+'">':'')+
    '<div class="pfact"><button type="button" class="btn go small" onclick="capPackAdd()">Add this plan</button>'+
    '<button type="button" class="btn ghost small" onclick="capPackCancel()">Cancel</button></div></div>':'';
}
function capPack(id){
  var pk=RPG.packById(id); if(!pk||!cap) return;
  if(pk.ask||pk.date){
    cap.packForm=id; capPackFormDraw();
    var f=$('#pkName')||$('#pkDate'); if(f){ try{ f.focus(); }catch(e){} }
    return;
  }
  cap.packs.push({id:id,name:'',date:''}); capNoted(cap.packs.length-1);
}
function capPackAdd(){
  if(!cap||!cap.packForm) return;
  var n=$('#pkName'), d=$('#pkDate');
  cap.packs.push({id:cap.packForm,name:n?n.value.trim():'',date:d?d.value:''});
  cap.packForm=null; capPackFormDraw(); capNoted(cap.packs.length-1);
}
/* Back to the text box, but on a phone only when asked (force): focusing it
   raises the on-screen keyboard over the microphone and the packs. Enter and
   the Add button pass force, because the person is typing anyway. */
function capFocusBox(force){
  var fine=false; try{ fine=!!(window.matchMedia&&window.matchMedia('(pointer: fine)').matches); }catch(e){}
  var b=$('#capText'); if((force||fine)&&b&&b.focus){ try{ b.focus(); }catch(e){} }
}
function capPackCancel(){ if(!cap) return; cap.packForm=null; capPackFormDraw(); }
function capPackRemove(pi){
  if(!cap) return;
  cap.packs.splice(pi,1); cap.note=null; cap.pick=null;
  /* pack corrections are keyed by the pack's position ('p:<pack>:<card>').
     The removed pack's are dropped; every pack after it moved up one place,
     so its corrections are renumbered to follow it. */
  var next={};
  Object.keys(cap.over).forEach(function(k){
    var m=/^p:(\d+):(\d+)$/.exec(k);
    if(!m){ next[k]=cap.over[k]; return; }
    var j=+m[1];
    if(j<pi) next[k]=cap.over[k];
    else if(j>pi) next['p:'+(j-1)+':'+m[2]]=cap.over[k];
  });
  cap.over=next;
  capRender(); capFocusBox();
}
/* Voice: the browser's own speech recognition, where it exists (Chrome, Edge,
   Safari). It costs nothing and needs no key, which is why it is the route
   taken. Two things to know before changing it:
   - In Chrome the audio is sent to Google to be transcribed. The sheet says
     so under the box and privacy.html says so too. Keep the three in step.
   - A browser without it simply shows no microphone (capMicOk), so typing and
     pasting are always the fallback, never an error.
   Each finished phrase is closed with a full stop, because parseDump splits
   on sentence ends and speech arrives with no punctuation at all. */
function capMicDraw(){
  var b=$('#capMic'); if(!b) return;
  var on=!!(cap&&cap.rec);
  b.classList.toggle('on',on);
  b.setAttribute('aria-pressed',on?'true':'false');
  b.setAttribute('aria-label','Voice input');
}
var CAP_LANGS=[['en-US','EN'],['fr-FR','FR']];
function capLang(){ var v='en-US'; try{ v=localStorage.getItem('sml.voiceLang')||'en-US'; }catch(e){} return v==='fr-FR'?'fr-FR':'en-US'; }
function capLangSet(v){ try{ localStorage.setItem('sml.voiceLang',v); }catch(e){} var b=$('#capLang'); if(b) b.innerHTML=capLangHtml(); }
function capLangHtml(){ var cur=capLang(); return CAP_LANGS.map(function(l){ var on=l[0]===cur;
  return '<button type="button" class="'+(on?'on':'')+'" aria-pressed="'+on+'" onclick="capLangSet(\''+l[0]+'\')" title="Listen in '+(l[1]==='EN'?'English':'French')+'">'+l[1]+'</button>'; }).join(''); }
function capStop(){ if(cap&&cap.rec){ var r=cap.rec; cap.rec=null; try{ r.abort(); }catch(e){} } capMicDraw(); }
function capMic(){
  if(!cap) return;
  if(cap.rec){ try{ cap.rec.stop(); }catch(e){} return; }
  var SR=window.SpeechRecognition||window.webkitSpeechRecognition; if(!SR) return;
  var r; try{ r=new SR(); }catch(e){ return; }
  /* The language is the one picked on the EN/FR switch (English by default),
     not the browser's: a French phone listening for French while you speak
     English is what made dictation come out as nonsense. */
  r.lang=capLang(); r.interimResults=true; r.continuous=true; r.maxAlternatives=1;
  var t=cap.text.replace(/\s+$/,'');
  cap.base=t?(t+(/[.!?;]$/.test(t)?' ':'. ')):'';
  /* `mine` is the sheet this recognizer belongs to. Its events can arrive
     after that sheet closed and a new one opened (an aborted recognizer still
     fires onend), so every handler checks it is still the live one before
     touching anything. Without this a late onend would clear the NEW sheet's
     recognizer and leave the microphone running with no way to stop it. */
  var mine=cap;
  r.onresult=function(ev){
    if(cap!==mine||mine.rec!==r) return;
    /* rebuilt from every result each time. Chrome on Android repeats the
       whole phrase so far as each new final result, so a final that starts
       with the previous one replaces it instead of being added again. */
    var parts=[], interim='';
    for(var i=0;i<ev.results.length;i++){
      var said=String(ev.results[i][0].transcript||'').trim(); if(!said) continue;
      if(!ev.results[i].isFinal){ interim+=said+' '; continue; }
      var last=parts.length?parts[parts.length-1].toLowerCase():'', now=said.toLowerCase();
      if(last && now.indexOf(last)===0) parts[parts.length-1]=said;
      else if(!(last && last.indexOf(now)===0)) parts.push(said);
    }
    cap.text=(cap.base+parts.map(function(p){ return p+'. '; }).join('')+interim).slice(0,2000);
    var box=$('#capText'); if(box) box.value=cap.text;
    capRender();
  };
  r.onerror=function(ev){
    if(cap!==mine||mine.rec!==r) return;
    var why=ev&&ev.error;
    if(why==='not-allowed'||why==='service-not-allowed') toast('<span class="h">The microphone is blocked. Allow it in the browser, or type instead</span>','dmg');
    else if(why==='network') toast('<span class="h">Voice needs a connection in this browser. Type or paste instead</span>','dmg');
    else if(why==='no-speech') toast('<span class="h">I did not hear anything. Tap the microphone and try again</span>','dmg');
  };
  /* when listening ends, what was said goes into the list like a typed task */
  r.onend=function(){ if(mine.rec===r){ mine.rec=null; mine.text=mine.text.replace(/\s+$/,''); if(cap===mine) capCommit(true); } if(cap===mine) capMicDraw(); };
  try{ r.start(); cap.rec=r; }catch(e){ cap.rec=null; }
  capMicDraw();
}
/* The body shared by the Add sheet ('sheet') and step 3 of the onboarding
   wizard ('wizard'). The wizard supplies its own title and buttons, so only
   the sheet gets the header and the Add button. */
function capBody(where){
  var sheet=where==='sheet';
  return (sheet?'<div class="caphead"><span class="sowl" aria-hidden="true">🦉</span><div class="grow"><h2 id="capTitle">What is on your plate?</h2>'+
      '<p class="capsub">Type a task and press Enter, then the next one. Sage sorts out the rest.</p></div>'+
      '<button type="button" class="btn ghost small" aria-label="Close" onclick="capClose()">'+svgIcon('x')+'</button></div>':'')+
    '<div class="capin"><textarea id="capText" rows="2" maxlength="2000" autocomplete="off" enterkeyhint="enter" aria-label="A task, in your own words" '+
      'placeholder="Finish the marketing essay by friday…" oninput="capInput(this.value)" onkeydown="capKey(event)" onkeyup="capShift=event.shiftKey" onbeforeinput="capBefore(event)">'+esc(cap.text)+'</textarea>'+
      (capMicOk()?'<button type="button" class="capmic" id="capMic" aria-pressed="false" aria-label="Voice input" onclick="capMic()">'+svgIcon('mic')+'</button>':'')+'</div>'+
    '<div class="capbar"><span class="hint">One task, then Enter. Pasting a list works too.</span>'+
      (capMicOk()?'<span class="caplang" id="capLang" role="group" aria-label="Voice language">'+capLangHtml()+'</span>':'')+
      '<button type="button" class="btn small capcommit" onclick="capCommit()">'+svgIcon('plus','sm')+' Add</button></div>'+
    (capMicOk()?'<div class="hint capvoice">Voice uses your browser’s speech service. In Chrome the audio goes to Google to be turned into text.</div>':'')+
    '<div class="flabel">Or start from a pack</div>'+
    '<div class="cappacks" role="group" aria-label="Quest packs">'+RPG.PACKS.map(function(pk){
      return '<button type="button" class="cappack" onclick="capPack(\''+pk.id+'\')" title="'+esc(pk.blurb)+'"><span aria-hidden="true">'+pk.icon+'</span>'+esc(pk.name)+'</button>';
    }).join('')+'</div>'+
    '<div id="capPackForm"></div><div id="capNote" aria-live="polite"></div>'+
    /* the wizard draws the count and the list itself, in its right-hand column */
    (where==='wizard'?'':'<div class="capmeta"><span id="capCount" aria-live="polite"></span><span id="capFile"></span></div><div id="capFilePick"></div><div id="capList" class="caplist"></div>')+
    (sheet?'<div id="capFoot" class="capfoot"></div>':'');
}
function openCapture(){
  cap=capFresh();
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box capsheet">'+capBody('sheet')+'</div>';
  m.setAttribute('aria-labelledby','capTitle');   // removed again by closeModal
  m.setAttribute('aria-label','What is on your plate?');
  capRender();
  /* Focus the box only where there is a real keyboard. On a phone, focusing
     it would raise the on-screen keyboard over the microphone and the packs,
     which are the two ways in that need no typing at all. */
  var fine=false; try{ fine=!!(window.matchMedia&&window.matchMedia('(pointer: fine)').matches); }catch(e){}
  var ta=$('#capText'); if(fine&&ta){ try{ ta.focus(); }catch(e){} }
}
function capClose(){ capStop(); cap=null; closeModal(); }
function capSummary(out,f){
  function n(c,one,many){ return c?c+' '+(c===1?one:many):''; }
  var bits=[n(out.main,'main quest','main quests')+(out.main&&out.steps?' ('+out.steps+' steps)':''),
    n(out.side,'side quest','side quests'), n(out.daily,'daily','dailies'),
    n(out.habit,'habit','habits'), n(out.monster,'monster','monsters')].filter(function(b){return !!b;});
  if(!out.total) return '<span class="h">Those were already on the board</span>';
  /* one wrapping span: a toast lays its top-level pieces out side by side,
     so a second loose span became a narrow column of its own */
  return '<span><span class="p">On the board: '+bits.join(', ')+(out.filed&&f?'. Filed in “'+esc(f.name)+'”':'')+'</span>'+(out.skipped?' <span class="hint" style="display:inline">('+out.skipped+' already there)</span>':'')+'</span>';
}
function capAdd(){
  if(!cap||!state) return;
  if(cap.packForm) capPackAdd();   // an open pack form counts, as in the wizard (obKeepPack)
  var items=cap.items.filter(function(it){return !it.off;});
  if(!items.length) return;
  var f=capFolder();
  if(f) items.forEach(function(it){ it.folder=f.id; });   // habits and monsters ignore it (RPG addCaptured)
  var out=A.addCaptured(state, items);
  if(f&&out.filed) A.toggleFolder(state,f.id,true);   // unfolded on Quests, so the new rows are in sight
  capStop(); cap=null;
  gmFlash(out.ids);
  persist(); closeModal(); render();
  toast('🦉 '+capSummary(out,f));
  if(out.total) SND.ach();
  afterAction();
}
/* Rows created a moment ago get a short highlight so the eye finds them. The
   ids are dropped after the animation: left in place, every later render of
   the list would replay the highlight. */
var flashIds={};
function gmFlash(ids){
  flashIds={}; (ids||[]).forEach(function(id){ flashIds[id]=1; });
  setTimeout(function(){ flashIds={}; },2600);
}

/* ---------- the Daily Draft and today's plan ----------
   Until a plan is locked today, Today opens with Sage's draft: the picks
   RPG.dailyDraft made, each with its reason, each switchable. "Lock in my
   day" stores the kept ones as the plan (A.setPlan) and the Now panel then
   becomes the plan with a progress ring. "Not today" stores an empty plan,
   which is how the draft knows not to come back until tomorrow.

   draftOff holds which picks the user switched off. It is screen state, not
   saved: a reload simply offers the full draft again. draftDay clears it at
   midnight so yesterday's switches never apply to today's draft.

   The draft is drawn INSIDE the Now panel (nowPanel owns its heading), so
   Today has one list: the draft until the plan is locked, the plan after.
   The markup stays a .draft inside .panel.now, which is what the tour (it
   spotlights the first .panel) and the tests read. The ticks here mean
   "keep this pick", not "done", hence the instruction in the .dsub line. */
var draftOff={}, draftDay=null, planFresh=false;
function draftCard(){
  if(!SAGE_PLAN || A.planStatus(state).active) return '';   // paused: see SAGE_PLAN
  var d=RPG.dailyDraft(state);
  if(!d.items.length) return '';
  if(draftDay!==RPG.todayKey()){ draftDay=RPG.todayKey(); draftOff={}; }
  var kept=d.items.filter(function(it){return !draftOff[it.ref];}), mins=0;
  kept.forEach(function(it){ mins+=it.minutes; });
  return '<div class="draft" role="region" aria-label="Sage’s draft for today">'+
    '<div class="dsub">'+(kept.length?kept.length+' pick'+(kept.length===1?'':'s')+', about '+fmtHm(mins)+'. Untick what can wait, then lock it in.':'Nothing picked yet. Tick at least one.')+'</div>'+
    '<div class="drows">'+d.items.map(function(it,i){
      var on=!draftOff[it.ref];
      return '<button type="button" class="drow'+(on?' on':'')+'" aria-pressed="'+on+'" onclick="draftToggle('+i+')">'+
        '<span class="dbox">'+svgIcon('check','sm')+'</span>'+
        '<span class="grow"><span class="dt">'+esc(it.title)+'</span><span class="dw">'+esc(it.why)+'</span></span>'+
        '<span class="dmin">'+it.minutes+'m</span></button>';
    }).join('')+'</div>'+
    '<div class="dact"><button class="btn go" id="draftLock" onclick="lockDraft()"'+(kept.length?'':' disabled')+'>Lock in my day</button>'+
      '<button class="btn ghost" onclick="skipDraft()">Not today</button></div></div>';
}
function draftToggle(i){
  var it=RPG.dailyDraft(state).items[i]; if(!it) return;
  draftOff[it.ref]=!draftOff[it.ref];
  render();
  var b=document.querySelectorAll('#view .draft .drow')[i]; if(b&&b.focus){ try{ b.focus(); }catch(e){} }
}
function lockDraft(){
  var refs=RPG.dailyDraft(state).items.filter(function(it){return !draftOff[it.ref];}).map(function(it){return it.ref;});
  if(!refs.length) return;
  var st=A.setPlan(state, refs);
  draftOff={}; planFresh=true;
  persist(); render();
  SND.resume(); if(window.FX) FX.stamp('LOCKED IN');
  toast('🧭 <span class="p">Locked in: '+st.total+' for today</span>');
  /* the draft (and the button that had focus) is gone: focus the plan */
  var first=$('#view .panel.now.plan .item .btn'); if(first&&first.focus){ try{ first.focus(); }catch(e){} }
  afterAction();
}
function skipDraft(){
  A.setPlan(state, []); draftOff={};
  persist(); render();
  toast('<span class="p">No plan today. The board is all yours</span>');
}
/* "Change" on the plan, and "Plan today" after a Not today: both throw the
   plan away so the draft is offered again. The engine refuses once the day
   bonus has been paid. */
function editPlan(){ if(A.clearPlan(state)){ persist(); render(); } }
/* What is due today but not in the draft or the plan: one closed line at the
   bottom of the Now panel, so the screen keeps a single list. The rows inside
   are full quest rows (dailies still feed the chest). alsoOpen keeps the fold
   open across re-renders, like Coming up. */
var alsoOpen=false;
function alsoToday(rest){
  if(!rest.length) return '';
  var today=RPG.todayKey(), done=rest.filter(function(q){ return q.doneOn===today; }).length;
  return '<details class="fold alsotoday"'+(alsoOpen?' open':'')+' ontoggle="alsoOpen=this.open"><summary>'+svgIcon('chevron-down','sm')+
    'Also today <span class="cnt">'+done+'/'+rest.length+'</span></summary>'+foldRows(rest.map(questRow),'also')+'</details>';
}
/* the plan as the Now panel: the locked items first, as the same rows the
   rest of the app draws, then whatever else is due today under "Also today"
   so the daily chest is still reachable from here */
function planPanel(st, others){
  var inPlan={}; st.items.forEach(function(it){ inPlan[it.ref]=1; });
  var rows=st.items.map(function(it){
    if(it.kind==='habit'){ var h=state.habits.find(function(x){return x.id===it.id;}); return h?goodHabitRow(h):''; }
    var q=state.quests.find(function(x){return x.id===it.id;}); return q?questRow(q):'';
  }).join('');
  var rest=others.filter(function(q){ return !inPlan['q:'+q.id]; });
  var anim=planFresh?' fresh':''; planFresh=false;
  return '<div class="panel now plan'+(st.complete?' won':'')+anim+'"><h3>'+(st.complete?'Day won':'Today’s plan')+' <span class="cnt">'+st.done+'/'+st.total+'</span>'+
    chestRing()+'</h3>'+rows+
    alsoToday(rest)+
    (st.won?'':'<div class="planfoot"><button class="btn ghost small planedit" onclick="editPlan()">Change the plan</button></div>')+'</div>';
}

/* ---------- after every action: did the day just get won, did something open? ----------
   Called at the end of afterAction(). Both checks are cheap and return
   nothing when there is nothing new, so running them after every tap is fine.
   Anything found is queued behind whatever overlay is already showing. */
function gmAfter(){
  var won=A.claimDayWon(state);
  var opened=RPG.checkUnlocks(state);
  if(won||opened.length){ persist(); render(); }
  if(won) cerQueue.push(function(){ dayWonScreen(won); });
  /* the day bonus can itself cross a level: that level gets its own ceremony
     (rank up when it is a rank level), which also announces whatever opens */
  if(won && won.levelUps && won.levelUps.length){
    var lv=won.levelUps[won.levelUps.length-1], rk=won.newRank;
    cerQueue.push(function(){ if(rk) rankUp(rk,lv); else levelUp(lv); });
  }
  opened.forEach(function(st){ cerQueue.push(function(){ if(!RPG.isUnlocked(state,st.id)) return; unlockScreen(st); }); });
  cerPump();
}
/* Two or more clears within twelve seconds of each other count as a combo.
   It pays nothing (the economy lives in core.js); it is there because
   clearing three things in a row should FEEL like something. */
var comboAt=0, comboN=0;
function comboHit(){
  var t=Date.now();
  comboN=(t-comboAt<12000)?comboN+1:1; comboAt=t;
  if(comboN>=2){ if(window.FX) FX.combo(comboN); beep(620+Math.min(comboN,6)*90,.06,.12,'triangle',.06); }
}
function dayWonScreen(won){
  track('day_won');
  SND.rankup(); confetti(true);
  var s=state.hero.streak, today=RPG.todayKey();
  var days=[], act={};
  for(var i=6;i>=0;i--){ var d=new Date(); d.setDate(d.getDate()-i); days.push(RPG.todayKey(d)); }
  state.log.forEach(function(e){ if(e.xp>0) act[e.day]=1; });
  var active=days.filter(function(k){return act[k];}).length;
  var dots='<span class="wkdots" role="img" aria-label="'+active+' of the last 7 days active">'+days.map(function(k){
    return '<i class="'+(act[k]?'on':'')+(k===today?' today':'')+'"><b>'+dayLetter(k)+'</b></i>'; }).join('')+'</span>';
  var rows=[
    '<span class="ri" aria-hidden="true">✨</span><span class="rt"><b>Day bonus: +'+won.xp+' XP'+(sysOn('rewards')&&won.coins?' and +'+won.coins+' coins':'')+'</b></span>'];
  var next=RPG.streakMult(s+1);
  if(next>RPG.streakMult(s)+0.001) rows.push('<span class="ri" aria-hidden="true">🔥</span><span class="rt"><b>Come back tomorrow for XP ×'+next.toFixed(2)+'</b></span>');
  rows.push(dots);
  var logged=!!state.journal[today];
  ceremony({
    cls:'daywon',
    badge:'<span class="cer-flame" aria-hidden="true">🔥</span><span class="cer-num" id="cerStreak">'+s+'</span>',
    kicker:'DAY WON',
    title:s+' day streak',
    sub:'All '+won.total+' things you planned today, done.',
    rows:rows,
    primary:{label:'Continue',act:'closeOverlay()'},
    secondary:logged?null:{label:'Close the day',act:'closeOverlay();closeTheDay()'}
  });
  if(window.FX && s>1) FX.count($('#cerStreak'), s-1, s, 700);
}
function unlockScreen(st){
  SND.chest(); confetti(true);
  var rows=[];
  if(st.id==='rewards') rows.push('<span class="ri" aria-hidden="true">💰</span><span class="rt"><b>You already hold '+state.hero.coins+' coins</b><small>Every quest and habit so far has been paying you.</small></span>');
  if(st.id==='stakes'){
    var mons=state.habits.filter(function(h){return h.type==='bad';}).map(function(h){return h.title;});
    if(mons.length) rows.push('<span class="ri" aria-hidden="true">👾</span><span class="rt"><b>'+esc(mons.slice(0,2).join(', '))+(mons.length>2?' and '+(mons.length-2)+' more':'')+'</b><small>Your monsters. A slip costs HP, rest heals it.</small></span>');
  }
  var nx=RPG.nextUnlock(state);
  if(nx) rows.push('<span class="ri" aria-hidden="true">🔒</span><span class="rt"><b>Next: '+esc(nx.name)+'</b><small>'+esc(nx.how)+'</small></span>');
  ceremony({
    cls:'unlockcer',
    badge:'<span class="cer-ring" aria-hidden="true"></span><span class="cer-ico" aria-hidden="true">'+st.icon+'</span>',
    kicker:'NOW OPEN',
    title:esc(st.name),
    sub:esc(st.line),
    rows:rows,
    primary:{label:'Take a look',act:'closeOverlay();go(\''+st.tab+'\')'},
    secondary:{label:'Later',act:'closeOverlay()'}
  });
}

/* ---------- Evening Debrief ----------
   RPG.debrief writes one line about today from the log. The chip drops it
   into the note so the journal takes a tap instead of a sentence; the user
   can still edit it or write their own. */
function sageNoteChip(){
  var d=RPG.debrief(state);
  if(d.empty) return '';
  return '<button type="button" class="chip sagechip" onclick="useSageLine()" title="'+esc(d.line)+'">🦉 Use Sage’s line</button>';
}
function useSageLine(){
  var d=RPG.debrief(state); if(d.empty) return;
  pendingNote=d.line; logOpen=true; render();
  var n=$('#jNote'); if(n){ n.value=d.line; try{ n.focus(); }catch(e){} }
}
/* "Close the day" on the day-won screen: Today, the log card open, Sage's
   line already in the note. What is left is a mood tap and Save. */
function closeTheDay(){
  tab='today'; logOpen=true; logAnim=true;
  var d=RPG.debrief(state);
  if(!d.empty && pendingNote==null && !(state.journal[RPG.todayKey()]||{}).note) pendingNote=d.line;
  render();
  var lc=$('#view .logcard'); if(lc&&lc.scrollIntoView){ try{ lc.scrollIntoView({block:'center'}); }catch(e){} }
}
/* the sleep quick buttons: 7, 8, 9 and, when it is none of those, the
   duration logged most recently (the "same as usual" tap) */
function sleepQuick(){
  var q=[7,8,9], g=RPG.debrief(state).sleepGuess;
  if(typeof g==='number' && g>0 && q.indexOf(g)<0){ q.push(g); q.sort(function(a,b){return a-b;}); }
  return q;
}

/* ---------- what opens next ----------
   nextLine is the slim teaser under Now on Today. lockedPanel is the body of
   a screen (or a section) whose system is still closed: it says what the
   system is and exactly what opens it, with the XP bar toward that level. */
function nextLine(){
  var nx=RPG.nextUnlock(state); if(!nx) return '';
  /* "The Market opens at level 2, or with your first daily chest": the
     stage's own rule says the faster way in (the chest), where "100 XP to
     go" hid it. Plain muted text, no box, so it never competes with the
     lists above it. */
  var how=String(nx.how||'');
  return '<div class="nextline">'+svgIcon('lock','sm')+
    '<span class="grow"><b>'+esc(nx.name)+'</b> '+esc(how.charAt(0).toLowerCase()+how.slice(1))+'</span></div>';
}
function lockedPanel(id){
  var st=RPG.stageById(id); if(!st) return '';
  var h=state.hero, need=RPG.xpForLevel(h.level), pct=Math.min(100,h.xp/need*100);
  var chest=A.chestStatus(state);
  var steps=st.level-h.level;
  return '<div class="panel lockedsys"><div class="lkico" aria-hidden="true">'+st.icon+'<span class="lkbadge">'+svgIcon('lock','sm')+'</span></div>'+
    '<div class="lktitle">'+esc(st.name)+'</div>'+
    '<div class="lkline">'+esc(st.tease)+'</div>'+
    '<div class="lkhow">'+esc(st.how)+'</div>'+
    '<div class="bar xp lkbar" role="img" aria-label="Level '+h.level+', '+h.xp+' of '+need+' XP"><i style="width:'+pct+'%"></i></div>'+
    '<div class="lkmeta">Level '+h.level+' · '+Math.max(0,need-h.xp)+' XP to level '+(h.level+1)+(steps>1?' · '+steps+' levels to go':'')+
      (id==='rewards'&&chest.total?' · chest '+chest.done+'/'+chest.total:'')+'</div>'+
    '<button class="btn go" onclick="go(\'today\')">Back to today’s quests</button></div>';
}
/* the four systems as a ladder on Progress, for heroes still climbing it */
function ladderPanel(){
  if(!RPG.staged(state)) return '';
  var calm=state.settings.intensity==='calm';
  var rows=RPG.STAGES.filter(function(st){ return !(st.id==='stakes'&&calm); }).map(function(st){
    var open=sysOn(st.id);
    return '<div class="ladrow'+(open?' open':'')+'"><span class="ladico" aria-hidden="true">'+st.icon+'</span>'+
      '<div class="grow"><div class="title">'+esc(st.name)+'</div><div class="meta">'+esc(open?st.line:st.how)+'</div></div>'+
      (open?'<span class="ladstate ok">'+svgIcon('check','sm')+' Open</span>':'<span class="ladstate">'+svgIcon('lock','sm')+' Level '+st.level+'</span>')+'</div>';
  }).join('');
  return '<div class="panel ladder"><h3>What opens as you climb</h3>'+rows+'</div>';
}
/* The week's named title ("The Steady Climb") is no longer drawn on Progress:
   above a single tip it read as a section of its own. RPG.chronicle still
   writes the title and its sentences, so a future screen can use them. */
/* Sage's pick for the weekly boss, shown on the empty boss strip */
function bossPick(){
  var p=RPG.suggestBoss(state); if(!p) return '';
  return '<button class="btn small sagepick" onclick="acceptBossPick()" title="'+esc(p.why)+'">🦉 Sage’s pick: <b>'+esc(p.title)+'</b></button>';
}
function acceptBossPick(){
  var p=RPG.suggestBoss(state); if(!p) return;
  A.setBoss(state,{title:p.title,due:p.due}); persist(); render(); SND.dmg();
  toast('🐲 <span class="h">The weekly boss awaits</span>');
}

/* ---------- game intensity ----------
   Calm, Classic or Hardcore, set from Settings (and from step 3 of the
   wizard). The engine keeps the older hardcore flag in step, see
   actions.setIntensity. Switching re-renders everything because Calm removes
   HP and monsters from several screens at once. */
var INTENSITY=[
  ['calm','🌿','Calm','Just progress: tasks and habits earn XP and levels. Nothing can go wrong.'],
  ['classic','⚔️','Classic','A health bar from level 3. Bad habits are monsters: a slip costs health, rest brings it back.'],
  ['hardcore','💀','Hardcore','Classic, and running out of health also costs half your coins.']
];
function intensityControl(cur,fn){
  var desc='';
  var btns=INTENSITY.map(function(o){
    var on=o[0]===cur; if(on) desc=o[3];
    return '<button type="button" class="'+(on?'on':'')+'" aria-pressed="'+on+'" onclick="'+fn+'(\''+o[0]+'\')"><span aria-hidden="true">'+o[1]+'</span> '+o[2]+'</button>';
  }).join('');
  return '<div class="seg" role="group" aria-label="Game intensity">'+btns+'</div><div class="hint segdesc">'+desc+'</div>';
}
function setIntensity(v){
  if(v===state.settings.intensity) return;
  function apply(){
    A.setIntensity(state,v); persist(); render(); openSettings();
    toast(v==='calm'?'🌿 <span class="p">Calm: no HP, no monsters</span>':v==='hardcore'?'💀 <span class="h">Hardcore: defeat bites hard now</span>':'⚔️ <span class="p">Classic: the full game</span>');
    afterAction();
  }
  if(v==='hardcore'){
    askConfirm({ icon:'💀', title:'Turn on Hardcore?', body:'Being defeated will cost half your coins and revive you at just 10 HP. You can change it back any time.', ok:'Turn it on', onOk:apply });
    return;
  }
  apply();
}

/* ---------- Sage the guide (mascot) ----------
   Phase 1: an animated companion that speaks a scripted daily briefing built
   from your save (RPG.briefing) - no network, no LLM.
   Phase 2 (below): real chat via the sage-chat Supabase Edge Function, shown
   only when cloud sync is on (needs a signed-in session to authorize the
   call and rate-limit per user). The Anthropic key lives server-side only. */
var MASCOT_AURA={happy:'',fired:'🔥',proud:'✨',worried:'💧',urgent:'❗'};
function mascotOn(){ return state && state.settings.mascot!==false; }
function ensureMascot(){
  var host=document.getElementById('mascot');
  if(!mascotOn()){ if(host) host.style.display='none'; return null; }
  if(!host){
    host=document.createElement('div'); host.id='mascot';
    host.innerHTML='<div class="mbubble" id="mBubble" role="region" aria-label="Sage’s daily briefing" hidden></div>'+
      '<button class="mbtn" id="mBtn" aria-label="Talk to Sage, your guide" title="Sage - your guide" onclick="toggleMascot()"><span class="mface">🦉</span><span class="maura" aria-hidden="true"></span><span class="mcue" id="mCue" aria-hidden="true" hidden>💬</span></button>';
    document.body.appendChild(host);
  }
  host.style.display='';
  updateSageCue();
  return host;
}
/* the little 💬 badge that tells first-time users the owl is chattable - shown
   only when cloud chat is available and they haven't opened the chat yet */
/* The chat with Sage (the sage-chat Edge Function, then Anthropic) is
   switched off for now: it had stopped answering, and adding quests from Add
   now covers what people used it for. Sage stays as the offline game master
   (the daily line, the draft, the debrief, the owl's briefing).
   To bring the chat back: set this to true, check the model name and the
   ANTHROPIC_API_KEY in supabase/functions/sage-chat, and put the "Chat with
   Sage" section back on privacy.html (a test checks the two agree). */
var SAGE_CHAT=false;
/* Sage's daily plan on Today is paused too: the morning draft ("Sage's draft
   for today", Lock in my day), the "Plan today" button after Not today, and
   Sage's one-line daily briefing under the greeting. Its picks were often
   not what mattered and it took the top of the most important screen, so
   Today opens on Now (what is due) instead. Nothing is deleted:
   RPG.dailyDraft, the plan (A.setPlan, planPanel, the day bonus) and the
   owl's briefing all still work, a plan already locked today still shows,
   and the owl in the corner still opens Sage on a tap. To bring the draft
   back (for instance with the real AI phase): set this to true. */
var SAGE_PLAN=false;
function sageChatAvailable(){ return SAGE_CHAT && typeof SMLCloud!=='undefined' && SMLCloud.configured() && cloudOn(); }
function updateSageCue(){
  var cue=document.getElementById('mCue'); if(!cue) return;
  var seen=false; try{ seen=localStorage.getItem('sml.sage.chatseen')==='1'; }catch(e){}
  cue.hidden=!(sageChatAvailable() && !seen);
}
function mascotBriefingHtml(){
  var b=RPG.briefing(state);
  /* signed in: the chat entry. Signed out: a line saying chat needs a free
     account, which opens the sign-up sheet and, once signed in, the chat
     (authDone). The tests tell the two apart by .mchat-entry / .mchat-lock. */
  var chatEntry=!SAGE_CHAT?'':(authAvailable()&&cloudOn())
    ?'<button class="mline mchat-entry" onclick="openSageChat()"><span>💬</span><span class="grow">Ask me anything</span><span class="mgo">▶</span></button>'
    :authAvailable()
      ?'<button class="mline mchat-lock" onclick="toggleMascot(false);openAuth(\'signup\',\'owl\')"><span>💬</span><span class="grow">Want to chat with me? Make a free account first.</span><span class="mgo">▶</span></button>'
      :'';
  return '<div class="mhead"><b>'+esc(b.greeting)+'</b><button class="btn ghost small" aria-label="Close" onclick="toggleMascot(false)">✕</button></div>'+
    '<div class="mlines">'+b.lines.map(function(l){
      return '<button class="mline" onclick="toggleMascot(false);go(\''+l.tab+'\')"><span>'+l.icon+'</span><span class="grow">'+esc(l.text)+'</span><span class="mgo">▶</span></button>';
    }).join('')+chatEntry+'</div>'+
    '<div class="mfoot">🔥 '+b.streak+' day'+(b.streak===1?'':'s')+' · Lv.'+b.level+' · <span class="hint" style="display:inline">tap a line to jump there</span></div>';
}
function toggleMascot(force){
  var host=ensureMascot(); if(!host) return;
  var bub=document.getElementById('mBubble'), btn=document.getElementById('mBtn');
  var show=typeof force==='boolean'?force:bub.hidden;
  if(show){ mascotView='brief'; bub.innerHTML=mascotBriefingHtml(); bub.hidden=false; btn.classList.add('talking'); setTimeout(function(){ btn.classList.remove('talking'); },900); }
  else bub.hidden=true;
}

/* ---------- Sage Phase 2: real chat via the sage-chat Edge Function ----------
   In-memory only (mascotChatLog) - conversations are not saved to the state
   or synced; each app open starts fresh. The Anthropic key never reaches the
   client, only short replies do (see supabase/functions/sage-chat). */
var mascotView='brief', mascotChatLog=[], mascotChatBusy=false;
function sageBrief(){
  var h=state.hero, today=RPG.todayKey();
  var chest=A.chestStatus(state);
  var bits=['name '+h.name,'level '+h.level,'streak '+h.streak+'d'];
  /* only the systems this hero can see (staged heroes, Calm), so Sage never
     brings up HP or coins the screen does not show yet */
  if(sysOn('stakes')) bits.push('HP '+h.hp+'/'+RPG.maxHpOf(state));
  if(sysOn('rewards')) bits.push('coins '+h.coins);
  bits.push('dailies '+chest.done+'/'+chest.total+' today');
  if(state.boss&&!state.boss.doneOn) bits.push('weekly boss "'+state.boss.title+'" active');
  if(state.hero.downed&&sysOn('stakes')) bits.push('currently downed');
  return bits.join(', ');
}
function sageToday(state){
  var today=RPG.todayKey();
  var qs=(state.quests||[]).filter(function(q){ return !q.doneOn || q.doneOn===today; }).slice(-15)
    .map(function(q){ return 'quest '+q.id+': '+String(q.title||'').replace(/[":;]/g,' '); });
  var hs=(state.habits||[]).filter(function(h){ return h.type==='good'; }).slice(-15)
    .map(function(h){ return 'habit '+h.id+': '+String(h.title||'').replace(/[":;]/g,' '); });
  var gs=(state.goals||[]).filter(function(g){ return !g.doneOn; }).slice(-10)
    .map(function(g){ return 'main-quest '+g.id+': '+String(g.title||'').replace(/[":;]/g,' '); });
  return qs.concat(hs).concat(gs).join('; ').slice(0,1600);
}
var SAGE_ACTION_TIERS={complete_quest:'auto',complete_habit:'auto',log_mood:'auto',add_quest:'confirm',add_habit:'confirm',propose_steps:'confirm'};
function sageApplyAction(type, params){
  params=params||{};
  if(type==='complete_quest'){
    if(!state.quests.some(function(q){ return q.id===params.quest_id; })) return false;
    doQuest(params.quest_id); return true;
  }
  if(type==='complete_habit'){
    if(!state.habits.some(function(h){ return h.id===params.habit_id; })) return false;
    doHabit(params.habit_id); return true;
  }
  if(type==='log_mood'){
    if(!RPG.MOODS.some(function(m){ return m.key===params.mood; })) return false;
    var r=A.logJournal(state, params.mood, (state.journal[RPG.todayKey()]||{}).note || ''); persist(); render(); fx(r); return true;
  }
  if(type==='add_quest'){
    var t=String(params.title||'').trim(); if(!t) return false;
    var diff=['easy','normal','hard','epic'].indexOf(params.difficulty)>=0?params.difficulty:'normal';
    var mainId=(params.main_quest_id && (state.goals||[]).some(function(g){ return g.id===params.main_quest_id; }))?params.main_quest_id:null;
    A.addQuest(state,{title:t,diff:diff,skillId:null,due:params.due||null,recurring:false,days:null,main:mainId});
    persist(); render(); return true;
  }
  if(type==='add_habit'){
    var t2=String(params.title||'').trim(); if(!t2) return false;
    A.addHabit(state,{title:t2,type:'good',skillId:null,target:Number(params.target)||7});
    persist(); render(); return true;
  }
  return false;
}
function openSageChat(){
  mascotView='chat';
  try{ localStorage.setItem('sml.sage.chatseen','1'); }catch(e){}
  updateSageCue();
  var host=ensureMascot(); if(!host) return;
  var bub=document.getElementById('mBubble');
  bub.innerHTML=mascotChatHtml(); bub.hidden=false;
  var log=document.getElementById('mChatLog'); if(log) log.scrollTop=log.scrollHeight;
  var inp=document.getElementById('mChatInput'); if(inp) inp.focus();
}
function mascotChatHtml(){
  var rows=mascotChatLog.map(function(m,i){
    var body=m.text?esc(m.text):'';
    if(m.pendingAction && m.pendingAction.type==='propose_steps'){
      /* Sage proposed a plan: one checkbox per step, all on by default. Nothing
         is saved until "Add selected"; unchecked steps are simply skipped. */
      var ps=m.pendingAction, goal=(state.goals||[]).find(function(g){ return g.id===ps.params.main_quest_id; });
      var steps=Array.isArray(ps.params.steps)?ps.params.steps:[];
      body+='<div class="mchat-action" id="mact'+i+'"><div>Steps for "'+esc(goal?goal.title:'your main quest')+'"</div>'+
        steps.map(function(st,k){ return '<label class="mstep"><input type="checkbox" class="mstepbox" data-k="'+k+'" checked> '+esc(String(st.title||''))+(st.difficulty?' <span class="hint">('+esc(String(st.difficulty))+')</span>':'')+'</label>'; }).join('')+
        '<button class="btn go small" onclick="sageConfirmAction('+i+')">Add selected</button>'+
        '<button class="btn ghost small" onclick="sageCancelAction('+i+')">Cancel</button></div>';
    } else if(m.pendingAction){
      var p=m.pendingAction, label=(p.type==='add_quest'?'Add quest: "':'Add habit: "')+esc(String(p.params.title||''))+'"';
      body+='<div class="mchat-action"><div>'+label+'</div>'+
        '<button class="btn go small" onclick="sageConfirmAction('+i+')">Yes, add it</button>'+
        '<button class="btn ghost small" onclick="sageCancelAction('+i+')">Cancel</button></div>';
    }
    return '<div class="mchat-row '+m.who+'">'+body+'</div>';
  }).join('') || '<div class="hint" style="text-align:center;margin-top:10px">Ask Sage about your quests, habits, or how to catch up today.</div>';
  return '<div class="mhead"><button class="btn ghost small" aria-label="Back" onclick="toggleMascot(true)">◀</button><b>🦉 Sage</b><button class="btn ghost small" aria-label="Close" onclick="toggleMascot(false)">✕</button></div>'+
    '<div class="mchat-log" id="mChatLog">'+rows+(mascotChatBusy?'<div class="mchat-row sage typing">…</div>':'')+'</div>'+
    '<div class="mchat-input"><input id="mChatInput" maxlength="500" placeholder="Ask Sage…" '+(mascotChatBusy?'disabled':'')+' onkeydown="if(event.key===\'Enter\')sageSend()">'+
    '<button class="btn go small" '+(mascotChatBusy?'disabled':'')+' onclick="sageSend()">Send</button></div>';
}
function sageConfirmAction(i){
  var m=mascotChatLog[i]; if(!m||!m.pendingAction) return;
  var p=m.pendingAction, applied, note;
  if(p.type==='propose_steps'){
    /* read the checkboxes from the card before it re-renders; each checked
       step becomes a quest linked to the main quest through the normal
       add_quest path, so the same validation applies */
    var card=document.getElementById('mact'+i), steps=Array.isArray(p.params.steps)?p.params.steps:[], added=0;
    var boxes=card?card.querySelectorAll('.mstepbox'):[];
    for(var k=0;k<steps.length;k++){
      var box=boxes[k]; if(box && !box.checked) continue;
      if(sageApplyAction('add_quest',{title:steps[k].title,difficulty:steps[k].difficulty,main_quest_id:p.params.main_quest_id})) added++;
    }
    applied=added>0; note=added>0?('Added '+added+' step'+(added===1?'':'s')+'.'):'Nothing selected.';
  } else {
    applied=sageApplyAction(p.type, p.params); note=applied?'Done!':'Could not add that.';
  }
  m.pendingAction=null;
  m.text=(m.text?m.text+'\n\n':'')+note;
  var b=document.getElementById('mBubble'); if(b) b.innerHTML=mascotChatHtml();
}
function sageCancelAction(i){
  var m=mascotChatLog[i]; if(!m||!m.pendingAction) return;
  m.pendingAction=null;
  m.text=(m.text?m.text+'\n\n':'')+'Cancelled.';
  var b=document.getElementById('mBubble'); if(b) b.innerHTML=mascotChatHtml();
}
/* Prior turns as Anthropic-style {role,content} for Sage's conversational
   memory. Built from the in-memory chat log before the current message is
   pushed. Skips empties, keeps user/assistant alternation, caps to recent
   turns; a pending-action bubble (empty text) is described so history stays
   coherent. */
function sageHistory(){
  var out=[];
  for(var i=0;i<mascotChatLog.length;i++){
    var m=mascotChatLog[i], role=(m.who==='you')?'user':'assistant';
    var content=(m.text||'').trim();
    if(!content && m.pendingAction){
      var p=m.pendingAction;
      if(p.type==='propose_steps') content='Proposed steps: '+(Array.isArray(p.params.steps)?p.params.steps.map(function(s){ return String(s.title||''); }).join('; '):'');
      else content=(p.type==='add_quest'?'Proposed adding a quest: ':'Proposed adding a habit: ')+String((p.params&&p.params.title)||'');
    }
    if(!content) continue;
    if(out.length && out[out.length-1].role===role){          // coalesce consecutive same-role (a turn can add several sage bubbles)
      out[out.length-1].content=(out[out.length-1].content+'\n'+content).slice(0,1000);
    } else {
      out.push({role:role, content:content.slice(0,500)});
    }
  }
  return out.slice(-20);
}
function sageAutoNote(type, applied){
  if(!applied) return "Hmm, I couldn't find that one on your list - what's the exact name?";
  if(type==='complete_quest') return 'Done - marked that quest complete. ✓';
  if(type==='complete_habit') return 'Nice - checked that habit off for today. ✓';
  if(type==='log_mood') return 'Logged your mood for today. ✓';
  return 'Done. ✓';
}
function sageSend(){
  var inp=document.getElementById('mChatInput'); if(!inp||mascotChatBusy) return;
  var text=inp.value.trim(); if(!text) return;
  var history=sageHistory();   // prior turns, before this message joins the log
  mascotChatLog.push({who:'you',text:text});
  mascotChatBusy=true;
  track('sage_message_sent');   // never the text itself
  var bub=document.getElementById('mBubble'); if(bub) bub.innerHTML=mascotChatHtml();
  var log=document.getElementById('mChatLog'); if(log) log.scrollTop=log.scrollHeight;
  SMLCloud.chatSage(text, sageBrief(), sageToday(state), history).then(function(r){
    mascotChatBusy=false;
    if(r.ok){
      /* the model may return several actions in one turn - apply every auto
         action, queue a confirm card per confirm action */
      var actions=Array.isArray(r.actions)?r.actions:(r.action?[r.action]:[]);
      var autoNotes=[], confirms=[];
      actions.forEach(function(a){
        var tier=SAGE_ACTION_TIERS[a.type];
        if(tier==='auto') autoNotes.push(sageAutoNote(a.type, sageApplyAction(a.type, a.params)));
        else if(tier==='confirm') confirms.push(a);
      });
      if(r.reply) mascotChatLog.push({who:'sage',text:r.reply});
      if(autoNotes.length) mascotChatLog.push({who:'sage',text:autoNotes.join('\n')});
      confirms.forEach(function(a){ mascotChatLog.push({who:'sage',text:'',pendingAction:{type:a.type,params:a.params}}); });
    } else {
      mascotChatLog.push({who:'sage',text:r.error||'Sage could not reply just now.'});
    }
    if(mascotView==='chat'){
      var b=document.getElementById('mBubble'); if(b) b.innerHTML=mascotChatHtml();
      var l=document.getElementById('mChatLog'); if(l) l.scrollTop=l.scrollHeight;
      var i=document.getElementById('mChatInput'); if(i) i.focus();
    }
  });
}
function mascotMoodSync(){
  var host=ensureMascot(); if(!host) return;
  var b=RPG.briefing(state);
  host.className='m-'+b.mood;
  var aura=host.querySelector('.maura'); if(aura) aura.textContent=MASCOT_AURA[b.mood]||'';
  updateSageCue();
}
/* Once a day, on the first open: Sage's line appears under Today's greeting
   (sageLine()) instead of the bubble popping over the screen. The bubble is
   one tap away through the line's More control. The sml.mascot.day key is the
   once-per-day rule; clear it in devtools to see the line again today. */
function mascotDailyGreet(){
  if(!SAGE_PLAN || !mascotOn()) return;   // the daily line is paused with the draft (SAGE_PLAN)
  var k='sml.mascot.day';
  try{
    if(localStorage.getItem(k)===RPG.todayKey()) return;
    localStorage.setItem(k,RPG.todayKey());
  }catch(e){ return; }
  sageLineDay=RPG.todayKey();
  if(state && tab==='today') render();
}
function toggleMascotSetting(){
  state.settings.mascot=state.settings.mascot===false?true:false;
  persist();
  var host=document.getElementById('mascot');
  if(host) host.style.display=state.settings.mascot===false?'none':'';
  if(state.settings.mascot!==false) mascotMoodSync();
  tglSet('setSage',state.settings.mascot!==false);
}
/* No save means a first run: the empty shell goes up behind the onboarding
   wizard. The five "How it works" slides (tut) are no longer the front door;
   they stay in Settings and, with no hero, still hand over to the wizard. */
/* The wordmark in the header is drawn in pixel tiles; the words stay in the
   page as screen-reader text. PX.watch turns every emoji the app writes into
   its pixel drawing from here on (see art.js). */
function drawArt(){
  if(!window.PX) return;
  var b=$('.logo b');
  if(b && !b.querySelector('.pxtext')) b.innerHTML='<span class="sr-only">SCALE MY LIFE</span>'+PX.text('SCALE MY LIFE','logotext');
  PX.watch(document.body);
}
/* ---------- the opening ----------
   The title assembles from pixel tiles that fly in from everywhere over the
   mosaic, a few tiles catch the accent, then:
   - a returning hero sees "Welcome back" and the intro clears itself after
     about two seconds (any tap skips it). Once per browser session, so a
     reload does not replay it; a cold start of the installed app does.
   - a new player sees the one-line pitch and a Start button that opens the
     wizard.
   It is skipped entirely, and the app (or the wizard) shows at once, when
   the device asks for less motion, when the browser cannot animate (and so in
   the test harness), or when art.js or fx.js did not load. Nothing in the
   game waits on it: the app is already rendered underneath. */
function introPlay(returning, then){
  /* then(true) when the new player chose "I already have an account" */
  var wantAuth=false;
  function finish(){ if(then) then(wantAuth); }
  var ok=window.PX && window.FX && !FX.reduced() && document.body && typeof document.body.animate==='function';
  var seen=false; try{ seen=sessionStorage.getItem('sml.intro')==='1'; }catch(e){}
  if(!ok || (returning && seen)){ finish(); return; }
  try{ sessionStorage.setItem('sml.intro','1'); }catch(e){}
  var el=document.createElement('div');
  el.id='intro';
  if(returning) el.setAttribute('aria-hidden','true');
  else { el.setAttribute('role','dialog'); el.setAttribute('aria-label','Welcome to ScaleMyLife'); }
  el.innerHTML='<div class="introin">'+PX.text('SCALE MY LIFE','introtitle')+
    (returning
      ?'<div class="introsub"><span class="introav">'+avHtml(state.hero.avatar)+'</span>Welcome back, '+esc(state.hero.name)+'</div>'
      :'<div class="introsub two"><b>Get more done.</b><span>Play your life like an RPG.</span></div><button type="button" class="btn go introgo">Start your adventure</button>'+
        (authAvailable()?'<button type="button" class="btn ghost introacct">I already have an account</button>':''))+
    '</div>';
  document.body.appendChild(el);
  /* while the title plays, the app underneath is hidden so the mosaic sky is
     the only thing behind it; leave() fades the app back in */
  document.body.classList.add('introing');
  /* the hidden app cannot be reached by Tab either while the intro shows */
  var hidden=[].filter.call(document.body.children,function(c){ return c!==el && !c.hasAttribute('inert'); });
  hidden.forEach(function(c){ c.setAttribute('inert',''); });
  var px=[].slice.call(el.querySelectorAll('.introtitle .pp'));
  function rnd(a,b){ return a+Math.random()*(b-a); }
  px.forEach(function(p){
    try{
      p.animate([
        { transform:'translate('+rnd(-40,40)+'px,'+rnd(-26,26)+'px) scale('+rnd(0,2.4)+')', opacity:0 },
        { transform:'translate(0,0) scale(1)', opacity:1 }
      ],{ duration:1300, delay:rnd(0,700), easing:'cubic-bezier(.16,1,.3,1)', fill:'backwards' });
    }catch(e){}
  });
  var sub=el.querySelectorAll('.introsub,.introgo,.introacct');
  for(var i=0;i<sub.length;i++){ try{ sub[i].animate([{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}],{duration:700,delay:900+i*140,easing:'cubic-bezier(.2,.9,.3,1)',fill:'backwards'}); }catch(e){} }
  /* a few tiles catch the accent, the way the template's headline does */
  var shimmer=setTimeout(function(){
    px.slice().sort(function(){ return Math.random()-0.5; }).slice(0,9).forEach(function(p,k){
      setTimeout(function(){ p.classList.add('lit'); setTimeout(function(){ p.classList.remove('lit'); },700); },k*80);
    });
  },1500);
  var gone=false, auto=null;
  function leave(){
    if(gone) return; gone=true;
    clearTimeout(auto); clearTimeout(shimmer);
    [].forEach.call(el.querySelectorAll('.introtitle .pg'),function(g){
      try{ g.animate([{transform:'none',opacity:1},{transform:'translate('+rnd(-3,3)+'px,'+rnd(-14,-4)+'px) rotate('+rnd(-30,30)+'deg)',opacity:0}],{duration:520,delay:rnd(0,180),easing:'cubic-bezier(.5,0,.75,0)',fill:'forwards'}); }catch(e){}
    });
    var a=null;
    try{ a=el.animate([{opacity:1},{opacity:0}],{duration:420,delay:260,easing:'ease-in',fill:'forwards'}); }catch(e){}
    document.body.classList.remove('introing');
    hidden.forEach(function(c){ c.removeAttribute('inert'); });
    document.body.classList.add('introout');
    setTimeout(function(){ document.body.classList.remove('introout'); },900);
    /* bye runs once: when the fade finishes, or after 900ms at the latest.
       A browser that pauses animations (a background tab, the phone switching
       apps mid-fade) never reports the fade as finished, and without the
       timer a new player would be left on an empty screen with no wizard. */
    var done=false;
    var bye=function(){ if(done) return; done=true; if(el.parentNode) el.parentNode.removeChild(el); finish(); };
    if(a) a.onfinish=bye;
    setTimeout(bye, a?900:0);
  }
  if(returning){
    el.addEventListener('pointerdown',leave);
    auto=setTimeout(leave,2300);
  } else {
    var startBtn=el.querySelector('.introgo');
    startBtn.addEventListener('click',function(){ if(SND.resume) SND.resume(); leave(); });
    var acctBtn=el.querySelector('.introacct');
    if(acctBtn) acctBtn.addEventListener('click',function(){ wantAuth=true; leave(); });
    setTimeout(function(){ try{ startBtn.focus(); }catch(e){} },1100);
  }
}
function boot(){ drawArt(); applyTheme(); var rec=handleRecoveryHash(); trackScreen(state?tab:'onboarding'); if(state){ seenDay=state.lastSeenDay; navAnim=true; render(); checkFocus(); overtimeGo(); if(!rec) cloudBootPull(); mascotMoodSync(); mascotDailyGreet(); if(!rec) introPlay(true); } else { renderHUDShell(); if(!rec) introPlay(false, function(acct){ if(acct) openAuth('signin','wizard'); else onboarding(); }); } }
/* No hero yet: the app behind the first-run screens is only a placeholder
   (a "?" avatar, "..."), so body.firstrun hides it (styles.css "onboarding
   stage"). render() takes the class off, and every path that makes or loads
   a hero ends in render(). */
function renderHUDShell(){
  document.body.classList.add('firstrun');
  /* park #skillsRow back in the shell first, as render() does: on Progress
     it lives inside #view, and clearing #view below would destroy it (Reset
     everything from Progress then crashed on the new hero's first render) */
  var wrapEl=$('#wrap'), skillsEl=$('#skillsRow'), tabsEl=$('#tabs');
  if(wrapEl && skillsEl && tabsEl && skillsEl.parentNode!==wrapEl) wrapEl.insertBefore(skillsEl, tabsEl);
  $('#hud').innerHTML='<div class="avatar">❔</div><div class="who"><div class="name">…</div></div><div></div>'; $('#tabs').innerHTML=''; $('#skillsRow').innerHTML=''; $('#view').innerHTML=''; }

/* four times a second, so the countdown's seconds turn over on time (and in
   step with the floating timer, which repaints ten times a second) */
setInterval(function(){ if(state){ checkFocus(); if(state.lastSeenDay!==RPG.todayKey()){ render(); } } }, 250);
setInterval(function(){ if(state) checkReminders(); }, 30000);
var lastVisPull=0;
document.addEventListener('visibilitychange', function(){
  if(!state) return;
  if(document.hidden){ flushCloudPush(); return; }   // leaving -> save the latest right away
  /* Returning to the foreground - including a backgrounded PWA resume or a
     bfcache restore, neither of which re-runs boot(). Catch up on a missed
     day rollover right away instead of waiting on the 1s poll interval, which
     can be suspended for hours while the app is backgrounded. Without this,
     a cloud pull below can also silently no-op (the pulled save isn't "ahead"
     if nothing changed overnight), leaving yesterday's completed dailies on
     screen until something else happens to trigger a render. */
  if(state.lastSeenDay!==RPG.todayKey()) render();
  overtimeGo();   // back while a break waited: Focus asks "Still working?"
  var now=Date.now();
  if(now-lastVisPull>5*60000){ lastVisPull=now; cloudBootPull(); }
});
window.addEventListener('pagehide', function(){ if(state) flushCloudPush(); });

/* ---------- diagnostics: keep the last runtime errors so problems are visible ---------- */
var ERRLOG_KEY='sml.errlog.v1';
function logClientError(msg){
  try{
    var log=JSON.parse(localStorage.getItem(ERRLOG_KEY)||'[]');
    log.unshift({t:new Date().toISOString(),m:String(msg).slice(0,300)});
    if(log.length>20) log.length=20;
    localStorage.setItem(ERRLOG_KEY,JSON.stringify(log));
  }catch(e){}
}
function clientErrors(){ try{ return JSON.parse(localStorage.getItem(ERRLOG_KEY)||'[]'); }catch(e){ return []; } }
window.addEventListener('error',function(ev){
  logClientError((ev.message||'error')+' @ '+String(ev.filename||'').split('/').pop()+':'+(ev.lineno||0));
});
window.addEventListener('unhandledrejection',function(ev){
  logClientError('unhandled promise: '+((ev.reason&&ev.reason.message)||ev.reason));
});
function openDiagnostics(){
  var log=clientErrors();
  var m=$('#modal'); m.className='modal show';
  m.innerHTML='<div class="box"><h2>🩺 DIAGNOSTICS</h2>'+
    (log.length?'<div class="hint">The app hit '+log.length+' error'+(log.length===1?'':'s')+' recently. Copy this when reporting a bug.</div>'+
      '<div class="errlog">'+log.map(function(e){ return '<div class="errrow"><span class="et">'+esc(e.t.slice(5,16).replace('T',' '))+'</span>'+esc(e.m)+'</div>'; }).join('')+'</div>'+
      '<div class="setrow"><button class="btn" onclick="copyErrLog()">📋 Copy</button>'+
      '<button class="btn" onclick="localStorage.removeItem(ERRLOG_KEY);openDiagnostics()">🧹 Clear</button>'+
      '<button class="btn" onclick="closeModal()">Close</button></div>'
     :'<div class="hint">No errors recorded. If something ever glitches, the details land here.</div>'+
      '<div class="setrow"><button class="btn" onclick="closeModal()">Close</button></div>')+
    '</div>';
}
function copyErrLog(){
  var txt=clientErrors().map(function(e){ return e.t+' '+e.m; }).join('\n');
  try{ navigator.clipboard&&navigator.clipboard.writeText(txt); }catch(e){}
  toast('📋 <span class="p">Error log copied</span>');
}

boot();
if('serviceWorker' in navigator && location.protocol==='https:'){
  /* mobile PWAs rarely do a hard reload, so old versions used to stick around:
     re-check for updates whenever the app returns to the foreground, and when a
     new service worker takes over, refresh once so the fresh code actually runs */
  var hadSW=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(function(reg){
    document.addEventListener('visibilitychange', function(){
      if(!document.hidden){ try{ reg.update(); }catch(e){} }
    });
  }).catch(function(){});
  var swReloaded=false;
  navigator.serviceWorker.addEventListener('controllerchange', function(){
    if(!hadSW || swReloaded) return;   // first-ever install: nothing old to replace
    swReloaded=true;
    toast('✨ <span class="p">Updating to the latest version…</span>');
    setTimeout(function(){ location.reload(); }, 700);
  });
}
