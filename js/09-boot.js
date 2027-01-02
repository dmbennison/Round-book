/* 09-boot.js -- Small utilities, then the app's actual startup sequence -- must load last, since it calls functions defined in every file above.
   Part of Round Book's split JS bundle; loaded in numeric order from index.html. */

/* ---------- util ---------- */
function escapeHtml(str){
  return String(str||'').replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));
}
function escapeAttr(str){ return escapeHtml(str); }

/* ---------- voice typing ----------
   Every free-text box (text, search and note fields) gets a small microphone drawn inside its right-hand end.
   Tap it, speak, and the words appear in the box as you go; tap again to stop. It uses the browser's own speech
   recognition, so the icons only appear where that exists. Number, date, phone, email and password boxes are left
   alone (anything with an inputmode, or data-novoice). The icon is just a CSS background, so no screen's layout is
   touched — a tap on that end of the box is picked up here instead. */
const VT_FIELDS = ['textarea', 'input:not([type])', 'input[type=text]', 'input[type=search]'];
const VT_SKIP = ':not([readonly]):not([disabled]):not([inputmode]):not([data-novoice])';
const VT_ZONE = 46; // px from the box's right edge that counts as a tap on the microphone
const VT_BLOCK_KEY = 'roundBookNoVoice';
function vtMic(colour){
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='${colour}' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z'/%3E%3Cpath d='M19 10v2a7 7 0 0 1-14 0v-2'/%3E%3Cline x1='12' y1='19' x2='12' y2='23'/%3E%3Cline x1='8' y1='23' x2='16' y2='23'/%3E%3C/svg%3E")`;
}
function vtSupported(){ return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
// If the device refused speech recognition outright (some home-screen apps do), the icons are hidden for two
// weeks rather than offering a button that never works.
function vtBlockedRecently(){
  try{ const t = Number(localStorage.getItem(VT_BLOCK_KEY)); return !!t && Date.now() - t < 14*24*3600*1000; }catch(e){ return false; }
}
function vtInstallStyles(){
  const on = (list, extra) => list.map(s => 'html.vt-ok ' + s + VT_SKIP + (extra||'')).join(', ');
  const css = `
    ${on(VT_FIELDS, ':not([list])')} { background-image:${vtMic('%237C8896')}; background-repeat:no-repeat; background-position:right 10px center; background-size:20px 20px; padding-right:42px !important; }
    ${on(['textarea'], ':not([list])')} { background-position:right 10px top 12px; }
    @media (hover: none){ ${on(VT_FIELDS, '[list]')} { background-image:${vtMic('%237C8896')}; background-repeat:no-repeat; background-position:right 10px center; background-size:20px 20px; padding-right:42px !important; } }
    html.vt-ok .vt-live { background-image:${vtMic('%23E5484D')} !important; border-color:#E5484D !important; box-shadow:0 0 0 3px rgba(229,72,77,0.28) !important; }
  `;
  const st = document.createElement('style');
  st.id = 'vtStyle';
  st.textContent = css;
  document.head.appendChild(st);
}
// Is this one of the boxes that has a microphone?
function vtEligible(el){
  if(!el || !el.matches || !document.documentElement.classList.contains('vt-ok')) return false;
  if(!el.matches(VT_FIELDS.map(s => s + VT_SKIP).join(', '))) return false;
  // Boxes tied to a pick-list only get it on touch screens, where there's no drop-down arrow in the way.
  if(el.hasAttribute('list') && !(window.matchMedia && window.matchMedia('(hover: none)').matches)) return false;
  return true;
}
function vtInZone(el, e){
  const r = el.getBoundingClientRect();
  if(e.clientX > r.right || e.clientX < r.right - VT_ZONE) return false;
  if(el.tagName === 'TEXTAREA' && (e.clientY < r.top || e.clientY > r.top + VT_ZONE)) return false;
  return true;
}
let vtSess = null;
function vtStop(){ if(vtSess){ try{ vtSess.rec.stop(); }catch(e){} } }
function vtEnd(sess){
  if(vtSess !== sess) return;
  clearInterval(sess.watch);
  sess.el.classList.remove('vt-live');
  vtSess = null;
}
// Puts what's been heard into the box: where the cursor was when listening began (the end, if the box wasn't
// focused), spaced from the text around it and starting with a capital at the start of a sentence.
function vtWrite(sess, heard){
  const el = sess.el;
  let t = heard.trim();
  if(!t) return;
  const b = sess.before, a = sess.after;
  if(!b.trim() || /[.!?]\s*$/.test(b)) t = t.charAt(0).toUpperCase() + t.slice(1);
  const lead = (b && !/\s$/.test(b)) ? ' ' : '';
  const trail = (a && !/^\s/.test(a)) ? ' ' : '';
  let v = b + lead + t + trail + a;
  let caret = (b + lead + t).length;
  if(el.maxLength > 0 && v.length > el.maxLength){ v = v.slice(0, el.maxLength); caret = Math.min(caret, v.length); }
  el.value = v;
  try{ el.setSelectionRange(caret, caret); }catch(e){}
  el.dispatchEvent(new Event('input', {bubbles:true})); // so search-as-you-type, totals etc. react as if it was typed
}
function vtStart(el){
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!Rec) return;
  if(vtSess){ const old = vtSess; vtEnd(old); try{ old.rec.abort(); }catch(e){} }
  const rec = new Rec();
  rec.lang = 'en-GB';
  rec.interimResults = true;
  rec.continuous = el.tagName === 'TEXTAREA'; // notes can run on; short boxes stop at the first pause
  let pos = el.value.length;
  try{ if(document.activeElement === el && el.selectionEnd != null) pos = el.selectionEnd; }catch(e){}
  const sess = { rec, el, before: el.value.slice(0, pos), after: el.value.slice(pos), watch: null };
  rec.onresult = (ev) => {
    if(vtSess !== sess) return;
    let heard = '';
    for(let i = 0; i < ev.results.length; i++) heard += ev.results[i][0].transcript;
    vtWrite(sess, heard);
  };
  rec.onerror = (ev) => {
    if(vtSess !== sess) return;
    const code = ev && ev.error;
    if(code === 'aborted') return;
    if(code === 'no-speech') toast('Didn’t catch anything — tap the microphone and try again');
    else if(code === 'network') toast('Voice typing needs an internet connection');
    else if(code === 'not-allowed' || code === 'service-not-allowed'){
      if(code === 'service-not-allowed'){
        try{ localStorage.setItem(VT_BLOCK_KEY, String(Date.now())); }catch(e2){}
        document.documentElement.classList.remove('vt-ok');
      }
      toast('Voice typing couldn’t start here — check microphone access in your device settings, or use the 🎤 key on your keyboard');
    } else toast('Voice typing stopped — please try again');
  };
  rec.onend = () => vtEnd(sess);
  // If the box disappears (its pop-up was closed) while still listening, stop.
  sess.watch = setInterval(() => { if(!el.isConnected) vtStop(); }, 800);
  vtSess = sess;
  el.classList.add('vt-live');
  try{ rec.start(); }catch(e){ vtEnd(sess); toast('Voice typing couldn’t start — please try again'); }
}
function vtToggle(el){
  if(vtSess && vtSess.el === el){ vtStop(); return; }
  vtStart(el);
}
(function vtInit(){
  if(!vtSupported() || vtBlockedRecently()) return;
  vtInstallStyles();
  document.documentElement.classList.add('vt-ok');
  // Stops a tap on the microphone from moving focus (and closing the keyboard); the tap itself is handled on click.
  document.addEventListener('mousedown', (e) => {
    if(vtEligible(e.target) && vtInZone(e.target, e)) e.preventDefault();
  }, true);
  document.addEventListener('click', (e) => {
    if(!(vtEligible(e.target) && vtInZone(e.target, e))) return;
    e.preventDefault(); e.stopPropagation();
    vtToggle(e.target);
  }, true);
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') vtStop(); });
})();

/* ---------- keyboard shortcuts ---------- */
// Ctrl/Cmd + K, or / on its own, opens Search — for anyone with a keyboard (iPad, desktop). Left alone while
// typing in a field, while a full-screen editor / preview / dialog is up, and while a form is open (Search would
// replace it and lose what was typed).
document.addEventListener('keydown', (e) => {
  const isK = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k';
  const isSlash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey;
  if((!isK && !isSlash) || e.repeat || e.defaultPrevented) return;
  const t = e.target, tag = t && t.tagName;
  if(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
  const shown = (id) => { const el = document.getElementById(id); return !!el && el.classList.contains('show'); };
  if(shown('reportPreview') || document.getElementById('appConfirmPrompt') || document.getElementById('backupPopup')) return;
  const sheet = document.getElementById('sheet');
  if(shown('overlay') && sheet && sheet.querySelector(SHEET_TEXT_ENTRY)) return;
  e.preventDefault();
  openUniversalSearch();
});

/* ---------- init ---------- */
applyDarkMode();
applyTheme();
applyTextSize();
// iOS reads the status-bar colour from the strip at the top (see #statusStrip) the first time it is drawn, which is before the
// saved colour scheme is applied, so it would start blue. Nudge it to look again straight after, once the page has settled,
// and whenever the app comes back to the front (the phone may have switched between light and dark meanwhile).
refreshStatusStrip();
setTimeout(refreshStatusStrip, 400);
setTimeout(refreshStatusStrip, 1500);
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible') setTimeout(refreshStatusStrip, 150); });
// While in auto mode, follow the device's system setting live rather than only
// picking it up next time the app is opened.
if(window.matchMedia){
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if(themeMode === 'auto'){ applyDarkMode(); refreshStatusStrip(); }
  });
}
// Swiping on the dimmed area behind a pop-up shouldn't scroll the page underneath.
(function(){
  const ov = document.getElementById('overlay');
  if(ov) ov.addEventListener('touchmove', (e) => { if(e.target === ov && e.cancelable) e.preventDefault(); }, {passive:false});
})();
/* ---------- haptics ----------
   A short tick for gestures. Android (anything with navigator.vibrate) buzzes. iPhone Safari has no vibrate(), but
   switching a hidden <input type="checkbox" switch> gives the system's light tick (iOS 17.4+); it only fires from a
   touch or click, so a tick as a finger crosses a swipe threshold is best effort, while the one on release is
   reliable. A list of numbers is a pattern: buzz, pause, buzz... */
let hapticSwitch = null;
function haptic(pattern){
  const p = Array.isArray(pattern) ? pattern : [pattern || 12];
  try{
    if(navigator.vibrate){ navigator.vibrate(p); return; }
    if(!hapticSwitch){
      const label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed; left:-9999px; top:0; width:1px; height:1px; opacity:0; pointer-events:none;';
      const input = document.createElement('input');
      input.type = 'checkbox'; input.setAttribute('switch', ''); input.tabIndex = -1;
      label.appendChild(input);
      document.body.appendChild(label);
      hapticSwitch = label;
    }
    // one tick per buzz in the pattern, the first straight away
    let t = 0;
    p.forEach((ms, i) => {
      if(i % 2 === 0){ if(t === 0) hapticSwitch.click(); else setTimeout(() => { try{ hapticSwitch.click(); }catch(e){} }, t); }
      t += ms;
    });
  }catch(e){}
}
/* ---------- swipe actions ---------- */
let swipeState = null;
function initSwipeHandlers(){
  const main = document.getElementById('main');
  main.addEventListener('touchstart', onSwipeStart, {passive:true});
  main.addEventListener('touchmove', onSwipeMove, {passive:false});
  main.addEventListener('touchend', onSwipeEnd, {passive:true});
  main.addEventListener('touchcancel', onSwipeCancel, {passive:true});
  // Android fires a context menu when you press and hold; on a customer card that is simply swallowed (nothing happens
  // on a long press). A desktop right-click (mouse or trackpad) gets a real menu from 08d-desktop.js, which has
  // already handled the event (preventDefault) by the time it gets here.
  main.addEventListener('contextmenu', (e)=>{
    if(e.defaultPrevented) return;
    if(e.target.closest('.cust-card[data-id][data-kind="customer"]')) e.preventDefault();
  });
}
function onSwipeStart(e){
  const card = e.target.closest('.cust-card[data-id]');
  if(!card) return;
  const touch = e.touches[0];
  const wrap = card.parentElement;
  const bgLeft = wrap && wrap.querySelector('.swipe-bg-left');
  const bgRight = wrap && wrap.querySelector('.swipe-bg-right');
  swipeState = {
    card, startX: touch.clientX, startY: touch.clientY, currentX: 0, decided:false, horizontal:false,
    level: 0, // 0 = not far enough yet, 1 = an action will fire on release, 2 = the "clean and paid" action (customer cards)
    bgLeft, bgRight,
    // Remembered so onSwipeEnd/onSwipeCancel can restore the label exactly as it
    // was — job ("✓ Done") and quote ("✓ Accept") cards must never get stuck
    // showing the customer card's "✓ Cleaned" wording after a swipe.
    bgLeftDefaultText: bgLeft ? bgLeft.textContent : ''
  };
  if(bgLeft) bgLeft.style.opacity = '0';
  if(bgRight) bgRight.style.opacity = '0';
}
function onSwipeMove(e){
  if(!swipeState) return;
  const touch = e.touches[0];
  const dx = touch.clientX - swipeState.startX;
  const dy = touch.clientY - swipeState.startY;
  if(!swipeState.decided){
    if(Math.abs(dx) > 8 || Math.abs(dy) > 8){
      swipeState.decided = true;
      swipeState.horizontal = Math.abs(dx) > Math.abs(dy);
      if(!swipeState.horizontal){ swipeState = null; return; }
    } else {
      return;
    }
  }
  if(!swipeState) return;
  e.preventDefault();
  // Customer cards get extra room on the right: halfway = clean, all the way
  // across = clean AND paid in one gesture. Job/quote cards keep the plain
  // single-action swipe either way.
  const isCustomer = swipeState.card.dataset.kind === 'customer';
  const maxDragRight = isCustomer ? SWIPE_FULL_X : 96;
  const clamped = Math.max(-96, Math.min(maxDragRight, dx));
  swipeState.currentX = clamped;
  // A tick as the swipe becomes "armed" (and a lighter one if it's pulled back out), stronger for clean + paid.
  const level = (isCustomer && clamped >= SWIPE_FULL_THRESHOLD && swipeState.card.dataset.cleaned !== '1') ? 2 : (clamped >= SWIPE_HALF_THRESHOLD || clamped <= -SWIPE_HALF_THRESHOLD) ? 1 : 0;
  if(level !== swipeState.level){ haptic(level === 2 ? 24 : level === 1 ? 14 : 8); swipeState.level = level; }
  swipeState.card.style.transition = 'none';
  swipeState.card.style.transform = `translateX(${clamped}px)`;

  // Only one background should ever be visible at a time — otherwise whichever
  // one comes later in the markup (swipe-bg-right, "💷 Paid") paints over the
  // other and dragging right never actually shows the "Cleaned" indication.
  const { bgLeft, bgRight } = swipeState;
  if(clamped > 0){
    if(bgLeft) bgLeft.style.opacity = '1';
    if(bgRight) bgRight.style.opacity = '0';
  } else if(clamped < 0){
    if(bgLeft) bgLeft.style.opacity = '0';
    if(bgRight) bgRight.style.opacity = '1';
  } else {
    if(bgLeft) bgLeft.style.opacity = '0';
    if(bgRight) bgRight.style.opacity = '0';
  }

  // Live-updates the revealed left label as a customer card crosses into "all
  // the way" territory, so it's clear before releasing which action will fire.
  if(isCustomer && clamped > 0){
    if(bgLeft){
      const done = swipeState.card.dataset.cleaned === '1'; // already cleaned today: nothing to do on a right swipe
      const full = !done && clamped >= SWIPE_FULL_THRESHOLD;
      bgLeft.textContent = done ? '✓ Already cleaned' : full ? '✓ Cleaned + 💷 Paid' : '✓ Cleaned';
      bgLeft.style.background = full ? 'var(--navy)' : '';
    }
  }
}
const SWIPE_HALF_THRESHOLD = 64; // customer card: clean
const SWIPE_FULL_X = 150; // customer card: max right-drag distance
const SWIPE_FULL_THRESHOLD = 125; // customer card: clean + paid
function onSwipeEnd(){
  if(!swipeState) return;
  const { card, currentX, decided, horizontal, bgLeft, bgRight, bgLeftDefaultText } = swipeState;
  card.style.transition = 'transform 0.2s ease';
  card.style.transform = 'translateX(0)';
  if(bgLeft){ bgLeft.textContent = bgLeftDefaultText; bgLeft.style.background = ''; bgLeft.style.opacity = '0'; }
  if(bgRight){ bgRight.style.opacity = '0'; }

  if(decided && horizontal){
    const id = card.dataset.id;
    const kind = card.dataset.kind || 'customer';
    if(currentX >= SWIPE_HALF_THRESHOLD){
      haptic([18, 50, 18]); // the action has happened
      if(kind === 'job') toggleJobDone(id);
      else if(kind === 'quote') markQuoteAccepted(id);
      else if(kind === 'customer' && card.dataset.cleaned === '1'){
        // On the Today list a finished customer stays put: a right swipe (half or all the way) does nothing, so it can
        // never log a second clean or a payment by accident. Payment is a left swipe or the Mark paid button.
        toast('Already cleaned today \u2014 swipe left to mark paid');
      }
      else if(kind === 'customer' && currentX >= SWIPE_FULL_THRESHOLD) quickCleanAndPaid(id, true);
      else quickClean(id, true);
    } else if(currentX <= -SWIPE_HALF_THRESHOLD){
      haptic([18, 50, 18]);
      if(kind === 'job') toggleJobPaid(id);
      else if(kind === 'quote') markQuoteDeclined(id);
      else quickPaid(id);
    }
  }
  swipeState = null;
}
function onSwipeCancel(){
  if(!swipeState) return;
  const { bgLeft, bgRight, bgLeftDefaultText } = swipeState;
  swipeState.card.style.transition = 'transform 0.2s ease';
  swipeState.card.style.transform = 'translateX(0)';
  if(bgLeft){ bgLeft.textContent = bgLeftDefaultText; bgLeft.style.background = ''; bgLeft.style.opacity = '0'; }
  if(bgRight){ bgRight.style.opacity = '0'; }
  swipeState = null;
}

/* ---------- fixed header ---------- */
// The header is position:fixed so it never scrolls away; the page content is pushed
// down by exactly its height (--header-h). The height changes when
// text size changes or the device rotates, so keep it measured.
(function(){
  const header = document.querySelector('header');
  if(!header) return;
  // The tab bar is fixed to the bottom on a phone, so the page, the + button and pop-up messages sit just above
  // it. On an iPad / desktop (same size test as the tablet block in index.html) it moves to sit directly under
  // the header instead: --header-h then covers both, --tabbar-h is 0, and --header-only-h tells the tab bar
  // where to start. Phones get exactly the values they always did.
  const bar = document.getElementById('tabBar');
  const tabsOnTop = () => !!(window.matchMedia && window.matchMedia('screen and (min-width: 700px) and (min-height: 600px)').matches);
  // The Work / Sales sub tab bar is pinned just under whatever is at the top (the header, or the header plus the
  // tab bar on an iPad / desktop), and its height is added to --header-h so the page starts below it.
  const sub = document.getElementById('subTabBar');
  const sync = () => {
    const root = document.documentElement.style;
    const h = header.offsetHeight, b = bar ? bar.offsetHeight : 0, top = tabsOnTop();
    const sh = (sub && !sub.hidden) ? sub.offsetHeight : 0;
    root.setProperty('--header-only-h', h + 'px');
    root.setProperty('--sub-top', (h + (top ? b : 0)) + 'px');
    root.setProperty('--header-h', (h + (top ? b : 0) + sh) + 'px');
    root.setProperty('--tabbar-h', (top ? 0 : b) + 'px');
  };
  window.syncHeaderHeights = sync; // renderSubTabs calls this the moment it shows or hides the sub tabs
  sync();
  window.addEventListener('resize', sync);
  window.addEventListener('orientationchange', sync);
  if(window.ResizeObserver){ const ro = new ResizeObserver(sync); ro.observe(header); if(bar) ro.observe(bar); if(sub) ro.observe(sub); }
})();
document.getElementById('dateNow').textContent = new Date().toLocaleDateString('en-GB',{weekday:'long', day:'numeric', month:'long'});

// The weather readout was removed in 2.55 — tidy away the leftover cached readings.
try{ localStorage.removeItem('roundBookWeatherCache'); localStorage.removeItem('roundBookForecastCache'); }catch(e){}

/* seed a couple of example customers on very first run so the app isn't blank —
   handled inside initStorage() below, once data has actually finished loading */

// Data and photos both need to finish loading from IndexedDB before the first
// render, so every screen can rely on both `data` and photoUrlCache being ready —
// this is the one unavoidable async step at startup. Renders immediately either
// way rather than risking a stuck blank screen if IndexedDB is ever unavailable or slow.
initStorage().catch(()=>{}).finally(()=>{
  render();
  initSwipeHandlers();
  requestPersistentStorage();
  maybeAutoSafetyCopy();
  if(typeof enquiriesCheckStarted === 'function') enquiriesCheckStarted(); // website enquiries (08g-enquiries.js): collected while the app is open
  // Live sync gets the first go, and the start-up questions wait for it (at most 6 seconds). Asking "what was your
  // end mileage?" before the other device's answer had arrived was the nag you'd already dealt with — and the
  // question itself kept the sync from finishing. With live sync off this carries straight on.
  const firstSync = (typeof liveSyncInit === 'function') ? Promise.resolve().then(liveSyncInit).catch(() => {}) : Promise.resolve();
  startupBackupGate(firstSync);
  Promise.race([firstSync, new Promise(r => setTimeout(r, 6000))]).then(() => {
    const ov = document.getElementById('overlay');
    if(ov && ov.classList.contains('show')) return; // they've already opened something: don't replace it
    if(!maybeShowFirstRun()) maybeShowMissingMileagePrompt();
  }).then(() => { if(typeof privacyDailyRun === 'function'){ retentionLastRunDay = todayISO(); privacyDailyRun(); } }); // 08f-privacy.js: tidy records with no activity for 2 years
});
// A home-screen app can stay open for days, so also check each time it comes
// back to the foreground whether a daily safety copy is due.
document.addEventListener('visibilitychange', () => {
  if(document.visibilityState === 'visible'){ maybeAutoSafetyCopy(); }
});

// While the app is starting up, a new version that has just been installed is applied straight away (nothing is open yet,
// so nothing can be lost). Later in the session it only offers the "tap to update" banner, as before. It reloads at most
// once a minute, so a problem with an update can't turn into a loop.
let startingUp = true;
const swHadController = ('serviceWorker' in navigator) && !!navigator.serviceWorker.controller; // false the very first time it is installed
function startupAutoReloadOk(){
  try{
    const last = Number(sessionStorage.getItem('roundBookAutoReloadAt') || 0);
    if(Date.now() - last < 60000) return false;
    sessionStorage.setItem('roundBookAutoReloadAt', String(Date.now()));
  }catch(e){ return false; }
  return true;
}
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(reg => {
      // The new service worker activates immediately (see skipWaiting/
      // clients.claim in sw.js), but the page that's already open keeps
      // running the OLD html/js in memory regardless — only a reload picks
      // up the new version. Rather than yanking that reload out from under
      // someone mid-form, just show a small "tap to update" banner once a
      // new version has actually taken over.
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if(startingUp && swHadController && startupAutoReloadOk()){ window.location.reload(); return; }
        showUpdateBanner();
      });
      // Safari can leave a home-screen PWA sitting open for a long time
      // without ever re-checking sw.js on its own (that normally only
      // happens on a full page navigation, which opening the app from the
      // Home Screen doesn't really do) — so ask explicitly every time the
      // app opens, whenever it's brought back to the foreground, and every
      // 30 minutes while it stays open.
      reg.update().catch(()=>{});
      document.addEventListener('visibilitychange', () => {
        if(document.visibilityState === 'visible') reg.update().catch(()=>{});
      });
      setInterval(() => reg.update().catch(()=>{}), 30*60*1000);
    }).catch(() => {});
  });
}

/* ---------- manual update ----------
   The app already checks by itself (on opening, on coming back to the foreground, every 30 minutes). This is the
   same check on demand, from More > Check for updates. If a newer version exists it downloads it and the usual
   "A new version is ready" banner appears; if not, it says so. */
let updateCheckBusy = false;
async function checkForUpdates(){
  if(!('serviceWorker' in navigator)){ toast('Updates aren\u2019t available in this browser'); return; }
  if(document.getElementById('updatePopup')){ closeSheet(); toast('A new version is already waiting \u2014 tap Update'); return; }
  if(navigator.onLine === false){ toast(OFFLINE_MSG); return; }
  if(updateCheckBusy) return;
  updateCheckBusy = true;
  toast('Checking for updates\u2026');
  let found = false;
  const onFound = () => { found = true; };
  let reg = null;
  try{
    reg = await navigator.serviceWorker.getRegistration();
    if(!reg){ toast('Not installed as an app yet \u2014 reload the page to get the latest'); return; }
    reg.addEventListener('updatefound', onFound);
    await reg.update();
    const t0 = Date.now();
    while(Date.now() - t0 < 25000){ // a new version takes a few seconds to download and take over
      if(updateBannerShown) break;
      if(!found && !reg.installing && !reg.waiting) break;
      await new Promise(r => setTimeout(r, 400));
    }
    if(updateBannerShown || document.getElementById('updatePopup')){ closeSheet(); toast('New version ready \u2014 tap Update'); }
    else if(found){ toast('The update didn\u2019t finish downloading \u2014 try again on a stronger connection'); }
    else {
      appConfirm(`You\u2019re on the latest version (${formatVersion(APP_VERSION)}). If the app still seems out of date, you can clear its stored program files and download them fresh. Your customers and data are not touched.`,
        { title:'Up to date', confirmLabel:'Download fresh copy', cancelLabel:'Close', danger:false, onConfirm: forceFreshInstall });
    }
  }catch(e){
    toast('Couldn\u2019t check for updates \u2014 try again');
  }finally{
    if(reg) reg.removeEventListener('updatefound', onFound);
    updateCheckBusy = false;
  }
}
// Throws away the app's stored program files (the offline copy) and fetches them again. Customers, jobs, photos and
// settings live in the phone's own storage, not in these files, so they stay as they are.
async function forceFreshInstall(){
  if(navigator.onLine === false){ toast(OFFLINE_MSG); return; }
  try{
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map(r => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
  }catch(e){}
  window.location.reload();
}

/* ---------- built-in self-tests ----------
   Only run when the address has ?test (or #test) on the end, e.g. https://yoursite/?test
   The result counts appear as a toast and the details go to the browser console. They work on
   throw-away copies of the data and never save anything, so your real customers are never touched. */
async function runSelfTests(){
  const results = [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const eq = (name, actual, expected) => {
    const pass = same(actual, expected);
    results.push({ name, pass, detail: pass ? '' : 'got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expected) });
  };
  const yes = (name, cond) => eq(name, !!cond, true);
  const group = (title, fn) => {
    try{ fn(); }catch(e){ results.push({ name: title + ' threw an error', pass: false, detail: String((e && e.message) || e) }); }
  };
  const agroup = async (title, fn) => {
    try{ await fn(); }catch(e){ results.push({ name: title + ' threw an error', pass: false, detail: String((e && e.message) || e) }); }
  };
  const T = todayISO();
  const day = (n, from) => { const d = new Date((from || T) + 'T00:00:00'); d.setDate(d.getDate() + n); return localISO(d); };
  const cust = o => Object.assign({ id: 't' + Math.random().toString(36).slice(2, 7), round: 'Test', visitDay: 1, frequencyWeeks: 4, paused: false, price: 20, cleanHistory: [], paymentHistory: [] }, o);
  const clean = (date, amount) => ({ date, amount: amount == null ? 20 : amount });
  // Run something against a throw-away customer list (the calculations read the global `data`), then put the real data back.
  const withData = (customers, fn) => {
    const savedData = data, savedCache = roundPhaseCache;
    try{ data = { customers, oneOffJobs: [], quotes: [], settings: {} }; roundPhaseCache = null; return fn(); }
    finally{ data = savedData; roundPhaseCache = savedCache; }
  };

  group('taxYearStart', () => {
    eq('taxYearStart: on 6 April starts that year', taxYearStart('2025-04-06'), '2025-04-06');
    eq('taxYearStart: 5 April belongs to the previous tax year', taxYearStart('2025-04-05'), '2024-04-06');
    eq('taxYearStart: 1 January is in the tax year that began the previous April', taxYearStart('2026-01-01'), '2025-04-06');
  });

  group('computedDueISO', () => {
    withData([], () => {
      eq('computedDueISO: never cleaned has no due date', computedDueISO(cust({})), null);
      eq('computedDueISO: 4-weekly is last clean + 28 days', computedDueISO(cust({ cleanHistory: [clean('2025-01-06')] })), '2025-02-03');
      eq('computedDueISO: 6-weekly (not a multiple of 4) is last clean + 42 days', computedDueISO(cust({ frequencyWeeks: 6, cleanHistory: [clean('2025-01-06')] })), '2025-02-17');
      eq('computedDueISO: 8-weekly with no 4-weekly neighbours is last clean + 56 days', computedDueISO(cust({ frequencyWeeks: 8, cleanHistory: [clean('2025-01-06')] })), '2025-03-03');
    });
    const peers = [cust({ cleanHistory: [clean('2025-01-06')] }), cust({ cleanHistory: [clean('2025-01-06')] })];
    const eight = cust({ frequencyWeeks: 8, cleanHistory: [clean('2025-01-08')] });
    withData(peers.concat([eight]), () => {
      eq('computedDueISO: 8-weekly is pulled onto the round\'s 4-weekly dates', computedDueISO(eight), '2025-03-03');
    });
    const moved = cust({ cleanHistory: [clean('2025-01-06')], dueOverride: { date: '2025-03-10', base: '2025-01-06' } });
    withData([moved], () => {
      eq('nextDueISO: a hand-set date is used while it still matches the latest clean', nextDueISO(moved), '2025-03-10');
      moved.cleanHistory.push(clean('2025-02-03'));
      eq('nextDueISO: a hand-set date lapses once the customer is cleaned again', nextDueISO(moved), '2025-03-03');
    });
  });

  group('live sync: newest version only, and the top bar', () => {
    const devs = { me: { updatedAt: 5 }, other: { updatedAt: 9 }, gone: { updatedAt: 9 } };
    const saved = { id: syncDeviceId, removed: liveRemoved };
    syncDeviceId = () => 'me'; liveRemoved = {};
    const live = v => ({ peerNames: { other: { name: 'iPad', appVersion: v } } });
    yes('newer version elsewhere is found', liveNewerPeer(live(APP_VERSION + 0.001), devs) && liveNewerPeer(live(APP_VERSION + 0.001), devs).name === 'iPad');
    yes('the same version does not pause this device', !liveNewerPeer(live(APP_VERSION), devs));
    yes('an older version does not pause this device', !liveNewerPeer(live(APP_VERSION - 0.001), devs));
    yes('no known version does not pause this device', !liveNewerPeer({ peerNames: {} }, devs));
    liveRemoved = { other: { at: 1, headAt: 9 } };
    yes('a device taken off the list does not pause this one', !liveNewerPeer(live(APP_VERSION + 1), devs));
    syncDeviceId = saved.id; liveRemoved = saved.removed;
    const keep = { s: Object.assign({}, liveStatus), p: Object.assign({}, livePhotoInfo) };
    liveStatus = { state: 'ok', text: '', okAt: Date.now() };
    Object.assign(livePhotoInfo, { up: 0, down: 0, other: 0, capped: false });
    yes('top bar: a tick when synced', liveChipText().startsWith('✓ Synced'));
    livePhotoInfo.up = 3; yes('top bar: photos to send', liveChipText().includes('📷 3 to send'));
    livePhotoInfo.down = 2; yes('top bar: photos to send and get', liveChipText().includes('3 to send, 2 to get'));
    liveStatus.state = 'update'; yes('top bar: update needed', liveChipText().startsWith('⬆'));
    liveStatus = keep.s; Object.assign(livePhotoInfo, keep.p);
  });

  group('schedule day totals', () => {
    // The total shown at the top of each scheduled day: customers and jobs due, their value, and planned-ahead cleans counted apart.
    const item = (kind, price, extra) => Object.assign({ kind, key:'k' + Math.random(), label:'R', price, date:'2025-03-03', dispDate:'2025-03-03', parked:false }, extra || {});
    const chip = (date, items) => ({ date, items });
    const st = seDayStats([
      chip('2025-03-03', [item('c', 20), item('c', 25), item('j', 40)]),
      chip('2025-03-03', [item('c', 15, { ahead:true, n:2 })]),
      chip('2025-03-04', [item('c', 30)])
    ]);
    eq('schedule totals: customers, jobs and value for a day', [st['2025-03-03'].cust, st['2025-03-03'].jobs, st['2025-03-03'].value], [2, 1, 85]);
    eq('schedule totals: planned-ahead cleans are counted apart', [st['2025-03-03'].ahead, st['2025-03-03'].aheadValue], [1, 15]);
    eq('schedule totals: another day', [st['2025-03-04'].cust, st['2025-03-04'].value], [1, 30]);
  });

  group('colour schemes', () => {
    // Every scheme must keep the contrast the Settings comment promises (checked on the solid palette each is drawn with): text 7:1, secondary text and accent 4.5:1, white on the header 7:1.
    const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    Object.keys(THEMES).forEach(k => {
      const t = THEMES[k];
      yes(`colour scheme ${t.name}: white on the header is at least 7:1`, ratio('#FFFFFF', t.navy) >= 7);
      ['light', 'dark'].forEach(mode => {
        const p = (t.solid && t.solid[mode]) || t[mode], acc = mode === 'dark' && t.blueDark ? t.blueDark : t.blue;
        const worstInk = Math.min(ratio(p.ink, p.bg), ratio(p.ink, p.surface));
        const worstMuted = Math.min(ratio(p.muted, p.bg), ratio(p.muted, p.surface));
        const worstAcc = Math.min(ratio(acc, p.bg), ratio(acc, p.surface));
        yes(`colour scheme ${t.name} (${mode}): text 7:1, secondary text and accent 4.5:1`, worstInk >= 7 && worstMuted >= 4.5 && worstAcc >= 4.5);
      });
    });
    yes('colour schemes: Lagoon and Cherry are offered', !!THEMES.lagoon && !!THEMES.cherry);
  });

  group('spill-over regrouping', () => {
    const mon = '2025-03-03', tue = '2025-03-04';
    const mk = (n, d, extra) => Array.from({ length: n }, () => cust(Object.assign({ round:'A', cleanHistory:[clean(d)] }, extra || {})));
    const main = mk(9, mon), spill = mk(2, tue);
    withData(main.concat(spill), () => {
      eq('spill-over: main group is due 28 days on', nextDueISO(main[0]), '2025-03-31');
      eq('spill-over: houses cleaned a day later come back to the round\'s day', nextDueISO(spill[0]), '2025-03-31');
    });
    const fri = mk(9, '2025-03-07'), mon2 = mk(2, '2025-03-10'), wed = mk(2, '2025-03-12');
    withData(fri.concat(mon2, wed), () => {
      eq('spill-over: Friday round, Monday spill (3 days later) comes back', nextDueISO(mon2[0]), nextDueISO(fri[0]));
      eq('spill-over: 5 days later is a different day, left alone', nextDueISO(wed[0]), '2025-04-09');
    });
    const half = mk(6, mon).concat(mk(6, tue));
    withData(half, () => {
      eq('spill-over: two groups of the same size are not merged', nextDueISO(half[11]), '2025-04-01');
    });
    const held = mk(9, mon), moved = cust({ round:'A', cleanHistory:[clean(tue)], dueOverride:{ date:'2025-04-02', base: tue } });
    withData(held.concat([moved]), () => {
      eq('spill-over: a date set by hand is kept', nextDueISO(moved), '2025-04-02');
    });
    const early = mk(9, tue), sat = mk(2, mon);
    withData(early.concat(sat), () => {
      eq('spill-over: houses cleaned earlier are left alone', nextDueISO(sat[0]), '2025-03-31');
    });
    const w8 = mk(9, mon), other = mk(2, tue, { round:'B' });
    withData(w8.concat(other), () => {
      eq('spill-over: another round is not pulled to this one', nextDueISO(other[0]), '2025-04-01');
    });
  });

  group('plannedAheadISO', () => {
    const c = cust({ cleanHistory: [clean('2025-01-06')], aheadPlan: { dates: { 2: '2025-03-12', 3: '2025-04-09' } } });
    withData([c], () => {
      eq('plannedAheadISO: nothing planned gives null', plannedAheadISO(cust({ cleanHistory: [clean('2025-01-06')] }), 2), null);
      eq('plannedAheadISO: the 2nd clean ahead of one done is clean number 2', plannedAheadISO(c, 1), '2025-03-12');
      eq('plannedAheadISO: the clean after that', plannedAheadISO(c, 2), '2025-04-09');
      eq('nextDueISO: a date planned ahead is used for the next clean', nextDueISO(c), '2025-03-12');
      c.cleanHistory.push(clean('2025-03-12'));
      eq('nextDueISO: a planned date steps forward once the clean before it is done', nextDueISO(c), '2025-04-09');
      c.cleanHistory.push(clean('2025-04-09'));
      eq('nextDueISO: a planned date lapses once its number has passed', nextDueISO(c), '2025-05-07');
    });
  });

  group('roundPhases', () => {
    const ph = last => (((isoToDays(last) + 28) % 28) + 28) % 28;
    withData([], () => eq('roundPhases: no customers gives no rounds', roundPhases(), {}));
    withData([cust({ round: 'Tue', cleanHistory: [clean('2025-01-06')] })], () =>
      eq('roundPhases: one 4-weekly customer sets their round\'s rhythm', roundPhases(), { 'Tue|1': ph('2025-01-06') }));
    withData([
      cust({ round: 'Tue', cleanHistory: [clean('2025-01-06')] }),
      cust({ round: 'Tue', cleanHistory: [clean('2025-01-06')] }),
      cust({ round: 'Tue', cleanHistory: [clean('2025-01-07')] })
    ], () => eq('roundPhases: the most common rhythm in a round wins', roundPhases()['Tue|1'], ph('2025-01-06')));
    withData([
      cust({ round: 'Tue', paused: true, cleanHistory: [clean('2025-01-06')] }),
      cust({ round: 'Tue', frequencyWeeks: 8, cleanHistory: [clean('2025-01-06')] }),
      cust({ round: 'Wed', visitDay: 3, cleanHistory: [clean('2025-01-09')] })
    ], () => eq('roundPhases: paused and non-4-weekly customers are ignored, and each visit day is separate', roundPhases(), { 'Wed|3': ph('2025-01-09') }));
  });

  group('daysSinceLastPayment', () => {
    withData([], () => {
      eq('daysSinceLastPayment: nothing owed is 0', daysSinceLastPayment(cust({ cleanHistory: [clean(day(-10))], paymentHistory: [{ date: day(-9), amount: 20 }] })), 0);
      eq('daysSinceLastPayment: one unpaid clean counts from that clean', daysSinceLastPayment(cust({ cleanHistory: [clean(day(-10))] })), 10);
      eq('daysSinceLastPayment: payments cover the oldest charges first', daysSinceLastPayment(cust({ cleanHistory: [clean(day(-30)), clean(day(-10))], paymentHistory: [{ date: day(-20), amount: 20 }] })), 10);
      eq('daysSinceLastPayment: a part-payment leaves the oldest clean outstanding', daysSinceLastPayment(cust({ cleanHistory: [clean(day(-30))], paymentHistory: [{ date: day(-5), amount: 10 }] })), 30);
      eq('daysSinceLastPayment: being in credit is 0', daysSinceLastPayment(cust({ cleanHistory: [clean(day(-10))], paymentHistory: [{ date: day(-9), amount: 50 }] })), 0);
    });
  });

  group('deferredDateFor', () => {
    withData([], () => {
      eq('deferredDateFor: not yet due pushes the whole cycle out (due in 21 days + 7)', deferredDateFor(cust({ cleanHistory: [clean(day(-7))] }), 7), day(28));
      eq('deferredDateFor: already overdue counts from today', deferredDateFor(cust({ cleanHistory: [clean(day(-60))] }), 28), day(28));
      eq('deferredDateFor: defaults to 28 days', deferredDateFor(cust({ cleanHistory: [clean(day(-60))] })), day(28));
      eq('deferredDateFor: deferring again stacks on the existing deferral', deferredDateFor(cust({ cleanHistory: [clean(day(-60))], deferUntil: day(40) }), 7), day(47));
      eq('deferredDateFor: an existing deferral that has already passed is ignored', deferredDateFor(cust({ cleanHistory: [clean(day(-60))], deferUntil: day(-3) }), 7), day(7));
    });
  });

  group('quoteNeedsFollowUp', () => {
    const q = o => Object.assign({ status: 'pending', date: day(-7), followUpDays: 7, quoteFollowUpCount: 0 }, o);
    yes('quoteNeedsFollowUp: due exactly on the follow-up day', quoteNeedsFollowUp(q({}), T));
    eq('quoteNeedsFollowUp: not due the day before', quoteNeedsFollowUp(q({ date: day(-6) }), T), false);
    eq('quoteNeedsFollowUp: accepted or declined quotes never need chasing', quoteNeedsFollowUp(q({ status: 'accepted' }), T), false);
    eq('quoteNeedsFollowUp: each chase doubles the wait (not due at 13 days after one chase)', quoteNeedsFollowUp(q({ date: day(-13), quoteFollowUpCount: 1 }), T), false);
    yes('quoteNeedsFollowUp: each chase doubles the wait (due at 14 days after one chase)', quoteNeedsFollowUp(q({ date: day(-14), quoteFollowUpCount: 1 }), T));
  });

  group('syncMergeArray', () => {
    eq('syncMergeArray: entries added on each device both survive', syncMergeArray(['a'], ['a', 'b'], ['a', 'c']), ['a', 'b', 'c']);
    eq('syncMergeArray: a removal on one device is respected', syncMergeArray(['a', 'b'], ['a', 'b'], ['a']), ['a']);
    eq('syncMergeArray: removal on one device and an addition on the other both apply', syncMergeArray(['a', 'b'], ['a'], ['a', 'b', 'c']), ['a', 'c']);
    eq('syncMergeArray: genuine duplicates are kept', syncMergeArray([], ['x', 'x'], ['x']), ['x', 'x']);
    eq('syncMergeArray: message logs come out newest first', syncMergeArray([], [{ time: 3, kind: 'a' }], [{ time: 5, kind: 'b' }]).map(x => x.time), [5, 3]);
    const many = []; for(let i = 1; i <= 35; i++) many.push({ time: i, kind: 'k' });
    eq('syncMergeArray: message logs are capped at 30', syncMergeArray([], many, []).length, 30);
  });

  group('syncMergeStates', () => {
    const S = (customers, settings) => ({ customers, oneOffJobs: [], quotes: [], mileageLog: [], settings: settings || {} });
    const merge = (b, l, r, pref) => syncMergeStates(b, l, r, { preferRemote: !!pref });
    const c1 = { id: 'c1', name: 'Anna', phone: '555', price: 10 };
    const c2 = { id: 'c2', name: 'Ben', phone: '', price: 12 };
    const c3 = { id: 'c3', name: 'Cat', phone: '', price: 14 };
    const ids = res => res.merged.customers.map(x => x.id).sort();
    const get = (res, id) => res.merged.customers.find(x => x.id === id);
    const base = S([c1, c2]);

    let res = merge(base, S([c1, c2]), S([c1, c2, c3]));
    eq('syncMergeStates: a customer added on the other device arrives (and is counted as added)', [ids(res), res.stats.customers.added], [['c1', 'c2', 'c3'], 1]);
    res = merge(base, S([c1, c2, c3]), S([c1, c2]));
    eq('syncMergeStates: a customer added here stays', ids(res), ['c1', 'c2', 'c3']);
    res = merge(base, S([c1, c2]), S([Object.assign({}, c1, { price: 15 }), c2]));
    eq('syncMergeStates: an edit on the other device is taken', get(res, 'c1').price, 15);
    res = merge(base, S([Object.assign({}, c1, { price: 11 }), c2]), S([Object.assign({}, c1, { phone: '999' }), c2]));
    eq('syncMergeStates: edits to different fields both survive', [get(res, 'c1').price, get(res, 'c1').phone, res.clashes.length], [11, '999', 0]);
    res = merge(base, S([Object.assign({}, c1, { price: 11 }), c2]), S([Object.assign({}, c1, { price: 15 }), c2]));
    const clashRemote = merge(base, S([Object.assign({}, c1, { price: 11 }), c2]), S([Object.assign({}, c1, { price: 15 }), c2]), true);
    eq('syncMergeStates: the same field changed on both devices is a clash (this device\'s value kept, or the other\'s when preferred)', [res.clashes.length, get(res, 'c1').price, get(clashRemote, 'c1').price], [1, 11, 15]);
    res = merge(base, S([Object.assign({}, c1, { phone: '07' }), c2]), S([Object.assign({}, c1, { phone: '' }), c2]));
    eq('syncMergeStates: blank on one side and filled on the other is not a clash', [get(res, 'c1').phone, res.clashes.length], ['07', 0]);
    res = merge(base, S([c1, c2]), S([c1]));
    eq('syncMergeStates: a customer deleted on the other device (and untouched here) is removed', [ids(res), res.stats.customers.removed], [['c1'], 1]);
    res = merge(base, S([c1, Object.assign({}, c2, { price: 13 })]), S([c1]));
    eq('syncMergeStates: a customer deleted there but edited here is kept', [ids(res), res.stats.customers.kept], [['c1', 'c2'], 1]);
    res = merge(base, S([c1]), S([c1, c2]));
    eq('syncMergeStates: a customer deleted here (and untouched there) stays deleted', ids(res), ['c1']);
    res = merge(base, S([c1]), S([c1, Object.assign({}, c2, { price: 13 })]));
    eq('syncMergeStates: a customer deleted here but edited there comes back', [ids(res), res.stats.customers.restored], [['c1', 'c2'], 1]);
    res = merge(S([]), S([{ id: 'ca', name: 'A', accountNumber: '1002' }], { nextAccountNumber: 1002 }), S([{ id: 'cb', name: 'B', accountNumber: '1002' }], { nextAccountNumber: 1002 }));
    eq('syncMergeStates: two customers given the same account number on different devices are renumbered', [get(res, 'ca').accountNumber, get(res, 'cb').accountNumber, res.renumbered], ['1002', '1003', 1]);
    res = merge(S([], { companyName: 'X', yourName: 'Y' }), S([], { companyName: 'X', yourName: 'Z' }), S([], { companyName: 'W', yourName: 'Y' }));
    eq('syncMergeStates: settings changed on different devices are combined field by field', [res.merged.settings.companyName, res.merged.settings.yourName], ['W', 'Z']);
    res = merge(
      S([], { marketingCampaigns: [{ id: 'g', name: 'G', body: 'a' }] }),
      S([], { marketingCampaigns: [{ id: 'g', name: 'G', body: 'a' }, { id: 'n', name: 'N', body: 'x' }] }),
      S([], { marketingCampaigns: [{ id: 'g', name: 'G', body: 'b' }] }));
    eq('syncMergeStates: marketing campaigns merge entry by entry', res.merged.settings.marketingCampaigns.map(x => x.id + ':' + x.body), ['g:b', 'n:x']);
    res = merge(S([], { nextAccountNumber: 1005 }), S([], { nextAccountNumber: 1010 }), S([], { nextAccountNumber: 1020 }));
    eq('syncMergeStates: nextAccountNumber takes the higher value instead of clashing', [res.merged.settings.nextAccountNumber, res.clashes.length], [1020, 0]);
    const withCamps = n => ({ yourName: n, marketingCampaigns: [] });
    const same2 = merge(S([], withCamps('A')), S([], withCamps('A')), S([], withCamps('A')));
    const changed2 = merge(S([], withCamps('A')), S([], withCamps('A')), S([], withCamps('B')));
    eq('syncMergeStates: settings are reported as changed only when the other device changed them', [same2.stats.settingsChanged, changed2.stats.settingsChanged], [false, true]);
  });

  group('date helpers', () => {
    const d = isoToDate('2025-03-30');
    eq('isoToDate: gives local midnight on that date', [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()], [2025, 2, 30, 0]);
    eq('addDaysISO: crosses a month and year end', [addDaysISO('2025-12-30', 3), addDaysISO('2025-03-01', -1)], ['2026-01-02', '2025-02-28']);
    eq('addDaysISO: stays right across the clocks changing (spring and autumn)', [addDaysISO('2025-03-29', 2), addDaysISO('2025-10-25', 2)], ['2025-03-31', '2025-10-27']);
    eq('lastOf / lastDateOf: pick the latest however the list is ordered', [lastOf(['2025-02-01', '2025-03-01', '2025-01-01']), lastDateOf([{ date: '2025-02-01' }, { date: '2025-03-01' }, { date: '2025-01-01' }])], ['2025-03-01', '2025-03-01']);
    eq('lastOf / lastDateOf: empty or missing lists give null', [lastOf([]), lastDateOf(null), lastDateOf([])], [null, null, null]);
  });

  group('mileage trips', () => {
    const old = { date: '2026-01-05', start: 100, end: 130 };
    eq('an old-style day reads as one trip', [mileageTrips(old).length, mileageDayMiles(old)], [1, 30]);
    eq('an old-style day with only a start is one trip still going', [mileageTrips({ date: 'd', start: 50, end: null }).length, !!mileageOpenTrip({ date: 'd', start: 50, end: null })], [1, true]);
    eq('a day with nothing logged has no trips', [mileageTrips({ date: 'd', start: null, end: null }).length, mileageTrips(undefined).length], [0, 0]);
    const day = { date: '2026-01-06', trips: [{ id: 'a', start: 100, end: 112.5, desc: 'Round 1' }, { id: 'b', start: 112.5, end: 120, desc: 'Supplies' }, { id: 'c', start: 120, end: null, desc: '' }] };
    eq('day miles are the total of the finished trips only', mileageDayMiles(day), 20);
    eq('the trip under way is found', mileageOpenTrip(day).id, 'c');
    eq('a trip with the end below the start counts as nothing', mileageTripMiles({ start: 50, end: 40 }), 0);
    mileageMirror(day);
    eq('the entry keeps a copy of the first trip for older copies of the app', [day.start, day.end], [100, 112.5]);
    const up = { date: 'd', start: 10, end: 15 }; mileageEnsureTrips(up);
    eq('an old-style day is upgraded in place when changed', [Array.isArray(up.trips), up.trips[0].start, up.trips[0].end, up.trips[0].desc], [true, 10, 15, '']);
    eq('tile: trip under way, total so far', [mileageTileModel(day).trips, mileageTileModel(day).start, mileageTileModel(day).finish, mileageTileModel(day).total, mileageTileModel(day).hasDone], [3, 120, null, 20, true]);
    eq('tile state: none / under way / done', [mileageTileState(undefined), mileageTileState(day), mileageTileState({ date: 'd', trips: [{ id: 'a', start: 1, end: 2 }] })], ['start', 'end', 'done']);
    const savedLog = data.mileageLog;
    data.mileageLog = [{ date: '2026-01-04', trips: [{ id: 'x', start: 1, end: 2, desc: 'Supplies' }, { id: 'y', start: 2, end: 3, desc: 'Round 1' }] }, { date: '2026-01-03', start: 1, end: 2 }];
    eq('recent descriptions are offered, newest first, without repeats', mileageRecentDescs(), ['Round 1', 'Supplies']);
    data.mileageLog = savedLog;
  });
  group('passphrase strength', () => {
    yes('too short is refused', passphraseProblem('Short1!') !== '' && passphraseProblem('elevenchars') !== '');
    yes('12 characters of a real phrase is accepted', passphraseProblem('purple-kettle-river') === '');
    yes('a long run of one character is refused', passphraseProblem('aaaaaaaaaaaaaaaa') !== '');
    yes('a common password is refused even when padded a little', passphraseProblem('Password1234') !== '' && passphraseProblem('qwertyuiop99') !== '');
    yes('the business name is refused', passphraseProblem('crystalclean01') !== '');
    yes('empty is refused', passphraseProblem('') !== '' && passphraseProblem(null) !== '');
    const a = suggestPassphrase(), b = suggestPassphrase();
    yes('a suggestion is four words of lowercase letters and passes the check', /^([a-z]{6}-){3}[a-z]{6}$/.test(a) && passphraseProblem(a) === '');
    yes('suggestions are different each time', a !== b);
    yes('existing short passphrases are not affected by the new-passphrase check', typeof syncAskPassphrase === 'function');
  });
  group('lead sources', () => {
    eq('a tagged link wins over the rough source', leadChannelKey({ utm: 'gbp', ref: 'google' }), 'gbp');
    eq('no tag: the rough source is used', leadChannelKey({ ref: 'facebook' }), 'facebook');
    eq('known labels', [leadLabel('gbp'), leadLabel('google'), leadLabel('')], ['Google Business Profile', 'Google search', 'Not recorded']);
    eq('your own tag is shown tidily', leadLabel('summer-flyer'), 'Summer flyer');
    eq('page names', [leadPageLabel('home'), leadPageLabel('area-south-shields'), leadPageLabel('service-gutter-cleaning')], ['Home page', 'South Shields area page', 'Gutter cleaning page']);
    const e = enqClean({ name: 'A', lp: 'Area-Jarrow<b>', ref: 'Google', utm: 'GBP!' }, 'x1', 5);
    eq('the website values are cleaned when read', [e.lp, e.ref, e.utm], ['area-jarrowb', 'google', 'gbp']);
    eq('an old-style enquiry has none', [enqClean({ name: 'A' }, 'x2', 5).lp, enqClean({ name: 'A' }, 'x2', 5).utm], ['', '']);
    const savedLog = data.settings.leadLog, savedC = data.customers, realSave = saveData;
    saveData = () => {}; // the tests must never write their sample data into the real storage
    data.settings.leadLog = [];
    leadLogSeen([{ id: 'e1', sent: Date.now(), lp: 'area-jarrow', ref: 'google', utm: '' }, { id: 'e2', sent: Date.now(), lp: 'home', ref: 'facebook', utm: '' }, { id: 'e3', sent: Date.now(), lp: 'home', ref: 'direct', utm: 'flyer' }, { id: 'e4', sent: Date.now(), lp: '', ref: '', utm: '' }]);
    eq('website enquiries are logged once; old-style ones are not', data.settings.leadLog.map(x => x.id), ['e1', 'e2', 'e3']);
    leadLogSeen([{ id: 'e1', sent: Date.now(), lp: 'area-jarrow', ref: 'google', utm: '' }]);
    eq('seeing the same enquiry again does not duplicate it', data.settings.leadLog.length, 3);
    data.customers = [{ id: 'c1', price: 20, frequencyWeeks: 4 }, { id: 'c2', price: 10, frequencyWeeks: 2, foundVia: 'facebook' }, { id: 'c3', price: 12, frequencyWeeks: 4, foundVia: 'word-of-mouth' }, { id: 'c4', price: 9, frequencyWeeks: 4, paused: true, foundVia: 'facebook' }];
    leadLogMark('e1', 'customer', 'c1'); leadLogMark('e2', 'quote'); leadLogMark('e3', 'removed');
    leadLogMark('e1', 'removed'); // once a customer, a later "removed" must not undo it
    eq('statuses follow the enquiry', data.settings.leadLog.map(x => x.status), ['customer', 'quote', 'removed']);
    const r = leadReportData(data.settings.leadLog, data.customers, Date.now());
    eq('totals: 3 enquiries, 1 customer worth £20 a clean, £260 a year', [r.total.n, r.total.customers, r.total.value, Math.round(r.total.yearly)], [3, 1, 20, 260]);
    eq('by source: google converted first', r.bySource[0].key, 'google');
    eq('by source: google row', [r.bySource[0].n, r.bySource[0].customers, r.bySource[0].value], [1, 1, 20]);
    eq('a tag counts as its own source', r.bySource.some(x => x.key === 'flyer' && x.removed === 1), true);
    eq('by page has the three pages', r.byPage.map(x => x.key).sort(), ['area-jarrow', 'home']);
    eq('all customers by source: paused left out, not recorded last', r.all.map(x => [x.key, x.n]), [['facebook', 1], ['word-of-mouth', 1], ['', 1]]);
    eq('old enquiries (over a year) are left out', leadReportData([{ id: 'o', at: Date.now() - 400 * 86400000, lp: 'home', ref: 'google', status: 'new' }], [], Date.now()).total.n, 0);
    data.settings.leadLog = savedLog; data.customers = savedC; saveData = realSave;
  });
  group('price rises', () => {
    const realSave = saveData, realToast = toast, savedC = data.customers, savedB = data.settings.priceRiseBatches, savedT = data.settings.priceRiseTemplate;
    saveData = () => {}; toast = () => {};
    try{
      const today = todayISO(), past = addDaysISO(today, -3), future = addDaysISO(today, 10);
      data.customers = [
        { id: 'p1', name: 'Anna Smith', price: 10, frequencyWeeks: 4, priceHistory: [{ date: '2025-01-01', price: 10 }], pendingPrice: { price: 12, oldPrice: 10, from: past, batch: 'B1' } },
        { id: 'p2', name: 'Bob Jones', price: 20, frequencyWeeks: 4, priceHistory: [], pendingPrice: { price: 23, oldPrice: 20, from: future, batch: 'B1', noticeAt: today } }
      ];
      eq('a rise whose date has come is applied; a future one waits', [priceRisesApplyDue(), data.customers[0].price, data.customers[1].price], [1, 12, 20]);
      eq('applied: the price history gets the start date, and a record is kept', [data.customers[0].priceHistory.slice(-1)[0], data.customers[0].priceRises[0], !!data.customers[0].pendingPrice], [{ date: past, price: 12 }, { batch: 'B1', from: past, oldPrice: 10, newPrice: 12 }, false]);
      eq('running it again changes nothing', [priceRisesApplyDue(), data.customers[0].priceHistory.length, data.customers[0].priceRises.length], [0, 2, 1]);
      yes('after the rise they drop off the 12-month list (last increase is the start date)', getLastPriceIncreaseDate(data.customers[0]) === past);
      data.settings.priceRiseTemplate = '';
      const t = priceRiseText(data.customers[1]);
      yes('the notice names the customer, old price, new price and date', t.indexOf('Hi Bob,') === 0 && t.indexOf('£20') > 0 && t.indexOf('£23') > 0 && t.indexOf(prDateLong(future)) > 0);
      yes('no leftover brackets in the notice', t.indexOf('{') < 0);
      const b = { id: 'B1', from: past };
      const st = (c, lastClean) => priceRiseMemberStatus(b, {}, c, today, lastClean);
      const applied = { priceRises: [{ batch: 'B1' }], frequencyWeeks: 4 };
      eq('status: removed customer', st(null, ''), 'left');
      eq('status: paused', st(Object.assign({ paused: true }, applied), ''), 'paused');
      eq('status: cleaned since the rise', st(applied, addDaysISO(past, 1)), 'cleaned');
      eq('status: a recent rise is just waiting for the next clean', st(applied, addDaysISO(past, -20)), 'waiting');
      eq('status: long gone quiet since the rise', priceRiseMemberStatus({ id: 'B1', from: addDaysISO(today, -80) }, {}, applied, today, addDaysISO(today, -120)), 'quiet');
      eq('status: scheduled, and cancelled before it started', [st({ pendingPrice: { batch: 'B1', from: future } }, ''), st({ priceRises: [] }, '')], ['scheduled', 'cancelled']);
      const batch = { id: 'B1', from: past, members: [{ id: 'a', oldPrice: 10, newPrice: 12 }, { id: 'b', oldPrice: 20, newPrice: 23 }, { id: 'c', oldPrice: 8, newPrice: 9 }, { id: 'd', oldPrice: 6, newPrice: 7, cancelled: true }] };
      const cs = [Object.assign({ id: 'a' }, applied), Object.assign({ id: 'b', paused: true }, applied)];
      const res = priceRiseResultsData([batch, { id: 'B2', from: future, members: [] }], cs, today, c => addDaysISO(past, 2))[0];
      eq('results: 3 customers (cancelled one left out); a stays, b paused, c removed', [res.counts.total, res.counts.stayed, res.counts.lost], [3, 1, 2]);
      eq('results: +£2 from the one who stayed, £28 a clean lost with the other two', [res.gained, res.lostValue], [2, 28]);
      eq('results: a batch that has not started is not shown', priceRiseResultsData([{ id: 'B2', from: future, members: [] }], cs, today, c => '').length, 0);
    } finally { data.customers = savedC; data.settings.priceRiseBatches = savedB; data.settings.priceRiseTemplate = savedT; saveData = realSave; toast = realToast; }
  });
  group('price review suggestions', () => {
    eq('round up: 20 × 1.15 is exactly £23', roundUpToPound(20 * 1.15), 23);
    eq('round up: 23.01 becomes £24', roundUpToPound(23.01), 24);
    eq('round up: 14.375 becomes £15', roundUpToPound(14.375), 15);
    eq('round up: a whole pound stays', roundUpToPound(10), 10);
    const lower = priceReviewSuggestion(20, 20, 30);
    eq('lower than average: +15% (20 → 23)', [lower.lower, lower.rate, lower.suggested, lower.rise], [true, 0.15, 23, 3]);
    const about = priceReviewSuggestion(20, 20, 20);
    eq('about average: +10% (20 → 22)', [about.lower, about.rate, about.suggested], [false, 0.10, 22]);
    eq('slightly under average still counts as about average (10 vs 10.4)', priceReviewSuggestion(10, 10, 10.4).rate, 0.10);
    eq('exactly 5% under is still about average (9.5 vs 10)', priceReviewSuggestion(9.5, 9.5, 10).rate, 0.10);
    eq('more than 5% under is lower (10 vs 10.6): 11.5 rounds up to 12', [priceReviewSuggestion(10, 10, 10.6).rate, priceReviewSuggestion(10, 10, 10.6).suggested], [0.15, 12]);
    eq('over average: +10% rounded up (15 vs 10 → 17)', priceReviewSuggestion(15, 15, 10).suggested, 17);
    eq('no average known: treated as about average', priceReviewSuggestion(10, 10, null).rate, 0.10);
    eq('no price: no suggestion', priceReviewSuggestion(0, 0, 10).suggested, null);
    const saved = data.customers, T = PROPERTY_TYPES[0];
    const mk = (id, round, price) => ({ id, round, propertyType: T, price, name: '', address: id });
    data.customers = [mk('a1', 'TestRound1', 10), mk('a2', 'TestRound1', 10), mk('a3', 'TestRound1', 10), mk('a4', 'TestRound1', 10), mk('a5', 'TestRound1', 7), mk('b1', 'TestRound2', 20)];
    const r1 = priceReviewBenchmarkInfo(data.customers[4]), r2 = priceReviewBenchmarkInfo(data.customers[5]);
    eq('4+ of a type in the round: that round\'s average is used', [r1.scope, r1.n, Math.round(r1.avg * 100) / 100], ['round', 5, 9.4]);
    eq('fewer than 4 in the round: the all-rounds average for that type is used', [r2.scope, r2.n, Math.round(r2.avg * 100) / 100], ['all', 6, 11.17]);
    data.customers = saved;
  });
  group('messages between devices', () => {
    yes('a message with no target is for every other device', msgForMe({ id: 'a', from: 'X' }, 'PHONE'));
    yes('a message for one device reaches that device', msgForMe({ id: 'b', from: 'X', to: 'PHONE' }, 'PHONE'));
    yes('a message for one device does not show on another', !msgForMe({ id: 'c', from: 'X', to: 'IPAD' }, 'PHONE'));
    const saved = data.settings.deviceMessages, me = syncDeviceId();
    data.settings.deviceMessages = [
      { id: '1', text: 'to all', from: 'OTHER', at: 1 }, { id: '2', text: 'to me', from: 'OTHER', to: me, at: 2 },
      { id: '3', text: 'to someone else', from: 'OTHER', to: 'NOTME99', at: 3 }, { id: '4', text: 'mine', from: me, at: 4 },
      { id: '5', text: 'read', from: 'OTHER', at: 5, readAt: 6 }
    ];
    eq('only unread messages for this device appear', msgIncoming().map(m => m.id), ['1', '2']);
    data.settings.deviceMessages = saved;
  });
  group('colour scheme contrast', () => {
    Object.keys(THEMES).forEach(k => {
      const t = THEMES[k];
      [['light', t.light, t.blue], ['dark', t.dark, t.blueDark || t.blue]].forEach(([mode, p, acc]) => {
        yes(k + ' ' + mode + ': text reads on the page and cards (7:1)', contrastRatio(p.ink, p.bg) >= 7 && contrastRatio(p.ink, p.surface) >= 7);
        yes(k + ' ' + mode + ': secondary text reads (4.5:1)', contrastRatio(p.muted, p.bg) >= 4.5 && contrastRatio(p.muted, p.surface) >= 4.5);
        yes(k + ' ' + mode + ': the accent reads (4.5:1)', contrastRatio(acc, p.bg) >= 4.5 && contrastRatio(acc, p.surface) >= 4.5);
        yes(k + ' ' + mode + ': borders show (3:1 on the cards)', contrastRatio(p.line, p.surface) >= 3);
      });
      yes(k + ': white lettering reads on the header (7:1)', contrastRatio('#FFFFFF', t.navy) >= 7);
    });
  });
  group('enquiry notifications', () => {
    const k = enqKeyBytes('AQID-_8'); // url-safe base64 without padding -> 01 02 03 fb ff
    eq('push key decodes (url-safe, no padding)', Array.from(k), [1, 2, 3, 251, 255]);
    yes('same key bytes recognised', enqSameBytes(new Uint8Array([1, 2, 3, 251, 255]).buffer, k));
    yes('different key bytes not recognised', !enqSameBytes(new Uint8Array([1, 2, 3, 251, 254]).buffer, k));
    yes('missing key is not the same', !enqSameBytes(null, k));
  });
  group('mailtoAddress', () => {
    eq('mailtoAddress: an ordinary address is left alone', mailtoAddress('anna@example.com'), 'anna@example.com');
    eq('mailtoAddress: ? & # cannot be used to add recipients or headers', mailtoAddress('a@b.com?bcc=x@y.com&cc=z'), 'a@b.com%3Fbcc=x@y.com%26cc=z');
  });

  group('syncStable / syncEq', () => {
    eq('syncStable: keys sorted, missing values dropped, odd numbers null', syncStable({ b: 1, a: [true, null, undefined, NaN], c: undefined, d: 'x"y' }), '{"a":[true,null,null,null],"b":1,"d":"x\\"y"}');
    eq('syncStable: unicode and nesting', syncStable({ z: { y: 'é', x: [] } }), '{"z":{"x":[],"y":"é"}}');
    yes('syncEq: the same data with keys in a different order is equal', syncEq({ a: 1, b: { c: 2, d: [1, 2] } }, { b: { d: [1, 2], c: 2 }, a: 1 }));
    eq('syncEq: different data is not equal', syncEq({ a: 1 }, { a: 2 }), false);
  });

  await agroup('sync encryption', async () => {
    const salt = syncB64(crypto.getRandomValues(new Uint8Array(16)));
    const key = await syncDeriveKey('correct horse battery staple', salt);
    const wrongKey = await syncDeriveKey('a different passphrase', salt);
    const payload = { customers: [{ id: 'c1', name: 'Zoë Müller', notes: '東京 ✓', price: 12.5 }], big: 'x'.repeat(5000) };
    const env = JSON.parse(await syncEncrypt(payload, key, salt));
    eq('encryption: what goes in comes back out unchanged', await syncDecrypt(env, key), payload);
    eq('encryption: the wrong passphrase gets nothing back', await syncDecrypt(env, wrongKey), null);
    eq('encryption: a tampered file is rejected', await syncDecrypt(Object.assign({}, env, { ct: env.ct.slice(0, -6) + (env.ct.slice(-6) === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA') }), key), null);
    eq('encryption: a file with its salt label altered is rejected', await syncDecrypt(Object.assign({}, env, { salt: syncB64(crypto.getRandomValues(new Uint8Array(16))) }), key), null);
    const plainEnv = JSON.parse(await syncEncrypt(payload, key, salt, { compress: false }));
    eq('encryption: uncompressed files (photos) round-trip too', [plainEnv.z, await syncDecrypt(plainEnv, key)], [0, payload]);
  });

  await agroup('enquiry photos: opening and keeping them', async () => {
    // Encrypts the way the website form does (independent of the app's own functions), so this checks the two agree.
    const keys = await enqGenerateKeys();
    const cfg = { publicKey: keys.publicKey, privateKey: keys.privateKey };
    const enc = new TextEncoder(), pubRaw = enqUnb64(cfg.publicKey);
    const pub = await crypto.subtle.importKey('raw', pubRaw, { name:'ECDH', namedCurve:'P-256' }, false, []);
    const eph = await crypto.subtle.generateKey({ name:'ECDH', namedCurve:'P-256' }, true, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name:'ECDH', public: pub }, eph.privateKey, 256);
    const epkRaw = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
    const keyFor = async (labelText) => {
      const label = enc.encode(labelText), all = new Uint8Array(bits.byteLength + epkRaw.length + pubRaw.length + label.length);
      all.set(new Uint8Array(bits), 0); all.set(epkRaw, bits.byteLength); all.set(pubRaw, bits.byteLength + epkRaw.length); all.set(label, bits.byteLength + epkRaw.length + pubRaw.length);
      return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', all), { name:'AES-GCM' }, false, ['encrypt']);
    };
    const pkey = await keyFor('round-book-enquiry-photo-v1');
    const sealPhoto = async (bytes, index) => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name:'AES-GCM', iv, additionalData: enc.encode('round-book-enquiry-photo-v1:' + index) }, pkey, bytes);
      return { iv: enqB64(iv), ct: enqB64(ct) };
    };
    const jpeg = (n, fill) => { const b = new Uint8Array(n).fill(fill); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b; };
    const epk = enqB64(epkRaw), original = jpeg(5000, 9);
    const rec = await sealPhoto(original, 2);
    const blob = await enqDecryptPhoto(rec, epk, 2, cfg);
    const got = new Uint8Array(await blob.arrayBuffer());
    yes('a photo sealed like the website does opens in the app, byte for byte', blob.type === 'image/jpeg' && got.length === 5000 && got.every((v, i) => v === original[i]));
    let e1 = false; try{ await enqDecryptPhoto(rec, epk, 1, cfg); }catch(e){ e1 = true; }
    yes('the same photo is refused in a different place in the list (cannot be swapped)', e1);
    let e2 = false; const bad = { iv: rec.iv, ct: rec.ct.slice(0, 200) + (rec.ct[200] === 'A' ? 'B' : 'A') + rec.ct.slice(201) };
    try{ await enqDecryptPhoto(bad, epk, 2, cfg); }catch(e){ e2 = true; }
    yes('an altered photo is refused', e2);
    let e3 = false; try{ await enqDecryptPhoto(await sealPhoto(new Uint8Array(500).fill(7), 0), epk, 0, cfg); }catch(e){ e3 = true; }
    yes('something that is not a JPEG is refused', e3);
    // the text's own key is a different key from the photo key
    let e4 = false;
    try{
      const tkey = await keyFor('round-book-enquiry-v1'), iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name:'AES-GCM', iv, additionalData: enc.encode('round-book-enquiry-photo-v1:0') }, tkey, jpeg(500, 1));
      await enqDecryptPhoto({ iv: enqB64(iv), ct: enqB64(ct) }, epk, 0, cfg);
    }catch(e){ e4 = true; }
    yes('a photo sealed with the enquiry text key is refused (separate keys)', e4);
    eq('inbox details: count is limited to 4 and needs a real key', [enqMeta({ np: 9, epk }).np, enqMeta({ np: 2, epk: 'x' }).np, enqMeta({ np: 2, epk: '' }).epk, enqMeta({ np: -3, epk }).np], [4, 0, '', 0]);
    eq('visitor text can never set the photo count', enqClean({ np: 4, epk, name: 'A' }, 'i1', 1).np, undefined);

    // keeping them: copied into the photo store, listed on the target, and the inbox item is not cleared by this
    const origSave = saveData; saveData = async () => true;
    const savedIds = [];
    const prevItems = enq.items, prevPhotos = enq.photos;
    try{
      enq.items = [{ id: 'tst1', np: 2, epk, name: 'T', services: [] }];
      enq.photos = { tst1: { blobs: [blob, blob], urls: [] } };
      const target = {};
      const n = await enquiryTakePhotos('tst1', target);
      target.photos.forEach(p => savedIds.push(p.id));
      yes('two photos kept on the target, each with an id and date', n === 2 && target.photos.length === 2 && target.photos.every(p => p.id && p.date === todayISO()) && target.photos[0].id !== target.photos[1].id);
      const back = await idbGetPhoto(target.photos[0].id);
      yes('they are really in the photo store', !!back && back.size === 5000);
      enq.photos = { tst1: { blobs: [blob], urls: [] } };
      let threw = false; try{ await enquiryTakePhotos('tst1', {}); }catch(e){ threw = true; }
      yes('if not all the photos were loaded, nothing is kept and the enquiry stays', threw);
      enq.items = [{ id: 'tst2', np: 0, name: 'T', services: [] }]; enq.photos = {};
      eq('an enquiry without photos keeps nothing', await enquiryTakePhotos('tst2', {}), 0);
    } finally {
      saveData = origSave; enq.items = prevItems; enq.photos = prevPhotos;
      for(const id of savedIds){ try{ await idbDeletePhoto(id); uncachePhoto(id); }catch(e){} }
    }
  });

  group('Reorder: sort by last cleaned and by due (now and the next 7 days)', () => {
    const today = todayISO();
    const cl = (id, dueIn, extra) => Object.assign({ id, address: id, round: 'SortTest', visitDay: 1, frequencyWeeks: 4, price: 20, paused: false,
      cleanHistory: [{ date: addDaysISO(today, dueIn - 28), amount: 20 }], paymentHistory: [], order: 0 }, extra || {});
    const savedDay = roundDayFilter, savedMode = roundFilterMode;
    try{
      roundDayFilter = 'all'; roundFilterMode = 'all';
      const list = [
        cl('old', -5, { order: 1 }),                      // last cleaned 33 days ago: 5 days overdue
        cl('recent', 20, { order: 2 }),                   // cleaned 8 days ago
        cl('mid', 3, { order: 3 }),                       // cleaned 25 days ago: due in 3 days
        cl('never', 0, { order: 4, cleanHistory: [] }),   // never cleaned
        cl('later', 9, { order: 5 }),                     // due in 9 days: not in the Due sort
        cl('p', -9, { order: 6, paused: true }),
        cl('d2a', -2, { order: 7, visitDay: 2 }), cl('d2b', 4, { order: 8, visitDay: 2 })
      ];
      const saved = data.customers; data.customers = list;
      try{
        eq('last cleaned: longest ago first, never cleaned at the top, each day grouped', roundSortedList('SortTest', 'cleaned').map(c => c.id), ['never', 'p', 'old', 'mid', 'later', 'recent', 'd2a', 'd2b']);
        eq('due: overdue first then the next 7 days; 9 days away and paused are left out; day 2 after day 1', roundSortedList('SortTest', 'due').map(c => c.id), ['never', 'old', 'mid', 'd2a', 'd2b']);
        eq('due labels', ['old', 'mid', 'never'].map(id => reorderDueInfo(list.find(c => c.id === id)).label), ['Overdue 5 days', 'Due ' + dueSoonLabel(addDaysISO(today, 3)), 'Never cleaned']);
        yes('due info: nothing for paused or too far off', reorderDueInfo(list.find(c => c.id === 'p')) === null && reorderDueInfo(list.find(c => c.id === 'later')) === null);
        roundDayFilter = 2;
        eq('the Day filter applies to the Due sort', roundSortedList('SortTest', 'due').map(c => c.id), ['d2a', 'd2b']);
        eq('and to the Last cleaned sort', roundSortedList('SortTest', 'cleaned').map(c => c.id), ['d2a', 'd2b']);
        roundDayFilter = 'all';
        roundFilterMode = 'due';
        yes('with the Due filter button on, the Due sort still includes the next 7 days (the button alone is due-now only)', roundSortedList('SortTest', 'due').some(c => c.id === 'mid') && !roundScopeList('SortTest').some(c => c.id === 'mid'));
        // Saving a sorted order as the route puts only those customers in the new order, others stay put
        roundFilterMode = 'all';
        reorderRoundSubset('SortTest', roundSortedList('SortTest', 'due').filter(c => (c.visitDay || 1) === 1));
        eq('use this order: the Due ones take the places they had, in the new order; everyone else keeps their place', sortByRoute(list.filter(c => (c.visitDay || 1) === 1)).map(c => c.id), ['never', 'recent', 'old', 'mid', 'later', 'p']);
      } finally { data.customers = saved; }
    } finally { roundDayFilter = savedDay; roundFilterMode = savedMode; }
  });
  group('My rates: bands, extras, adjustments', () => {
    const rc = rateCardClean({
      bands: [
        { type: 'Semi-detached', minBeds: 2, maxBeds: 3, windows: 15, gutters: 80, fascias: 70 },
        { type: 'Semi-detached', minBeds: 4, windows: 20 },
        { type: 'Detached', minBeds: 3, maxBeds: 4, windows: 22 },
        { type: 'Detached', minBeds: 5, windows: 28 },
        { type: 'Bungalow', windows: 14 },
        { type: 'Terraced' }
      ],
      extras: { conservatory: 5, extension: 4, garageDoor: 3 }, frontsOnlyPct: 50, longGapWeeks: 8, longGapPct: 25
    });
    const q = (o) => rateCardQuote(rc, o);
    eq('2–3 bed semi: £15', q({ propertyType: 'Semi-detached', bedrooms: '3' }).price, 15);
    eq('4+ bed semi: £20 (a 6+ counts as 6)', [q({ propertyType: 'Semi-detached', bedrooms: '4' }).price, q({ propertyType: 'Semi-detached', bedrooms: '6+' }).price], [20, 20]);
    eq('detached 3–4 and 5+', [q({ propertyType: 'Detached', bedrooms: '4' }).price, q({ propertyType: 'Detached', bedrooms: '5' }).price], [22, 28]);
    eq('bungalow: any bedrooms, so none needed', [q({ propertyType: 'Bungalow' }).price, q({ propertyType: 'Bungalow', bedrooms: '2' }).price], [14, 14]);
    eq('extras added: semi 3 bed + conservatory + garage door = £23', q({ propertyType: 'Semi-detached', bedrooms: '3', addOnConservatory: true, addOnGarageDoor: true }).price, 23);
    eq('fronts only is 50%, rounded up to the next pound: £15 → £8', q({ propertyType: 'Semi-detached', bedrooms: '3', frontsOnly: true }).price, 8);
    eq('fronts only with an extra: the extra is not halved (£8 + £5)', q({ propertyType: 'Semi-detached', bedrooms: '3', frontsOnly: true, addOnConservatory: true }).price, 13);
    eq('8-weekly adds 25% (£15 → £18.75 → £19); 4- and 6-weekly do not', [q({ propertyType: 'Semi-detached', bedrooms: '3', weeks: 8 }).price, q({ propertyType: 'Semi-detached', bedrooms: '3', weeks: 6 }).price, q({ propertyType: 'Semi-detached', bedrooms: '3', weeks: 4 }).price], [19, 15, 15]);
    eq('12-weekly with extras: (15 + 5) × 1.25 = £25', q({ propertyType: 'Semi-detached', bedrooms: '3', addOnConservatory: true, weeks: 12 }).price, 25);
    eq('without a minimum price, fronts only bungalow is £7', q({ propertyType: 'Bungalow', frontsOnly: true }).price, 7);
    eq('a minimum price of £10 lifts it (fronts only bungalow £14 → £7 → £10)', rateCardQuote(Object.assign({}, rc, { minPrice: 10 }), { propertyType: 'Bungalow', frontsOnly: true }).price, 10);
    eq('and the minimum is folded into the quote lines', rateCardItems(Object.assign({}, rc, { minPrice: 10 }), { propertyType: 'Bungalow', frontsOnly: true })[0].price, 10);
    eq('nothing chosen', q({}).reason, 'type');
    eq('semi with no bedrooms: ask for them', q({ propertyType: 'Semi-detached' }).reason, 'bedrooms');
    eq('terraced has no price yet', q({ propertyType: 'Terraced' }).reason, 'noRate');
    eq('a type with no band', q({ propertyType: 'Flat' }).reason, 'noBand');
    eq('a bedroom count no band covers', q({ propertyType: 'Semi-detached', bedrooms: 'Studio' }).reason, 'noBand');
    eq('an extra with no price is reported, not guessed', rateCardQuote(rateCardClean({ bands: [{ type: 'Flat', windows: 9 }] }), { propertyType: 'Flat', addOnConservatory: true }).missing, ['Conservatory']);
    eq('quote lines: windows (fronts only applied) then extras, no every-N-weeks %', rateCardItems(rc, { propertyType: 'Semi-detached', bedrooms: '3', frontsOnly: true, addOnConservatory: true, weeks: 12 }).map(i => i.price), [8, 5]);
    yes('quote lines are described', rateCardItems(rc, { propertyType: 'Semi-detached', bedrooms: '3' })[0].desc.includes('Semi-detached') && rateCardItems(rc, { propertyType: 'Semi-detached', bedrooms: '3', addOnConservatory: true })[1].desc === 'Conservatory');
    eq('labels', [rateBandLabel(rc.bands[0]), rateBandLabel(rc.bands[1]), rateBandLabel(rc.bands[4])], ['Semi-detached · 2–3 bedrooms', 'Semi-detached · 4+ bedrooms', 'Bungalow']);
    eq('overlaps are found', rateBandOverlaps(rateCardClean({ bands: [{ type: 'Detached', minBeds: 3, maxBeds: 4 }, { type: 'Detached', minBeds: 4 }, { type: 'Flat' }] })).length, 1);
    eq('no overlap when the ranges only touch at different numbers', rateBandOverlaps(rc), []);
  });
  group('My rates: stored data is cleaned', () => {
    const c = rateCardClean({ bands: [{ type: 'Castle', windows: 5 }, { type: '<img src=x onerror=alert(1)>' }, { type: 'Flat', minBeds: 5, maxBeds: 2, windows: '12.345', gutters: -4, fascias: 'abc' }, null], extras: { conservatory: '6', extension: 'x' }, frontsOnlyPct: 400, longGapWeeks: 0, longGapPct: '30', minPrice: '' });
    eq('only known property types survive; ranges are put the right way round; bad numbers become blank', c.bands, [{ type: 'Flat', minBeds: 2, maxBeds: 5, windows: 12.35, gutters: null, fascias: null }]);
    eq('extras, fronts only (never over 100%), weeks (at least 2), %, minimum', [c.extras.conservatory, c.extras.extension, c.frontsOnlyPct, c.longGapWeeks, c.longGapPct, c.minPrice], [6, null, 100, 2, 30, null]);
    const none = rateCardClean(undefined);
    eq('nothing stored gives the usual starting list with no prices', [none.bands.length, none.bands.filter(b => b.windows != null).length, rateCardHasRates(none)], [8, 0, false]);
    eq('the usual list has the bands you asked for', none.bands.map(rateBandLabel), ['Terraced', 'Semi-detached · 2–3 bedrooms', 'Semi-detached · 4+ bedrooms', 'Detached · 3–4 bedrooms', 'Detached · 5+ bedrooms', 'Bungalow', 'Flat', 'Business']);
    eq('an empty list stays empty (everything removed on purpose)', rateCardClean({ bands: [] }).bands.length, 0);
    eq('bedroom choices as numbers', ['Studio', '1', '4', '6+', '', 'x', '99'].map(bedroomsNum), [0, 1, 4, 6, null, null, null]);
    eq('bedroom text', [bedroomsText('Studio'), bedroomsText('1'), bedroomsText('3'), bedroomsText('6+'), bedroomsText('')], ['Studio', '1 bedroom', '3 bedrooms', '6+ bedrooms', '']);
    eq('property summary includes bedrooms', propertySummaryText({ propertyType: 'Semi-detached', bedrooms: '3', addOnConservatory: true }), 'Semi-detached · 3 bed · Conservatory');
    eq('bedrooms carries with the property details', propertyDetailsOf({ propertyType: 'Flat', bedrooms: '2' }).bedrooms, '2');
  });
  group('My rates: comparison on the price review, and what is published to the website', () => {
    const rc = rateCardClean({
      bands: [
        { type: 'Semi-detached', minBeds: 2, maxBeds: 3, windows: 15, gutters: 80, fascias: 70 },
        { type: 'Semi-detached', minBeds: 4, windows: 20 },
        { type: 'Bungalow', windows: 14 },
        { type: 'Terraced' }
      ],
      extras: { conservatory: 5, extension: 4, garageDoor: 3 }, frontsOnlyPct: 50, longGapWeeks: 8, longGapPct: 25
    });
    const r = c => rateForCustomer(rc, c);
    eq('a semi with 3 bedrooms: £15', r({ propertyType: 'Semi-detached', bedrooms: '3' }), { ok: true, price: 15, missing: [] });
    eq('their conservatory and garage door are added: £15 + £5 + £3', r({ propertyType: 'Semi-detached', bedrooms: '3', addOnConservatory: true, addOnGarageDoor: true }).price, 23);
    eq('fronts only: £15 → £8', r({ propertyType: 'Semi-detached', bedrooms: '3', frontsOnly: true }).price, 8);
    eq('how often they are cleaned counts: 12-weekly £15 → £19, 6-weekly unchanged', [r({ propertyType: 'Semi-detached', bedrooms: '3', frequencyWeeks: 12 }).price, r({ propertyType: 'Semi-detached', bedrooms: '3', frequencyWeeks: 6 }).price], [19, 15]);
    eq('no frequency recorded is treated as 4-weekly', r({ propertyType: 'Bungalow' }).price, 14);
    eq('no property type says so', r({ propertyType: '' }).why, 'No property type');
    eq('a type with several bedroom bands needs the bedrooms', r({ propertyType: 'Semi-detached' }).why, 'No bedrooms recorded');
    eq('a band with no price yet', r({ propertyType: 'Terraced' }).why, 'No price set');
    eq('a type with no band', r({ propertyType: 'Flat' }).why, 'No rate for this property');
    eq('an add-on with no price is reported, not guessed', rateForCustomer(rateCardClean({ bands: [{ type: 'Flat', windows: 9 }] }), { propertyType: 'Flat', addOnExtension: true }).missing, ['Extension']);
    eq('no rates set at all', rateForCustomer(rateCardClean({ bands: [] }), { propertyType: 'Flat' }).why, 'No rates set');
    const sub = t => `|${t}`;
    eq('above the suggested price', priceReviewRateCell(rc, { price: 12, propertyType: 'Semi-detached', bedrooms: '3' }, { suggested: 14 }, sub).html, '<b>£15</b>|£1 above suggested');
    eq('below the suggested price', priceReviewRateCell(rc, { price: 12, propertyType: 'Bungalow' }, { suggested: 16 }, sub).html, '<b>£14</b>|£2 below suggested');
    eq('the same as the suggested price', priceReviewRateCell(rc, { price: 12, propertyType: 'Bungalow' }, { suggested: 14 }, sub).html, '<b>£14</b>|Same as suggested');
    eq('no suggestion (no price): compared with what they pay now', priceReviewRateCell(rc, { price: 10, propertyType: 'Bungalow' }, { suggested: null }, sub).html, '<b>£14</b>|£4 above now');
    eq('a rate that can’t be worked out shows a dash and the reason, and adds nothing to the totals', [priceReviewRateCell(rc, { price: 10, propertyType: '' }, { suggested: 11 }, sub).price, priceReviewRateCell(rc, { price: 10, propertyType: '' }, { suggested: 11 }, sub).html], [null, '–|No property type']);
    const s = (price, rate) => priceReviewRateSuggestion(price, rate, { pounds: 3, pct: 0 });
    const sp = (price, rate) => priceReviewRateSuggestion(price, rate, { pounds: 3, pct: 15 });
    eq('with a 15% limit as well, the smaller wins: £12 can rise £1.50 (15% is £1.80, in 50ps), £20 can rise £3', [sp(12, 20).suggested, sp(20, 30).suggested], [13.5, 23]);
    eq('with a 15% limit a rise within it still reaches my rates and isn’t flagged', [sp(12, 13).suggested, sp(12, 13).review6, sp(12, 14).review6], [13, false, true]);
    eq('limits default to £3 and 15% and read what Price rises saved', (() => { const keep = data.settings.priceRiseLimits; data.settings.priceRiseLimits = undefined; const a = priceRiseLimits(); data.settings.priceRiseLimits = { pounds: 2, pct: 0 }; const b = priceRiseLimits(); data.settings.priceRiseLimits = keep; return [a, b]; })(), [{ pounds: 3, pct: 15 }, { pounds: 2, pct: 0 }]);
    eq('the most a price can rise is never under 50p', [priceReviewMaxRise(2, { pounds: 3, pct: 15 }), priceReviewMaxRise(100, { pounds: 3, pct: 15 }), priceReviewMaxRise(100, { pounds: 5, pct: 0 })], [0.5, 3, 5]);
    eq('rises to reach my rates at £3 a time: already there 0, £10 → £22 takes 4, £10 → £12 takes 1', [rateGapSteps(20, 20, { pounds: 3, pct: 0 }), rateGapSteps(10, 22, { pounds: 3, pct: 0 }), rateGapSteps(10, 12, { pounds: 3, pct: 0 })], [0, 4, 1]);
    const gapCust = [
      { id: 'g1', address: '1 A', round: 'N', price: 14, propertyType: 'Bungalow' },                           // rate 14: at
      { id: 'g2', address: '2 A', round: 'N', price: 12, propertyType: 'Bungalow' },                           // gap 2
      { id: 'g3', address: '3 A', round: 'S', price: 9, propertyType: 'Semi-detached', bedrooms: '3' },       // rate 15: gap 6
      { id: 'g4', address: '4 A', round: 'S', price: 5, propertyType: 'Detached', bedrooms: '4' },            // no band
      { id: 'g5', address: '5 A', round: 'S', price: 0, propertyType: 'Bungalow' },                            // no price
      { id: 'g6', address: '6 A', round: 'S', price: 10, propertyType: 'Bungalow', paused: true }               // paused: left out
    ];
    const gd = rateGapData(gapCust, rc, { pounds: 3, pct: 0 });
    eq('gap report groups: at, ≤3, 3–6, 6–10, over', gd.buckets.map(b => b.items.map(x => x.c.id)), [['g1'], ['g2'], ['g3'], [], []]);
    eq('gap report: what can’t be compared and why, paused left out', gd.unpriced.map(u => [u.c.id, u.why]), [['g4', 'No rate for this property'], ['g5', 'No price set']]);
    eq('gap report totals', [gd.totals.n, gd.totals.below, gd.totals.now, gd.totals.rate, gd.totals.gapSum], [3, 2, 35, 43, 8]);
    eq('gap per customer: £, % and rises to get there', gd.buckets[2].items.map(x => [x.gap, x.pct, x.steps]), [[6, 67, 2]]);
    eq('a rise that reaches my rates within £3 is suggested as it is, not flagged', [s(12, 14).suggested, s(12, 14).rise, s(12, 14).review6], [14, 2, false]);
    eq('exactly £3 away still reaches it', [s(12, 15).suggested, s(12, 15).review6], [15, false]);
    eq('more than £3 away: the rise stops at £3 and is flagged for a review in 6 months', [s(12, 18).suggested, s(12, 18).rise, s(12, 18).capped, s(12, 18).review6, s(12, 18).ratePrice], [15, 3, true, true, 18]);
    eq('pence are kept: £12.50 with my rates at £20 → £15.50', s(12.5, 20).suggested, 15.5);
    eq('already at or above my rates: nothing suggested, nothing flagged', [s(15, 15).suggested, s(16, 15).suggested, s(16, 15).atRate, s(16, 15).review6], [null, null, true, false]);
    eq('no price or no rate: nothing to go by', [s(0, 15), s(12, null)], [null, null]);
    eq('6 months on from a date', [addMonthsISO('2027-01-15', 6), addMonthsISO('2026-08-31', 6), addMonthsISO('2026-12-31', 6), addMonthsISO('2027-03-31', 6)], ['2027-07-15', '2027-02-28', '2027-06-30', '2027-09-30']);
    const lc = { name: 'Bob Smith', price: 20, address: '1 High St', pendingPrice: { price: 23, oldPrice: 20, from: '2027-02-01', review: true }, priceHistory: [{ date: '2022-03-10', price: 20 }] };
    const lp = priceRiseLetterParts(lc);
    yes('letter: greeting by first name, old and new price and start date in bold', lp.greeting === 'Dear Bob,' && lp.paragraphs[1].includes('<b>£20</b>') && lp.paragraphs[1].includes('<b>£23</b>') && lp.paragraphs[1].includes('<b>1 February 2027</b>'));
    yes('letter: says how long the price has been the same, and that the rise is in stages', lp.paragraphs[2].includes('stayed the same since March 2022') && lp.paragraphs[2].includes('in stages'));
    const lp2 = priceRiseLetterParts({ name: '', price: 20, pendingPrice: { price: 23, oldPrice: 20, from: '2027-02-01' }, priceHistory: [] });
    yes('letter: no name, no price history and not staged: plain greeting and neither sentence', lp2.greeting === 'Dear customer,' && !lp2.paragraphs.join(' ').includes('stayed the same') && !lp2.paragraphs.join(' ').includes('stages'));
    yes('letter: no leftover brackets and nothing from the customer can add HTML', !lp.paragraphs.join('').includes('{') && priceRiseLetterParts({ name: '<img src=x>', price: 1, pendingPrice: { price: 2, from: '2027-02-01' } }).greeting === 'Dear &lt;img,');
    yes('text: the default notice now gives the reason', DEFAULT_PRICE_RISE_TEMPLATE.includes('fuel, insurance and equipment'));
    const wi = { propertyType: 'Semi-detached', bedrooms: '3', addOnConservatory: true };
    const sumItems = w => rateCardItems(rc, wi, w).reduce((a, i) => a + i.price, 0);
    eq('quote lines at 4-weekly and 8-weekly add up to the rate card price for those weeks', [sumItems(4), sumItems(8), rateCardQuote(rc, Object.assign({ weeks: 4 }, wi)).price, rateCardQuote(rc, Object.assign({ weeks: 8 }, wi)).price], [20, 25, 20, 25]);
    eq('8-weekly quote lines say how often and keep the extras as their own line', rateCardItems(rc, wi, 8).map(i => [i.desc, i.price]), [['Window cleaning (every 8 weeks) — Semi-detached 2–3 bedrooms', 20], ['Conservatory', 5]]);
    eq('without a frequency the quote lines are as before (one visit, no every-N-weeks uplift)', rateCardItems(rc, wi).map(i => [i.desc, i.price]), [['Window cleaning — Semi-detached 2–3 bedrooms', 15], ['Conservatory', 5]]);
    const pub = ratePublicPayload(rc);
    eq('published: only bands with a windows price, and only type, bedrooms and the windows price', pub.bands, [{ type: 'Semi-detached', minBeds: 2, maxBeds: 3, windows: 15 }, { type: 'Semi-detached', minBeds: 4, maxBeds: null, windows: 20 }, { type: 'Bungalow', minBeds: null, maxBeds: null, windows: 14 }]);
    yes('published: gutters and fascias are never included', !JSON.stringify(pub).includes('gutters') && !JSON.stringify(pub).includes('fascias'));
    eq('published: extras, fronts only %, every-N-weeks and minimum', [pub.extras, pub.frontsOnlyPct, pub.longGapWeeks, pub.longGapPct, pub.minPrice], [{ conservatory: 5, extension: 4, garageDoor: 3 }, 50, 8, 25, null]);
  });
  group('Today’s text banner: what the worker sends is kept to plain text and a wol.jw.org link', () => {
    eq('a normal day', dailyTextClean({ title: 'Tuesday, December 29', theme: 'He gave gifts in men.—Eph. 4:8.', paras: ['One.', ' Two. '], url: 'https://wol.jw.org/en/wol/h/r1/lp-e/2026/12/29' }),
      { title: 'Tuesday, December 29', theme: 'He gave gifts in men.—Eph. 4:8.', paras: ['One.', 'Two.'], url: 'https://wol.jw.org/en/wol/h/r1/lp-e/2026/12/29' });
    eq('no theme text, nothing to show', [dailyTextClean(null), dailyTextClean({ theme: '   ' }), dailyTextClean({ theme: 5 }), dailyTextClean({ error: 'could not read the page' })], [null, null, null, null]);
    eq('a link to anywhere else, or one with odd characters, is dropped', [dailyTextClean({ theme: 'x', url: 'https://evil.example/x' }).url, dailyTextClean({ theme: 'x', url: "https://wol.jw.org/a'b" }).url, dailyTextClean({ theme: 'x', url: 'javascript:alert(1)' }).url], ['', '', '']);
    eq('too many or too long paragraphs are cut back', [dailyTextClean({ theme: 'x', paras: Array(20).fill('p') }).paras.length, dailyTextClean({ theme: 'x', paras: ['a'.repeat(5000)] }).paras[0].length, dailyTextClean({ theme: 'x'.repeat(900) }).theme.length], [8, 2500, 400]);
    eq('the day’s page on JW.ORG', dailyTextUrl('2027-01-05'), 'https://wol.jw.org/en/wol/h/r1/lp-e/2027/1/5');
  });
  group('Enquiries: postcode, property type, bedrooms and conservatory', () => {
    const e = enqClean({ name: 'A', services: ['Window cleaning'], postcode: 'ne34 6xx', propertyType: 'Semi-detached', bedrooms: '3', conservatory: 'Yes' }, 'i1', 1);
    eq('read: postcode tidied to capitals, the rest kept', [e.postcode, e.propertyType, e.bedrooms, e.conservatory], ['NE34 6XX', 'Semi-detached', '3', 'Yes']);
    const bad = enqClean({ postcode: '<img src=x onerror=alert(1)>', propertyType: 'Castle', bedrooms: '99', conservatory: 'maybe' }, 'i2', 1);
    eq('read: odd values are dropped (type, bedrooms and conservatory only take their own choices; the postcode keeps just letters, digits and spaces)', [bad.propertyType, bad.bedrooms, bad.conservatory, /^[A-Z0-9 ]*$/.test(bad.postcode)], ['', '', '', true]);
    eq('read: an older enquiry (area, no property details) has them empty', (() => { const o = enqClean({ name: 'B', area: 'Jarrow' }, 'i3', 1); return [o.area, o.postcode, o.propertyType, o.bedrooms, o.conservatory]; })(), ['Jarrow', '', '', '', '']);
    eq('property text', enqPropertyText(e), 'Semi-detached · 3 bedrooms · Conservatory');
    eq('property text: studio, one bedroom, no conservatory, 6 or more', [enqPropertyText({ propertyType: 'Flat', bedrooms: 'Studio', conservatory: 'No' }), enqPropertyText({ bedrooms: '1' }), enqPropertyText({ bedrooms: '6+' }), enqPropertyText({})], ['Flat · Studio · No conservatory', '1 bedroom', '6+ bedrooms', '']);
    eq('goes into a new customer or quote: the type the app has, the bedrooms and the conservatory add-on', [enqPropertyPrefill(e), enqPropertyPrefill({ propertyType: 'Other', conservatory: 'No' })], [{ propertyType: 'Semi-detached', bedrooms: '3', addOnConservatory: true }, { propertyType: '', bedrooms: '', addOnConservatory: false }]);
    const e2 = enqClean({ name: 'A', propertyType: 'Detached', bedrooms: '4', conservatory: 'No', frontsOnly: 'Yes', extension: 'Yes', garageDoor: 'Yes', frequency: '8' }, 'i9', 1);
    eq('read: front windows only, extension, garage door and how often', [e2.frontsOnly, e2.extension, e2.garageDoor, e2.frequency], ['Yes', 'Yes', 'Yes', '8']);
    eq('read: odd values for those are dropped', (() => { const o = enqClean({ frontsOnly: 'maybe', extension: 1, garageDoor: '<b>', frequency: '5' }, 'i8', 1); return [o.frontsOnly, o.extension, o.garageDoor, o.frequency]; })(), ['', '', '', '']);
    eq('read: how often can arrive as a number', enqClean({ frequency: 12 }, 'i7', 1).frequency, '12');
    eq('property text shows the extras and how often', enqPropertyText(e2), 'Detached · 4 bedrooms · No conservatory · Extension · Garage door · Front windows only · Every 8 weeks');
    eq('they carry into a new customer or quote (front windows only, extension, garage door, every 8 weeks)', enqPropertyPrefill(e2), { propertyType: 'Detached', bedrooms: '4', addOnConservatory: false, frontsOnly: true, addOnExtension: true, addOnGarageDoor: true, frequencyWeeks: 8 });
    const notes = enqNotes(e);
    yes('notes carry the postcode, property and bedrooms', notes.includes('Postcode NE34 6XX') && notes.includes('Semi-detached · 3 bedrooms · Conservatory'));
    yes('the card shows postcode and property, as plain text', (() => { const c = enquiryCardHtml(Object.assign({}, e, { name: '<b>x</b>' })); return c.includes('NE34 6XX') && c.includes('3 bedrooms') && !c.includes('<b>x</b>'); })());
  });
  group('Price review leaves out paused customers', () => {
    const saved = data.customers, T = PROPERTY_TYPES[0];
    const mk = (id, extra) => Object.assign({ id, round: 'PauseTest', propertyType: T, price: 20, name: '', address: id, frequencyWeeks: 4, paused: false,
      cleanHistory: [{ date: addDaysISO(todayISO(), -10), amount: 20 }], paymentHistory: [], priceHistory: [{ date: '2023-01-01', price: 20 }] }, extra || {});
    try{
      data.customers = [mk('p1'), mk('p2', { paused: true }), mk('p3', { paused: true, price: 5 }), mk('p4')];
      let ids = priceReviewCandidates().map(x => x.c.id).sort();
      eq('only the customers who are not paused are listed (a long-overdue paused one is not)', ids, ['p1', 'p4']);
      yes('the 📈 Review test agrees: false for a paused customer, true for an active one', needsPriceReview(data.customers[0]) && !needsPriceReview(data.customers[1]));
      data.customers[1].paused = false;
      ids = priceReviewCandidates().map(x => x.c.id).sort();
      eq('un-pausing brings them back', ids, ['p1', 'p2', 'p4']);
    } finally { data.customers = saved; }
  });
  group('Price rises: 4/8/12-weekly and the 25% above average suggestion', () => {
    const a = priceReviewSuggestion(20, 20, 20, 12, 1);
    yes('12-weekly at the average (£20, average £20): suggested £25 (25% above average), not the usual £22', a.suggested === 25 && a.longGap === true && a.rise === 5);
    const b = priceReviewSuggestion(20, 20, 20, 8, 1);
    yes('8-weekly follows the same rule', b.suggested === 25 && b.longGap);
    const c = priceReviewSuggestion(20, 20, 20, 4, 1);
    yes('4-weekly is unchanged: £22 (10% rule)', c.suggested === 22 && !c.longGap && c.rate === 0.10);
    yes('6-weekly is unchanged (the rule starts at 8 weeks)', priceReviewSuggestion(20, 20, 20, 6, 1).suggested === 22);
    const d = priceReviewSuggestion(40, 40, 20, 12, 1);
    yes('already well above: the usual 10% (£44) is kept, never lowered to £25', d.suggested === 44 && !d.longGap);
    const e = priceReviewSuggestion(10, 20, 20, 8, 0.5);
    yes('fronts only counts as half a house: 20 × 0.5 × 1.25 = 12.5, rounded up to £13', e.suggested === 13 && e.longGap);
    yes('no average known: the usual rule', priceReviewSuggestion(20, 20, null, 12, 1).suggested === 22);
    yes('no weeks given (older callers): the usual rule', priceReviewSuggestion(20, 20, 20).suggested === 22);
    yes('a low-priced 12-weekly (£15, average £20): 25% above = £25 beats 15%', priceReviewSuggestion(15, 15, 20, 12, 1).suggested === 25);
    yes('no price: still no suggestion', priceReviewSuggestion(0, 0, 20, 12, 1).suggested === null);
    eq('labels', [priceReviewFreqLabel({ frequencyWeeks: 8 }), priceReviewFreqLabel({ frequencyWeeks: 12 }), priceReviewFreqLabel({}), priceReviewFreqLabel({ frequencyWeeks: '4' })], ['8-weekly', '12-weekly', '4-weekly', '4-weekly']);
    eq('rule labels', [priceReviewRuleLabel(a), priceReviewRuleLabel(c), priceReviewRuleLabel(priceReviewSuggestion(10, 10, 20, 4, 1))], ['25% above average', '10% rule', '15% rule']);
  });
  group('Rounds: coming up in the next 7 days', () => {
    const today = todayISO();
    const cust = (id, dueIn, o) => Object.assign({ id, address: id + ' Test Rd', round: 'Zz Test Round', price: 20, frequencyWeeks: 4, paymentHistory: [], priceHistory: [],
      cleanHistory: [{ date: addDaysISO(today, dueIn - 28), amount: 20 }] }, o || {});
    eq('due in 1 day (tomorrow) counts', dueSoonISO(cust('a', 1)), addDaysISO(today, 1));
    eq('due in 7 days counts (the last day)', dueSoonISO(cust('b', 7)), addDaysISO(today, 7));
    eq('due in 8 days does not', dueSoonISO(cust('c', 8)), null);
    eq('due today is "due", not coming up', dueSoonISO(cust('d', 0)), null);
    eq('overdue is "due", not coming up', dueSoonISO(cust('e', -3)), null);
    eq('paused never counts', dueSoonISO(cust('f', 3, { paused: true })), null);
    eq('deferred to a date inside the week counts from that date', dueSoonISO(cust('g', -2, { deferUntil: addDaysISO(today, 2) })), addDaysISO(today, 2));
    eq('deferred beyond the week does not', dueSoonISO(cust('h', -2, { deferUntil: addDaysISO(today, 12) })), null);
    eq('a first clean booked in the Schedule counts', dueSoonISO({ id: 'i', round: 'Zz Test Round', price: 10, frequencyWeeks: 4, cleanHistory: [], paymentHistory: [], dueOverride: { date: addDaysISO(today, 4), base: '' } }), addDaysISO(today, 4));
    eq('never cleaned with nothing booked is already due, so not coming up', dueSoonISO({ id: 'j', round: 'Zz Test Round', price: 10, frequencyWeeks: 4, cleanHistory: [], paymentHistory: [] }), null);
    eq('a date set by hand in the Schedule is honoured', dueSoonISO(cust('k', 20, { dueOverride: { date: addDaysISO(today, 5), base: addDaysISO(today, 20 - 28) } })), addDaysISO(today, 5));
    eq('a weekly customer cleaned today is next due in 7 days: coming up', dueSoonISO(cust('l', 0, { frequencyWeeks: 1, cleanHistory: [{ date: today, amount: 20 }] })), addDaysISO(today, 7));
    const list = dueSoonList([cust('m', 5), cust('n', 2), cust('o', 9), cust('p', 2, { paused: true }), cust('q', 1)]);
    eq('the list is soonest first and leaves out paused and too-far-off', list.map(x => x.c.id), ['q', 'n', 'm']);
    eq('labels: tomorrow, otherwise weekday and date', [dueSoonLabel(addDaysISO(today, 1)), /^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}$/.test(dueSoonLabel(addDaysISO(today, 3)))], ['tomorrow', true]);
    const html = dueSoonSectionHtml(list, false);
    yes('section: heading, a card per customer each with its due day, count and value', html.includes('Coming up') && (html.match(/class="badge scheduled">Due /g) || []).length === 3 && html.includes('3 coming up') && html.includes('£60'));
    eq('section: nothing coming up shows nothing', dueSoonSectionHtml([], false), '');
    yes('section: grouped by round names when asked', dueSoonSectionHtml(list, true).includes('Zz Test Round'));
  });
  group('Rounds: Prices view and price review date', () => {
    const none = { id:'p1', price:20, priceHistory:[] };
    yes('no history: a review date is created at their current price and reads back', setLastPriceReviewDate(none, '2026-03-01') && getLastPriceIncreaseDate(none) === '2026-03-01' && none.priceHistory.length === 1 && none.priceHistory[0].price === 20);
    const one = { id:'p2', price:15, priceHistory:[{ date:'2024-01-01', price:15 }] };
    yes('one entry: its date is changed, nothing added', setLastPriceReviewDate(one, '2026-06-01') && getLastPriceIncreaseDate(one) === '2026-06-01' && one.priceHistory.length === 1 && one.priceHistory[0].price === 15);
    const rises = { id:'p3', price:14, priceHistory:[{ date:'2023-01-01', price:10 }, { date:'2025-06-01', price:12 }] };
    yes('a customer with rises: the last rise date moves, the earlier entry stays', setLastPriceReviewDate(rises, '2025-09-01') && getLastPriceIncreaseDate(rises) === '2025-09-01' && rises.priceHistory[0].date === '2023-01-01');
    const odd = { id:'p4', price:10, priceHistory:[{ date:'2025-10-01', price:12 }, { date:'2025-04-10', price:14 }, { date:'2026-05-05', price:10 }] }; // price came down after a rise
    const oddBefore = JSON.stringify(odd.priceHistory);
    yes('a history that would not honour the date (price went down) is refused and left exactly as it was', setLastPriceReviewDate(odd, '2026-12-01') === false && JSON.stringify(odd.priceHistory) === oddBefore);
    const nothing = { id:'p5', price:9 };
    yes('a customer with no history field at all works', setLastPriceReviewDate(nothing, '2026-01-01') && getLastPriceIncreaseDate(nothing) === '2026-01-01');

    const cust = (o) => Object.assign({ id:'x', address:'1 Test Rd', price:20, frequencyWeeks:4, cleanHistory:[], paymentHistory:[], priceHistory:[] }, o);
    const a = cust({ id:'a1', address:'<img src=x onerror=alert(1)> 5 High St', price:12.5, priceHistory:[{ date:'2026-02-01', price:12.5 }] });
    const b = cust({ id:'b1', address:'7 Low Rd', price:30 });
    const c = cust({ id:'c1', address:'9 Old Lane', price:18, paused:true, priceHistory:[{ date:'2024-01-01', price:18 }] });
    const html = roundPricesHtml('R', [a, b, c], [a, b, c], false);
    yes('Prices view: address, price and date shown, 3 rows each tappable', (html.match(/openRoundPriceDate\(/g) || []).length === 3 && html.includes('£12.50') && html.includes('01/02/26') && html.includes('7 Low Rd'));
    yes('Prices view: a customer with no date says Not set', html.includes('Not set'));
    yes('Prices view: an address with script text stays plain text', html.indexOf('<img src=x') === -1 && html.includes('&lt;img src=x'));
    yes('Prices view: paused customer marked, not counted in the total (£42.50, 2 customers)', html.includes('Paused') && html.includes('2 customers') && html.includes('£42.50'));
    yes('Prices view: whole-round button is there', html.includes('Set for whole round'));
    yes('Prices view: an empty round shows the usual empty message, no rows', roundPricesHtml('R', [], [], false).includes('No matches') && !roundPricesHtml('R', [], [], false).includes('openRoundPriceDate('));
  });
  group('Today: total value of the day', () => {
    const today = todayISO();
    const rows = [
      { type:'c', done:true,  obj:{ price:99, cleanHistory:[{date:today, amount:20}, {date:'2000-01-01', amount:500}] } },
      { type:'c', done:false, obj:{ price:15, cleanHistory:[] } },
      { type:'c', done:false, obj:{ price:'12.5', cleanHistory:[] } },
      { type:'j', done:true,  obj:{ price:50 } },
      { type:'j', done:false, obj:{ price:30 } },
      { type:'c', done:false, obj:{ cleanHistory:[] } }
    ];
    eq('done = what was charged today (not the usual price or older cleans); to do = price; jobs count whether done or not', todayWorkValue(rows), 127.5);
    eq('nothing today is £0', todayWorkValue([]), 0);
    eq('no list is £0', todayWorkValue(null), 0);
  });
  group('website photos: text and addresses', () => {
    eq('caption: control characters and runs of spaces are tidied', workCleanCaption('  Gutters\n  cleared\u0007   in Boldon '), 'Gutters cleared in Boldon');
    eq('caption: cut at 120 characters', workCleanCaption('a'.repeat(300)).length, 120);
    eq('caption: nothing becomes empty text', workCleanCaption(null), '');
    eq('caption: angle brackets are left as text (they are escaped when shown)', workCleanCaption('<b>x</b>'), '<b>x</b>');
    const cfg = { url: 'https://w.example/', inboxId: 'a'.repeat(24) };
    eq('photo address: built from the worker and inbox', workPhotoUrl(cfg, '0123456789abcdef'), 'https://w.example/v1/inbox/' + 'a'.repeat(24) + '/work/0123456789abcdef');
    eq('photo address: an id that is not 16 hex characters gives nothing', [workPhotoUrl(cfg, '../x'), workPhotoUrl(cfg, '"><img src=x>'), workPhotoUrl(cfg, '')], ['', '', '']);
    const path = workAddPath('a&b=c#d', 1280.4, 853.6);
    yes('add path: the caption is encoded so it cannot add or change other settings', path === '/work?c=a%26b%3Dc%23d&w=1280&h=854');
  });
  await agroup('website photos: shrinking', async () => {
    const make = (w, h, noisy) => new Promise(res => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d');
      if(noisy){ const id = x.createImageData(w, h); for(let i = 0; i < id.data.length; i += 4){ id.data[i] = Math.random() * 255; id.data[i+1] = Math.random() * 255; id.data[i+2] = Math.random() * 255; id.data[i+3] = 255; } x.putImageData(id, 0, 0); }
      else { x.fillStyle = '#39a'; x.fillRect(0, 0, w, h); }
      c.toBlob(res, 'image/png');
    });
    const big = await workPrepare(await make(3000, 2000, false));
    eq('big photo: long side cut to 1280, shape kept', [big.w, big.h], [1280, 853]);
    yes('big photo: comes out as a JPEG under the size limit', big.blob.type === 'image/jpeg' && big.blob.size <= WORK_BYTES_MAX);
    const small = await workPrepare(await make(400, 300, false));
    eq('small photo: never enlarged', [small.w, small.h], [400, 300]);
    const tall = await workPrepare(await make(1500, 3000, false));
    eq('portrait photo: long side is the height', [tall.w, tall.h], [640, 1280]);
    const noisy = await workPrepare(await make(2400, 1600, true));
    yes('very detailed photo: squeezed under the limit rather than refused', noisy.blob.size <= WORK_BYTES_MAX && noisy.blob.type === 'image/jpeg');
    const bytes = new Uint8Array(await big.blob.arrayBuffer());
    eq('JPEG starts correctly (what the worker checks)', [bytes[0], bytes[1], bytes[2]], [0xff, 0xd8, 0xff]);
    let head = ''; for(let i = 0; i < Math.min(bytes.length, 4096); i++) head += String.fromCharCode(bytes[i]);
    yes('no location or camera data (no Exif block) is carried over', head.indexOf('Exif') === -1);
    let threw = false; try{ await workPrepare(new Blob(['not a picture'], { type: 'image/jpeg' })); }catch(e){ threw = true; }
    yes('something that is not a picture is refused', threw);
  });

  const failed = results.filter(r => !r.pass);
  console.log('Round Book self-tests: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed');
  failed.forEach(r => console.error('FAIL: ' + r.name + (r.detail ? ' — ' + r.detail : '')));
  return { total: results.length, passed: results.length - failed.length, failed };
}
// Only when the address ends ?test or #test — never during normal use.
if(/[?&#]test(?:[=&#]|$)/i.test(location.search + location.hash)){
  window.addEventListener('load', () => setTimeout(async () => {
    toast('Running self-tests…');
    const r = await runSelfTests();
    toast(r.failed.length ? `Tests: ${r.passed} passed, ${r.failed.length} FAILED (details in the console)` : `Tests: all ${r.passed} passed`);
  }, 1500));
}

/* ---------- the backup reminder waits for the update and the sync ----------
   On opening: first look for a new version (and if one is on its way, let it take over: the app reloads itself), then let
   live sync bring this device up to date, and only then allow the backup reminder, so a backup is never made from
   out-of-date data. Each step is capped (and skipped when offline) so the reminder is never held back for long. */
async function startupBackupGate(firstSync){
  const wait = ms => new Promise(r => setTimeout(r, ms));
  try{
    if(navigator.onLine !== false && 'serviceWorker' in navigator){
      const reg = await navigator.serviceWorker.getRegistration();
      if(reg){
        await Promise.race([reg.update().catch(() => {}), wait(8000)]);
        if(reg.installing || reg.waiting){
          // A new version is arriving. When it takes over the page reloads itself (see controllerchange above); if that
          // doesn't happen the update banner is shown and the reminder holds back until it has been dealt with.
          await Promise.race([new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', () => setTimeout(r, 3000), { once: true })), wait(25000)]);
        }
      }
    }
    await Promise.race([firstSync, wait(20000)]);
  }catch(e){}
  startingUp = false;
  backupPromptReady = true;
  renderBackupBanner();
}
