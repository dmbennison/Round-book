/* 08e-messages.js -- notes between your two devices.
   Part of Round Book's split JS bundle; loaded after 08d-desktop.js and before 09-boot.js.

   More > Message your other devices sends a short note to ONE chosen device, or to all of them. It rides along with the data
   that live sync already carries (kept in settings.deviceMessages, encrypted like everything else), appears as a card at the
   top of the Today tab on the device it is for, and stays there until it is dismissed with "Got it". Dismissing stamps it as
   read, and that travels back so the sender is told it has been read. Old, finished messages tidy themselves away.
   A device that has turned notifications on is also alerted straight away, even with the app closed: once the message has been
   stored, the sender asks the worker to alert the target device (see the notifications section of 08g-enquiries.js). The alert
   says only that there is a message; the message itself only ever travels encrypted inside live sync.
   A message is {id, text, from (the sending device's id), fromName, to (the device it is for; none = every other device), toName,
   at (time sent), readAt (time dismissed, once it has been)}. */

const MSG_MAX_LEN = 300;
const MSG_READ_KEEP_MS = 3 * 24 * 3600 * 1000;    // a read message is kept this long (so the sender sees it was read), then removed
const MSG_UNREAD_KEEP_MS = 14 * 24 * 3600 * 1000; // an unread one is kept this long
const MSG_SEEN_KEY = 'roundBookMsgSeen';           // this device only: which messages it has already announced with a pop-up

function msgAll(){ return (data.settings && data.settings.deviceMessages) || []; }
function msgIsMine(m){ return m.from === syncDeviceId(); }
function msgForMe(m, me){ return !m.to || m.to === me; } // a message with no target is for every other device
function msgIncoming(){ const me = syncDeviceId(); return msgAll().filter(m => !msgIsMine(m) && msgForMe(m, me) && !m.readAt).sort((a, b) => a.at - b.at); }
let msgTarget = ''; // who the next message goes to: a device's id, or '' for every other device
// The other devices in the live sync room that a message can be sent to, with the names they have given themselves.
async function msgPeers(){
  let live = null; try{ live = await liveMeta(); }catch(e){}
  if(!live || !live.enabled) return [];
  const me = syncDeviceId(), removed = live.removed || {};
  const headOf = id => (liveLastDevs[id] && liveLastDevs[id].updatedAt) || 0;
  const ids = (Object.keys(liveLastDevs).length ? Object.keys(liveLastDevs) : Object.keys(live.peerNames || {}))
    .filter(id => id !== me && !(removed[id] && headOf(id) <= (removed[id].headAt || 0)));
  return ids.sort((a, b) => headOf(b) - headOf(a)).map(id => {
    const known = live.peerNames && live.peerNames[id];
    return { id, name: (known && known.name) || 'Unnamed device …' + String(id).slice(-4) };
  });
}
// Asks the worker to alert the other device(s) that a message is waiting. Quiet if there is no live sync or no newer worker.
async function msgPing(to){
  try{
    const live = await liveMeta(); if(!live || !live.enabled) return;
    await liveApi(live, 'POST', '/ping', JSON.stringify(to ? { to, from: syncDeviceId() } : { from: syncDeviceId() }));
  }catch(e){}
}
function msgSentList(){ return msgAll().filter(msgIsMine).sort((a, b) => b.at - a.at); }
function msgWhen(ms){
  const d = new Date(ms), t = d.toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit' });
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? t : d.toLocaleDateString('en-GB', { weekday:'short', day:'numeric', month:'short' }) + ' ' + t;
}
function msgSnippet(s, n){ s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '\u2026' : s; }

// The cards at the top of Today. pinned = inside the pinned block during a Start run (a long stack scrolls inside itself).
function msgBannerHtml(pinned){
  const list = msgIncoming();
  if(!list.length) return '';
  const cards = list.map(m => `
    <div style="display:flex; align-items:flex-start; gap:10px; margin:0 0 8px; padding:10px 12px; border-radius:12px; background:var(--blue-dim); color:var(--blue-deep);">
      <div style="font-size:1.125rem; line-height:1.2;">\u2709\ufe0f</div>
      <div style="flex:1; min-width:0;">
        <div style="font-size:0.9375rem; font-weight:800; line-height:1.35; overflow-wrap:anywhere;">${escapeHtml(m.text)}</div>
        <div style="font-size:0.6875rem; font-weight:700; opacity:0.75; margin-top:3px;">From ${escapeHtml(m.fromName || 'another of your devices')} \u00b7 ${escapeHtml(msgWhen(m.at))}</div>
      </div>
      <button class="btn-primary" style="flex:none; padding:8px 12px; font-size:0.8125rem;" onclick="msgDismiss('${escapeAttr(m.id)}')">Got it</button>
    </div>`).join('');
  return `<div class="msg-cards" style="margin:0 0 ${pinned ? '0' : '2px'};${pinned ? ' max-height:9.5em; overflow-y:auto;' : ''}">${cards}</div>`;
}

function msgDismiss(id){
  const m = msgAll().find(x => x.id === id);
  if(!m || m.readAt) return;
  m.readAt = Date.now();
  saveData();
  render();
  liveSyncNow(); // tell the sender it has been read without waiting for the next check
}

function msgPrune(){
  const list = (data.settings && data.settings.deviceMessages);
  if(!list || !list.length) return false;
  const now = Date.now();
  const keep = list.filter(m => m.readAt ? now - m.readAt < MSG_READ_KEEP_MS : now - m.at < MSG_UNREAD_KEEP_MS);
  if(keep.length === list.length) return false;
  data.settings.deviceMessages = keep;
  return true;
}

async function msgSend(){
  const box = document.getElementById('msgText');
  const text = ((box && box.value) || '').trim();
  if(!text){ toast('Type a message first'); return; }
  const peers = await msgPeers();
  const target = peers.length === 1 ? peers[0] : peers.find(p => p.id === msgTarget); // with one other device there is no choice to make
  data.settings = data.settings || {};
  const list = data.settings.deviceMessages = data.settings.deviceMessages || [];
  const msg = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: text.slice(0, MSG_MAX_LEN), from: syncDeviceId(), fromName: liveDeviceName(), at: Date.now() };
  if(target){ msg.to = target.id; msg.toName = target.name; }
  list.push(msg);
  msgPrune();
  saveData();
  // Store it first, then alert: the other device looks for the message as soon as it is alerted.
  Promise.resolve(liveSyncNow({ force: true })).then(() => msgPing(target ? target.id : '')).catch(() => {});
  toast(liveActive ? (target ? 'Message sent to ' + target.name : 'Message sent') : 'Saved \u2014 it will reach your other devices when you next sync');
  openMessageDevice();
}
function msgPick(id){ msgTarget = id; }

async function openMessageDevice(){
  const peers = await msgPeers();
  if(msgTarget && !peers.some(p => p.id === msgTarget)) msgTarget = '';
  const sent = msgSentList().slice(0, 5);
  const status = m => m.readAt ? `<span style="color:var(--green); font-weight:800;">\u2713 Read ${escapeHtml(msgWhen(m.readAt))}</span>` : `<span style="color:var(--ink-muted); font-weight:700;">Waiting to be read</span>`;
  const row = (id, label, sub, checked) => `<label style="display:flex; align-items:center; gap:10px; padding:9px 12px; margin-bottom:6px; border-radius:10px; background:var(--bg); cursor:pointer; font-size:0.875rem;">
      <input type="radio" name="msgTo" value="${escapeAttr(id)}" ${checked ? 'checked' : ''} onchange="msgPick(this.value)" style="width:1.1rem; height:1.1rem; flex:none;">
      <span style="flex:1; min-width:0;"><b>${escapeHtml(label)}</b>${sub ? ` <span style="color:var(--ink-muted); font-size:0.75rem;">${escapeHtml(sub)}</span>` : ''}</span></label>`;
  const chooser = peers.length > 1
    ? `<div class="section-label" style="margin:2px 2px 6px;">Send to</div>` + row('', 'All my other devices', '', !msgTarget) + peers.map(p => row(p.id, p.name, '\u2026' + String(p.id).slice(-4), msgTarget === p.id)).join('') + '<div style="height:6px;"></div>'
    : peers.length === 1 ? `<div style="font-size:0.8125rem; margin:0 2px 8px;">Sending to <b>${escapeHtml(peers[0].name)}</b></div>` : '';
  const sentTo = m => m.toName ? 'To ' + m.toName : (peers.length > 1 ? 'To all devices' : '');
  openSheet(`
    <div class="sheet-head">
      <h2>Message your other devices</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">\u2715</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; line-height:1.45; margin:0 0 10px;">Pops up as a card at the top of Today on the device you choose until it is dismissed there, and you'll be told when it has been read.${liveActive ? '' : ' <b>Live sync is off</b>, so it will only be delivered the next time your devices sync.'}</p>
    ${chooser}
    <textarea id="msgText" maxlength="${MSG_MAX_LEN}" rows="3" placeholder="e.g. Mrs Patel wants the gutters done too"></textarea>
    <button class="btn-primary" style="width:100%; margin-top:10px;" onclick="msgSend()">Send</button>
    <div style="height:14px;"></div>
    ${enqPushSection('msg')}
    ${sent.length ? `<div class="section-label" style="margin:6px 2px 8px;">Sent</div>` + sent.map(m => `
      <div style="padding:10px 12px; margin-bottom:6px; border-radius:10px; background:var(--bg); font-size:0.8125rem;">
        <div style="font-weight:700; overflow-wrap:anywhere;">${escapeHtml(msgSnippet(m.text, 90))}</div>
        <div style="margin-top:3px; font-size:0.75rem;">${escapeHtml([sentTo(m), msgWhen(m.at)].filter(Boolean).join(' \u00b7 '))} \u00b7 ${status(m)}</div>
      </div>`).join('') : ''}
  `);
  setTimeout(() => { const b = document.getElementById('msgText'); if(b) b.focus(); }, 60);
}

// After every redraw: announce a new message (once), tell the sender when theirs has been read (once), tidy old ones.
function msgAfterRender(){
  if(!data || !data.settings) return;
  let seen;
  try{ seen = JSON.parse(localStorage.getItem(MSG_SEEN_KEY) || 'null'); }catch(e){ seen = null; }
  seen = seen || { n: [], r: [] };
  let changed = false;
  const fresh = msgIncoming().filter(m => seen.n.indexOf(m.id) < 0);
  if(fresh.length){
    seen.n = seen.n.concat(fresh.map(m => m.id)).slice(-60); changed = true;
    toast(fresh.length === 1 ? '\u2709\ufe0f New message from ' + (fresh[0].fromName || 'another device') : `\u2709\ufe0f ${fresh.length} new messages from your other devices`);
    if(typeof haptic === 'function') haptic([18, 50, 18]);
  }
  const read = msgSentList().filter(m => m.readAt && seen.r.indexOf(m.id) < 0);
  if(read.length){
    seen.r = seen.r.concat(read.map(m => m.id)).slice(-60); changed = true;
    if(!fresh.length) toast('\u2713 Read on another device: ' + msgSnippet(read[0].text, 40));
  }
  if(changed){ try{ localStorage.setItem(MSG_SEEN_KEY, JSON.stringify(seen)); }catch(e){} }
  if(msgPrune()) saveData();
}
