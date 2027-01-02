/* =====================================================================
   Website enquiries — the third Sales tab.

   The enquiry form on your website encrypts each enquiry in the visitor's browser with a PUBLIC key and sends it to your
   Cloudflare worker's inbox. Only the matching PRIVATE key, which lives in Round Book (in the settings, so it travels to your
   other devices through live sync), can read it. The worker only ever holds scrambled data, for up to 45 days if nobody
   collects it.

   The app collects the inbox when it is opened, when the Enquiries tab is shown, when it comes back to the front, and every
   5 minutes while it is open and on screen. Nothing happens while it is closed. Collected enquiries are decrypted here and
   kept on this device (localStorage) so the list is there offline; an enquiry stays in the inbox, and so on every device,
   until it is dealt with: made into a customer or a quote, or removed. Then it is deleted from the inbox for good.

   The scheme (the website form does the same, see the enquiry form's script in the website's index.html):
     key pair      ECDH P-256, made here; the public half (65 bytes, base64) goes on the website
     per enquiry   the browser makes a one-off ECDH key, agrees a secret with the public key, and turns it into an AES-256-GCM
                   key with SHA-256(secret + its own public key + your public key + label). Sent: its public key, the iv,
                   the ciphertext. Nothing in what is sent can be read without your private key.
   NOTIFICATIONS: a device that has turned them on (the bell section in the Enquiries ⚙︎ screen, or on Message your other devices)
   registers its browser's push address with the worker, both for the enquiry inbox and for the live sync room (08e-messages.js).
   When a website enquiry arrives the worker sends an EMPTY push, and sw.js shows a generic "New website enquiry" alert; for a
   message between your own devices it sends a tiny ENCRYPTED push saying only {"t":"msg"}. So it works with the app closed and
   nothing about the enquiry or the message goes through the push service.
   It is per device (not carried by live sync) and the app renews its registration about once a day.
   The same inbox carries a WEBSITE OFFER: a line of text and an end date that this app publishes to the worker and the website
   shows as a banner (see openWebsiteOffer, opened from the Marketing tab). It is public by design (every visitor sees it), so it is not encrypted and must
   never hold anything private.

   The same inbox also carries RECENT WORK PHOTOS (a public gallery with a caption per photo, see the section of that name below).

   An enquiry can also be added by hand (the + button on the tab: a phone call, a word-of-mouth tip). It is encrypted with the same
   public key and posted to the same inbox, with the inbox token so the bot check and visitor limits don't apply, so it behaves exactly
   like one from the website: it is on all your devices and is dealt with the same way.
   Everything that comes out of an enquiry is treated as untrusted text (anyone can send one): it is cleaned, cut to length,
   and always escaped before it is shown.
   ===================================================================== */
const ENQ_LABEL = 'round-book-enquiry-v1';
const ENQ_CACHE_KEY = 'roundBookEnquiries';
const ENQ_DELETING_KEY = 'roundBookEnquiriesDeleting';
const ENQ_MIN_GAP_MS = 20 * 1000;
const ENQ_POLL_MS = 5 * 60 * 1000;
const ENQ_SERVICES = ['Window cleaning', 'Gutter cleaning', 'Fascia & soffit cleaning'];
// What the website's form can say about the property (anything else is dropped when an enquiry is read).
const ENQ_PROPERTY_TYPES = ['Detached', 'Semi-detached', 'Terraced', 'Bungalow', 'Flat', 'Business', 'Other'];
const ENQ_BEDROOMS = ['Studio', '1', '2', '3', '4', '5', '6+'];
const ENQ_AREAS = ['South Tyneside', 'South Shields', 'Jarrow', 'Hebburn', 'Cleadon', 'Boldon', 'Washington', 'Newcastle', 'Sunderland', 'Seaham', 'Murton', 'East Durham'];
const ENQ_SOURCES = ['Phone call', 'Text message', 'Word of mouth', 'Facebook', 'Leaflet', 'Knocked on door'];
const enq = { items: [], at: 0, busy: false, error: '', unreadable: 0, deleting: [], photos: {} };
const ENQ_PHOTO_LABEL = 'round-book-enquiry-photo-v1';

function enqCfg(){
  const c = data && data.settings && data.settings.enquiryInbox;
  return (c && c.inboxId && c.token && c.privateKey && c.publicKey) ? c : null;
}
function enqCount(){ return enqCfg() ? enq.items.length : 0; }

/* ---------- encryption ---------- */
function enqB64(bytes){ let s = ''; new Uint8Array(bytes).forEach(b => { s += String.fromCharCode(b); }); return btoa(s); }
function enqUnb64(str){ const s = atob(str); const out = new Uint8Array(s.length); for(let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
function enqHex(n){ const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); }
async function enqAesKey(bits, epkRaw, pubRaw, usage, labelText){
  const label = new TextEncoder().encode(labelText || ENQ_LABEL);
  const all = new Uint8Array(bits.byteLength + epkRaw.length + pubRaw.length + label.length);
  all.set(new Uint8Array(bits), 0); all.set(epkRaw, bits.byteLength); all.set(pubRaw, bits.byteLength + epkRaw.length); all.set(label, bits.byteLength + epkRaw.length + pubRaw.length);
  const raw = await crypto.subtle.digest('SHA-256', all);
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, usage);
}
// The same scheme as the website form's, using this inbox's own public key.
async function enqEncrypt(obj, pubB64){
  const enc = new TextEncoder(), label = enc.encode(ENQ_LABEL), pubRaw = enqUnb64(pubB64);
  const pub = await crypto.subtle.importKey('raw', pubRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, eph.privateKey, 256);
  const epkRaw = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const key = await enqAesKey(bits, epkRaw, pubRaw, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: label }, key, enc.encode(JSON.stringify(obj)));
  return { app: 'round-book-enquiry', v: 1, epk: enqB64(epkRaw), iv: enqB64(iv), ct: enqB64(ct) };
}
async function enqGenerateKeys(){
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return {
    publicKey: enqB64(await crypto.subtle.exportKey('raw', pair.publicKey)),
    privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey)
  };
}
async function enqDecrypt(envl, cfg){
  const priv = await crypto.subtle.importKey('jwk', cfg.privateKey, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const epkRaw = enqUnb64(envl.epk);
  const pub = await crypto.subtle.importKey('raw', epkRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const key = await enqAesKey(bits, epkRaw, enqUnb64(cfg.publicKey), ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: enqUnb64(envl.iv), additionalData: new TextEncoder().encode(ENQ_LABEL) }, key, enqUnb64(envl.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}
// A photo that came with an enquiry. It was encrypted in the visitor's browser with a key of its own (the same exchange as the text, a
// different label) and tied to its place in the list, so it can't be swapped for another. Only a real JPEG is accepted.
async function enqDecryptPhoto(rec, epkB64, index, cfg){
  const priv = await crypto.subtle.importKey('jwk', cfg.privateKey, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const epkRaw = enqUnb64(epkB64);
  const pub = await crypto.subtle.importKey('raw', epkRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const key = await enqAesKey(bits, epkRaw, enqUnb64(cfg.publicKey), ['decrypt'], ENQ_PHOTO_LABEL);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: enqUnb64(rec.iv), additionalData: new TextEncoder().encode(ENQ_PHOTO_LABEL + ':' + index) }, key, enqUnb64(rec.ct)));
  if(plain.length < 100 || plain[0] !== 0xff || plain[1] !== 0xd8 || plain[2] !== 0xff) throw new Error('not a photo');
  return new Blob([plain], { type: 'image/jpeg' });
}
// How many photos an enquiry has and the key needed to open them: from the inbox itself, never from what the visitor typed.
function enqMeta(x){
  const n = Math.round(Number(x && x.np) || 0);
  const epk = x && typeof x.epk === 'string' && /^[A-Za-z0-9+\/=_-]{80,100}$/.test(x.epk) ? x.epk : '';
  return { np: epk ? Math.min(4, Math.max(0, n)) : 0, epk };
}
// What was in the form, as text of a safe length and the right kinds of thing. Anyone can send an enquiry, so nothing is trusted.
function enqClean(o, id, at){
  const str = (v, n) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
  o = (o && typeof o === 'object') ? o : {};
  const services = (Array.isArray(o.services) ? o.services : []).slice(0, 6).map(s => str(s, 60)).filter(Boolean);
  // The time shown is when the inbox received it (its clock), never anything the sender put in.
  return { id, at: Number(at) || Date.now(), sent: Number(at) || Date.now(),
    name: str(o.name, 100), phone: str(o.phone, 40), email: str(o.email, 120),
    services, area: str(o.area, 60), areaOther: str(o.areaOther, 80), message: str(o.message, 1500), source: str(o.source, 60),
    // The property, from the website form: a postcode (capitals, digits and spaces only), type, bedrooms, and conservatory Yes / No
    postcode: str(o.postcode, 12).toUpperCase().replace(/[^A-Z0-9 ]/g, ''),
    propertyType: ENQ_PROPERTY_TYPES.indexOf(str(o.propertyType, 20)) !== -1 ? str(o.propertyType, 20) : '',
    bedrooms: ENQ_BEDROOMS.indexOf(str(o.bedrooms, 4)) !== -1 ? str(o.bedrooms, 4) : '',
    conservatory: str(o.conservatory, 3) === 'Yes' ? 'Yes' : (str(o.conservatory, 3) === 'No' ? 'No' : ''),
    // The rest of what the website form asks (the same questions as its estimate tool): front windows only, extension, garage door (Yes / No) and how often (4, 8 or 12 weeks)
    frontsOnly: str(o.frontsOnly, 3) === 'Yes' ? 'Yes' : (str(o.frontsOnly, 3) === 'No' ? 'No' : ''),
    extension: str(o.extension, 3) === 'Yes' ? 'Yes' : (str(o.extension, 3) === 'No' ? 'No' : ''),
    garageDoor: str(o.garageDoor, 3) === 'Yes' ? 'Yes' : (str(o.garageDoor, 3) === 'No' ? 'No' : ''),
    frequency: ['4', '8', '12'].indexOf(str(String(o.frequency == null ? '' : o.frequency), 2)) !== -1 ? str(String(o.frequency), 2) : '',
    // Where the visitor came from, added by the website (lead tracking): the page they landed on, a rough source, and an optional ?utm_source tag
    lp: str(o.lp, 60).toLowerCase().replace(/[^a-z0-9-]/g, ''), ref: str(o.ref, 20).toLowerCase().replace(/[^a-z0-9_-]/g, ''), utm: str(o.utm, 30).toLowerCase().replace(/[^a-z0-9_-]/g, '') };
}

/* ---------- where enquiries come from (lead tracking) ----------
   The website adds three short values to each enquiry: lp (the page the visitor landed on, e.g. area-jarrow or service-gutter-cleaning),
   ref (a rough source: google, facebook, direct...) and utm (the tag on a link like ?utm_source=gbp). They are kept in a small log
   (settings.leadLog, which travels with live sync) as each website enquiry is first seen, and updated as it becomes a quote or a customer
   or is removed. The log is what Reports > Lead sources counts, because the inbox itself forgets an enquiry once it has been dealt with.
   A customer's "How did they find you?" (foundVia) is filled in from this for web enquiries, and can be chosen by hand for anyone else. */
const LEAD_LABELS = { gbp: 'Google Business Profile', google: 'Google search', bing: 'Bing', apple: 'Apple Maps', facebook: 'Facebook', instagram: 'Instagram',
  nextdoor: 'Nextdoor', yell: 'Yell', search: 'Another search engine', other: 'Another website', direct: 'Typed the website address',
  flyer: 'Flyer / leaflet', van: 'Van / signage', 'word-of-mouth': 'Word of mouth', referral: 'Referred by a customer', 'saw-working': 'Saw us working' };
const LEAD_VIA_OPTIONS = ['word-of-mouth', 'referral', 'gbp', 'google', 'facebook', 'nextdoor', 'yell', 'bing', 'apple', 'instagram', 'flyer', 'van', 'saw-working', 'direct', 'other'];
const LEAD_PAGE_NAMES = { home: 'Home page', 'service-window-cleaning': 'Window cleaning page', 'service-gutter-cleaning': 'Gutter cleaning page', 'service-fascia-soffit-cleaning': 'Fascia & soffit cleaning page' };
function leadLabel(key){
  if(!key) return 'Not recorded';
  return LEAD_LABELS[key] || (key.charAt(0).toUpperCase() + key.slice(1).replace(/[-_]+/g, ' '));
}
function leadChannelKey(x){ return (x && (x.utm || x.ref)) || ''; } // a tagged link wins over the rough source
function leadPageLabel(lp){
  if(!lp) return 'Not recorded';
  if(LEAD_PAGE_NAMES[lp]) return LEAD_PAGE_NAMES[lp];
  if(lp.indexOf('area-') === 0) return lp.slice(5).split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') + ' area page';
  return lp;
}
function foundViaSelectHtml(current){
  const opts = LEAD_VIA_OPTIONS.slice();
  if(current && opts.indexOf(current) < 0) opts.push(current); // a tag of your own, e.g. from a tagged link
  return `<select id="f_foundVia"><option value="">Not recorded</option>${opts.map(k => `<option value="${escapeAttr(k)}"${k === current ? ' selected' : ''}>${escapeHtml(leadLabel(k))}</option>`).join('')}</select>`;
}
function leadLogList(){
  data.settings = data.settings || {};
  if(!Array.isArray(data.settings.leadLog)) data.settings.leadLog = [];
  return data.settings.leadLog;
}
// Called with the enquiries just collected: logs each website enquiry the first time it is seen.
function leadLogSeen(items){
  const log = leadLogList(), have = new Set(log.map(x => x.id));
  let changed = false;
  (items || []).forEach(e => {
    if((!e.lp && !e.ref && !e.utm) || have.has(e.id)) return; // not from the new-style website form, or already logged
    log.push({ id: e.id, at: e.sent || e.at || Date.now(), lp: e.lp || '', ref: e.ref || '', utm: e.utm || '', status: 'new' });
    have.add(e.id); changed = true;
  });
  if(changed){
    const cutoff = Date.now() - 30 * 30 * 86400000; // keep about 30 months
    data.settings.leadLog = log.filter(x => (x.at || 0) >= cutoff).slice(-800);
    saveData();
  }
}
// status: 'quote' | 'customer' | 'removed'. The caller saves afterwards.
function leadLogMark(id, status, customerId){
  if(!id) return;
  const x = leadLogList().find(y => y.id === id);
  if(!x || (x.status === 'customer' && status !== 'customer')) return;
  x.status = status; x.closedAt = Date.now();
  if(customerId) x.cid = customerId;
}
function enqFoundLine(e){
  if(!e.lp && !e.ref && !e.utm) return '';
  return 'Found you via ' + leadLabel(leadChannelKey(e) || 'direct') + (e.lp ? ' · ' + leadPageLabel(e.lp) : '');
}

/* ---------- the inbox ---------- */
function enqLoadCache(){
  try{ enq.hadCache = localStorage.getItem(ENQ_CACHE_KEY) !== null; }catch(e){}
  try{ const a = JSON.parse(localStorage.getItem(ENQ_CACHE_KEY) || '[]'); if(Array.isArray(a)) enq.items = a.map(x => Object.assign(enqClean(x, String(x.id || ''), x.at), enqMeta(x))).filter(x => x.id); }catch(e){}
  try{ const d = JSON.parse(localStorage.getItem(ENQ_DELETING_KEY) || '[]'); if(Array.isArray(d)) enq.deleting = d.filter(x => typeof x === 'string'); }catch(e){}
}
function enqSaveCache(){
  try{ localStorage.setItem(ENQ_CACHE_KEY, JSON.stringify(enq.items)); localStorage.setItem(ENQ_DELETING_KEY, JSON.stringify(enq.deleting)); }catch(e){}
}
async function enqApi(cfg, method, path, body, asOwner){
  const base = String(cfg.url || LIVE_SYNC_DEFAULT_URL).replace(/\/+$/, '');
  const headers = {};
  if(method !== 'POST' || asOwner) headers['X-Write-Token'] = cfg.token; // a visitor's POST carries no token; the app's own does
  if(body != null) headers['Content-Type'] = 'text/plain';
  const res = await fetch(`${base}/v1/inbox/${cfg.inboxId}${path}`, { method, headers, body: body != null ? body : undefined, cache: 'no-store' });
  let json = null;
  try{ json = JSON.parse(await res.text()); }catch(e){}
  return { ok: res.ok, status: res.status, json };
}
function enqRedraw(){
  if(typeof renderSubTabs === 'function') renderSubTabs();
  enqMarkSalesTab();
  const ov = document.getElementById('overlay');
  if(currentTab === 'enquiries' && !(ov && ov.classList.contains('show') && !(typeof isWideSplitView === 'function' && isWideSplitView()))) render();
}
// A small dot on the Sales tab when something is waiting, so it shows from any screen.
function enqMarkSalesTab(){
  const t = document.querySelector('.tab[data-tab="sales"]');
  if(t) t.classList.toggle('has-badge', enqCount() > 0);
}
async function enquiriesRefresh(opts){
  opts = opts || {};
  const cfg = enqCfg();
  if(!cfg || enq.busy) return;
  if(!opts.force && Date.now() - enq.at < ENQ_MIN_GAP_MS) return;
  if(typeof navigator !== 'undefined' && navigator.onLine === false){ if(opts.force) toast(OFFLINE_MSG); return; }
  enq.busy = true; enq.error = '';
  try{
    // Anything dealt with but not yet deleted from the inbox (we were offline) is deleted first.
    for(const id of enq.deleting.slice()){
      const r = await enqApi(cfg, 'DELETE', '/' + id);
      if(r.ok || r.status === 404) enq.deleting = enq.deleting.filter(x => x !== id);
    }
    const res = await enqApi(cfg, 'GET', '');
    if(res.status === 403){ enq.error = 'The inbox refused this device — it may have been turned off on another device.'; }
    else if(res.status === 404){ enq.error = 'Your Cloudflare worker doesn’t have the enquiry inbox yet — update it with the newest worker.js.'; }
    else if(!res.ok || !res.json || !Array.isArray(res.json.items)){ enq.error = 'Couldn’t check the inbox just now.'; }
    else {
      const out = []; let unreadable = 0;
      for(const it of res.json.items){
        if(!it || !it.id || enq.deleting.includes(it.id)) continue;
        try{ out.push(Object.assign(enqClean(await enqDecrypt(it.env, cfg), it.id, it.at), enqMeta({ np: it.np, epk: it.env && it.env.epk }))); }catch(e){ unreadable++; }
      }
      out.sort((a, b) => (b.sent || b.at) - (a.sent || a.at));
      const before = new Set(enq.items.map(x => x.id));
      const fresh = (enq.at || enq.hadCache) ? out.filter(x => !before.has(x.id)) : [];
      enq.items = out; enq.unreadable = unreadable; enq.at = Date.now();
      leadLogSeen(out);
      if(fresh.length && currentTab !== 'enquiries') toast(fresh.length === 1 ? '📩 New enquiry from ' + (fresh[0].name || 'the website') : '📩 ' + fresh.length + ' new enquiries');
    }
  }catch(e){
    enq.error = 'Couldn’t reach the inbox — check your connection.';
  }
  enq.busy = false;
  enqSaveCache();
  enqRedraw();
}
// Dealt with: gone from the list at once, and deleted from the inbox (retried later if offline).
async function enquiryHandled(id){
  enqForgetPhotos(id);
  enq.items = enq.items.filter(x => x.id !== id);
  if(!enq.deleting.includes(id)) enq.deleting.push(id);
  enqSaveCache();
  enqRedraw();
  const cfg = enqCfg();
  if(!cfg) return;
  try{
    const r = await enqApi(cfg, 'DELETE', '/' + id);
    if(r.ok || r.status === 404){ enq.deleting = enq.deleting.filter(x => x !== id); enqSaveCache(); }
  }catch(e){ /* stays in the list of things to delete next time */ }
}

/* ---------- starting up ---------- */
function enquiriesBoot(){
  enqLoadCache();
  enqMarkSalesTab();
  if(!enqCfg()) return;
  enqPushListen();
  // Opened by tapping a notification while the app was closed: go straight to the enquiries.
  if(/[?&]go=enquiries(?:&|$)/.test(location.search)){
    try{ history.replaceState(null, '', location.pathname + location.hash); }catch(e){}
    setTimeout(() => { setTab('enquiries', true); }, 600);
  }
  setTimeout(() => { enquiriesRefresh({ force: true }); enqPushRenew(); }, 2500);
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible') enquiriesRefresh({}); });
  setInterval(() => { if(document.visibilityState === 'visible') enquiriesRefresh({ force: true }); }, ENQ_POLL_MS);
}
// Set up on this device while the app is open (the settings arrived from another device through live sync, say).
function enquiriesCheckStarted(){
  enqPushStartup();
  if(enqCfg() && !enq.started){ enq.started = true; enquiriesBoot(); }
}
// Once per launch, whether or not website enquiries are set up (message alerts work with live sync alone).
function enqPushStartup(){
  if(enq.pushStarted) return;
  enq.pushStarted = true;
  enqPushListen();
  if(/[?&]go=today(?:&|$)/.test(location.search)){ try{ history.replaceState(null, '', location.pathname + location.hash); }catch(e){} } // opened from a message alert
  setTimeout(() => { enqPushRenew(); }, 5000);
}

/* ---------- notifications ---------- */
const ENQ_PUSH_KEY = 'roundBookEnquiryPush';       // '1' on a device that has asked to be notified
const ENQ_PUSH_AT_KEY = 'roundBookEnquiryPushAt';  // when this device last told the worker it is still listening
function enqPushSupported(){ return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window); }
function enqPushWanted(){ try{ return localStorage.getItem(ENQ_PUSH_KEY) === '1'; }catch(e){ return false; } }
function enqPushOn(){ return enqPushWanted() && enqPushSupported() && Notification.permission === 'granted'; }
// iPhone / iPad only allow notifications for an app that has been added to the Home Screen.
function enqNeedsHomeScreen(){
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (navigator.standalone === true) || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  return ios && !standalone;
}
function enqKeyBytes(b64url){
  const b64 = String(b64url).replace(/-/g, '+').replace(/_/g, '/');
  return enqUnb64(b64 + '='.repeat((4 - b64.length % 4) % 4));
}
function enqSameBytes(buf, bytes){
  if(!buf) return false;
  const a = new Uint8Array(buf);
  if(a.length !== bytes.length) return false;
  for(let i = 0; i < a.length; i++) if(a[i] !== bytes[i]) return false;
  return true;
}
// Where this device has something to be told about: the website enquiry inbox, and the live sync room (messages from your other devices).
async function pushTargets(){
  const out = [];
  const cfg = enqCfg(); if(cfg) out.push({ kind: 'inbox', cfg });
  let live = null; try{ live = await liveMeta(); }catch(e){}
  if(live && live.enabled && live.roomId && live.token) out.push({ kind: 'room', live });
  return out;
}
// Subscribe this device with the browser (one subscription serves every kind of alert) and register it with the worker for
// each place it has something to be told about. Asks for nothing: permission must already be granted.
async function enqPushSubscribe(){
  const targets = await pushTargets();
  if(!targets.length) return { ok: false, why: 'none' };
  let oldWorker = false;
  for(const t of targets){
    let kr = null;
    try{ kr = t.kind === 'inbox' ? await enqApi(t.cfg, 'GET', '/push') : await liveApi(t.live, 'GET', '/push'); }catch(e){}
    if(kr && kr.ok && kr.json && kr.json.key) t.key = kr.json.key; else if(kr && kr.status === 404) oldWorker = true;
  }
  const first = targets.find(t => t.key);
  if(!first) return { ok: false, why: oldWorker ? 'worker' : 'net' };
  const keyBytes = enqKeyBytes(first.key);
  const reg = await navigator.serviceWorker.getRegistration();
  if(!reg) return { ok: false, why: 'sw' };
  let sub = await reg.pushManager.getSubscription();
  if(sub && !enqSameBytes(sub.options && sub.options.applicationServerKey, keyBytes)){ try{ await sub.unsubscribe(); }catch(e){} sub = null; } // made for a different worker
  if(!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes });
  const keys = (sub.toJSON && sub.toJSON().keys) || {};
  const result = {};
  for(const t of targets){
    if(!t.key){ result[t.kind] = oldWorker ? 'worker' : 'net'; continue; }
    if(t.key !== first.key){ result[t.kind] = 'mismatch'; continue; } // a different worker, which this subscription can't serve
    let put = null;
    try{
      put = t.kind === 'inbox'
        ? await enqApi(t.cfg, 'PUT', '/push', JSON.stringify({ endpoint: sub.endpoint }))
        : await liveApi(t.live, 'PUT', '/push/' + syncDeviceId(), JSON.stringify({ endpoint: sub.endpoint, p256dh: keys.p256dh, auth: keys.auth }));
    }catch(e){}
    result[t.kind] = put && put.ok ? 'ok' : put && put.status === 409 ? 'full' : put && put.status === 404 ? 'worker' : 'net';
  }
  const good = Object.keys(result).filter(k => result[k] === 'ok');
  if(!good.length){ const bad = result[Object.keys(result)[0]]; return { ok: false, why: bad === 'mismatch' ? 'net' : bad }; }
  try{ localStorage.setItem(ENQ_PUSH_KEY, '1'); localStorage.setItem(ENQ_PUSH_AT_KEY, String(Date.now())); }catch(e){}
  return { ok: true, reg, result };
}
function enqPushWhat(result){ // "new messages from your other devices and new website enquiries"
  const bits = [];
  if(result.room === 'ok') bits.push('new messages from your other devices');
  if(result.inbox === 'ok') bits.push('new website enquiries');
  return bits.join(' and ');
}
async function enqPushEnable(from){
  const back = () => { if(from === 'msg') openMessageDevice(); else openEnquirySettings(); };
  if(!enqCfg() && !liveActive){ toast('Set up live sync or website enquiries first'); return; }
  if(!enqPushSupported()){ toast(enqNeedsHomeScreen() ? 'Add Round Book to your Home Screen first' : 'This browser can’t show notifications'); return; }
  // The permission question has to be asked straight from the tap, before anything else is waited for.
  let perm;
  try{ perm = await Notification.requestPermission(); }catch(e){ perm = 'denied'; }
  if(perm !== 'granted'){ toast('Notifications are blocked — allow them for Round Book in your device settings'); back(); return; }
  try{
    const r = await enqPushSubscribe();
    if(!r.ok){
      toast(r.why === 'worker' ? 'Your Cloudflare worker needs the newest worker.js for notifications'
        : r.why === 'sw' ? 'Notifications need the installed app — reopen Round Book and try again'
        : r.why === 'full' ? 'Too many devices are set to be notified — turn it off on one you no longer use'
        : r.why === 'none' ? 'Set up live sync or website enquiries first'
        : 'Couldn’t switch notifications on — check your connection and try again');
      back(); return;
    }
    const what = enqPushWhat(r.result);
    try{ await r.reg.showNotification('Round Book', { body: 'Notifications are on. You’ll be told about ' + what + '.', icon: './icon-192.png', tag: 'rb-test' }); }catch(e){}
    toast('Notifications are on for this device');
    if(r.result.room === 'worker' || r.result.inbox === 'worker') setTimeout(() => toast('Message alerts need the newest worker.js on Cloudflare'), 2500);
  }catch(e){
    toast('Couldn’t switch notifications on here');
  }
  back();
}
async function enqPushDisable(from){
  try{ localStorage.removeItem(ENQ_PUSH_KEY); localStorage.removeItem(ENQ_PUSH_AT_KEY); }catch(e){}
  try{
    const reg = enqPushSupported() ? await navigator.serviceWorker.getRegistration() : null;
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if(sub){
      for(const t of await pushTargets()){
        try{
          if(t.kind === 'inbox') await enqApi(t.cfg, 'DELETE', '/push', JSON.stringify({ endpoint: sub.endpoint }));
          else await liveApi(t.live, 'DELETE', '/push/' + syncDeviceId());
        }catch(e){}
      }
      await sub.unsubscribe();
    }
  }catch(e){}
  toast('Notifications are off for this device');
  if(from === 'msg') openMessageDevice(); else openEnquirySettings();
}
// Once a day, quietly tell the worker this device is still listening (and put it back if the browser dropped it).
async function enqPushRenew(){
  if(!enqPushOn()) return;
  let last = 0; try{ last = Number(localStorage.getItem(ENQ_PUSH_AT_KEY)) || 0; }catch(e){}
  if(Date.now() - last < 24 * 3600 * 1000) return;
  try{ await enqPushSubscribe(); }catch(e){}
}
// An alert arriving (or being tapped) while the app is open or in the background tells the page.
function enqPushListen(){
  if(enq.pushListening || !('serviceWorker' in navigator)) return;
  enq.pushListening = true;
  navigator.serviceWorker.addEventListener('message', (e) => {
    const t = e.data && e.data.type;
    if(t === 'rb-enquiry-push') enquiriesRefresh({ force: true });
    else if(t === 'rb-open-enquiries'){ setTab('enquiries', true); enquiriesRefresh({ force: true }); }
    else if(t === 'rb-msg-push' || t === 'rb-open-today'){
      if(t === 'rb-open-today') setTab('today', true);
      // The sender has just stored the message; the mailbox can take up to a minute to show it, so look again shortly.
      if(typeof liveSyncNow === 'function'){ liveSyncNow({ force: true }); setTimeout(() => liveSyncNow({ force: true }), 35000); }
    }
  });
}
// The bell section, on the Enquiries ⚙︎ screen and on the Message your other devices screen.
function enqPushSection(from){
  const bits = [];
  if(liveActive) bits.push('a message arrives from one of your other devices');
  if(enqCfg()) bits.push('a new enquiry arrives from your website');
  const when = bits.join(' or ');
  let text, btn = '';
  if(!enqPushSupported()){
    text = enqNeedsHomeScreen()
      ? 'To get notifications on an iPhone or iPad, add Round Book to your Home Screen (Share, then <b>Add to Home Screen</b>), open it from there, then come back here.'
      : 'This browser can’t show notifications.';
  } else if(Notification.permission === 'denied'){
    text = 'Notifications are blocked for Round Book on this device. Allow them in your device’s settings, then come back here.';
  } else if(!when){
    text = 'Turn on live sync (to be told about messages from your other devices) or website enquiries first.';
  } else if(enqPushOn()){
    text = '<b>Notifications are on for this device.</b> You’ll be told when ' + when + ', even when Round Book is closed.';
    btn = '<button class="btn-open" style="margin-top:10px; width:100%;" onclick="enqPushDisable(\'' + from + '\')">Turn off on this device</button>';
  } else {
    text = 'Get an alert on this device when ' + when + ', even when Round Book is closed. The alert only says there is something new. It never shows what it says or who it is from.';
    btn = '<button class="btn-primary" style="margin-top:10px; width:100%;" onclick="enqPushEnable(\'' + from + '\')">Turn on notifications</button>';
  }
  return `<div style="margin:0 2px 14px; padding:12px; border-radius:12px; background:var(--blue-dim); font-size:0.8125rem; line-height:1.5;"><div style="font-weight:800; margin-bottom:4px;">🔔 Notifications</div>${text}${btn}<div style="font-size:0.6875rem; color:var(--ink-muted); margin-top:8px;">Set up separately on each device.</div></div>`;
}


/* ---------- the tab ---------- */
function enqTime(ms){
  const d = new Date(ms);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if(days <= 0) return 'Today ' + hm;
  if(days === 1) return 'Yesterday ' + hm;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + hm;
}
// "Semi-detached · 3 bedrooms · Conservatory" (or "No conservatory"); empty when the enquiry says nothing about the property.
function enqPropertyText(e){
  const beds = e.bedrooms ? (e.bedrooms === 'Studio' ? 'Studio' : e.bedrooms === '1' ? '1 bedroom' : e.bedrooms + ' bedrooms') : '';
  return [e.propertyType, beds, e.conservatory === 'Yes' ? 'Conservatory' : (e.conservatory === 'No' ? 'No conservatory' : ''),
    e.extension === 'Yes' ? 'Extension' : '', e.garageDoor === 'Yes' ? 'Garage door' : '', e.frontsOnly === 'Yes' ? 'Front windows only' : '',
    e.frequency ? 'Every ' + e.frequency + ' weeks' : ''].filter(Boolean).join(' · ');
}
// What carries into a new customer or quote: the property type (when it is one the app has), the bedrooms, the add-ons they ticked (conservatory, extension, garage door), front windows only and how often.
function enqPropertyPrefill(e){
  const p = { propertyType: PROPERTY_TYPES.indexOf(e.propertyType) !== -1 ? e.propertyType : '', bedrooms: e.bedrooms || '', addOnConservatory: e.conservatory === 'Yes' };
  if(e.frontsOnly === 'Yes') p.frontsOnly = true;
  if(e.extension === 'Yes') p.addOnExtension = true;
  if(e.garageDoor === 'Yes') p.addOnGarageDoor = true;
  if(e.frequency) p.frequencyWeeks = Number(e.frequency);
  return p;
}
function enqAreaText(e){ return e.area === 'Other' ? (e.areaOther ? 'Other: ' + e.areaOther : 'Other area') : e.area; }
function renderEnquiries(main){
  const cfg = enqCfg();
  if(!cfg){
    main.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:flex-end; gap:8px; margin-bottom:8px;">${mainScreenHelpBtn('enquiries', "()=>setTab('enquiries')")}</div>
      <div class="empty">
        <svg viewBox="0 0 24 24" fill="none" stroke="#66798A" stroke-width="1.6"><path d="M4 4h16v12H5.2L4 17.2z"/><path d="M8 9h8M8 12h5"/></svg>
        <b>Enquiries from your website</b>
        <p>Let people send you an enquiry from your website. Each one is encrypted on the visitor’s device and can only be read by your own devices — it arrives here, where you can call or text them, add them as a customer, or turn it into a quote.</p>
        <button class="btn-primary" style="margin-top:14px;" onclick="enquiriesSetUp()">Set up website enquiries</button>
      </div>`;
    return;
  }
  const tools = `<div style="display:flex; align-items:center; justify-content:flex-end; gap:8px; margin-bottom:8px;">
    ${mainScreenHelpBtn('enquiries', "()=>setTab('enquiries')")}
    <button class="btn-open icon-plain" style="width:38px; height:38px; padding:0;" onclick="enquiriesRefresh({force:true})" aria-label="Check for new enquiries">↻</button>
    <button class="btn-open icon-plain" style="width:38px; height:38px; padding:0;" onclick="openEnquirySettings()" aria-label="Website enquiry settings">⚙︎</button>
  </div>`;
  let html = tools;
  if(enq.error) html += `<div style="margin:0 2px 12px; padding:10px 12px; border-radius:12px; background:var(--amber-dim); font-size:0.8125rem; font-weight:700;">${escapeHtml(enq.error)}</div>`;
  if(enq.unreadable) html += `<div style="margin:0 2px 12px; padding:10px 12px; border-radius:12px; background:var(--amber-dim); font-size:0.8125rem; font-weight:700;">${enq.unreadable === 1 ? '1 enquiry' : enq.unreadable + ' enquiries'} could not be read, as ${enq.unreadable === 1 ? 'it was' : 'they were'} not made with this inbox’s key.</div>`;
  if(!enq.items.length){
    html += `<div class="empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="#66798A" stroke-width="1.6"><path d="M4 4h16v12H5.2L4 17.2z"/><path d="M8 9h8M8 12h5"/></svg>
      <b>No enquiries waiting</b>
      <p>${enq.at ? 'Checked ' + enqTime(enq.at).toLowerCase() + '.' : 'Not checked yet.'} New ones from your website’s form appear here when the app is open.</p>
    </div>`;
    main.innerHTML = html;
    return;
  }
  html += `<div class="section-label">${enq.items.length} enquir${enq.items.length === 1 ? 'y' : 'ies'} <span style="text-transform:none; letter-spacing:0; font-weight:600; color:var(--ink-muted);">· newest first${enq.at ? ' · checked ' + enqTime(enq.at).toLowerCase() : ''}</span></div>`;
  html += enq.items.map(enquiryCardHtml).join('');
  main.innerHTML = html;
}
function enquiryCardHtml(e){
  const contact = [e.phone, e.email].filter(Boolean).map(escapeHtml).join(' · ');
  const what = [e.services.join(', '), enqAreaText(e)].filter(Boolean).map(escapeHtml).join(' — ');
  const where = [e.postcode, enqPropertyText(e)].filter(Boolean).map(escapeHtml).join(' · ');
  return `<div class="cust-card" data-id="${escapeAttr(e.id)}">
      <div class="cust-top" onclick="openEnquiry('${escapeAttr(e.id)}')">
        <div style="min-width:0;">
          <div class="cust-addr" style="font-size:1rem; font-weight:800; color:var(--ink);">${escapeHtml(e.name || 'No name given')}</div>
          ${contact ? `<div class="cust-name" style="font-size:0.8125rem; font-weight:600; color:var(--ink-muted); margin-top:2px;">${contact}</div>` : ''}
          ${what ? `<div style="font-size:0.8125rem; margin-top:4px; font-weight:700;">${what}</div>` : ''}
          ${where ? `<div style="font-size:0.8125rem; margin-top:2px; color:var(--ink-muted);">${where}</div>` : ''}
          ${e.source ? `<div style="font-size:0.75rem; margin-top:2px; color:var(--ink-muted);">Via ${escapeHtml(e.source)}</div>` : ''}
          ${enqFoundLine(e) ? `<div style="font-size:0.75rem; margin-top:2px; color:var(--ink-muted);">${escapeHtml(enqFoundLine(e))}</div>` : ''}
          ${e.np ? `<div style="font-size:0.75rem; margin-top:4px; font-weight:700; color:var(--blue-deep);">📷 ${e.np} photo${e.np === 1 ? '' : 's'}</div>` : ''}
          ${e.message ? `<div style="font-size:0.8125rem; margin-top:4px; color:var(--ink-muted); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${escapeHtml(e.message)}</div>` : ''}
          <div style="font-size:0.75rem; color:var(--ink-muted); margin-top:4px;">${escapeHtml(enqTime(e.sent || e.at))}</div>
        </div>
      </div>
    </div>`;
}

/* ---------- one enquiry ---------- */
function enqTelHref(p){ const n = String(p || '').replace(/[^\d+]/g, ''); return n.length >= 6 ? n : ''; }
function enqMailHref(m){ return /^[^\s@<>"'&]+@[^\s@<>"'&]+\.[^\s@<>"'&]+$/.test(m || '') ? m : ''; }
function enqNotes(e){
  const lines = [];
  const what = [e.services.join(', '), enqAreaText(e)].filter(Boolean).join(' — ');
  if(what) lines.push(what);
  const where = [e.postcode ? 'Postcode ' + e.postcode : '', enqPropertyText(e)].filter(Boolean).join(' · ');
  if(where) lines.push(where);
  if(e.message) lines.push(e.message);
  return lines.join('\n');
}
function openEnquiry(id){
  const e = enq.items.find(x => x.id === id);
  if(!e) return;
  const tel = enqTelHref(e.phone), mail = enqMailHref(e.email);
  const btn = 'display:flex; align-items:center; justify-content:center; gap:6px; flex:1; min-width:0; padding:12px 8px; border-radius:12px; background:var(--blue-dim); color:var(--blue-deep); font-weight:800; font-size:0.875rem; text-decoration:none;';
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">${escapeHtml(e.name || 'Enquiry')}</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <div style="font-size:0.75rem; color:var(--ink-muted); margin:0 2px 12px;">Sent ${escapeHtml(enqTime(e.sent || e.at))}</div>
    <div style="display:flex; gap:8px; margin-bottom:14px;">
      ${tel ? `<a href="tel:${escapeAttr(tel)}" style="${btn}">📞 Call</a><a href="sms:${escapeAttr(tel)}" style="${btn}">💬 Text</a>` : ''}
      ${mail ? `<a href="mailto:${escapeAttr(mail)}?subject=${encodeURIComponent('Your enquiry – Crystal Clean Services')}" style="${btn}">✉️ Email</a>` : ''}
    </div>
    ${e.phone ? `<label style="margin-top:0;">Phone</label><div style="margin:0 2px 10px; font-weight:700;">${escapeHtml(e.phone)}</div>` : ''}
    ${e.email ? `<label>Email</label><div style="margin:0 2px 10px; font-weight:700; word-break:break-all;">${escapeHtml(e.email)}</div>` : ''}
    <label>Interested in</label>
    <div style="margin:0 2px 10px; font-weight:700;">${e.services.length ? escapeHtml(e.services.join(', ')) : 'Not said'}</div>
    ${(enqAreaText(e) || !e.postcode) ? `<label>Area</label><div style="margin:0 2px 10px; font-weight:700;">${escapeHtml(enqAreaText(e) || 'Not said')}</div>` : ''}
    ${e.postcode ? `<label>Postcode</label><div style="margin:0 2px 10px; font-weight:700;">${escapeHtml(e.postcode)}</div>` : ''}
    ${enqPropertyText(e) ? `<label>Property</label><div style="margin:0 2px 10px; font-weight:700;">${escapeHtml(enqPropertyText(e))}</div>` : ''}
    ${e.source ? `<label>How they got in touch</label><div style="margin:0 2px 10px; font-weight:700;">${escapeHtml(e.source)}</div>` : ''}
    ${enqFoundLine(e) ? `<label>Where they came from</label><div style="margin:0 2px 10px; font-weight:700;">${escapeHtml(enqFoundLine(e).replace('Found you via ', ''))}</div>` : ''}
    ${e.message ? `<label>Message</label><div style="margin:0 2px 14px; white-space:pre-wrap; line-height:1.5;">${escapeHtml(e.message)}</div>` : ''}
    ${e.np ? `<label>Photos (${e.np})</label><div id="enqPhotos" style="display:flex; flex-wrap:wrap; gap:8px; margin:0 2px 14px;"><span style="color:var(--ink-muted); font-size:0.8125rem;">Getting the photos…</span></div>` : ''}
    <div class="form-actions" style="display:flex; flex-direction:column; gap:8px;">
      <button class="btn-primary" onclick="enquiryToCustomer('${escapeAttr(e.id)}')">Add as customer</button>
      <button class="btn-primary" style="background:var(--blue-dim); color:var(--blue-deep);" onclick="enquiryToQuote('${escapeAttr(e.id)}')">Make a quote</button>
    </div>
    <button class="btn-danger-text" onclick="enquiryRemove('${escapeAttr(e.id)}')">Remove enquiry</button>
  `);
  if(e.np) enqShowPhotos(e.id);
}
async function enquiryToCustomer(id){
  const e = enq.items.find(x => x.id === id);
  if(!e) return;
  if(!(await enqNeedPhotos(id))) return;
  openCustomerForm(null, Object.assign(enqPropertyPrefill(e), { photoCount: e.np || 0, name: e.name, phone: e.phone, email: e.email, notes: (e.source ? 'Enquiry via ' + e.source : 'Website enquiry') + ': ' + enqNotes(e).replace(/\n/g, ' — '), enquiryId: e.id, foundVia: leadChannelKey(e) }));
}
async function enquiryToQuote(id){
  const e = enq.items.find(x => x.id === id);
  if(!e) return;
  if(!(await enqNeedPhotos(id))) return;
  openQuoteForm(null, Object.assign(enqPropertyPrefill(e), { photoCount: e.np || 0, name: e.name, phone: e.phone, email: e.email, notes: enqNotes(e), enquiryId: e.id, foundVia: leadChannelKey(e) }), () => setTab('enquiries'));
}
function enquiryRemove(id){
  appConfirm('Remove this enquiry? It is deleted from the inbox, so it disappears on all your devices. This can’t be undone.', {
    title: 'Remove enquiry', confirmLabel: 'Remove', danger: true,
    onConfirm: () => { closeSheet(); leadLogMark(id, 'removed'); enquiryHandled(id); saveData(); toast('Enquiry removed'); }
  });
}

/* ---------- photos that came with an enquiry ----------
   The visitor can add up to 4 photos. They stay in the inbox (encrypted) until the enquiry is dealt with: opening the enquiry fetches and
   opens them here, and "Add as customer" / "Make a quote" copy them onto the customer or the quote before the inbox is cleared. */
function enqForgetPhotos(id){
  const ph = enq.photos[id];
  if(ph && ph.urls) ph.urls.forEach(u => { try{ URL.revokeObjectURL(u); }catch(e){} });
  delete enq.photos[id];
}
// The decoded photos of one enquiry, fetched once and kept in memory while the app is open (never written anywhere else).
function enqEnsurePhotos(id){
  const e = enq.items.find(x => x.id === id);
  if(!e || !e.np) return Promise.resolve([]);
  const have = enq.photos[id];
  if(have && have.blobs && have.blobs.length === e.np) return Promise.resolve(have.blobs);
  if(have && have.pending) return have.pending;
  const cfg = enqCfg();
  if(!cfg) return Promise.reject(new Error('not set up'));
  const pending = (async () => {
    const blobs = [];
    for(let n = 0; n < e.np; n++){
      const r = await enqApi(cfg, 'GET', '/photo/' + encodeURIComponent(id) + '/' + n);
      if(!r.ok || !r.json || typeof r.json.iv !== 'string' || typeof r.json.ct !== 'string') throw new Error('photo ' + n);
      blobs.push(await enqDecryptPhoto(r.json, e.epk, n, cfg));
    }
    enq.photos[id] = { blobs, urls: blobs.map(b => URL.createObjectURL(b)) };
    return blobs;
  })();
  enq.photos[id] = { pending };
  pending.catch(() => { if(enq.photos[id] && enq.photos[id].pending === pending) delete enq.photos[id]; });
  return pending;
}
async function enqNeedPhotos(id){
  const e = enq.items.find(x => x.id === id);
  if(!e || !e.np) return true;
  try{ await enqEnsurePhotos(id); return true; }
  catch(err){ toast('Couldn’t get the photos just now — check your connection and try again'); return false; }
}
async function enqShowPhotos(id){
  try{
    await enqEnsurePhotos(id);
    const box = document.getElementById('enqPhotos'); if(!box) return; // the sheet has been closed or changed
    const ph = enq.photos[id]; if(!ph || !ph.urls) return;
    box.innerHTML = ph.urls.map((u, i) => `<img src="${escapeAttr(u)}" alt="Photo ${i + 1}" onclick="openEnqPhoto('${escapeAttr(id)}', ${i})" style="width:92px; height:92px; object-fit:cover; border-radius:12px; border:1px solid var(--line); cursor:pointer;">`).join('');
  }catch(err){
    const box = document.getElementById('enqPhotos'); if(!box) return;
    box.innerHTML = `<span style="color:var(--amber); font-size:0.8125rem; font-weight:700;">Couldn’t get the photos just now.</span> <button type="button" style="background:none; border:none; color:var(--accent); font-weight:700; padding:4px;" onclick="document.getElementById('enqPhotos').textContent='Getting the photos…'; enqShowPhotos('${escapeAttr(id)}')">Try again</button>`;
  }
}
function openEnqPhoto(id, i){
  const ph = enq.photos[id];
  if(ph && ph.urls) openPhotoLightbox(ph.urls, i, () => openEnquiry(id));
}
// Copies the photos of an enquiry onto a customer, quote or job, into the photo store. Resolves when they are safely saved, and rejects if they
// could not be, so the caller keeps the enquiry in the inbox instead of clearing it.
async function enquiryTakePhotos(id, target){
  const ph = enq.photos[id];
  const blobs = ph && ph.blobs ? ph.blobs.slice() : [];
  const e = enq.items.find(x => x.id === id);
  if(e && e.np && blobs.length !== e.np) throw new Error('photos not loaded');
  if(!blobs.length || !target) return 0;
  target.photos = target.photos || [];
  const date = todayISO(), added = [];
  for(const b of blobs){
    const pid = uid();
    if(photoStorageAvailable){ await idbSavePhoto(pid, b); cachePhotoBlob(pid, b); added.push({ id: pid, date }); }
    else added.push({ id: pid, dataUrl: await blobToDataURL(b), date });
  }
  target.photos.push(...added);
  await saveData();
  return added.length;
}
// A plain full-size viewer for a short list of pictures (an enquiry's photos, a quote's photos). Closing it goes back where it came from.
const lightbox = { urls: [], i: 0, back: null };
function openPhotoLightbox(urls, index, back){
  lightbox.urls = (urls || []).filter(Boolean); lightbox.back = back || null;
  lightbox.i = Math.max(0, Math.min(Number(index) || 0, lightbox.urls.length - 1));
  renderPhotoLightbox();
}
function renderPhotoLightbox(){
  const n = lightbox.urls.length; if(!n) return;
  const nav = 'flex:1; padding:12px 8px; border-radius:12px; border:none; background:var(--blue-dim); color:var(--blue-deep); font-weight:800; font-size:0.875rem;';
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Photo ${lightbox.i + 1} of ${n}</h2>
      <button class="sheet-close" onclick="closePhotoLightbox()" aria-label="Close">✕</button>
    </div>
    <img src="${escapeAttr(lightbox.urls[lightbox.i])}" alt="" style="width:100%; max-height:68vh; object-fit:contain; border-radius:12px; background:var(--line); display:block;">
    ${n > 1 ? `<div style="display:flex; gap:8px; margin-top:12px;"><button type="button" style="${nav}" onclick="stepPhotoLightbox(-1)">◀ Previous</button><button type="button" style="${nav}" onclick="stepPhotoLightbox(1)">Next ▶</button></div>` : ''}
  `);
}
function stepPhotoLightbox(d){
  const n = lightbox.urls.length; if(!n) return;
  lightbox.i = (lightbox.i + d + n) % n;
  renderPhotoLightbox();
}
function closePhotoLightbox(){
  const b = lightbox.back; lightbox.back = null;
  if(b) b(); else closeSheet();
}

/* ---------- the website offer banner ---------- */
function enqEndsText(until){
  if(!until) return '';
  const d = new Date(until + 'T12:00:00');
  return isNaN(d) ? '' : 'Ends ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
}
async function openWebsiteOffer(){
  const cfg = enqCfg();
  if(!cfg){ toast('Set up website enquiries first (Sales → Enquiries)'); return; }
  let current = null, problem = '';
  openSheet(`<div class="sheet-head"><h2 style="flex:1;">Website offer</h2><button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button></div><p style="color:var(--ink-muted); margin:0 2px;">Checking what is on the website…</p>`);
  try{
    const r = await enqApi(cfg, 'GET', '/notice');
    if(r.status === 404) problem = 'Your Cloudflare worker needs the newest worker.js before offers can be shown on the website.';
    else if(r.ok && r.json) current = r.json.notice || null;
    else problem = 'Couldn’t check the website just now.';
  }catch(e){ problem = navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t reach the website’s service just now.'; }
  const today = todayISO();
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Website offer</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="font-size:0.75rem; color:var(--ink-muted); margin:0 2px 12px; line-height:1.5;">A banner across the top of your website, ahead of everything else. Everyone who visits can read it, so keep to the offer itself, nothing private. It goes by itself after the last day, and can take a minute or two to appear or disappear.</p>
    ${problem ? `<div style="margin:0 2px 12px; padding:10px 12px; border-radius:12px; background:var(--amber-dim); font-size:0.8125rem; font-weight:700;">${escapeHtml(problem)}</div>` : ''}
    <div style="margin:0 2px 14px; font-size:0.8125rem; font-weight:700;">${current ? `On the website now: “${escapeHtml(current.text)}”${current.until ? ' · ' + escapeHtml(enqEndsText(current.until).toLowerCase()) : ''}` : (problem ? '' : 'No offer is showing on the website.')}</div>
    <label style="margin-top:0;">Offer wording</label>
    <textarea id="offerText" rows="3" maxlength="200" oninput="offerPreview()" placeholder="e.g. 10% off gutter cleaning when you book before 30 April">${escapeHtml(current ? current.text : '')}</textarea>
    <label>Last day <span style="font-weight:500; color:var(--ink-muted);">(optional)</span></label>
    <input type="date" id="offerUntil" min="${escapeAttr(today)}" value="${escapeAttr(current ? current.until : '')}" oninput="offerPreview()">
    <p style="font-size:0.75rem; color:var(--ink-muted); margin:4px 2px 12px;">Leave it empty to keep the offer up until you take it down.</p>
    <label>How it will look</label>
    <div style="background:linear-gradient(90deg,#0b2a5b,#0a4a9e); color:#fff; border-radius:12px; padding:12px; text-align:center; margin:0 0 14px;">
      <span style="background:#e0161c; color:#fff; font-weight:800; font-size:0.6875rem; letter-spacing:0.08em; text-transform:uppercase; padding:3px 10px; border-radius:999px;">Special offer</span>
      <div id="offerPrev" style="font-weight:800; font-size:1rem; margin-top:8px; line-height:1.3;"></div>
      <div id="offerPrevUntil" style="font-size:0.8125rem; opacity:0.9; margin-top:2px;"></div>
    </div>
    <div class="form-actions" style="display:flex; flex-direction:column; gap:8px;">
      <button class="btn-primary" id="offerPublish" onclick="publishOffer()">Publish offer</button>
    </div>
    ${current ? '<button class="btn-danger-text" onclick="takeDownOffer()">Take the offer down</button>' : ''}
  `);
  offerPreview();
}
function offerPreview(){
  const t = (document.getElementById('offerText') || {}).value || '';
  const u = (document.getElementById('offerUntil') || {}).value || '';
  const p = document.getElementById('offerPrev'), pu = document.getElementById('offerPrevUntil');
  if(p) p.textContent = t.trim() || 'Your offer wording appears here';
  if(pu) pu.textContent = enqEndsText(u);
}
async function publishOffer(){
  const cfg = enqCfg(); if(!cfg) return;
  const text = ((document.getElementById('offerText') || {}).value || '').replace(/\s+/g, ' ').trim();
  const until = (document.getElementById('offerUntil') || {}).value || '';
  if(text.length < 3){ toast('Write the offer first'); return; }
  if(until && until < todayISO()){ toast('The last day can’t be in the past'); return; }
  const btn = document.getElementById('offerPublish');
  if(btn){ btn.disabled = true; btn.textContent = 'Publishing…'; }
  const again = () => { if(btn){ btn.disabled = false; btn.textContent = 'Publish offer'; } };
  try{
    const r = await enqApi(cfg, 'PUT', '/notice', JSON.stringify({ text, until }));
    if(r.ok){ closeSheet(); toast('Offer published — it shows on the website within a minute or two'); return; }
    if(r.status === 404) toast('Your Cloudflare worker needs the newest worker.js first');
    else if(r.status === 403) toast('The website’s service refused this device');
    else if(r.status === 400) toast('That wording or date isn’t accepted — keep it under 200 characters');
    else toast('Couldn’t publish just now — try again');
  }catch(e){
    toast(navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t publish just now — try again');
  }
  again();
}
function takeDownOffer(){
  appConfirm('Take the offer down from your website?', {
    title: 'Take the offer down', confirmLabel: 'Take down', danger: true,
    onConfirm: async () => {
      const cfg = enqCfg(); if(!cfg) return;
      try{
        const r = await enqApi(cfg, 'DELETE', '/notice');
        if(r.ok){ closeSheet(); toast('Offer taken down — it can take a minute or two to disappear'); }
        else toast('Couldn’t take it down just now — try again');
      }catch(e){ toast(navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t take it down just now'); }
    }
  });
}

/* ---------- recent work photos on the website ----------
   Photos with a caption each, shown in a "Recent work" section of the website. Like the offer banner they are PUBLIC by design
   (every visitor sees them), so they are not encrypted and must never hold anything private. Each photo is redrawn smaller as a
   JPEG here first: that keeps it quick to load, and redrawing drops everything hidden in the original file (where it was taken,
   the phone model). The worker keeps the newest 24 (adding one more removes the oldest). A photo comes either from the phone's
   camera or library (Marketing > Website photos) or from a customer's photos (Put on my website… in the photo menu). */
const WORK_CAPTION_MAX = 120;
const WORK_BYTES_MAX = 420 * 1024;
const WORK_ID_RE = /^[a-f0-9]{16}$/;
const work = { items: [], draft: null };

function workCleanCaption(t){ return String(t || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, WORK_CAPTION_MAX); }
function workPhotoUrl(cfg, id){
  id = String(id || '');
  return WORK_ID_RE.test(id) ? `${String(cfg.url || LIVE_SYNC_DEFAULT_URL).replace(/\/+$/, '')}/v1/inbox/${cfg.inboxId}/work/${id}` : '';
}
function workAddPath(caption, w, h){ return `/work?c=${encodeURIComponent(workCleanCaption(caption))}&w=${Math.round(w)}&h=${Math.round(h)}`; }

// Redraw the photo smaller as a JPEG (a long side of 1280 pixels, smaller still if the file would be over about 400 KB).
async function workPrepare(source){
  const url = URL.createObjectURL(source);
  try{
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image')); i.src = url; });
    if(!img.naturalWidth || !img.naturalHeight) throw new Error('image');
    for(const [maxDim, q] of [[1280, 0.82], [1100, 0.76], [960, 0.7], [800, 0.65]]){
      const k = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', q));
      if(blob && blob.type === 'image/jpeg' && blob.size <= WORK_BYTES_MAX) return { blob, w, h };
    }
  } finally { URL.revokeObjectURL(url); }
  throw new Error('too big');
}
function workDropDraft(){
  if(work.draft && work.draft.url){ try{ URL.revokeObjectURL(work.draft.url); }catch(e){} }
  work.draft = null;
}
const workHead = title => `<div class="sheet-head"><h2 style="flex:1; min-width:0;">${title}</h2><button class="sheet-close" onclick="workDropDraft(); closeSheet()" aria-label="Close">✕</button></div>`;

async function openWebsitePhotos(){
  const cfg = enqCfg();
  if(!cfg){ toast('Set up website enquiries first (Sales → Enquiries)'); return; }
  workDropDraft();
  openSheet(workHead('Website photos') + `<p style="color:var(--ink-muted); margin:0 2px;">Checking what is on the website…</p>`);
  let problem = ''; work.items = [];
  try{
    const r = await enqApi(cfg, 'GET', '/work');
    if(r.status === 404) problem = 'Your Cloudflare worker needs the newest worker.js before photos can be shown on the website.';
    else if(r.ok && r.json && Array.isArray(r.json.items)) work.items = r.json.items.filter(x => x && WORK_ID_RE.test(String(x.id)));
    else problem = 'Couldn’t check the website just now.';
  }catch(e){ problem = navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t reach the website’s service just now.'; }
  renderWebsitePhotos(problem);
}
function renderWebsitePhotos(problem){
  const cfg = enqCfg(); if(!cfg) return;
  const rows = work.items.map(it => `
    <div style="display:flex; gap:10px; align-items:flex-start; margin:0 2px 14px;">
      <img src="${escapeAttr(workPhotoUrl(cfg, it.id))}" alt="" width="72" height="72" loading="lazy" style="width:72px; height:72px; object-fit:cover; border-radius:10px; border:1px solid var(--line); flex-shrink:0;">
      <div style="flex:1; min-width:0;">
        <input type="text" id="workCap_${escapeAttr(it.id)}" maxlength="${WORK_CAPTION_MAX}" value="${escapeAttr(it.caption || '')}" placeholder="Add a caption" style="margin:0;">
        <div style="display:flex; gap:18px; margin-top:6px; font-size:0.8125rem; font-weight:700;">
          <button type="button" style="background:none; border:none; padding:4px 0; color:var(--accent); font-weight:700;" onclick="saveWorkCaption('${escapeAttr(it.id)}')">Save caption</button>
          <button type="button" style="background:none; border:none; padding:4px 0; color:var(--red); font-weight:700;" onclick="removeWorkPhoto('${escapeAttr(it.id)}')">Remove</button>
        </div>
      </div>
    </div>`).join('');
  openSheet(workHead('Website photos') + `
    <p style="font-size:0.75rem; color:var(--ink-muted); margin:0 2px 12px; line-height:1.5;">Photos of your recent work, shown with their captions in a “Recent work” section of your website. The newest 24 are kept, so adding one more removes the oldest. A new photo can take a minute or two to appear.</p>
    ${problem ? `<div style="margin:0 2px 12px; padding:10px 12px; border-radius:12px; background:var(--amber-dim); font-size:0.8125rem; font-weight:700;">${escapeHtml(problem)}</div>` : ''}
    <input type="file" accept="image/*" id="workFile" style="display:none;" onchange="workFileChosen(this)">
    <div class="form-actions" style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">
      <button class="btn-primary" onclick="document.getElementById('workFile').click()"${problem ? ' disabled' : ''}>Add a photo</button>
    </div>
    ${rows || (problem ? '' : '<div style="margin:0 2px 14px; font-size:0.8125rem; font-weight:700;">No photos are on the website yet.</div>')}
    ${work.items.length ? `<p style="font-size:0.75rem; color:var(--ink-muted); margin:0 2px;">${work.items.length} of 24 on the website.</p>` : ''}
  `);
}
async function workFileChosen(input){
  const file = input && input.files && input.files[0];
  if(input) input.value = '';
  if(file) await workBegin(file);
}
// source: a File from the phone, or a Blob of a photo already in Round Book.
async function workBegin(source){
  if(!enqCfg()){ toast('Set up website enquiries first (Sales → Enquiries)'); return; }
  toast('Getting the photo ready…');
  let prepared;
  try{ prepared = await workPrepare(source); }
  catch(e){ toast('Couldn’t use that photo — try another one'); return; }
  workDropDraft();
  work.draft = { blob: prepared.blob, w: prepared.w, h: prepared.h, url: URL.createObjectURL(prepared.blob) };
  renderWorkDraft();
}
function renderWorkDraft(){
  const d = work.draft; if(!d) return;
  openSheet(workHead('New website photo') + `
    <img src="${escapeAttr(d.url)}" alt="" style="width:100%; max-height:46vh; object-fit:contain; border-radius:12px; background:var(--line); display:block; margin:0 0 12px;">
    <label style="margin-top:0;">Caption</label>
    <textarea id="workCaption" rows="2" maxlength="${WORK_CAPTION_MAX}" oninput="workCaptionCount()" placeholder="e.g. Gutters cleared and fascia washed in Boldon"></textarea>
    <div id="workCaptionN" style="font-size:0.75rem; color:var(--ink-muted); margin:2px 2px 10px; text-align:right;">0 / ${WORK_CAPTION_MAX}</div>
    <p style="font-size:0.75rem; color:var(--ink-muted); margin:0 2px 12px; line-height:1.5;">Everyone who visits your website can see this photo and caption. Check it doesn’t show house numbers, number plates or people’s faces, keep the caption to the job (no names or street addresses), and if in doubt ask the customer first. The photo is saved smaller and anything hidden in it, such as where it was taken, is removed.</p>
    <div class="form-actions" style="display:flex; flex-direction:column; gap:8px;">
      <button class="btn-primary" id="workPublish" onclick="publishWorkPhoto()">Publish on website</button>
    </div>
    <button class="btn-danger-text" onclick="workDropDraft(); openWebsitePhotos()" style="color:var(--ink-muted);">Cancel</button>
  `);
}
function workCaptionCount(){
  const el = document.getElementById('workCaption'), n = document.getElementById('workCaptionN');
  if(el && n) n.textContent = el.value.length + ' / ' + WORK_CAPTION_MAX;
}
async function publishWorkPhoto(){
  const cfg = enqCfg(), d = work.draft; if(!cfg || !d) return;
  const caption = workCleanCaption((document.getElementById('workCaption') || {}).value);
  const btn = document.getElementById('workPublish');
  if(btn){ btn.disabled = true; btn.textContent = 'Publishing…'; }
  const again = () => { if(btn){ btn.disabled = false; btn.textContent = 'Publish on website'; } };
  try{
    const r = await enqApi(cfg, 'POST', workAddPath(caption, d.w, d.h), d.blob, true);
    if(r.ok){ workDropDraft(); toast('Photo published — it shows on the website within a minute or two'); openWebsitePhotos(); return; }
    if(r.status === 404) toast('Your Cloudflare worker needs the newest worker.js first');
    else if(r.status === 403) toast('The website’s service refused this device');
    else if(r.status === 413) toast('That photo is too big — try another one');
    else toast('Couldn’t publish just now — try again');
  }catch(e){
    toast(navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t publish just now — try again');
  }
  again();
}
async function saveWorkCaption(id){
  const cfg = enqCfg(); if(!cfg || !WORK_ID_RE.test(String(id))) return;
  const el = document.getElementById('workCap_' + id); if(!el) return;
  try{
    const r = await enqApi(cfg, 'PUT', '/work/' + id, JSON.stringify({ caption: workCleanCaption(el.value) }));
    if(r.ok){ const it = work.items.find(x => x.id === id); if(it) it.caption = workCleanCaption(el.value); toast('Caption saved — it can take a minute or two to change on the website'); }
    else toast(r.status === 404 ? 'That photo is no longer on the website' : 'Couldn’t save just now — try again');
  }catch(e){ toast(navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t save just now — try again'); }
}
function removeWorkPhoto(id){
  if(!WORK_ID_RE.test(String(id))) return;
  appConfirm('Remove this photo from your website? It stays in Round Book if it came from a customer’s photos.', {
    title: 'Remove photo', confirmLabel: 'Remove', danger: true,
    onConfirm: async () => {
      const cfg = enqCfg(); if(!cfg) return;
      try{
        const r = await enqApi(cfg, 'DELETE', '/work/' + id);
        if(r.ok || r.status === 404){ toast('Photo removed — it can take a minute or two to disappear'); openWebsitePhotos(); }
        else toast('Couldn’t remove it just now — try again');
      }catch(e){ toast(navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t remove it just now'); }
    }
  });
}
// From the photo menu on a customer's or job's photo.
async function putPhotoOnWebsite(){
  const entry = photoViewerList[photoViewerIndex]; if(!entry) return;
  if(!enqCfg()){ toast('Set up website enquiries first (Sales → Enquiries)'); return; }
  try{
    const blob = await (await fetch(photoEntrySrc(entry))).blob();
    await workBegin(blob);
  }catch(e){ toast('Couldn’t open that photo'); }
}

/* ---------- adding one by hand ---------- */
function openEnquiryForm(){
  if(!enqCfg()){ enquiriesSetUp(); return; }
  const chk = (id, val) => `<label style="display:flex; align-items:center; gap:8px; margin:6px 2px; font-weight:600;"><input type="checkbox" class="enqSvc" value="${escapeAttr(val)}" style="width:18px; height:18px; margin:0;"> ${escapeHtml(val)}</label>`;
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Add enquiry</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="font-size:0.75rem; color:var(--ink-muted); margin:0 2px 12px; line-height:1.45;">For someone who got in touch another way, such as a phone call or a word of mouth tip. It goes in the list with the website ones, on all your devices.</p>
    <label style="margin-top:0;">Name</label>
    <input type="text" id="enqF_name" maxlength="100" autocomplete="off">
    <label>Phone</label>
    <input type="text" id="enqF_phone" maxlength="40" inputmode="tel" autocomplete="off">
    <label>Email</label>
    <input type="text" id="enqF_email" maxlength="120" inputmode="email" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">
    <label>How did they get in touch? <span style="font-weight:500; color:var(--ink-muted);">(optional)</span></label>
    <input type="text" id="enqF_source" maxlength="60" list="enqSources" placeholder="e.g. Phone call" autocomplete="off">
    <datalist id="enqSources">${ENQ_SOURCES.map(s => `<option value="${escapeAttr(s)}">`).join('')}</datalist>
    <label>Interested in</label>
    ${ENQ_SERVICES.map(s => chk('', s)).join('')}
    <label>Area</label>
    <select id="enqF_area" onchange="document.getElementById('enqF_otherWrap').style.display = this.value === 'Other' ? '' : 'none'">
      <option value="">Not said</option>
      ${ENQ_AREAS.map(a => `<option>${escapeHtml(a)}</option>`).join('')}
      <option value="Other">Somewhere else</option>
    </select>
    <div id="enqF_otherWrap" style="display:none;"><label>Which area?</label><input type="text" id="enqF_other" maxlength="80" autocomplete="off"></div>
    <label>Notes <span style="font-weight:500; color:var(--ink-muted);">(optional)</span></label>
    <textarea id="enqF_message" rows="4" maxlength="1500"></textarea>
    <div class="form-actions" style="margin-top:14px;">
      <button class="btn-primary" id="enqF_save" onclick="saveEnquiryForm()">Add enquiry</button>
    </div>
  `);
}
async function saveEnquiryForm(){
  const cfg = enqCfg(); if(!cfg) return;
  const v = id => (document.getElementById(id) || {}).value || '';
  const name = v('enqF_name').trim(), phone = v('enqF_phone').trim(), email = v('enqF_email').trim();
  if(!name && !phone && !email){ toast('Add a name, phone number or email'); return; }
  const area = v('enqF_area');
  if(area === 'Other' && !v('enqF_other').trim()){ toast('Which area is it?'); return; }
  const payload = { v: 1, name, phone, email,
    services: Array.from(document.querySelectorAll('.enqSvc:checked')).map(x => x.value),
    area, areaOther: area === 'Other' ? v('enqF_other').trim() : '',
    message: v('enqF_message').trim(), source: v('enqF_source').trim() || 'Added by hand' };
  const btn = document.getElementById('enqF_save');
  if(btn){ btn.disabled = true; btn.textContent = 'Adding…'; }
  const again = () => { if(btn){ btn.disabled = false; btn.textContent = 'Add enquiry'; } };
  try{
    const body = await enqEncrypt(payload, cfg.publicKey);
    const r = await enqApi(cfg, 'POST', '', JSON.stringify(body), true);
    if(r.ok){ closeSheet(); toast('Enquiry added'); enquiriesRefresh({ force: true }); return; }
    if(r.status === 403) toast('Your Cloudflare worker needs the newest worker.js before the app can add enquiries by hand');
    else if(r.status === 409) toast('The inbox is full — deal with some enquiries first');
    else toast('Couldn’t add it just now — try again');
  }catch(e){
    toast(navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t add it just now — try again');
  }
  again();
}

/* ---------- setting it up ---------- */
async function enquiriesSetUp(){
  if(!(window.crypto && crypto.subtle)){ toast('This browser can’t do the encryption this needs'); return; }
  if(enqCfg()){ openEnquirySettings(); return; }
  toast('Setting up…');
  try{
    const keys = await enqGenerateKeys();
    const cfg = { url: LIVE_SYNC_DEFAULT_URL, inboxId: enqHex(12), token: enqHex(32), publicKey: keys.publicKey, privateKey: keys.privateKey, createdAt: Date.now() };
    const r = await enqApi(cfg, 'PUT', '');
    if(r.status === 404){ toast('Your Cloudflare worker needs updating first — see the changelog'); return; }
    if(!r.ok){ toast('Couldn’t reach your Cloudflare worker just now'); return; }
    data.settings.enquiryInbox = cfg;
    saveData();
    enq.started = true; enquiriesBoot();
    render();
    openEnquirySettings();
  }catch(e){
    toast(navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t set up website enquiries');
  }
}
function enqWebsiteConfigText(cfg){
  return `// Crystal Clean enquiry form settings, made by Round Book (Enquiries > ⚙︎).
// Safe to publish: the key below is the PUBLIC half. Only your own devices hold the private half.
window.ENQUIRY_CONFIG = {
  endpoint: "${String(cfg.url || LIVE_SYNC_DEFAULT_URL).replace(/\/+$/, '')}",
  inbox: "${cfg.inboxId}",
  publicKey: "${cfg.publicKey}",
  turnstileSiteKey: "" // paste your Cloudflare Turnstile site key between the quotes (see the website's README)
};
`;
}
function openEnquirySettings(){
  const cfg = enqCfg();
  if(!cfg){ enquiriesSetUp(); return; }
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Website enquiries</h2>
      ${helpIconBtn('enquiries', () => openEnquirySettings())}
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <div style="margin:0 2px 14px; padding:12px; border-radius:12px; background:var(--green-dim, var(--blue-dim)); font-size:0.8125rem; line-height:1.5;">
      <b>The inbox is on.</b> ${enq.at ? 'Last checked ' + escapeHtml(enqTime(enq.at).toLowerCase()) + '.' : 'Not checked yet.'}
      Enquiries are encrypted on the visitor’s device; only your devices can read them.
    </div>
    ${enqPushSection('enq')}
    <div class="form-actions" style="display:flex; flex-direction:column; gap:8px;">
      <button class="btn-primary" onclick="closeSheet(); enquiriesRefresh({force:true});">Check the inbox now</button>
    </div>
    <details style="margin:16px 2px 4px;">
      <summary style="cursor:pointer; font-weight:800; font-size:0.875rem;">Website settings <span style="font-weight:600; color:var(--ink-muted);">(only needed if you change your website)</span></summary>
      <p style="font-size:0.75rem; color:var(--ink-muted); margin:10px 0 8px; line-height:1.45;">If you ever move the website or start it again, copy this, open <b>enquiry-config.js</b> in the website’s folder on GitHub, replace everything in it with this, and commit. Add your Turnstile site key where it says.</p>
      <textarea id="enqConfigText" rows="9" readonly style="font-family:ui-monospace, Menlo, monospace; font-size:0.6875rem; line-height:1.4;">${escapeHtml(enqWebsiteConfigText(cfg))}</textarea>
      <button class="btn-primary" style="margin-top:10px;" onclick="enqCopyConfig()">Copy settings for the website</button>
    </details>
    <button class="btn-danger-text" onclick="enquiriesTurnOff()">Turn off website enquiries…</button>
  `);
}
async function enqCopyConfig(){
  const cfg = enqCfg(); if(!cfg) return;
  const text = enqWebsiteConfigText(cfg);
  try{ await navigator.clipboard.writeText(text); toast('Copied — paste it into enquiry-config.js on GitHub'); return; }catch(e){}
  const ta = document.getElementById('enqConfigText');
  if(ta){ ta.focus(); ta.select(); try{ document.execCommand('copy'); toast('Copied'); return; }catch(e){} }
  toast('Select the text and copy it');
}
function enquiriesTurnOff(){
  appConfirm('Turn off website enquiries? The inbox and any enquiries still waiting in it are deleted, and the form on your website will stop working until you set it up again (with new settings). Enquiries you have already added as customers or quotes are not affected.', {
    title: 'Turn off enquiries', confirmLabel: 'Turn off', danger: true,
    onConfirm: async () => {
      const cfg = enqCfg();
      if(cfg){ try{ await enqApi(cfg, 'DELETE', ''); }catch(e){ toast(OFFLINE_MSG); return; } }
      if(!liveActive){ // keep this device's subscription if live sync still uses it for message alerts
        try{ localStorage.removeItem(ENQ_PUSH_KEY); localStorage.removeItem(ENQ_PUSH_AT_KEY); }catch(e){}
        try{ const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); if(sub) await sub.unsubscribe(); }catch(e){}
      }
      delete data.settings.enquiryInbox;
      enq.items = []; enq.deleting = []; enq.error = ''; enq.at = 0; enq.started = false;
      enqSaveCache();
      saveData();
      closeSheet();
      render();
      enqMarkSalesTab();
      toast('Website enquiries turned off');
    }
  });
}

/* ---------- today's text: the banner across the top of Today ---------- */
/* "Examining the Scriptures Daily" from wol.jw.org, read once a day by your Cloudflare worker (it is private to your app, using the same
   token as the rest) and kept on this device for the day. A strip across the top of Today, above the hero, shows the day's theme text;
   tapping it opens the full text and comments, with a link to read it on JW.ORG. The text is © Watch Tower Bible and Tract Society of
   Pennsylvania, so it is shown with credit and a link back, not stored in your data or backups. It needs website enquiries to be set up
   (the worker is the same one) and can be hidden on a device in Settings. If the worker can't fetch it, the strip is just a link to
   the day's page on JW.ORG. */
const DAILY_TEXT_KEY = 'roundBookDailyText';              // '0' = hidden on this device
const DAILY_TEXT_CACHE_KEY = 'roundBookDailyTextCache';   // { date, data } for the day it was read
let dailyTextState = { date: '', status: 'idle', data: null, at: 0 };
function dailyTextOn(){ try{ return localStorage.getItem(DAILY_TEXT_KEY) !== '0'; }catch(e){ return true; } }
function setDailyText(on){
  try{ localStorage.setItem(DAILY_TEXT_KEY, on ? '1' : '0'); }catch(e){}
  if(typeof openSettings === 'function') openSettings();
}
function dailyTextUrl(iso){ const p = String(iso).split('-').map(Number); return `https://wol.jw.org/en/wol/h/r1/lp-e/${p[0]}/${p[1]}/${p[2]}`; }
// What the worker sent, kept to plain text of sensible length; the link only if it really is a wol.jw.org page.
function dailyTextClean(j){
  if(!j || typeof j.theme !== 'string' || !j.theme.trim()) return null;
  const s = (v, n) => String(v == null ? '' : v).slice(0, n);
  return { title: s(j.title, 60), theme: s(j.theme, 400).trim(),
    paras: (Array.isArray(j.paras) ? j.paras : []).slice(0, 8).map(p => s(p, 2500).trim()).filter(Boolean),
    url: /^https:\/\/wol\.jw\.org\/[A-Za-z0-9\/._~%?=&#-]*$/.test(j.url || '') ? String(j.url) : '' };
}
function dailyTextCached(){
  const d = todayISO();
  if(dailyTextState.date === d && dailyTextState.data) return dailyTextState.data;
  try{
    const c = JSON.parse(localStorage.getItem(DAILY_TEXT_CACHE_KEY) || 'null');
    const clean = c && c.date === d ? dailyTextClean(c.data) : null;
    if(clean){ dailyTextState = { date: d, status: 'ok', data: clean, at: Date.now() }; return clean; }
  }catch(e){}
  return null;
}
async function dailyTextFetch(){
  const cfg = enqCfg(), d = todayISO();
  if(!cfg || dailyTextState.status === 'loading') return;
  if(dailyTextState.date === d && dailyTextState.status === 'fail' && Date.now() - dailyTextState.at < 30 * 60 * 1000) return; // try again at most every half hour
  dailyTextState = { date: d, status: 'loading', data: null, at: Date.now() };
  try{
    const r = await enqApi(cfg, 'GET', '/dailytext?date=' + d);
    const clean = r.ok ? dailyTextClean(r.json) : null;
    if(clean){
      dailyTextState = { date: d, status: 'ok', data: clean, at: Date.now() };
      try{ localStorage.setItem(DAILY_TEXT_CACHE_KEY, JSON.stringify({ date: d, data: clean })); }catch(e){}
    } else dailyTextState = { date: d, status: 'fail', data: null, at: Date.now() };
  }catch(e){ dailyTextState = { date: d, status: 'fail', data: null, at: Date.now() }; }
  if(currentTab === 'today' && typeof todayRunOn !== 'undefined' && !todayRunOn) render();
}
// The strip for the top of Today (empty when hidden, not set up, or still being fetched).
function dailyTextBannerHtml(){
  if(!dailyTextOn() || !enqCfg()) return '';
  const box = 'display:flex; align-items:center; gap:10px; width:100%; margin:0 0 10px; padding:10px 12px; border-radius:12px; border:none; background:var(--blue-dim); color:var(--blue-deep); text-align:left; font:inherit; cursor:pointer;';
  const t = dailyTextCached();
  if(!t){
    dailyTextFetch();
    if(dailyTextState.status !== 'fail') return '';
    return `<button type="button" style="${box}" onclick="window.open('${dailyTextUrl(todayISO())}', '_blank', 'noopener')">
      <span style="font-size:1.125rem; line-height:1;">\u{1F4D6}</span>
      <span style="flex:1; min-width:0; font-size:0.875rem; font-weight:800;">Today’s text on JW.ORG</span><span aria-hidden="true" style="opacity:0.6;">\u203A</span></button>`;
  }
  return `<button type="button" style="${box}" onclick="dailyTextOpen()" aria-label="Today’s text: ${escapeAttr(t.theme)}">
    <span style="font-size:1.125rem; line-height:1;">\u{1F4D6}</span>
    <span style="flex:1; min-width:0;"><span style="display:block; font-size:0.6875rem; font-weight:800; letter-spacing:0.04em; text-transform:uppercase; opacity:0.75;">Today’s text</span>
      <span style="display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; font-size:0.875rem; font-weight:700; line-height:1.35;">${escapeHtml(t.theme)}</span></span>
    <span aria-hidden="true" style="opacity:0.6;">\u203A</span></button>`;
}
function dailyTextOpen(){
  const t = dailyTextCached();
  if(!t) return;
  const url = t.url || dailyTextUrl(todayISO());
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Today’s text</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    ${t.title ? `<div style="font-size:0.75rem; font-weight:800; letter-spacing:0.04em; text-transform:uppercase; color:var(--ink-muted); margin:0 2px 6px;">${escapeHtml(t.title)}</div>` : ''}
    <div style="font-size:1.0625rem; font-weight:800; line-height:1.45; margin:0 2px 12px; overflow-wrap:anywhere;">${escapeHtml(t.theme)}</div>
    ${t.paras.map(p => `<p style="font-size:0.9375rem; line-height:1.6; margin:0 2px 10px; overflow-wrap:anywhere;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('')}
    <div style="font-size:0.6875rem; color:var(--ink-muted); line-height:1.5; margin:12px 2px 12px;">Examining the Scriptures Daily, from JW.ORG. © Watch Tower Bible and Tract Society of Pennsylvania.</div>
    <button class="btn-primary" style="width:100%;" onclick="window.open('${url}', '_blank', 'noopener')">Read it on JW.ORG</button>
  `);
}
