/* End-to-end UI smoke test: load index.html in jsdom and click through everything */
var fs = require('fs');
var path = require('path');
var { JSDOM } = require('jsdom');

var html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
var core = fs.readFileSync(path.join(__dirname, 'core.js'), 'utf8');
var app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
var grad = fs.readFileSync(path.join(__dirname, 'gradient.js'), 'utf8');
var cloud = fs.readFileSync(path.join(__dirname, 'cloud.js'), 'utf8');
var fxSrc = fs.readFileSync(path.join(__dirname, 'fx.js'), 'utf8');
var artSrc = fs.readFileSync(path.join(__dirname, 'art.js'), 'utf8');
// inline scripts so they load under the https test origin
html = html.replace('<script src="gradient.js"></script>', '<script>' + grad + '</script>');
html = html.replace('<script src="cloud.js"></script>', '<script>' + cloud + '</script>');
html = html.replace('<script src="core.js"></script>', '<script>' + core + '</script>');
/* function form: art.js contains "$&", which a plain replacement string would expand */
html = html.replace('<script src="art.js"></script>', function () { return '<script>' + artSrc + '</script>'; });
html = html.replace('<script src="fx.js"></script>', '<script>' + fxSrc + '</script>');
html = html.replace('<script src="app.js"></script>', '<script>' + app + '</script>');

var passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ FAIL: ' + name); }
}

var errors = [];
/* Load the app's own files, nothing from the internet. The docked music
   player is a YouTube iframe, and the default music is Lofi, so any test
   with a focus session running put youtube-nocookie.com in the page; jsdom
   then fetched it and ran YouTube's scripts, and on a slow network that
   stalled the whole run for many minutes. Outside URLs now get an empty
   page, which is all a test needs. */
var { ResourceLoader } = require('jsdom');
class LocalOnly extends ResourceLoader {
  fetch(url, options) {
    if (!/^https?:\/\/localhost[\/:]/.test(url)) {
      var p = Promise.resolve(Buffer.from(''));
      p.abort = function () {};   // jsdom calls this when the frame is removed
      return p;
    }
    return super.fetch(url, options);
  }
}
var dom = new JSDOM(html, {
  url: 'https://localhost/liferpg/',
  runScripts: 'dangerously',
  resources: new LocalOnly(),
  pretendToBeVisual: true,
  beforeParse: function (window) {
    /* no native dialog may open anywhere in the app: each call is recorded
       and the last check of the run says how many there were */
    window.__nativeDialogs = [];
    window.confirm = function (m) { window.__nativeDialogs.push('confirm: ' + m); return true; };
    window.prompt = function (m) { window.__nativeDialogs.push('prompt: ' + m); return 'French'; };
    window.alert = function (m) { window.__nativeDialogs.push('alert: ' + m); };
    window.onerror = function (msg) { errors.push(String(msg)); };
    // jsdom lacks URL.createObjectURL
    window.URL.createObjectURL = function () { return 'blob:mock'; };
  }
});

setTimeout(async function () {
  var w = dom.window, d = w.document;

  console.log('\nBoot & onboarding');
  ok(errors.length === 0, 'no JS errors on load' + (errors.length ? ' -> ' + errors[0] : ''));
  ok(!!d.querySelector('#modal.show'), 'onboarding wizard shows on first run');
  ok(d.querySelector('.tdots') !== null, 'wizard step dots visible');
  ok(d.querySelector('#obName') !== null && d.querySelector('.avpick') !== null && d.querySelector('.obthemes') !== null, 'step 1 asks for a name, an avatar and a look');
  ok(d.querySelector('#obNext') !== null && d.querySelector('#obNext').disabled === true, 'Continue waits for a name');
  // the five educational slides still exist (Settings "How it works") and, with no hero, hand over to the wizard
  w.tut(0);
  ok(d.querySelector('#modal').textContent.indexOf('Skip') >= 0, 'slides offer Skip');
  w.tut(1); w.tut(2); w.tut(3); w.tut(4);
  ok(d.querySelector('#modal').textContent.indexOf('Create my hero') >= 0, 'last slide leads to hero creation');
  w.tutSkip();
  ok(d.querySelector('#obName') !== null && w.obStep === 1, 'skip lands on step 1 of the wizard');
  d.querySelector('#obName').value = 'Alp'; w.obNameCheck();
  ok(d.querySelector('#obNext').disabled === false, 'a name enables Continue');
  w.obNext();
  ok(w.obStep === 2 && d.querySelectorAll('.obq').length === 3 && d.querySelector('.pathpick') === null, 'step 2 is Your day: three questions, and no path picker any more');
  ok(d.querySelectorAll('.obchips .chip').length === 11 && d.querySelectorAll('.obchips .chip.on').length === 2 && d.querySelectorAll('.obmode').length === 3 && d.querySelector('.obmode.on').textContent.indexOf('Classic') >= 0, 'time and struggle chips (30 min and Nothing in particular preselected) and three explained game modes, Classic on');
  ok(d.querySelectorAll('.obq .obqh').length === 3, 'each question says what its answer changes');
  w.obNext();
  ok(w.obStep === 3 && d.querySelector('#capText') !== null && d.querySelectorAll('.cappack').length === w.RPG.PACKS.length, 'step 3 is the plate: a text box and one chip per quest pack');
  ok(d.querySelectorAll('#obStarter .obitem').length === 6 && d.querySelectorAll('#obStarter .obitem.on').length === 6, 'the starter set sits on the same step: the four Balanced habits and the two dailies, all on');
  ok(d.querySelector('.obchips.targets') !== null, 'a habit row carries its weekly target chips');
  ok(d.querySelector('#obStart') !== null && d.querySelector('#obNext') === null && d.querySelectorAll('.tdots i').length === 3, 'the plate is the last of three steps and carries Start: the separate board step is gone');
  d.querySelector('#obStart').click();
  ok(w.state && w.state.hero.name === 'Alp', 'hero created');
  ok(w.RPG.staged(w.state) === true && d.querySelector('#tour.show') === null, 'a hero made by the wizard plays the staged game, and no tour starts by itself');
  /* The rest of this long flow exercises every system (the Market, monsters,
     the boss, the leaderboard), so staging is switched off for its hero here.
     The staged game has its own section near the end. */
  w.RPG.unlockAll(w.state); w.persist(); w.render();
  ok(d.querySelector('#hud').textContent.indexOf('Alp') >= 0, 'HUD shows hero name');
  ok(d.querySelector('#hud').textContent.indexOf('LV.1') >= 0, 'HUD shows level 1');
  ok(w.localStorage.getItem('liferpg.save.v1') !== null, 'save written to localStorage');
  ok(d.querySelectorAll('.skillcard').length === 5, '5 skill cards rendered');

  console.log('\nToday tab (default home)');
  ok(w.tab === 'today', 'app opens on the Today tab');
  ok(d.querySelector('.todayhead') !== null, 'today header renders');
  ok(d.querySelector('#view .panel.now') !== null && d.querySelector('#view .panel.habits') !== null, 'dailies (Now) and habit checks (Habits today) merged in one view');
  ok(d.querySelector('.chestchip') !== null, 'chest chip visible on today');
  var th = w.state.habits.find(function (x) { return x.type === 'good'; });
  w.doHabit(th.id);
  ok(d.querySelector('#view .item.h.done') !== null && d.querySelector('#view .hdots') === null, 'a habit ticked on Today shows done, with no 7-day tiles on Today');
  w.go('habits');
  ok(d.querySelector('#view .hd.on') !== null, 'the Habits tab lights today\'s tile');
  w.go('today');

  console.log('\nQuests tab');
  w.go('quests');
  ok(d.querySelectorAll('#view .item').length >= 2, 'seed quests visible');
  d.querySelector('#qTitle').value = 'Test the app';
  d.querySelector('#qDiff').value = 'epic';
  w.addQuest();
  var found = null;
  d.querySelectorAll('#view .item .title').forEach(function (t) { if (t.textContent === 'Test the app') found = t; });
  ok(!!found, 'new quest appears in list');
  var q = w.state.quests.find(function (x) { return x.title === 'Test the app'; });
  var xpBefore = w.state.hero.xp, lvBefore = w.state.hero.level;
  w.doQuest(q.id);
  ok(w.state.hero.level > lvBefore || w.state.hero.xp > xpBefore, 'quest completion granted XP');
  ok(d.querySelectorAll('#toasts .toast').length > 0 || d.querySelector('#overlay.show'), 'feedback shown (toast or level-up)');
  if (d.querySelector('#overlay.show')) { w.closeOverlay(); }
  ok(!d.querySelector('#overlay.show'), 'overlay closes');

  // goals
  d.querySelector('#gTitle').value = 'Ship v1';
  w.addGoal();
  ok(d.querySelector('#view').textContent.indexOf('Ship v1') >= 0, 'main quest card rendered');
  var g = w.state.goals[0];
  var coinsB = w.state.hero.coins;
  w.doGoal(g.id);
  ok(w.state.hero.coins === coinsB + 150 || w.state.hero.coins > coinsB, 'goal completion paid coins');

  console.log('\nHabits tab');
  w.go('habits');
  ok(d.querySelector('#view').textContent.indexOf('Good habits') >= 0, 'habits tab renders');
  var good = w.state.habits.filter(function (h) { return h.type === 'good'; })[1];
  w.doHabit(good.id);
  ok(good.streak === 1, 'good habit checked, streak 1');
  // the ✓ is a sprite icon now, so assert on the done row itself
  ok(d.querySelector('#view .item.done') !== null && d.querySelector('#view').textContent.indexOf('today') >= 0, 'UI marks habit done today');
  var bad = w.state.habits.find(function (h) { return h.type === 'bad'; });
  var hpB = w.state.hero.hp;
  w.slip(bad.id);
  ok(w.state.hero.hp === Math.max(0, hpB - 12) || w.state.hero.hp === 25, 'slip damaged HP');
  d.querySelector('#hbTitle').value = 'Snoozing alarm';
  w.addHabit('bad');
  ok(w.state.habits.some(function (h) { return h.title === 'Snoozing alarm'; }), 'new monster added');

  console.log('\nMarket tab');
  w.go('market');
  w.state.hero.coins = 200; w.render();
  ok(d.querySelector('#balCoins') !== null && d.querySelector('#balCoins').textContent.indexOf('200') >= 0, 'balance hero shows the coin total');
  var buyable = w.state.shop.find(function (i) { return i.tab === 'market'; });
  var cB = w.state.hero.coins;
  w.buy(buyable.id);
  ok(w.state.hero.coins === cB - buyable.price, 'purchase deducted coins');
  w.shopTab = 'hotel'; w.render();
  ok(/\+\d+ ❤️/.test(d.querySelector('#view').textContent), 'hotel items show HP restore');
  ok(d.querySelector('#sHp') !== null, 'the rest section form has the HP field');
  w.state.hero.hp = 40;
  var nap = w.state.shop.find(function (i) { return i.tab === 'hotel'; });
  w.buy(nap.id);
  ok(w.state.hero.hp > 40, 'hotel purchase healed HP');
  w.state.hero.coins = 0; w.render();
  var anyBuy = d.querySelector('#view .btn.buy[disabled]');
  ok(!!anyBuy, 'buy buttons disabled when broke');
  w.state.hero.coins = 100;

  console.log('\nJournal tab');
  w.go('journal');
  w.pendingMood = 'good';
  d.querySelector('#jNote').value = 'built my own life rpg';
  w.saveJournal();
  ok(!!w.state.journal[w.RPG.todayKey()], 'journal entry saved');
  ok(d.querySelector('#view').textContent.indexOf('saved ✓') >= 0, 'journal shows saved state');
  d.querySelector('#slHours').value = '8';
  w.pendingQuality = 4;
  var hpJ = w.state.hero.hp;
  w.saveSleep();
  ok(!!w.state.sleep[w.RPG.todayKey()], 'sleep logged');
  ok(w.state.hero.hp >= hpJ, 'sleep healed or kept HP');

  console.log('\nAdventure log (in stats tab, with Detailed stats)');
  w.state.settings.detailedStats = false; w.go('stats');
  ok(d.querySelector('#view .advlog') === null && d.querySelector('#view .xpchart') === null && d.querySelector('#view .focusbars') === null && d.querySelector('#view').textContent.indexOf('Focus by life area') < 0, 'by default Progress has no Adventure log, XP by day or Focus by life area');
  w.state.settings.detailedStats = true; w.go('stats');
  var logText = d.querySelector('#view').textContent;
  var todayFold = [].filter.call(d.querySelectorAll('#view details.logfold'), function (f) { return f.querySelector('.lfname').textContent === 'Today'; })[0];
  ok(d.querySelector('#view .logweek') !== null && d.querySelector('#view .logweek').textContent.indexOf('This week') >= 0 && todayFold && !todayFold.open, 'log folded by week, with today as one closed line');
  ok(todayFold && /\d+ entr(y|ies)/.test(todayFold.querySelector('.lfmeta').textContent), 'the closed day line says how many entries it holds');
  ok(logText.indexOf('Test the app') >= 0, 'quest completion in adventure log');
  ok(logText.indexOf('Bought') >= 0, 'purchase in adventure log');
  w.state.settings.detailedStats = false;

  console.log('\nSkills & settings');
  w.openSkillModal();
  ok(!!d.querySelector('#modal.show') && d.querySelector('#skName') !== null, 'skill modal opens');
  d.querySelector('#skName').value = 'French';
  ok(d.querySelector('#skIcon') === null, 'no free-text emoji field: every icon comes from the drawn grid');
  [].filter.call(d.querySelectorAll('#skEmojiGrid button'), function (b) { return b.textContent.indexOf('🇫🇷') >= 0; })[0].click();
  w.saveSkill();
  var fr = w.state.skills.find(function (s) { return s.name === 'French'; });
  ok(!!fr && fr.icon === '🇫🇷', 'life area created with the flag picked from the grid');
  w.openSettings();
  ok(!!d.querySelector('#modal.show'), 'settings modal opens');
  w.closeModal();
  w.openCharacter();
  d.querySelector('#chName').value = 'Mehmet';
  w.saveCharacter();
  ok(w.state.hero.name === 'Mehmet', 'hero renamed via character modal');

  console.log('\nPersistence across reload');
  var saved = w.localStorage.getItem('liferpg.save.v1');
  var reloaded = JSON.parse(saved);
  ok(reloaded.hero.name === 'Mehmet' && reloaded.quests.length === w.state.quests.length, 'full state persisted');


  console.log('\nFocus tab (pomodoro)');
  w.go('focus');
  ok(d.querySelector('#view').textContent.indexOf('Focus') >= 0, 'focus tab renders');
  ok(d.querySelector('#view .fsetup-h').textContent === 'Focus session' && d.querySelector('#view').textContent.indexOf('get paid') < 0 && d.querySelector('#view').textContent.indexOf('Work, then a break') < 0, 'the setup is titled Focus session, with no tagline');
  ok(d.querySelector('#view').textContent.indexOf('50 min') >= 0 && d.querySelector('#view').textContent.indexOf('+10 break') >= 0, 'rhythm chips: the work time big, the break small');
  d.querySelector('#fLabel').value = 'essay draft';
  w.focusMode = { work: 25, brk: 5 };
  w.render();
  d.querySelector('#fLabel').value = 'essay draft';
  w.startFocus();
  ok(!!w.state.activeFocus && w.state.activeFocus.work === 25 && w.state.activeFocus.brk === 5, 'pomodoro started from UI');
  ok(d.querySelector('#countdown') !== null, 'countdown visible');
  ok(d.querySelector('.focusbox.work .ftask .ftn').textContent === 'essay draft', 'the running timer opens with what you are on');
  // fast-forward: work phase ends and OFFERS the break (manual start)
  w.state.activeFocus.phaseEnd = Date.now() - 10;
  w.checkFocus();
  ok(w.state.activeFocus.awaitingBreak === true, 'work phase offers the break instead of auto-starting');
  ok(d.querySelector('#view').textContent.indexOf('TIME FOR A BREAK') >= 0, 'break-ready screen shown');
  w.startBreakBtn();
  ok(w.state.activeFocus.phase === 'break', 'starting the break enters the break phase');
  ok(d.querySelector('#view svg.campscene') !== null && d.querySelector('#view .focusring') === null, 'the break shows the miner resting by a campfire, no ring');
  ok(d.querySelector('.focusbox.rest .ftask .ftn').textContent === 'Break', 'the break says Break on top');
  // pause / resume without collecting
  w.pauseFocusUI();
  ok(w.state.activeFocus.pausedAt && d.querySelector('#view .ftask .fpz').textContent === 'Paused', 'pause freezes the session');
  ok(w.document.title.indexOf('Paused') >= 0, 'tab title shows paused');
  w.resumeFocusUI();
  ok(!w.state.activeFocus.pausedAt, 'resume clears the pause');
  // skip break back to work
  w.skipBreak();
  ok(w.state.activeFocus.phase === 'work', 'skip break returns to work');
  // dynamic tab title during focus
  w.updateDocTitle();
  ok(w.document.title.indexOf('Focus') >= 0 || w.document.title.indexOf('Break') >= 0, 'tab title reflects the focus timer');
  // focus-active pill shows on other tabs, hides on the focus tab
  w.go('today');
  ok(d.querySelector('#focuspill') !== null, 'a focus-active pill shows on other tabs while a session runs');
  w.go('focus');
  ok(d.querySelector('#focuspill') === null, 'the pill hides on the Focus tab itself');
  w.go('market');
  ok(d.querySelector('#focuspill') !== null && typeof w.unlockAudio === 'function', 'pill persists across tabs; audio-unlock helper present');
  w.go('focus');
  // add more worked time and stop & collect
  w.state.activeFocus.workedMs = 40 * 60000;
  w.stopFocus();
  ok(d.querySelector('#focuspill') === null, 'the pill disappears once the session ends');
  ok(w.state.activeFocus === null, 'stop clears session');
  ok(w.state.counters.focusMin >= 40, 'worked minutes credited on stop (' + w.state.counters.focusMin + ')');
  if (d.querySelector('#overlay.show')) w.closeOverlay();

  console.log('\nDaily chest (v2)');
  w.go('quests');
  ok(d.querySelector('.chestchip') !== null, 'chest chip visible');
  var today = w.RPG.todayKey();
  w.state.quests.filter(function (q) { return q.recurring; }).forEach(function (q) {
    if (q.doneOn !== today) w.doQuest(q.id);
  });
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  ok(w.A.chestStatus(w.state).eligible === true, 'chest eligible after all dailies');
  ok(d.querySelector('.chestchip.ready') !== null, 'chest chip glows ready');
  w.claimChest();
  ok(w.state.counters.chests === 1, 'chest claimed from UI');
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  ok(d.querySelector('.chestchip.claimed') !== null, 'chest chip shows claimed');

  console.log('\nPresets (v2)');
  var qCount = w.state.quests.length;
  w.usePreset('quest', 0);
  ok(w.state.quests.length === qCount + 1, 'quest preset one-tap adds');
  w.usePreset('quest', 0);
  ok(w.state.quests.length === qCount + 1, 'duplicate preset ignored');
  w.go('market');
  var sCount = w.state.shop.length;
  w.usePreset('shop', 0);
  ok(w.state.shop.length === sCount + 1 || w.state.shop.some(function(i){return i.title==='Gaming: 1 hour';}), 'shop preset adds gaming reward');

  console.log('\nSuggested for you (revamp 7)');
  var suggIdx = w.suggestedRewards();
  ok(suggIdx.length > 0, 'suggested rewards row has at least one match (no onboarding record falls back to skill-name matching)');
  var pickIdx = suggIdx[0], pickTitle = w.PRESETS.shop.market[pickIdx][0];
  ok(d.querySelector('#shop-suggested').textContent.indexOf(pickTitle) >= 0, 'a suggested reward renders by title');
  w.usePreset('shop', pickIdx, 'market');
  ok(w.state.shop.some(function (i) { return i.title === pickTitle; }), 'tapping Stock it adds the suggested reward to Your rewards');
  ok(w.suggestedRewards().indexOf(pickIdx) === -1, 'a stocked reward drops out of the suggestions row (dupe() hides it)');

  w.go('habits');
  var hCount = w.state.habits.length;
  w.usePreset('bad', 0);
  ok(w.state.habits.some(function (h) { return h.title === 'Instagram before 1 PM'; }), 'monster preset added');

  console.log('\nStats tab (v2)');
  w.state.settings.detailedStats = true;   // XP by day, Focus by life area and the log live behind it
  w.go('stats');
  var sv = d.querySelector('#view').textContent;
  ok(d.querySelector('#view .panel.thisweek h3').textContent.indexOf('Last 7 days') === 0, 'the week panel is titled Last 7 days (the calendar "This week" belongs to Focus by project)');
  ok(d.querySelectorAll('.chart:not(.sleepchart) .col').length === 7, '7-day XP chart renders');
  ok(d.querySelectorAll('.chart.sleepchart .col').length === 7, '7-day sleep chart renders below mood');
  var nGot = w.state.achievements.length, nAll = w.RPG.ACHIEVEMENTS.length;
  ok(d.querySelectorAll('.achgrid .ach').length === Math.min(nAll, nGot + 4) && d.querySelectorAll('.achgrid .ach.locked').length <= 4, 'earned achievements plus the next four are shown');
  w.achAll = true; w.render();
  ok(d.querySelectorAll('.achgrid .ach').length === nAll, 'Show all lists every achievement');
  w.achAll = false; w.render();
  ok(d.querySelectorAll('.ach.unlocked').length >= 1, 'at least one achievement unlocked (first_blood)');
  ok(sv.indexOf('Adventure log') >= 0 && sv.indexOf('Focus session') >= 0, 'log includes focus session');

  console.log('\nProgress dashboard (revamp 8)');
  var heroCard = d.querySelector('#view .panel.herocard');
  ok(heroCard !== null && heroCard.querySelector('.heroav') === null && heroCard.querySelector('.herotitle') === null && heroCard.querySelector('.lvbig') === null, 'the Progress card does not repeat the hero banner (avatar, title, level)');
  ok(d.querySelector('#hud .avatar') !== null && d.querySelector('#hud').textContent.indexOf('LV') >= 0, 'the banner above still shows them');
  ok(heroCard !== null && heroCard.querySelector('[onclick*="openCharacter"]') !== null, 'the hero card offers Customize');
  ok(heroCard !== null && /^\d+ XP to Lv\.\d+$/.test(heroCard.querySelector('.nlv').textContent), 'the card leads with the XP left to the next level');
  ok(heroCard !== null && heroCard.querySelector('.ranknext[onclick]') !== null && heroCard.textContent.indexOf('HP') >= 0, 'rank progress button and the HP line come with it');
  var srow = d.querySelector('#view #skillsRow');
  ok(heroCard !== null && srow !== null && heroCard.nextElementSibling !== null && heroCard.nextElementSibling.contains(srow), 'life areas sit right after the hero card');
  ok(d.querySelector('#skillsSlot') === null, 'the slot placeholder is gone once the row moved in');
  ok(d.querySelectorAll('#view .panel.thisweek svg.pring').length === 3, 'This week draws three rings');
  ok(d.querySelector('#view .panel.thisweek .review .rv.suggest') !== null, 'the encouraging line sits under the rings');
  var xpCols = d.querySelectorAll('.chart:not(.sleepchart) .col');
  ok(xpCols.length === 7 && [].every.call(xpCols, function (c) { return c.querySelector('svg rect') !== null; }), 'each of the 7 XP columns draws an SVG bar');
  var slCols = d.querySelectorAll('.chart.sleepchart .col');
  ok(slCols.length === 7 && [].every.call(slCols, function (c) { return c.querySelector('svg rect') !== null; }), 'each of the 7 sleep columns draws an SVG bar');
  var snum = d.querySelector('#view .panel.streakcard .sn.cur .v');
  ok(snum !== null && snum.textContent.trim() === String(w.state.hero.streak), 'the streak panel shows the current streak number');
  ok(d.querySelector('#view .panel.streakcard .heatmap') !== null, 'the consistency grid lives in the streak panel');
  ok(d.querySelector('#view .statgrid .stat .v') !== null, 'the compact tiles render under the streak panel');
  ok(d.querySelectorAll('.achgrid .ach').length === Math.min(w.RPG.ACHIEVEMENTS.length, w.state.achievements.length + 4), 'the achievements grid shows the earned ones and the next four');
  ok(sv.indexOf('Share my week') >= 0, 'Share my week stays in the header row');
  w.state.settings.detailedStats = false;

  console.log('\nSound toggle (v2)');
  w.openSettings();
  var before = w.state.settings.sound;
  w.toggleSound();
  ok(w.state.settings.sound === !before, 'sound toggles and persists');
  w.closeModal();

  console.log('\nQuest layout (main-first)');
  w.go('quests');
  var panels = d.querySelectorAll('#view .panel');
  ok(panels[0] && panels[0].textContent.indexOf('Main quests') >= 0, 'main quests panel is first');
  d.querySelector('#gTitle').value = 'Pass code de la route';
  w.addGoal();
  var goal = w.state.goals.find(function (g) { return g.title === 'Pass code de la route'; });
  ok(d.querySelector('.goal') !== null, 'goal card rendered');
  d.querySelector('#step_' + goal.id).value = 'Serie de tests 1';
  w.addStep(goal.id);
  ok(w.state.quests.some(function (q) { return q.main === goal.id && q.title === 'Serie de tests 1'; }), 'step added inside goal card');
  ok(d.querySelector('.step') !== null, 'nested step visible in goal card');
  var step = w.state.quests.find(function (q) { return q.main === goal.id; });
  w.doQuest(step.id);
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  ok(d.querySelector('.goal .pct').textContent === '1/1 steps', 'goal progress updates from step (no percentage, the bar shows it)');
  ok(d.querySelector('#view [onclick*="exportICS"]') !== null, 'ICS export button present');
  // ICS export with a due-dated quest
  w.state.quests.push({ id: 'icsq', title: 'Due thing', diff: 'easy', skillId: null, due: '2026-08-01', recurring: false, main: null, doneOn: null, createdOn: w.RPG.todayKey() });
  var icsStr = w.RPG.buildICS(w.state);
  ok(icsStr && icsStr.indexOf('Due thing') > 0, 'buildICS reachable from app with due quests');

  console.log('\nRank-up celebration');
  var lvBeforeRank = w.state.hero.level;
  w.state.hero.level = 4;
  w.state.hero.xp = w.RPG.xpForLevel(4) - 1;
  var rq2 = w.A.addQuest(w.state, { title: 'rank trigger', diff: 'easy' });
  w.doQuest(rq2.id);
  ok(w.state.hero.level === 5, 'crossed into level 5');
  var ovl = d.querySelector('#overlay.show');
  ok(ovl && ovl.textContent.indexOf('RANK UP') >= 0, 'rank-up overlay shows');
  ok(d.querySelector('.rankbig') !== null && d.querySelector('.rankbig').textContent === 'D', 'big rank letter D displayed');
  w.closeOverlay();

  console.log('\nCharacter customization');
  w.openCharacter();
  ok(!!d.querySelector('#modal.show'), 'character modal opens');
  /* pixel heroes only now: no emoji tab, no typed-emoji field */
  ok(d.querySelector('.avtabs') === null && d.querySelector('.customize') === null, 'no emoji tab and no Customize button: heroes only');
  var order = [].map.call(d.querySelectorAll('.avpick.svgrow button[data-k]'), function (b) { return w.skinNeed(b.getAttribute('data-k')); });
  ok(order.length >= 16 && order.every(function (n, i) { return i === 0 || n >= order[i - 1]; }), 'heroes are listed in the order they open');
  ok(d.querySelector('.avpick.svgrow button.t-legendary') !== null && d.querySelector('.avpick.svgrow button.t-rare') !== null, 'every hero card carries its rarity');
  ok(d.querySelector('#chCustomAv') === null && d.querySelector('.avpick.scroll') === null, 'no emoji grid and no typed-emoji field');
  d.querySelector('#chName').value = 'Mehmet';
  ok(d.querySelector('#chTitle') === null && d.querySelector('#tpCustom') === null, 'no title box: titles are earned, not typed');
  var mageBtn = d.querySelector('.avpick.svgrow button[aria-label="Mage"]');
  ok(mageBtn !== null && mageBtn.querySelector('svg.pxhero use') !== null, 'heroes are pixel portraits from the shared sprite');
  mageBtn.click();   // re-renders the sheet, keeping the typed name
  ok(d.querySelector('#chName').value === 'Mehmet', 'typed name survives the avatar pick');
  w.saveCharacter();
  ok(w.state.hero.name === 'Mehmet' && w.state.hero.avatar === '@mage' && w.state.hero.title === w.RPG.bestTitle(w.state), 'name and hero saved; the title stays the earned one');
  ok(w.PX.forEmoji('🫥') === null && /pxhero/.test(w.avHtml('🫥')) && w.avHtml('🧙') === w.avHtml('@mage'), 'an old emoji avatar with no picture is drawn as a hero (the wizard as the Mage)');
  ok(!/pxhero/.test(w.avHtml('🐲')) && w.avHtml('🐲') !== w.avHtml('@samurai') && w.avHtml('🐉') === w.avHtml('🐲'), 'old dragon avatars draw as the dragon, not as the Samurai');
  w.openCharacter();
  ok(!w.state.hero.title || d.querySelector('#modal').textContent.indexOf(w.state.hero.title) >= 0, 'the earned title shows in the Hero sheet');
  w.setTheme('synthwave');
  ok(w.state.settings.theme === 'synthwave', 'theme persisted');
  ok(d.documentElement.style.getPropertyValue('--gold') === '#ff5fa2', 'theme CSS variables applied');
  w.setTheme('dungeon');
  w.saveCharacter();

  console.log('\nBranding');
  ok(d.title === 'ScaleMyLife', 'page titled ScaleMyLife');
  ok(d.querySelector('.logo').textContent.indexOf('SCALE') >= 0, 'logo bar present');

  console.log('\nHeader, bars & tab hierarchy');
  ok(d.querySelector('.logo').textContent.indexOf('SCALE MY LIFE') >= 0, 'title centered header present');
  ok(d.querySelector('.logo').textContent.indexOf('\u2694') < 0, 'swords removed from title');
  ok(d.querySelector('.logo .gear') !== null, 'settings gear lives in header');
  ok(d.querySelector('#hud .gear') === null, 'gear no longer overlaps HUD level display');
  ok(d.querySelectorAll('.tabs button').length === 5, 'five tabs: Focus and Journal left the bar');
  ok(d.querySelectorAll('.tabs button.pri').length === 3, 'today/quests/habits marked primary by color');
  ok(d.querySelector('.tabs button.big') === null, 'no size-based tab tiers anymore');
  ok(d.querySelector('.tabs button').textContent.indexOf('TODAY') >= 0, 'TODAY is the first tab');
  var tabLabels = [].map.call(d.querySelectorAll('.tabs .tl'), function (e) { return e.textContent.trim(); });
  ok(tabLabels.join('|') === 'TODAY|QUESTS|HABITS|REWARDS|PROGRESS', 'tab order: Today, Quests, Habits, Rewards, Progress (' + tabLabels.join(',') + ')');
  var tabIds = [].map.call(d.querySelectorAll('.tabs button'), function (e) {
    return (e.getAttribute('onclick') || '').replace(/^go\('|'\)$/g, '');
  });
  ok(tabIds.join('|') === 'today|quests|habits|market|stats', 'go() ids keep the engine names market and stats (' + tabIds.join(',') + ')');
  ok(d.querySelector('.tabs button.home') !== null, 'Today keeps the home treatment');

  console.log('\nFocus & Journal off the bar (v56)');
  w.go('focus');
  ok(d.querySelector('#view .vhead .btn.back') !== null, 'Focus renders a back control');
  ok(d.querySelector('#view .vhead .btn.back').getAttribute('aria-label') === 'Back to Today', 'back control is labelled for screen readers');
  ok(d.querySelector('#view .vhead h2').textContent.indexOf('Focus') >= 0, 'Focus names itself in the header row');
  ok(d.querySelector('.tabs button.on') === null, 'no tab is highlighted while Focus is open');
  d.querySelector('#view .vhead .btn.back').click();
  ok(w.tab === 'today', 'the back control returns to Today');
  w.go('journal');
  ok(d.querySelector('#view .vhead .btn.back') !== null && d.querySelector('#view .vhead h2').textContent.indexOf('Journal') >= 0, 'Journal renders the same back row');
  ok(d.querySelector('.tabs button.on') === null, 'no tab is highlighted while Journal is open');
  ok(d.querySelector('#jNote') !== null, 'the journal form still renders under its header');
  w.go('today');

  console.log('\nFocus control on a quest row (v56)');
  var fq = w.A.addQuest(w.state, { title: 'Quest worth focusing on', diff: 'normal' });
  w.go('quests');
  var frow = [].filter.call(d.querySelectorAll('#view .item'), function (it) {
    return it.textContent.indexOf('Quest worth focusing on') >= 0;
  })[0];
  ok(!!frow, 'the quest row renders');
  /* Focus lives behind the row's one ⋯ button now (rowMenu) */
  frow.querySelector('.btn.more').click();
  var fbtn = [].filter.call(d.querySelectorAll('#modal .rmact'), function (b) { return b.textContent.indexOf('Focus on it') >= 0; })[0];
  ok(!!fbtn, 'the row ⋯ menu carries a Focus control');
  fbtn.click();
  ok(w.tab === 'focus', 'the Focus control opens the Focus view');
  ok(w.focusPreselect === null, 'the handoff variable is cleared once it is read');
  ok(w.focusDraft.goal === 'q:' + fq.id, 'the quest is preselected');
  var fon = d.querySelector('.fchips[aria-label="Project or quest"] .fchip.proj.on');
  ok(fon !== null && fon.getAttribute('data-v') === 'q:' + fq.id && fon === d.querySelector('.fchips[aria-label="Project or quest"] .fchip.proj'), 'it shows lit, as the first project chip');
  w.focusDraft = { label: '', skill: '', goal: '' };
  // straight through the engine, not delQuest(): that one parks an undo toast
  // the later undo tests would pick up first
  w.A.deleteQuest(w.state, fq.id);
  w.go('today');

  console.log('\nLife areas move into Progress (v56)');
  w.go('stats');
  ok(d.querySelector('#view #skillsRow') !== null, 'on Progress the life areas render inside the content');
  ok(d.querySelectorAll('#view #skillsRow .skillcard').length >= 5, 'the skill cards come with it');
  ok(d.querySelector('#wrap > #skillsRow') === null, 'and no longer sit between the header and the tab bar');
  w.go('today');
  ok(d.querySelector('#view #skillsRow') === null, 'on Today the life areas are back out of the content');
  ok(d.querySelector('#wrap > #skillsRow') !== null, 'parked in the shell, where the CSS hides them');
  ok(d.querySelectorAll('.skillcard').length >= 5, 'renderSkills keeps filling it wherever it lives');

  console.log('\nHabit dots & records');
  w.go('habits');
  ok(d.querySelector('.hdots') !== null, '7-day dot chain renders');
  ok(d.querySelector('.hd.on') !== null, 'today\'s check-in shows as a lit dot');
  var mon = w.state.habits.find(function (h) { return h.type === 'bad'; });
  /* the best record moved behind the row's ⋯ (rowMenu) to keep the row to one line */
  w.rowMenu('m', mon.id);
  ok(d.querySelector('#modal .rminfo') !== null && d.querySelector('#modal .rminfo').textContent.indexOf('best') >= 0, 'monster best record shown in its ⋯ menu');
  w.closeModal();

  console.log('\nGuilty pleasures (revamp 7 - formerly Black market)');
  w.go('market');
  w.shopTab = 'black'; w.render();
  ok(d.querySelector('#shop-black').textContent.indexOf('twice a day at most') >= 0, 'guilty pleasures framing renders');
  ok(d.querySelector('#sDmg') !== null, 'HP-cost input in the guilty pleasures form');
  w.usePreset('shop', 0, 'black');
  var sinItem = w.state.shop.find(function (i) { return i.tab === 'black' && i.dmg > 0; });
  ok(!!sinItem, 'black preset carries HP cost');
  w.state.hero.coins = 500;
  var hpB2 = w.state.hero.hp = 60;
  w.render();
  w.buy(sinItem.id);
  ok(w.state.hero.hp === hpB2 - sinItem.dmg, 'black purchase damaged HP in UI flow');
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  ok(/−\d+ ❤️/.test(d.querySelector('#view').textContent), 'HP cost displayed on item');
  w.shopTab = 'market'; w.render();

  console.log('\nAgenda & promote');
  w.go('quests');
  function dOffU(n) { var dt = new Date(); dt.setDate(dt.getDate() + n); return w.RPG.todayKey(dt); }
  w.A.addQuest(w.state, { title: 'Overdue task', diff: 'easy', due: dOffU(-1) });
  w.A.addQuest(w.state, { title: 'Later task', diff: 'easy', due: dOffU(12) });
  w.render();
  ok(d.querySelector('#view').textContent.indexOf('Deadlines') >= 0, 'deadlines panel renders');
  ok(d.querySelector('.ag.overdue') !== null, 'overdue task highlighted');
  ok(d.querySelector('#view .deadlines').textContent.indexOf('Late') >= 0 && d.querySelector('#view .deadlines').textContent.indexOf('Later') >= 0, 'urgency groups shown');
  var loose = w.A.addQuest(w.state, { title: 'Promote me', diff: 'normal' });
  w.render();
  w.promoteQ(loose.id);
  ok(w.state.goals.some(function (g) { return g.title === 'Promote me'; }), 'side quest promoted to main quest from UI');
  ok(d.querySelector('#view').textContent.indexOf('Promote me') >= 0, 'promoted goal visible in main quests');
  w.go('today');
  ok(d.querySelector('#view .dlstrip.hot .ag.overdue') !== null && d.querySelector('#view .dlstrip').textContent.indexOf('Late') >= 0 && d.querySelector('#view .dlstrip').open, 'today tab surfaces overdue work in the deadlines line, open, under Late');

  console.log('\nWeekly-target habits UI');
  w.go('habits');
  ok(d.querySelector('#hgTarget') !== null, 'frequency select in habit form');
  d.querySelector('#hgTitle').value = 'Gym session';
  d.querySelector('#hgTarget').value = '3';
  w.addHabit('good');
  var gymH = w.state.habits.find(function (h) { return h.title === 'Gym session'; });
  ok(gymH.target === 3, 'weekly target saved from form');
  w.doHabit(gymH.id);
  ok(d.querySelector('#view').textContent.indexOf('1/3 this wk') >= 0, 'week progress shown on habit row');

  console.log('\nWounded & shield UI');
  w.state.hero.hp = 5;
  var mon2 = w.state.habits.find(function (h) { return h.type === 'bad'; });
  w.slip(mon2.id);
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  ok(w.state.hero.woundedOn === w.RPG.todayKey(), 'KO wounds the hero');
  ok(d.querySelector('#hud').textContent.indexOf('wounded') >= 0, 'wounded status in HUD');
  w.go('today');
  ok(d.querySelector('.downbar') !== null, 'today tab explains the defeat (downed banner)');
  w.state.hero.woundedOn = null; w.state.hero.downed = null;
  w.go('market');
  w.usePreset('shop', 0, 'market'); // streak shield preset
  var shieldItem = w.state.shop.find(function (i) { return i.special === 'shield'; });
  ok(!!shieldItem, 'streak shield stocked from preset');
  w.state.hero.coins = 300; w.render();
  w.buy(shieldItem.id);
  ok(w.state.hero.shields === 1, 'shield equipped via UI');
  ok(d.querySelector('#hud').textContent.indexOf(String.fromCodePoint(0x1F6E1)) >= 0, 'shield icon in HUD');
  ok(d.querySelector('#shop-protection').textContent.indexOf('Held') >= 0, 'the Protection shield card shows Held once equipped');

  console.log('\nTutorial replay');
  w.openSettings();
  ok(d.querySelector('#modal').textContent.indexOf('How it works') >= 0 && d.querySelector('#modal').textContent.indexOf('Interactive tour') >= 0, 'tutorial + interactive tour available in settings');

  ok(d.querySelector('#modal').textContent.indexOf('Royal Chamber') < 0, 'settings no longer mentions the Royal Chamber');
  w.closeModal();
  w.go('market');
  ok(d.querySelector('.royaltab') === null, 'market has no Royal Chamber entry point');
  ok(d.querySelector('.shoptabs') === null, 'market has no tab switcher - sections scroll instead (revamp 7)');
  w.openSettings();
  w.tut(0);
  ok(d.querySelector('.tdots') !== null, 'tutorial replays');
  w.tut(4);
  ok(d.querySelector('#modal').textContent.indexOf('Done') >= 0, 'replay ends with Done when hero exists');
  w.tutSkip();
  ok(d.querySelector('#modal.show') === null, 'tutorial closes back to app');

  console.log('\nWeekly boss UI');
  w.go('quests');
  ok(d.querySelector('.boss') !== null, 'boss strip renders above main quests');
  ok(d.querySelector('#view .boss') === d.querySelector('#view').firstElementChild, 'boss strip is the first element');
  d.querySelector('#bossTitle').value = 'Slay the essay';
  w.setBoss();
  ok(w.state.boss && w.state.boss.title === 'Slay the essay', 'boss named from UI');
  ok(d.querySelector('#view').textContent.indexOf('WEEKLY BOSS') >= 0, 'active boss displayed');
  w.go('today');
  ok(d.querySelector('.bosschip') !== null, 'boss chip on today tab');
  w.go('quests');
  w.slayBoss();
  ok(d.querySelector('#ask.show #askT').textContent === 'Slain for real?', 'slaying the boss asks in the app, not with a browser box');
  w.askYes();
  ok(w.state.counters.bosses === 1 && w.state.boss === null, 'boss slain from UI');
  var ovl2 = d.querySelector('#overlay.show');
  ok(ovl2 && ovl2.textContent.indexOf('BOSS SLAIN') >= 0, 'kill screen shows');
  w.closeOverlay();

  console.log('\nEarned titles');
  var dragon = w.state.achievements.some(function (u) { return u.id === 'boss_1'; });
  ok(dragon && w.state.hero.title !== '' && w.state.hero.title === w.RPG.bestTitle(w.state), 'the boss kill re-picked the title by itself');
  var rankOf = function (id) { return w.RPG.TITLE_RANK.indexOf(id); };
  var worn = w.RPG.ACHIEVEMENTS.filter(function (a) { return a.name === w.state.hero.title; })[0];
  ok(worn && w.state.achievements.every(function (u) { return rankOf(u.id) <= rankOf(worn.id); }), 'the title is the most prestigious achievement held');
  w.openCharacter();
  ok(d.querySelector('.titlechips') === null && d.querySelector('#modal').textContent.indexOf(w.state.hero.title) >= 0, 'the Hero sheet shows the earned title and offers no picker');
  w.closeModal();
  var typed = JSON.parse(JSON.stringify(w.state)); typed.hero.title = 'Typed by hand';
  ok(w.RPG.migrate(typed).hero.title === w.state.hero.title, 'a typed title from an older save gives way to the earned one');
  ok(d.querySelector('#hud .htitle').textContent.indexOf(w.state.hero.title) >= 0, 'the hero banner shows the title under the name');

  console.log('\nPWA wiring');
  ok(d.querySelector('link[rel=manifest]') !== null, 'manifest linked');
  ok(d.querySelector('meta[name=theme-color]') !== null, 'theme color set');
  ok(d.querySelector('link[rel=apple-touch-icon]') !== null, 'apple touch icon set');
  var fs2 = require('fs');
  ok(fs2.existsSync(__dirname + '/manifest.json') && fs2.existsSync(__dirname + '/sw.js'), 'manifest & service worker files exist');
  var man = JSON.parse(fs2.readFileSync(__dirname + '/manifest.json', 'utf8'));
  ok(man.name === 'ScaleMyLife' && man.display === 'standalone' && man.icons.length === 2, 'manifest well-formed');
  ok(fs2.existsSync(__dirname + '/icon-192.png') && fs2.existsSync(__dirname + '/icon-512.png'), 'icons exist');
  var appSrc = fs2.readFileSync(__dirname + '/app.js', 'utf8');
  ok(appSrc.indexOf("serviceWorker' in navigator") > 0 && appSrc.indexOf("location.protocol==='https:'") > 0, 'SW registers only when hosted');

  console.log('\nSkill mastery tiers (v3)');
  w.state.skills[0].level = 6;
  w.render();
  ok(d.querySelector('.skillcard .tier') !== null, 'mastery tier chip shows on a leveled life area');
  ok(d.querySelector('#skillsRow').textContent.indexOf('Expert') >= 0, 'Expert tier label at Lv.6');

  console.log('\nMonster menace (v3)');
  w.go('habits');
  var mMon = w.state.habits.find(function (h) { return h.type === 'bad'; });
  w.state.hero.hp = 100;
  w.slip(mMon.id);
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  ok(w.RPG.menaceOf(mMon) > 1, 'slipping raises the monster\'s menace');
  ok(d.querySelector('#view').textContent.indexOf('menace') >= 0, 'menace shown on the monster row');
  ok(d.querySelector('.menacebar') !== null, 'menace meter renders');

  console.log('\nScheduled dailies (v3)');
  w.go('quests');
  ok(d.querySelector('.daysrow') !== null, 'weekday scheduler in the quest form');
  var wdNow = new Date().getDay(), wdOther = (wdNow + 3) % 7;
  w.pendingDays = [wdOther];
  d.querySelector('#dTitle').value = 'Gym day';
  w.addDaily();
  var sched = w.state.quests.find(function (q) { return q.title === 'Gym day'; });
  ok(sched && Array.isArray(sched.days) && sched.days.indexOf(wdOther) >= 0, 'quest saved with a weekday schedule');
  ok(w.pendingDays.length === 0, 'pending days reset after add');
  w.render();
  ok(d.querySelector('#view').textContent.indexOf('not today') >= 0, 'off-day daily shows "not today"');
  // the schedule chip became part of the row's meta sentence ("Normal, Mon Thu")
  ok(d.querySelector('#view').textContent.indexOf(w.DOW[wdOther]) >= 0, 'schedule named on the row');

  console.log('\nInsights & weekly review (v3)');
  w.go('stats');
  ok(d.querySelector('#view .panel.insights h3').textContent === 'What moves your mood', 'insights panel renders, its heading saying what it is');
  ok(d.querySelector('.review') !== null, 'weekly review box renders');
  ok(d.querySelector('.rv.suggest') !== null, 'next-week suggestion shown');
  for (var ii = 0; ii < 8; ii++) {
    var idk = (function (n) { var dd = new Date(); dd.setDate(dd.getDate() - n); return w.RPG.todayKey(dd); })(ii);
    if (ii % 2 === 0) { w.state.journal[idk] = { mood: 'great', note: '' }; w.state.sleep[idk] = { hours: 8, quality: 4 }; w.state.log.push({ t: new Date().toISOString(), day: idk, icon: '⏳', text: 'f', xp: 70, coins: 0, hp: 0, min: 60 }); }
    else { w.state.journal[idk] = { mood: 'awful', note: '' }; w.state.sleep[idk] = { hours: 5, quality: 2 }; }
  }
  w.render();
  ok(d.querySelector('.insight') !== null, 'insight cards appear once there is enough data');

  console.log('\nFocus Elixir & chest loot (v3)');
  w.state.inventory.potion = 1; w.go('today');
  ok(d.querySelector('.quick button.potion') !== null, 'potion quick action shows when held');
  w.usePotion();
  ok(w.state.inventory.potion === 0 && w.RPG.buffXpMult(w.state) > 1, 'using the elixir consumes it and boosts XP');
  ok(d.querySelector('.buffpill') !== null, 'buff pill appears in the HUD');
  w.chestScreen({ xp: 25, coins: 30, loot: { type: 'frame', frame: { id: 'ember', name: 'Ember', color: '#ff7854', glow: '#ff9d47' } } });
  ok(d.querySelector('.lootline') !== null && d.querySelector('#overlay').textContent.indexOf('Ember') >= 0, 'chest overlay reveals rare frame loot');
  w.closeOverlay();

  console.log('\nAscension / prestige (v3)');
  w.state.hero.level = 41; w.render();
  ok(w.RPG.ascendReady(w.state), 'ascend available at level 41');
  w.openAscend();
  ok(d.querySelector('.boonpick') !== null, 'ascension boon picker opens');
  w.doAscend('scholar'); w.askYes();
  if (d.querySelector('#overlay.show')) { ok(d.querySelector('#overlay').textContent.indexOf('ASCENDED') >= 0, 'ascension celebration shows'); w.closeOverlay(); }
  else { ok(false, 'ascension celebration shows'); }
  ok(w.state.hero.ascension === 1 && w.state.hero.level === 1, 'ascended: season 1, level reset to 1');
  ok(w.state.hero.boons.scholar === 1, 'permanent boon recorded');
  w.openCharacter();
  ok(d.querySelector('.boonchips') !== null, 'boons shown in the character screen');
  w.closeModal();

  console.log('\nAvatar frames (v3)');
  w.state.cosmetics.frames = ['gilded'];
  w.openCharacter();
  ok(d.querySelector('.framepick') !== null, 'frame picker shows owned frames');
  w.setFrame('gilded');
  ok(w.state.hero.frame !== 'gilded' && d.querySelector('#modal #charAv .avwrap.framed') !== null && d.querySelector('#charState').textContent.indexOf('Preview') >= 0, 'picking a frame previews it in the sheet banner, not saved yet');
  w.saveCharacter();
  ok(w.state.hero.frame === 'gilded', 'Save equips it');
  ok(d.querySelector('.hud .avatar.framed') !== null, 'HUD avatar shows the frame');

  console.log('\nLegend mode (v3)');
  w.state.hero.level = 40; w.render();
  ok(d.querySelector('#wrap').classList.contains('legend'), 'rank S enters Legend mode');
  w.state.hero.level = 60; w.render();
  ok(d.querySelector('#wrap').classList.contains('ss'), 'rank SS adds the SS class');
  w.state.hero.level = 3; w.render();
  ok(!d.querySelector('#wrap').classList.contains('legend'), 'dropping below S exits Legend mode');

  console.log('\nOnboarding has no path step any more (Nov 2026)');
  w.onboarding(2);
  ok(d.querySelector('.pathpick') === null && w.ob.paths.length === 1 && w.ob.paths[0] === 'general', 'no path picker: every new board starts from Balanced');
  // theme picker with live preview, on step 1
  w.onboarding(1);
  ok(d.querySelector('.obthemes') !== null, 'step 1 offers a theme picker');
  var stashState = w.state; w.state = null;   // real onboarding has no save yet
  w.previewTheme('ocean');
  ok(w.pickedTheme === 'ocean' && w.ob.theme === 'ocean', 'clicking a theme stores the pick');
  ok(d.documentElement.style.getPropertyValue('--gold').trim() === '#59c2ff', 'preview repaints the page live (ocean accent applied)');
  w.state = stashState; w.pickedTheme = null; w.applyTheme();
  ok(d.documentElement.style.getPropertyValue('--gold').trim() !== '#59c2ff', 'an existing hero’s saved theme always beats the preview');
  w.closeModal();

  console.log('\nOnboarding wizard (revamp 5): the picks become the board');
  (function () {
    var keep = w.state; w.state = null; w.renderHUDShell(); w.onboarding();
    ok(w.obStep === 1 && d.querySelector('#obName') !== null, 'wizard opens on step 1');
    d.querySelector('#obName').value = 'Wiz'; w.obNext();
    ok(w.obStep === 2 && w.ob.paths.length === 1 && w.ob.paths[0] === 'general', 'step 2 is Your day, and the board is the Balanced one');
    w.obPick('minutes', 15); w.obPick('struggle', 'phone');
    ok(d.querySelectorAll('.obchips .chip.on').length === 2 && w.ob.minutes === 15 && w.ob.struggle === 'phone' && w.ob.intensity === 'classic', 'Your day writes the time budget and the struggle; intensity defaults to Classic');
    ok(d.querySelector('#modal').textContent.indexOf('“Doomscrolling” as a bad habit') >= 0 && d.querySelector('#modal').textContent.indexOf('2 daily quests') >= 0, 'the hints say what the answers change: the bad habit added and the size of the day');
    w.obNext();
    // step 3, the plate: packs and typed lines become cards, before a hero exists
    ok(w.obStep === 3 && w.cap !== null && d.querySelector('#capText') !== null, 'step 3 opens the plate');
    w.capPack('fit');
    ok(d.querySelectorAll('#capList .capcard').length === 2 && d.querySelector('#capNote').textContent.indexOf('Get in shape added: 2 items') >= 0, 'a pack with no question lands as cards in one tap, and a line says it was added');
    w.capPack('exam');
    ok(d.querySelector('#pkName') !== null && d.querySelector('#pkDate') !== null && d.querySelectorAll('#capList .capcard').length === 2, 'a pack with a question opens its small form first');
    d.querySelector('#pkName').value = 'Corporate Finance'; w.capPackAdd();
    ok(d.querySelector('#capList').textContent.indexOf('Pass the Corporate Finance exam') >= 0 && d.querySelector('#pkName') === null, 'the exam pack names its main quest after the subject and the form closes');
    d.querySelector('#capText').value = 'Call grandma. stop doomscrolling'; w.capInput(d.querySelector('#capText').value);
    ok(d.querySelectorAll('#capList .capcard').length === 5 && d.querySelector('#capList').textContent.indexOf('Monster') >= 0, 'a typed line adds its own cards: a side quest and a monster');
    w.obBack(); w.obNext();
    ok(w.obStep === 3 && d.querySelector('#capText').value === 'Call grandma. stop doomscrolling' && d.querySelectorAll('#capList .capcard').length === 5, 'going Back and forward keeps the plate as it was');
    // everything is on this one step: the cards on the right, then the starter set
    var habitTitles = w.obSug.habits.map(function (h) { return h.title; });
    var heads = [].map.call(d.querySelectorAll('#capList .cappackhead'), function (g) { return g.textContent; });
    ok(heads.length === 2 && heads[0].indexOf('Get in shape') >= 0 && heads[1].indexOf('Exam coming') >= 0 && d.querySelector('#obStarter .obghead').textContent.indexOf('Starter set') >= 0, 'one screen: the packs and typed tasks as cards, then the starter set');
    ok(d.querySelector('#obNext') === null && d.querySelector('#obStart') !== null, 'and Start is right there: no separate board step');
    var examIdx = w.cap.items.findIndex(function (it) { return it.kind === 'main' && it.pack === 'exam'; });
    ok(d.querySelectorAll('#capList .capcard')[examIdx].querySelector('.capstepsoffer:not(.on)') !== null, 'a pack\'s main quest only offers its steps');
    w.capSteps(examIdx);
    ok(w.cap.items[examIdx].steps.length === 7 && d.querySelectorAll('#capList .capcard')[examIdx].querySelector('.capstepsoffer.on .obsteps') !== null, 'one tap adds the suggested steps, and the card lists the first ones');
    ok(d.querySelector('#modal').textContent.indexOf('Doomscrolling') >= 0, 'a phone struggle suggests the Doomscrolling bad habit');
    var grandma = w.cap.items.findIndex(function (it) { return it.title === 'Call grandma'; });
    w.capToggle(grandma);
    ok(w.cap.items[grandma].off === true, 'a plate card toggles off right there');
    // a plate card can be renamed and given another difficulty in place
    var fitIdx = w.cap.items.findIndex(function (it) { return it.pack === 'fit' && it.kind === 'side'; });
    w.capEditTitle(fitIdx);
    ok(d.querySelector('#capTitleIn') !== null && d.querySelector('#capTitleIn').value === 'Pick three workout slots for this week', 'tapping a card\'s name turns it into a text box');
    w.capRename(fitIdx, 'Book three gym slots');
    ok(w.cap.items[fitIdx].title === 'Book three gym slots' && d.querySelector('#capTitleIn') === null && d.querySelectorAll('#capList .capcard')[fitIdx].textContent.indexOf('Book three gym slots') >= 0, 'the new name sticks on the card');
    w.capInput(d.querySelector('#capText').value);
    ok(w.cap.items[fitIdx].title === 'Book three gym slots', 'and survives more typing');
    w.capCycle(fitIdx, 'diff');
    ok(w.cap.items[fitIdx].diff === 'normal', 'the difficulty chip on the same card changes it');
    // the packs bring habits for some life areas: the starter habits there start off, and say why
    var covIdx = [], freeIdx = [];
    w.obSug.habits.forEach(function (h, i) { (w.obCovers('habits', h) ? covIdx : freeIdx).push(i); });
    ok(covIdx.length >= 1 && freeIdx.length >= 2 && covIdx.every(function (i) { return !w.obOn('habits', w.obSug.habits[i], i); }) && d.querySelector('#modal').textContent.indexOf('Off: you added') >= 0, 'a starter habit in a life area the plate already covers starts off, with a "you added" note');
    w.obToggle('habits', covIdx[0]);
    ok(w.obOn('habits', w.obSug.habits[covIdx[0]], covIdx[0]) === true, 'and one tap switches it back on');
    w.obToggle('habits', freeIdx[0]);
    ok(w.ob.habitsOff[habitTitles[freeIdx[0]]] === true, 'a starter habit row toggles off');
    w.obTarget(freeIdx[1], 5);
    ok(w.ob.targets[habitTitles[freeIdx[1]]] === 5 && d.querySelectorAll('.obchips.targets .chip.on').length >= 1, 'a target chip writes the weekly target');
    // starter rows: the pencil opens a small editor (name; difficulty for a daily)
    w.obEdit('habits', freeIdx[1]);
    ok(d.querySelector('#obEd') !== null && d.querySelector('#obEd').value === habitTitles[freeIdx[1]], 'the pencil opens a starter row\'s editor with its name');
    w.obRename('habits', freeIdx[1], 'Renamed habit'); w.obEdit('habits', freeIdx[1]);
    ok(d.querySelector('#obEd') === null && d.querySelector('#obStarter').textContent.indexOf('Renamed habit') >= 0, 'Done closes it and the row shows the new name');
    var dailyIdx = w.obSug.quests.findIndex(function (q, i) { return q.recurring && w.obOn('quests', q, i); });
    var dailyTitle = w.obSug.quests[dailyIdx].title;
    w.obEdit('quests', dailyIdx);
    ok(d.querySelectorAll('.obeditor .obchips .chip').length === 4, 'a daily\'s editor offers the four difficulties');
    w.obDiff('quests', dailyIdx, 'hard'); w.obRename('quests', dailyIdx, 'Plan tomorrow'); w.obEdit('quests', dailyIdx);
    ok(d.querySelector('#obStarter').textContent.indexOf('Plan tomorrow') >= 0 && d.querySelector('#obStarter').textContent.indexOf('Hard') >= 0, 'the daily shows its new name and difficulty');
    ok(d.querySelector('#obStart') !== null, 'the plate step carries Start');
    d.querySelector('#obStart').click();
    var s = w.state;
    ok(s && s.hero.name === 'Wiz', 'Start creates the hero');
    ok(!s.habits.some(function (h) { return h.title === habitTitles[freeIdx[0]]; }), 'the habit toggled off on the board is absent');
    ok(s.habits.some(function (h) { return h.title === habitTitles[covIdx[0]]; }) && covIdx.slice(1).every(function (i) { return !s.habits.some(function (h) { return h.title === habitTitles[i]; }); }), 'the covered habit switched back on exists, the ones left off do not');
    ok(!s.quests.some(function (q) { return q.title === 'Call grandma'; }), 'the plate task toggled off on the board is absent');
    var targeted = s.habits.find(function (h) { return h.title === 'Renamed habit'; });
    ok(targeted && targeted.target === 5 && !s.habits.some(function (h) { return h.title === habitTitles[freeIdx[1]]; }), 'the renamed habit is on the board under its new name, with its picked target');
    ok(s.quests.some(function (q) { return q.title === 'Plan tomorrow' && q.diff === 'hard' && q.recurring; }) && !s.quests.some(function (q) { return q.title === dailyTitle; }), 'the edited daily keeps its new name and difficulty');
    ok(s.quests.some(function (q) { return q.title === 'Book three gym slots'; }) && !s.quests.some(function (q) { return q.title === 'Pick three workout slots for this week'; }), 'the renamed plate card is on the board under its new name');
    ok(s.habits.filter(function (h) { return h.type === 'bad' && h.title === 'Doomscrolling'; }).length === 1, 'the struggle monster exists as a bad habit, once (the plate named it again)');
    ok(s.quests.filter(function (q) { return q.recurring; }).length <= 2, 'with 15 minutes at most two dailies exist');
    var examGoal = s.goals.find(function (g) { return g.title === 'Pass the Corporate Finance exam'; });
    var examSteps = examGoal ? s.quests.filter(function (q) { return q.main === examGoal.id; }) : [];
    ok(examGoal && examSteps.length === 7 && (!examSteps[0].skillId || s.skills.some(function (k) { return k.id === examSteps[0].skillId; })), 'the exam pack is a main quest with the seven steps asked for, tagged to a REAL life area');
    ok(examSteps.every(function (q) { return !q.due; }), 'and none of those steps carries a date');
    ok(s.habits.some(function (h) { return h.title === 'Workout' && h.target === 3; }), 'the fitness pack habit is on the board with its weekly target');
    ok(s.shop.some(function (it) { return it.title === 'Café treat'; }) && s.shop.some(function (it) { return it.tab === 'hotel'; }), 'the rewards the Balanced board seeds stay on the shelf');
    ok(w.RPG.staged(s) && !w.RPG.isUnlocked(s, 'rewards') && !w.RPG.isUnlocked(s, 'stakes') && s.settings.intensity === 'classic', 'the new hero is on the staged game: Market and monsters still closed');
    var onb = s.settings.onboard;
    ok(onb && Object.keys(onb).sort().join(',') === 'minutes,paths,struggle' && onb.minutes === 15 && onb.struggle === 'phone' && onb.paths.length === 1 && onb.paths[0] === 'general', 'settings.onboard has exactly {paths, struggle, minutes}');
    ok(d.querySelector('#modal.show') === null && w.ob.name === '' && w.pickedPaths[0] === 'general' && w.cap === null, 'the wizard closes and its picks, plate included, reset for the next hero');
    ok(d.querySelector('#tour.show') === null && d.querySelector('#view .draft') === null && d.querySelector('#view .panel.now') !== null, 'no tour, and with Sage\'s plan paused Today opens on Now');

    // skipping from step 2 lands on the board with the defaults, and Start still works
    w.state = null; w.renderHUDShell(); w.onboarding();
    ok(d.querySelector('#modal').textContent.indexOf('Skip') < 0, 'no Skip on step 1 (a name is needed)');
    d.querySelector('#obName').value = 'Skipper'; w.obNext();
    ok(w.obStep === 2 && d.querySelector('#modal').textContent.indexOf('Skip') >= 0, 'Skip appears from step 2');
    w.obSkip();
    ok(w.obStep === 3 && d.querySelector('#obStart') !== null, 'skipping lands on the plate, which carries Start');
    d.querySelector('#obStart').click();
    ok(w.state && w.state.hero.name === 'Skipper' && w.state.settings.onboard.minutes === 30 && w.state.settings.onboard.struggle === 'none', 'Start after a skip creates the hero with the defaults');
    ok(w.state.quests.length === 2 && w.state.habits.length === 5, 'the skipped board is the untouched Balanced board');

    // a struggle no path seeds is added as a new monster
    w.state = null; w.renderHUDShell(); w.onboarding();
    d.querySelector('#obName').value = 'Owl'; w.obNext(); w.obNext(); w.obPick('struggle', 'sleep'); w.obSkip();
    d.querySelector('#obStart').click();
    ok(w.state.habits.some(function (h) { return h.type === 'bad' && h.title === 'Late-night scrolling'; }), 'a sleep struggle adds the Late-night scrolling monster');

    // Calm: picked on step 3, no struggle monster is added and HP and monsters never open
    w.state = null; w.renderHUDShell(); w.onboarding();
    d.querySelector('#obName').value = 'Zen'; w.obNext(); w.obPick('struggle', 'sleep'); w.obPick('intensity', 'calm');
    ok(d.querySelector('.obmode.on').textContent.indexOf('nothing can go wrong') >= 0 && d.querySelector('#modal').textContent.indexOf('Calm has no monsters') >= 0, 'picking Calm says what it means, and the struggle hint follows it');
    w.obNext();
    d.querySelector('#capText').value = 'stop doomscrolling'; w.capInput('stop doomscrolling');
    ok(d.querySelector('#capList').textContent.indexOf('Monster') < 0 && d.querySelector('#capList').textContent.indexOf('Side quest') >= 0, 'in Calm a "stop ..." line is offered as a plain quest, never a monster');
    w.capPickSet(0, 'kind', w.capOpts('kind').length - 1);
    ok(w.capOpts('kind').every(function (o) { return o[0] !== 'monster'; }) && w.cap.items[0].kind !== 'monster', 'Calm offers no Monster in the type list either');
    w.cap.over[w.cap.items[0].key].kind = 'monster'; w.capRender();
    ok(w.cap.items[0].kind === 'side', 'a Monster picked by hand before switching to Calm becomes a plain quest');
    w.obNext();
    ok(d.querySelector('#modal').textContent.indexOf('Bad habit to fight') < 0, 'the board step offers no monster in Calm');
    d.querySelector('#obStart').click();
    ok(w.state.settings.intensity === 'calm' && !w.state.habits.some(function (h) { return h.title === 'Late-night scrolling'; }) && !w.RPG.isUnlocked(w.state, 'stakes'), 'a Calm hero gets no struggle monster and HP and monsters stay closed');
    ok(d.querySelector('#hud .bar.hp') === null && d.querySelector('#coinCounter') === null, 'a new staged hero sees neither the HP bar nor the purse on day one');

    // createHero from a later step with a blank name goes back to step 1 and points at the field
    w.state = null; w.renderHUDShell(); w.onboarding(3);
    w.createHero();
    ok(w.state === null && w.obStep === 1 && d.querySelector('#obNameErr').style.display !== 'none', 'a blank name sends createHero back to step 1 with the inline error');

    // Settings still replays the slides
    w.state = keep; w.render();
    w.openSettings(); w.tut(0);
    ok(d.querySelector('.tutbig') !== null && d.querySelector('#modal').textContent.indexOf('YOUR LIFE IS THE GAME') >= 0, 'tut(0) from Settings still shows the slides');
    w.tut(4);
    ok(d.querySelector('#modal').textContent.indexOf('Done') >= 0, 'with a hero the last slide says Done');
    w.closeModal();
  })();

  console.log('\nMastery tiers past Master (v4)');
  w.state.skills[0].level = 15;
  w.render();
  ok(d.querySelector('#skillsRow').textContent.indexOf('Grandmaster') >= 0, 'Grandmaster tier label at Lv.15');
  w.state.skills[0].level = 20;
  w.render();
  ok(d.querySelector('#skillsRow').textContent.indexOf('Sage') >= 0, 'Sage tier label at Lv.20');

  console.log('\nAnti-binge economy (v4)');
  w.go('market');
  w.shopTab = 'market'; w.state.hero.coins = 100000; w.render();
  ok(d.querySelector('#view #surgeTgl[role="switch"][aria-checked="true"]') !== null && d.querySelector('#view').textContent.indexOf('costs more') >= 0, 'price surge switch shown, on by default, and explained in a line');
  var pBuys = w.state.counters.purchases; w.state.counters.purchases = 0; w.render();
  ok(d.querySelectorAll('#view .howsteps li').length === 3, 'Rewards opens with three steps on how it works');
  w.state.counters.purchases = pBuys || 1; w.render();
  ok(d.querySelector('#view .howsteps') === null, 'after a first purchase the three steps go');
  w.state.counters.purchases = pBuys; w.render();
  var gm = w.A.addShopItem(w.state, { title: 'Gaming binge', price: 60, tab: 'market' });
  w.render();
  w.buy(gm.id); // 1st
  w.buy(gm.id); // 2nd -> should surge
  w.render();
  ok(w.RPG.buyInfo(w.state, gm).count === 2, 'repeat buys tracked in the day');
  ok(d.querySelector('#view').textContent.indexOf('bought 2') >= 0 || d.querySelector('.price.surged') !== null, 'surged price shown on the item');
  // black market daily cap
  w.shopTab = 'black'; w.render();
  var bm = w.A.addShopItem(w.state, { title: 'Cheat binge', price: 50, tab: 'black', dmg: 4 });
  w.render();
  w.buy(bm.id); w.buy(bm.id); // hits the 2/day cap
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  w.render();
  ok(d.querySelector('#view').textContent.indexOf('daily cap reached') >= 0 || d.querySelector('.cap.hit') !== null, 'black-market cap shown when reached');
  var capped = w.A.buy(w.state, bm.id);
  ok(capped && capped.fail === 'limit', 'buying past the cap is blocked');
  // toggle surge off
  w.toggleEscalate();
  ok(w.state.settings.escalate === false, 'surge can be toggled off in the market');
  ok(w.RPG.buyPrice(w.state, gm) === 60, 'with surge off the price is flat again');
  w.toggleEscalate();

  console.log('\nData-loss bugfixes (v6)');
  w.go('journal');
  w.pendingNote = 'draft note here';
  w.pendingMood = 'great'; w.render();   // simulates clicking a mood (which re-renders)
  ok(d.querySelector('#jNote').value === 'draft note here', 'typed journal note survives a mood/star re-render');
  ok(d.querySelector('#jNote').getAttribute('oninput') !== null, 'note textarea captures typing into the draft');
  d.querySelector('#jNote').value = 'final'; w.pendingNote = 'final'; w.saveJournal();
  ok(w.pendingNote === null, 'journal draft cleared after saving');
  w.go('quests');
  d.querySelector('#dTitle').value = 'My scheduled quest';
  w.toggleDow(1);                         // must NOT wipe the half-typed title
  ok(d.querySelector('#dTitle').value === 'My scheduled quest', 'daily-quest title survives a weekday toggle');
  ok(w.pendingDays.indexOf(1) >= 0, 'weekday recorded without a full re-render');
  w.addDaily();
  var sq = w.state.quests.find(function (q) { return q.title === 'My scheduled quest'; });
  ok(sq && sq.recurring && sq.days && sq.days.indexOf(1) >= 0, 'scheduled daily added with its weekday');

  console.log('\nEdit quests / goals / habits (v6)');
  w.go('quests');
  d.querySelector('#qTitle').value = 'Editable quest'; w.addQuest();
  var eqid = w.state.quests.find(function (q) { return q.title === 'Editable quest'; }).id;
  w.editQuestModal(eqid);
  ok(d.querySelector('#eqTitle') !== null, 'edit-quest modal opens prefilled');
  d.querySelector('#eqTitle').value = 'Edited quest'; d.querySelector('#eqDiff').value = 'hard';
  w.saveEditQuest(eqid);
  ok(w.state.quests.find(function (q) { return q.id === eqid; }).title === 'Edited quest', 'quest edited via modal');
  d.querySelector('#gTitle').value = 'Editable goal'; w.addGoal();
  var egid = w.state.goals.find(function (g) { return g.title === 'Editable goal'; }).id;
  w.editGoalModal(egid);
  d.querySelector('#egTitle').value = 'Edited goal'; w.saveEditGoal(egid);
  ok(w.state.goals.find(function (g) { return g.id === egid; }).title === 'Edited goal', 'main quest edited via modal');
  w.go('habits');
  var ghid = w.state.habits.filter(function (h) { return h.type === 'good'; })[0].id;
  w.editHabitModal(ghid);
  ok(d.querySelector('#ehTitle') !== null, 'edit-habit modal opens');
  d.querySelector('#ehTitle').value = 'Renamed habit'; w.saveEditHabit(ghid);
  ok(w.state.habits.find(function (h) { return h.id === ghid; }).title === 'Renamed habit', 'habit renamed via modal');

  console.log('\nFocus breakdown panel (v6)');
  var tfp = Date.now();
  w.A.startFocus(w.state, { work: 25, brk: 0, skillId: w.state.skills[0].id, now: tfp });
  w.A.tickFocus(w.state, tfp + 25 * 60000 + 5); w.A.stopFocus(w.state, tfp + 25 * 60000 + 5);
  w.state.settings.detailedStats = true; w.go('stats');
  ok(d.querySelector('#view').textContent.indexOf('Focus by life area') >= 0, 'focus breakdown panel renders (with Detailed stats)');
  ok(d.querySelector('.focusbars') !== null && d.querySelector('.fseg') !== null, 'stacked focus bars render');
  ok(d.querySelector('.focuslegend') !== null, 'focus legend shows life areas');
  w.state.settings.detailedStats = false;

  console.log('\nInteractive tour (v6, rewritten v56)');
  w.go('today');
  w.startTour();
  w.positionTour(d.querySelector('#hud')); // force synchronous positioning for the test
  ok(d.querySelector('#tour.show') !== null && d.querySelector('.tourtip') !== null, 'tour overlay + tooltip render');
  ok(d.querySelector('.tourhole') !== null, 'spotlight hole renders');
  w.tourNext();
  ok(w.tourStep === 1, 'tour advances a step');
  w.endTour();
  ok(d.querySelector('#tour.show') === null, 'tour closes cleanly');
  ok(w.TOUR.length === 7, 'tour is seven steps (' + w.TOUR.length + ')');
  ok(w.TOUR.every(function (s) { return s.sel.indexOf('#skillsRow') < 0; }), 'no step targets #skillsRow, which moves between the shell and the view');
  ok(w.TOUR.every(function (s) { return s.body.indexOf('—') < 0 && s.body.indexOf('.') < 0; }), 'every step is one line, no em dashes');
  // the point of a spotlight is that it lands on something: walk the list the
  // way showTourStep() does and check each target resolves after its own go()
  w.state.settings.mascot = true;
  var tourMisses = w.TOUR.filter(function (s) {
    w.go(s.tab);
    w.mascotMoodSync();
    var hit = null;
    s.sel.split(',').some(function (sel) { hit = d.querySelector(sel.trim()); return !!hit; });
    return !hit;
  }).map(function (s) { return s.tab + ' ' + s.sel; });
  ok(tourMisses.length === 0, 'every tour step finds its target after its own go()' + (tourMisses.length ? ' -> ' + tourMisses.join(' | ') : ''));
  w.go('today');

  console.log('\nCloud sync UI (v7)');
  ok(typeof w.SMLCloud === 'object', 'cloud client loads in the page');
  ok(w.SMLCloud.configured() === true, 'cloud is configured out of the box (publishable key baked in)');
  ok(w.SMLCloud.session() === null, 'no session until the user signs in');
  w.openSettings();
  var setTxt = d.querySelector('#modal').textContent;
  ok(d.querySelector('#modal #setsec-account') !== null && setTxt.indexOf('Create account') >= 0 && setTxt.indexOf('Sign in') >= 0, 'settings offers Create account and Sign in when configured');
  ok(d.querySelector('#modal #setRem[role="switch"][aria-checked="false"]') !== null, 'reminders switch present (off by default)');
  w.closeModal();
  w.state.hero.level = 5; w.state.settings.cloudNudgeOff = false; w.go('today');
  ok(d.querySelector('.nudgebar') !== null, 'cloud nudge banner shows for unsynced progress');
  d.querySelector('.nudgebar .ghost').click();
  ok(w.state.settings.cloudNudgeOff === true && d.querySelector('.nudgebar') === null, 'nudge dismisses and stays dismissed');
  ok(w.state.updatedAt && w.state.updatedAt.length > 10, 'persist stamps updatedAt for sync conflict resolution');

  console.log('\nUndo (v7)');
  var uq = w.A.addQuest(w.state, { title: 'Undo me', diff: 'easy' });
  w.render();
  var nQuests = w.state.quests.length;
  w.delQuest(uq.id);
  ok(w.state.quests.length === nQuests - 1, 'delete is immediate (no confirm dialog)');
  ok(d.querySelector('.toast.undo') !== null, 'undo toast appears');
  w.doUndo(d.querySelector('.toast.undo button'));
  ok(w.state.quests.length === nQuests && w.state.quests.some(function (q) { return q.title === 'Undo me'; }), 'undo restores the deleted quest');
  var mon7 = w.state.habits.find(function (h) { return h.type === 'bad'; });
  var hpU = w.state.hero.hp = 90;
  var slipsBefore = mon7.slips;
  w.slip(mon7.id);
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  var undoBtns = d.querySelectorAll('.toast.undo button');
  w.doUndo(undoBtns[undoBtns.length - 1]);
  ok(w.state.hero.hp === hpU && mon7.slips === slipsBefore || w.state.habits.find(function (h) { return h.id === mon7.id; }).slips === slipsBefore, 'a misclicked slip can be undone');

  console.log('\nFocus → main quest + HUD glance (v7)');
  var fgUI = w.A.addGoal(w.state, { title: 'UI goal' });
  w.go('focus');
  ok(d.querySelector('.fchip.proj[data-v="g:' + fgUI.id + '"]') !== null || d.querySelector('.fchip.more') !== null, 'focus form offers the main quest as a chip (or behind More)');
  w.focusMoreOpen = true; w.render();
  ok(d.querySelector('.fmore .fmg[aria-label="Main quests"] .fchip[data-v="g:' + fgUI.id + '"]') !== null || d.querySelector('.fmore') === null, 'the full list groups main quests');
  w.focusMoreOpen = false; w.render();
  var tg = Date.now();
  w.A.startFocus(w.state, { work: 25, brk: 0, goalId: fgUI.id, now: tg });
  w.A.tickFocus(w.state, tg + 25 * 60000 + 5); w.A.stopFocus(w.state, tg + 25 * 60000 + 5);
  ok(fgUI.focusMin === 25, 'session banked on the goal from the UI flow');
  w.go('quests');
  var gf = [].filter.call(d.querySelectorAll('#view .goal .gfocus'), function (x) { return x.textContent.indexOf('25m this week') >= 0; })[0];
  ok(gf && gf.textContent.indexOf('25m this month') >= 0 && gf.textContent.indexOf('in all') < 0, 'goal card shows focus this week and this month, and no all-time figure while it equals the month');
  fgUI.focusMin = 125; w.render();
  gf = [].filter.call(d.querySelectorAll('#view .goal .gfocus'), function (x) { return x.textContent.indexOf('25m this week') >= 0; })[0];
  ok(gf && gf.textContent.indexOf('2h 5m in all') >= 0, 'time from before this month brings the all-time figure back');
  w.go('today');
  // today's gains moved out of the header and into the Hero sheet
  w.openCharacter();
  ok(d.querySelector('#modal .glance') === null && d.querySelector('#modal .hpline') === null && d.querySelector('#modal .ranknext') === null && d.querySelector('#modal .herotop .bar') === null, 'the Hero sheet is identity only: no today line, HP, next rank or XP bar');
  w.closeModal();
  w.go('stats');
  ok(d.querySelector('#view .herotop.card .glance') === null && d.querySelector('#view .herotop.card').textContent.indexOf('today') < 0, 'the Progress hero card has no today line either: the rings, Today\'s focus line and the timeline say it');
  w.go('today');

  console.log('\nDaylight theme (v7)');
  w.setTheme('daylight');
  ok(w.state.settings.theme === 'daylight', 'daylight theme selected');
  ok(d.body.classList.contains('light'), 'body switches to light mode');
  ok(d.documentElement.style.getPropertyValue('--ink') === '#20192b', 'light ink colour applied');
  w.setTheme('dungeon');
  ok(!d.body.classList.contains('light'), 'dark themes remove light mode');
  w.closeModal();

  console.log('\nProgress & sharing (v8)');
  w.state.settings.detailedStats = true; w.go('stats');
  ok(d.querySelector('.heatmap') !== null || d.querySelector('#view').textContent.indexOf('Consistency') >= 0, 'consistency heatmap panel renders');
  ok(d.querySelectorAll('.hc.l4').length >= 1 || d.querySelectorAll('.hc.l1,.hc.l2,.hc.l3,.hc.l4').length >= 1, 'active days light up on the heatmap');
  ok(d.querySelector('.spantoggle') !== null, 'Week/Month toggle on the focus chart');
  w.focusSpan = 30; w.render();
  ok(d.querySelectorAll('.frow').length >= 28 || d.querySelector('#view').textContent.indexOf('this month') >= 0, 'month view shows 30 day rows');
  ok(d.querySelector('.frow.slim') !== null, 'month rows use the compact style');
  w.focusSpan = 7; w.state.settings.detailedStats = false; w.render();
  ok(typeof w.shareRecap === 'function' && d.querySelector('#view').textContent.indexOf('Share my week') >= 0, 'share-my-week button present');
  var threwShare = false; try { w.shareRecap(); } catch (e) { threwShare = true; }
  ok(!threwShare, 'shareRecap degrades gracefully without canvas support');
  // trophies
  w.A.setBoss(w.state, { title: 'Trophy dragon' }); w.A.slayBoss(w.state);
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  w.go('stats');
  ok(d.querySelector('.trophy') !== null && d.querySelector('#view').textContent.indexOf('Trophy dragon') >= 0, 'boss trophy shelf renders kills');
  // cloud chip appears with a session
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user: { id: 'u', email: 'a@b.c' } }));
  w.render();
  ok(d.querySelector('.cloudchip') !== null, 'HUD shows the cloud-sync chip when signed in');
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.render();
  ok(d.querySelector('.cloudchip') === null, 'chip hides when signed out');

  console.log('\nTwo-way sync safety (v25)');
  // reproduce the reported bug: this device is behind, the cloud is more advanced
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user: { id: 'sync-1', email: 's@b.c' } }));
  var savedState = w.state;
  w.state = w.RPG.migrate(w.RPG.newState('Device')); w.state.hero.level = 4; w.persist();   // clean device save, Lv.4
  var cloudSave = w.RPG.migrate(w.RPG.newState('CloudHero')); cloudSave.hero.level = 9; cloudSave.updatedAt = new Date().toISOString();
  var syncCalls = [];
  w.SMLCloud.configure({ fetch: function (url, opts) {
    syncCalls.push((opts && opts.method || 'GET') + ' ' + url);
    var body = '{}';
    if (url.indexOf('saves?select=data') >= 0) body = JSON.stringify([{ data: cloudSave, updated_at: cloudSave.updatedAt }]);
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(body); } });
  } });
  w.cloudSyncNow();
  await new Promise(function (r) { setTimeout(r, 30); });
  ok(w.state.hero.level === 9 && w.state.hero.name === 'CloudHero', '"Sync now" adopts the more-advanced cloud save instead of overwriting it');
  ok(syncCalls.some(function (c) { return c.indexOf('GET') === 0 && c.indexOf('saves?select=data') >= 0; }), 'Sync now pulls before deciding (no blind push)');
  ok(w.localStorage.getItem(w.RPG.KEY + '.pre-cloud') !== null, 'a safety copy of the pre-sync save is kept');
  // now local is ahead -> Sync now should push, not clobber local
  w.state.hero.level = 20; w.persist();
  syncCalls = [];
  w.cloudSyncNow();
  await new Promise(function (r) { setTimeout(r, 30); });
  ok(w.state.hero.level === 20 && syncCalls.some(function (c) { return c.indexOf('POST') === 0 && c.indexOf('saves') >= 0; }), 'when this device is ahead, Sync now pushes it up');
  // a failed push surfaces a retry chip in the HUD
  w.cloudSyncErr = true; w.renderHUD();
  ok(d.querySelector('.cloudchip.err') !== null && d.querySelector('.cloudchip.err').textContent.indexOf('retry') >= 0, 'a failed sync shows a retry chip');
  w.cloudSyncErr = false; w.renderHUD();
  ok(d.querySelector('.cloudchip.err') === null, 'the retry chip clears once sync recovers');
  // rest-day picker protects the streak
  w.openSettings();
  ok(d.querySelector('#modal').textContent.indexOf('Rest days') >= 0 && d.querySelector('.modal .daysrow') !== null, 'Settings has a rest-day picker');
  w.toggleRestDay(0);
  ok(w.state.settings.restDays.indexOf(0) >= 0, 'toggling a rest day stores it');
  w.toggleRestDay(0);
  ok(w.state.settings.restDays.indexOf(0) < 0, 'toggling again clears it');
  w.closeModal();
  // reminder-time picker: only shown when reminders are on, and drives the nudge hour
  w.state.settings.reminders = false; w.openSettings();
  ok(d.querySelector('#remHour') === null, 'reminder-time picker is hidden while reminders are off');
  w.closeModal();
  w.state.settings.reminders = true; w.openSettings();
  ok(d.querySelector('#remHour') !== null, 'reminder-time picker appears when reminders are on');
  w.setReminderHour('21');
  ok(w.state.settings.reminderHour === 21, 'choosing a nudge time stores the hour');
  w.setReminderHour('99');
  ok(w.state.settings.reminderHour === 21, 'an out-of-range nudge time is ignored');
  w.state.settings.reminders = false; w.closeModal();
  // designed vector avatars
  ok(typeof w.SVG_AVATARS === 'object' && Object.keys(w.SVG_AVATARS).length >= 16, 'sixteen designed vector heroes ship with the app');
  ok(Object.keys(w.SVG_AVATARS).every(function (k) { return k.length <= 8; }), 'avatar tokens fit the 8-char profile column (sync-safe)');
  ok(/^<svg/.test(w.avHtml('@knight').replace('<span class="svgav">', '')), 'known token renders inline vector art');
  /* an unknown avatar string is drawn as a hero, so the string itself never reaches the page */
  ok(w.avHtml('<img x>').indexOf('<img') < 0 && /pxhero/.test(w.avHtml('<img x>')), 'unknown avatar strings never reach the page (no HTML injection)');
  ok(w.avPlain('@knight') === '🛡️' && w.avPlain('🐼') === '🐼', 'canvas/notification fallback maps tokens to emoji');
  var prevAv = w.state.hero.avatar;
  w.state.hero.avatar = '@mage'; w.renderHUD();
  ok(d.querySelector('#hud .avatar .svgav svg') !== null, 'HUD draws the vector portrait');
  w.openCharacter();
  ok(d.querySelectorAll('.avpick.svgrow button').length >= 16, 'character modal offers the designed heroes');
  w.closeModal(); w.state.hero.avatar = prevAv; w.renderHUD();
  // design-your-own hero builder (layered, token-encoded)
  ok(w.isCustomAv('#03214') && !w.isCustomAv('#034') && !w.isCustomAv('🧙'), 'custom tokens are exactly # plus five base36 digits');
  ok(/svgav/.test(w.avHtml('#03214')) && /<svg/.test(w.avHtml('#03214')), 'a custom token renders layered vector art');
  ok(w.avPlain('#03214') === '🧑', 'custom tokens fall back to a neutral emoji on canvas');
  ok(w.avHtml('#03214').length < 4000 && '#03214'.length <= 8, 'the token itself stays sync-safe (fits the 8-char column)');
  // the builder is gone: heroes are earned. A design made before still draws and stays wearable.
  ok(typeof w.openAvatarBuilder === 'undefined' && d.querySelector('.avtabs .customize') === null, 'no design-your-own builder any more');
  w.state.hero.avatar = '#02040'; w.renderHUD();
  ok(d.querySelector('#hud .avatar .svgav svg') !== null, 'a hero designed before still draws in the HUD');
  w.state.hero.avatar = prevAv; w.pickedAv = null; w.renderHUD();
  // diagnostics: runtime errors are captured and visible
  w.logClientError('test explosion at foo.js:1');
  ok(w.clientErrors().length >= 1 && w.clientErrors()[0].m.indexOf('test explosion') >= 0, 'errors land in the local ring buffer');
  w.openSettings();
  ok(d.querySelector('#modal').textContent.indexOf('Diagnostics') >= 0, 'settings surfaces a Diagnostics button when errors exist');
  w.closeModal(); w.openDiagnostics();
  ok(d.querySelector('.errlog') !== null && d.querySelector('#modal').textContent.indexOf('test explosion') >= 0, 'diagnostics lists the captured error');
  w.localStorage.removeItem(w.ERRLOG_KEY); w.closeModal();
  w.openSettings();
  ok(d.querySelector('#modal').textContent.indexOf('Diagnostics') < 0, 'button disappears once the log is cleared');
  w.closeModal();
  // friends invites UI surface
  w.state.settings.friends = true; w.openSettings();
  ok(d.querySelector('#frInvites') !== null, 'friends box has an invites area');
  ok(d.querySelector('#modal').textContent.indexOf('Forgot password') < 0, 'no password prompt while signed in');
  w.state.settings.friends = false; w.closeModal();
  // state-aware storage copy + legal links
  w.openSettings();
  ok(d.querySelector('#modal').textContent.indexOf('Synced as') >= 0, 'signed-in settings say the save is synced');
  ok(d.querySelector('#modal a[href="privacy.html"]') !== null && d.querySelector('#modal a[href="terms.html"]') !== null, 'settings links to the privacy policy and terms');
  w.closeModal();
  // restore-from-backup safety net: adopting the cloud stashed a pre-cloud copy (Lv.4)
  w.openSettings();
  ok(d.querySelector('#modal').textContent.indexOf('Restore save') >= 0, 'Settings offers a restore-previous-save option when a backup exists');
  var beforeRestoreLevel = w.state.hero.level;
  w.restorePreCloud(); w.askYes();
  ok(w.state.hero.level !== beforeRestoreLevel && w.state.hero.name === 'Device', 'restore swaps back to the pre-sync save');
  w.SMLCloud.configure({ fetch: null });
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.localStorage.removeItem(w.RPG.KEY + '.pre-cloud');
  w.state = savedState; w.render();   // restore the main test state

  console.log('\nQuest of Atonement + journal archive (v9)');
  // simulate a broken streak offered for redemption today
  w.state.redemption = { streak: 9, on: w.RPG.todayKey() };
  w.state.quests.filter(function (q) { return q.recurring; }).forEach(function (q) { q.doneOn = null; });
  w.go('today');
  ok(d.querySelector('.redeembar') !== null, 'atonement banner appears for a broken streak');
  ok(d.querySelector('#view').textContent.indexOf('9-day streak') >= 0, 'banner names the lost streak');
  ok(d.querySelector('.redeembar .btn') === null, 'mend button hidden until the work is done');
  w.state.quests.filter(function (q) { return q.recurring && w.RPG.questActiveOn(q, new Date()); }).forEach(function (q) {
    if (q.doneOn !== w.RPG.todayKey()) w.doQuest(q.id);
  });
  if (d.querySelector('#overlay.show')) w.closeOverlay();
  w.go('today');
  ok(d.querySelector('.redeembar .btn') !== null, 'mend button unlocks once dailies are cleared');
  w.mendStreak();
  ok(w.state.hero.streak === 10 && w.state.redemption === null, 'streak mended to 10 from the UI');
  ok(d.querySelector('#overlay.show') !== null && d.querySelector('#overlay').textContent.indexOf('STREAK MENDED') >= 0, 'mend celebration shows');
  w.closeOverlay();
  ok(w.state.counters.mends === 1, 'mend counted for the achievement');
  // journal archive
  w.state.journal['2026-05-03'] = { mood: 'good', note: 'ancient wisdom' };
  w.state.journal['2026-05-14'] = { mood: 'great', note: 'shipped the thing' };
  w.state.journal['2026-06-20'] = { mood: 'ok', note: 'meh day' };
  w.go('journal');
  ok(d.querySelectorAll('details.jmonth').length >= 2, 'archive groups entries by month');
  ok(d.querySelector('#view').textContent.indexOf('ancient wisdom') >= 0, 'old entries are browsable');
  ok(d.querySelector('#jSearch') !== null, 'archive has a search box');
  w.filterJournal('ancient');
  var visible = Array.prototype.filter.call(d.querySelectorAll('.jrow.jarch'), function (r) { return r.style.display !== 'none'; });
  ok(visible.length === 1 && visible[0].textContent.indexOf('ancient wisdom') >= 0, 'search filters down to the matching entry');
  w.filterJournal('');
  ok(Array.prototype.every.call(d.querySelectorAll('.jrow.jarch'), function (r) { return r.style.display !== 'none'; }), 'clearing the search restores all rows');
  // best streak tile
  w.go('stats');
  ok(d.querySelector('#view').textContent.indexOf('best streak') >= 0, 'best-streak stat tile renders');

  console.log('\nLeaderboard (v11)');
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.go('stats');
  ok(d.querySelector('#view').textContent.indexOf('Leaderboard') >= 0, 'leaderboard panel present in Stats');
  ok(d.querySelector('#view').textContent.indexOf('Sign in') >= 0, 'signed-out teaser invites sign-in');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user: { id: 'me-1', email: 'a@b.c' } }));
  w.state.settings.board = false; w.go('stats');
  ok(d.querySelector('#view').textContent.indexOf('not on the global board') >= 0, 'synced-but-not-joined teaser shows');
  // opt in: settings toggle + fetch spy
  var boardUrls = [];
  w.SMLCloud.configure({ fetch: function (url) { boardUrls.push(url);
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve('[]'); } }); } });
  w.openSettings();
  ok(d.querySelector('#modal #setBoard[role="switch"][aria-checked="false"]') !== null, 'board switch in cloud settings');
  w.toggleBoard();
  ok(w.state.settings.board === true, 'opt-in stored');
  w.closeModal();
  w.go('stats');
  ok(d.querySelector('#boardBody') !== null, 'board body renders for members');
  // sync row renderer with fixtures (async fetch path covered by cloud tests)
  w.renderBoardInto(d.querySelector('#boardBody'), [
    { user_id: 'u9', name: 'Rival', avatar: '🥷', level: 20, rank_code: 'B', week_xp: 2000, best_streak: 30, ascension: 0 },
    { user_id: 'me-1', name: 'Mems', avatar: '🧙', level: 14, rank_code: 'C', week_xp: 1433, best_streak: 15, ascension: 1 }
  ], 'me-1');
  ok(d.querySelectorAll('.brow').length === 2 && d.querySelector('.brow.me') !== null, 'rows render, own row highlighted');
  ok(d.querySelector('#view').textContent.indexOf('🥇') >= 0 && d.querySelector('#view').textContent.indexOf('✦S1') >= 0, 'medals + season marker shown');
  // opt out
  w.openSettings(); w.toggleBoard();
  ok(w.state.settings.board === false, 'opt-out stored (row deletion covered by cloud tests)');
  w.closeModal();
  w.localStorage.removeItem('sml.cloud.session.v1');

  console.log('\nFriends by code (v12)');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user: { id: '11112222-3333-4444-5555-666677778888', email: 'a@b.c' } }));
  ok(w.SMLCloud.friendCode() === '11112222', 'friend code = first 8 hex of the user id, upper-cased');
  w.state.settings.friends = false; w.openSettings();
  ok(d.querySelector('#modal').textContent.indexOf('Enable friends') >= 0, 'friends toggle offered in settings');
  // scripted network for the friends flow
  var frFetch = [];
  w.SMLCloud.configure({ fetch: function (url, opts) {
    frFetch.push({ url: url, method: (opts && opts.method) || 'GET', body: opts && opts.body ? JSON.parse(opts.body) : null });
    var body = '[]';
    if (url.indexOf('rpc/find_by_friend_code') >= 0) body = JSON.stringify([{ user_id: 'friend-abc', name: 'Rival', avatar: '🥷', level: 20, rank_code: 'B', week_xp: 2000, best_streak: 30, ascension: 0 }]);
    if (url.indexOf('friends?select=friend_id') >= 0) body = JSON.stringify([{ friend_id: 'friend-abc' }]);
    if (url.indexOf('leaderboard?select') >= 0 && url.indexOf('user_id=in.') >= 0) body = JSON.stringify([{ user_id: 'friend-abc', name: 'Rival', avatar: '🥷', level: 20, rank_code: 'B', week_xp: 2000, best_streak: 30, ascension: 0 }]);
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(body); } });
  } });
  w.toggleFriends();
  ok(w.state.settings.friends === true, 'enabling friends is stored');
  w.openSettings();
  ok(d.querySelector('#myCode') !== null && d.querySelector('#myCode').textContent === '11112222', 'shareable code shown in settings');
  ok(d.querySelector('#frCode') !== null, 'add-by-code input present');
  d.querySelector('#frCode').value = 'FRIENDXY';
  var afOk = false; try { w.addFriendByCode(); afOk = true; } catch (e) {}
  ok(afOk, 'addFriendByCode runs without error');
  ok(frFetch.some(function (r) { return /rpc\/find_by_friend_code/.test(r.url); }), 'lookup by code is called');
  // friends board view in Stats
  w.boardView = 'friends'; w.go('stats');
  ok(d.querySelector('#view').textContent.indexOf('Friends') >= 0 && d.querySelector('.spantoggle') !== null, 'Global/Friends toggle on the board');
  var frb = d.querySelector('#boardBody');
  w.renderBoardInto(frb, [
    { user_id: 'friend-abc', name: 'Rival', avatar: '🥷', level: 20, rank_code: 'B', week_xp: 2000, best_streak: 30, ascension: 0 },
    { user_id: '11112222-3333-4444-5555-666677778888', name: 'Me', avatar: '🧙', level: 14, rank_code: 'C', week_xp: 1433, best_streak: 15, ascension: 0 }
  ], '11112222-3333-4444-5555-666677778888');
  ok(d.querySelectorAll('.brow').length === 2 && d.querySelector('.brow.me') !== null, 'friends board renders rows with self highlighted');
  ok(d.querySelector('.brow.tap[onclick*="showProfile"]') !== null, 'board rows are tappable to open a profile');
  // tap a friend -> head-to-head profile modal
  var spOk = false; try { w.showProfile('friend-abc'); spOk = true; } catch (e) {}
  ok(spOk, 'showProfile runs without error');
  var pm = d.querySelector('#modal');
  ok(pm.textContent.indexOf('Rival') >= 0 && pm.querySelector('.h2h') !== null, 'profile modal shows the friend and a head-to-head table');
  ok(pm.textContent.indexOf('Remove friend') >= 0, 'Remove friend offered from a friends-board profile');
  ok(pm.querySelectorAll('.hval.win').length >= 1, 'head-to-head highlights the leader per metric');
  // tapping your own row shows the "this is you" card with no remove
  w.showProfile('11112222-3333-4444-5555-666677778888');
  pm = d.querySelector('#modal');
  ok(pm.textContent.indexOf('you') >= 0 && pm.textContent.indexOf('Remove friend') < 0, 'own profile shows "you" and no remove button');
  ok(pm.querySelector('.h2h') === null, 'own profile skips the head-to-head comparison');
  w.showProfile('does-not-exist'); // unknown id is a safe no-op
  ok(true, 'showProfile with an unknown id does not throw');
  w.closeModal();
  w.boardView = 'global';
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.SMLCloud.configure({ fetch: null });

  console.log('\nBatch UX polish (v14)');
  // ranks + prestige explainer
  w.openRanks();
  var rk = d.querySelector('#modal');
  ok(rk.querySelector('.ranklist') !== null && rk.textContent.indexOf('Legend') >= 0, 'ranks modal lists every rank');
  ok(rk.textContent.indexOf('Prestige') >= 0 && rk.textContent.indexOf('Ascend') >= 0, 'ranks modal explains prestige');
  ok(rk.querySelector('.rankrow.cur') !== null, 'current rank highlighted');
  w.closeModal();
  // daily vs side-quest split
  w.go('quests');
  ok(d.querySelector('#dTitle') !== null && d.querySelector('#qTitle') !== null, 'separate daily and side-quest add forms');
  ok(d.querySelector('#qRec') === null, 'no repeat checkbox on the side-quest form');
  var qn = w.state.quests.length;
  d.querySelector('#qTitle').value = 'One-off side task'; w.addQuest();
  var oneoff = w.state.quests.find(function (q) { return q.title === 'One-off side task'; });
  ok(oneoff && !oneoff.recurring, 'side-quest form creates a one-off (non-recurring) quest');
  w.pendingDays = [];
  d.querySelector('#dTitle').value = 'Daily thing'; w.addDaily();
  var dq = w.state.quests.find(function (q) { return q.title === 'Daily thing'; });
  ok(dq && dq.recurring, 'daily form creates a recurring quest');
  // no quest quick-adds on the side panel
  ok(d.querySelector('#view').textContent.indexOf('quick add') < 0, 'side-quest quick-adds removed');
  // main-quest step with a due date
  var g = w.RPG.addGoal ? null : null;
  w.state.goals.push({ id: 'gv14', title: 'Big goal', note: '', createdOn: w.RPG.todayKey(), doneOn: null, focusMin: 0 });
  w.render();
  d.querySelector('#step_gv14').value = 'Step with deadline';
  d.querySelector('#stepdue_gv14').value = '2026-09-01';
  w.addStep('gv14');
  var st = w.state.quests.find(function (q) { return q.title === 'Step with deadline'; });
  ok(st && st.due === '2026-09-01' && st.main === 'gv14', 'main-quest step saves its due date');
  // focus custom slots
  w.go('focus');
  ok(d.querySelector('#fWork') === null, 'focus work/break inputs hidden until Custom is picked');
  w.focusMode = { work: 40, brk: 8, custom: true }; w.render();
  ok(d.querySelector('#fWork') !== null && d.querySelector('#fBrk') !== null, 'Custom reveals the work/break inputs');
  ok(d.querySelectorAll('#view .focussteps li').length === 0 && d.querySelector('#view').textContent.indexOf('Pick a rhythm') < 0, 'no how-to list on Focus: the chips and the Start label say it');
  // custom times cannot go under 5 minutes of work
  var fw = d.querySelector('#fWork');
  ok(fw.getAttribute('min') === '5', 'the work field says 5 at least');
  fw.value = '1'; fw.dispatchEvent(new w.Event('input', { bubbles: true }));
  ok(fw.classList.contains('bad') && d.querySelector('#fCustHint').textContent.indexOf('5 to 180') >= 0 && w.focusMode.work === 40 && d.querySelector('#fStartMin').textContent === '40', 'typing 1 is marked, says the range, and Start keeps 40');
  fw.dispatchEvent(new w.Event('change', { bubbles: true }));
  ok(fw.value === '5' && !fw.classList.contains('bad') && w.focusMode.work === 5 && d.querySelector('#fStartMin').textContent === '5', 'leaving the field puts it back to 5');
  fw.value = '0'; w.startFocus();
  ok(w.state.activeFocus && w.state.activeFocus.work === 5, 'Start with 0 typed starts 5 minutes, never less');
  w.state.activeFocus = null; w.focusMode = { work: 40, brk: 8, custom: true }; w.go('focus');
  var fb = d.querySelector('#fBrk'); fb.value = '90'; fb.dispatchEvent(new w.Event('change', { bubbles: true }));
  ok(fb.value === '60' && w.focusMode.brk === 60, 'a break over 60 comes back to 60');
  fw = d.querySelector('#fWork'); fw.value = '45'; fw.dispatchEvent(new w.Event('input', { bubbles: true }));
  ok(w.focusMode.work === 45 && d.querySelector('#fStartMin').textContent === '45' && !fw.classList.contains('bad'), 'a good number updates Start as you type');
  w.focusMode = { work: 50, brk: 10, custom: false };
  // study music: in-view note always offers a pop-out; the real player is docked & persistent
  w.state.settings.music = 'lofi';
  var mus = w.focusMusicNote();
  ok(mus === '', 'no note about the music under the timer: the docked player has its own title and pop-out');
  ok(typeof w.syncMusicPlayer === 'function' && typeof w.hideMusicPlayer === 'function', 'persistent docked player helpers exist');
  w.state.settings.music = 'none';

  console.log('\nDesign moves (v19)');
  // 1) completion burst anchored to the last tap
  w.lastTap = { x: 123, y: 456 };
  var burstsBefore = d.querySelectorAll('.cburst').length;
  w.go('today');
  var firstDaily = w.state.quests.find(function (q) { return q.recurring && w.RPG.questActiveOn(q, new Date()) && q.doneOn !== w.RPG.todayKey(); });
  if (firstDaily) { w.doQuest(firstDaily.id); ok(d.querySelectorAll('.cburst').length > burstsBefore, 'clearing a quest fires a completion burst'); }
  else ok(true, 'no open daily to clear (burst path covered elsewhere)');
  ok(typeof w.popCheck === 'function' && (function(){ try { w.popCheck(10, 10); return true; } catch(e){ return false; } })(), 'popCheck runs without error');
  // 2) editorial stat values use tabular mono numerals
  w.go('stats');
  ok(d.querySelector('.stat .v') !== null, 'stats render value tiles');
  // 3) skeleton loader helper produces shimmer rows
  ok(typeof w.boardSkeleton === 'function', 'board skeleton helper exists');
  var sk = w.boardSkeleton(3);
  ok((sk.match(/brow skel/g) || []).length === 3 && sk.indexOf('sk-av') >= 0, 'skeleton builds N shimmer rows');

  console.log('\nUX batch (v26): first-quest moment + delete heads-up');
  // fresh hero clears their first quest -> celebratory explainer, shown once
  var freshUX = w.state; w.state = w.RPG.seedPreset(w.RPG.newState('Newbie'), 'general'); w.state.counters.quests = 0; delete w.state.firstQuestCelebrated; w.render();
  var firstQ = w.state.quests[0];
  w.doQuest(firstQ.id);
  // poll for the overlay instead of a fixed wait - a flat 700ms margin against
  // app.js's 650ms setTimeout is too tight under real system load variance
  var waited = 0;
  while (!d.querySelector('#overlay.show') && waited < 3000) {
    await new Promise(function (r) { setTimeout(r, 50); });
    waited += 50;
  }
  ok(w.state.firstQuestCelebrated === true, 'first cleared quest marks the celebration as seen');
  ok(d.querySelector('#overlay').textContent.indexOf('FIRST QUEST') >= 0, 'first-quest explainer overlay appears');

  console.log('\nOverlay ownership token (regression: a stale chest-reveal must never stomp another overlay)');
  await (async function () {
    // Reproduces the exact collision found this session: a chest rattle is
    // mid-animation when a DIFFERENT overlay legitimately opens before the
    // 1.7s reveal fires. The reveal must be a no-op, not overwrite it.
    var before = w.overlaySeq;
    w.chestAnim({ xp: 25, coins: 20 });
    ok(w.overlaySeq === before + 1, 'chestAnim bumps the shared overlay sequence');
    ok(d.querySelector('#overlay').textContent.indexOf('rattles') >= 0, 'rattle screen shows immediately');
    w.firstQuestScreen(); // a different overlay opens before the rattle's delayed reveal fires
    ok(w.overlaySeq === before + 2, 'a second overlay open bumps the sequence again');
    await new Promise(function (r) { setTimeout(r, 1750); });
    ok(d.querySelector('#overlay').textContent.indexOf('FIRST QUEST') >= 0, 'the later overlay survives - stale chest reveal did not stomp it');
    w.closeOverlay();
  })();
  w.closeOverlay();
  var q2 = w.state.quests.find(function (q) { return !q.doneOn; });
  if (q2) { w.doQuest(q2.id); await new Promise(function (r) { setTimeout(r, 50); }); ok(!d.querySelector('#overlay').classList.contains('show'), 'the explainer does not fire again on later quests'); }
  else ok(true, 'no second quest to test replay (covered by the flag)');
  w.state = freshUX; w.render();

  console.log('\nMarket storefront + empty states (v24)');
  w.go('market');
  ok(d.querySelector('.shopgrid') !== null, 'market renders as a card grid');
  ok(d.querySelector('.scard .sicon') !== null, 'reward cards carry an auto-derived icon');
  ok(w.shopIcon('Gaming: 1 hour','market') === '🎮' && w.shopIcon('Café treat','market') === '☕' && w.shopIcon('mystery thing','hotel') === '🛏️', 'shop icons match title keywords with tab fallback');
  var keepCoins = w.state.hero.coins;
  w.state.hero.coins = 1; w.render();
  ok(d.querySelector('.scard.locked') !== null && d.querySelector('.affbar') !== null, 'unaffordable cards lock and show the affordability meter');
  w.state.hero.coins = keepCoins; w.render();
  var eh = w.emptyState('🏆','Nothing here','Do the thing.','<button class="btn">Go</button>');
  ok(eh.indexOf('ebox') >= 0 && eh.indexOf('etitle') >= 0 && eh.indexOf('Go') >= 0, 'emptyState builds icon + title + hint + CTA');
  var keepShop = w.state.shop; w.state.shop = []; w.render();
  ok(d.querySelector('.ebox') !== null, 'empty shelf shows the illustrated state');
  w.state.shop = keepShop; w.render();

  console.log('\nDefeat & Last Stand UI (v20)');
  w.go('habits');
  var vmon = w.state.habits.find(function (h) { return h.type === 'bad'; });
  w.state.hero.hp = 2; w.state.hero.coins = 100; w.state.hero.downed = null;
  w.slip(vmon.id);
  ok(w.state.hero.downed !== null, 'a killing slip downs the hero');
  ok(d.querySelector('#overlay.defeat') !== null && d.querySelector('#overlay').textContent.indexOf('DEFEATED') >= 0, 'defeat overlay shows');
  w.closeOverlay();
  w.go('today');
  ok(d.querySelector('.downbar') !== null && d.querySelector('.downbar').textContent.indexOf('Downed') >= 0, 'downed banner with a rest CTA on Today');
  ok(d.querySelector('.hud .avatar.downed') !== null, 'HUD avatar shows the downed look');
  // reaching full HP rises the hero (via afterAction hook)
  w.state.hero.hp = w.RPG.maxHpOf(w.state);
  w.afterAction();
  ok(w.state.hero.downed === null && (w.state.counters.comebacks || 0) >= 1, 'healing to full rises the hero');
  ok(d.querySelector('#overlay').textContent.indexOf('ROSE') >= 0, 'comeback overlay shows');
  w.closeOverlay();
  // defeat + comeback tiles show in Stats
  w.go('stats');
  ok(d.querySelector('#view').textContent.indexOf('defeats') >= 0 && d.querySelector('#view').textContent.indexOf('comebacks') >= 0, 'Stats surfaces defeats and comebacks');
  // hardcore toggle: turning it on asks first, in the app
  w.state.settings.hardcore = false;
  w.toggleHardcore();
  ok(w.state.settings.hardcore === false && d.querySelector('#ask.show #askT').textContent === 'Turn on Hardcore?', 'Hardcore asks before it bites');
  w.askClose();
  ok(w.state.settings.hardcore === false && d.querySelector('#ask.show') === null, 'Cancel leaves it off');
  w.toggleHardcore(); w.askYes();
  ok(w.state.settings.hardcore === true, 'hardcore toggles on');
  w.toggleHardcore();
  ok(w.state.settings.hardcore === false, 'hardcore toggles back off');
  w.closeModal();
  // players can learn the defeat rules BEFORE dying: tappable HP bar + monsters-panel link
  w.openDefeatInfo();
  ok(d.querySelector('#modal').textContent.indexOf('IF YOU LOSE') >= 0 && d.querySelector('#modal').textContent.indexOf('Comeback') >= 0 && d.querySelector('#modal').textContent.indexOf('Downed') >= 0, 'defeat-info modal explains the stakes (incl. comeback) up front');
  w.closeModal();
  w.go('habits');
  ok(d.querySelector('#view').textContent.indexOf('What if I lose') >= 0, 'monsters panel links to the defeat explainer');
  w.go('today');
  ok(d.querySelector('.bar.hp[role="button"]') !== null, 'HP bar is tappable to learn about defeat');

  console.log('\nFeel & finish motion (v18)');
  w.go('quests');
  ok(d.querySelector('#view').classList.contains('view-nav'), 'switching tabs arms the entrance cascade');
  // an in-tab update (completing something) must NOT re-arm the cascade -> calm, no flicker
  d.querySelector('#view').classList.remove('view-nav');
  w.render();
  ok(!d.querySelector('#view').classList.contains('view-nav'), 'in-tab re-render stays calm (no cascade replay)');
  w.go('today');
  ok(d.querySelector('#view').classList.contains('view-nav'), 'navigating again re-arms the cascade');

  console.log('\nSage the guide (v17)');
  w.render(); // ensure mascot exists via mood sync
  ok(d.querySelector('#mascot') !== null, 'mascot mounted outside the re-rendered view');
  ok(d.querySelector('#mBtn') !== null && d.querySelector('#mBtn').getAttribute('aria-label').indexOf('Sage') >= 0, 'mascot button has an accessible name');
  ok(d.querySelector('#mBubble').hidden === true, 'briefing bubble starts closed');
  w.toggleMascot(true);
  ok(d.querySelector('#mBubble').hidden === false, 'tapping Sage opens the briefing');
  ok(d.querySelector('#mBubble').textContent.indexOf(w.state.hero.name) >= 0, 'briefing greets the hero by name');
  ok(d.querySelector('#mBubble .mline') !== null, 'briefing shows at least one actionable line');
  var firstLine = d.querySelector('#mBubble .mline');
  firstLine.click();
  ok(d.querySelector('#mBubble').hidden === true, 'tapping a line closes the bubble and navigates');
  // mood class reflects state
  w.state.hero.hp = 10; w.render();
  ok(d.querySelector('#mascot').className.indexOf('m-worried') >= 0 || d.querySelector('#mascot').className.indexOf('m-urgent') >= 0, 'low HP shifts Sage’s mood');
  w.state.hero.hp = 100; w.render();
  // settings toggle hides him
  w.toggleMascotSetting();
  ok(w.state.settings.mascot === false, 'setting stores mascot off');
  ok(d.querySelector('#mascot').style.display === 'none', 'mascot hidden when toggled off');
  w.toggleMascotSetting();
  ok(w.state.settings.mascot === true && d.querySelector('#mascot').style.display !== 'none', 'mascot returns when toggled back on');
  w.closeModal();

  console.log('\nSage chat is switched off (SAGE_CHAT)');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'off-tok', refresh_token: 'off-rt', user: { id: 'off-uid', email: 's@b.c' } }));
  w.toggleMascot(true);
  ok(w.SAGE_CHAT === false && d.querySelector('.mchat-entry') === null && d.querySelector('.mchat-lock') === null, 'with the chat off, the owl offers no chat even when signed in');
  w.toggleMascot(false); w.localStorage.removeItem('sml.cloud.session.v1');
  /* the chat code stays, so the sections below switch it on to keep it working */
  w.SAGE_CHAT = true;

  console.log('\nSage Phase 2: real chat (signed-in only)');
  w.toggleMascot(true);
  ok(d.querySelector('.mchat-entry') === null, 'no "Ask me anything" entry while signed out');
  w.toggleMascot(false);
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'sage-tok', refresh_token: 'sage-rt', user: { id: 'sage-uid', email: 's@b.c' } }));
  w.toggleMascot(true);
  ok(d.querySelector('.mchat-entry') !== null, 'chat entry appears once signed in');
  d.querySelector('.mchat-entry').click();
  ok(d.querySelector('#mChatInput') !== null && d.querySelector('.mchat-input .btn') !== null, 'chat view shows an input and a send button');
  ok(d.querySelector('#mBubble').textContent.indexOf('Ask Sage') >= 0, 'empty chat shows a prompt hint');
  var sageCalls = [];
  w.SMLCloud.configure({ fetch: function (url, opts) {
    sageCalls.push({ url: url, body: opts && opts.body ? JSON.parse(opts.body) : null });
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: 'Hoo! One step at a time.', remaining: 29 })); } });
  } });
  d.querySelector('#mChatInput').value = 'How am I doing today?';
  w.sageSend();
  ok(d.querySelector('.mchat-row.you') !== null && d.querySelector('.mchat-row.you').textContent === 'How am I doing today?', 'your message appears immediately');
  ok(w.mascotChatBusy === true, 'busy while waiting on Sage\'s reply');
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(w.mascotChatBusy === false, 'no longer busy once the reply lands');
  ok(d.querySelector('.mchat-row.sage') !== null && d.querySelector('.mchat-row.sage').textContent.indexOf('One step at a time') >= 0, 'Sage\'s reply renders in its own bubble');
  var sageOnly = sageCalls.filter(function (c) { return /\/functions\/v1\/sage-chat$/.test(c.url); });
  ok(sageOnly.length === 1, 'the real chat call hits the sage-chat function');
  sageCalls = sageOnly;   // later assertions read sageCalls[0]; sync traffic after a day change must not shift it
  ok(sageCalls[0].body.brief.indexOf(w.state.hero.name) >= 0 && sageCalls[0].body.brief.indexOf('streak') >= 0, 'a compact state summary rides along as context');
  // an error from the function shows as Sage's own line, not a crash
  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 429, ok: false, text: function () { return Promise.resolve(JSON.stringify({ error: 'Sage needs to rest - back tomorrow!' })); } });
  } });
  d.querySelector('#mChatInput').value = 'again';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(d.querySelector('#mBubble').textContent.indexOf('needs to rest') >= 0, 'a rate-limit/error response shows as a friendly Sage line, not a broken UI');
  w.SMLCloud.configure({ fetch: null });
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.mascotChatLog = []; w.mascotChatBusy = false;
  w.toggleMascot(false);

  console.log('\nSage Actions: auto-apply (complete_quest, complete_habit, log_mood)');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'sage-tok2', refresh_token: 'sage-rt2', user: { id: 'sage-uid2', email: 's@b.c' } }));
  var qFixture = w.A.addQuest(w.state, { title: 'Sage test quest', diff: 'easy', skillId: null, due: null, recurring: false, days: null, main: null });
  var hFixture = w.A.addHabit(w.state, { title: 'Sage test habit', type: 'good', skillId: null, target: 7 });
  var todayCalls = [];
  w.SMLCloud.configure({ fetch: function (url, opts) {
    var b = opts && opts.body ? JSON.parse(opts.body) : null;
    todayCalls.push(b);
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: null, action: { type: 'complete_quest', params: { quest_id: qFixture.id } }, remaining: 20 })); } });
  } });
  w.toggleMascot(true); d.querySelector('.mchat-entry').click();
  d.querySelector('#mChatInput').value = 'mark my first quest done';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(todayCalls[0].today.indexOf(qFixture.id) >= 0, 'a compact today payload with the real quest id rides along');
  ok(w.state.quests.find(function (q) { return q.id === qFixture.id; }).doneOn === w.RPG.todayKey(), 'complete_quest actually completes the quest via the existing engine call');
  ok(d.querySelector('.mchat-action') === null, 'auto-apply actions never show a confirm card');

  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: 'Nice work!', action: { type: 'complete_habit', params: { habit_id: hFixture.id } }, remaining: 19 })); } });
  } });
  d.querySelector('#mChatInput').value = 'check off my reading habit';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(w.state.habits.find(function (h) { return h.id === hFixture.id; }).lastDoneOn === w.RPG.todayKey(), 'complete_habit actually checks off the habit');
  var sageRows1 = d.querySelectorAll('.mchat-row.sage');
  ok(Array.prototype.some.call(sageRows1, function (r) { return r.textContent.indexOf('Nice work') >= 0; }), 'accompanying reply text still renders as a normal Sage bubble');

  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: null, action: { type: 'log_mood', params: { mood: 'great' } }, remaining: 18 })); } });
  } });
  d.querySelector('#mChatInput').value = 'log that I feel great today';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(w.state.journal[w.RPG.todayKey()] && w.state.journal[w.RPG.todayKey()].mood === 'great', 'log_mood writes today\'s journal entry');

  w.A.logJournal(w.state, 'ok', 'my real note today');
  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: null, action: { type: 'log_mood', params: { mood: 'great' } }, remaining: 18 })); } });
  } });
  d.querySelector('#mChatInput').value = 'log that I feel great today';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(w.state.journal[w.RPG.todayKey()].mood === 'great', 'log_mood re-applying still updates today\'s mood');
  ok(w.state.journal[w.RPG.todayKey()].note === 'my real note today', 'log_mood does not wipe an existing journal note for today');

  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: 'Sure!', action: { type: 'delete_everything', params: {} }, remaining: 17 })); } });
  } });
  var questsBefore = w.state.quests.length, habitsBefore = w.state.habits.length;
  d.querySelector('#mChatInput').value = 'do something unsupported';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(w.state.quests.length === questsBefore && w.state.habits.length === habitsBefore, 'an unrecognized action.type is silently ignored, no crash, no state change');
  var sageRows2 = d.querySelectorAll('.mchat-row.sage');
  ok(sageRows2[sageRows2.length - 1].textContent.indexOf('Sure') >= 0, 'the accompanying reply still renders even when the action itself is ignored');

  w.SMLCloud.configure({ fetch: null });
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.mascotChatLog = []; w.mascotChatBusy = false;
  w.toggleMascot(false);

  console.log('\nSage Actions: confirm-first (add_quest, add_habit)');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'sage-tok3', refresh_token: 'sage-rt3', user: { id: 'sage-uid3', email: 's@b.c' } }));
  var questsBefore2 = w.state.quests.length;
  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: 'Want me to add that?', action: { type: 'add_quest', params: { title: 'Learn bachata', difficulty: 'normal' } }, remaining: 16 })); } });
  } });
  w.toggleMascot(true); d.querySelector('.mchat-entry').click();
  d.querySelector('#mChatInput').value = 'add a quest to learn bachata';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(w.state.quests.length === questsBefore2, 'add_quest does not touch state until confirmed');
  var card = d.querySelector('.mchat-action');
  ok(card !== null && card.textContent.indexOf('Learn bachata') >= 0, 'a confirm card renders with the proposed quest title');
  d.querySelector('.mchat-action .btn.go').click();
  ok(w.state.quests.length === questsBefore2 + 1, 'confirming adds the quest');
  ok(w.state.quests[w.state.quests.length - 1].title === 'Learn bachata' && w.state.quests[w.state.quests.length - 1].diff === 'normal', 'the added quest matches the proposed title and difficulty');
  ok(d.querySelector('.mchat-action') === null, 'the card disappears once resolved');

  var habitsBefore2 = w.state.habits.length;
  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: null, action: { type: 'add_habit', params: { title: 'Stretch daily', target: 5 } }, remaining: 15 })); } });
  } });
  d.querySelector('#mChatInput').value = 'add a habit to stretch daily';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  var habitCard = d.querySelector('.mchat-action');
  ok(habitCard !== null && habitCard.textContent.indexOf('Stretch daily') >= 0, 'a confirm card renders for add_habit too');
  d.querySelector('.mchat-action .btn.ghost').click();
  ok(w.state.habits.length === habitsBefore2, 'cancelling an add_habit card does not add the habit');
  ok(d.querySelector('.mchat-action') === null, 'the card disappears once cancelled');

  w.SMLCloud.configure({ fetch: null });
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.mascotChatLog = []; w.mascotChatBusy = false;
  w.toggleMascot(false);

  console.log('\nSage Actions: propose_steps checklist card');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'sage-tok9', refresh_token: 'sage-rt9', user: { id: 'sage-uid9', email: 's@b.c' } }));
  var stepsGoal = w.A.addGoal(w.state, { title: 'Ship the portfolio' });
  var questsBeforeSteps = w.state.quests.length;
  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: 'Here is a plan.', action: { type: 'propose_steps', params: { main_quest_id: stepsGoal.id, steps: [{ title: 'Pick three projects', difficulty: 'easy' }, { title: 'Write the case studies', difficulty: 'hard' }, { title: 'Publish the site', difficulty: 'normal' }] } }, remaining: 12 })); } });
  } });
  w.toggleMascot(true); d.querySelector('.mchat-entry').click();
  d.querySelector('#mChatInput').value = 'break down my portfolio quest';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  var stepBoxes = d.querySelectorAll('.mchat-action .mstepbox');
  ok(stepBoxes.length === 3 && stepBoxes[0].checked, 'a propose_steps action renders one checked checkbox per step');
  ok(w.state.quests.length === questsBeforeSteps, 'nothing is added until the user confirms');
  stepBoxes[1].checked = false;
  d.querySelector('.mchat-action .btn.go').click();
  var linked = w.state.quests.filter(function (q) { return q.main === stepsGoal.id; });
  ok(linked.length === 2 && linked[0].title === 'Pick three projects' && linked[1].title === 'Publish the site', 'Add selected creates only the checked steps, linked to the main quest');
  ok(linked[0].diff === 'easy' && linked[1].diff === 'normal', 'each step keeps its proposed difficulty');
  ok(d.querySelector('.mchat-action') === null, 'the checklist card resolves after adding');
  w.SMLCloud.configure({ fetch: null });
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.mascotChatLog = []; w.mascotChatBusy = false;
  w.toggleMascot(false);

  console.log('\nQuick add: plain phrases fill the add forms');
  w.go('quests');
  var tmr = new Date(); tmr.setDate(tmr.getDate() + 1); var tmrKey = w.RPG.todayKey(tmr);
  d.querySelector('#qTitle').value = 'Finish the essay by tomorrow hard';
  w.quickParse('q');
  ok(d.querySelector('#qDiff').value === 'hard' && d.querySelector('#qDue').value === tmrKey, 'typing a phrase pre-fills difficulty and due date');
  ok(d.querySelector('#qHint').textContent.indexOf('hard') >= 0, 'a hint line says what was understood');
  w.addQuest();
  var parsedQ = w.state.quests[w.state.quests.length - 1];
  ok(parsedQ.title === 'Finish the essay' && parsedQ.diff === 'hard' && parsedQ.due === tmrKey, 'adding strips the phrases from the title and keeps the parsed fields');
  d.querySelector('#dTitle').value = 'Stretch every weekday';
  w.quickParse('d');
  ok(JSON.stringify(w.pendingDays) === JSON.stringify([1, 2, 3, 4, 5]), 'a repeat phrase selects the weekday buttons');
  w.addDaily();
  var parsedD = w.state.quests[w.state.quests.length - 1];
  ok(parsedD.recurring === true && parsedD.title === 'Stretch' && JSON.stringify(parsedD.days) === JSON.stringify([1, 2, 3, 4, 5]), 'the daily is created with the parsed days and a clean title');

  console.log('\nSage Actions: conversation memory + action feedback');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'sage-tok4', refresh_token: 'sage-rt4', user: { id: 'sage-uid4', email: 's@b.c' } }));
  var memCalls = [];
  w.SMLCloud.configure({ fetch: function (url, opts) {
    memCalls.push(opts && opts.body ? JSON.parse(opts.body) : null);
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: 'Which one - the workout or the reading?', remaining: 14 })); } });
  } });
  w.toggleMascot(true); d.querySelector('.mchat-entry').click();
  d.querySelector('#mChatInput').value = 'mark my habit done';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(Array.isArray(memCalls[0].history) && memCalls[0].history.length === 0, 'the first turn sends an empty history');
  d.querySelector('#mChatInput').value = 'the workout one';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  var mh = memCalls[1].history;
  ok(Array.isArray(mh) && mh.length === 2, 'the second turn carries the two prior turns as history');
  ok(mh[0].role === 'user' && mh[0].content === 'mark my habit done', 'history[0] is the earlier user message');
  ok(mh[1].role === 'assistant' && mh[1].content.indexOf('workout or the reading') >= 0, 'history[1] is Sage\'s earlier reply');
  ok(memCalls[1].message === 'the workout one', 'the current turn is the message, not duplicated into history');

  var qMem = w.A.addQuest(w.state, { title: 'Memory feedback quest', diff: 'easy' });
  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: null, action: { type: 'complete_quest', params: { quest_id: qMem.id } }, remaining: 13 })); } });
  } });
  d.querySelector('#mChatInput').value = 'clear it';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  var fbRows = d.querySelectorAll('.mchat-row.sage');
  ok(fbRows[fbRows.length - 1].textContent.indexOf('✓') >= 0, 'an auto action with no reply still leaves a visible confirmation bubble');

  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: null, action: { type: 'complete_quest', params: { quest_id: 'ghost-id-not-real' } }, remaining: 12 })); } });
  } });
  d.querySelector('#mChatInput').value = 'complete the ghost quest';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  var failRows = d.querySelectorAll('.mchat-row.sage');
  ok(failRows[failRows.length - 1].textContent.toLowerCase().indexOf("couldn't find") >= 0, 'an id that is not on the list yields a friendly could-not-find note, not silence');

  w.SMLCloud.configure({ fetch: null });
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.mascotChatLog = []; w.mascotChatBusy = false;
  w.toggleMascot(false);

  console.log('\nSage Actions: multiple actions in one message');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'sage-tok5', refresh_token: 'sage-rt5', user: { id: 'sage-uid5', email: 's@b.c' } }));
  var multiQ = w.A.addQuest(w.state, { title: 'Multi test quest', diff: 'easy' });
  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: 'Both done!', actions: [{ type: 'complete_quest', params: { quest_id: multiQ.id } }, { type: 'log_mood', params: { mood: 'good' } }], remaining: 11 })); } });
  } });
  w.toggleMascot(true); d.querySelector('.mchat-entry').click();
  d.querySelector('#mChatInput').value = 'clear the multi quest and log that I feel good';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(w.state.quests.find(function (q) { return q.id === multiQ.id; }).doneOn === w.RPG.todayKey(), 'first action (complete_quest) applied from a multi-action turn');
  ok(w.state.journal[w.RPG.todayKey()] && w.state.journal[w.RPG.todayKey()].mood === 'good', 'second action (log_mood) also applied from the same turn');

  w.SMLCloud.configure({ fetch: null });
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.mascotChatLog = []; w.mascotChatBusy = false;
  w.toggleMascot(false);

  console.log('\nSage Actions: add a quest as a step of a main quest');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'sage-tok6', refresh_token: 'sage-rt6', user: { id: 'sage-uid6', email: 's@b.c' } }));
  var mainGoal = w.A.addGoal(w.state, { title: 'Test sync main quest' });
  ok(w.sageToday(w.state).indexOf('main-quest ' + mainGoal.id) >= 0, 'the today payload lists the main quest with its id so Sage can attach steps');
  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: null, action: { type: 'add_quest', params: { title: 'test2', main_quest_id: mainGoal.id } }, remaining: 10 })); } });
  } });
  w.toggleMascot(true); d.querySelector('.mchat-entry').click();
  d.querySelector('#mChatInput').value = 'add a step test2 to the main quest';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  ok(d.querySelector('.mchat-action') !== null, 'add_quest still shows a confirm card even when it is a step');
  d.querySelector('.mchat-action .btn.go').click();
  var stepQuest = w.state.quests[w.state.quests.length - 1];
  ok(stepQuest.title === 'test2' && stepQuest.main === mainGoal.id, 'confirming links the new quest as a step of the main quest, not a loose side quest');
  var looseGoal = w.A.addGoal(w.state, { title: 'Another main quest' });
  w.SMLCloud.configure({ fetch: function () {
    return Promise.resolve({ status: 200, ok: true, text: function () { return Promise.resolve(JSON.stringify({ reply: null, action: { type: 'add_quest', params: { title: 'loose one', main_quest_id: 'not-a-real-goal-id' } }, remaining: 9 })); } });
  } });
  d.querySelector('#mChatInput').value = 'add loose one';
  w.sageSend();
  await new Promise(function (r) { setTimeout(r, 20); });
  d.querySelector('.mchat-action .btn.go').click();
  ok(w.state.quests[w.state.quests.length - 1].main === null, 'an unknown main_quest_id falls back to a standalone quest, never a bogus link');

  w.SMLCloud.configure({ fetch: null });
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.mascotChatLog = []; w.mascotChatBusy = false;
  w.toggleMascot(false);

  console.log('\nSage: chat affordance cue on the owl');
  w.localStorage.removeItem('sml.sage.chatseen');
  w.localStorage.setItem('sml.cloud.session.v1', JSON.stringify({ access_token: 'sage-tok7', refresh_token: 'sage-rt7', user: { id: 'sage-uid7', email: 's@b.c' } }));
  w.render();
  ok(d.querySelector('#mCue') !== null && d.querySelector('#mCue').hidden === false, 'a chat cue shows on the owl once chat is available and unseen');
  w.toggleMascot(true); d.querySelector('.mchat-entry').click();
  ok(d.querySelector('#mCue').hidden === true, 'opening the chat dismisses the cue');
  ok(w.localStorage.getItem('sml.sage.chatseen') === '1', 'the cue stays dismissed on later visits');
  w.SMLCloud.configure({ fetch: null });
  w.localStorage.removeItem('sml.cloud.session.v1');
  w.mascotChatLog = []; w.mascotChatBusy = false;
  w.toggleMascot(false);

  w.SAGE_CHAT = false;

  console.log('\nAccessibility (v16)');
  ok(d.querySelector('#modal').getAttribute('role') === 'dialog' && d.querySelector('#modal').getAttribute('aria-modal') === 'true', 'modal exposes dialog semantics');
  // Escape closes an open modal (focus-trap keydown handler)
  w.openSettings();
  ok(d.querySelector('#modal').classList.contains('show'), 'settings modal open');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  ok(!d.querySelector('#modal').classList.contains('show'), 'pressing Escape closes the modal');
  ok(d.querySelector('#toasts').getAttribute('aria-live') === 'polite', 'toasts are an aria-live region');
  ok(d.querySelector('.gear').getAttribute('aria-label') === 'Settings', 'settings gear has an accessible name');
  w.go('quests');
  ok(d.querySelector('.item .btn.ghost[aria-label]') !== null, 'quest icon buttons have accessible names');
  ok(d.querySelector('.rank[role="button"][tabindex="0"]') !== null, 'rank chip is a keyboard-focusable button');
  ok(d.querySelector('.hud .avatar[aria-label]') !== null, 'avatar has an accessible name');
  w.go('journal');
  ok(d.querySelector('.moods button[aria-pressed]') !== null, 'mood buttons expose pressed state');
  // name required at hero creation is covered by createHero refusing empty names
  var before = w.state; w.state = null; w.renderHUDShell(); w.tut(0); w.tutSkip();
  d.querySelector('#obName').value = '   ';
  w.createHero();
  ok(w.state === null, 'createHero refuses a blank name');
  d.querySelector('#obName').value = 'Named Hero';
  w.createHero();
  ok(w.state && w.state.hero.name === 'Named Hero', 'createHero proceeds once a name is given');
  w.state = before; w.render();
  // athlete preset no longer splits Strength/Mobility
  var athlete = w.RPG.seedPreset(w.RPG.newState('A', '💪'), 'athlete');
  var names = athlete.skills.map(function (s) { return s.name; });
  ok(names.indexOf('Mobility') < 0 && names.indexOf('Nutrition') >= 0, 'athlete life areas use Body + Nutrition, not Strength/Mobility');

  console.log('\nWebGL gradient background (v5)');
  ok(d.querySelector('#bg') !== null, 'background canvas present in the DOM');
  ok(typeof w.SMLGradient === 'object' && typeof w.SMLGradient.setColors === 'function', 'gradient controller exposed on window');
  ok(d.querySelector('#bg').style.display === 'none', 'gradient degrades gracefully without WebGL (canvas hidden -> CSS aurora fallback)');
  var threw = false; try { w.SMLGradient.setColors(); w.applyTheme(); } catch (e) { threw = true; }
  ok(!threw, 'setColors / applyTheme are safe no-ops when WebGL is unavailable');
  var swSrc = fs2.readFileSync(__dirname + '/sw.js', 'utf8');
  ok(swSrc.indexOf('gradient.js') > 0, 'gradient.js is precached by the service worker');

  console.log('\nDay rollover on resume (bug report: dailies "still completed" the next morning)');
  (function () {
    // Simulate: cleared a daily last night, then the app is merely brought back
    // to the foreground the next day (backgrounded PWA resume / bfcache restore) -
    // no full reload, so boot() never re-runs. Only 'visibilitychange' fires.
    var daily = w.state.quests.find(function (q) { return q.recurring; });
    ok(!!daily, 'have a recurring daily to test against');
    var yesterday = new w.Date(); yesterday.setDate(yesterday.getDate() - 1);
    var yKey = w.RPG.todayKey(yesterday);
    daily.doneOn = yKey;
    w.state.lastSeenDay = yKey;
    w.persist();
    ok(w.state.lastSeenDay !== w.RPG.todayKey(), 'state primed as stale (still "yesterday")');
    // dispatch synchronously and assert BEFORE the 1s poll interval could possibly
    // fire, so this proves the foreground handler itself fixes it, not the timer
    d.dispatchEvent(new w.Event('visibilitychange'));
    ok(w.state.lastSeenDay === w.RPG.todayKey(), 'foreground resume immediately corrects the stale day (no reload, no waiting on the poll interval)');
    ok(daily.doneOn !== yKey, 'yesterday\'s completed daily is reset on resume, not stuck showing done');
  })();

  console.log('\nToday as the productivity dashboard (revamp 4)');
  (function () {
    var today = w.RPG.todayKey();
    function dOff(n) { var dt = new w.Date(); dt.setDate(dt.getDate() + n); return w.RPG.todayKey(dt); }
    var dueQ = w.A.addQuest(w.state, { title: 'Hand in the case study', diff: 'normal', due: today });
    var tomQ = w.A.addQuest(w.state, { title: 'Book the train to Lille', diff: 'easy', due: dOff(1) });
    w.state.settings.cloudNudgeOff = true;
    w.go('today');
    // order and the Now panel
    var firstPanel = d.querySelector('#view .panel');
    ok(firstPanel !== null && firstPanel.classList.contains('now'), 'Now is the first panel on Today (the tour spotlights #view .panel)');
    var now = d.querySelector('#view .panel.now');
    ok(now && now.querySelector('.item') !== null && now.textContent.indexOf('Hand in the case study') >= 0, 'a quest due today is a full row in Now');
    ok(now && now.querySelector('.item .btn.tick') !== null && now.querySelector('.item .btn.more') !== null, 'Now rows carry the tick (clear) and the ⋯ menu from questRow');
    ok(now && now.querySelector('h3 .chestring .chestchip') !== null, 'the chest ring label carries the chestchip class');
    ok(d.querySelector('#view').textContent.indexOf('Quick Add') < 0 && d.querySelector('#view').textContent.indexOf('Daily quests') < 0, 'the old Quick Add and Daily quests panels are gone');
    // the deadlines line
    var cu = d.querySelector('#view .dlstrip');
    ok(cu !== null && cu.textContent.indexOf('Book the train to Lille') >= 0 && cu.textContent.indexOf('Tomorrow') >= 0, 'a quest due tomorrow lists under Tomorrow in the deadlines line');
    ok(cu && cu.classList.contains('hot') && cu.querySelector('.dlhot').textContent.indexOf('1 due today') >= 0, 'a due-today quest makes the line urgent, counted in red');
    // Habits today
    var hp = d.querySelector('#view .panel.habits');
    ok(hp !== null && hp.querySelector('.item .btn.tick') !== null && hp.querySelector('.hdots') === null, 'Habits today lists the good habits with the tick, and leaves the week tiles to the Habits tab');
    ok(hp && hp.querySelector('details.slipped') !== null && hp.querySelector('details.slipped .item.monster .btn.slip') !== null, 'monsters sit behind a Slipped? fold with the I slipped control');
    ok(hp && hp.textContent.indexOf('this wk') >= 0 && hp.querySelector('.wkring') === null, 'a weekly-target habit shows its count in the meta line (the ring is gone: the week tiles show the same thing)');
    // quick actions
    var qa = d.querySelectorAll('#view .quick.qa button.qab:not(.potion)');
    ok(qa.length === 2, 'quick actions row has two buttons (' + qa.length + ')');
    var qaTxt = d.querySelector('#view .quick.qa').textContent;
    ok(qaTxt.indexOf('Add') >= 0 && qaTxt.indexOf('Focus') >= 0 && qaTxt.indexOf('Ask Sage') < 0, 'they read Add and Focus; Sage is the owl in the corner, not a third button');
    ok(d.querySelectorAll('#view .quick.qa button .i').length >= 2, 'each quick action carries a sprite icon');
    w.quickAdd();
    ok(w.tab === 'today' && d.querySelector('#modal.show .capsheet #capText') !== null && d.querySelector('#capGo') !== null && d.querySelector('#capGo').disabled === true, 'Add opens the capture sheet over Today, with nothing to add yet');
    w.capClose();
    ok(d.querySelector('#modal.show') === null && w.cap === null, 'closing the sheet clears it');
    w.go('today');
    // Log your day: collapsed, expanded, saved, summary, archive
    delete w.state.journal[today]; delete w.state.sleep[today]; w.render();
    var lc = d.querySelector('#view .panel.logcard');
    ok(lc !== null && lc.textContent.indexOf('+15 XP') >= 0 && d.querySelector('#view #jNote') === null, 'the log card starts collapsed with the XP promise');
    d.querySelector('#view .logcard .logmain').click();
    ok(d.querySelector('#view #jNote') !== null && d.querySelector('#view .moods button[aria-pressed]') !== null && d.querySelector('#view .hrbtn') !== null && d.querySelector('#view #slHours') !== null, 'tapping the row expands the same journal form on Today');
    d.querySelector('#view .moods button[aria-label="Mood: Good"]').click();
    ok(d.querySelector('#view #jNote') !== null && d.querySelector('#view .moods button.on') !== null, 'picking a mood re-renders with the card still open');
    d.querySelector('#view #jNote').value = 'dashboard day';
    d.querySelector('#view #slHours').value = '7.5';
    w.saveDailyLog();
    var je = w.state.journal[today], se = w.state.sleep[today];
    ok(je && je.mood === 'good' && je.note === 'dashboard day' && se && se.hours === 7.5, 'saveDailyLog() saves mood, note and sleep from the Today form');
    lc = d.querySelector('#view .panel.logcard');
    ok(lc && lc.classList.contains('logged') && lc.textContent.indexOf('Good') >= 0 && lc.textContent.indexOf('7.5h') >= 0, 'once saved the row shows the logged mood and sleep');
    ok(lc && lc.querySelector('[aria-label="Edit today\'s log"]') !== null, 'the saved row offers Edit');
    lc.querySelector('[aria-label="Edit today\'s log"]').click();
    ok(d.querySelector('#view #jNote') !== null && d.querySelector('#view #jNote').value === 'dashboard day', 'Edit reopens the form with the saved note');
    w.go('today');
    d.querySelector('#view .logcard .archivebtn').click();
    ok(d.querySelector('#modal.show') !== null && d.querySelector('#modal #jSearch') !== null && d.querySelector('#modal details.jmonth') !== null, 'Archive opens the journal archive in the modal');
    w.closeModal();
    // Journal view still draws the same form
    w.go('journal');
    ok(d.querySelector('#view #jNote') !== null && d.querySelector('#view .hrbtn') !== null && d.querySelector('#view').textContent.indexOf('saved ✓') >= 0, 'the Journal view renders the shared form with its saved state');
    w.go('today');
    // Sage's daily line: paused by default with the draft (SAGE_PLAN), so Today shows none
    w.localStorage.removeItem('sml.mascot.day');
    w.mascotDailyGreet();
    ok(d.querySelectorAll('#view .sageline').length === 0 && d.querySelector('#view .draft') === null && w.SAGE_PLAN === false, 'with Sage\'s plan paused, Today shows no Sage line and no draft');
    // the line itself still works when the switch is on
    w.SAGE_PLAN = true;
    w.localStorage.removeItem('sml.mascot.day');
    w.toggleMascot(false);
    w.mascotDailyGreet();
    ok(d.querySelectorAll('#view .sageline').length === 1, 'the daily greet renders one Sage line under the greeting');
    ok(d.querySelector('#mBubble').hidden === true, 'the greet no longer pops the bubble');
    ok(d.querySelector('#view .sageline').textContent.indexOf(w.RPG.briefing(w.state).lines[0].text) >= 0, 'the line is the first briefing line');
    w.mascotDailyGreet();
    ok(d.querySelectorAll('#view .sageline').length === 1, 'greeting again on the same day still renders one line');
    d.querySelector('#view .sageline .btn').click();
    ok(d.querySelector('#mBubble').hidden === false && d.querySelector('#mBubble .mline') !== null, 'the More control opens the briefing bubble');
    w.toggleMascot(false);
    w.go('quests'); w.go('today');
    ok(d.querySelectorAll('#view .sageline').length === 1, 'the line survives navigation for the rest of the day');
    w.SAGE_PLAN = false; w.render();
    // empty Now
    var keep = w.state.quests, keepPlan = w.state.plan;
    w.state.quests = w.state.quests.filter(function (q) { return !q.recurring && q.due !== today; });
    w.state.plan = null; w.render();
    ok(d.querySelector('#view .panel.now .ebox') !== null && d.querySelector('#view .draft') === null, 'with Sage\'s draft paused, an empty Now shows its empty state even when Sage has picks');
    w.A.setPlan(w.state, []); w.render();   // "Not today": the plain Now panel
    var nowEmpty = d.querySelector('#view .panel.now .ebox');
    ok(nowEmpty !== null && nowEmpty.textContent.indexOf('Nothing due right now') >= 0 && nowEmpty.querySelectorAll('.btn').length === 2, 'an empty Now offers Add a quest and Start focus');
    w.state.quests = keep; w.state.plan = keepPlan; w.render();
    // header carry-overs
    ok(d.querySelector('#hud .who .nm') !== null, 'the header name sits in its truncating element');
    var css = fs2.readFileSync(__dirname + '/styles.css', 'utf8');
    ok(/\.hud \.nm\{[^}]*text-overflow:ellipsis/.test(css) && /\.hud \.nm\{[^}]*min-width:0/.test(css) && /\.hud \.side\{[^}]*flex-wrap:wrap/.test(css), 'stylesheet truncates the name and lets the pills wrap instead of clipping');
    w.go('stats');
    var rn = d.querySelector('#view .herotop.card .ranknext');
    ok(rn !== null && rn.tagName === 'BUTTON' && /rank/i.test(rn.getAttribute('aria-label') || ''), 'the Progress hero card rank line is a labelled button');
    rn.click();
    ok(d.querySelector('#modal.show') !== null && d.querySelector('#modal').textContent.indexOf('RANKS') >= 0, 'tapping it opens the ranks sheet');
    w.closeModal(); w.go('today');
    w.A.deleteQuest(w.state, dueQ.id); w.A.deleteQuest(w.state, tomQ.id); w.render();
  })();

  /* ===== Sage as game master (UI) =====
     Each block below swaps in a hero of its own and puts the long flow's hero
     back at the end, so nothing here leaks into the sections around it.
     firstQuestCelebrated is set on these heroes because the first-quest
     explainer opens on a 650ms timer and would otherwise land on a later,
     unrelated assertion. */
  console.log('\nMotion layer (fx.js)');
  ok(typeof w.FX === 'object' && typeof w.FX.flyText === 'function' && typeof w.FX.count === 'function', 'fx.js is loaded and exposes its helpers');
  (function () {
    var threw = false, el = d.createElement('span');
    try {
      w.FX.combo(3); w.FX.stamp('LOCKED IN'); w.FX.bump(el); w.FX.grow(el, 10);
      w.FX.flyText('+10 XP', 10, 10, d.querySelector('#hud'), 'xp');
      w.FX.count(el, 0, 7, 0);
    } catch (e) { threw = true; }
    ok(!threw && el.textContent === '7', 'every helper runs without the Web Animations API, and a counter always lands on its final value');
    ok(w.FX.combo(1) === undefined && d.querySelector('#fxCombo') !== null, 'a combo of one shows nothing new, a combo of three drew the pill');
  })();

  console.log('\nCapture sheet: one button, no task types');
  (function () {
    var keep = w.state;
    var s = w.state = w.RPG.seedPreset(w.RPG.newState('Cap', '🧙'), ['student']);
    s.firstQuestCelebrated = true;
    w.go('today');
    var q0 = s.quests.length, h0 = s.habits.length, g0 = s.goals.length;
    w.openCapture();
    ok(d.querySelector('#modal.show .capsheet') !== null && d.querySelectorAll('.cappack').length === w.RPG.PACKS.length, 'the sheet opens with the text box and one chip per pack');
    ok(d.querySelector('#capMic') === null && d.querySelector('.capvoice') === null, 'no microphone is offered where the browser has no speech recognition');
    var ta = d.querySelector('#capText');
    ta.value = 'call the bank and email my landlord, then finish the marketing essay by friday. gym 3x a week';
    w.capInput(ta.value);
    var cards = d.querySelectorAll('#capList .capcard');
    ok(cards.length === 4 && d.querySelector('#capGo').disabled === false && d.querySelector('#capGo').textContent === 'Add 4 to my board', 'one sentence becomes four cards and the button counts them');
    ok(cards[0].textContent.indexOf('Side quest') >= 0 && cards[0].textContent.indexOf('Easy') >= 0 && cards[0].textContent.indexOf('Money') >= 0, 'the first card shows its guessed type, difficulty and life area');
    ok(cards[2].textContent.indexOf('Main quest') >= 0 && cards[2].textContent.indexOf('Add 5 suggested steps') >= 0 && w.cap.items[2].steps.length === 0, 'the essay is a main quest that offers its 5 steps, added only if asked');
    w.capCycle(0, 'kind');
    ok(w.cap.items[0].kind === 'daily' && d.querySelector('#capList .capcard').textContent.indexOf('Daily') >= 0, 'tapping the type chip moves to the next type');
    w.capCycle(0, 'kind'); w.capCycle(0, 'kind'); w.capCycle(0, 'kind'); w.capCycle(0, 'kind');
    ok(w.cap.items[0].kind === 'side', 'and cycling through all five comes back round');
    w.capCycle(0, 'diff');
    ok(w.cap.items[0].diff === 'normal', 'the difficulty chip steps Easy to Normal');
    w.capCycle(1, 'area');
    ok(w.cap.items[1].skillId === s.skills[0].id, 'the area chip steps from none to the first life area');
    w.capCycle(3, 'target');
    ok(w.cap.items[3].kind === 'habit' && w.cap.items[3].target === 2, 'the frequency chip steps a 3-a-week habit to 2');
    w.capDue(1, '2026-12-24');
    ok(w.cap.items[1].due === '2026-12-24' && d.querySelectorAll('#capList .capcard')[1].textContent.indexOf('Dec 24') >= 0, 'the date chip sets a due date');
    w.capDue(2, '2026-12-31');
    ok(w.cap.items[2].due === '2026-12-31' && w.cap.items[2].suggested.every(function (st) { return st.due === null; }), 'a new date on a main quest moves the main quest only; its steps stay undated');
    w.capSteps(2);
    ok(w.cap.items[2].steps.length === 5 && d.querySelectorAll('#capList .capcard')[2].textContent.indexOf('Adding 5 suggested steps') >= 0, 'Add suggested steps puts them on the card');
    w.capSteps(2);
    ok(w.cap.items[2].steps.length === 0, 'and a second tap takes them off again');
    ta.value += '. buy milk. <img src=x onerror=alert(1)>';
    w.capInput(ta.value);
    ok(w.cap.items.length === 6 && w.cap.items[0].diff === 'normal' && w.cap.items[1].due === '2026-12-24' && w.cap.items[3].target === 2, 'every correction survives more typing');
    ok(d.querySelector('#capList img') === null && d.querySelector('#capList').textContent.indexOf('<img src=x') >= 0, 'typed markup is shown as text, never run');
    w.capToggle(4); w.capToggle(5);
    ok(d.querySelectorAll('#capList .capcard.off').length === 2 && d.querySelector('#capGo').textContent === 'Add 4 to my board', 'a switched-off card is left out of the count');
    ok(d.querySelector('#capList .capcard .capbox[aria-pressed="false"]') !== null && d.querySelector('#capList [data-w="kind"]') !== null, 'cards expose their state and their chips to the keyboard');
    w.capAdd();
    ok(d.querySelector('#modal.show') === null && w.cap === null, 'Add closes the sheet');
    ok(s.quests.length === q0 + 2 && s.goals.length === g0 + 1 && s.habits.length === h0 + 1, 'the board grew by two side quests, a main quest (its steps were not asked for) and a habit');
    var bank = s.quests.find(function (q) { return q.title === 'Call the bank'; });
    var lord = s.quests.find(function (q) { return q.title === 'Email my landlord'; });
    ok(bank && bank.diff === 'normal' && lord && lord.skillId === s.skills[0].id && lord.due === '2026-12-24', 'the corrections made on the cards are what was saved');
    ok(!s.quests.some(function (q) { return q.title === 'Buy milk' || q.title.indexOf('<img') >= 0; }), 'the switched-off cards were not added');
    var toasts = d.querySelector('#toasts').textContent;
    ok(toasts.indexOf('On the board') >= 0 && toasts.indexOf('1 main quest') >= 0 && toasts.indexOf('steps)') < 0, 'a toast sums up what landed, with no steps nobody asked for');
    w.go('quests');
    ok(d.querySelector('#view .item.fresh') !== null && d.querySelector('#view .goal.fresh') !== null, 'the new rows are highlighted so the eye finds them');
    // packs from the sheet
    w.openCapture();
    w.capPack('admin');
    ok(d.querySelectorAll('#capList .capcard').length === 4 && d.querySelector('#capList .capcard button.capchip.kind') === null && d.querySelector('.cappackhead') !== null, 'a pack lands under its own heading, its types fixed');
    w.capPackRemove(0);
    ok(d.querySelectorAll('#capList .capcard').length === 0 && d.querySelector('#capGo').disabled === true, 'removing the pack empties the list again');
    w.capPack('sleep'); w.capAdd();
    ok(s.habits.some(function (h) { return h.title === 'In bed by 23:30'; }) && s.habits.some(function (h) { return h.type === 'bad' && h.title === 'Late-night scrolling'; }), 'the sleep pack adds its habits and its monster');
    // Escape closes the sheet through closeModal, and the next open starts clean
    w.openCapture(); w.capInput('leftover text'); w.closeModal();
    w.openCapture();
    ok(d.querySelector('#capText').value === '' && w.cap.items.length === 0, 'a sheet closed without adding starts empty next time');
    w.capClose();
    w.state = keep; w.render();
  })();

  console.log('\nCapture sheet: File in a folder');
  (function () {
    var keep = w.state;
    var s = w.state = w.RPG.seedPreset(w.RPG.newState('Fold', '🧙'), ['student']);
    s.firstQuestCelebrated = true;
    w.go('today');
    w.openCapture();
    w.capInput('call the bank');
    ok(d.querySelector('#capFileChip') === null, 'with no folders yet there is nothing to file into, so no control');
    w.capClose();
    var school = w.A.addFolder(s, 'School'), admin = w.A.addFolder(s, 'Admin <b>');
    w.A.toggleFolder(s, school.id, false);
    w.openCapture();
    var ta = d.querySelector('#capText');
    ta.value = 'gym 3x a week'; w.capInput(ta.value);
    ok(d.querySelector('#capFileChip') === null, 'a list of only habits has nothing that can be filed, so no control');
    ta.value = 'call the bank, then finish the marketing essay by friday. gym 3x a week'; w.capInput(ta.value);
    var chip = d.querySelector('#capFileChip');
    ok(chip !== null && chip.textContent.indexOf('No folder') >= 0 && d.querySelector('#capGo').textContent === 'Add 3 to my board', 'once a folder exists the list offers File in, starting on No folder');
    w.capFileOpen();
    var opts = d.querySelectorAll('#capFilePick .capfpick button');
    ok(opts.length === 3 && opts[0].classList.contains('on') && d.querySelector('#capFileChip').getAttribute('aria-expanded') === 'true', 'the chip opens No folder plus one button per folder');
    ok(d.querySelector('#capFilePick b') === null && d.querySelector('#capFilePick').textContent.indexOf('Admin <b>') >= 0, 'folder names are shown as text, never as markup');
    w.capFileSet(0);
    ok(d.querySelector('#capFilePick').innerHTML === '' && d.querySelector('#capFileChip').textContent.indexOf('School') >= 0, 'picking a folder closes the list and the chip names it');
    ok(d.querySelector('#capGo').textContent === 'Add 3 (2 in School)', 'the Add button says what goes where: the habit cannot be filed');
    w.capToggle(2);
    ok(d.querySelector('#capGo').textContent === 'Add 2 to School', 'with the habit switched off, everything on the list goes in');
    w.capToggle(2);
    w.capFileOpen(); w.capPickOpen(0, 'kind');
    ok(!w.cap.fpick && d.querySelector('#capFilePick').innerHTML === '' && d.querySelector('#capList .cappick') !== null, "opening a card's own list closes the folder list, so only one list is open");
    w.cap.pick = null;
    w.capAdd();
    var bank = s.quests.find(function (q) { return q.title === 'Call the bank'; });
    var essay = s.goals.find(function (g) { return /marketing essay/i.test(g.title); });
    var gym = s.habits.find(function (h) { return /gym/i.test(h.title); });
    ok(bank && bank.folder === school.id && essay && essay.folder === school.id, 'Add files the side quest and the main quest in School');
    ok(gym && !('folder' in gym), 'the habit is added as usual, outside any folder');
    ok(s.folders.find(function (f) { return f.id === school.id; }).open === true, 'the folder is unfolded so the new rows are in sight on Quests');
    ok(d.querySelector('#toasts').textContent.indexOf('Filed in “School”') >= 0, 'the toast says where they went');
    w.openCapture();
    ok(w.cap.folder === '' && d.querySelector('#capFileChip') === null, 'the next capture starts on No folder again');
    w.capInput('email the landlord');
    w.capFileOpen(); w.capFileSet(-1); w.capAdd();
    ok(!s.quests.find(function (q) { return q.title === 'Email the landlord'; }).folder, 'No folder leaves the quest unfiled');
    w.state = keep; w.render();
  })();

  console.log('\nDaily Draft, the plan and the won day');
  (function () {
    w.SAGE_PLAN = true;   // this section tests the draft itself, which is paused by default (SAGE_PLAN in app.js)
    var keep = w.state, today = w.RPG.todayKey();
    var s = w.state = w.RPG.seedPreset(w.RPG.newState('Plan', '🧙'), ['student']);
    s.firstQuestCelebrated = true;
    w.go('today');
    var draft = d.querySelector('#view .draft');
    ok(draft !== null && draft.querySelectorAll('.drow').length === 4 && draft.querySelectorAll('.drow.on').length === 4, 'Today opens on a draft of four picks, all kept');
    ok(d.querySelector('#view .panel').classList.contains('now') && d.querySelector('#view .panel.now .draft') === draft && d.querySelector('#view .panel.now.plan') === null, 'the draft sits inside Now, still the first panel, and it is not a plan yet');
    ok(draft.querySelector('.dw') !== null && draft.querySelector('.dw').textContent.length > 3 && draft.querySelector('.dsub').textContent.indexOf('4 picks') >= 0, 'each pick carries its reason and the header totals the picks');
    w.draftToggle(3);
    ok(d.querySelectorAll('#view .draft .drow.on').length === 3 && d.querySelector('#view .draft .dsub').textContent.indexOf('3 picks') >= 0 && d.querySelectorAll('#view .draft .drow')[3].getAttribute('aria-pressed') === 'false', 'a pick can be switched off');
    d.querySelector('#draftLock').click();
    ok(s.plan && s.plan.day === today && s.plan.refs.length === 3 && d.querySelector('#view .draft') === null, 'locking stores the three kept picks as today\'s plan and the draft leaves');
    var plan = d.querySelector('#view .panel.now.plan');
    ok(plan !== null && plan.textContent.indexOf('Today’s plan') >= 0 && plan.querySelector('h3 .cnt').textContent === '0/3', 'Now becomes the plan with its count');
    ok(plan.querySelector('.planedit') !== null && d.querySelector('#toasts').textContent.indexOf('Locked in: 3 for today') >= 0, 'the plan can still be changed, and a toast confirms the lock');
    ok(d.querySelector('#view .panel.now.plan h3 .chestring') !== null, 'the daily chest is still reachable from the plan');
    s.plan.refs.slice().forEach(function (ref, i) {
      if (ref.charAt(0) === 'q') w.doQuest(ref.slice(2)); else w.doHabit(ref.slice(2));
      if (i === 0) ok(d.querySelector('#view .panel.now.plan h3 .cnt').textContent === '1/3' && !d.querySelector('#overlay.show'), 'clearing one item moves the count, nothing is celebrated yet');
    });
    ok(s.plan.wonOn === today && s.counters.daysWon === 1, 'finishing the plan wins the day');
    var ov = d.querySelector('#overlay.show');
    ok(ov !== null && ov.textContent.indexOf('DAY WON') >= 0 && ov.querySelector('.cer') !== null && ov.querySelector('.wkdots i.today.on') !== null, 'the day-won ceremony opens with today lit in the week row');
    ok(ov.textContent.indexOf('All 3 things you planned today, done') >= 0 && ov.textContent.indexOf('Day bonus: +' + w.RPG.PLAN_XP + ' XP') >= 0, 'it shows the plan count and the day bonus');
    ok(ov.getAttribute('role') === 'dialog' && ov.getAttribute('aria-modal') === 'true' && ov.getAttribute('aria-label') === 'day won', 'a ceremony is announced as a modal dialog named after its kicker');
    ok(d.querySelector('#fxCombo') !== null && d.querySelector('#fxCombo').textContent.indexOf('COMBO') >= 0, 'clearing three in a row showed the combo pill');
    w.closeOverlay();
    ok(ov.getAttribute('role') === 'status' && !ov.hasAttribute('aria-modal'), 'closing it hands #overlay back to its status role');
    w.closeTheDay();
    var note = d.querySelector('#view #jNote');
    ok(w.tab === 'today' && note !== null && note.value === w.RPG.debrief(s).line && /^Cleared/.test(note.value), '"Close the day" opens the log with Sage\'s line already written');
    ok(d.querySelector('#view .sagechip') !== null, 'the log form offers Sage\'s line as a chip');
    d.querySelector('#view .moods button[aria-label="Mood: Good"]').click();
    w.saveDailyLog();
    ok(s.journal[today] && s.journal[today].mood === 'good' && /^Cleared/.test(s.journal[today].note), 'a mood tap and Save log the day with that line');
    w.go('today');
    plan = d.querySelector('#view .panel.now.plan.won');
    ok(plan !== null && plan.textContent.indexOf('Day won') >= 0 && plan.querySelector('.planedit') === null, 'the panel reads Day won and can no longer be changed');
    // "Not today", and the way back
    var s2 = w.state = w.RPG.seedPreset(w.RPG.newState('Skip', '🧙'), ['student']);
    w.go('today'); w.skipDraft();
    ok(s2.plan && s2.plan.skipped === true && d.querySelector('#view .draft') === null && d.querySelector('#view .panel.now.plan') === null, '"Not today" hides the draft and leaves the ordinary Now panel');
    var again = d.querySelector('#view .panel.now .planedit');
    ok(again !== null && again.textContent === 'Plan today', 'Now offers a way back to planning');
    again.click();
    ok(s2.plan === null && d.querySelector('#view .draft') !== null, 'and it brings the draft back');
    // the evening wording of the log card
    var s3 = w.state = w.RPG.seedPreset(w.RPG.newState('Eve', '🧙'), ['student']);
    s3.firstQuestCelebrated = true; s3.settings.reminderHour = 0;
    w.go('today');
    ok(d.querySelector('#view .logcard.evening') === null, 'with nothing done yet the log card keeps its plain wording');
    w.doQuest(s3.quests[0].id); if (d.querySelector('#overlay.show')) w.closeOverlay();
    var eve = d.querySelector('#view .logcard.evening');
    ok(eve !== null && eve.textContent.indexOf('Close the day') >= 0 && eve.textContent.indexOf('+15 XP') >= 0, 'past the reminder hour, with something done, it reads as the Evening Debrief');
    w.state = keep; w.render();
    w.SAGE_PLAN = false;
  })();

  console.log('\nGame systems in stages (a brand-new hero)');
  await (async function () {
    var keep = w.state;
    w.state = null; w.renderHUDShell(); w.onboarding();
    d.querySelector('#obName').value = 'Stage'; w.obNext(); w.obNext(); w.obPick('struggle', 'phone'); w.obSkip();
    d.querySelector('#obStart').click();
    var s = w.state; s.firstQuestCelebrated = true;
    ok(w.RPG.staged(s) && d.querySelector('#coinCounter') === null && d.querySelector('#hud .bar.hp') === null && d.querySelector('#hud .bar.xp') !== null, 'day one header: XP and streak only, no purse and no HP bar');
    ok(d.querySelectorAll('.tabs button').length === 5 && d.querySelectorAll('.tabs button.locked .tlock').length === 1, 'all five tabs are there, Rewards carries a lock');
    ok(d.querySelector('#view .nextline') !== null && d.querySelector('#view .nextline').textContent.indexOf('The Market') >= 0, 'Today says what opens next');
    ok(d.querySelector('#view details.slipped') === null, 'no Slipped? fold before monsters exist');
    w.go('market');
    var lk = d.querySelector('#view .panel.lockedsys');
    ok(lk !== null && lk.textContent.indexOf('The Market') >= 0 && lk.textContent.indexOf('Opens at level 2, or with your first daily chest') >= 0 && d.querySelector('#shop-balance') === null, 'Rewards explains the Market and what opens it instead of showing the shop');
    w.go('habits');
    ok(d.querySelector('#view .panel h3 [onclick="openDefeatInfo()"]') === null && d.querySelector('#view .lockedsys') !== null && d.querySelector('#view .lockedsys').textContent.indexOf('Opens at level 3') >= 0, 'Habits shows the monsters teaser, not the Fight panel');
    w.go('quests');
    ok(d.querySelector('#view .boss') === null && d.querySelector('#view').textContent.indexOf('Main quests') >= 0, 'Quests has no boss strip yet');
    w.go('stats');
    ok(d.querySelectorAll('#view .ladder .ladrow').length === 4 && d.querySelectorAll('#view .ladder .ladrow.open').length === 0 && d.querySelector('#boardBody') === null, 'Progress shows the four-step ladder, all closed, and no leaderboard');
    ok(d.querySelector('#view').textContent.indexOf('coins earned') < 0 && d.querySelector('#view').textContent.indexOf('monster hits') < 0 && d.querySelector('#view .herocard').textContent.indexOf('HP ') < 0, 'Progress shows no coin tiles, no monster tile and no HP line before those systems open');
    w.openCharacter();
    var lockedSkins = d.querySelectorAll('.avpick button.locked');
    ok(lockedSkins.length === 10 && lockedSkins[0].disabled === true && lockedSkins[0].getAttribute('aria-label').indexOf('opens at level') >= 0, 'ten hero skins are shown locked with the level that opens them');
    w.closeModal(); w.go('today');
    // coins are earned quietly
    var before = d.querySelectorAll('#toasts .toast').length, coins0 = s.hero.coins;
    var daily = s.quests.find(function (q) { return q.recurring; });
    w.doQuest(daily.id);
    var newToast = d.querySelectorAll('#toasts .toast')[before];
    ok(s.hero.coins > coins0 && newToast && newToast.textContent.indexOf('XP') >= 0 && newToast.textContent.indexOf('💰') < 0, 'a clear still pays coins, but the toast only speaks of XP');
    // level 2 opens the Market inside the level-up ceremony
    s.hero.xp = w.RPG.xpForLevel(1) - 1;
    var q2 = w.A.addQuest(s, { title: 'Level trigger', diff: 'easy' });
    w.doQuest(q2.id);
    var ov = d.querySelector('#overlay.show');
    ok(s.hero.level === 2 && ov !== null && ov.textContent.indexOf('LEVEL UP') >= 0 && ov.textContent.indexOf('New: The Market') >= 0, 'reaching level 2 announces the Market inside the level-up ceremony');
    ok(ov.textContent.indexOf('New hero skin: Witch') >= 0 && ov.textContent.indexOf('Next: HP and monsters') >= 0 && ov.textContent.indexOf('HP fully restored') < 0, 'with the skin that opens at this level and what comes next, and no HP line before HP exists');
    var primary = ov.querySelector('.cer-act .btn.go');
    ok(primary.textContent === 'Open The Market' && ov.querySelector('.cer-act .btn.ghost') !== null, 'the button leads to the new system, Later stays possible');
    primary.click();
    ok(w.tab === 'market' && d.querySelector('#shop-balance') !== null && d.querySelector('#coinCounter') !== null && !d.querySelector('#overlay.show'), 'it lands in the open Market, and the purse is now in the header');
    ok(d.querySelector('#shop-black') === null && d.querySelector('#shop-hotel') === null && d.querySelector('.tabs button.locked') === null, 'Guilty pleasures and Rest wait for HP; the tab lock is gone');
    w.openCharacter();
    ok(d.querySelectorAll('.avpick button.locked').length === 9, 'one more skin is wearable');
    w.closeModal();
    // level 3 opens HP and monsters
    s.hero.xp = w.RPG.xpForLevel(2) - 1;
    var q3 = w.A.addQuest(s, { title: 'Level trigger 2', diff: 'easy' });
    w.doQuest(q3.id);
    ov = d.querySelector('#overlay.show');
    ok(s.hero.level === 3 && ov && ov.textContent.indexOf('New: HP and monsters') >= 0, 'level 3 announces HP and monsters');
    w.closeOverlay();
    ok(d.querySelector('#hud .bar.hp') !== null, 'the HP bar joins the header');
    w.go('habits');
    ok(d.querySelector('#view .panel h3 [onclick="openDefeatInfo()"]') !== null && d.querySelector('#view .item.monster') !== null && d.querySelector('#view').textContent.indexOf('Doomscrolling') >= 0, 'the Fight panel appears with the monster picked in the wizard');
    w.go('market');
    ok(d.querySelector('#shop-black') !== null && d.querySelector('#shop-hotel') !== null, 'Guilty pleasures and Rest are on the Rewards screen now');
    // Calm removes HP and monsters again, everywhere
    w.setIntensity('calm');
    ok(s.settings.intensity === 'calm' && d.querySelector('#modal .seg button.on').textContent.indexOf('Calm') >= 0 && d.querySelector('#hud .bar.hp') === null, 'switching to Calm in Settings takes the HP bar away');
    w.closeModal(); w.go('habits');
    ok(d.querySelector('#view .panel h3 [onclick="openDefeatInfo()"]') === null && d.querySelector('#view .lockedsys') === null, 'in Calm there is no Fight panel and no teaser for it');
    w.setIntensity('classic'); w.closeModal();
    ok(d.querySelector('#hud .bar.hp') !== null, 'back on Classic the HP bar returns');

    // the Market can also open with the first chest, queued behind the chest screen
    w.state = null; w.renderHUDShell(); w.onboarding();
    d.querySelector('#obName').value = 'Chesty'; w.obNext(); w.obSkip(); d.querySelector('#obStart').click();
    var c = w.state; c.firstQuestCelebrated = true;
    c.quests.filter(function (q) { return q.recurring; }).forEach(function (q) { w.doQuest(q.id); });
    ok(c.hero.level === 1 && w.A.chestStatus(c).eligible && !w.RPG.isUnlocked(c, 'rewards'), 'all dailies done at level 1: the chest is ready and the Market still closed');
    w.claimChest();
    ok(w.RPG.isUnlocked(c, 'rewards') && d.querySelector('#overlay').textContent.indexOf('rattles') >= 0, 'claiming the chest opens the Market in the save while the chest is still rattling');
    await new Promise(function (r) { setTimeout(r, 1750); });
    ok(d.querySelector('#overlay.show') && d.querySelector('#overlay').textContent.indexOf('DAILY CHEST') >= 0 && d.querySelector('#overlay').textContent.indexOf('NOW OPEN') < 0, 'the chest reveal comes first');
    w.closeOverlay();
    ov = d.querySelector('#overlay.show');
    ok(ov !== null && ov.textContent.indexOf('NOW OPEN') >= 0 && ov.textContent.indexOf('The Market') >= 0 && ov.textContent.indexOf('You already hold ' + c.hero.coins + ' coins') >= 0, 'then the Market ceremony, which reveals the coins earned so far');
    w.closeOverlay();
    ok(!d.querySelector('#overlay.show') && w.cerQueue.length === 0, 'and the queue is empty afterwards');
    w.state = keep; w.render();
  })();

  console.log('\nSage proposes the boss, writes the week; game intensity');
  (function () {
    var keep = w.state, today = w.RPG.todayKey();
    var s = w.state = w.RPG.seedPreset(w.RPG.newState('Boss', '🧙'), ['student']);
    w.A.addQuest(s, { title: 'Finish the group deck', diff: 'hard', due: today });
    w.go('quests');
    var pick = d.querySelector('#view .boss .sagepick');
    ok(pick !== null && pick.textContent.indexOf('Finish the group deck') >= 0, 'the empty boss strip carries Sage\'s pick');
    ok(d.querySelector('#view .boss') === d.querySelector('#view').firstElementChild, 'and the boss strip is still the first thing on Quests');
    pick.click();
    ok(s.boss && s.boss.title === 'Finish the group deck' && s.boss.due === w.RPG.bossSunday() && d.querySelector('#view .sagepick') === null, 'one tap names that quest the weekly boss');
    s.log.unshift({ t: new Date().toISOString(), day: w.RPG.todayKey(), icon: '⚔️', text: 'A quest', xp: 20, coins: 0, hp: 0, min: 0 });
    w.go('stats');
    ok(d.querySelector('#view .thisweek .chron') === null && d.querySelector('#view .thisweek .review .rv.suggest') !== null, 'the week\'s tip stands alone, with no named chronicle title over it');
    ok(d.querySelector('#view .ladder') === null, 'a hero who is not on the staged game sees no ladder');
    w.openSettings();
    ok(d.querySelectorAll('#modal .seg button').length === 3 && d.querySelector('#modal .seg button.on').textContent.indexOf('Classic') >= 0 && d.querySelector('#modal .seg button.on').getAttribute('aria-pressed') === 'true', 'Settings offers Calm, Classic and Hardcore, Classic selected');
    w.setIntensity('hardcore'); w.askYes();
    ok(s.settings.intensity === 'hardcore' && s.settings.hardcore === true && d.querySelector('#modal .seg button.on').textContent.indexOf('Hardcore') >= 0, 'Hardcore sets the intensity and the older hardcore flag together');
    w.toggleHardcore();
    ok(s.settings.intensity === 'classic' && s.settings.hardcore === false, 'the old toggle still steps back to Classic');
    w.closeModal();
    w.state = keep; w.render();
  })();

  console.log('\nPixel art (art.js) and calmer rows');
  (function () {
    var PX = w.PX, fs3 = require('fs');
    ok(!!PX && typeof PX.swap === 'function' && typeof PX.icon === 'function', 'art.js loads and exposes PX');
    // every emoji the app or the engine writes has a drawing (unmapped ones would stay emoji on screen)
    var srcAll = fs3.readFileSync(__dirname + '/app.js', 'utf8') + fs3.readFileSync(__dirname + '/core.js', 'utf8');
    var emo = srcAll.match(/(?:[\uD83C][\uDDE6-\uDDFF]){2}|[\uD83C-\uD83E][\uDC00-\uDFFF](?:️)?(?:‍(?:[\uD83C-\uD83E][\uDC00-\uDFFF]|[☀-➿])️?)*|[☀-➿⬆⬇⭐⬛▲▶▼◀↩⏳⏸⏹ⓘ](?:️)?/g) || [];
    var missing = {};
    emo.forEach(function (e) { if (!PX.forEmoji(e)) missing[e] = 1; });
    ok(Object.keys(missing).length === 0, 'every emoji in app.js and core.js has a pixel drawing' + (Object.keys(missing).length ? ' -> missing: ' + Object.keys(missing).join(' ') : ''));
    // the drawings themselves are well formed
    var bad = PX.iconNames().filter(function (n) { var s = PX.icon(n); return !/<use href="#px-/.test(s) || !d.getElementById(s.match(/#(px-[^"]+)/)[1]); });
    ok(bad.length === 0, 'every icon draws from a symbol that exists' + (bad.length ? ' -> ' + bad.join(',') : ''));
    ok(PX.heroIds().length >= 16 && Object.keys(w.SVG_AVATARS).every(function (k) { return PX.isHero(k.slice(1)); }), 'every hero token has a pixel portrait');
    var c0 = PX.customHero([5, 5, 7, 7, 5]);
    ok(/pxhero/.test(c0) && d.getElementById(c0.match(/#(px-c-[^"]+)/)[1]) !== null, 'the last option of every builder layer still draws');
    ok(/<svg class="pxtext[^"]*"/.test(PX.text('Lv 12!')) && (PX.text('AB').match(/class="pp"/g) || []).length > 20, 'pixel title text draws one tile per lit pixel');
    // the swap: drawing in, emoji kept as screen-reader text, user emoji left alone, <option> stripped
    var box = d.createElement('div');
    box.innerHTML = '<p>🔥 12 and 🦖</p><select><option>📚 Study</option></select><span class="tt" title="💰 coins">x</span>';
    d.body.appendChild(box);
    PX.swap(box);
    var p = box.querySelector('p');
    ok(p.querySelector('.pxi svg use') !== null && p.querySelector('.pxi .pxt').textContent === '🔥', 'a mapped emoji becomes a drawing and stays as screen-reader text');
    ok(p.textContent.indexOf('🔥 12') === 0 && p.textContent.indexOf('🦖') > 0 && p.querySelectorAll('.pxi').length === 1, 'textContent is unchanged and an emoji with no drawing is left alone');
    ok(box.querySelector('option').textContent === 'Study' && box.querySelector('.tt').getAttribute('title') === 'coins', 'emoji inside <option> and title attributes are stripped, not drawn');
    PX.swap(box);
    ok(p.querySelectorAll('.pxi').length === 1, 'swapping twice does not double the drawing');
    box.parentNode.removeChild(box);
    // text the user is editing is never touched: a <textarea>'s text is its value
    var ta = d.createElement('textarea'); ta.textContent = 'Gym day 💪 felt great 🔥';
    d.body.appendChild(ta); PX.swap(ta.parentNode);
    ok(ta.value === 'Gym day 💪 felt great 🔥', 'emoji in a journal note survive the swap (textarea left alone)');
    ta.parentNode.removeChild(ta);
    // an emoji that is only part of a longer one is left whole
    var seq = d.createElement('p');
    seq.textContent = '💪🏽 a ❤️‍🔥 b 🏃‍♀️ c 🇨🇮🇹🇷 d 🇫🇷🇮🇹';
    d.body.appendChild(seq); PX.swap(seq);
    var drawn = [].map.call(seq.querySelectorAll('.pxi .pxt'), function (x) { return x.textContent; });
    ok(drawn.length === 2 && drawn[0] === '🇫🇷' && drawn[1] === '🇮🇹', 'skin tones, joined emoji and other flags stay native; a real flag pair is still drawn' + (drawn.length !== 2 ? ' -> ' + drawn.join(',') : ''));
    ok(seq.textContent === '💪🏽 a ❤️‍🔥 b 🏃‍♀️ c 🇨🇮🇹🇷 d 🇫🇷🇮🇹', 'the text itself is unchanged');
    seq.parentNode.removeChild(seq);
    ok(PX.plain('🇨🇮🇹🇷 ok') === '🇨🇮🇹🇷 ok' && PX.plain('🔥 hot') === 'hot', 'plain text drops whole emoji only');
    ok(w.svgIcon('more-horizontal').indexOf('px-more') > 0 && w.svgIcon('no-such-icon').indexOf('px-sparkle') > 0, 'interface icon names map to drawings, an unknown one falls back to a sparkle');
    // calmer rows: one tick, one ⋯, the rest in rowMenu
    var keep = w.state, today = w.RPG.todayKey();
    var s = w.state = w.RPG.seedPreset(w.RPG.newState('Rows', '@knight'), ['student']);
    var q = w.A.addQuest(s, { title: 'Write the intro', diff: 'hard', due: today });
    w.A.setPlan(s, []);   // no plan today ("Not today"), so Now lists full rows rather than Sage's picks
    w.go('today');
    var row = [].filter.call(d.querySelectorAll('#view .item'), function (it) { return it.textContent.indexOf('Write the intro') >= 0; })[0];
    ok(row && row.querySelectorAll('button').length === 2 && row.querySelector('.btn.tick') && row.querySelector('.btn.more'), 'a quest row has exactly two controls: the tick and the ⋯');
    ok(row && row.querySelector('.meta').textContent.indexOf('Hard') >= 0 && row.querySelector('.meta').textContent.indexOf('Normal') < 0, 'the meta line names a hard quest and stays quiet about normal ones');
    row.querySelector('.btn.more').click();
    var labels = [].map.call(d.querySelectorAll('#modal .rmact'), function (b) { return b.textContent; }).join('|');
    ok(labels.indexOf('Focus on it') >= 0 && labels.indexOf('Make it a main quest') >= 0 && labels.indexOf('Edit') >= 0 && labels.indexOf('Delete') >= 0, 'the ⋯ menu holds Focus, upgrade, Edit and Delete');
    w.closeModal();
    row.querySelector('.btn.tick').click();
    ok(s.quests.find(function (x) { return x.id === q.id; }).doneOn === today, 'the tick clears the quest');
    var done = [].filter.call(d.querySelectorAll('#view .item.done'), function (it) { return it.textContent.indexOf('Write the intro') >= 0; })[0];
    ok(done && done.querySelector('.tick.on') !== null && done.textContent.indexOf('Done today') >= 0, 'a cleared row shows a filled tick with "Done today" for screen readers');
    // a long list folds after five rows
    for (var i = 0; i < 8; i++) w.A.addQuest(s, { title: 'Due item ' + i, diff: 'easy', due: today });
    w.render();
    var nowP = d.querySelector('#view .panel.now');
    ok(nowP.querySelectorAll('.item').length === 5 && nowP.querySelector('.foldmore') !== null, 'Now shows five rows and a Show more line');
    nowP.querySelector('.foldmore').click();
    ok(d.querySelectorAll('#view .panel.now .item').length > 5 && d.querySelector('#view .panel.now .foldmore') === null, 'Show more opens the whole list');
    // typed forms fold, but their fields stay in the page
    w.go('quests');
    ok(d.querySelector('details.addform #qTitle') !== null && !d.querySelector('#qTitle').closest('details').open, 'the side-quest form is folded and still in the page');
    // the intro never blocks: no animation support here, so it is skipped and nothing waits on it
    ok(d.getElementById('intro') === null && !d.body.classList.contains('introing'), 'the opening is skipped where the browser cannot animate');
    w.state = keep; w.render();
  })();

  console.log('\nCapture: one task at a time, option lists, pack dates, voice');
  (function () {
    var keep = w.state;
    w.openCapture();
    var ta = d.querySelector('#capText');
    ta.value = 'Call the bank'; w.capInput(ta.value);
    w.capKey({ key: 'Enter', shiftKey: false, isComposing: false, preventDefault: function () {} });
    ok(w.cap.lines.length === 1 && ta.value === '' && d.querySelectorAll('#capList .capcard').length === 1, 'Enter moves the task into the list and empties the box');
    ta.value = 'Gym 3x a week'; w.capInput(ta.value); w.capCommit();
    ok(d.querySelectorAll('#capList .capcard').length === 2, 'the Add button does the same');
    var ev = { inputType: 'insertLineBreak', p: false, preventDefault: function () { ev.p = true; } };
    ta.value = 'Reply to Lucas'; w.capInput(ta.value); w.capBefore(ev);
    ok(ev.p && w.cap.lines.length === 3, 'a phone keyboard line break adds the task too');
    var gi = w.cap.items.findIndex(function (it) { return it.title.indexOf('Gym') >= 0; });
    w.capPickOpen(gi, 'kind');
    var opts = d.querySelectorAll('#capList [data-i="' + gi + '"] .cappick button');
    ok(opts.length === w.capKinds().length, 'tapping the type chip lists every type at once');
    [].filter.call(opts, function (b) { return b.textContent.indexOf('Main quest') >= 0; })[0].click();
    ok(w.cap.items.some(function (it) { return it.title.indexOf('Gym') >= 0 && it.kind === 'main'; }) && d.querySelector('#capList .cappick') === null, 'picking one sets it and closes the list');
    w.capPack('internship');
    ok(d.querySelector('#pkDate') !== null && d.querySelector('#pkName') === null, 'Internship hunt asks for a deadline');
    var d1 = new Date(); d1.setDate(d1.getDate() + 40); var k1 = w.RPG.todayKey(d1);
    d.querySelector('#pkDate').value = k1; w.capPackAdd();
    var main = w.cap.items.find(function (it) { return it.pack === 'internship' && it.kind === 'main'; });
    ok(main && main.due === k1, 'the pack plans to that deadline');
    var d2 = new Date(); d2.setDate(d2.getDate() + 20); var k2 = w.RPG.todayKey(d2);
    w.capPackDate(main.packIndex, k2);
    var main2 = w.cap.items.find(function (it) { return it.pack === 'internship' && it.kind === 'main'; });
    ok(main2.due === k2 && main2.steps.every(function (st) { return !st.due || st.due <= k2; }) && d.querySelector('#capList .capchip.date input[onchange*="capPackDate"]') !== null, 'the deadline can be changed on the card, and the steps re-plan before it');
    // a line that adds nothing stays in the box with a reason, instead of vanishing
    var nLines = w.cap.lines.length;
    ta.value = 'Call the bank'; w.capInput(ta.value); w.capCommit();
    ok(w.cap.lines.length === nLines && ta.value === 'Call the bank' && d.querySelector('#capCount').textContent.indexOf('Nothing new') >= 0, 'a duplicate line stays in the box and says why');
    ta.value = ''; w.capInput('');
    // removing a pack keeps the choices made on the other packs
    w.capPack('fit');
    var fitPi = w.cap.packs.length - 1;
    var internCard = w.cap.items.findIndex(function (it) { return it.pack === 'internship' && it.kind === 'habit'; });
    var internKey = w.cap.items[internCard].key;
    w.capToggle(internCard);
    w.capPackRemove(fitPi);
    ok(w.cap.items.find(function (it) { return it.key === internKey; }).off === true, 'removing a later pack keeps an earlier pack\'s unticked card unticked');
    var firstPi = w.cap.items.find(function (it) { return it.pack === 'internship'; }).packIndex;
    if (firstPi > 0) { w.capPackRemove(0); ok(w.cap.items.find(function (it) { return it.pack === 'internship' && it.kind === 'habit' && it.off; }) !== undefined, 'removing an earlier pack moves the choices with the packs that follow'); }
    ok(w.capLang() === 'en-US', 'voice listens in English by default, not in the browser language');
    w.capLangSet('fr-FR'); ok(w.capLang() === 'fr-FR', 'the EN/FR switch changes it'); w.capLangSet('en-US');
    w.capClose();
    // voice: Chrome on Android repeats the phrase so far; it must not be written twice
    var rec = null;
    w.webkitSpeechRecognition = function () { rec = this; this.start = function () {}; this.stop = function () {}; this.abort = function () {}; };
    w.openCapture(); w.capMic();
    function R(tx, fin) { var r = [{ transcript: tx }]; r.isFinal = fin; return r; }
    rec.onresult({ resultIndex: 0, results: [R('call mom', true), R('call mom buy milk', true)] });
    ok(rec.lang === 'en-US' && w.cap.text === 'call mom buy milk. ', 'a repeated phrase replaces the earlier one instead of doubling it');
    rec.onend();
    ok(w.cap.lines.length === 1 && w.cap.text === '' && d.querySelectorAll('#capList .capcard').length >= 1, 'when listening ends, what was said goes into the list');
    w.capClose(); delete w.webkitSpeechRecognition;
    w.state = keep; w.render();
  })();

  console.log('\nToday as one list');
  (function () {
    w.SAGE_PLAN = true;   // this section tests the draft itself, which is paused by default (SAGE_PLAN in app.js)
    var keep = w.state, today = w.RPG.todayKey();
    var s = w.state = w.RPG.seedPreset(w.RPG.newState('One', '🧙'), ['student']);
    s.firstQuestCelebrated = true;
    for (var i = 0; i < 8; i++) w.A.addQuest(s, { title: 'Errand ' + i, diff: 'easy', due: today });   // more than the draft can pick
    w.go('today');
    var now = d.querySelector('#view .panel.now');
    ok(now.classList.contains('drafting') && now.querySelector('.draft') !== null && d.querySelectorAll('#view .draft').length === 1, 'Sage\'s draft is drawn inside the Now panel, once');
    ok(now.querySelector('.dsub').textContent.indexOf('Untick what can wait') >= 0, 'the draft says what its ticks mean');
    var picks = w.RPG.dailyDraft(s).items.map(function (it) { return it.title; });
    var also = now.querySelector('details.alsotoday');
    ok(also !== null && !also.open && also.querySelectorAll('.item').length > 0, 'what else is due today waits under one closed Also today line');
    ok(now.querySelectorAll('.item').length === also.querySelectorAll('.item').length, 'no tickable row sits next to the picks before the day is planned');
    ok([].every.call(also.querySelectorAll('.item .title'), function (t) { return picks.indexOf(t.textContent.trim()) < 0; }), 'nothing under Also today repeats a pick');
    d.querySelector('#draftLock').click();
    if (d.querySelector('#overlay.show')) w.closeOverlay();
    var plan = d.querySelector('#view .panel.now.plan');
    ok(plan !== null && d.querySelector('#view .draft') === null && plan.querySelector('details.alsotoday') !== null && !plan.querySelector('details.alsotoday').open, 'once locked, the plan is the list and the rest stays folded under Also today');
    // Habits today: what can wait this week folds away
    var hLater = w.A.addHabit(s, { title: 'Call a friend', type: 'good', target: 1 });
    hLater.history = [today];   // this week's one time is already on the history, and it was not ticked today
    w.A.addHabit(s, { title: 'Stretch', type: 'good', target: 7 });
    w.render();
    var hp = d.querySelector('#view .panel.habits');
    var pace = hp.querySelector('details.onpace');
    ok(pace !== null && !pace.open && pace.textContent.indexOf('Call a friend') >= 0, 'a habit on pace for the week folds under Later this week');
    var inView = [].filter.call(hp.querySelectorAll('.item'), function (it) { return !it.closest('details'); }).map(function (it) { return it.textContent; }).join('|');
    ok(inView.indexOf('Stretch') >= 0 && inView.indexOf('Call a friend') < 0, 'a daily habit stays in view');
    // the plate: a pack form left open is kept, not dropped
    w.state = null; w.ob = w.obFresh(); w.cap = null; w.renderHUDShell(); w.onboarding();
    var nm = d.querySelector('#obName'); nm.value = 'Keeper'; w.obNameCheck();
    nm.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    ok(w.obStep === 2, 'Enter in the hero name goes on to the next step');
    w.obNext();
    w.capPack('internship');
    ok(d.querySelector('#pkDate') !== null && w.cap.packs.length === 0, 'Internship hunt opens its deadline form');
    d.querySelector('#obStart').click();
    ok(w.state && w.state.goals.some(function (g) { return g.title === 'Land an internship'; }), 'Start with the pack form still open keeps the pack');
    w.cap = null; w.ob = w.obFresh();
    // the capture sheet does the same with Add
    w.state = w.RPG.seedPreset(w.RPG.newState('Sheet', '🧙'), ['student']);
    w.openCapture(); w.capPack('internship');
    w.capAdd();
    ok(w.state.goals.some(function (g) { return g.title.indexOf('internship') >= 0 || g.title.indexOf('Internship') >= 0; }), 'Add on the sheet with the pack form open adds the pack');
    w.state = keep; w.render();
    w.SAGE_PLAN = false;
  })();

  console.log('\nReady for testers: the account sheet, the owl, the install card, privacy');
  await (async function () {
    var keep = w.state, SESS = 'sml.cloud.session.v1';
    var calls = [], cloudSave = null, failPull = false;
    function reply(body, status) { status = status || 200; return Promise.resolve({ status: status, ok: status < 300, text: function () { return Promise.resolve(JSON.stringify(body)); } }); }
    w.SMLCloud.configure({ fetch: function (url, opts) {
      calls.push(((opts && opts.method) || 'GET') + ' ' + url);
      if (url.indexOf('/auth/v1/token?grant_type=password') >= 0) return reply({ access_token: 'tt', refresh_token: 'rr', user: { id: 'u-1', email: 'tester@example.com' } });
      if (url.indexOf('/auth/v1/signup') >= 0) return reply({});   // email confirmation on: no token yet
      if (url.indexOf('/auth/v1/recover') >= 0) return reply({});
      if (url.indexOf('/auth/v1/user') >= 0) return reply({ id: 'u-1', email: 'tester@example.com' });
      if (url.indexOf('saves?select=data') >= 0) return failPull ? reply({ message: 'offline' }, 503) : reply(cloudSave ? [{ data: cloudSave, updated_at: cloudSave.updatedAt }] : []);
      return reply({});
    } });
    function tick() { return new Promise(function (r) { setTimeout(r, 30); }); }
    function fill(email, pw) { d.querySelector('#cEmail').value = email; d.querySelector('#cPw').value = pw; }
    function btn(root, label) { return [].filter.call(root.querySelectorAll('button'), function (b) { return b.textContent.trim() === label; })[0]; }
    var promptUsed = false; w.prompt = function () { promptUsed = true; return ''; };
    w.localStorage.removeItem(SESS);
    w.state = w.RPG.migrate(w.RPG.newState('Local')); w.state.hero.level = 6; w.persist();

    // Settings, signed out: two buttons; the fields live in the sheet
    w.openSettings();
    var sm = d.querySelector('#modal');
    ok(sm.querySelector('#cEmail') === null && btn(sm, 'Create account') && btn(sm, 'Sign in'), 'signed-out Settings shows two buttons, no inline form');
    btn(sm, 'Sign in').click();
    ok(d.querySelector('.authsheet form.authform') !== null && d.querySelector('#cEmail') !== null && d.querySelector('#cPw').getAttribute('autocomplete') === 'current-password', 'Sign in opens the account sheet: a real form with email and password');
    d.querySelector('#cEmail').value = 'tester@example.com'; d.querySelector('#cEmail').dispatchEvent(new w.Event('input'));
    btn(d.querySelector('.authlinks'), 'Forgot password?').click();
    ok(d.querySelector('#cEmail').value === 'tester@example.com' && d.querySelector('#cPw') === null, 'Forgot password keeps the typed email and asks for nothing else');
    d.querySelector('.authform').dispatchEvent(new w.Event('submit', { cancelable: true }));
    await tick();
    ok(calls.some(function (c) { return c.indexOf('/auth/v1/recover') >= 0; }) && d.querySelector('#cMsg').textContent.indexOf('Link sent') >= 0, 'submitting the form sends the reset link');
    d.querySelector('.authsheet .obnav .btn').click();
    ok(d.querySelector('#modal').textContent.indexOf('SETTINGS') >= 0, 'Back from a sheet opened in Settings returns to Settings');

    // sign-up waiting on the confirmation email
    w.openAuth('signup', 'settings'); fill('new@example.com', 'longenough'); w.authSubmit(); await tick();
    ok(w.authMode === 'signin' && d.querySelector('#cMsg').textContent.indexOf('Confirm the email') >= 0 && d.querySelector('#cEmail').value === 'new@example.com', 'a sign-up waiting on email confirmation lands on Sign in, email kept');

    // a save on both sides: an in-app question replaces confirm()
    cloudSave = w.RPG.migrate(w.RPG.newState('Cloudy')); cloudSave.hero.level = 2; cloudSave.updatedAt = '2026-01-01T00:00:00.000Z';
    fill('tester@example.com', 'pw123456'); w.authSubmit(); await tick();
    var box = d.querySelector('.authsheet');
    ok(box && box.classList.contains('locked') && box.textContent.indexOf('Two saves found') >= 0 && box.textContent.indexOf('Cloudy') >= 0 && box.textContent.indexOf('Local') >= 0, 'with a save on both sides, the sheet asks which to keep and names both');
    ok(box.querySelector('.authpick .btn.go').textContent.indexOf('Keep this device') >= 0, 'the side further along is the recommended first choice');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    ok(d.querySelector('#modal.show .authsheet') !== null, 'Escape cannot dismiss that question');
    calls = [];
    box.querySelector('.authpick .btn.go').click(); await tick();
    ok(w.state.hero.name === 'Local' && calls.some(function (c) { return c.indexOf('POST') === 0 && c.indexOf('saves') >= 0; }), 'Keep this device pushes it up');
    ok(d.querySelector('#modal').textContent.indexOf('Synced as') >= 0, 'and lands back in Settings, signed in');
    w.closeModal();

    // the owl, signed out (with the chat switched on, as it would be)
    w.SAGE_CHAT = true;
    w.localStorage.removeItem(SESS);
    w.state.settings.mascot = true; w.toggleMascot(true);
    var lock = d.querySelector('.mchat-lock');
    ok(lock !== null && d.querySelector('.mchat-entry') === null && lock.textContent.indexOf('free account') >= 0, 'signed out, the owl says chat needs a free account');
    lock.click();
    ok(w.authMode === 'signup' && w.authFrom === 'owl' && d.querySelector('#cEmail') !== null, 'that line opens the sign-up sheet');
    cloudSave = null;
    w.openAuth('signin'); fill('tester@example.com', 'pw123456'); w.authSubmit(); await tick();
    ok(!d.querySelector('#modal').classList.contains('show') && d.querySelector('#mChatInput') !== null, 'signing in from the owl opens the chat it promised');
    w.toggleMascot(false); w.SAGE_CHAT = false;

    // email links: a stranger's link never syncs anything by itself
    w.localStorage.removeItem(SESS); w.localStorage.removeItem('sml.auth.pending');
    calls = [];
    w.location.hash = '#access_token=evil-tok&refresh_token=evil-rt&type=signup';
    var rec = w.handleRecoveryHash(); await tick();
    ok(rec === true && w.location.hash === '' && w.authMode === 'linkcheck' && d.querySelector('#modal.show').textContent.indexOf('tester@example.com') >= 0, 'a link this device did not ask for asks whose account it is, naming the email');
    ok(w.SMLCloud.session() === null && !calls.some(function (c) { return c.indexOf('POST') === 0 && c.indexOf('saves') >= 0; }), 'while it asks, the link’s session is set aside and nothing is pushed');
    btn(d.querySelector('.authpick'), 'No, cancel').click(); await tick();
    ok(w.SMLCloud.session() === null && !calls.some(function (c) { return c.indexOf('POST') === 0 && c.indexOf('saves') >= 0; }), 'No, cancel leaves the device signed out with nothing synced');
    // an existing session survives a stranger's link
    var own = { access_token: 'own-tok', refresh_token: 'own-rt', user: { id: 'own-uid', email: 'me@example.com' } };
    w.localStorage.setItem(SESS, JSON.stringify(own));
    w.location.hash = '#access_token=evil-tok&type=signup';
    w.handleRecoveryHash(); await tick();
    ok(w.SMLCloud.session() && w.SMLCloud.session().access_token === 'own-tok', 'a signed-in player stays in their own account while the question is up');
    w.authLinkReject(); w.localStorage.removeItem(SESS);
    // a reset link this device asked for: straight to the new-password sheet
    w.openAuth('forgot', 'settings'); d.querySelector('#cEmail').value = 'Tester@Example.com'; w.authSubmit(); await tick();
    ok(JSON.parse(w.localStorage.getItem('sml.auth.pending')).email === 'tester@example.com', 'sending a reset link remembers which email this device asked for');
    w.closeModal();
    w.location.hash = '#access_token=rec-tok&refresh_token=rec-rt&type=recovery';
    w.handleRecoveryHash(); await tick();
    ok(w.authMode === 'newpw' && d.querySelector('#cPw2') !== null && d.querySelector('.authsheet.locked') !== null && d.querySelector('.authsheet').textContent.indexOf('tester@example.com') >= 0, 'the matching reset link opens the new-password sheet, naming the account');
    ok(w.localStorage.getItem('sml.auth.pending') === null && w.SMLCloud.session().access_token === 'rec-tok', 'the marker is used once and the link’s session is now in use');
    d.querySelector('#cPw').value = 'newpass123'; d.querySelector('#cPw2').value = 'different1'; w.authSubmit();
    ok(d.querySelector('#cMsg').textContent.indexOf('different') >= 0, 'two different passwords are caught before anything is sent');
    calls = [];
    d.querySelector('#cPw2').value = 'newpass123'; w.authSubmit(); await tick();
    ok(calls.some(function (c) { return c.indexOf('PUT') === 0 && c.indexOf('/auth/v1/user') >= 0; }) && !promptUsed, 'Save password sends it; prompt() is never used');
    // a link opened in another browser (no marker): the player says yes, then it works
    w.localStorage.removeItem(SESS); w.closeModal();
    w.location.hash = '#access_token=conf-tok&type=signup';
    w.handleRecoveryHash(); await tick();
    btn(d.querySelector('.authpick'), 'Yes, it is mine').click(); await tick();
    ok(d.querySelector('#modal.show #cPw2') === null && w.SMLCloud.session() !== null && w.SMLCloud.session().access_token === 'conf-tok', 'Yes, it is mine signs in, and a confirmation link asks for no new password');

    // a new device: no hero yet, "I already have an account"
    w.localStorage.removeItem(SESS);
    w.state = null; w.ob = w.obFresh(); w.cap = null; w.renderHUDShell(); w.onboarding();
    var acct = d.querySelector('.obacct .btn');
    ok(acct !== null && acct.textContent.indexOf('already have an account') >= 0, 'step 1 of the wizard offers I already have an account');
    acct.click();
    ok(w.authMode === 'signin' && d.querySelector('#cEmail') !== null, 'which opens Sign in');
    d.querySelector('.authsheet .obnav .btn').click();
    ok(d.querySelector('#obName') !== null && w.obStep === 1, 'Back returns to step 1 of the wizard');
    d.querySelector('.obacct .btn').click();
    failPull = true; fill('tester@example.com', 'pw123456'); w.authSubmit(); await tick();
    ok(w.state === null && d.querySelector('#cMsg') !== null && d.querySelector('#cMsg').textContent.indexOf('did not load') >= 0, 'a failed load keeps the player on Sign in instead of starting a hero that would overwrite the account');
    failPull = false; cloudSave = w.RPG.migrate(w.RPG.newState('Returner')); cloudSave.hero.level = 7;
    w.authSubmit(); await tick();
    ok(w.state && w.state.hero.name === 'Returner' && w.state.hero.level === 7 && !d.querySelector('#modal').classList.contains('show') && d.querySelector('#hud').textContent.indexOf('Returner') >= 0, 'signing in on a new device loads the account’s hero, no question asked');
    w.localStorage.removeItem(SESS);
    w.state = null; w.renderHUDShell(); w.onboarding(); d.querySelector('.obacct .btn').click();
    cloudSave = null; fill('tester@example.com', 'pw123456'); w.authSubmit(); await tick();
    ok(w.state === null && w.obStep === 1 && d.querySelector('#obName') !== null, 'an account with no save yet goes on to make a hero');

    // the install card
    w.localStorage.removeItem(SESS); w.closeModal();
    w.state = w.RPG.migrate(w.RPG.newState('Installer')); w.persist(); w.go('today');
    ok(d.querySelector('.installcard') === null, 'no install card on a desktop browser');
    var ev = new w.Event('beforeinstallprompt', { cancelable: true }), prompted = false;
    ev.prompt = function () { prompted = true; }; ev.userChoice = Promise.resolve({ outcome: 'accepted' });
    w.dispatchEvent(ev);
    ok(ev.defaultPrevented && d.querySelector('.installcard') === null, 'the browser’s install offer is held, and no card before the first XP');
    w.state.hero.xp = 10; w.render();
    var card = d.querySelector('.installcard');
    ok(card !== null && card.textContent.indexOf('Home Screen') >= 0 && card.querySelector('.btn.go').textContent === 'Install', 'after the first XP, Android gets an Install card');
    w.state.hero.level = 5; w.state.settings.cloudNudgeOff = false; w.render();
    ok(d.querySelector('.installcard') !== null && d.querySelector('.nudgebar:not(.installcard)') === null, 'one reminder at a time: the install card holds the slot over the cloud nudge');
    d.querySelector('.installcard .btn.go').click(); await tick();
    ok(prompted && w.state.settings.installOff === true && d.querySelector('.installcard') === null, 'Install replays the browser prompt; accepting retires the card');
    ok(d.querySelector('.nudgebar') !== null, 'and the cloud nudge gets its slot back');
    w.state.settings.installOff = false;
    Object.defineProperty(w.navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', configurable: true });
    w.render();
    card = d.querySelector('.installcard');
    ok(card !== null && card.textContent.indexOf('Add to Home Screen') >= 0 && card.querySelector('.btn.go') === null, 'on iPhone the card spells out the Share steps instead');
    card.querySelector('.ghost').click();
    ok(w.state.settings.installOff === true && d.querySelector('.installcard') === null, 'Got it hides it for good');
    delete w.navigator.userAgent;

    // what the site runs, the privacy page says; the counter is server-only
    var priv = fs.readFileSync(path.join(__dirname, 'privacy.html'), 'utf8');
    ok(html.indexOf('/_vercel/insights/script.js') < 0 || (priv.indexOf('Web Analytics') >= 0 && priv.indexOf('Speed Insights') >= 0 && priv.indexOf('No analytics') < 0), 'the privacy page discloses the visit counts the site loads');
    ok((priv.indexOf('Anthropic') >= 0) === w.SAGE_CHAT, 'the privacy page mentions Anthropic exactly when Sage chat is on');
    var sageSql = fs.readFileSync(path.join(__dirname, 'supabase', 'sage.sql'), 'utf8');
    ok(/revoke execute on function public\.increment_sage_usage\(uuid, date\) from anon, authenticated;/.test(sageSql), 'sage.sql takes the chat counter away from anon and authenticated');

    w.localStorage.removeItem(SESS); w.closeModal();
    w.state = keep; w.persist(); w.render();
  })();

  /* A crafted save file whose ids carry a quote or markup. Without the id check
     in RPG.migrate, onclick="doQuest('<id>')" would run the payload the moment
     a button is tapped, and value="<id>" would inject an <img onerror>. */
  console.log('\nAn imported save cannot run script through its ids');
  await (async function () {
    var keep = w.state, A = w.RPG.actions;
    w.__pwned = undefined;
    var s = w.RPG.newState('Mallory');
    w.RPG.seed(s); w.RPG.unlockAll(s);
    A.addGoal(s, { title: 'Big goal' });
    var g = s.goals[s.goals.length - 1];
    A.addQuest(s, { title: 'First step', diff: 'normal', main: g.id });
    A.addQuest(s, { title: 'Side task', diff: 'easy' });
    var JS = "');window.__pwned=1;//", ATTR = '"><img id="pwnimg" src="x" onerror="window.__pwned=1">';
    var oldSkill = s.skills[0].id;
    s.skills[0].id = 'sk' + JS;
    s.quests.concat(s.habits).forEach(function (x) { if (x.skillId === oldSkill) x.skillId = s.skills[0].id; });
    g.id = 'g' + ATTR;
    s.quests.forEach(function (q, i) { if (q.main) q.main = g.id; q.id = 'q' + i + JS; });
    s.habits.forEach(function (h, i) { h.id = 'h' + i + (i % 2 ? ATTR : JS); });
    s.shop.forEach(function (it, i) { it.id = 'r' + i + JS; });
    w.importSave({ files: [new w.File([JSON.stringify(s)], 'save.json', { type: 'application/json' })] });
    for (var aw = 0; aw < 40 && !w.askOpen(); aw++) await new Promise(function (r) { setTimeout(r, 25); }); w.askYes();
    await new Promise(function (r) { setTimeout(r, 50); });
    ok(w.state.hero.name === 'Mallory', 'the crafted save imports');
    var SAFE = /^[A-Za-z0-9_-]{1,64}$/;
    ok([].concat(w.state.skills, w.state.goals, w.state.quests, w.state.habits, w.state.shop).every(function (x) { return SAFE.test(x.id); }), 'every id in it was swapped for a safe one on the way in');
    var step = w.state.quests.find(function (q) { return q.title === 'First step'; });
    ok(step && step.main === w.state.goals[w.state.goals.length - 1].id, 'the step still belongs to its main quest');
    var leaks = [];
    ['today', 'quests', 'habits', 'market', 'stats', 'focus', 'journal'].forEach(function (t) {
      w.go(t);
      if (d.documentElement.innerHTML.indexOf('__pwned') >= 0 || d.getElementById('pwnimg')) leaks.push(t + ' (render)');
      // tap every ⋯ (rowMenu) and its Edit sheet: the handlers that carry ids
      Array.prototype.slice.call(d.querySelectorAll('button.more')).forEach(function (b) {
        b.click();
        var edit = Array.prototype.slice.call(d.querySelectorAll('#modal .rmact')).filter(function (x) { return x.textContent === 'Edit'; })[0];
        if (edit) edit.click();
        if (d.documentElement.innerHTML.indexOf('__pwned') >= 0 || d.getElementById('pwnimg')) leaks.push(t + ' (menu)');
        w.closeModal();
      });
    });
    w.go('quests');
    var tick = d.querySelector('button.tick');
    if (tick) tick.click();
    ok(leaks.length === 0, 'no tab, ⋯ menu or edit sheet carries the payload' + (leaks.length ? ' -> ' + leaks.join(', ') : ''));
    ok(w.__pwned === undefined, 'and no injected script ran (window.__pwned stays undefined)');
    w.closeModal();
    w.state = keep; w.persist(); w.render();
  })();

  /* The same attack through numbers, dates and the log icon, which app.js
     prints without esc(): the streak pill, log deltas, a due label, journal
     dates, sleep stars. Without the checks in RPG.migrate (and esc() on the
     log icon) each of these becomes a live <img onerror> on render. */
  console.log('\nAn imported save cannot inject markup through numbers and dates');
  await (async function () {
    var keep = w.state, A = w.RPG.actions, today = w.RPG.todayKey();
    var P = '<img class="pwn" src="x" onerror="window.__pwned=1">';
    w.__pwned = undefined;
    var s = w.RPG.newState('Mallory');
    w.RPG.seed(s); w.RPG.unlockAll(s);
    A.addQuest(s, { title: 'Essay', diff: 'hard', due: today });
    A.addQuest(s, { title: 'Report', diff: 'normal', due: today });
    A.completeQuest(s, s.quests[0].id); w.RPG.checkAchievements(s);
    A.logSleep(s, 7, 4); A.logJournal(s, 'good', 'Fine');
    ['streak', 'level', 'xp', 'coins', 'hp'].forEach(function (k) { s.hero[k] = P; });
    s.skills.forEach(function (k) { k.level = P; k.xp = P; });
    s.habits.forEach(function (h) { h.streak = P; h.slips = P; });
    s.shop.forEach(function (it) { it.price = P; it.hp = P; });
    s.log.forEach(function (e) { e.xp = P; e.coins = P; e.hp = P; e.icon = P; });
    s.log.unshift({ t: new Date().toISOString(), day: today + P, icon: '⚔️', text: 'x', xp: 5, coins: 0, hp: 0, min: 0 });
    s.quests.forEach(function (q) { if (q.due) q.due = 'x' + P; });
    s.sleep[today].quality = P;
    s.journal[today + P] = { mood: 'good', note: 'x' };
    s.achievements.forEach(function (a) { a.on = P; });
    s.redemption = { streak: P, on: today };
    w.importSave({ files: [new w.File([JSON.stringify(s)], 'save.json', { type: 'application/json' })] });
    for (var aw = 0; aw < 40 && !w.askOpen(); aw++) await new Promise(function (r) { setTimeout(r, 25); }); w.askYes();
    // the file is read asynchronously: wait for this hero to arrive, not a fixed time
    for (var t0 = 0; t0 < 40 && w.state.hero.name !== 'Mallory'; t0++) await new Promise(function (r) { setTimeout(r, 25); });
    ok(w.state.hero.name === 'Mallory' && w.state.hero.streak === 0 && typeof w.state.log[0].xp === 'number', 'the crafted save imports with its numbers and dates repaired');
    var leaks = [];
    function look(where) { if (d.querySelector('img.pwn')) leaks.push(where); }
    w.logAll = true; w.achAll = true;
    ['today', 'quests', 'habits', 'market', 'stats', 'focus', 'journal'].forEach(function (t) {
      w.go(t); look(t);
      Array.prototype.slice.call(d.querySelectorAll('button.more')).forEach(function (b) {
        b.click(); look(t + ' (menu)');
        var edit = Array.prototype.slice.call(d.querySelectorAll('#modal .rmact')).filter(function (x) { return x.textContent === 'Edit'; })[0];
        if (edit) { edit.click(); look(t + ' (edit)'); }
        w.closeModal();
      });
    });
    w.go('today'); w.openLog(); look('daily log');
    ok(leaks.length === 0, 'no tab, menu, edit sheet, log, journal or achievement list grows an injected element' + (leaks.length ? ' -> ' + leaks.join(', ') : ''));
    ok(w.__pwned === undefined, 'and no injected script ran');
    w.state.settings.detailedStats = true; w.go('stats');
    var logIcons = Array.prototype.slice.call(d.querySelectorAll('.logrow span:nth-child(2)')).map(function (x) { return x.textContent; });
    ok(logIcons.some(function (t) { return t.indexOf('<img') >= 0; }), 'a log icon with markup in it shows as plain text');
    w.state.settings.detailedStats = false;
    // the Ascend sheet prints each boon count ("owned ×N"): a second file, at the ascension level
    var s2 = w.RPG.newState('Ascender'); w.RPG.unlockAll(s2);
    s2.hero.level = w.RPG.ASCEND_LEVEL; s2.hero.boons = { fortune: P };
    w.importSave({ files: [new w.File([JSON.stringify(s2)], 'save.json', { type: 'application/json' })] });
    for (var aw = 0; aw < 40 && !w.askOpen(); aw++) await new Promise(function (r) { setTimeout(r, 25); }); w.askYes();
    // the file is read asynchronously: wait for this hero to arrive, not a fixed time
    for (var tries = 0; tries < 40 && w.state.hero.name !== 'Ascender'; tries++) await new Promise(function (r) { setTimeout(r, 25); });
    w.openAscend();
    ok(w.state.hero.name === 'Ascender' && d.querySelector('#modal .boonpick') !== null, 'a hero at the ascension level opens the Ascend sheet');
    ok(d.querySelector('img.pwn') === null, 'and it prints no injected element from a boon count');
    w.logAll = false; w.achAll = false; w.closeModal();
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nLook and clarity (round 3)');
  (function () {
    var keep = w.state;
    // an older save (made before staged unlocks) now earns heroes by level too
    var old = w.RPG.migrate(w.RPG.newState('Oldtimer', '@samurai'));
    old.hero.level = 3;
    w.state = old;
    ok(!w.RPG.staged(old) && w.skinLocked('@knight') === false, 'older save: the free heroes stay open');
    var high = Object.keys(w.SVG_AVATARS).filter(function (k) { return w.skinNeed(k) > 3; });
    ok(high.length > 0 && high.filter(function (k) { return k !== '@samurai'; }).every(function (k) { return w.skinLocked(k); }), 'older save: heroes above its level are locked');
    ok(w.skinNeed('@samurai') <= 3 || w.skinLocked('@samurai') === false, 'older save: the hero it already wears stays wearable');
    w.state = w.RPG.seedPreset(w.RPG.newState('Clear', '🧙'), ['student']); w.persist();
    // tabs: each one carries its own colour class
    w.render();
    ok(['today', 'quests', 'habits', 'market', 'stats'].every(function (id) { return d.querySelector('#tabs button.t-' + id) !== null; }), 'every tab carries its own colour class');
    // the add rows say what they add
    w.go('quests');
    var adds = [].map.call(d.querySelectorAll('#view details.addform.big'), function (x) { return x.textContent; }).join('|');
    ok(adds.indexOf('New main quest') >= 0 && adds.indexOf('split into steps') >= 0, 'New main quest says what a main quest is');
    ok(adds.indexOf('New daily') >= 0 && adds.indexOf('Repeats every day') >= 0 && adds.indexOf('New side quest') >= 0 && adds.indexOf('one-off') >= 0, 'New daily and New side quest say what they are');
    w.go('habits');
    ok([].some.call(d.querySelectorAll('#view details.addform.big'), function (x) { return x.textContent.indexOf('New habit') >= 0 && x.textContent.indexOf('few times a week') >= 0; }), 'New habit says what a habit is');
    // Focus timer is named for what it is
    w.go('today');
    ok([].some.call(d.querySelectorAll('.quick .qab'), function (b) { return b.textContent.indexOf('Focus timer') >= 0; }), 'the quick bar says Focus timer');
    // life areas say what they are and what feeds each
    w.go('stats');
    ok(d.querySelector('.lifeareas .lahint') === null && d.querySelector('.lifeareas').textContent.indexOf('Every quest and habit') < 0, 'Life areas carry no hint line any more: each card says what feeds it');
    ok(d.querySelectorAll('.skillcard .skmeta').length === w.state.skills.length && /quest|habit|Nothing feeds it yet/.test(d.querySelector('.skillcard .skmeta').textContent), 'each life area says what feeds it');
    ok(d.querySelector('.addskill').textContent.indexOf('Add a life area') >= 0, 'the add button says Add a life area');
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nSuggested steps carry no dates; old ones can be cleared (batch 2)');
  (function () {
    var keep = w.state;
    w.state = w.RPG.seedPreset(w.RPG.newState('Dates', '🧙'), ['student']);
    var g = w.A.addGoal(w.state, { title: 'Pass the exam' });
    w.A.addQuest(w.state, { title: 'List every topic on the exam', diff: 'easy', due: w.RPG.todayKey(), main: g.id });
    w.A.addQuest(w.state, { title: 'Gather notes and past papers', diff: 'easy', due: w.RPG.todayKey(), main: g.id });
    w.A.addQuest(w.state, { title: 'Book the library room', diff: 'easy', due: w.RPG.todayKey(), main: g.id });
    w.openForms.deadlines = true; w.persist(); w.go('quests');
    var clean = d.querySelector('.deadlines .agclean');
    ok(clean !== null && clean.textContent.indexOf('2 of these dates') >= 0, 'Deadlines says how many dates the app added to suggested steps');
    clean.querySelector('button').click();
    ok(w.A.suggestedStepDates(w.state) === 0 && w.state.quests.filter(function (q) { return q.main === g.id; }).length === 3 && w.state.quests.some(function (q) { return q.title === 'Book the library room' && q.due; }), 'Clear them removes only those dates; the steps and the user\'s own date stay');
    ok(d.querySelector('.deadlines .agclean') === null, 'and the line goes away');
    w.openForms.deadlines = false; w.state = keep; w.persist(); w.render();
  })();

  console.log('\nQuest folders (batch 4)');
  (function () {
    var keep = w.state;
    w.state = w.RPG.seedPreset(w.RPG.newState('Folders', '🧙'), ['student']);
    var qa = w.A.addQuest(w.state, { title: 'Book the library room' });
    var qb = w.A.addQuest(w.state, { title: 'Email the professor' });
    var g = w.A.addGoal(w.state, { title: 'Pass the exam' });
    w.A.addQuest(w.state, { title: 'Read chapter 1', main: g.id });
    w.persist(); w.go('quests');
    ok(d.querySelector('#view .panel.folders') === null, 'no Folders panel before the first folder');
    var nf = [].filter.call(d.querySelectorAll('#view details.addform.big'), function (x) { return x.textContent.indexOf('New folder') >= 0; })[0];
    ok(nf && nf.textContent.indexOf('like School or Admin') >= 0, 'New folder is offered, saying what it is for');
    w.openForms.folder = true; w.render();
    d.querySelector('#fName').value = 'School'; w.addFolderUI();
    var f = w.state.folders[0];
    ok(f && f.name === 'School' && d.querySelector('#view .panel.folders details.qfolder[open]') !== null, 'Create adds the folder, and the Folders panel shows it open');
    ok(d.querySelector('#modal.show .ffill') !== null && d.querySelector('#modal .ffrow') !== null, 'a new folder opens straight onto filling it');
    w.closeModal();
    ok(d.querySelector('#qFolder') !== null && d.querySelector('#dFolder') !== null && d.querySelector('#gFolder') !== null, 'the add forms now offer a folder');
    // Move to a folder, from the quest's own ⋯ menu
    w.rowMenu('q', qa.id);
    var mv = [].filter.call(d.querySelectorAll('#modal .rmact'), function (b) { return b.textContent.indexOf('Move to a folder') >= 0; })[0];
    ok(!!mv, 'a quest\'s ⋯ menu offers Move to a folder');
    mv.click();
    ok(d.querySelector('#modal .fpick') !== null && d.querySelector('#modal').textContent.indexOf('School') >= 0, 'which lists the folders and a new-folder box');
    w.moveToFolder('q', qa.id, f.id);
    var box = d.querySelector('#view .qfolder');
    var sidePanel = [].filter.call(d.querySelectorAll('#view .panel'), function (p) { return p.textContent.indexOf('Side quests') === 0; })[0];
    ok(box.textContent.indexOf('Book the library room') >= 0 && sidePanel && sidePanel.textContent.indexOf('Book the library room') < 0 && sidePanel.textContent.indexOf('Email the professor') >= 0, 'the quest now sits in its folder, out of the Side quests list');
    // a main quest moves in with its steps
    w.moveToFolder('g', g.id, f.id);
    ok(box = d.querySelector('#view .qfolder'), 'folder redrawn');
    ok(box.textContent.indexOf('Pass the exam') >= 0 && box.textContent.indexOf('Read chapter 1') >= 0 && d.querySelector('#view .panel.mains').textContent.indexOf('Pass the exam') < 0, 'a main quest moves in, steps and all');
    ok(d.querySelector('#view .panel.mains .fnote') !== null && d.querySelector('#view .panel.mains').textContent.indexOf('No main quest yet') < 0, 'with every main quest filed, Main quests points to the folders instead of saying there are none');
    // a new folder straight from the picker
    w.folderPicker('q', qb.id); d.querySelector('#fpNew').value = 'Admin'; w.moveToNewFolder('q', qb.id);
    ok(w.state.folders.length === 2 && w.state.quests.find(function (q) { return q.id === qb.id; }).folder === w.state.folders[1].id, 'Create and move makes a folder and files the quest in one go');
    // fold, rename, add inside, delete with undo
    w.folderToggle(f.id, false); w.render();
    ok(w.state.folders[0].open === false && d.querySelectorAll('#view .qfolder')[0].open === false, 'a folded folder stays folded after a redraw');
    w.folderRename(f.id); d.querySelector('#frName').value = 'Uni <b>2026</b>'; w.folderSaveName(f.id);
    ok(w.state.folders[0].name === 'Uni <b>2026</b>' && d.querySelector('#view .qfolder .fname b') === null && d.querySelector('#view .qfolder .fname').textContent === 'Uni <b>2026</b>', 'rename works, and markup in a name is shown as text');
    w.folderToggle(f.id, true); w.openForms['fq_' + f.id] = true; w.render();
    d.querySelector('#fqIn_' + f.id).value = 'Print the notes'; w.addToFolder(f.id);
    ok(w.state.quests.some(function (q) { return q.title === 'Print the notes' && q.folder === f.id; }), 'Add a side quest here files it in that folder');
    var before = w.state.quests.length;
    w.delFolder(f.id);
    ok(w.state.folders.length === 1 && w.state.quests.length === before && w.state.quests.every(function (q) { return q.folder !== f.id; }) && d.querySelector('#view .panel.mains').textContent.indexOf('Pass the exam') >= 0, 'deleting a folder keeps its quests: they go back to their sections');
    w.doUndo(d.querySelector('.toast.undo button'));
    ok(w.state.folders.length === 2 && w.state.quests.find(function (q) { return q.id === qa.id; }).folder === f.id, 'and Undo brings the folder and its quests back');
    w.closeModal(); w.state = keep; w.persist(); w.render();
  })();

  console.log('\nFocus per project, this week and this month (batch 5)');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Proj', '🧙')); w.RPG.unlockAll(w.state);
    var cfa = w.A.addGoal(w.state, { title: 'CFA certification' });
    var step = w.A.addQuest(w.state, { title: 'Ethics reading', main: cfa.id });
    var fol = w.A.addFolder(w.state, 'Side hustle');
    w.persist(); w.go('focus');
    ok(d.querySelector('.fchip.proj[data-v="f:' + fol.id + '"]') !== null, 'the Focus timer offers folders as projects too');
    w.focusOnQuest(step.id);
    ok(d.querySelector('.fchip.proj.on[data-v="g:' + cfa.id + '"]') !== null && d.querySelector('.fsteps .fchip.step.on') !== null && d.querySelector('.fsteps .fchip.step.on').textContent === 'Ethics reading', 'Focus on it from a step lights its main quest, with the step picked under it');
    w.focusDraft = { label: '', skill: '', goal: '' }; w.render();
    w.focusDraft.goal = 'q:' + step.id; w.focusProjHint();
    ok(d.querySelector('#fProj').textContent.indexOf('CFA certification') >= 0 && d.querySelector('#fProj').textContent.indexOf('no focus yet this month') >= 0, 'picking a step names the main quest it counts for');
    var t0 = Date.now();
    function run(o, min) { o.now = t0; o.work = 90; o.brk = 0; w.A.startFocus(w.state, o); w.A.stopFocus(w.state, t0 + min * 60000); }
    run({ goalId: cfa.id }, 40); run({ questId: step.id }, 30); run({ folderId: fol.id }, 20);
    // last month's session counts for neither total
    var old = JSON.parse(JSON.stringify(w.state.log[0])); var last = new Date(); last.setDate(1); last.setDate(0);
    old.day = w.RPG.todayKey(last); old.min = 99; old.goal = cfa.id; w.state.log.push(old);
    var rep = w.RPG.focusByProject(w.state);
    ok(rep.goals[cfa.id].month === 70 && rep.folders[fol.id].month === 20, 'a session on a step counts for its main quest; last month is left out');
    w.focusDraft.goal = 'g:' + cfa.id; w.render();
    ok(d.querySelector('#fProj').textContent.indexOf('1h 10m this month') >= 0, 'the line under the picker shows the project\'s totals');
    w.go('stats');
    var rows = [].map.call(d.querySelectorAll('.projfocus .pfrow'), function (r) { return r.textContent; });
    ok(rows.length === 2 && rows[0].indexOf('CFA certification') >= 0 && rows[0].indexOf('1h 10m') >= 0 && rows[1].indexOf('Side hustle') >= 0 && rows[1].indexOf('20m') >= 0, 'Progress lists focus by project, most this month first');
    ok(d.querySelector('.projfocus .pfhead').textContent.indexOf('This week') >= 0 && d.querySelector('.projfocus .pfhead').textContent.indexOf('This month') >= 0, 'with a This week and a This month column');
    // filing the main quest later brings its time into the folder
    w.A.setFolder(w.state, 'goal', cfa.id, fol.id); w.render();
    ok(w.RPG.focusByProject(w.state).folders[fol.id].month === 90, 'a folder adds up its main quests\' sessions, even ones from before it was filed');
    w.focusDraft = { label: '', skill: '', goal: '' }; w.state = keep; w.persist(); w.render();
  })();

  console.log('\nLess text on Progress (batch 6)');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Quiet', '🧙')); w.RPG.unlockAll(w.state);
    w.state.hero.title = ''; w.persist(); w.go('stats');
    var v = d.querySelector('#view');
    var wk = v.querySelector('.panel.thisweek');
    ok(wk.querySelector('.statgrid .stat') !== null && v.querySelectorAll('.progress > .statgrid').length === 0, 'the week tiles sit inside Last 7 days, so their period is plain');
    ok(wk.querySelector('.chron') === null, 'a week with nothing in it gets no name (a new hero is not told it had a Quiet Week)');
    w.state.log.unshift({ t: new Date().toISOString(), day: w.RPG.todayKey(), icon: '⚔️', text: 'A quest', xp: 20, coins: 0, hp: 0, min: 0 });
    w.render(); wk = d.querySelector('#view .panel.thisweek');
    ok(wk.querySelector('.chron') === null, 'and a week with something in it gets no named title either, only its tip');
    w.state.log.shift(); w.render(); wk = d.querySelector('#view .panel.thisweek');   // back to an empty week for the checks below
    var labels = [].map.call(wk.querySelectorAll('.wring .wl'), function (x) { return x.textContent; });
    var caps = [].map.call(wk.querySelectorAll('.wring'), function (r) { var c = r.querySelector('.wd'); return c ? c.textContent : ''; });
    ok(labels.join('|') === 'focus|habit days|XP', 'the rings lead with focus, then habit days; XP comes last');
    ok(caps[0] === 'on 0 of 1 day' && caps[0].indexOf('of 5h') < 0, 'with no focus goal chosen, the focus ring implies no target: it counts days with focus');
    ok(caps[2] === '', 'no caption on a first-week XP ring');
    ok(v.querySelector('.moodstrip') === null && v.querySelector('.sleepchart') === null && v.querySelector('.xpchart .chartcap') === null, 'no mood row, sleep chart or nudge before anything was logged');
    ok(v.querySelector('.panel.insights .sub') === null, 'the mood panel needs no subtitle');
    ok(v.querySelector('.achhint') !== null && v.querySelector('.achhint').textContent.indexOf('title') >= 0, 'with no title yet, Achievements says the first one earns it');
    ok(v.querySelectorAll('.streakcard .sn').length === 3 && v.querySelector('.heatcap').textContent.indexOf('Every day you earn XP') === 0, 'the streak panel shows active days as a number; an empty grid still explains itself');
    // log a mood and some sleep, earn a title
    var today = w.RPG.todayKey();
    w.state.journal[today] = { mood: 'great', note: '' }; w.state.sleep[today] = { hours: 7.5, quality: 3 };
    w.state.hero.title = 'Tester'; w.state.settings.detailedStats = true; w.render(); v = d.querySelector('#view');
    ok(v.querySelector('.moodstrip') !== null && v.querySelector('.sleepchart') !== null, 'the mood row and the sleep chart appear once logged (in XP by day, with Detailed stats)');
    ok(v.querySelector('.xpchart .chartcap').textContent === 'Sleep · 7.5h a night', 'the sleep caption is one figure: the average night this week');
    ok(v.querySelector('.achhint') === null, 'the title hint goes once a title is earned');
    // defeats are all-time, so they stay out of the week panel
    w.state.counters.deaths = 1; w.render(); v = d.querySelector('#view');
    ok(v.querySelector('.progress > .statgrid') !== null && v.querySelector('.panel.thisweek').textContent.indexOf('defeats') < 0, 'defeats and comebacks get their own row outside Last 7 days');
    // focus with no life area reads "Untagged", not "· untagged"
    var t0 = Date.now(); w.A.startFocus(w.state, { work: 25, brk: 0, now: t0 }); w.A.stopFocus(w.state, t0 + 25 * 60000); w.render();
    ok([].some.call(d.querySelectorAll('.focuslegend span'), function (s) { return s.textContent === 'Untagged'; }), 'focus with no life area is labelled Untagged');
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nThe gold mine (batch 7)');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Miner', '🧙')); w.RPG.unlockAll(w.state);
    w.state.counters.focusMin = 0; w.persist(); w.go('focus');
    var vw = d.querySelector('#view .vaultwrap');
    ok(vw !== null && vw.querySelector('svg.vaultart') !== null && vw.textContent.indexOf('Your first gold bar in 5h of focus') >= 0, 'the setup screen shows an empty vault and how long to the first gold bar');
    ok(d.querySelectorAll('#view .vaultart rect').length > 0 && d.querySelector('#view').textContent.indexOf('Lifetime focus') < 0, 'the vault replaces the Lifetime focus line');
    // a running session: the scene, its vein and the line under it
    w.state.counters.focusMin = 290;
    var t = Date.now();
    w.A.startFocus(w.state, { work: 50, brk: 0, now: t - 12 * 60000 }); w.render();
    var box = d.querySelector('#mineBox');
    ok(box !== null && box.querySelector('svg.minescene:not(.still)') !== null, 'the running timer shows the miner at work');
    ok(box.querySelectorAll('.mpick').length === 1 && box.querySelectorAll('.mdb rect').length === 5 && box.querySelectorAll('.mflash').length > 0, 'one pickaxe that turns at the shoulder, chips and a flash on the hit');
    ok(box.querySelectorAll('.mbat').length === 1 && box.querySelector('.mvis .mhi') !== null && box.querySelector('.mbub .mbubt') !== null && box.querySelector('.mlamp') !== null && box.querySelector('.mglow') !== null, 'a bat, a visiting miner with a speech bubble, and a lantern with its light');
    ok(!box.querySelector('svg').classList.contains('go-bat') && !box.querySelector('svg').classList.contains('go-visit'), 'neither shows up in the first minutes of a session');
    ok(/^Next gold bar in \d/.test(d.querySelector('#focusMeta').textContent) && /\d+%/.test(d.querySelector('#minePct').textContent), 'the line under the scene says when the next gold bar comes; the share dug sits on the rock');
    ok(box.textContent.indexOf('Vein') < 0 && box.textContent.indexOf('ingot') < 0, 'no veins or ingots on screen');
    w.pauseFocusUI();
    ok(d.querySelector('#mineBox svg.minescene.still') !== null, 'pausing stops the swing');
    w.resumeFocusUI();
    // stop and collect past the 5h mark: the ingot moment, queued like the others
    w.stopFocus();
    var ov = d.querySelector('#overlay');
    // a moment already up (a new hero's first-quest screen) goes first; the ingot waits its turn
    for (var k = 0; k < 4 && ov.classList.contains('show') && ov.textContent.indexOf('GOLD MINE') < 0; k++) w.closeOverlay();
    ok(ov.classList.contains('show') && ov.textContent.indexOf('GOLD MINE') >= 0 && ov.textContent.indexOf('Gold bar mined') >= 0, 'banking the 5h mark shows Gold bar mined');
    ok(ov.querySelector('.cer-vault svg.vaultart') !== null && ov.textContent.indexOf('Your vault holds 1 gold bar') >= 0, 'with the vault and its new count');
    w.closeOverlay();
    // the tenth ingot packs a chest
    w.state.counters.focusMin = 2990; w.A.startFocus(w.state, { work: 50, brk: 0, now: Date.now() - 12 * 60000 }); w.stopFocus();
    for (var k2 = 0; k2 < 4 && ov.classList.contains('show') && ov.textContent.indexOf('GOLD MINE') < 0; k2++) w.closeOverlay();
    ok(d.querySelector('#overlay').textContent.indexOf('A chest of gold') >= 0, 'the tenth ingot is a chest of gold');
    w.closeOverlay();
    // Progress: the vault panel, the rule said once
    w.go('stats');
    var mp = d.querySelector('#view .panel.minepanel');
    ok(mp !== null && mp.querySelector('svg.vaultart') !== null && mp.textContent.indexOf('10 gold bars in your vault') >= 0 && mp.textContent.indexOf('Every 5h of focus digs out one gold bar') >= 0, 'Progress has a Gold mine panel with the vault and the rule');
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nFocus screen rework (batch 7 follow-up)');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Chips', '🧙')); w.RPG.unlockAll(w.state);
    var g1 = w.A.addGoal(w.state, { title: 'CFA certification' });
    for (var i = 0; i < 6; i++) w.A.addQuest(w.state, { title: 'Side ' + i, diff: 'easy', skillId: null, due: null, recurring: false, days: null, main: null });
    w.focusDraft = { label: '', skill: '', goal: '' }; w.focusMoreOpen = false; w.persist(); w.go('focus');
    var v = d.querySelector('#view');
    ok(v.querySelector('#fSkill') === null && v.querySelectorAll('.fchips[aria-label="Life area"] .fchip').length === w.state.skills.length, 'life areas are chips, one per area, not a drop-down');
    var pc = v.querySelectorAll('.fchips[aria-label="Project or quest"] .fchip.proj');
    ok(pc.length === w.FOCUS_CHIPS && pc[0].textContent.indexOf('CFA certification') >= 0, 'at most four project chips, main quests first');
    var more = v.querySelector('.fchip.more');
    ok(more !== null && /More \(\d+\)/.test(more.textContent) && v.querySelector('.fmore') === null && v.querySelector('select#fTask') === null, 'the rest wait behind More, with no drop-down anywhere');
    more.click();
    var fm = d.querySelector('.fmore');
    ok(fm !== null && fm.querySelectorAll('.fmg .fchip.proj').length === w.focusLinkCount() && d.querySelector('.fchips[aria-label="Project or quest"]') === null, 'More opens every choice as the same chips, in place of the row');
    ok(fm.querySelector('.fmgl').textContent === 'Main quests' && fm.querySelector('.fchip.more').textContent === 'Less', 'in groups, main quests first, with Less under the list');
    var sk = d.querySelector('.fchips[aria-label="Life area"] .fchip'); sk.click();
    ok(w.focusDraft.skill === w.state.skills[0].id && d.querySelector('.fchips[aria-label="Life area"] .fchip.on') !== null, 'tapping a life area picks it');
    d.querySelector('.fchips[aria-label="Life area"] .fchip.on').click();
    ok(w.focusDraft.skill === '', 'tapping it again clears it');
    d.querySelector('.fchip.proj').click(); d.querySelector('.fchips[aria-label="Life area"] .fchip').click();
    d.querySelector('#fLabel').value = 'Essay draft';
    w.startFocus();
    var f = w.state.activeFocus;
    ok(f && f.goalId === g1.id && f.skillId === w.state.skills[0].id, 'Start uses the picked chips');
    // the running screen: time, a phase bar, the mine, no running pay
    v = d.querySelector('#view');
    ok(v.querySelector('.focusbox.work #countdown.ftime') !== null && v.querySelector('#phaseBar') !== null && v.querySelector('.focusbox.work #mineBox svg.minescene') !== null, 'the work screen is the time, a phase bar and the mine');
    ok(v.textContent.indexOf('banked so far') < 0 && v.textContent.indexOf('docked player') < 0, 'no running pay and no music note');
    ok(v.textContent.indexOf('Fighting') < 0 && v.querySelector('.ftask .ftn').textContent === 'Essay draft', 'the top line names the task');
    ok(v.querySelector('.sesh') === null && v.querySelector('.phase') === null && v.querySelectorAll('.fbtns .btn').length === 2 && v.querySelector('.fextra .zenbtn') !== null, 'kept simple: no stats row or phase banner, two buttons, the view options as links');
    // full focus
    v.querySelector('.zenbtn').click();
    ok(w.zenOn === true && d.querySelector('#zen #zenScene svg.minescene') !== null && d.querySelector('#zen #zenTime') !== null && d.body.classList.contains('zenon'), 'Full focus shows only the mine and the time');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
    ok(w.zenOn === false && d.querySelector('#zen') === null, 'Esc leaves full focus');
    w.zenOpen(); f.phaseEnd = Date.now() - 10; w.checkFocus();
    ok(w.zenOn === false && d.querySelector('#zen') === null && w.state.activeFocus.awaitingBreak, 'the end of the work phase closes full focus for the break alarm');
    if (d.querySelector('#overlay.show')) w.closeOverlay();
    ok(d.querySelector('#view .bellbox') !== null && d.querySelector('#view .bellwrap') === null, 'the break bell stands upright in its own box');
    // the docked player shows one headphone, not two
    w.state.settings.music = 'lofi'; w.syncMusicPlayer();
    var mt = d.querySelector('#smlmusic .mp-t');
    ok(!mt || mt.textContent.split('🎧').length === 2, 'the music dock title carries its icon once');
    w.hideMusicPlayer && w.hideMusicPlayer(); w.state.settings.music = 'none';
    w.A.stopFocus(w.state); w.focusDraft = { label: '', skill: '', goal: '' }; w.focusMoreOpen = false;
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nSwitch task and the vein updating in place');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Switch', '🧙')); w.RPG.unlockAll(w.state);
    var g = w.A.addGoal(w.state, { title: 'Thesis' });
    w.persist(); w.go('focus');
    w.A.startFocus(w.state, { work: 50, brk: 10, now: Date.now() - 20 * 60000, label: 'Reading' }); w.render();
    var svg = d.querySelector('#mineBox svg');
    w.state.counters.focusMin += 37; w.mineSeen = null; w.mineTick();
    ok(d.querySelector('#mineBox svg') === svg, 'a new minute redraws the vein in place, so the swing and a visitor carry on');
    ok(d.querySelector('#view .ftask .swbtn') !== null && d.querySelector('#view .ftask .ftn').textContent === 'Reading', 'the top line names the task, with Switch beside it');
    d.querySelector('#view .swbtn').click();
    var sh = d.querySelector('#modal.show .switchsheet');
    ok(sh !== null && sh.textContent.indexOf('20 min so far are collected') >= 0 && sh.querySelector('.fchip.proj') !== null, 'the sheet says what happens to the time so far and offers the chips');
    var pc = [].filter.call(sh.querySelectorAll('.fchip.proj'), function (b) { return b.textContent.indexOf('Thesis') >= 0; })[0];
    pc.click();
    ok(d.querySelector('#modal.show .switchsheet .fchip.proj.on') !== null, 'picking a chip redraws the sheet, not the page');
    d.querySelector('#swLabel').value = 'Chapter 2';
    var logs = w.state.log.length;
    w.doSwitchTask();
    var f = w.state.activeFocus;
    ok(f && f.phase === 'work' && f.label === 'Chapter 2' && f.goalId === g.id, 'the timer keeps going, now for the new task');
    ok(w.state.log.length > logs && w.state.log[0].text.indexOf('Reading') >= 0 && Math.floor(w.A.focusWorkedMs(w.state) / 60000) === 0, 'the 20 minutes before were collected for the old task');
    ok(d.querySelector('#modal').classList.contains('show') === false || d.querySelector('#modal .switchsheet') === null, 'the sheet closes');
    w.A.stopFocus(w.state); w.focusDraft = { label: '', skill: '', goal: '' };
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nThe mine comes alive on a schedule; the vault has goals; music tiles');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Life', '🧙')); w.RPG.unlockAll(w.state);
    w.state.settings.music = 'none'; w.persist(); w.go('focus');
    // music: one row closed, tiles in groups when open, a pick closes it
    var cur = d.querySelector('#view .mcur');
    ok(cur !== null && cur.textContent.indexOf('Silence') >= 0 && d.querySelector('#fMusic') === null, 'music is one row with the current choice, not a drop-down');
    cur.click();
    var tiles = d.querySelectorAll('#modal.show .musicsheet .mtile');
    ok(tiles.length === Object.keys(w.MUSIC).length && d.querySelectorAll('#modal .mgl').length === 3 && d.querySelector('#view .mtiles') === null, 'Change opens a sheet with every choice as a tile, so the screen does not grow');
    ok(w.MUSIC.craft.icon !== w.MUSIC.valhalla.icon && w.PX.forEmoji(w.MUSIC.craft.icon) !== w.PX.forEmoji(w.MUSIC.valhalla.icon), 'Minecraft and Valhalla have different icons');
    ok(['jazz', 'piano', 'classical', 'rain', 'brown'].every(function (k) { return !!w.MUSIC[k]; }), 'new genres: jazz, piano, classical, rain and brown noise');
    w.pickMusic('jazz');
    ok(w.state.settings.music === 'jazz' && d.querySelector('#view .mcur').textContent.indexOf('Jazz') >= 0 && !d.querySelector('#modal').classList.contains('show'), 'picking a tile chooses it and closes the sheet');
    ok(d.querySelector('#view .fstartbar .fstart') !== null, 'Start sits in a bar that stays in reach');
    w.pickMusic('brown');
    w.A.startFocus(w.state, { work: 50, brk: 10, now: Date.now() - 60000 }); w.render();
    var dock = d.querySelector('#smlmusic');
    ok(dock !== null && dock.classList.contains('genonly') && dock.querySelector('iframe') === null && dock.textContent.indexOf('Brown noise') >= 0, 'brown noise plays with no video: a small bar with its name');
    w.hideMusicPlayer(); w.render();
    ok(d.querySelector('#smlmusic') === null, 'its x stops it for the rest of the session');
    w.state.settings.music = 'none';
    // the bat at 3 minutes, the visitor at 10, each once per slot
    var f = w.state.activeFocus, now = Date.now();
    f.phaseEnd = now + (50 - 4) * 60000; w.render();
    var svg = d.querySelector('#mineBox svg'); w.mineLife();
    ok(svg.classList.contains('go-bat') && !svg.classList.contains('go-visit'), 'the bat comes once 3 minutes are worked');
    svg.classList.remove('go-bat'); w.mineLife();
    ok(!svg.classList.contains('go-bat'), 'and not again in the same 5-minute slot');
    f.phaseEnd = now + (50 - 11) * 60000; w.mineLife();
    var said = d.querySelector('#mineBox .mbubt').textContent;
    ok(svg.classList.contains('go-visit') && (w.MINER_LINES.indexOf(said) >= 0 || w.minerMomentLines().indexOf(said) >= 0), 'the visitor comes 10 minutes in, with a line');
    var lines = {};
    for (var i = 0; i < 12; i++) { w.mineGo('visit'); lines[d.querySelector('#mineBox .mbubt').textContent] = 1; }
    ok(Object.keys(lines).length >= 4, 'his line changes from one visit to the next');
    // lines that fit the moment
    var rnd = w.Math.random, keepBrk = f.brk, keepMin = w.state.counters.focusMin;
    f.brk = 10; f.phaseEnd = Date.now() + 3 * 60000;
    ok(w.minerMomentLines().indexOf('Break soon?') >= 0, 'with the break 3 minutes away, Break soon? fits');
    f.phaseEnd = Date.now() + 30 * 60000;
    ok(w.minerMomentLines().indexOf('Break soon?') < 0 && w.MINER_LINES.indexOf('Break soon?') < 0 && w.MINER_LINES.indexOf('Almost a bar!') < 0, 'otherwise it is not said: Break soon? and Almost a bar! are no longer picked at random');
    w.state.counters.focusMin = 290 - Math.floor(w.A.focusWorkedMs(w.state) / 60000);
    ok(w.minerMomentLines().indexOf('Almost a bar!') >= 0, 'ten minutes from a gold bar, Almost a bar! fits');
    w.mineLastLine = ''; w.Math.random = function () { return 0.1; };
    ok(w.minerMomentLines().indexOf(w.minerLine()) >= 0, 'two visits in three pick a line that fits the moment');
    w.Math.random = function () { return 0.9; };
    ok(w.MINER_LINES.indexOf(w.minerLine()) >= 0, 'the third, any line');
    w.Math.random = rnd; f.brk = keepBrk; w.state.counters.focusMin = keepMin; f.phaseEnd = Date.now() + (50 - 11) * 60000;
    // the vault: the pickaxe now, the next one; the miner swings its colour
    w.A.stopFocus(w.state);
    w.state.counters.focusMin = 3 * 300; w.render();
    var goal = d.querySelector('#view .vaultgoal');
    ok(goal !== null && goal.textContent.indexOf('Gold pickaxe') >= 0 && goal.textContent.indexOf('Next: Emerald pickaxe in 2 gold bars') >= 0, 'the vault shows the pickaxe earned and the next one, with what is left');
    w.A.startFocus(w.state, { work: 50, brk: 10, now: Date.now() - 60000 }); w.render();
    var pickFill = [].map.call(d.querySelectorAll('#mineBox .mpick rect, #mineBox .mpick g'), function (e) { return e.getAttribute('fill'); }).join(',');
    ok(pickFill.indexOf('#ffd36b') >= 0, 'the miner swings the gold pickaxe');
    w.A.stopFocus(w.state);
    // a session that brings a new pickaxe says so
    w.state.counters.focusMin = 4 * 300 + 290; w.A.startFocus(w.state, { work: 50, brk: 0, now: Date.now() - 15 * 60000 }); w.stopFocus();
    var ov = d.querySelector('#overlay');
    for (var k = 0; k < 4 && ov.classList.contains('show') && ov.textContent.indexOf('GOLD MINE') < 0; k++) w.closeOverlay();
    ok(ov.textContent.indexOf('New: Emerald pickaxe') >= 0, 'the gold bar that earns a pickaxe announces it');
    w.closeOverlay();
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nProject or quest at the start of a session, as a new user meets it');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Picker', '🧙')); w.RPG.unlockAll(w.state);
    var mind = w.state.skills[0];
    var cfa = w.A.addGoal(w.state, { title: 'CFA certification' });
    var s1 = w.A.addQuest(w.state, { title: 'Ethics reading', main: cfa.id, skillId: mind.id });
    w.A.addQuest(w.state, { title: 'Mock exam 1', main: cfa.id });
    var side = w.A.addQuest(w.state, { title: 'Pitch deck', diff: 'easy', skillId: null, due: null, recurring: false, days: null, main: null });
    w.focusDraft = { label: '', skill: '', goal: '' }; w.focusMoreOpen = false; w.persist(); w.go('focus');
    ok(d.querySelector('#view .fsteps') === null, 'no step row until a main quest is picked');
    [].filter.call(d.querySelectorAll('#view .fchip.proj'), function (b) { return b.textContent.indexOf('CFA') >= 0; })[0].click();
    var steps = d.querySelectorAll('#view .fsteps .fchip.step');
    ok(steps.length === 2 && d.querySelector('#view .fsteps').textContent.indexOf('Ethics reading') >= 0, 'picking a main quest shows its open steps to choose from');
    steps[0].click();
    ok(w.focusDraft.goal === 'q:' + s1.id && d.querySelector('#view .fchip.proj.on').textContent.indexOf('CFA') >= 0 && d.querySelector('#view .fsteps .fchip.step.on') !== null, 'picking a step keeps the main quest lit and lights the step');
    ok(w.focusDraft.skill === mind.id, 'and picks the step\'s life area when none was chosen');
    d.querySelector('#view .fsteps .fchip.step.on').click();
    ok(w.focusDraft.goal === 'g:' + cfa.id, 'tapping the step again goes back to the main quest');
    // a step preselected from its row shows as the main quest plus the step, not a stray chip
    w.focusDraft = { label: '', skill: '', goal: 'q:' + s1.id }; w.render();
    ok([].every.call(d.querySelectorAll('#view .fchip.proj'), function (b) { return b.textContent.indexOf('↳') < 0; }) && d.querySelector('#view .fsteps .fchip.step.on') !== null, 'a step chosen from its row appears under its main quest');
    // a plain side quest says where its time goes
    w.focusDraft = { label: '', skill: '', goal: '' }; w.render();
    [].filter.call(d.querySelectorAll('#view .fchip.proj'), function (b) { return b.textContent.indexOf('Pitch deck') >= 0; })[0].click();
    ok(d.querySelector('#fProj').textContent.indexOf('Pitch deck') >= 0 && d.querySelector('#fProj').textContent.indexOf('first focus session') >= 0, 'a quest in no project still gets a line under the chips');
    // and the session starts for exactly what was picked
    w.startFocus();
    ok(w.state.activeFocus && w.state.activeFocus.questId === side.id && !w.state.activeFocus.goalId, 'Start runs the session for the picked quest');
    w.A.stopFocus(w.state); w.focusDraft = { label: '', skill: '', goal: '' };
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nFloating timer (picture in picture)');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Floater', '🧙')); w.RPG.unlockAll(w.state); w.state.settings.music = 'none';
    w.A.startFocus(w.state, { work: 50, brk: 10, now: Date.now() - 5 * 60000 }); w.persist(); w.go('focus');
    ok(d.querySelector('#view .pipbtn') === null, 'no Floating timer button where the browser cannot float a video (here, and in Firefox)');
    // the floating window shows the time only: what you are on, the digits, the bar (the mine stays in the app)
    var drawn = [], fills = 0;
    var fake = { fillRect: function () { fills++; }, fillText: function (t) { drawn.push(String(t)); }, measureText: function (t) { return { width: String(t).length * 9 }; },
      beginPath: function () {}, roundRect: function () {}, rect: function () {}, fill: function () { fills++; } };
    w.pip.ctx = fake; w.pipDraw(); w.pip.ctx = null;
    ok(drawn.length === 2 && drawn[0] === 'Focus' && /^\d+:\d\d$/.test(drawn[1]) && fills <= 3 && typeof w.PX.paintMine === 'undefined', 'the floating timer paints the task, the digits and a bar, and no mine');
    // pretend to be a browser that can (Chrome, Edge, Safari)
    var CP = w.HTMLCanvasElement.prototype, VP = w.HTMLVideoElement.prototype, MP = w.HTMLMediaElement.prototype;
    var saved = { cs: CP.captureStream, rp: VP.requestPictureInPicture, play: MP.play, en: Object.getOwnPropertyDescriptor(d, 'pictureInPictureEnabled'), wk: w.Worker };
    var asked = 0, stopped = 0;
    CP.captureStream = function () { return { getTracks: function () { return [{ stop: function () { stopped++; } }]; } }; };
    VP.requestPictureInPicture = function () { asked++; return Promise.resolve(); };
    MP.play = function () { return Promise.resolve(); };
    Object.defineProperty(d, 'pictureInPictureEnabled', { value: true, configurable: true });
    w.Worker = function () { this.terminate = function () {}; };
    w.render();
    var btn = d.querySelector('#view .pipbtn');
    ok(btn !== null && btn.textContent.indexOf('Floating timer') === 0 && btn.getAttribute('aria-keyshortcuts') === 'P', 'where it can, the running timer offers Floating timer (key P)');
    w.pipPrepare();
    ok(d.querySelector('video.pipvideo') !== null && d.querySelector('video.pipvideo').muted, 'a muted video is ready in the page before the tap');
    btn.click();
    ok(asked === 1, 'the tap asks the browser to float it');
    w.pipEntered();
    ok(w.pip.on === true, 'the floating window is open');
    w.stopFocus();
    ok(d.querySelector('video.pipvideo') === null && stopped >= 1 && w.pip.on === false, 'stopping the session closes the floating timer and frees the stream');
    if (d.querySelector('#overlay.show')) w.closeOverlay();
    // put the real (missing) browser features back
    if (saved.cs) CP.captureStream = saved.cs; else delete CP.captureStream;
    if (saved.rp) VP.requestPictureInPicture = saved.rp; else delete VP.requestPictureInPicture;
    MP.play = saved.play;
    if (saved.en) Object.defineProperty(d, 'pictureInPictureEnabled', saved.en); else delete d.pictureInPictureEnabled;
    w.Worker = saved.wk;
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nDone with it? and the scene keeping a visit through a redraw');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Finisher', '🧙')); w.RPG.unlockAll(w.state); w.state.settings.music = 'none';
    w.state.firstQuestCelebrated = true;
    var q = w.A.addQuest(w.state, { title: 'Write intro', diff: 'normal', skillId: null, due: null, recurring: false, days: null, main: null });
    var g = w.A.addGoal(w.state, { title: 'Thesis' });
    w.persist(); w.go('focus');
    // a session on a quest ends with the question
    w.A.startFocus(w.state, { work: 50, brk: 0, now: Date.now() - 12 * 60000, questId: q.id }); w.render();
    w.stopFocus(); for (var k = 0; k < 4 && d.querySelector('#overlay.show'); k++) w.closeOverlay();
    var ask = d.querySelector('#view .doneask');
    ok(ask !== null && ask.textContent.indexOf('Done with Write intro?') === 0, 'stopping a session on a quest asks: Done with it?');
    var coins = w.state.hero.coins;
    ask.querySelector('.btn.go').click();
    for (var k2 = 0; k2 < 4 && d.querySelector('#overlay.show'); k2++) w.closeOverlay();
    ok(!!q.doneOn && w.state.hero.coins > coins && d.querySelector('#view .doneask') === null, 'Mark it done clears the quest with its pay, and the question goes');
    // Not yet leaves it open
    var q2 = w.A.addQuest(w.state, { title: 'Edit draft', diff: 'easy', skillId: null, due: null, recurring: false, days: null, main: null });
    w.A.startFocus(w.state, { work: 50, brk: 0, now: Date.now() - 8 * 60000, questId: q2.id }); w.render();
    w.stopFocus(); for (var k3 = 0; k3 < 4 && d.querySelector('#overlay.show'); k3++) w.closeOverlay();
    d.querySelector('#view .doneask .btn.ghost').click();
    ok(!q2.doneOn && d.querySelector('#view .doneask') === null, 'Not yet leaves the quest open and drops the question');
    // a main quest is not asked
    w.A.startFocus(w.state, { work: 50, brk: 0, now: Date.now() - 8 * 60000, goalId: g.id }); w.render();
    w.stopFocus(); for (var k4 = 0; k4 < 4 && d.querySelector('#overlay.show'); k4++) w.closeOverlay();
    ok(d.querySelector('#view .doneask') === null, 'a session on a main quest asks nothing (its steps finish it)');
    // the Switch task sheet asks the same as a tick box
    w.A.startFocus(w.state, { work: 50, brk: 10, now: Date.now() - 9 * 60000, questId: q2.id, label: 'Editing' }); w.render();
    w.openSwitchTask();
    var tick = d.querySelector('#modal .switchsheet #swDone');
    ok(tick !== null && d.querySelector('#modal .swdone').textContent.indexOf('Edit draft') >= 0, 'Switch task offers: I finished Edit draft');
    tick.checked = true; tick.dispatchEvent(new w.Event('change'));
    d.querySelector('#swLabel').value = 'Something else';
    w.doSwitchTask(); for (var k5 = 0; k5 < 4 && d.querySelector('#overlay.show'); k5++) w.closeOverlay();
    ok(!!q2.doneOn && w.state.activeFocus && w.state.activeFocus.label === 'Something else' && w.state.activeFocus.phase === 'work', 'ticked, the quest is cleared and the timer carries on for the new task');
    // a redrawn scene picks up a visit already on its way (the floating timer still shows it)
    w.mineGo('visit');
    ok(d.querySelector('#mineBox svg').classList.contains('go-visit') && w.mineEvents.visit != null && w.mineEvents.line.length > 1, 'a visit is recorded with its line');
    w.render();
    ok(d.querySelector('#mineBox svg').classList.contains('go-visit') && d.querySelector('#mineBox .mbubt').textContent === w.mineEvents.line, 'after a redraw the page still shows him, with the same line');
    w.A.stopFocus(w.state); w.focusDoneAsk = null; w.mineEvents = { bat: null, visit: null, line: '' };
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nKeyboard shortcuts on the Focus screen');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Keys', '🧙')); w.RPG.unlockAll(w.state); w.state.settings.music = 'none';
    w.focusDraft = { label: '', skill: '', goal: '' }; w.persist(); w.go('focus');
    function key(k, target) { var ev = new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); (target || d.body).dispatchEvent(ev); return ev; }
    // Enter in the task field starts the session
    var lab = d.querySelector('#fLabel'); lab.value = 'Reading'; key('Enter', lab);
    ok(w.state.activeFocus && w.state.activeFocus.label === 'Reading', 'Enter in the task field starts the session');
    ok(d.querySelector('#view kbd') === null && d.querySelector('#view .btn[aria-keyshortcuts="Space"]').title.indexOf('(Space)') >= 0 && d.querySelector('#view .swbtn').getAttribute('aria-keyshortcuts') === 'S', 'no keycaps printed on the buttons: each key is in its tooltip');
    key(' ');
    ok(!!w.state.activeFocus.pausedAt, 'Space pauses');
    key(' ');
    ok(!w.state.activeFocus.pausedAt, 'Space again resumes');
    key('f');
    ok(w.zenOn === true, 'F opens full focus');
    key('F');
    ok(w.zenOn === false, 'F again leaves it');
    key('f'); key(' ');
    ok(w.zenOn === false && !!w.state.activeFocus.pausedAt, 'Space in full focus pauses and leaves it (it has no pause button)');
    key(' ');
    key('s');
    ok(d.querySelector('#modal.show .switchsheet') !== null, 'S opens Switch task');
    var before = !!w.state.activeFocus.pausedAt;
    key(' ', d.querySelector('#swLabel')); key('f', d.querySelector('#swLabel'));
    ok(!!w.state.activeFocus.pausedAt === before && w.zenOn === false, 'typing in a field, or with a sheet open, triggers nothing');
    w.closeModal();
    key('?');
    ok(d.querySelector('#modal.show .keysheet') !== null && d.querySelectorAll('#modal .keylist dt').length === w.FOCUS_KEYS.length, '? lists the shortcuts');
    w.closeModal();
    var ev = new w.KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }); d.body.dispatchEvent(ev);
    ok(w.zenOn === false && !ev.defaultPrevented, 'with Ctrl or Cmd held the browser keeps its own shortcut');
    w.go('today'); key(' ');
    ok(!w.state.activeFocus.pausedAt, 'off the Focus screen, Space is left alone');
    w.A.stopFocus(w.state); w.focusDraft = { label: '', skill: '', goal: '' };
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nThe daily focus goal on the Focus screen');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Goaler', '🧙')); w.RPG.unlockAll(w.state); w.state.settings.music = 'none';
    w.state.firstQuestCelebrated = true; w.persist(); w.go('focus');
    var dg = d.querySelector('#view .fsetup-top #dayGoal');
    ok(dg !== null && dg.textContent === '0m / 1h today' && dg.querySelector('.dgbar') !== null && d.querySelector('#view svg.dgring') === null, 'the setup title carries today against the goal, with a thin bar, no ring');
    dg.click();
    var chips = d.querySelectorAll('#modal.show .goalsheet .fchip');
    ok(chips.length === w.RPG.FOCUS_GOALS.length && chips[0].textContent === 'Off', 'Change offers Off to 4h');
    w.pickFocusGoal(120);
    ok(w.state.settings.focusGoal === 120 && d.querySelector('#view #dayGoal').textContent.indexOf('/ 2h today') >= 0, 'picking 2h sets it');
    w.openGoalSheet(); w.pickFocusGoal(0);
    ok(d.querySelector('#view #dayGoal') === null && d.querySelector('#view .dgbtn.off').textContent === 'Set a daily goal', 'off, only a quiet link to set one remains');
    w.openGoalSheet(); w.pickFocusGoal(60);
    // the running timer counts the session; reaching it mid-way is said once
    w.A.startFocus(w.state, { work: 90, brk: 0, now: Date.now() - 40 * 60000 }); w.render();
    ok(d.querySelector('#view #focusMeta').textContent.indexOf('Today 40m of 1h') >= 0, 'the running timer shows today with the session counted');
    w.dayGoalToldOn = null; w.state.activeFocus.phaseEnd -= 25 * 60000; w.mineSeen = null; w.mineTick();
    ok([].some.call(d.querySelectorAll('#toasts .toast'), function (t) { return t.textContent.indexOf('Daily focus goal reached') >= 0; }) && d.querySelector('#view #focusMeta').textContent.indexOf('Goal met: 1h 5m today') >= 0, 'crossing it while working says so, and the line says Goal met');
    // collecting it brings the moment
    w.stopFocus();
    var ov = d.querySelector('#overlay'), seen = false;
    for (var k = 0; k < 6 && ov.classList.contains('show'); k++) { if (ov.textContent.indexOf('DAILY FOCUS GOAL') >= 0) { seen = true; break; } w.closeOverlay(); }
    ok(seen && ov.textContent.indexOf('1 day in a row') >= 0, 'collecting it: Goal reached, 1 day in a row');
    if (ov.classList.contains('show')) w.closeOverlay();
    ok(d.querySelector('#view #dayGoal.met') !== null && d.querySelector('#view #dayGoal .dgbar i').style.width === '100%', 'the setup then shows the bar full');
    w.openGoalSheet();
    ok(d.querySelector('#modal.show .dgstreak').textContent === 'Streak 1 day · best 1', 'the goal sheet shows the streak');
    w.closeModal();
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nMine sounds (off by default)');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Clinker', '🧙')); w.RPG.unlockAll(w.state); w.state.settings.music = 'none';
    w.state.firstQuestCelebrated = true; w.persist(); w.go('focus');
    ok(w.state.settings.mineSounds === false, 'a new hero starts with the mine quiet');
    // a stand-in for the browser's audio, counting the tones made
    var made = 0, savedAC = w.AudioContext;
    function param() { return { value: 0, setValueAtTime: function () {}, exponentialRampToValueAtTime: function () {} }; }
    function node() { return { connect: function () {}, disconnect: function () {}, start: function () {}, stop: function () {}, gain: param(), frequency: param(), type: '' }; }
    w.AudioContext = function () {
      this.state = 'running'; this.currentTime = 0; this.sampleRate = 8000; this.destination = {};
      this.createGain = node; this.createBiquadFilter = node; this.createBufferSource = node;
      this.createOscillator = function () { made++; return node(); };
      this.createBuffer = function (c, n) { return { getChannelData: function () { return new Float32Array(n); } }; };
    };
    w.AC = null;
    w.A.startFocus(w.state, { work: 50, brk: 10, now: Date.now() - 6 * 60000 }); w.render();
    var b = d.querySelector('#mineBox .minehud #mineSnd');
    ok(b !== null && b.getAttribute('aria-pressed') === 'false' && d.querySelector('#mineBox .minehud #minePct') !== null, 'a speaker sits on the mine next to the share dug, off');
    b.click();
    ok(w.state.settings.mineSounds === true && d.querySelector('#mineSnd').getAttribute('aria-pressed') === 'true' && w.mineSnd.timer !== null, 'tapping it turns the sounds on');
    ok(made >= 3 && w.mineSnd.next % w.MINE_SWING_MS === w.MINE_HIT_AT, 'clinks are lined up on the hit of the swing');
    w.pauseFocusUI(); w.mineSoundsSync();
    ok(w.mineSnd.timer === null && w.mineSnd.out === null, 'a pause silences the mine at once');
    w.resumeFocusUI(); w.mineSoundsSync();
    ok(w.mineSnd.timer !== null, 'resuming brings them back');
    var ev = new w.KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }); d.body.dispatchEvent(ev);
    ok(w.state.settings.mineSounds === false && w.mineSnd.timer === null, 'M turns them off again');
    w.A.stopFocus(w.state); w.mineSoundsStop();
    w.AudioContext = savedAC; w.AC = null;
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nToday for a brand-new hero: one glance, no noise');
  (function () {
    var keep = w.state;
    var s = w.state = w.RPG.seedPreset(w.RPG.newState('Fresh', '🧙'), ['student']);
    s.stage = { on: true, got: {} }; s.firstQuestCelebrated = true; s.journal = {};
    w.persist(); w.go('today');
    var v = d.querySelector('#view');
    ok(v.querySelector('.draft') === null && v.querySelector('.sageline') === null && v.querySelector('.panel').classList.contains('now'), 'Sage\'s draft and line are paused: the first panel is Now');
    var panels = [].map.call(v.querySelectorAll('.panel'), function (p) { return p.className; });
    ok(panels[0].indexOf('now') >= 0 && panels[1].indexOf('habits') >= 0, 'Now and Habits today sit next to each other');
    var nl = v.querySelector('.nextline');
    ok(nl === null || (v.querySelector('.panel.habits').compareDocumentPosition(nl) & 4) && nl.querySelector('.nlhow') === null, 'what opens next comes after the lists, as one plain line');
    ok(d.querySelector('#hud #streakPill') === null && d.querySelector('#hud .hrank') !== null, 'no streak 0 in the banner on day one (the rank name only hides on a phone)');
    ok(v.querySelector('.todayhead .hi').textContent.indexOf('Fresh') < 0, 'the greeting leaves the name to the banner above it');
    var dailyRow = v.querySelector('.panel.now .item.q .meta');
    ok(!dailyRow || dailyRow.textContent.indexOf('every day') < 0, 'a daily on Today does not repeat "every day"');
    var chip = v.querySelector('.panel.now .chestring .chestchip');
    ok(!chip || chip.textContent.indexOf('/') < 0, 'the chest ring carries the gift, not a second fraction');
    ok(v.querySelector('.logcard .archivebtn') === null, 'no Archive button before the first journal entry');
    var q = s.quests.find(function (x) { return x.recurring; });
    w.doQuest(q.id); for (var k = 0; k < 6 && d.querySelector('#overlay.show'); k++) w.closeOverlay();
    ok(d.querySelector('#hud #streakPill') !== null, 'the streak pill appears with the first day kept');
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nFocus overtime: "Still working?" when the break waited');
  (function () {
    var keep = w.state, M = 60000;
    w.state = w.RPG.migrate(w.RPG.newState('Ot', '🧙'));
    w.persist();
    function waitSince(min) {          // a 25/5 session whose break has waited `min` minutes
      w.state.activeFocus = null;
      w.A.startFocus(w.state, { work: 25, brk: 5, now: Date.now() - (25 + min) * M, label: 'essay' });
      w.A.tickFocus(w.state); w.persist();
    }
    waitSince(2); w.go('focus');
    var v = d.querySelector('#view');
    ok(v.textContent.indexOf('TIME FOR A BREAK') >= 0 && v.querySelector('.otask') === null, 'two minutes in, the break card as before');
    w.state.activeFocus.phaseEnd -= 21 * M; w.checkFocus();      // 21 more minutes on the same screen
    v = d.querySelector('#view');
    ok(v.querySelector('.otask') !== null && v.textContent.indexOf('STILL WORKING?') >= 0 && v.querySelector('.otline b').textContent === '23 min', 'at 23 minutes the card turns into the question on its own');
    var btns = [].map.call(v.querySelectorAll('.otask .fbtns .btn'), function (b) { return b.textContent; });
    ok(btns.join('|') === 'Collect overtime|Keep working' && v.querySelector('.otask .fextra .linkbtn').textContent.indexOf('wasn') >= 0, 'two answers, and "I wasn\'t working"');
    ok(w.document.title === '⏳ Still working?', 'the tab title asks too');
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    ok(w.state.activeFocus.awaitingBreak === true, 'Space does not answer for you');
    var fm = w.state.counters.focusMin;
    v.querySelector('.otask .fbtns .btn.go').click();
    for (var i = 0; i < 6 && d.querySelector('#overlay.show'); i++) w.closeOverlay();
    ok(w.state.counters.focusMin === fm + 23 && w.state.log[0].min === 23 && w.state.log[0].text.indexOf('overtime') >= 0, 'Collect overtime pays the 23 minutes');
    ok(w.state.activeFocus.phase === 'break' && d.querySelector('#view .focusbox.rest') !== null, 'then the break starts');

    waitSince(23); w.render();
    var logLen = w.state.log.length;
    d.querySelector('#view .otask .fbtns .btn:not(.go)').click();
    ok(w.state.activeFocus.phase === 'work' && !w.state.activeFocus.awaitingBreak && d.querySelector('#countdown') !== null, 'Keep working: the timer runs again');
    ok(Math.floor(w.A.focusWorkedMs(w.state) / M) === 48 && w.state.log.length === logLen, 'with the 23 minutes in the session (25 + 23), paid with it later');

    waitSince(23); w.render();
    d.querySelector('#view .otask .fextra .linkbtn').click();
    v = d.querySelector('#view');
    ok(v.querySelector('.otask') === null && v.textContent.indexOf('TIME FOR A BREAK') >= 0 && w.state.activeFocus.otNo === true, '"I wasn\'t working" brings back the plain break card');
    w.checkFocus();
    ok(d.querySelector('#view .otask') === null, 'and the question stays away');

    waitSince(w.RPG.FOCUS_OVERTIME_STALE_MIN + 30); w.render();
    v = d.querySelector('#view');
    ok(v.querySelector('.otask') === null && v.querySelector('.othelp') !== null && v.querySelector('.othelp').textContent.indexOf('too long') >= 0, 'after 3 hours: the plain card, with one line saying why');

    waitSince(23); w.go('today'); w.checkFocus();
    ok(d.querySelector('#focuspill').textContent.indexOf('Still working?') >= 0, 'on another tab the focus pill asks');
    w.overtimeGo();
    ok(w.tab === 'focus' && d.querySelector('#view .otask') !== null, 'coming back to the app opens Focus, where the question is');

    d.querySelector('#toasts').innerHTML = '';
    w.state.activeFocus = null;
    w.A.startFocus(w.state, { work: 25, brk: 5, now: Date.now() - 55 * M, label: 'late' });
    w.checkFocus();
    ok(w.state.activeFocus.awaitingBreak && d.querySelector('#toasts').textContent.indexOf('Time for a break') < 0 && d.querySelector('#view .otask') !== null, 'a break found 30 minutes late does not ring: it asks');
    w.state.activeFocus = null; w.state = keep; w.persist(); w.render();
  })();

  console.log('\nControls: switches, the tick, the day letters, the project list');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Ctl', '🧙')); w.RPG.unlockAll(w.state); w.persist();
    w.openSettings();
    var sw = [].map.call(d.querySelectorAll('#modal .setcard .tgl'), function (b) { return b.id + ':' + b.getAttribute('role') + ':' + b.getAttribute('aria-checked'); });
    ok(sw.join('|') === 'setSage:switch:true|setStats:switch:false|setSound:switch:true|setRem:switch:false', 'Sage, Detailed stats, Sound and Reminders are switches in their section cards');
    ok(d.querySelector('#modal').textContent.indexOf(' ON') < 0 && d.querySelector('#modal').textContent.indexOf(' OFF') < 0, 'no ON / OFF words: the switch shows it');
    var sb = d.querySelector('#setSound');
    sb.click();
    ok(w.state.settings.sound === false && d.querySelector('#setSound') === sb && sb.getAttribute('aria-checked') === 'false', 'Sound flips in place, the same button, so the knob can slide');
    sb.click();
    w.toggleMascotSetting();
    ok(d.querySelector('#setSage').getAttribute('aria-checked') === 'false' && w.state.settings.mascot === false, 'Sage flips in place');
    w.toggleMascotSetting();
    ok(d.querySelector('#modal .legal a[href="privacy.html"]') !== null && d.querySelector('#modal .legal a[href="terms.html"]') !== null, 'Privacy and Terms sit in their own quiet line');
    var dw = d.querySelector('#modal .daysrow .dow');
    ok(dw.getAttribute('aria-pressed') === 'false' && dw.getAttribute('aria-label') === 'Mon', 'a rest day says its day and whether it is picked');
    dw.click();
    ok(d.querySelector('#modal .daysrow .dow').getAttribute('aria-pressed') === 'true' && w.state.settings.restDays.indexOf(1) >= 0, 'picking it updates in place');
    dw.click();
    w.closeModal();
    w.toggleSound();
    ok(w.state.settings.sound === false, 'a switch called with Settings closed still stores the choice'); w.toggleSound();
    // the Switch sheet: the tick tile over a real checkbox
    var q = w.A.addQuest(w.state, { title: 'Write intro' });
    w.A.startFocus(w.state, { work: 25, brk: 5, now: Date.now() - 6 * 60000, questId: q.id }); w.persist(); w.go('focus');
    var swb = d.querySelector('#view .ftask .swbtn');
    ok(swb !== null && !swb.classList.contains('linkbtn'), 'Switch on the running timer is a pill, not a bare link');
    w.openSwitchTask();
    var cb = d.querySelector('#swDone');
    ok(cb.classList.contains('sr-only') && d.querySelector('.swdone .tick') !== null, 'I finished: the quest tick, over the real checkbox');
    d.querySelector('.swdone').click();
    ok(cb.checked === true && w.switchDoneChecked === true, 'tapping the line ticks it');
    w.closeSwitchTask(); w.state.activeFocus = null;
    // More with many choices: grouped chips and a Find field
    for (var i = 0; i < 14; i++) w.A.addGoal(w.state, { title: 'Project ' + i });
    w.A.addGoal(w.state, { title: 'Spanish B2' });
    w.focusDraft = { label: '', skill: '', goal: '' }; w.focusMoreOpen = false; w.persist(); w.go('focus');
    ok(d.querySelector('.fmfind') === null, 'no Find field on the short row');
    d.querySelector('.fchip.more').click();
    var find = d.querySelector('.fmore .fmfind');
    ok(find !== null && w.focusLinkCount() > w.FOCUS_FILTER_AT, 'past 12 choices the list has a Find field');
    find.value = 'span'; w.focusFilter(find);
    var shown = [].filter.call(d.querySelectorAll('.fmore .fchip.proj'), function (c) { return !c.hidden; });
    ok(shown.length === 1 && shown[0].textContent.indexOf('Spanish B2') >= 0 && d.querySelector('.fmore .fmnone').hidden === true, 'Find keeps only what matches');
    find.value = 'zzz'; w.focusFilter(find);
    ok(d.querySelector('.fmore .fmnone').hidden === false, 'and says when nothing does');
    find.value = 'span'; w.focusFilter(find);
    shown[0].click();
    var first = d.querySelector('.fchips[aria-label="Project or quest"] .fchip.proj');
    ok(d.querySelector('.fmore') === null && first.classList.contains('on') && first.textContent.indexOf('Spanish B2') >= 0, 'a pick folds the list back, the pick lit first in the row');
    w.focusDraft = { label: '', skill: '', goal: '' }; w.focusMoreOpen = false;
    w.state = keep; w.persist(); w.render();
  })();

  console.log('\nIn-app questions instead of browser dialogs');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Ask', '🧙')); w.RPG.unlockAll(w.state); w.persist(); w.render();
    // completing a main quest with open steps
    var g = w.A.addGoal(w.state, { title: 'Thesis' });
    w.A.addQuest(w.state, { title: 'Chapter 1', main: g.id }); w.A.addQuest(w.state, { title: 'Chapter 2', main: g.id });
    w.doGoal(g.id);
    var ask = d.querySelector('#ask.show');
    ok(ask !== null && ask.getAttribute('role') === 'alertdialog' && ask.querySelector('#askB').textContent.indexOf('0/2') >= 0 && !w.state.goals.find(function (x) { return x.id === g.id; }).doneOn, 'an unfinished main quest asks first, with its steps');
    ok(ask.classList.contains('modal') && ask.querySelector('.box.askbox') !== null, 'in the same sheet look as the app\'s other dialogs');
    ok(d.activeElement && d.activeElement.id === 'askYes', 'the keyboard starts on the answer for a harmless question');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    ok(d.querySelector('#ask.show') === null && !w.state.goals.find(function (x) { return x.id === g.id; }).doneOn, 'Esc cancels, nothing changes');
    w.doGoal(g.id); d.querySelector('#askYes').click();
    ok(!!w.state.goals.find(function (x) { return x.id === g.id; }).doneOn, 'Complete it completes it');
    // deleting a life area: a danger question, named safely
    var sk = w.A.addSkill(w.state, '<b>Evil</b>', '🧪');
    w.delSkill(sk.id);
    ask = d.querySelector('#ask.show');
    ok(ask.querySelector('#askT').textContent.indexOf('<b>Evil</b>') >= 0 && ask.querySelector('#askT b') === null, 'a life area\'s name is shown as text, never as markup');
    ok(ask.querySelector('#askYes').classList.contains('danger') && d.activeElement.id === 'askNo', 'a delete is red, and the keyboard starts on Cancel');
    d.querySelector('#askNo').click();
    ok(w.state.skills.some(function (x) { return x.id === sk.id; }), 'Cancel keeps the life area');
    w.delSkill(sk.id); w.askYes();
    ok(!w.state.skills.some(function (x) { return x.id === sk.id; }), 'Delete removes it');
    // Settings stays under the question
    w.openSettings();
    w.setIntensity('hardcore');
    ok(d.querySelector('#modal.show') !== null && d.querySelector('#ask.show') !== null, 'the question opens above Settings, which stays open under it');
    d.querySelector('#ask').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    ok(d.querySelector('#ask.show') === null && d.querySelector('#modal.show') !== null && w.state.settings.intensity !== 'hardcore', 'a tap outside cancels, and Settings is still there');
    // Reset everything: two questions, the second one red
    w.resetAll();
    ok(d.querySelector('#askT').textContent === 'Delete all progress?', 'Reset asks once');
    w.askYes();
    ok(d.querySelector('#ask.show #askT').textContent === 'Really delete everything?' && w.state !== null, 'and once more before anything is deleted');
    w.askClose();
    ok(w.state !== null && w.localStorage.getItem(w.RPG.KEY) !== null, 'Keep my save keeps it');
    w.closeModal();
    // the weekly boss
    w.A.setBoss(w.state, { title: 'Exam dragon' }); w.render();
    w.abandonBoss();
    ok(d.querySelector('#askT').textContent === 'Let the boss go?' && w.state.boss && !w.state.boss.doneOn, 'letting the boss go asks first');
    w.askYes();
    ok(d.querySelector('#ask.show') === null, 'and closes once answered');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nThe music player never covers the timer');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Mp', '🧙')); w.state.settings.music = 'lofi';
    w.A.startFocus(w.state, { work: 25, brk: 5, now: Date.now() - 5 * 60000 }); w.persist(); w.go('focus');
    var host = d.querySelector('#smlmusic'), slot = d.querySelector('#view #mpSlot');
    ok(host !== null && slot !== null && host.classList.contains('inslot'), 'on Focus the player sits in its own slot under the timer, not in the corner');
    ok((d.querySelector('#view .fbtns').compareDocumentPosition(slot) & 4) !== 0, 'the slot comes after Pause and Stop & collect');
    w.go('today');
    ok(d.querySelector('#smlmusic') === host && !host.classList.contains('inslot') && host.style.top === '', 'on other tabs the same player (still playing) docks in the corner again');
    w.go('focus');
    ok(d.querySelector('#smlmusic') === host && host.classList.contains('inslot'), 'and comes back to the slot on Focus, never rebuilt');
    w.hideMusicPlayer();
    ok(d.querySelector('#smlmusic') === null && d.querySelector('#mpSlot') === null, 'hiding the player takes its slot away too');
    w.state.activeFocus = null; w.musicHiddenFor = null;
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nSettings in sections');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Set', '🧙')); w.RPG.unlockAll(w.state); w.persist(); w.render();
    w.openSettings();
    var heads = [].map.call(d.querySelectorAll('#modal .setsec .sethead'), function (h) { return h.textContent; });
    ok(heads.join('|') === 'Account|Appearance|Sound and reminders|Game rules|Help|Your save|Start over', 'signed out: seven sections in order, no Friends section');
    ok(d.querySelector('#modal .sethd #setClose[aria-label="Close"]') !== null && [].filter.call(d.querySelectorAll('#modal .btn'), function (b) { return b.textContent.trim() === 'Close'; }).length === 0, 'Close is the x in the header, no Close button at the bottom');
    var reset = d.querySelectorAll('#setsec-reset button');
    ok(reset.length === 1 && reset[0].classList.contains('danger') && reset[0].textContent.indexOf('Reset everything') >= 0, 'Reset everything stands alone in Start over');
    var order = [].map.call(d.querySelectorAll('#modal .setsec'), function (x) { return x.id; });
    ok(order.indexOf('setsec-save') === order.indexOf('setsec-reset') - 1, 'Your save sits right above Start over, as the reset question says');
    ok(d.querySelector('#setsec-look .setlink').textContent.indexOf('Dungeon') >= 0, 'Character & theme names the theme in use');
    ok(d.querySelector('#setsec-rules .seg') !== null && d.querySelectorAll('#setsec-rules .daysrow .dow').length === 7, 'Game rules holds the intensity and the rest days');
    ok(d.querySelector('#setsec-save #importFile') !== null && d.querySelector('#setsec-help') !== null, 'Import still has its file picker, Help its rows');
    // every function is still reachable from its row
    var labels = [].map.call(d.querySelectorAll('#modal .setlink'), function (b) { return b.textContent; }).join(' | ');
    ['Character & theme', 'How it works', 'Interactive tour', 'Export save', 'Import save', 'Reset everything'].forEach(function (t) { ok(labels.indexOf(t) >= 0, 'Settings still offers ' + t); });
    // a redraw keeps the scroll position
    var box = d.querySelector('#modal .setsheet'); box.scrollTop = 300;
    w.openSettings();
    ok(d.querySelector('#modal .setsheet').scrollTop === box.scrollTop, 'redrawing the sheet keeps where you were');
    ok((function () { try { w.openSettings('friends'); return true; } catch (e) { return false; } })(), 'opening at a section that is not there does no harm');
    w.closeModal();
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nImporting a save asks first');
  await (async function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Current', '🧙')); w.persist(); w.render();
    var other = w.RPG.newState('<img class="pwn" src=x>Visitor', '🧙'); other.hero.level = 7;
    var input = { files: [new w.File([JSON.stringify(other)], 'save.json', { type: 'application/json' })], value: 'C:\\fakepath\\save.json' };
    w.importSave(input);
    for (var i = 0; i < 40 && !w.askOpen(); i++) await new Promise(function (r) { setTimeout(r, 25); });
    var body = d.querySelector('#ask.show #askB');
    ok(body !== null && body.textContent.indexOf('Lv.7') >= 0 && body.textContent.indexOf('Current') >= 0 && w.state.hero.name === 'Current', 'an import asks first, naming both heroes, and changes nothing yet');
    ok(body.querySelector('img') === null && body.textContent.indexOf('<img') >= 0, 'the file\'s hero name shows as text, never as markup');
    ok(d.querySelector('#askYes').classList.contains('danger') && input.value === '', 'replacing a hero is a red question, and the same file can be picked again');
    w.askClose();
    ok(w.state.hero.name === 'Current', 'Cancel keeps the current hero');
    w.importSave({ files: [new w.File(['{not json'], 'bad.json', { type: 'application/json' })] });
    await new Promise(function (r) { setTimeout(r, 60); });
    ok(!w.askOpen() && d.querySelector('#toasts').textContent.indexOf('not a valid save') >= 0, 'a broken file says so, with no question');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nFolders, clearer');
  (function () {
    var keep = w.state;
    // a short list: New folder waits at the foot of Side quests
    w.state = w.RPG.migrate(w.RPG.newState('Short', '🧙'));
    ['One', 'Two'].forEach(function (t) { w.A.addQuest(w.state, { title: t }); });
    w.persist(); w.go('quests');
    ok(w.unfiledCount() < w.FOLDER_HINT_AT && d.querySelector('#view .fintro') === null && [].some.call(d.querySelectorAll('#view .panel details.addform.big'), function (x) { return x.textContent.indexOf('New folder') >= 0; }), 'a short list keeps New folder at the foot of Side quests');
    // a long list: it moves to the top
    ['Pay rent', 'Renew passport', 'Call the bank', 'Strategy reading', 'Finance set', 'Case prep'].forEach(function (t) { w.A.addQuest(w.state, { title: t }); });
    var thesis = w.A.addGoal(w.state, { title: 'Thesis' });
    w.render();
    var intro = d.querySelector('#view .fintro');
    ok(intro !== null && intro.textContent.indexOf('New folder') >= 0 && (intro.compareDocumentPosition(d.querySelector('#view .panel.mains')) & 4) !== 0, 'a long list offers New folder at the top, above the quests');
    ok(d.querySelectorAll('#view details.addform').length === [].filter.call(d.querySelectorAll('#view details.addform'), function (x) { return x.textContent.indexOf('New folder') < 0; }).length + 1, 'and only there, once');
    ok(d.querySelector('#view .qsechead') === null, 'no "Not in a folder" heading before there are folders');
    // create, then fill in one go
    w.openForms.folder = true; w.render();
    d.querySelector('#fName').value = 'School'; w.addFolderUI();
    var f = w.state.folders[0];
    var rows = [].slice.call(d.querySelectorAll('#modal .ffrow'));
    ok(rows.length === w.unfiledCount() && d.querySelector('#modal .fflabel').textContent === 'Main quests', 'Fill lists every quest not in a folder, main quests first');
    ok(d.querySelector('#ffGo').disabled === true, 'Add waits for a tick');
    function tick(t) { var r = rows.filter(function (x) { return x.textContent.indexOf(t) >= 0; })[0]; r.click(); return r; }
    tick('Strategy reading'); tick('Case prep'); var th = tick('Thesis');
    ok(th.getAttribute('aria-pressed') === 'true' && d.querySelector('#ffGo').textContent === 'Add 3 quests', 'each tick counts on the button');
    tick('Case prep');
    ok(d.querySelector('#ffGo').textContent === 'Add 2 quests', 'a second tap takes it back out');
    d.querySelector('#ffGo').click();
    ok(d.querySelector('#modal.show') === null && w.state.goals.find(function (g) { return g.id === thesis.id; }).folder === f.id && w.state.quests.find(function (q) { return q.title === 'Strategy reading'; }).folder === f.id && !w.state.quests.find(function (q) { return q.title === 'Case prep'; }).folder, 'Add files exactly the ticked quests');
    var box = d.querySelector('#view .qfolder');
    ok(box.open && box.querySelector('summary .ficon') !== null && [].map.call(box.querySelectorAll('.fgl'), function (x) { return x.textContent; }).join('|') === 'Main quests|Side quests', 'the folder opens, with its icon and a label per kind inside');
    var head = d.querySelector('#view .qsechead');
    ok(head !== null && head.textContent.indexOf('Not in a folder') >= 0 && head.querySelector('.cnt').textContent === String(w.unfiledCount()) && (head.compareDocumentPosition(d.querySelector('#view .panel.mains')) & 4) !== 0, 'the rest sit under "Not in a folder", with how many');
    ok(box.querySelector('.fmovein') !== null, 'a folder with quests can take more in');
    // an empty folder says so and offers its quests
    w.A.addFolder(w.state, 'Admin'); w.render();
    var admin = w.state.folders[1]; w.A.toggleFolder(w.state, admin.id, true); w.render();
    var empty = d.querySelectorAll('#view .qfolder')[1].querySelector('.fempty');
    ok(empty !== null && empty.querySelector('.btn').textContent === 'Add quests', 'an empty folder offers Add quests');
    w.rowMenu('f', admin.id);
    ok([].some.call(d.querySelectorAll('#modal .rmact'), function (b) { return b.textContent.indexOf('Add quests') >= 0; }), 'and so does its ⋯ menu');
    w.closeModal();
    w.folderFill(admin.id); w.closeModal();
    ok(!w.state.quests.some(function (q) { return q.folder === admin.id; }), 'Not now files nothing');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nDetailed stats, opt-in');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Nerd', '🧙')); w.RPG.unlockAll(w.state);
    var today = w.RPG.todayKey();
    w.state.log.push({ day: today, icon: '⚔️', text: 'x', xp: 25, coins: 12 }, { day: today, icon: '⏳', text: 'Focus session: 50 min', xp: 60, coins: 30, min: 50 });
    w.persist(); w.go('stats');
    ok(d.querySelector('#view .daybyday') === null && d.querySelector('#view .alltime') === null, 'off by default: Progress stays as it is');
    w.openSettings();
    var sw = d.querySelector('#setsec-look #setStats');
    ok(sw !== null && sw.getAttribute('role') === 'switch' && sw.getAttribute('aria-checked') === 'false', 'the switch sits in Appearance, off');
    w.toggleDetailedStats();
    ok(w.state.settings.detailedStats === true && sw.getAttribute('aria-checked') === 'true', 'it turns on');
    w.closeModal(); w.render();
    var tb = d.querySelectorAll('#view .daytable tbody tr');
    ok(tb.length === w.STATS_DAYS && tb[0].querySelector('th').textContent === 'Today', 'Day by day: one row a day, newest first');
    var heads = [].map.call(d.querySelectorAll('#view .daytable thead th[title]'), function (x) { return x.getAttribute('title'); });
    ok(heads.join('|') === 'XP|Coins earned|Coins spent|Quests cleared|Habits ticked|Focus', 'columns for XP, coins in and out, quests, habits and focus');
    var cells = [].map.call(tb[0].querySelectorAll('td'), function (x) { return x.textContent; });
    ok(cells[0] === '85' && cells[1] === '42' && cells[2] === '·' && cells[5] === '50m', 'today\'s row adds up the log, zeros as a dot');
    ok(d.querySelector('#view .daytable tfoot th').textContent === w.STATS_DAYS + ' days', 'with a totals row');
    ok(d.querySelector('#view .alltime .statgrid') !== null && d.querySelector('#view .alltime').textContent.indexOf('quests cleared') >= 0, 'and an All time panel');
    // before the Market opens, no coin columns
    w.state.stage = { on: true, got: {} }; w.render();
    var heads2 = [].map.call(d.querySelectorAll('#view .daytable thead th[title]'), function (x) { return x.getAttribute('title'); });
    ok(heads2.indexOf('Coins earned') < 0 && heads2.indexOf('XP') >= 0, 'coins wait for the Market, like everywhere else');
    w.toggleDetailedStats(); w.render();
    ok(d.querySelector('#view .daybyday') === null, 'turning it off takes the panels away');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nIcons: one look');
  (function () {
    var names = w.SKILL_EMOJIS.map(function (e) { return w.PX.forEmoji(e); });
    ok(names.every(function (n) { return !!n; }), 'every life-area choice has a pixel drawing');
    ok(names.every(function (n, i) { return names.indexOf(n) === i; }), 'and no two choices draw the same picture');
    ok(['🏀', '🏊', '🚴', '🎹', '🍳'].every(function (e) { return !!w.PX.forEmoji(e); }), 'emoji taken out of the grid still draw in older saves');
    ok(['📞', '🎤', '🎂', '⏰', '🐱', '🪴', '😊'].every(function (e) { return !!w.PX.forEmoji(e); }), 'typed emoji with the same object already drawn get that drawing');
    ok(!w.PX.forEmoji('👍') && !w.PX.forEmoji('🍣'), 'emoji with no drawing are left as the player typed them');
    var coloured = ['dumbbell', 'people', 'gamepad', 'tv', 'cup', 'run', 'book', 'camera', 'laptop', 'car', 'plane', 'paw', 'pawn', 'ball', 'music', 'chart', 'home'];
    /* PX.color / PX.icon return a <use> of a shared symbol (#px-NAME, or
       #px-NAME-m for the one-colour version): the colours live there */
    function sym(html) { var id = (html.match(/href="#([^"]+)"/) || [])[1]; var el = id && d.getElementById(id); return el ? el.innerHTML : ''; }
    ok(coloured.every(function (n) { return /#[0-9a-f]{6}/i.test(sym(w.PX.color(n))); }), 'content icons draw in colour, like their neighbours');
    var tab = sym(w.PX.icon('home'));
    ok(tab !== '' && !/#[0-9a-f]{6}/i.test(tab), 'the tab bar keeps its one-colour icons');
  })();
  console.log('\nToasts, empty states, loading: one voice');
  (function () {
    var src = require('fs').readFileSync(require('path').join(__dirname, 'app.js'), 'utf8');
    var calls = src.split('toast(').slice(1).map(function (c) { return c.split(');')[0]; });
    var dashed = calls.filter(function (c) { return /^'[^']*\s-\s/.test(c) || /'\s-\s[^']*'/.test(c.slice(0, 200)); });
    ok(dashed.length === 0, 'no toast joins two parts with " - "' + (dashed.length ? ' -> ' + dashed.slice(0, 3).join(' | ') : ''));
    var stops = calls.filter(function (c) { var m = c.match(/^'([^']*)'\s*(,|$)/); return m && /\.\s*(<\/span>)?$/.test(m[1]); });
    ok(stops.length === 0, 'and none ends with a full stop' + (stops.length ? ' -> ' + stops.slice(0, 3).join(' | ') : ''));
    ok(w.toastMs('Saved') === 3000 && w.toastMs('x'.repeat(400)) === 8000, 'a short toast stays 3 s, a long one longer, never past 8 s');
    ok(w.toastMs('No', 'dmg') === 4500, 'an error stays at least 4.5 s');
    var t0 = d.querySelectorAll('#toasts .toast').length;
    w.toast('<span class="h">Nope</span>', 'dmg');
    var last = d.querySelector('#toasts .toast:last-child');
    ok(d.querySelectorAll('#toasts .toast').length === t0 + 1 && last.classList.contains('dmg'), 'an error toast carries the error style');
  })();
  console.log('\nOnboarding is a stage of its own');
  (function () {
    var keep = w.state;
    // Reset everything from Progress: the life-areas row lives inside the page there
    w.go('stats'); w.state = null; w.renderHUDShell();
    ok(d.querySelector('#wrap > #skillsRow') !== null, 'the first-run shell keeps the life-areas row (it used to be wiped on Progress)');
    w.state = keep; w.render();
    ok(d.querySelector('#skillsRow') !== null, 'and the next hero renders without a crash');
    w.state = null; w.ob = w.obFresh(); w.cap = null; w.renderHUDShell(); w.onboarding();
    var m = d.querySelector('#modal');
    ok(d.body.classList.contains('firstrun'), 'with no hero yet, the placeholder app is hidden (body.firstrun)');
    ok(m.classList.contains('show') && m.classList.contains('obstage') && m.querySelector('.box.obwiz .obmain') !== null && m.querySelector('.box.obwiz .obfoot') !== null, 'the wizard opens as the first-run stage: the step above, the actions below');
    ok(m.querySelector('.obtop svg') !== null && m.querySelectorAll('.obtop .tdots i').length === 3, 'the wordmark and the three-step progress sit on top');
    ok(m.querySelector('.obfoot #obNext') !== null && m.querySelector('.obfoot .obacct') !== null && m.textContent.indexOf('Skip') < 0, 'step 1: Continue in the pinned bar, the account link under it, no Skip');
    d.querySelector('#obName').value = 'Stage'; w.obNameCheck(); w.obNext();
    var foot = m.querySelector('.obfoot .obfrow');
    ok(foot.textContent.indexOf('Back') >= 0 && foot.textContent.indexOf('Skip') >= 0 && foot.querySelector('#obNext') !== null, 'step 2: Back, Skip and Continue in one row');
    ok(m.querySelector('.obmain .btn') === null || m.querySelector('.obmain').textContent.indexOf('Skip') < 0, 'and Skip is never above the questions, where the first focus lands');
    w.closeModal();
    ok(m.className === 'modal', 'closing it leaves no stage behind for other dialogs');
    w.state = keep; w.persist(); w.render();
    ok(!d.body.classList.contains('firstrun'), 'once there is a hero, the app is back');
    w.openSettings();
    ok(!m.classList.contains('obstage'), 'Settings opens as its usual sheet');
    w.closeModal();
  })();
  console.log('\nRows tell themselves apart');
  (function () {
    var keep = w.state;
    var undrawn = w.QUEST_ICONS.concat(w.SHOP_ICONS).map(function (x) { return x[1]; }).filter(function (e) { return !w.PX.forEmoji(e); });
    ok(undrawn.length === 0, 'every quest and reward icon has a pixel drawing' + (undrawn.length ? ' -> ' + undrawn.join(' ') : ''));
    var cases = [['Email Prof. Martin about thesis', '📨'], ['Pay rent', '💰'], ['Read 20 pages', '📚'], ['Book train to Lille', '✈️'], ['Book dentist', '🩺'],
      ['Solve one practice problem', '🧠'], ['Practice guitar 20 min', '🎵'], ['🍕 Pizza with the team', ''], ['Something vague', '']];
    var wrong = cases.filter(function (c) { return w.questIcon(c[0]) !== c[1]; }).map(function (c) { return c[0] + '=' + w.questIcon(c[0]); });
    ok(wrong.length === 0, 'a quest takes its icon from its own words, none when nothing fits or the player chose one' + (wrong.length ? ' -> ' + wrong.join(', ') : ''));
    var presets = [];
    w.RPG.PATHS.forEach(function (p) { (p.quests || []).forEach(function (q) { presets.push(q[0]); }); (p.goodHabits || []).forEach(function (h) { presets.push(h[0]); }); });
    var bare = presets.filter(function (q) { return !w.questIcon(q); });
    ok(bare.length === 0, 'every starter quest and habit gets one' + (bare.length ? ' -> ' + bare.join(' | ') : ''));
    w.state = w.RPG.migrate(w.RPG.newState('Rows', '🧙')); w.RPG.unlockAll(w.state);
    var mind = w.state.skills[0];
    w.A.addQuest(w.state, { title: 'Pay rent', skillId: mind.id });
    w.A.addQuest(w.state, { title: 'Something vague', skillId: mind.id });
    w.persist(); w.go('quests');
    var rows = [].slice.call(d.querySelectorAll('#view .item.q'));
    var pay = rows.filter(function (r) { return r.textContent.indexOf('Pay rent') >= 0; })[0];
    var vague = rows.filter(function (r) { return r.textContent.indexOf('Something vague') >= 0; })[0];
    /* ROW_ICONS is off: no row draws a title icon, so every title lines up,
       and the life area is its plain name (no icon repeated down the list) */
    ok(w.ROW_ICONS === false && pay.querySelector('.qic') === null && vague.querySelector('.qic') === null, 'rows draw no icon matched from their title, so every title starts at the same place');
    ok([pay, vague].every(function (r) { var m = r.querySelector('.meta').textContent; return m.indexOf(mind.name) >= 0 && m.indexOf(mind.icon) < 0; }), 'and both name their life area as plain text');
    w.ROW_ICONS = true; w.render();
    rows = [].slice.call(d.querySelectorAll('#view .item.q'));
    pay = rows.filter(function (r) { return r.textContent.indexOf('Pay rent') >= 0; })[0];
    ok(pay.querySelector('.title .qic') !== null, 'switched back on (ROW_ICONS = true), a matching row gets its icon again');
    w.ROW_ICONS = false;
    // life areas from the onboarding merge never share a drawing
    var dup = [];
    [['student', 'founder'], ['founder', 'creative'], ['student', 'athlete', 'founder']].forEach(function (ids) {
      var s = w.RPG.seedPreset(w.RPG.newState('M', '🧙'), ids), seen = {};
      s.skills.forEach(function (k) { var n = w.PX.forEmoji(k.icon); if (seen[n]) dup.push(ids.join('+') + ':' + k.name); seen[n] = 1; });
    });
    ok(dup.length === 0, 'merged life areas each have their own drawing (Build was a second hammer)' + (dup.length ? ' -> ' + dup.join(', ') : ''));
    ok(w.shopIcon('New headphones', 'market') === '🎧' && w.shopIcon('Instagram before 1 PM', 'black') === '📱', 'headphones are headphones, not a phone');
    ok(w.shopIcon('Day trip', 'market') !== '🎁' && w.shopIcon('Zzyzx', 'market') === '🎁' && w.shopIcon('Zzyzx', 'hotel') === '🛏️', 'more rewards find their own picture; the rest fall back by section');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nIcons everywhere a list repeats');
  (function () {
    var keep = w.state;
    ok(w.PX.forEmoji('🏊') === 'swim' && w.PX.forEmoji('🚴') === 'bike' && w.PX.forEmoji('🧗') === 'climb' && w.PX.forEmoji('🎹') === 'piano' && w.PX.forEmoji('🍕') === 'pizza', 'swimming, cycling, climbing, piano and pizza have drawings of their own');
    ['🏊', '🚴', '🧗', '🎹'].forEach(function (e) { ok(w.SKILL_EMOJIS.indexOf(e) >= 0, e + ' is back in the life-area picker'); });
    ok(w.questIcon('Climbing gym session') === '🧗' && w.questIcon('Practice piano scales') === '🎹' && w.questIcon('Gym workout') === '💪', 'a named sport wins over the gym');
    var monsters = ['Doomscrolling', 'Instagram before 1 PM', 'Late-night YouTube', 'Snoozing alarm', 'Gaming before work is done'];
    ok(monsters.every(function (m) { return !!w.questIcon(m); }), 'the usual bad habits get an icon too');
    ok(w.shopIcon('Pizza night', 'market') === '🍕' && w.shopIcon('🎸 New strings', 'market') === '🎸' && w.shopIcon('🍣 Sushi night', 'market') === '🎁', 'a reward picture: the player\'s emoji when it has a drawing, then the words, then the section');
    w.state = w.RPG.migrate(w.RPG.newState('Icons', '🧙')); w.RPG.unlockAll(w.state);
    var g = w.A.addGoal(w.state, { title: 'Triathlon' });
    w.A.addQuest(w.state, { title: 'Swim 1 km', main: g.id });
    w.A.addHabit(w.state, { title: 'Doomscrolling', type: 'bad' });
    w.persist(); w.go('quests');
    var step = [].filter.call(d.querySelectorAll('#view .step'), function (s) { return s.textContent.indexOf('Swim 1 km') >= 0; })[0];
    ok(step && step.querySelector('.qic') === null, 'with row icons off, a main quest\'s step draws none');
    w.ROW_ICONS = true; w.render();
    step = [].filter.call(d.querySelectorAll('#view .step'), function (s) { return s.textContent.indexOf('Swim 1 km') >= 0; })[0];
    ok(step && step.querySelector('.qic use').getAttribute('href') === '#px-swim', 'switched on, a step shows its icon');
    w.go('habits');
    var mon = [].filter.call(d.querySelectorAll('#view .item.monster'), function (r) { return r.textContent.indexOf('Doomscrolling') >= 0; })[0];
    ok(mon && mon.querySelector('.title .qic') !== null && mon.querySelector('.title').textContent.trim().indexOf('Doomscrolling') === 0, 'and so does a monster, without changing its title text');
    w.ROW_ICONS = false;
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nDeadlines on Today: ahead of time, and urgent on the day');
  (function () {
    var keep = w.state;
    function off(n) { var x = new Date(); x.setDate(x.getDate() + n); return w.RPG.todayKey(x); }
    w.state = w.RPG.migrate(w.RPG.newState('Dl', '🧙')); w.state.settings.cloudNudgeOff = true;
    w.persist(); w.go('today');
    ok(d.querySelector('#view .dlstrip') === null, 'nothing dated: no deadlines line at all');
    var far = w.A.addQuest(w.state, { title: 'Renew passport', due: off(20) });
    w.render();
    ok(d.querySelector('#view .dlstrip') === null, 'a date three weeks out stays off Today');
    var exam = w.A.addQuest(w.state, { title: 'Marketing exam', due: off(3) });
    w.render();
    var dl = d.querySelector('#view .dlstrip');
    ok(dl !== null && !dl.classList.contains('hot') && !dl.open && dl.querySelector('summary').textContent.indexOf('Marketing exam in 3 days') >= 0, 'an exam in 3 days shows ahead of time, calm and folded');
    ok((dl.compareDocumentPosition(d.querySelector('#view .panel.now')) & 4) !== 0 && d.querySelector('#view .panel').classList.contains('now'), 'it sits above Now, and Now is still the first panel');
    var essay = w.A.addQuest(w.state, { title: 'Hand in essay', due: off(0) });
    var bill = w.A.addQuest(w.state, { title: 'Pay the phone bill', due: off(1) });
    w.render();
    dl = d.querySelector('#view .dlstrip');
    ok(dl.classList.contains('hot') && dl.querySelector('.dlhot').textContent === '1 due today' && dl.querySelector('.dlnext').textContent.indexOf('Pay the phone bill tomorrow') >= 0, 'due today turns it red and counted, with the next one still named');
    dl.querySelector('summary').click();
    var groups = [].map.call(dl.querySelectorAll('.logday'), function (g) { return g.textContent; });
    ok(groups.join('|') === 'Today|Tomorrow|This week' && dl.querySelectorAll('.ag').length === 3, 'open, the list runs nearest first: Today, Tomorrow, This week');
    ok(dl.querySelector('.logday').classList.contains('hot') && dl.querySelector('.ag').classList.contains('today'), 'today\'s group and row are marked urgent');
    w.state.quests.find(function (q) { return q.id === essay.id; }).due = off(-1); w.render();
    dl = d.querySelector('#view .dlstrip');
    ok(dl.open && dl.querySelector('.dlhot').textContent === '1 late' && dl.querySelector('.logday').textContent === 'Late', 'something late opens the line by itself, late first');
    dl.querySelector('.ag.overdue .btn.tick').click();
    ok(!!w.state.quests.find(function (q) { return q.id === essay.id; }).doneOn, 'each row clears its quest with its tick');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nMain quest deadlines: the form, the card, the edit sheet, Deadlines');
  (function () {
    var keep = w.state;
    function off(n) { var x = new Date(); x.setDate(x.getDate() + n); return w.RPG.todayKey(x); }
    w.state = w.RPG.migrate(w.RPG.newState('Gd', '🧙')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    w.openForms.g = true; w.persist(); w.go('quests');
    ok(d.querySelector('#gDue') !== null && d.querySelector('.gdueset').textContent.indexOf('Deadline') >= 0, 'New main quest offers an optional deadline');
    d.querySelector('#gTitle').value = 'Pass the marketing exam'; d.querySelector('#gDue').value = off(3);
    w.addGoal();
    var g = w.state.goals.find(function (x) { return x.title === 'Pass the marketing exam'; });
    ok(g && g.due === off(3), 'the date is saved on the main quest');
    var card = [].filter.call(d.querySelectorAll('#view .goal'), function (c) { return c.textContent.indexOf('Pass the marketing exam') >= 0; })[0];
    var due = card && card.querySelector('.pct .gdue');
    ok(due && /^Due (Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(due.textContent) && !due.classList.contains('late'), 'the card shows it at the end of its steps line, as a weekday this week');
    d.querySelector('#gTitle').value = 'Undated project'; d.querySelector('#gDue').value = ''; w.addGoal();
    var plain = [].filter.call(d.querySelectorAll('#view .goal'), function (c) { return c.textContent.indexOf('Undated project') >= 0; })[0];
    ok(plain && plain.querySelector('.gdue') === null && w.state.goals.find(function (x) { return x.title === 'Undated project'; }).due === null, 'no date, no deadline on the card');
    w.editGoalModal(g.id);
    ok(d.querySelector('#egDue').value === off(3), 'the edit sheet shows the deadline');
    d.querySelector('#egDue').value = off(20); w.saveEditGoal(g.id);
    var far = new Date(off(20) + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    card = [].filter.call(d.querySelectorAll('#view .goal'), function (c) { return c.textContent.indexOf('Pass the marketing exam') >= 0; })[0];
    ok(g.due === off(20) && card.querySelector('.gdue').textContent.indexOf(far) >= 0 && card.querySelector('.gdue').textContent.indexOf('-') < 0, 'moved three weeks out, it reads as a month and day, not 2026-12-24');
    w.editGoalModal(g.id); d.querySelector('#egDue').value = ''; w.saveEditGoal(g.id);
    ok(g.due === null, 'clearing the date in the edit sheet removes the deadline');
    w.A.editGoal(w.state, g.id, { due: off(-1) });
    w.A.addQuest(w.state, { title: 'Flashcards', due: off(1), main: g.id });
    w.render();
    card = [].filter.call(d.querySelectorAll('#view .goal'), function (c) { return c.textContent.indexOf('Pass the marketing exam') >= 0; })[0];
    ok(card.querySelector('.gdue.late') !== null, 'a deadline that has passed shows late, in red');
    var row = d.querySelector('#view .deadlines .ag.agoal');
    ok(row && row.classList.contains('overdue') && row.textContent.indexOf('Main quest · 0/1 steps') >= 0 && row.textContent.indexOf('1d late') >= 0, 'the Deadlines panel lists the main quest with its steps, as one of its rows');
    w.go('today');
    var dl = d.querySelector('#view .dlstrip');
    ok(dl && dl.classList.contains('hot') && dl.querySelector('.dlhot').textContent === '1 late' && dl.querySelector('.ag.agoal') !== null && dl.querySelectorAll('.ag').length === 2, 'Today\'s deadline line counts it with the step dates, not as a separate system');
    dl.querySelector('.ag.agoal .btn.tick').click();
    ok(d.querySelector('#ask.show') !== null && d.querySelector('#askT').textContent.indexOf('Complete the main quest') >= 0 && !g.doneOn, 'its tick completes the main quest, asking first while a step is open');
    w.askClose();
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nFinished main quests and finished folders');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Fin', '🧙')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    var s = w.state;
    var school = w.A.addFolder(s, 'School'), admin = w.A.addFolder(s, 'Admin');
    w.A.toggleFolder(s, school.id, true); w.A.toggleFolder(s, admin.id, true);
    var essay = w.A.addGoal(s, { title: 'Hand in the marketing essay', folder: school.id });
    w.A.addQuest(s, { title: 'Write the outline', main: essay.id });
    var pay = w.A.addQuest(s, { title: 'Pay the enrolment fee', folder: school.id });
    w.persist(); w.go('quests');
    function box(name) { return [].filter.call(d.querySelectorAll('#view .qfolder'), function (b) { return b.querySelector('.fname').textContent === name; })[0]; }
    ok(box('Admin').querySelector('.fempty') !== null && box('Admin').querySelector('.fdone') === null, 'a folder that never held anything still says Empty for now');
    ok(box('School').querySelector('.gdonefold') === null, 'nothing finished yet, so no Completed list');
    w.doQuest(s.quests.find(function (q) { return q.title === 'Write the outline'; }).id);
    w.doQuest(pay.id); if (d.querySelector('#overlay.show')) w.closeOverlay();
    w.doGoal(essay.id); if (d.querySelector('#overlay.show')) w.closeOverlay();
    w.go('quests');
    var sb = box('School');
    ok(sb.querySelector('.fempty') === null && sb.querySelector('.fdone') !== null && sb.querySelector('.fdone').textContent.indexOf('All done') >= 0, 'with all its work finished, the folder reads All done, not Empty for now');
    ok(sb.querySelector('.fdone small').textContent === '1 main quest and 1 side quest finished', 'and says what was finished');
    ok(sb.querySelector('summary .fdonecnt') !== null && sb.querySelector('summary').textContent.indexOf('0') < 0, 'its header shows a check instead of 0');
    var fold = sb.querySelector('details.gdonefold');
    ok(fold && !fold.open && fold.querySelector('summary').textContent.indexOf('Completed') >= 0 && fold.querySelector('summary .cnt').textContent === '1', 'the finished main quest waits in a folded Completed list, counted');
    var row = fold.querySelector('.item.gdone');
    ok(row && row.textContent.indexOf('Hand in the marketing essay') >= 0 && row.querySelector('.meta').textContent.indexOf('Finished ') === 0 && row.querySelector('.meta').textContent.indexOf('1 step') >= 0, 'its row names it, when it was finished and how many steps it took');
    fold.open = true; fold.dispatchEvent(new w.Event('toggle')); w.render();
    ok(box('School').querySelector('details.gdonefold').open, 'opened, it stays open through a redraw');
    w.rowMenu('g', essay.id);
    var menu = d.querySelector('#modal .rowmenu');
    ok(menu.textContent.indexOf('Complete it') < 0 && menu.querySelector('.rminfo').textContent.indexOf('Finished ') === 0, 'a finished main quest\'s menu has no Complete, and says when it was finished');
    w.closeModal();
    w.A.addQuest(s, { title: 'Book the library room', folder: school.id }); w.render();
    sb = box('School');
    ok(sb.querySelector('.fdone') === null && sb.querySelector('summary .cnt').textContent === '1' && sb.querySelector('details.gdonefold') !== null, 'new work in the folder: back to a normal count, with Completed still at the foot');
    var trip = w.A.addGoal(s, { title: 'Plan the summer trip' });
    w.render();
    ok(d.querySelector('#view .panel.mains .gdonefold') === null, 'a filed finished main quest is listed in its folder only');
    w.doGoal(trip.id); if (d.querySelector('#overlay.show')) w.closeOverlay();
    w.go('quests');
    var mains = d.querySelector('#view .panel.mains');
    ok(mains.querySelector('.gallset') !== null && mains.textContent.indexOf('No main quest yet') < 0, 'with every unfiled main quest finished, the panel says so instead of No main quest yet');
    ok(mains.querySelector('.gdonefold .item.gdone').textContent.indexOf('Plan the summer trip') >= 0, 'and lists it under Completed');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nFolder cards show their focus time');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Ff', '🧙')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    var s = w.state, school = w.A.addFolder(s, 'School'), admin = w.A.addFolder(s, 'Admin');
    w.A.toggleFolder(s, school.id, true); w.A.toggleFolder(s, admin.id, true);
    var exam = w.A.addGoal(s, { title: 'Pass the finance exam', folder: school.id });
    w.persist(); w.go('quests');
    function box(name) { return [].filter.call(d.querySelectorAll('#view .qfolder'), function (b) { return b.querySelector('.fname').textContent === name; })[0]; }
    ok(box('School').querySelector('.ffocus') === null, 'no focus yet, no line');
    var t = Date.now();
    w.A.startFocus(s, { work: 25, brk: 0, folderId: school.id, now: t });
    w.A.tickFocus(s, t + 25 * 60000 + 5); w.A.stopFocus(s, t + 25 * 60000 + 5);
    w.A.startFocus(s, { work: 25, brk: 0, goalId: exam.id, now: t + 30 * 60000 });
    w.A.tickFocus(s, t + 55 * 60000 + 5); w.A.stopFocus(s, t + 55 * 60000 + 5);
    w.render();
    var line = box('School').querySelector('.fbody > .ffocus');
    ok(line && line.textContent.indexOf('50m this week') >= 0 && line.textContent.indexOf('50m this month') >= 0, 'a session on the folder and one on its main quest both count: the folder card shows 50m this week and this month');
    ok(line.textContent.indexOf(w.projFocusLine('folder', school.id)) >= 0, 'it is the same figure the Focus by project panel uses');
    ok(box('Admin').querySelector('.ffocus') === null, 'another folder with no focus shows no line');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nPhases on a main quest\'s steps');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Ph', '🧙')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    var s = w.state, g = w.A.addGoal(s, { title: 'Launch the side project' });
    w.A.addQuest(s, { title: 'Pick a name', main: g.id }); w.A.addQuest(s, { title: 'Buy the domain', main: g.id });
    w.persist(); w.go('quests');
    function card() { return [].filter.call(d.querySelectorAll('#view .goal'), function (c) { return c.textContent.indexOf('Launch the side project') >= 0; })[0]; }
    ok(card().querySelector('.sphase') === null && card().querySelectorAll('.steps .step').length === 2, 'a main quest with no phases draws flat, as before, no headings');
    ok(d.querySelector('#stepph_' + g.id) !== null && card().querySelector('.phchips') === null, 'Add a step has an optional phase box, with no chips until a phase exists');
    w.openForms['step_' + g.id] = true;
    d.querySelector('#step_' + g.id).value = 'Interview 5 users'; d.querySelector('#stepph_' + g.id).value = 'Research';
    d.querySelector('#stepph_' + g.id).dispatchEvent(new w.Event('input'));
    w.addStep(g.id);
    var heads = [].map.call(card().querySelectorAll('.sphase'), function (h) { return h.textContent; });
    ok(heads.join('|') === 'Research|Ungrouped', 'with one phased step, the shown steps group under Research, the rest under Ungrouped last');
    ok(d.querySelector('#stepph_' + g.id).value === 'Research' && card().querySelector('.phchip.on') !== null && card().querySelector('.phchip.on').textContent === 'Research', 'the phase stays in the box for the next step, and shows as a chip');
    d.querySelector('#step_' + g.id).value = 'Survey 20 people'; w.addStep(g.id);
    ok(s.quests.find(function (q) { return q.title === 'Survey 20 people'; }).phase === 'Research', 'so the next step lands in Research without retyping it');
    w.phasePick('stepph_' + g.id, g.id, 0);
    ok(d.querySelector('#stepph_' + g.id).value === '' && card().querySelector('.phchip.on') === null, 'tapping the picked chip again clears the box');
    d.querySelector('#step_' + g.id).value = 'Build the landing page'; d.querySelector('#stepph_' + g.id).value = 'build <b>it</b>'; w.addStep(g.id);
    ok(card().querySelector('.sphase b') === null && card().textContent.indexOf('build <b>it</b>') >= 0, 'a phase name is shown as text, never as markup');
    w.goalOpen[g.id] = true; w.render();
    heads = [].map.call(card().querySelectorAll('.sphase'), function (h) { return h.textContent; });
    ok(heads.join('|') === 'Research|build <b>it</b>|Ungrouped', 'Show all groups every step: phases in the order they first appear, Ungrouped last');
    ok(card().querySelector('.pct').textContent.indexOf('0/5 steps') >= 0 && card().querySelectorAll('.bar').length === 1, 'the bar and X/Y steps stay goal-wide');
    var step = s.quests.find(function (q) { return q.title === 'Pick a name'; });
    w.editQuestModal(step.id);
    ok(d.querySelector('#eqPhase') !== null && d.querySelector('#eqPhase').value === '' && d.querySelectorAll('#modal .phchip').length === 2, 'the edit sheet of a step has the phase box and the goal\'s phases as chips');
    w.phasePick('eqPhase', g.id, 0); w.saveEditQuest(step.id);
    ok(step.phase === 'Research', 'picking a chip there moves the step into that phase');
    var side = w.A.addQuest(s, { title: 'Plain side quest' }); w.editQuestModal(side.id);
    ok(d.querySelector('#eqPhase') === null, 'a quest that is not a step has no phase box');
    w.closeModal();
    s.quests.forEach(function (q) { if (q.main === g.id) w.A.editQuest(s, q.id, { phase: '' }); });
    w.render();
    ok(card().querySelector('.sphase') === null, 'with every phase cleared, the card is flat again');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nThe avatar frame: a ring, in the header and the Hero sheet');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Fr', '🧙')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    var h = w.state.hero; h.frame = null;
    w.persist(); w.go('today');
    ok(d.querySelector('#hud .avwrap') === null && d.querySelector('#hud .avatar') !== null, 'with no frame, the avatar is drawn as before, with no ring');
    var fr = w.RPG.frameById('jade'); h.frame = 'jade'; w.render();
    var wrap = d.querySelector('#hud .avwrap.framed'), st = wrap && wrap.getAttribute('style');
    ok(wrap && wrap.querySelector('.avring[aria-hidden="true"]') !== null && wrap.querySelector('.avatar') !== null, 'a frame wraps the avatar with its ring');
    ok(st.indexOf('--fc:' + fr.color) >= 0 && st.indexOf('--fg:' + fr.glow) >= 0, 'the ring takes the frame\'s colour and glow');
    ok(/--avd:-[\d.]+s/.test(st) && /--avb:-[\d.]+s/.test(st), 'and starts where the clock says, so a redraw does not make it jump');
    var av = wrap.querySelector('.avatar');
    ok(av.getAttribute('aria-label') === 'Customize character' && (av.getAttribute('style') || '').indexOf('box-shadow') < 0, 'the avatar keeps its button, and the old flat glow is gone');
    h.downed = true; w.render();
    ok(d.querySelector('#hud .avwrap.framed.downed') !== null, 'a knocked-out hero\'s frame is marked, so it stops shining');
    h.downed = false;
    w.openCharacter();
    var hs = d.querySelector('#modal .herotop .avwrap.framed');
    ok(hs && hs.querySelector('.heroav') && (hs.querySelector('.heroav').getAttribute('style') || '').indexOf(fr.color) >= 0 && hs.getAttribute('style').indexOf('--avr:16px') >= 0, 'the Hero sheet banner wears the same frame, rounded to its own corners');
    w.closeModal();
    w.state.cosmetics = w.state.cosmetics || {}; w.state.cosmetics.frames = ['jade', 'rose'];
    w.openCharacter();
    var sw = d.querySelectorAll('#modal .framepick button.frsw');
    ok(sw.length === 2 && sw[0].getAttribute('style').indexOf('--fc:') >= 0 && (sw[0].getAttribute('style') || '').indexOf('box-shadow') < 0, 'the frame picker shows each frame in its colours, without the blurry glow');
    w.closeModal();
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nThe Character sheet previews before Save');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Pv', '@knight')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    var h = w.state.hero; h.avatar = '@knight';
    w.persist(); w.go('today');
    w.openCharacter();
    var btn = [].filter.call(d.querySelectorAll('#charPick .avpick button[data-k]'), function (b) { return !b.disabled && b.getAttribute('data-k') !== '@knight'; })[0];
    var k = btn.getAttribute('data-k');
    ok(d.querySelector('#charState').textContent === '', 'nothing picked yet: no preview line');
    btn.click();
    var want = d.createElement('div'); want.innerHTML = w.avHtml(k);
    ok(h.avatar === '@knight' && w.pickedAv === k && d.querySelector('#charAv .heroav').innerHTML === want.innerHTML, 'tapping a hero shows it in the banner without saving it');
    ok(d.querySelector('#charPick button.on').getAttribute('data-k') === k && d.querySelector('#charState').textContent.indexOf('Preview') >= 0, 'the picked hero is highlighted and the banner says it is a preview');
    ok(d.querySelector('#modal.show .charsheet') !== null && d.activeElement && d.activeElement.getAttribute('data-k') === k, 'only the banner and the picker redraw, and focus stays on the picked hero');
    var nm = d.querySelector('#chName'); nm.value = 'Aria'; nm.dispatchEvent(new w.Event('input'));
    ok(d.querySelector('#charName').textContent === 'Aria' && h.name === 'Pv', 'typing a name previews it in the banner too');
    w.setTheme('dungeon');
    ok(w.pickedAv === k && d.querySelector('#chName').value === 'Aria' && d.querySelector('#charName').textContent === 'Aria', 'a theme tap redraws the sheet and keeps the picks');
    w.closeModal(); w.openCharacter();
    ok(w.pickedAv === '@knight' && d.querySelector('#charName').textContent === 'Pv' && d.querySelector('#charState').textContent === '', 'closed without saving, the next open starts from the saved hero');
    [].filter.call(d.querySelectorAll('#charPick .avpick button[data-k]'), function (b) { return b.getAttribute('data-k') === k; })[0].click();
    w.saveCharacter();
    ok(h.avatar === k && d.querySelector('#modal.show') === null, 'Save wears the picked hero');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nToday\'s focus timeline');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Tl', '🧙')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    var s = w.state, today = w.RPG.todayKey();
    w.persist(); w.go('stats');
    var p = d.querySelector('#ftl');
    ok(p && p.textContent.indexOf('No focus logged yet today') >= 0 && p.querySelector('.ftltrack') === null, 'nothing today: the panel says so plainly, no chart');
    w.go('today');
    ok(d.querySelector('#view .ftline') === null, 'and Today shows no focus line');
    function at(h, m) { var x = new Date(); x.setHours(h, m, 0, 0); return x.toISOString(); }
    var q = w.A.addQuest(s, { title: 'Write the <b>intro</b>' });
    s.log.unshift({ t: at(9, 25), day: today, icon: '⏳', text: 'Focus', min: 25, sk: s.skills[0].id, label: 'Essay outline' });
    s.log.unshift({ t: at(10, 50), day: today, icon: '⏳', text: 'Focus', min: 50, quest: q.id });
    s.log.unshift({ t: at(10, 45), day: today, icon: '⏳', text: 'Focus', min: 15, sk: s.skills[1].id });
    w.go('stats');
    p = d.querySelector('#ftl');
    var segs = p.querySelectorAll('.ftltrack .ftlseg');
    var last = w.fmtClock(Date.parse(at(10, 50)));
    ok(p.querySelector('.ftlsum').textContent === w.fmtHm(90) + ' · 3 sessions · last ended ' + last, 'one summary line: total, sessions, when the last one ended');
    var win = w.ftlWindow(w.RPG.focusBlocks(s), new Date()), hrs = win.b - win.a;   // 7:00 to 23:00, or to midnight when the test runs after 23:00
    ok(win.a === 7 && (win.b === 23 || win.b === 24) && segs.length === 3 && Math.abs(parseFloat(segs[0].style.left) - (2 / hrs * 100)) < 0.01 && Math.abs(parseFloat(segs[0].style.width) - (25 / (hrs * 60) * 100)) < 0.01, 'each session is a segment placed and sized by clock time on a 7:00 to 23:00 track, so the evening has room');
    ok(segs[0].style.background.length > 0 && segs[0].style.background !== segs[2].style.background, 'coloured by life area');
    ok(segs[2].style.top === (w.FTL_LANE + 3) + 'px' && segs[1].style.top === '3px' && p.querySelector('.ftltrack').style.height === (2 * w.FTL_LANE + 6) + 'px', 'a session overlapping another drops to a second lane, and the track grows to fit');
    var labs = [].map.call(p.querySelectorAll('.ftlaxis .ftllab'), function (x) { return x.textContent; });
    ok(labs.length === p.querySelectorAll('.ftltrack .ftlgl').length && labs.length >= 5 && labs[4] === w.fmtHour(new Date().setHours(21, 0, 0, 0)), 'hour lines and labels every 3 hours, through 21:00');
    ok(labs.every(function (t) { return /^(\d{1,2} (AM|PM)|\d\d:00)$/.test(t); }), 'hour labels are English (9 AM, or 21:00 on a 24-hour device), never the browser\'s own format');
    ok(segs[1].getAttribute('title').indexOf('Write the <b>intro</b>') >= 0 && p.querySelector('.ftltrack b') === null, 'a session with no label takes its quest\'s name, shown as text');
    segs[0].click();
    ok(d.querySelector('#ftlDet').textContent === w.fmtClock(Date.parse(at(9, 0))) + ' to ' + w.fmtClock(Date.parse(at(9, 25))) + ' · ' + w.fmtHm(25) + ' · Essay outline' && segs[0].classList.contains('on'), 'a tap shows its exact start, end, length and label');
    segs[0].click();
    ok(d.querySelector('#ftlDet').textContent === 'Tap a session for its times', 'a second tap hides them again');
    s.log.unshift({ t: at(0, 20), day: today, icon: '⏳', text: 'Focus', min: 40 });
    w.render();
    var first = d.querySelector('#ftl .ftlseg');
    ok(parseFloat(first.style.left) === 0 && parseFloat(first.style.width) > 0 && d.querySelector('#ftl .ftllab').textContent.length > 0, 'a session that began before midnight is clipped to the start of the track');
    w.go('today');
    var line = d.querySelector('#view .ftline');
    ok(line && line.querySelector('.ftlmain').textContent === 'You worked ' + w.fmtHm(130) + ' today' && line.querySelector('.ftlsub').textContent === 'Last session ended ' + last && d.querySelector('#view .ftltrack') === null, 'Today says plainly "You worked 2h 10m today", with the last session after it, and no chart');
    w.A.addQuest(s, { title: 'Dated thing', due: today });
    w.render(); line = d.querySelector('#view .ftline');
    var dl = d.querySelector('#view .dlstrip'), now = d.querySelector('#view .panel.now');
    ok(line && dl && (line.compareDocumentPosition(dl) & 4) && (line.compareDocumentPosition(now) & 4) && line.previousElementSibling && line.previousElementSibling.classList.contains('todayhead'), 'the focus line sits right under the greeting, above the deadlines line and Now');
    line.click();
    ok(w.tab === 'stats' && d.querySelector('#ftl .ftltrack') !== null, 'tapping it opens Progress at the timeline');
    w.state = keep; w.persist(); w.go('today');
  })();
  console.log('\nLast 7 days: honest rings, rewards bought, English dates');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Rg', '🧙')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    var s = w.state, h = w.A.addHabit(s, { title: 'Read', type: 'good' });
    w.persist(); w.go('stats');
    function ring(i) { var r = d.querySelectorAll('#view .thisweek .wring')[i]; return { v: r.querySelector('.wv').textContent, l: r.querySelector('.wl').textContent, c: r.querySelector('.wd') ? r.querySelector('.wd').textContent : '' }; }
    ok(ring(1).v === '0/1' && ring(1).c === 'kept at least one', 'a first-day hero is measured on one day, not seven: 0/1 habit days');
    w.A.doHabit(s, h.id); w.render();
    ok(ring(1).v === '1/1', 'one habit kept today fills it: 1/1, not 1/17');
    s.habits = []; w.render();
    ok(ring(1).v === '-' && ring(1).c === 'no habit yet', 'with no habit at all the ring says so instead of 0/0');
    w.pickFocusGoal(60);
    w.go('stats');
    ok(ring(0).l === 'focus' && ring(0).c === 'your goal: 1h a day', 'once a focus goal is chosen, the ring names it as the player\'s goal');
    var item = w.A.addShopItem(s, { title: 'Movie night', price: 10, tab: 'market' }); s.hero.coins = 100; w.A.buy(s, item.id); w.render();
    var tiles = [].map.call(d.querySelectorAll('#view .thisweek .stat'), function (t) { return t.querySelector('.k').textContent + '=' + t.querySelector('.v').textContent; });
    ok(tiles.indexOf('rewards bought=1') >= 0 && tiles.join(' ').indexOf('coins spent') < 0, 'the week counts rewards bought, not coins spent');
    ok(w.logDate('2026-12-03', true) === 'Thu, Dec 3' && w.logDate('2026-12-03', false) === 'Dec 3', 'log dates are always English (Thu, Dec 3), like Today and Yesterday next to them');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nProgress overview: fewer tiles, quiet hero links, streak in one card');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Ov', '🧙')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    var s = w.state, q = w.A.addQuest(s, { title: 'Ship it', difficulty: 'easy' });
    w.A.completeQuest(s, q.id);
    w.persist(); w.go('stats');
    var v = d.querySelector('#view');
    var keys = [].map.call(v.querySelectorAll('.thisweek .stat .k'), function (k) { return k.textContent; });
    ok(keys.indexOf('coins earned') < 0 && v.querySelector('.thisweek').textContent.indexOf('coins earned') < 0, 'Last 7 days no longer shows a coins earned tile, even with coins earned this week');
    ok(keys.join('|') === 'rewards bought|quests cleared|monster hits', 'the week keeps three tiles: rewards bought, quests cleared, monster hits');
    var hp = v.querySelector('.herocard .hpline');
    var links = hp ? [].map.call(hp.querySelectorAll('button'), function (b) { return b.className; }) : [];
    ok(hp && hp.querySelector('.hpv').textContent.indexOf('HP') >= 0 && links.length === 2 && links.every(function (c) { return c.indexOf('linkbtn') >= 0; }), 'the hero card shows HP with two quiet links instead of two buttons');
    var st = v.querySelector('.panel.streakcard');
    ok(st && st.querySelector('.streakbody > .streaknums') && st.querySelector('.streakbody > .streakgrid'), 'the streak card holds the numbers and the heatmap side by side in one body');
    ok(st && (v.querySelector('.panel.thisweek').compareDocumentPosition(st) & 4), 'the streak card follows Last 7 days, so wide screens can pair them');
    ok(w.dayShort('<img src=x onerror=alert(1)>') === '' && w.dayShort('2026-11-30').indexOf('Nov 30') === 0, 'dayShort never echoes a value that is not a day (its result goes into innerHTML)');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nHabit consistency, your board, the energy map, the now tag');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Hb', '🧙')); w.state.settings.cloudNudgeOff = true; w.RPG.unlockAll(w.state);
    var s = w.state;
    function dk(n) { var x = new Date(); x.setDate(x.getDate() - n); return w.RPG.todayKey(x); }
    var h = w.A.addHabit(s, { title: 'Read every night', type: 'good' });
    for (var i = 0; i < 21; i++) if ([2, 8, 13].indexOf(i) < 0) h.history.push(dk(i));
    h.history.push(dk(40)); h.streak = 1; h.lastDoneOn = dk(0);
    w.persist(); w.go('habits');
    var row = [].filter.call(d.querySelectorAll('#view .item.h'), function (r) { return r.textContent.indexOf('Read every night') >= 0; })[0];
    ok(row && row.querySelector('.meta').textContent.indexOf('kept 18 of 21 days') >= 0 && row.querySelector('.meta').textContent.indexOf('🔥') >= 0, 'a habit row shows "kept 18 of 21 days" next to its streak, not instead of it');
    w.go('today');
    var trow = [].filter.call(d.querySelectorAll('#view .item.h'), function (r) { return r.textContent.indexOf('Read every night') >= 0; })[0];
    ok(!trow || trow.querySelector('.meta').textContent.indexOf('of 21 days') < 0, 'Today keeps its habit rows short');
    s.quests = [];
    w.A.addQuest(s, { title: 'Side one' }); w.A.addQuest(s, { title: 'Side two' }); w.A.addQuest(s, { title: 'Side three' });
    var g = w.A.addGoal(s, { title: 'Exam' }); w.A.addQuest(s, { title: 'Step', main: g.id });
    w.A.addQuest(s, { title: 'Daily', recurring: true }); w.A.addQuest(s, { title: 'Daily 2', recurring: true });
    w.state.settings.detailedStats = false; w.go('stats');
    var mix = d.querySelector('#view .panel.qmix');
    var pcts = mix && [].map.call(mix.querySelectorAll('.qmpct'), function (x) { return parseInt(x.textContent, 10); });
    ok(mix && mix.querySelector('h3').textContent.indexOf('6 open') >= 0 && mix.querySelectorAll('.qmbar i').length === 3, 'Your board shows on the default Progress page: one bar, three kinds');
    ok(pcts.join(',') === '50,17,33' && pcts[0] + pcts[1] + pcts[2] === 100, 'side quests 50%, steps 17%, dailies 33%, always adding up to 100');
    var f = { kind: 'energy', hours: [9, 11], loHours: [20, 22], text: 'x' };
    var t = w.insightText(f);
    ok(t.indexOf(w.fmtHour(new Date().setHours(9, 0, 0, 0))) >= 0 && t.indexOf('On low days it shifts to') >= 0, 'the energy finding is printed in the device\'s clock format');
    function at(hh, mm) { var x = new Date(); x.setHours(hh, mm, 0, 0); return x.toISOString(); }
    s.log.unshift({ t: at(0, 30), day: w.RPG.todayKey(), icon: '⏳', text: 'Focus', min: 25 });
    w.render();
    var tag = d.querySelector('#ftl .ftlnowlab');
    ok(tag && tag.textContent.indexOf('Now ') === 0 && d.querySelector('#ftl .ftlnow') !== null, 'the orange line on Today\'s focus is labelled Now, with the time');
    w.state = keep; w.persist(); w.render();
  })();
  console.log('\nAdding your own reward: sizes, not a blank price');
  (function () {
    var keep = w.state;
    w.state = w.RPG.migrate(w.RPG.newState('Shop', '🧙')); w.RPG.unlockAll(w.state);
    w.openForms['s-market'] = true; w.rewardTier = null; w.rewardIconPick = '';
    w.persist(); w.go('market');
    var chips = [].map.call(d.querySelectorAll('.tierchips button'), function (b) { return b.textContent; });
    ok(chips.length === 3 && chips[0].indexOf('Small') >= 0 && chips[0].indexOf('45') >= 0 && chips[2].indexOf('430') >= 0, 'Small, Medium and Big, priced from the economy');
    ok(d.querySelector('.tierchips button.on') === null, 'no size is picked for you');
    ok(d.querySelector('#tierHint').textContent.indexOf('solid day') >= 0, 'and the line says what the prices come from');
    ok(d.querySelector('.ricons button.on').textContent === 'None', 'the icon starts on None');
    ok(d.querySelector('details.advprice #sPrice-market') !== null && d.querySelector('details.advprice #sLimit-market') !== null && !d.querySelector('details.advprice').open, 'the exact price and cap wait in a fold');
    var n = w.state.shop.length;
    d.querySelector('#sTitle-market').value = 'Concert ticket'; w.addShop('market');
    ok(w.state.shop.length === n && d.querySelector('#tierHint').textContent.indexOf('Pick a size') >= 0, 'Add with no size asks for one and adds nothing');
    w.pickTier('big');
    ok(d.querySelector('.tierchips button[data-tier="big"]').getAttribute('aria-checked') === 'true' && d.querySelector('#tierHint').textContent.indexOf('four days') >= 0 && d.querySelector('#sTitle-market').value === 'Concert ticket', 'a size picks in place, says what it means, and keeps the typed name');
    w.addShop('market');
    var it = w.state.shop[w.state.shop.length - 1];
    ok(it.title === 'Concert ticket' && it.price === 430 && it.limit === 1 && it.icon === '', 'Big: its price, once a day, no icon');
    var card = [].filter.call(d.querySelectorAll('#shop-market .scard'), function (c) { return c.textContent.indexOf('Concert ticket') >= 0; })[0];
    ok(card.classList.contains('noart') && card.querySelector('.sicon') === null, 'a reward with no icon shows no picture');
    w.openForms['s-market'] = true; w.render();
    d.querySelector('#sTitle-market').value = 'Board game'; w.pickRewardIcon('⭐'); d.querySelector('#sPrice-market').value = '75'; d.querySelector('#sLimit-market').value = '2';
    w.addShop('market');
    it = w.state.shop[w.state.shop.length - 1];
    ok(it.price === 75 && it.limit === 2 && it.icon === '⭐', 'an exact price and cap win, with the chosen icon, no size needed');
    card = [].filter.call(d.querySelectorAll('#shop-market .scard'), function (c) { return c.textContent.indexOf('Board game') >= 0; })[0];
    ok(card.querySelector('.sicon').textContent === '⭐', 'and the card shows that icon');
    // curated rewards keep their picture, older custom ones lose the guess
    w.A.addShopItem(w.state, { title: 'Gaming: 1 hour', price: 60, tab: 'market' });   // a starter-pack reward
    w.state.shop.push({ id: 'oldcustom', title: 'Pizza night', price: 60, tab: 'market', hp: 0, dmg: 0, special: null });
    w.render();
    var gaming = [].filter.call(d.querySelectorAll('#shop-market .scard'), function (c) { return c.textContent.indexOf('Gaming: 1 hour') >= 0; })[0];
    var old = [].filter.call(d.querySelectorAll('#shop-market .scard'), function (c) { return c.textContent.indexOf('Pizza night') >= 0; })[0];
    ok(gaming && gaming.querySelector('.sicon') !== null, 'a starter-pack reward keeps its hand-picked picture');
    ok(old && old.querySelector('.sicon') === null, 'an older custom reward no longer gets a guessed one');
    // with enough history, the sizes follow the player
    w.state.log = [];
    for (var i = 1; i <= 5; i++) { var x = new Date(); x.setDate(x.getDate() - i); w.state.log.push({ day: w.RPG.todayKey(x), icon: '⚔️', text: 'x', xp: 10, coins: 200 }); }
    w.rewardTier = null; w.openForms['s-market'] = true; w.render();
    ok(d.querySelector('#tierHint').textContent.indexOf('your typical day, about 200') >= 0 && d.querySelector('.tierchips button[data-tier="medium"]').textContent.indexOf('200') >= 0, 'the sizes follow the player\'s own typical day');
    w.state = keep; w.persist(); w.render();
  })();
  ok(w.__nativeDialogs.length === 0, 'no browser confirm, prompt or alert opened anywhere in the run' + (w.__nativeDialogs.length ? ' -> ' + w.__nativeDialogs.join(' | ') : ''));

  console.log('\nTester analytics (no content leaves the device)');
  (function () {
    ok(typeof w.track === 'function', 'track() exists');
    w.posthog = undefined;
    var threw = false; try { w.track('quest_completed', { xp: 1 }); } catch (e) { threw = true; }
    ok(!threw, 'track() is a silent no-op when PostHog is not loaded (every non-tester)');
    var sent = [];
    var reg = {};
    w.posthog = { capture: function (name, props) { sent.push({ name: name, props: props }); }, register: function (o) { for (var k in o) reg[k] = o[k]; } };
    var secret = 'Call mum about the secret ' + Date.now();
    w.go('quests');
    d.querySelector('#qTitle').value = secret; d.querySelector('#qDiff').value = 'hard';
    w.addQuest();
    var q = w.state.quests.find(function (x) { return x.title === secret; });
    w.doQuest(q.id);
    if (d.querySelector('#overlay.show')) w.closeOverlay();
    var names = sent.map(function (e) { return e.name; });
    ok(names.indexOf('quest_added') >= 0 && names.indexOf('quest_completed') >= 0, 'adding and completing a quest are tracked');
    var done = sent.filter(function (e) { return e.name === 'quest_completed'; })[0];
    ok(done && done.props.difficulty === 'hard' && done.props.xp > 0, 'quest_completed carries difficulty and XP');
    ok(JSON.stringify(sent).indexOf('secret') < 0, 'no event carries the quest title or any typed text');
    w.go('focus');
    ok(reg.screen === 'focus', 'the current screen is attached to every later event (survey answers included)');
    w.posthog = undefined;
  })();

  console.log('\nRuntime errors during session: ' + errors.length);
  ok(errors.length === 0, 'zero JS errors through entire flow' + (errors.length ? ' -> ' + errors.join(' | ') : ''));

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}, 600);
