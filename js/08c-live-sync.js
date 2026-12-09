/* 08c-live-sync.js -- Live sync: keeps two devices in step through a small "mailbox" on the
   person's OWN free Cloudflare account (see cloudflare-worker.js). Everything is encrypted
   on the device first, so the mailbox only ever holds scrambled data.
   It uses the sync engine in 08b-sync.js (encryption, three-way merge, photo
   storage) — only the transport is new. Loaded after 08b-sync.js, before 09-boot.js.
   Part of Round Book's split JS bundle; loaded in numeric order from index.html. */

// The Round Book sync service every device uses. It is built in, so nobody is ever asked to type it in.
const LIVE_SYNC_DEFAULT_URL = 'https://round-book-sync.dmbennison.workers.dev';

const LIVE_POLL_MS = 60*1000;
// Counts every save, so a sync check can tell "nothing has changed since I last confirmed the other
// device has exactly this" and skip rebuilding and hashing the whole database.
let liveDataVersion = 0, liveCleanVersion = -1, liveCleanHash = null;
const LIVE_PUSH_DELAY_MS = 20*1000;        // wait this long after an edit before sending
const LIVE_PUSH_MIN_GAP_MS = 45*1000;      // never send more often than this
const LIVE_PUSH_MAX_WAIT_MS = 60*1000;     // ...but always within this of the first unsent edit
const LIVE_DAILY_PUSH_CAP = 150;           // per device; the free plan allows ~1000 writes a day in total
const LIVE_RUNAWAY_PUSHES = 20;            // this many sends in 10 minutes means something is looping
const LIVE_PHOTO_UP_BYTES = 12*1024*1024;
const LIVE_PHOTO_UP_COUNT = 15;
const LIVE_PHOTO_DOWN_COUNT = 10;
const LIVE_DAILY_PHOTO_CAP = 150;
const LIVE_PHOTO_RECHECK_MS = 45*24*3600*1000; // cloud copies expire after 60 days
const LIVE_SAFETY_EVERY_MS = 6*3600*1000;

let liveActive = false, liveWired = false;
let liveChain = Promise.resolve(), liveQueued = false;
let livePushTimer = null, liveFirstDirtyAt = 0, liveLastPushAt = 0;
let livePushTimes = [];
let liveApplying = false;
// True when the last check found the other device's changes but held them back because a screen was open (see
// liveUiBusy). It is NOT "in sync" — the chip says so, and closing the screen triggers an immediate retry.
let liveDeferred = false;
const liveMem = { key: null };
/* What this device last saw of each OTHER device in the mailbox, for the sync screen: which version of the app it runs, when it
   sent, whether its changes were taken in, and anything wrong with it. Memory only (it is rebuilt on every check). */
const livePeerInfo = {};
const liveStale = {}; // peerId -> { headAt, since }: an "older copy" that has not changed since it was first seen
const LIVE_STALE_PATIENCE_MS = 3*60*1000;
let liveRemoved = {};   // devices taken off the list on this or another device: id -> { at, headAt } (see liveRemoveDevice)
let liveLastDevs = {};  // the mailbox's list of devices as of the last check: id -> { updatedAt }
const liveInfoTried = {}; // devices whose name / app version has already been looked up this session
const LIVE_NAME_KEY = 'roundBookDeviceName';

/* ---------- telling the devices apart ----------
   Every device gets a name that the others show: the one it was given (Rename, on the sync screen), or else what it is
   (iPhone, iPad, Mac...) and whether it is the home-screen app or a browser tab, which keep separate storage and so count as
   different devices. The name travels inside the encrypted copy each device sends, so the mailbox never sees it. */
function liveAutoDeviceLabel(){
  const ua = navigator.userAgent || '';
  const touch = (navigator.maxTouchPoints || 0) > 1;
  let kind = 'Device';
  if(/iPhone/.test(ua)) kind = 'iPhone';
  else if(/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) kind = 'iPad'; // an iPad asks for the Mac's page, but has a touch screen
  else if(/Android/.test(ua)) kind = 'Android';
  else if(/Macintosh|Mac OS/.test(ua)) kind = 'Mac';
  else if(/Windows/.test(ua)) kind = 'Windows PC';
  let standalone = false;
  try{ standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }catch(e){}
  return kind + (standalone ? ' (home-screen app)' : ' (browser)');
}
function liveCustomDeviceName(){ try{ return (localStorage.getItem(LIVE_NAME_KEY) || '').trim(); }catch(e){ return ''; } }
function liveDeviceName(){ return liveCustomDeviceName() || liveAutoDeviceLabel(); }
function liveRenameDevice(){
  appConfirm('What should this device be called on your other devices? For example “Phone”, “iPad” or “iMac”. Leave it empty to go back to the automatic name.', {
    title:'Name this device', confirmLabel:'Save', danger:false,
    input:{ type:'text', value: liveCustomDeviceName(), placeholder:'e.g. Phone' },
    onConfirm: async (v) => {
      try{ localStorage.setItem(LIVE_NAME_KEY, String(v || '').trim().slice(0, 40)); }catch(e){}
      await liveUpdate({ nameSent: null }); // the next check sends the new name across
      toast('Named');
      openSyncSheet();
      liveSyncNow({ force:true });
    }
  });
}
function liveIsRemoved(id, devs){
  const r = liveRemoved[id];
  return !!r && ((devs && devs[id] && devs[id].updatedAt) || 0) <= (r.headAt || 0); // one that has sent something since comes back by itself
}
// Notes a device's name and app version from a copy it sent, and the devices it has taken off the list.
async function liveRememberPeer(id, payload){
  const me = syncDeviceId();
  await liveUpdate(cur => {
    const names = Object.assign({}, cur.peerNames || {});
    names[id] = { name: payload.deviceName || '', appVersion: payload.appVersion || null, sentAt: payload.createdAt || 0 };
    const removed = Object.assign({}, cur.removed || {});
    Object.keys(payload.removed || {}).forEach(r => {
      const inc = payload.removed[r];
      if(r === me || !inc || typeof inc !== 'object') return;
      if(!removed[r] || (inc.at || 0) > (removed[r].at || 0)) removed[r] = { at: inc.at || 0, headAt: inc.headAt || 0 };
    });
    return { peerNames: names, removed };
  });
}
// A device that has nothing new to merge isn't downloaded, so its name and version are looked up once, the first time they're wanted.
async function liveLearnPeers(live, key, devs, ids){
  let n = 0;
  for(const id of ids){
    if(liveInfoTried[id] || (live.peerNames && live.peerNames[id])) continue;
    liveInfoTried[id] = true;
    if(++n > 6) break;
    try{
      const st = await liveApi(live, 'GET', '/state/' + id);
      if(!st.ok || !st.json || st.json.app !== 'round-book-sync' || st.json.salt !== live.salt) continue;
      const payload = await syncDecrypt(st.json, key);
      if(payload && payload.state) await liveRememberPeer(id, payload);
    }catch(e){}
  }
}
async function liveRemoveDevice(id){
  const live = await liveMeta(); if(!live) return;
  const known = (live.peerNames && live.peerNames[id]) || {};
  const headAt = (liveLastDevs[id] && liveLastDevs[id].updatedAt) || 0;
  const name = known.name || 'Unnamed device';
  appConfirm(`Remove “${name}” (…${String(id).slice(-4)}), last used ${headAt ? liveAgo(headAt) : 'a while ago'}? Its copy is deleted from the mailbox and every one of your devices stops using it. If it is still in use it comes back by itself the next time it syncs.`, {
    title:'Remove device', confirmLabel:'Remove', danger:true,
    onConfirm: async () => {
      // Deleted from the mailbox too, which frees one of its 6 places. A mailbox that hasn't been updated for this (its worker
      // answers "not found") can't, so the device is only ignored by your devices instead. Either way it is hidden at once,
      // as the mailbox's list can take up to a minute to catch up.
      let outcome = 'deleted';
      try{
        const r = await liveApi(live, 'DELETE', '/state/' + id);
        if(!r.ok) outcome = (r.status === 404 || r.status === 405) ? 'old' : 'failed';
      }catch(e){ toast(OFFLINE_MSG); return; }
      const upd = await liveUpdate(cur => ({ removed: Object.assign({}, cur.removed || {}, { [id]: { at: Date.now(), headAt } }), lastPushHash: null }));
      liveRemoved = upd.removed || {};
      toast(outcome === 'deleted' ? 'Device removed' : outcome === 'old' ? 'Device hidden on your devices — update the Cloudflare worker to delete it from the mailbox too' : 'Device hidden on your devices — the mailbox couldn’t delete it just now');
      openSyncSheet();
      liveSyncNow({ force:true }); // tells the other devices
    }
  });
}
function liveNotePeer(id, info){ livePeerInfo[id] = Object.assign({}, livePeerInfo[id] || {}, info, { checkedAt: Date.now() }); }
const liveNotYet = new Map();              // photo id -> when the cloud last said "not there yet"
let liveStatus = { state: 'off', text: '', okAt: 0 };
// Photos still to go, for the top bar and the sync screen: up = to send, down = to get, other = of those to get, ones no other
// device has sent yet, capped = today's free photo allowance has been used. Updated each time photos are sent or collected.
const livePhotoInfo = { up: 0, down: 0, other: 0, capped: false };
/* Only the newest version of the app syncs. If another of your devices runs a newer version than this one, live sync here stops
   (nothing is sent or merged) until this device is updated, so an older version can't write data the newer one has since
   changed the shape of, or overwrite what it has done. The versions come from the devices' own copies, which each device
   sends again when it is updated (see verSent). A device nobody uses any more but that is on a newer version would hold the
   others back: remove it from the list on the sync screen. */
function liveNewerPeer(live, devs){
  const me = syncDeviceId();
  let best = null;
  Object.keys(devs || {}).forEach(id => {
    if(id === me || liveIsRemoved(id, devs)) return;
    const known = live.peerNames && live.peerNames[id];
    const v = known && known.appVersion;
    if(v && versionNewerThanMine(v) && (!best || Number(v) > Number(best.v))) best = { id, v, name: known.name || '' };
  });
  return best;
}

/* ---------- small helpers ---------- */
function liveDay(){ return new Date().toISOString().slice(0,10); } // UTC, matching Cloudflare's daily reset
function liveHex(u8){ return Array.from(u8, b => b.toString(16).padStart(2,'0')).join(''); }
function liveRun(fn){
  const run = liveChain.then(() => fn());
  liveChain = run.catch(() => {});
  return run;
}
function liveUiBusy(){
  const ov = document.getElementById('overlay'), rp = document.getElementById('reportPreview'), sc = document.getElementById('schedEditor');
  // The "Missing end mileage" question looks at the live data when it saves and closes itself if the other device
  // has already answered it (refreshMissingMileagePrompt), so it must not hold up the very sync that would answer it.
  const sheetBusy = !!(ov && ov.classList.contains('show')) && !(typeof missingMileageSheetDate !== 'undefined' && missingMileageSheetDate);
  // The Schedule tab's draft counts as busy for as long as it has changes in it, even while another tab is showing:
  // merging new data underneath a half-made schedule could put it out of step with the customers it moves.
  const draft = typeof seDraftPending === 'function' && seDraftPending();
  return !!(sheetBusy || draft || (rp && rp.classList.contains('show')) || (sc && sc.classList.contains('show') && draft));
}
// A screen that was holding sync back has closed: catch up now rather than waiting for the next minute's check.
function liveUiFreed(){
  if(!liveActive || !liveDeferred) return;
  setTimeout(() => { if(liveDeferred && !liveUiBusy()) liveSyncNow(); }, 400);
}
async function liveHashState(state){
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(syncStable(state)));
  return liveHex(new Uint8Array(d));
}
function liveSpan(ms){
  const m = Math.round(ms / 60000);
  if(m < 90) return m + ' minutes';
  const h = Math.round(m / 60);
  return h < 48 ? h + ' hours' : Math.round(h / 24) + ' days';
}
function liveAgo(ts){
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if(s < 60) return 'just now';
  if(s < 3600) return Math.round(s/60) + 'm ago';
  if(s < 86400) return Math.round(s/3600) + 'h ago';
  return new Date(ts).toLocaleDateString('en-GB', {day:'numeric', month:'short'});
}

/* ---------- stored settings (kept in the sync database, alongside the device id) ---------- */
async function liveMeta(){ const m = await syncMetaGet(); return m.live || null; }
async function liveSave(meta, live){
  // A copy of the settings that has lost the key (the stored one was dropped once, say) must not overwrite a key this
  // device is holding in memory: put it back, so it is saved again rather than staying lost.
  if(!live.key && liveMem.key) live = Object.assign({}, live, { key: liveMem.key });
  try{ await syncMetaPut(Object.assign({}, meta, { live })); }
  catch(e){
    // A save can fail for a passing reason (the database busy or closing), and dropping the key on the first failure meant the
    // passphrase was asked for again at every launch from then on. So try once more before giving the key up.
    try{ await new Promise(r => setTimeout(r, 300)); await syncMetaPut(Object.assign({}, meta, { live })); return; }catch(e2){}
    // Some browsers can't store the key object at all — keep it in memory and ask again next launch.
    try{ await syncMetaPut(Object.assign({}, meta, { live: Object.assign({}, live, { key: null }) })); }catch(e3){}
  }
}
// Read-modify-write of just the live settings. patch is an object, or a function of the current settings.
async function liveUpdate(patch){
  const meta = await syncMetaGet();
  const cur = meta.live || {};
  const live = Object.assign({}, cur, typeof patch === 'function' ? patch(cur) : patch);
  await liveSave(meta, live);
  return live;
}

/* ---------- status + header chip ---------- */
function liveSetStatus(state, text){
  liveStatus.state = state;
  liveStatus.text = text || '';
  if(state === 'ok') liveStatus.okAt = Date.now();
  liveRefreshChip();
}
// The photos part of the top bar: "📷 4 to send", "📷 2 to get", or both.
function livePhotoBit(){
  const p = livePhotoInfo;
  if(p.up && p.down) return ` · 📷 ${p.up} to send, ${p.down} to get`;
  if(p.up) return ` · 📷 ${p.up} to send${p.capped ? ' (tomorrow)' : ''}`;
  if(p.down) return ` · 📷 ${p.down} to get`;
  return '';
}
function liveChipText(){
  const s = liveStatus;
  switch(s.state){
    case 'off': return '';
    case 'syncing': return '⟳ Syncing…' + livePhotoBit();
    case 'offline': return '☁️ Offline — will sync later' + livePhotoBit();
    case 'error': return '⚠ Sync problem — tap to see';
    case 'locked': return '🔒 Unlock sync';
    case 'attention': return '⚠ Needs attention';
    case 'update': return '⬆ Update this device to sync';
    case 'waiting': return '☁️ Live sync on · no other device yet';
    case 'deferred': return '☁️ Update waiting' + livePhotoBit();
    default: return s.okAt ? `✓ Synced ${liveAgo(s.okAt)}${livePhotoBit()}` : '☁️ Live sync on' + livePhotoBit();
  }
}
// The longer version, for hovering over the top bar on a computer.
function liveChipTitle(){
  const s = liveStatus, p = livePhotoInfo;
  const bits = [];
  if(s.state === 'ok' && s.okAt) bits.push('Everything is up to date. Last checked ' + liveAgo(s.okAt) + '.');
  if(s.text) bits.push(s.text);
  if(p.up) bits.push(p.up + ' photo' + (p.up === 1 ? '' : 's') + ' still to send' + (p.capped ? ' — today’s free photo allowance is used up, so they go tomorrow.' : '.'));
  if(p.down) bits.push(p.down + ' photo' + (p.down === 1 ? '' : 's') + ' still to get' + (p.other ? ' (' + p.other + ' not sent by another device yet).' : '.'));
  bits.push('Tap for details.');
  return bits.join(' ');
}
function liveRefreshChip(){
  const el = document.getElementById('liveSyncChip');
  if(!el) return;
  const t = liveActive ? liveChipText() : '';
  el.textContent = t;
  el.title = t ? liveChipTitle() : '';
  el.hidden = !t;
}

/* ---------- talking to the mailbox ---------- */
async function liveApi(live, method, path, body){
  const base = String(live.url || '').replace(/\/+$/, '');
  const headers = {};
  if(body != null) headers['Content-Type'] = 'text/plain';
  if(method === 'PUT' || method === 'DELETE' || (method === 'POST' && path === '/ping')) headers['X-Write-Token'] = live.token;
  const res = await fetch(`${base}/v1/${live.roomId}${path}`, { method, headers, body: body != null ? body : undefined, cache: 'no-store' });
  const text = await res.text();
  let json = null;
  try{ json = JSON.parse(text); }catch(e){}
  return { ok: res.ok, status: res.status, json };
}
// Turns a failed reply into a status; returns after setting it.
async function liveFail(res){
  if(res.status === 503 && res.json && res.json.error === 'limit'){
    const next = new Date(); next.setUTCHours(24, 0, 5, 0);
    await liveUpdate({ pausedUntil: next.getTime() });
    liveSetStatus('error', 'Cloudflare\'s free daily allowance has been reached — live sync resumes automatically tomorrow.');
  } else if(res.status === 403){
    liveSetStatus('error', 'The mailbox refused this device (passphrase mismatch). Turn live sync off here and set it up again.');
  } else if(res.status === 409){
    liveSetStatus('error', 'The mailbox already has the maximum of 6 devices.');
  } else if(res.status === 413){
    liveSetStatus('error', 'Your data is too large for the mailbox.');
  } else {
    liveSetStatus('error', `The mailbox returned an error (${res.status}). It will keep trying.`);
  }
}
// Derives the room name and write token from the passphrase. Deliberately slow (same as the
// encryption key) so guessing passphrases from the room name is expensive.
async function liveDeriveRoom(passphrase){
  const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(passphrase).normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name:'PBKDF2', salt:new TextEncoder().encode('round-book-live-room-v1'), iterations:SYNC_KDF_ITERATIONS, hash:'SHA-256' }, km, 384);
  const u = new Uint8Array(bits);
  return { roomId: liveHex(u.slice(0,16)), token: liveHex(u.slice(16,48)) };
}


/* ---------- clashes: ask, don't guess ----------
   When the same detail was changed on both devices, the person chooses which version to keep.
   Each choice is remembered as a "resolution" and sent with the next update, so the other device
   applies the same answer instead of asking again (and if both were asked at once, the later
   answer wins on both). */
const LIVE_CLASH_SNOOZE_MS = 15*60*1000;
const LIVE_RES_KEEP_MS = 14*24*3600*1000;
const LIVE_CLASH_TEXT = '⚠ Clash — tap to choose';
let liveClashSnoozeUntil = 0, liveClashWaiting = false, liveClashState = null;
function liveClashKey(c){
  return [c.coll, c.key == null ? '' : c.key, c.path.join('›')].join('|') + '#' + [syncStable(c.local), syncStable(c.remote)].sort().join(' ⇄ ');
}
// Writes a chosen value into the merged copy. Returns true if it changed anything.
function liveApplyValue(merged, r){
  const find = (arr, f) => (arr || []).find(f);
  let t = null;
  if(r.coll === 'customers') t = find(merged.customers, x => x.id === r.key);
  else if(r.coll === 'oneOffJobs') t = find(merged.oneOffJobs, x => x.id === r.key);
  else if(r.coll === 'quotes') t = find(merged.quotes, x => x.id === r.key);
  else if(r.coll === 'mileageLog') t = find(merged.mileageLog, x => x.date === r.key);
  else if(r.coll === 'campaigns') t = find((merged.settings || {}).marketingCampaigns, x => x.id === r.key);
  else if(r.coll === 'settings') t = merged.settings;
  if(!t || !r.path || !r.path.length) return false;
  let o = t;
  for(let i = 0; i < r.path.length - 1; i++){ if(!syncIsObj(o[r.path[i]])) return false; o = o[r.path[i]]; }
  const last = r.path[r.path.length - 1];
  if(syncEq(o[last], r.value)) return false;
  o[last] = syncClone(r.value);
  return true;
}
function liveFieldName(path){
  const k = String(path[path.length - 1] || 'Detail');
  const w = k.replace(/([A-Z])/g, ' $1').trim().toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}
function liveFmtVal(v){
  if(v === true) return 'Yes';
  if(v === false) return 'No';
  if(v === null || v === undefined || v === '') return '(blank)';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 90 ? s.slice(0, 87) + '…' : s;
}
// Shows the choice sheet. Resolves with an array of 'local' / 'remote' (one per clash),
// or null if the person chooses to decide later.
function livePromptClashes(list){
  return new Promise(resolve => {
    let done = false;
    const finish = (v) => { if(done) return; done = true; liveClashState = null; resolve(v); };
    liveClashState = { list, picks: list.map(() => null), finish };
    const n = list.length;
    openSheet(`
      <div class="sheet-head"><h2>Choose which to keep</h2><button class="sheet-close" onclick="liveClashLater()" aria-label="Close">✕</button></div>
      <p style="font-size:0.8438rem; line-height:1.55; margin:0 2px 12px; color:var(--ink);">${n === 1 ? 'One detail was' : n + ' details were'} changed differently on this device and another device. Choose the version to keep${n === 1 ? '' : ' for each'}. Everything else has merged normally.</p>
      ${n > 1 ? `<div style="display:flex; gap:8px; margin-bottom:12px;"><button class="lc-all" onclick="liveClashAll('local')">Keep this device for all</button><button class="lc-all" onclick="liveClashAll('remote')">Keep other device for all</button></div>` : ''}
      ${list.map((c, i) => `
        <div class="lc-card">
          <div class="lc-title">${escapeHtml(c.label || 'Item')}</div>
          <div class="lc-field">${escapeHtml(liveFieldName(c.path))}</div>
          <button class="lc-opt" data-i="${i}" data-side="local" onclick="liveClashPick(${i}, 'local')"><span class="lc-who">This device</span><span class="lc-val">${escapeHtml(liveFmtVal(c.local))}</span></button>
          <button class="lc-opt" data-i="${i}" data-side="remote" onclick="liveClashPick(${i}, 'remote')"><span class="lc-who">Other device</span><span class="lc-val">${escapeHtml(liveFmtVal(c.remote))}</span></button>
        </div>`).join('')}
      <div style="display:flex; gap:10px; margin-top:14px;">
        <button class="lc-later" onclick="liveClashLater()">Decide later</button>
        <button class="lc-apply" id="lcApply" onclick="liveClashApply()" disabled>Apply</button>
      </div>
    `, () => finish(null));
  });
}
function liveClashRefresh(){
  const st = liveClashState; if(!st) return;
  document.querySelectorAll('.lc-opt').forEach(b => b.classList.toggle('on', st.picks[Number(b.dataset.i)] === b.dataset.side));
  const ok = st.picks.every(Boolean), btn = document.getElementById('lcApply');
  if(btn) btn.disabled = !ok;
}
function liveClashPick(i, side){ if(!liveClashState) return; liveClashState.picks[i] = side; liveClashRefresh(); }
function liveClashAll(side){ if(!liveClashState) return; liveClashState.picks = liveClashState.picks.map(() => side); liveClashRefresh(); }
function liveClashApply(){
  const st = liveClashState; if(!st || !st.picks.every(Boolean)) return;
  st.finish(st.picks.slice());
  closeSheet();
}
function liveClashLater(){
  const st = liveClashState;
  if(st) st.finish(null);
  closeSheet();
}

/* ---------- pulling in the other device's changes ---------- */
function liveHeadPeer(devs){
  const me = syncDeviceId();
  const others = Object.keys(devs).filter(id => id !== me && !liveIsRemoved(id, devs)).sort((a,b) => (devs[b].updatedAt||0) - (devs[a].updatedAt||0));
  return others.length ? others[0] : null;
}
// Devices other than this one that have stored data in the mailbox, the one updated longest ago first.
function liveOtherDevices(devs){
  const me = syncDeviceId();
  return Object.keys(devs).filter(id => id !== me && !liveIsRemoved(id, devs)).sort((a,b) => (devs[a].updatedAt||0) - (devs[b].updatedAt||0));
}
// What this device remembers about ONE other device: the last state it merged in from it (the starting point, or "base",
// for the next three-way merge), when that copy was made, and the mailbox's update time for it then. With more than two
// devices each one needs its own, because changes arrive from each at different times.
function livePeerRecord(live, id){
  const p = live.peers && live.peers[id];
  if(p) return p;
  // Remembered by an earlier version, which kept just one other device
  if(live.peerDeviceId === id && live.base != null) return { base: live.base, createdAt: live.lastPeerCreatedAt || 0, headAt: live.seenHeadAt || 0 };
  return null;
}
// The peers map with one record added or replaced, dropping devices that have left the mailbox.
function livePeersWith(live, devs, id, rec){
  const out = {}, me = syncDeviceId();
  Object.keys(devs || {}).forEach(d => { if(d === me) return; const r = d === id ? rec : livePeerRecord(live, d); if(r) out[d] = r; });
  if(!out[id]) out[id] = rec;
  return out;
}
function liveAdoptState(remote){
  const nd = Object.assign({}, data);
  nd.customers = JSON.parse(JSON.stringify(remote.customers || []));
  nd.oneOffJobs = JSON.parse(JSON.stringify(remote.oneOffJobs || []));
  nd.quotes = JSON.parse(JSON.stringify(remote.quotes || []));
  nd.settings = JSON.parse(JSON.stringify(remote.settings || {}));
  nd.mileageLog = JSON.parse(JSON.stringify(remote.mileageLog || []));
  return nd;
}
async function liveSafetyCopyMaybe(live){
  if(Date.now() - (live.lastSafetyAt || 0) < LIVE_SAFETY_EVERY_MS) return;
  try{ await takeSafetyCopy('Before live sync'); }catch(e){}
  await liveUpdate({ lastSafetyAt: Date.now() });
}
// Replaces this device's data with the other device's (set-up / re-join / after a restore).
async function liveApplyAdopt(live, payload, headAt, devs){
  await liveSafetyCopyMaybe(live);
  liveApplying = true;
  try{
    data = migrateData(liveAdoptState(payload.state));
    await saveData();
  } finally { liveApplying = false; }
  // Every device already in the mailbox is taken to be in step with the one we copied from (it has been merging with it).
  const peers = {}, me = syncDeviceId();
  Object.keys(devs || {}).forEach(id => { if(id !== me) peers[id] = { base: payload.state, createdAt: id === payload.deviceId ? payload.createdAt : 0, headAt: devs[id].updatedAt || 0 }; });
  peers[payload.deviceId] = { base: payload.state, createdAt: payload.createdAt, headAt };
  await liveUpdate({
    base: payload.state, peers, peerDeviceId: payload.deviceId, lastPeerCreatedAt: payload.createdAt,
    seenHeadAt: headAt, lastPullAt: Date.now(), lastPushHash: null, lastSummary: 'Set up from another device'
  });
  render();
}

// Returns { ok, more }. ok = reached the mailbox and nothing needs attention.
async function livePullInner(opts){
  opts = opts || {};
  let live = await liveMeta();
  if(!live || !live.enabled) return { ok:false };
  liveRemoved = live.removed || {};
  const key = live.key || liveMem.key;
  if(!key){ liveSetStatus('locked'); return { ok:false }; }
  if(live.pausedUntil && Date.now() < live.pausedUntil){ return { ok:false }; }
  if(!navigator.onLine){ liveSetStatus('offline'); return { ok:false }; }
  let head;
  try{ head = await liveApi(live, 'GET', '/head'); }catch(e){ liveSetStatus('offline'); return { ok:false }; }
  if(!head.ok){ await liveFail(head); return { ok:false }; }
  const devs = (head.json && head.json.devices) || {};
  liveLastDevs = devs;
  const others = liveOtherDevices(devs);
  if(!others.length){ if(liveStatus.state !== 'ok') liveSetStatus('waiting'); return { ok:true, waiting:true }; }
  await liveLearnPeers(live, key, devs, others);
  live = await liveMeta();
  const newer = liveNewerPeer(live, devs);
  if(newer){
    liveSetStatus('update', `Another of your devices${newer.name ? ' (' + newer.name + ')' : ''} is on version ${newer.v}, and this one is on ${APP_VERSION}. Live sync is paused here until this device is updated, so an older version can't overwrite what the newer one has done.`);
    liveNotePeer(newer.id, { note: 'is on a newer version (' + newer.v + ')' });
    return { ok:false, blocked:true };
  }
  if(live.base == null && !syncLocalIsEmpty() && !opts.adopt){
    liveSetStatus('attention', 'This device\'s data can\'t be merged automatically yet. Open Backup → Live sync → Live sync and choose what to do.');
    return { ok:false };
  }
  let more = false, problem = false;
  // A device that has never synced (it holds no data) starts from the most recently updated device; otherwise every
  // other device is checked in turn and anything new from it is merged in.
  const order = live.base == null ? [others[others.length - 1]] : others;
  for(const peerId of order){
    live = await liveMeta();
    const headAt = devs[peerId].updatedAt || 0;
    let rec = livePeerRecord(live, peerId);
    if(rec && rec.headAt === headAt){ liveNotePeer(peerId, { headAt, note: '' }); continue; } // nothing new from this one
    let st;
    try{ st = await liveApi(live, 'GET', '/state/' + peerId); }catch(e){ liveSetStatus('offline'); return { ok:false }; }
    if(!st.ok){ if(st.status === 404) continue; await liveFail(st); return { ok:false }; }
    const env = st.json;
    if(!env || env.app !== 'round-book-sync') continue;
    // A problem with one device no longer stops the others being merged in: it is noted, shown on the sync screen, and the
    // rest carry on (nothing is sent from here until it is cleared, as before).
    if(env.salt !== live.salt){
      liveSetStatus('error', 'Live sync was set up again on another device. Turn it off here, then use "Join" to reconnect.');
      liveNotePeer(peerId, { headAt, note: 'set up again — turn live sync off here and Join again' });
      problem = true; continue;
    }
    const payload = await syncDecrypt(env, key);
    if(!payload || !payload.state){
      liveSetStatus('error', 'Couldn\'t read another device\'s data — check all your devices use the same passphrase.');
      liveNotePeer(peerId, { headAt, note: 'couldn’t be read — check the passphrase matches' });
      problem = true; continue;
    }
    // How far that device's clock is from the mailbox's (a device with a wrong date or time confuses the "older copy" check below)
    const skew = headAt && payload.createdAt ? payload.createdAt - headAt : 0;
    const clockNote = Math.abs(skew) > 10*60*1000 ? ` · its clock is about ${liveSpan(Math.abs(skew))} ${skew < 0 ? 'behind' : 'ahead'}` : '';
    liveNotePeer(peerId, { appVersion: payload.appVersion, sentAt: payload.createdAt, headAt, note: '', clock: clockNote });
    await liveRememberPeer(peerId, payload);
    if(payload.appVersion && versionNewerThanMine(payload.appVersion)){
      liveSetStatus('update', `Another of your devices is on version ${payload.appVersion}, and this one is on ${APP_VERSION}. Live sync is paused here until this device is updated, so an older version can't overwrite what the newer one has done.`);
      liveNotePeer(peerId, { note: 'is on a newer version (' + payload.appVersion + ') — close and reopen the app here to update' });
      problem = true; continue;
    }
    // Cloudflare can briefly serve an older copy; wait for the next check rather than going backwards. But if the copy is still
    // "older" three minutes on while the mailbox says the device sent something new, it is that device's clock that went back
    // (set wrongly then corrected, say), not a stale copy: its changes were being ignored for good. Take it from then on.
    if(rec && rec.createdAt && payload.createdAt <= rec.createdAt){
      const st = liveStale[peerId];
      if(!st || st.headAt !== headAt){ liveStale[peerId] = { headAt, since: Date.now() }; liveNotePeer(peerId, { note: 'waiting — the mailbox shows an older copy' }); continue; }
      if(Date.now() - st.since < LIVE_STALE_PATIENCE_MS){ continue; }
      liveNotePeer(peerId, { note: 'its clock had gone back — taking its changes anyway' });
    }
    delete liveStale[peerId];
    if(!rec && live.base != null){
      const firstOther = !live.peers || !Object.keys(live.peers).length; // the very first other device to appear after set-up
      if(firstOther && live.peerDeviceId == null){
        rec = { base: live.base, createdAt: 0, headAt: 0 }; // merge against our own state from set-up, so nothing it did is lost
      } else {
        // A device we haven't met before (a third, fourth ... device). It copied its data from one of the others and has been
        // merging with them, so its data is taken as already included. From now on its changes are merged as they come.
        await liveUpdate({ peers: livePeersWith(live, devs, peerId, { base: payload.state, createdAt: payload.createdAt, headAt }) });
        continue;
      }
    }
    const r = await liveMergeIn(live, payload, headAt, opts, rec, devs);
    liveNotePeer(peerId, { note: r === 'deferred' ? 'held back — a screen is open here, or a clash needs an answer' : r === 'merged' ? 'changes taken in' : '' });
    // deferred only counts as "held back by an open screen" when one really is open (a clash waiting for an answer is different)
    if(r === 'deferred') return { ok:true, deferred: liveUiBusy() && !opts.force };
  }
  if(problem) return { ok:false };
  live = await liveMeta();
  const pp = await livePullPhotos(live, key);
  more = pp.more;
  if(pp.stored){ render(); }
  return { ok:true, more };
}

async function liveMergeIn(live, payload, headAt, opts, rec, devs){
  const remote = payload.state;
  const local = syncBuildState(data);
  const markers = { peerDeviceId: payload.deviceId, lastPeerCreatedAt: payload.createdAt, seenHeadAt: headAt, lastPullAt: Date.now() };
  // Never replace what's on screen while a form or sheet is open — try again on the next check.
  if(liveUiBusy() && !opts.force) return 'deferred';

  if(live.base == null){
    // Only reachable when this device holds no data (see livePullInner) — nothing to lose.
    await liveApplyAdopt(live, payload, headAt, devs);
    toast('Live sync: set up from another device');
    return 'adopted';
  }
  const ctx = { preferRemote: payload.deviceId > syncDeviceId() };
  const res = syncMergeStates(rec ? rec.base : live.base, local, remote, ctx);
  const m = res.merged;
  const now = Date.now(), me = syncDeviceId();

  // Answers already given — on this device, or sent over by the other one.
  let myRes = (live.resolutions || []).filter(r => r && now - r.at < LIVE_RES_KEEP_MS);
  const applied = (live.appliedRes || []).slice();
  (payload.resolved || []).forEach(r => {
    if(!r || !r.k || !(now - r.at < LIVE_RES_KEEP_MS)) return;
    const own = myRes.find(x => x.k === r.k);
    if(own && (own.at > r.at || (own.at === r.at && String(own.by) >= String(r.by)))) return; // ours is newer
    const tag = r.k + '@' + r.at;
    if(applied.includes(tag)) return;
    liveApplyValue(m, r);
    applied.push(tag);
    myRes = myRes.filter(x => x.k !== r.k).concat([r]);
  });
  // Anything that clashed and hasn't been answered is put to the person.
  const unresolved = [];
  res.clashes.forEach(c => {
    const r = myRes.find(x => x.k === liveClashKey(c));
    if(r) liveApplyValue(m, r); else unresolved.push(c);
  });
  let chosen = 0;
  if(unresolved.length){
    if(!opts.force && now < liveClashSnoozeUntil){ liveClashWaiting = true; liveSetStatus('attention', LIVE_CLASH_TEXT); return 'deferred'; }
    const picks = await livePromptClashes(unresolved);
    if(!picks){
      liveClashSnoozeUntil = Date.now() + LIVE_CLASH_SNOOZE_MS;
      liveClashWaiting = true;
      liveSetStatus('attention', LIVE_CLASH_TEXT);
      return 'deferred';
    }
    const at = Date.now();
    unresolved.forEach((c, i) => {
      const rec = { k: liveClashKey(c), coll: c.coll, key: c.key, path: c.path, value: syncClone(picks[i] === 'remote' ? c.remote : c.local), at, by: me };
      liveApplyValue(m, rec);
      myRes = myRes.filter(x => x.k !== rec.k).concat([rec]);
      chosen++;
    });
  }
  liveClashWaiting = false; liveClashSnoozeUntil = 0;

  const same = syncEq(m.customers, local.customers) && syncEq(m.oneOffJobs, local.oneOffJobs) &&
               syncEq(m.quotes, local.quotes) && syncEq(m.settings, local.settings) && syncEq(m.mileageLog, local.mileageLog);
  let summary = '';
  if(!same){
    await liveSafetyCopyMaybe(live);
    const nd = Object.assign({}, data);
    nd.customers = m.customers; nd.oneOffJobs = m.oneOffJobs; nd.quotes = m.quotes;
    nd.settings = m.settings; nd.mileageLog = m.mileageLog;
    liveApplying = true;
    try{
      data = migrateData(nd);
      await saveData();
    } finally { liveApplying = false; }
    const parts = syncSummaryText(Object.assign({}, res, { clashes: [] }));
    if(chosen) parts.push(`${chosen} clash${chosen === 1 ? '' : 'es'} resolved as you chose`);
    summary = parts.join(' · ');
    toast('Synced from another device' + (parts.length ? ': ' + parts[0] : '') + (parts.length > 1 ? ' (+' + (parts.length - 1) + ' more)' : ''));
    render();
    if(typeof refreshMissingMileagePrompt === 'function') refreshMissingMileagePrompt();
  } else if(chosen){
    summary = `${chosen} clash${chosen === 1 ? '' : 'es'} resolved as you chose`;
    toast(`Clash resolved — your choice will be sent to your other devices`);
  }
  // Our merged result is sent on whenever it changed anything here (the normal push check does that by comparing it with what
  // we last sent). Skipping the send when it happened to match the other device's copy would leave the mailbox holding an
  // older version of this device than it really has, and the other devices then mistake a later deletion for a clash.
  let lastPushHash = live.lastPushHash;
  if(chosen) lastPushHash = null; // send our answers across even if our own data didn't change
  await liveUpdate(Object.assign({ base: remote, peers: livePeersWith(live, devs, payload.deviceId, { base: remote, createdAt: payload.createdAt, headAt }), lastPushHash, lastSummary: summary || live.lastSummary || '',
    resolutions: myRes.slice(-200), appliedRes: applied.slice(-300) }, markers));
  return same ? 'nochange' : 'merged';
}

/* ---------- photos ---------- */
async function livePullPhotos(live, key){
  const out = { stored:0, more:false };
  if(!photoStorageAvailable) return out;
  const refs = new Set();
  (data.customers||[]).forEach(c => (c.photos||[]).forEach(p => refs.add(p.id)));
  (data.oneOffJobs||[]).forEach(j => (j.photos||[]).forEach(p => refs.add(p.id)));
  (data.quotes||[]).forEach(q => (q.photos||[]).forEach(p => refs.add(p.id)));
  const missing = [...refs].filter(id => !photoUrlCache.has(id));
  livePhotoInfo.down = missing.length; livePhotoInfo.other = 0;
  if(!missing.length) return out;
  const payloads = [];
  let tried = 0;
  for(const id of missing){
    const lastNo = liveNotYet.get(id);
    if(lastNo && Date.now() - lastNo < 5*60*1000) continue;
    if(tried >= LIVE_PHOTO_DOWN_COUNT){ out.more = true; break; }
    tried++;
    let r;
    try{ r = await liveApi(live, 'GET', '/photo/' + id); }catch(e){ break; }
    if(r.status === 404){ liveNotYet.set(id, Date.now()); continue; }
    if(!r.ok) break;
    const p = await syncDecrypt(r.json, key);
    if(p && p.b64) payloads.push({ photos: [p] });
  }
  if(payloads.length){
    const meta = await syncMetaGet();
    const stored = await syncStoreReceivedPhotos(payloads, meta);
    if(meta.live) await liveSave(meta, meta.live); else await syncMetaSave(meta);
    out.stored = (typeof stored === 'number') ? stored : payloads.length;
  }
  const stillMissing = missing.filter(id => !photoUrlCache.has(id));
  livePhotoInfo.down = stillMissing.length;
  livePhotoInfo.other = stillMissing.filter(id => { const t = liveNotYet.get(id); return t && Date.now() - t < 5*60*1000; }).length;
  return out;
}
async function liveUploadPhotos(live, key){
  const day = liveDay();
  let count = live.photoDay === day ? (live.photoCount || 0) : 0;
  const uploaded = Object.assign({}, live.uploaded || {});
  const now = Date.now();
  const ids = syncHeldPhotoIds().filter(id => !uploaded[id] || now - uploaded[id] > LIVE_PHOTO_RECHECK_MS);
  if(!ids.length){ livePhotoInfo.up = 0; livePhotoInfo.capped = false; return { more:false }; }
  const need = [];
  for(let i = 0; i < ids.length; i += 150){
    const chunk = ids.slice(i, i + 150);
    const r = await liveApi(live, 'POST', '/photos/missing', JSON.stringify({ ids: chunk }));
    if(!r.ok){ await liveFail(r); return { more:false, failed:true }; }
    const miss = new Set((r.json && r.json.missing) || []);
    chunk.forEach(id => { if(miss.has(id)) need.push(id); else uploaded[id] = now; });
  }
  let bytes = 0, n = 0, more = false;
  for(const id of need){
    if(bytes >= LIVE_PHOTO_UP_BYTES || n >= LIVE_PHOTO_UP_COUNT){ more = true; break; }
    if(count >= LIVE_DAILY_PHOTO_CAP){ more = false; break; }
    let blob = null;
    try{ blob = await idbGetPhoto(id); }catch(e){}
    if(!blob) continue;
    const b64 = await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result).split(',')[1] || '');
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(blob);
    });
    const text = await syncEncrypt({ id, type: blob.type || 'image/jpeg', b64 }, key, live.salt, { compress:false });
    const r = await liveApi(live, 'PUT', '/photo/' + id, text);
    if(!r.ok){ await liveFail(r); break; }
    uploaded[id] = Date.now(); bytes += blob.size; n++; count++;
  }
  livePhotoInfo.up = Math.max(0, need.length - n);
  livePhotoInfo.capped = !more && livePhotoInfo.up > 0 && count >= LIVE_DAILY_PHOTO_CAP;
  await liveUpdate({ uploaded, photoDay: day, photoCount: count });
  return { more };
}

/* ---------- sending our changes ---------- */
async function livePushInner(opts){
  opts = opts || {};
  const live = await liveMeta();
  if(!live || !live.enabled) return { ok:false };
  const key = live.key || liveMem.key;
  if(!key || live.base == null) return { ok:false };
  if(live.pausedUntil && Date.now() < live.pausedUntil) return { ok:false };
  if(!navigator.onLine){ liveSetStatus('offline'); return { ok:false }; }
  const versionAtStart = liveDataVersion;
  const myName = liveDeviceName();
  const nameChanged = live.nameSent !== myName || live.verSent !== APP_VERSION; // the first send after an update, or a rename, carries the name and the app version across, so the other devices know
  const unchanged = !opts.force && !nameChanged && !!live.lastPushHash && liveCleanVersion === versionAtStart && liveCleanHash === live.lastPushHash;
  let state = null, hash = live.lastPushHash;
  if(!unchanged){
    state = syncBuildState(data);
    hash = await liveHashState(state);
    if(!opts.force && hash === live.lastPushHash){ liveCleanVersion = versionAtStart; liveCleanHash = hash; }
  }
  if(!unchanged && (opts.force || nameChanged || hash !== live.lastPushHash)){
    const day = liveDay(), now = Date.now();
    const used = live.pushDay === day ? (live.pushCount || 0) : 0;
    if(used >= LIVE_DAILY_PUSH_CAP){
      liveSetStatus('error', 'This device has reached its daily live-sync limit (it protects your free Cloudflare allowance). It resumes tomorrow.');
      return { ok:false };
    }
    livePushTimes = livePushTimes.filter(t => now - t < 10*60*1000);
    if(livePushTimes.length >= LIVE_RUNAWAY_PUSHES){
      await liveUpdate({ pausedUntil: now + 30*60*1000 });
      liveSetStatus('error', 'Live sync paused for 30 minutes because the devices kept updating each other. It will retry automatically.');
      return { ok:false };
    }
    const payload = { v:1, appVersion: APP_VERSION, createdAt: now, deviceId: syncDeviceId(), deviceName: myName, removed: live.removed || {}, setId: now.toString(36), kind:'state', state,
      resolved: (live.resolutions || []).filter(r => r && now - r.at < LIVE_RES_KEEP_MS) };
    const text = await syncEncrypt(payload, key, live.salt);
    let res;
    try{ res = await liveApi(live, 'PUT', '/state/' + syncDeviceId(), text); }catch(e){ liveSetStatus('offline'); return { ok:false }; }
    if(!res.ok){ await liveFail(res); return { ok:false }; }
    livePushTimes.push(now);
    liveLastPushAt = now;
    await liveUpdate({ lastPushHash: hash, lastPushAt: now, pushDay: day, pushCount: used + 1, nameSent: myName, verSent: APP_VERSION });
    if(liveDataVersion === versionAtStart){ liveCleanVersion = versionAtStart; liveCleanHash = hash; }
  }
  let up;
  try{ up = await liveUploadPhotos(await liveMeta(), key); }catch(e){ liveSetStatus('offline'); return { ok:false }; }
  if(up.failed) return { ok:false };
  return { ok:true, more: up.more };
}

/* ---------- running a cycle ---------- */
function liveSyncNow(opts){
  opts = opts || {};
  if(!liveActive) return Promise.resolve();
  if(liveQueued && !opts.force) return liveChain;
  liveQueued = true;
  return liveRun(async () => {
    liveQueued = false;
    if(!liveActive) return;
    const prev = { state: liveStatus.state, text: liveStatus.text };
    liveSetStatus('syncing');
    let more = false, allOk = false, waiting = false, deferred = false;
    try{
      const pull = await livePullInner(opts);
      if(pull.ok){
        waiting = !!pull.waiting;
        deferred = !!pull.deferred;
        const push = await livePushInner(opts);
        if(push.ok){ allOk = true; more = !!(pull.more || push.more); }
      }
    }catch(e){
      liveSetStatus('error', 'Live sync hit a problem: ' + ((e && e.message) || e));
    }
    if(liveStatus.state === 'syncing'){
      // Nothing reported a problem this time round. If nothing succeeded either (for example
      // while paused), put back whatever was showing before rather than claiming success.
      // Held back by an open screen is not "synced": say so, rather than the old "Synced just now" while out of date.
      if(allOk) liveSetStatus(deferred ? 'deferred' : waiting ? 'waiting' : 'ok');
      else if(prev.state !== 'ok' && prev.state !== 'syncing' && prev.state !== 'waiting') liveSetStatus(prev.state, prev.text);
      else liveSetStatus('ok');
    }
    liveDeferred = deferred;
    if(more) setTimeout(() => liveSyncNow(), 3000);
    else if(deferred && !liveUiBusy()) liveUiFreed(); // the screen closed while we were checking
  });
}
// Called after every save (see the saveData wrapper below).
function liveNoteChange(){
  if(!liveActive) return;
  if(!liveFirstDirtyAt) liveFirstDirtyAt = Date.now();
  clearTimeout(livePushTimer);
  const sinceLast = Date.now() - liveLastPushAt;
  const wait = Math.max(LIVE_PUSH_DELAY_MS, LIVE_PUSH_MIN_GAP_MS - sinceLast);
  const cap = Math.max(1000, LIVE_PUSH_MAX_WAIT_MS - (Date.now() - liveFirstDirtyAt));
  livePushTimer = setTimeout(() => { liveFirstDirtyAt = 0; liveSyncNow(); }, Math.min(wait, cap));
}
(function wrapSaveData(){
  const original = saveData;
  saveData = function(){
    liveDataVersion++;
    const r = original.apply(this, arguments);
    try{ liveNoteChange(); }catch(e){}
    return r;
  };
})();

function liveWire(){
  if(liveWired) return;
  liveWired = true;
  setInterval(() => { if(liveActive && document.visibilityState === 'visible') liveSyncNow(); }, LIVE_POLL_MS);
  setInterval(liveRefreshChip, 30*1000);
  document.addEventListener('visibilitychange', () => {
    if(!liveActive) return;
    if(document.visibilityState === 'visible') liveSyncNow();
    else if(liveFirstDirtyAt){ clearTimeout(livePushTimer); liveFirstDirtyAt = 0; liveSyncNow({ force:false }); } // send before the app is put to sleep
  });
  window.addEventListener('online', () => { if(liveActive) liveSyncNow(); });
  const chip = document.getElementById('liveSyncChip');
  if(chip) chip.addEventListener('click', () => {
    if(liveClashWaiting){ liveClashSnoozeUntil = 0; liveSyncNow({ force:true }); } // a clash is waiting for a choice
    else openSyncSheet();
  });
}
async function liveSyncInit(){
  let live = null;
  try{ live = await liveMeta(); }catch(e){}
  liveWire();
  if(!live || !live.enabled){ liveActive = false; liveRefreshChip(); return; }
  if(live.key) liveMem.key = live.key;
  liveActive = true;
  liveSetStatus(liveMem.key ? 'syncing' : 'locked');
  // Resolves once the first check has finished, so startup can hold its questions back until this device is up to date.
  if(liveMem.key){ try{ await liveSyncNow(); }catch(e){} }
}
// Called when a backup is restored: this device's data has jumped
// in time, so merging against the old shared copy could undo or delete things on the other device.
async function liveForgetBase(){
  const meta = await syncMetaGet();
  if(!meta.live || !meta.live.enabled) return;
  await liveSave(meta, Object.assign({}, meta.live, { base:null, peers:{}, lastPeerCreatedAt:0, seenHeadAt:0, lastPushHash:null }));
  liveSetStatus('attention', 'This device\'s data was restored from a backup, so it can no longer be merged automatically. Open Backup → Live sync → Live sync and choose what to do.');
}

/* ---------- set-up flows ---------- */
async function liveEnsureUrl(){
  return LIVE_SYNC_DEFAULT_URL;
}
async function liveEnable(settings){
  const meta = await syncMetaGet();
  const live = Object.assign({ enabled:true, uploaded:{}, lastPushHash:null }, settings);
  if(live.key) liveMem.key = live.key;
  await liveSave(meta, live);
  liveActive = true;
  liveWire();
  liveSetStatus('syncing');
}

async function liveSetupFirst(){
  const url = await liveEnsureUrl(); if(!url) return;
  const pw = await syncAskNewPassphrase(); if(!pw) return;
  toast('Securing — this takes a few seconds…');
  const room = await liveDeriveRoom(pw);
  const salt = syncB64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await syncDeriveKey(pw, salt);
  const probe = { url, roomId: room.roomId, token: room.token };
  let head;
  try{ head = await liveApi(probe, 'GET', '/head'); }catch(e){ appAlert('Couldn\'t reach your Cloudflare service — check your signal and try again.', {title:'Live sync'}); return; }
  if(!head.ok){ appAlert('Your Cloudflare service returned an error (' + head.status + '). Check the Worker is deployed and the SYNC_KV binding is set.', {title:'Live sync'}); return; }
  const me = syncDeviceId();
  const others = Object.keys((head.json && head.json.devices) || {}).filter(id => id !== me);
  if(others.length){
    appAlert('Live sync has already been set up with that passphrase. On this device use "Join live sync" instead — or choose a different passphrase here.', {title:'Live sync'});
    return;
  }
  await liveEnable({ url, roomId: room.roomId, token: room.token, salt, key, base: syncBuildState(data) });
  closeSheet();
  await liveSyncNow({ force:true });
  appAlert('Live sync is on. On each of your other devices (up to 6 in all) open Backup → Live sync → Join live sync and enter the same passphrase.', {title:'Live sync on'});
}

async function liveJoin(){
  const url = await liveEnsureUrl(); if(!url) return;
  const pw = await syncAskPassphrase(); if(!pw) return;
  toast('Securing — this takes a few seconds…');
  const room = await liveDeriveRoom(pw);
  const probe = { url, roomId: room.roomId, token: room.token };
  let head;
  try{ head = await liveApi(probe, 'GET', '/head'); }catch(e){ appAlert('Couldn\'t reach your Cloudflare service — check your signal and try again.', {title:'Join live sync'}); return; }
  if(!head.ok){ appAlert('Your Cloudflare service returned an error (' + head.status + ').', {title:'Join live sync'}); return; }
  const devs = (head.json && head.json.devices) || {};
  const peerId = liveHeadPeer(devs);
  if(!peerId){ appAlert('Nothing was found for that passphrase yet. Check it matches exactly, and that you have turned on "Set up live sync" on your other device first.', {title:'Join live sync'}); return; }
  let st;
  try{ st = await liveApi(probe, 'GET', '/state/' + peerId); }catch(e){ appAlert('Couldn\'t download the data — check your signal and try again.', {title:'Join live sync'}); return; }
  if(!st.ok || !st.json){ appAlert('Couldn\'t download another device\'s data. Try again in a minute.', {title:'Join live sync'}); return; }
  const key = await syncDeriveKey(pw, st.json.salt);
  const payload = await syncDecrypt(st.json, key);
  if(!payload || !payload.state){ appAlert('That passphrase didn\'t unlock the data. Check it matches your other devices exactly.', {title:'Join live sync'}); return; }
  if(payload.appVersion && versionNewerThanMine(payload.appVersion)){ appAlert('Another device has a newer version of Round Book. Close and reopen the app here to update it, then try again.', {title:'Join live sync'}); return; }
  const n = (payload.state.customers || []).length;
  const proceed = async () => {
    const live = { enabled:true, url, roomId: room.roomId, token: room.token, salt: st.json.salt, key, base: null, uploaded:{}, lastPushHash:null };
    liveMem.key = key;
    await liveSave(await syncMetaGet(), live);
    await liveApplyAdopt(live, payload, devs[peerId].updatedAt || 0, devs);
    await liveEnable(Object.assign({}, await liveMeta(), { enabled:true, key }));
    closeSheet();
    toast('Live sync is on');
    liveSyncNow({ force:true });
  };
  if(syncLocalIsEmpty()){
    appConfirm(`Set this device up from another device's data (${n} customer${n===1?'':'s'})?`, { title:'Join live sync', confirmLabel:'Set up', danger:false, onConfirm: proceed });
  } else {
    appConfirm(`This device already has its own data. Joining replaces ALL of it with another device's data (${n} customer${n===1?'':'s'}). A safety copy is taken first and can be restored from Backup.`, { title:'Replace data on this device?', confirmLabel:'Replace and join', danger:true, onConfirm: proceed });
  }
}

// After a restore (or any time the shared history is lost): take the other device's data.
async function liveAdoptPeer(){
  const live = await liveMeta(); if(!live || !live.enabled) return;
  const key = live.key || liveMem.key;
  if(!key){ toast('Unlock live sync first'); return; }
  let head;
  try{ head = await liveApi(live, 'GET', '/head'); }catch(e){ toast(OFFLINE_MSG); return; }
  const devs = (head.json && head.json.devices) || {};
  const peerId = liveHeadPeer(devs);
  if(!head.ok || !peerId){ toast('No other device has sent any data yet'); return; }
  const st = await liveApi(live, 'GET', '/state/' + peerId);
  const payload = st.ok && st.json ? await syncDecrypt(st.json, key) : null;
  if(!payload || !payload.state){ toast('Couldn\'t read another device\'s data'); return; }
  appConfirm('Replace everything on this device with another device\'s data? A safety copy is taken first.', {
    title:'Use another device\'s data', confirmLabel:'Replace', danger:true,
    onConfirm: async () => {
      await liveApplyAdopt(live, payload, devs[peerId].updatedAt || 0, devs);
      closeSheet();
      toast('Done — live sync is back in step');
      liveSyncNow({ force:true });
    }
  });
}
async function liveUnlock(){
  const live = await liveMeta(); if(!live) return;
  const pw = await syncAskPassphrase(); if(!pw) return;
  toast('Checking…');
  const room = await liveDeriveRoom(pw);
  if(room.roomId !== live.roomId){ appAlert('That isn\'t the passphrase live sync was set up with.', {title:'Unlock live sync'}); return; }
  liveMem.key = await syncDeriveKey(pw, live.salt);
  // Keep the key on this device, so the passphrase is not asked for again the next time the app is opened. (Until now an
  // unlock only lasted until the app was closed.)
  let kept = false;
  try{ await liveUpdate({ key: liveMem.key }); const again = await liveMeta(); kept = !!(again && again.key); }catch(e){}
  liveSetStatus('syncing');
  closeSheet();
  if(!kept) toast('Unlocked — but this browser can’t remember the passphrase, so it will ask again after the app is closed');
  liveSyncNow({ force:true });
}
async function liveSyncNowButton(){
  if(!liveActive){ return; }
  toast('Syncing…');
  await liveSyncNow({ force:true });
  openSyncSheet();
}
async function liveReuploadPhotos(){
  await liveUpdate({ uploaded:{} });
  toast('Re-checking photos…');
  liveSyncNow({ force:true });
}
function liveTurnOff(){
  appConfirm('Stop live sync on this device? Your data stays exactly as it is here. The encrypted copy stays in your Cloudflare mailbox until you delete it.', {
    title:'Turn off live sync', confirmLabel:'Turn off', danger:true,
    onConfirm: async () => {
      liveMem.key = null;
      livePhotoInfo.up = livePhotoInfo.down = livePhotoInfo.other = 0; livePhotoInfo.capped = false;
      liveActive = false; clearTimeout(livePushTimer); liveFirstDirtyAt = 0;
      const meta = await syncMetaGet();
      delete meta.live;
      try{ await syncMetaPut(meta); }catch(e){}
      liveSetStatus('off');
      toast('Live sync turned off');
      openSyncSheet();
    }
  });
}
function liveDeleteCloud(){
  appConfirm('Delete the encrypted copy from your Cloudflare mailbox and turn live sync off here? Nothing on this device changes. Your other devices will need to set up again if you want to restart.', {
    title:'Delete cloud copy', confirmLabel:'Delete', danger:true,
    onConfirm: async () => {
      const live = await liveMeta();
      if(live){
        try{
          const r = await liveApi(live, 'DELETE', '');
          if(!r.ok){ toast('Couldn\'t delete it right now — try again'); return; }
        }catch(e){ toast(OFFLINE_MSG); return; }
      }
      liveActive = false; clearTimeout(livePushTimer); liveFirstDirtyAt = 0;
      const meta = await syncMetaGet();
      delete meta.live;
      try{ await syncMetaPut(meta); }catch(e){}
      liveSetStatus('off');
      toast('Cloud copy deleted');
      openSyncSheet();
    }
  });
}
/* ---------- the "Live sync" block at the top of Backup → Live sync ---------- */
function liveSyncSectionHtml(meta){
  const live = meta && meta.live;
  const box = 'background:var(--blue-dim); border:1px solid var(--box-border); border-radius:14px; padding:14px; margin-bottom:18px;';
  const btn = (label, fn, extra) => `<button class="btn" style="width:100%; margin-top:8px; ${extra||''}" onclick="${fn}">${label}</button>`;
  if(!live || !live.enabled){
    return `<div style="${box}">
      <div style="font-weight:800; margin-bottom:4px;">⚡ Live sync</div>
      <p style="font-size:0.8125rem; line-height:1.55; margin:0 0 4px; color:var(--ink-muted);">Keeps this device and your other one in step automatically, usually within a minute, through a small mailbox on your own free Cloudflare account. Everything is encrypted on your device first, so the mailbox only holds scrambled data. <a href="#" onclick="openHelp(); return false;" style="color:var(--blue); font-weight:700;">How to set it up</a></p>
      ${btn('Set up live sync (first device)', 'liveSetupFirst()', 'background:var(--navy); color:#fff;')}
      ${btn('Join live sync (second device)', 'liveJoin()')}
    </div>`;
  }
  const s = liveStatus;
  const lines = [];
  lines.push(`<div style="font-weight:800;">⚡ Live sync is on</div>`);
  const stateText = { syncing:'Syncing…', ok: s.okAt ? 'Up to date — checked ' + liveAgo(s.okAt) : 'On', waiting:'On — waiting for another device to join', offline:'Offline — will sync when you\'re back online', locked:'Locked — enter your passphrase to resume', attention:'Needs your attention', error:'Problem', update:'Paused — this device needs updating' }[s.state] || 'On';
  lines.push(`<div style="font-size:0.8125rem; margin-top:4px;">${escapeHtml(stateText)}</div>`);
  if(s.text) lines.push(`<div style="font-size:0.8125rem; margin-top:6px; color:var(--red); line-height:1.5;">${escapeHtml(s.text)}</div>`);
  if(s.state === 'update') lines.push(btn('⬆ Check for updates now', 'closeSheet(); checkForUpdates();', 'background:var(--navy); color:#fff;') + `<div style="font-size:0.75rem; margin-top:6px; color:var(--ink-muted); line-height:1.5;">If it says you are up to date, close the app completely and open it again. If the other device is no longer used, remove it from the list below.</div>`);
  { const p = livePhotoInfo; if(p.up || p.down) lines.push(`<div style="font-size:0.8125rem; margin-top:6px;">📷 Photos: ${[p.up ? p.up + ' to send' + (p.capped ? ' (today’s free photo allowance is used up, so they go tomorrow)' : '') : '', p.down ? p.down + ' to get' + (p.other ? ' (' + p.other + ' not sent by another device yet)' : '') : ''].filter(Boolean).join(', ')}</div>`); }
  if(live.lastPushAt) lines.push(`<div style="font-size:0.75rem; margin-top:6px; color:var(--ink-muted);">Last sent ${liveAgo(live.lastPushAt)}${live.lastPullAt ? ' · last received ' + liveAgo(live.lastPullAt) : ''}${live.lastSummary ? ' · ' + escapeHtml(live.lastSummary) : ''}</div>`);
  // This device, then the others, so each can be told apart (and an old one that is no longer used taken off the list).
  const me = syncDeviceId();
  lines.push(`<div style="font-size:0.75rem; margin-top:12px; font-weight:800;">This device</div>
    <div style="font-size:0.8125rem; margin-top:4px; line-height:1.45;"><b>${escapeHtml(liveDeviceName())}</b> <span style="color:var(--ink-muted);">…${escapeHtml(String(me).slice(-4))}</span></div>
    <button class="btn" style="width:auto; padding:6px 12px; font-size:0.75rem; margin-top:6px;" onclick="liveRenameDevice()">✏️ Name this device</button>`);
  const removedMap = live.removed || {};
  const headOf = id => (liveLastDevs[id] && liveLastDevs[id].updatedAt) || 0;
  const peerIds = (Object.keys(liveLastDevs).length ? Object.keys(liveLastDevs) : Object.keys(live.peerNames || {}))
    .filter(id => id !== me && !(removedMap[id] && headOf(id) <= (removedMap[id].headAt || 0)))
    .sort((x, y) => headOf(y) - headOf(x));
  if(peerIds.length){
    lines.push(`<div style="font-size:0.75rem; margin-top:14px; font-weight:800;">Your other devices (${peerIds.length})</div>` + peerIds.map(id => {
      const known = (live.peerNames && live.peerNames[id]) || {};
      const p = livePeerInfo[id] || {};
      const name = known.name || '';
      const ver = known.appVersion || p.appVersion;
      const last = headOf(id) || known.sentAt || 0;
      const idle = last && Date.now() - last > 7*24*3600*1000;
      const bits = [ver ? 'app ' + ver : 'app version not known yet', last ? 'last sent ' + liveAgo(last) : ''].filter(Boolean).join(' · ');
      const hint = !name ? '<div style="font-size:0.6875rem; margin-top:2px; color:var(--ink-muted);">No name yet — a device on an older version of the app gives itself one once it has been updated.</div>' : '';
      const old = idle ? `<div style="font-size:0.6875rem; margin-top:2px; color:var(--red); font-weight:800;">Not used for ${escapeHtml(liveSpan(Date.now() - last))} — probably an old one you can remove.</div>` : '';
      return `<div style="margin-top:8px; padding:10px 12px; border-radius:12px; background:var(--surface); border:1px solid var(--box-border);">
        <div style="font-size:0.8125rem; font-weight:800;">${escapeHtml(name || 'Unnamed device')} <span style="font-weight:600; color:var(--ink-muted);">…${escapeHtml(String(id).slice(-4))}</span></div>
        <div style="font-size:0.75rem; margin-top:3px; color:var(--ink-muted); line-height:1.45;">${escapeHtml(bits)}${escapeHtml(p.clock || '')}${p.note ? ' · <b>' + escapeHtml(p.note) + '</b>' : ''}</div>
        ${hint}${old}
        <button class="btn" style="width:auto; padding:6px 12px; font-size:0.75rem; margin-top:8px; background:var(--red-dim); color:var(--red);" onclick="liveRemoveDevice('${escapeAttr(id)}')">Remove from list</button>
      </div>`;
    }).join(''));
  }
  let actions = '';
  if(!(live.key || liveMem.key)) actions += btn('🔒 Unlock with passphrase', 'liveUnlock()', 'background:var(--navy); color:#fff;');
  if(live.base == null) actions += btn('Use another device\'s data on this device', 'liveAdoptPeer()', 'background:var(--navy); color:#fff;');
  actions += btn('Sync now', 'liveSyncNowButton()');
  actions += btn('Re-check photos', 'liveReuploadPhotos()');
  actions += btn('Turn off live sync on this device', 'liveTurnOff()', 'background:var(--red-dim); color:var(--red);');
  actions += btn('Delete the cloud copy…', 'liveDeleteCloud()', 'background:var(--red-dim); color:var(--red);');
  return `<div style="${box}">${lines.join('')}${actions}</div>`;
}
