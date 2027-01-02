/* 08-backup-import.js -- Backup/restore/export and importing customers from a spreadsheet.
   Part of Round Book's split JS bundle; loaded in numeric order from index.html. */

/* ---------- first-run onboarding ----------
   Shown once, before anything else, on a genuinely fresh install (no
   customers yet, and this hasn't been dismissed before). Splits straight
   away into two paths: an existing user goes straight to Backup & restore
   to bring their data back; a new user gets a short 2-step setup instead. */
function maybeShowFirstRun(){
  if(data.customers.length > 0) return false;
  if(localStorage.getItem('roundBookOnboardingSeen')) return false;
  openWelcomeSheet();
  return true;
}
function markOnboardingSeen(){ localStorage.setItem('roundBookOnboardingSeen', '1'); }

function openWelcomeSheet(){
  openSheet(`
    <div style="text-align:center; padding:8px 4px 4px;">
      <div style="font-size:2.5rem; margin-bottom:10px;">🪟</div>
      <h2 style="margin:0 0 8px;">Welcome to Round Book</h2>
      <p style="color:var(--ink-muted); font-size:0.875rem; line-height:1.6; margin:0 6px 22px;">A simple, offline window cleaning round tracker. Let's get you set up — are you new here, or moving over from an existing backup?</p>
    </div>
    <button class="btn btn-primary" style="width:100%; margin-bottom:10px;" onclick="chooseNewUser()">✨ I'm new — set up my account</button>
    <button class="btn" style="width:100%; background:var(--blue-dim); color:var(--blue-deep);" onclick="chooseExistingUser()">📂 I'm an existing user — restore my backup</button>
  `);
}
function chooseExistingUser(){
  markOnboardingSeen();
  closeSheet();
  openBackup();
}
function chooseNewUser(){
  markOnboardingSeen();
  openOnboardingBusiness();
}
function openOnboardingBusiness(){
  openSheet(`
    <div class="sheet-head"><h2 style="flex:1; min-width:0;">Set up — your business</h2></div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 16px; line-height:1.5;">This fills in your texts, invoices, and reports automatically. You can change any of it later in Settings.</p>
    <label style="margin-top:0;">Company name</label>
    <input type="text" id="ob_company" value="${escapeAttr(data.settings.companyName||'')}" placeholder="e.g. Darren's Window Cleaning">
    <label>Your name</label>
    <input type="text" id="ob_yourname" value="${escapeAttr(data.settings.yourName||'')}" placeholder="e.g. Dave">
    <div class="section-label">How do you text customers?</div>
    <div class="seg-row">
      <button type="button" class="seg-btn ${data.settings.messagingApp!=='whatsapp'?'active':''}" onclick="setMessagingApp('sms'); openOnboardingBusiness();">💬 Text message</button>
      <button type="button" class="seg-btn ${data.settings.messagingApp==='whatsapp'?'active':''}" onclick="setMessagingApp('whatsapp'); openOnboardingBusiness();">🟢 WhatsApp</button>
    </div>
    <div class="form-actions" style="margin-top:20px;">
      <button class="btn-primary" onclick="saveOnboardingBusiness()">Continue</button>
    </div>
    <button class="btn-danger-text" onclick="openOnboardingFinish()">Skip this for now</button>
  `);
}
function saveOnboardingBusiness(){
  data.settings.companyName = document.getElementById('ob_company').value.trim();
  data.settings.yourName = document.getElementById('ob_yourname').value.trim();
  saveData();
  openOnboardingFinish();
}
function openOnboardingFinish(){
  openSheet(`
    <div style="text-align:center; padding:8px 4px 4px;">
      <div style="font-size:2.5rem; margin-bottom:10px;">🎉</div>
      <h2 style="margin:0 0 8px;">You're all set</h2>
      <p style="color:var(--ink-muted); font-size:0.875rem; line-height:1.6; margin:0 6px 22px;">Add customers one at a time, or bring in a whole round from a spreadsheet.</p>
    </div>
    <button class="backup-btn" onclick="closeSheet(); openCustomerForm();">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="16" y1="11" x2="22" y2="11"/></svg>
      <div><div class="t1">Add your first customer</div><div class="t2">Address, price, round, and how often they're due</div></div>
    </button>
    <button class="backup-btn" onclick="closeSheet(); document.getElementById('importSpreadsheetFile').click();">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v16H4z"/><path d="M4 10h16M10 4v16"/></svg>
      <div><div class="t1">Import from a spreadsheet</div><div class="t2">.csv or .xlsx — bring in a whole round at once</div></div>
    </button>
    <p style="color:var(--ink-muted); font-size:0.75rem; margin:16px 2px 0; line-height:1.5;">Tap the <b>?</b> icon on any screen for help with that part of the app, any time.</p>
    <button class="btn" style="width:100%; background:var(--line); color:var(--ink-muted); margin-top:14px;" onclick="closeSheet()">I'll have a look around first</button>
  `);
}

/* ---------- getting-started checklist ----------
   A small, dismissible nudge on the Today tab for anyone who skipped parts
   of onboarding — reopens the relevant screen for whatever's still missing,
   from the same three things the welcome flow offers. Disappears for good
   once dismissed or once nothing's left outstanding. */
function checklistItemsRemaining(){
  const items = [];
  if(!data.settings.companyName) items.push({label:'Add your business details', action:'openBusinessDetails()'});
  if(!data.customers.length) items.push({label:'Add your first customer', action:'openCustomerForm()'});
  if(daysSinceBackup() === Infinity) items.push({label:'Make your first backup', action:'openBackup()'});
  return items;
}
function renderGettingStartedCard(){
  if(localStorage.getItem('roundBookChecklistDismissed')) return '';
  const items = checklistItemsRemaining();
  if(!items.length) return '';
  return `<div style="background:var(--blue-dim); border-radius:14px; padding:14px 16px; margin-bottom:16px;">
    <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
      <b style="color:var(--blue-deep); font-size:0.875rem;">Getting started</b>
      <button onclick="dismissGettingStarted()" style="background:none; border:none; color:var(--blue-deep); font-weight:800; font-size:1rem; line-height:1; padding:0 2px;">✕</button>
    </div>
    ${items.map(i=>`<button onclick="${i.action}" style="display:flex; align-items:center; gap:8px; width:100%; text-align:left; background:none; border:none; padding:6px 0; color:var(--blue-deep); font-size:0.8125rem; font-weight:700;">
      <span style="width:16px; height:16px; border:2px solid var(--blue-deep); border-radius:50%; flex-shrink:0;"></span> ${escapeHtml(i.label)}
    </button>`).join('')}
  </div>`;
}
function dismissGettingStarted(){
  localStorage.setItem('roundBookChecklistDismissed', '1');
  render();
}
function reopenGettingStarted(){
  localStorage.removeItem('roundBookChecklistDismissed');
  localStorage.removeItem('roundBookOnboardingSeen');
  closeSheet();
  openWelcomeSheet();
}

// Shares plain-English install instructions plus the app link, via the native
// share sheet where available (so it can go straight out over WhatsApp, text,
// email, etc.), falling back to copying the message to the clipboard.
async function shareRoundBook(){
  const url = 'https://dmbennison.github.io/Round-book/';
  const text = `Round Book — a simple window cleaning round tracker.\n\nTo install it on your phone:\n📱 iPhone: open this link in Safari, tap the Share icon, then "Add to Home Screen".\n🤖 Android: open this link in Chrome, tap the menu (⋮), then "Add to Home Screen" or "Install app".\n\n${url}`;
  if(navigator.share){
    try{
      await navigator.share({ title: 'Round Book', text });
      return;
    }catch(e){
      if(e && e.name === 'AbortError') return; // person cancelled the share sheet
    }
  }
  try{
    await navigator.clipboard.writeText(text);
    toast('Install instructions copied — paste them anywhere to share');
  }catch(e){
    toast('Could not share automatically — link: ' + url);
  }
}

/* ---------- the "…" menu in the top bar ---------- */
// The ⋯ button in the header: a drop-down menu (anchor is the button that was tapped).
function openMoreMenu(anchor){
  anchor = anchor || document.querySelector('header [aria-label="More"]');
  openDropdown(anchor, [
    {label: 'Reports…', run: () => openReports(anchor)},
    {label: 'Photo gallery', run: () => openPhotoGallery()},
    {label: 'Backup…', run: () => openBackup(anchor)},
    {label: 'Message your other devices', run: () => openMessageDevice()},
    '-',
    {label: 'Check for updates', hint: 'v' + formatVersion(APP_VERSION), run: () => checkForUpdates()},
    {label: 'About', run: () => openInfo()}
  ], 'More');
}
// The height of the status-bar area the phone reports (0 in an ordinary browser). Shown in About, for troubleshooting.
function topInsetPx(){
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed; top:0; left:0; visibility:hidden; padding-top:env(safe-area-inset-top, 0px);';
  document.body.appendChild(probe);
  const px = Math.round(parseFloat(getComputedStyle(probe).paddingTop) || 0);
  probe.remove();
  return px;
}
function openInfo(){
  openSheet(`
    <div class="sheet-head">
      <h2>About Round Book</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink); font-size:0.875rem; line-height:1.6; margin:0 2px 16px;">
      Round Book is a simple, offline window cleaning round tracker — built to keep on top of customers, rounds, cleaning and payment dates, all stored privately on your own phone.
    </p>
    <button onclick="openHelp()" style="display:flex; align-items:center; gap:10px; width:100%; text-align:left; background:var(--blue-dim); color:var(--blue-deep); border:1px solid var(--box-border); border-radius:12px; padding:13px 14px; font-weight:800; font-size:0.9375rem; margin-bottom:10px;">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:20px; height:20px; flex-shrink:0;"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
      <span style="flex:1;">User guide — how everything works</span>
      <span style="opacity:0.6;">›</span>
    </button>
    <button onclick="reopenGettingStarted()" style="display:flex; align-items:center; gap:10px; width:100%; text-align:left; background:var(--blue-dim); color:var(--blue-deep); border:1px solid var(--box-border); border-radius:12px; padding:13px 14px; font-weight:800; font-size:0.9375rem; margin-bottom:10px;">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:20px; height:20px; flex-shrink:0;"><path d="M12 2l2.4 7.2H22l-6 4.4 2.3 7.2-6.3-4.5L5.7 21l2.3-7.2-6-4.4h7.6z"/></svg>
      <span style="flex:1;">Getting started — run first-time setup again</span>
      <span style="opacity:0.6;">›</span>
    </button>
    <button onclick="shareRoundBook()" style="display:flex; align-items:center; gap:10px; width:100%; text-align:left; background:var(--surface); border:1px solid var(--box-border); color:var(--ink); border-radius:12px; padding:13px 14px; font-weight:800; font-size:0.9375rem; margin-bottom:16px;">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:20px; height:20px; flex-shrink:0;"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
      <span style="flex:1;">Share Round Book</span>
      <span style="opacity:0.6;">›</span>
    </button>
    <p style="color:var(--ink-muted); font-size:0.75rem; line-height:1.6; margin:0 2px 6px;">
      Version ${formatVersion(APP_VERSION)}
    </p>
    <p style="color:var(--ink-muted); font-size:0.6875rem; line-height:1.6; margin:0 2px 6px; opacity:0.8;">
      ${document.documentElement.classList.contains('in-browser') ? 'Opened in a browser tab' : 'Opened as a Home Screen app'} · top inset ${topInsetPx()}px
    </p>
  `);
}

function helpH(text){
  return `<div style="font-size:1.0625rem; font-weight:800; color:var(--ink); margin:26px 2px 10px; padding-top:16px; border-top:1px solid var(--line);">${text}</div>`;
}
// {accent} / {Accent} in help text stand for the colour the chosen colour scheme's accent really is (coral, copper, teal...).
function helpColours(text){
  const a = accentName();
  return String(text).replace(/\{Accent\}/g, a.charAt(0).toUpperCase() + a.slice(1)).replace(/\{accent\}/g, a);
}
function helpP(text){
  return `<p style="color:var(--ink); font-size:0.8438rem; line-height:1.6; margin:0 2px 12px;">${helpColours(text)}</p>`;
}
let helpReturnCallback = null;
// Same "?" help icon as helpIconBtn, but sized/styled for a main tab screen's own
// header row (next to that screen's print icon) rather than a sheet's header.
function mainScreenHelpBtn(topic, returnTo){
  return `<button class="btn-open icon-plain" style="width:38px; height:38px; padding:0;" onclick="openFocusedHelp('${topic}', ${returnTo})" aria-label="Help">
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
  </button>`;
}
function helpIconBtn(topic, returnTo){
  helpReturnCallback = returnTo || null;
  return `<button class="sheet-close" style="flex-shrink:0; margin-right:6px;" onclick="openFocusedHelp('${topic}')" aria-label="Help for this screen">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
  </button>`;
}
// Bullet list used by the guide sections below.
function helpList(items){
  return `<ul style="margin:0 2px 14px; padding-left:20px; color:var(--ink); font-size:0.8438rem; line-height:1.6;">${items.map(i => `<li style="margin-bottom:6px;">${helpColours(i)}</li>`).join('')}</ul>`;
}

// Single source of truth for help content — the full User Guide is these sections one after
// another, and the "?" icon dotted around the app opens just the one relevant section plus a
// link through to the full guide, so the two never drift out of sync with each other. Kept to
// what's needed to use each screen; the Schedule section is also what the ? in the schedule editor shows.
const FOCUSED_HELP = {
  today: {
    title: 'Today',
    body: () => [
      helpP('Your home screen. The big card shows who is due today and the <b>Total</b> value of today’s work (what you have cleaned plus everyone still to do, and today’s one-off jobs), how much you have <b>Cleaned</b> so far and how much you have been <b>Paid</b>. Tap a tile to see its list.'),
      helpP('<b>On a phone (or an iPad held upright)</b>'),
      helpList([
        'Press <b>▶ Start</b> under the big card to swap the tiles for today’s to-do list, in the order you visit them. Swipe the cards just like on the Rounds screen. <b>■ Stop</b> brings the tiles back.',
        '<b>🗺 Map</b> (beside Start and Stop) shows a map with a numbered pin for everyone still to do, in visiting order, with the route joining them; <b>Start round – directions</b> on it opens the same people in Google Maps. Anyone you have already cleaned drops off it.',
        '<b>⇅ Reorder</b> (phone only, beside Map) lets you change the order you visit the people still to do: drag the dots, or use ▲ ▼. It also changes the round’s visiting order for next time. Anyone already done keeps their place.',
        'When the progress bar reaches 100% fireworks celebrate a finished day.',
        'While the list is running the big card shrinks to the totals and a progress bar showing how much of today is done.',
        'A customer can only be marked cleaned once a day, so swiping right on a finished card does nothing: swipe left, or use Mark paid, to record the payment.',
        'A card also shows what the customer <b>owes</b> (red) or has in <b>credit</b> (green).'
      ]),
      helpP('<b>On an iPad held sideways or a computer</b>'),
      helpList([
        'The big card is on the left with the Text and Mileage tiles under it, and the customers who owe are on the right, most overdue first. There is no Start / Stop here.',
        'Tap <b>📋 Show work list</b> under the big card to see today’s work list <b>in place of the Text and Mileage tiles</b> (<b>✕ Hide work list</b> brings the tiles back; this device remembers your choice). While it is showing, this screen checks for your phone’s changes every 20 seconds, so a clean or payment marked on the phone appears in the list and in the big card’s numbers within about half a minute. It is <b>view only</b> – the same people in your visiting order, grouped by round, but nothing on it can be swiped, tapped or marked as cleaned or paid. Do that on your phone. Tapping a round’s chip on the big card shows just that round. <b>🗺 Map</b> beside it shows the people still to do on a map with the route, as on the phone.'
      ]),
      helpP('<b>Messages between your devices</b> (⋯ menu > <b>Message your other devices</b>). With more than one other device you choose <b>which device</b> it goes to (or <b>All my other devices</b>), and the devices are listed by the names you gave them on the Live sync screen. It shows as a card at the top of Today on the device it is for until you tap <b>Got it</b>, and the sender is then told it has been read. It travels with live sync, so live sync needs to be on. To be <b>alerted straight away</b>, even with Round Book closed, turn on <b>🔔 Notifications</b> on that same screen on the receiving device. The alert only says <b>New message</b>: what it says never passes through the notification service. It needs the newest Cloudflare worker.js and the newest Round Book on both devices (an older version shows a targeted message on every device). Alerts are set up separately on each device.'),
      helpList([
        '<b>Mileage</b> – tap the tile to log the <b>start reading</b> of a trip (it suggests where your last trip ended) and tap again when you finish to log the <b>end reading</b>. You can add a short <b>description</b> to each trip, such as “Round 1”, “Supplies” or “Quote at Park Lane”; the ones you have used before are offered as you type. Once a trip is finished, tapping the tile shows <b>today’s trips</b>: tap <b>Add another trip</b> for the next one, <b>Edit</b> to change a trip’s readings or description, or <b>Remove this trip</b>. The tile shows the day’s total miles and how many trips. If you forget an end reading, the app asks for it the next time you open it, naming the trip. The Mileage report adds up the miles from every trip, and lists the trips under any day that has more than one or has descriptions.',
        'A 📝 note you left on today in the Schedule shows above the big card and stays there as you scroll the list.',
        'The green <b>call button</b> on a customer’s card asks whether to <b>Call</b> or <b>Text</b> (a landline just calls).',
        'If a button says you are offline, connect to the internet and try again – everything else works without a signal.'
      ])
    ]
  },
  schedule: {
    title: 'Schedule',
    body: () => [
      helpP('A calendar of the coming weeks. {Accent} tiles are rounds on the day they are due, amber tiles are one-off jobs, and anyone overdue shows in red on today. <b>Nothing changes until you tap Commit.</b> You can look at other tabs and come back – your changes are still there.'),
      helpList([
        '<b>Move a tile</b> – press and hold it, then drag it to another day. Or tap the tile, then tap the day.',
        '<b>Commit</b> (top right) shows what will change, then applies it. <b>Reject</b> throws your changes away. <b>↶ Undo</b> takes back your last move.',
        
        '<b>📋 List</b> (beside Undo) shows who is in the tile you have selected: the customers in their visiting order with their prices and the total, and anyone overdue or on a first clean. With <b>☑ Multi</b> on, it lists every tile you have selected.',
        '<b>⋯ More…</b> has <b>☔ Push back</b> (for a rained-off day), <b>☑ Multi</b> (move several tiles at once), <b>👥 Split</b> (move some of a round’s customers), <b>＋ Job</b> (add a one-off job to a day), <b>📝 Note</b> (leave a reminder on a day) and <b>🚫 Days off</b> (set your days off and holidays). Tap the day first for Job and Note.',
        '<b>📆 Plan ahead</b> – the button beside Undo shows the <b>next clean</b>, the <b>next 2 cleans</b> or the <b>next 3 cleans</b> of every round (tap it to change; the calendar widens to fit). The 2nd and 3rd are <b>dashed outline tiles marked ② and ③</b>, a cleaning cycle after the clean before. Drag them like any other tile to plan where they will go. Move a clean and the dashed tiles after it move too, unless you have given them a day of their own. Each day also shows how many are <b>planned</b> as well as how many are due. <b>Commit</b> keeps the days you gave them, and when the clean before one is done, its planned day becomes that customer’s next due date.',
        '<b>Houses that spilled over come back together.</b> If a few houses of a round had to be done the day after the rest, their next clean is put back on the round’s day, so the whole round is one tile again instead of being split over two days. It only applies to a small number (no more than a third as many as the rest of the round) done 1 to 3 days later; a different day, a day earlier, a bigger group, or a customer you have moved by hand is left alone. Use <b>Split</b> if you want to separate them again.',
        'A new customer who has not been cleaned yet waits on today in <b>green</b> 🆕. Move them to the day of their first clean, then Commit.',
        '<b>Looking back</b> – tap <b>◀ Show 4 earlier weeks</b> above the calendar to see past days (and <b>＋ Show 4 more weeks</b> below it to look further ahead – the same on phone, iPad and computer). Each green ✓ tile is a round that was cleaned, or the one-off jobs done, that day. Tap one to see who was cleaned and what they paid. They can’t be moved.',
        'The <b>printer icon</b> next to the help icon (top right) prints the calendar as you are looking at it, including any weeks you have looked back at.'
      ])
    ]
  },
  rounds: {
    title: 'Rounds',
    body: () => [
      helpP('The switch at the top – <b>Rounds / Due / Text first / Owed</b> – changes the list. Tap a round to see its customers. Inside a round, <b>All / Due / Owed / Prices</b> filters its list. <b>Due</b> (on this screen and inside a round) lists who is due now and, below, who is <b>coming up in the next 7 days</b>, soonest first, each with the day they are due.'),
      helpP('<b>Swipe a customer’s card</b>:'),
      helpList([
        '<b>Halfway right</b> – cleaned. A “Windows cleaned today” text opens ready to send (you can turn this off in Settings).',
        '<b>All the way right</b> – cleaned and paid.',
        '<b>Left</b> – paid.',
        'An <b>Undo</b> button appears for a few seconds.'
      ]),
      helpList([
        '<b>Tap</b> a card for a quick info box (tap <b>Open full details</b> in it for the whole record). The green button calls the customer and the blue button gives directions. At the top of the box, the <b>camera</b> button takes a photo straight into that customer and opens it ready to annotate or send.',
        '<b>Prices</b> (inside a round, next to <b>Owed</b>) – every customer in the round with just their address, price and last price review date. An amber date with 📈 means 12+ months since their last price increase. Tap a customer to change their date, or tap <b>Set for whole round</b> to give everyone in the round the same date (you are asked to confirm, and each customer’s own date is replaced).',
        '<b>↕ Reorder route</b> (top right of a round) – drag the dots or use ▲ ▼ to set the order you visit, and use the <b>Day</b> menu on a customer to choose which day (1 to 5) they are visited on. The <b>Sort</b> menu lays the list out by <b>Last cleaned</b> (longest ago first) or <b>Due</b> (everyone due now, most overdue first, then everyone due in the next 7 days). A sorted list is for looking and planning, so dragging is off, but you can still change days, and <b>Use this order for my route</b> saves it as the route (everyone not shown keeps their place).',
        '<b>Owed</b> – tap <b>✉️ Chase</b> on a card to send a reminder text, or <b>Remind all</b>. <b>Text first</b> – tap a customer’s badge to text them, or <b>Text all</b>.',
        'After a spreadsheet import, tapping a customer in the <b>Needs review (imported)</b> round opens their <b>Edit customer</b> screen straight away, so you can check and fix them one after another. Until they are moved into a real round they are <b>left out of every total, average and statistic</b> (round values, Avg / customer, property-type averages, reports, Today and the dashboard), so unchecked data can’t skew your figures. A round’s <b>⋯</b> menu (top right of the round) has <b>Delete round…</b> (it deletes the round and all its customers, after a safety copy, with <b>Undo</b> on the red bar), <b>Show map</b>, <b>Start round</b> (directions to every stop), <b>Print</b>, <b>Defer</b> and <b>Apply price uplift</b>. <b>Reorder</b> sets your visiting order.',
        'The <b>pencil</b> next to a round’s name adds a note to the round.'
      ])
    ]
  },
  jobs: {
    title: 'One-off jobs',
    body: () => [
      helpP('For anything outside your regular rounds. Swipe <b>right</b> when a job is done and <b>left</b> when it is paid.'),
      helpList([
        'Open a job and tap <b>Actions</b> to print the invoice, send a receipt or payment reminder, see its messages, add it to Contacts or turn it into a quote for repeat work.',
        'Type a <b>discount %</b> next to the price to take it off that job’s invoice.',
        'Open a finished job to invoice it, send it as a PDF or send a payment reminder.'
      ])
    ]
  },
  customer: {
    title: 'Customers',
    body: () => [
      helpP('Tap a customer to open them: their round, price, how often they are cleaned, what they owe and their notes.'),
      helpList([
        'Under the customer’s details are two buttons: <b>Actions</b> and <b>History</b>. <b>Actions</b> has Add a clean, Add a payment, the cleaning and payment reminder texts, <b>Ask for a Google review…</b> (a text with your review link, ready to send; it shows when they were last asked), Defer, Couldn’t clean, Pause or Resume, Apply price uplift, Get a quote, Schedule a one-off job and <b>Export their data</b>. (To mark someone cleaned or paid today, swipe their card on Today or Rounds.)',
        '<b>Export their data</b> (in Actions) gives a customer everything held about them, for a data request: a <b>PDF</b> to read or a portable <b>data file</b>, either with an optional password.',
        '<b>History</b> opens a drop-down: Clean history, Payment history, One-off jobs, Price history and Messages. Tap any entry to edit or remove it, or send a receipt.',
        '<b>Delete customer</b> (at the bottom of Edit) asks first, then shows a red bar with <b>Undo</b>. Jobs and quotes work the same way.',
        '<b>Defer</b> pushes their next clean back. <b>Couldn’t clean</b> moves them to your next visit.',
        '<b>Get a quote for this customer</b> starts a quote with their details filled in.',
        '<b>Pays by</b> – Bank or Cash. Texts to cash customers leave out your bank details.'
      ]),
      helpP('Every text opens a preview you can change before sending.')
    ]
  },
  photos: {
    title: 'Photos',
    body: () => [
      helpP('Add photos from a customer’s Photos section. Tap a photo to open it, then pinch or double-tap to zoom and swipe for the next. Press and hold the photo to save it. Every photo is also in the <b>Photo gallery</b> (⋯ menu).'),
      helpList([
        'The <b>⋯</b> button at the top of the photo holds everything you can do with it: Annotate, Share, Send with an offer, Make a before &amp; after photo and Delete. The photo has the rest of the screen to itself.',
        '<b>Annotate</b> – circle, point at or draw around anything worth flagging, or choose <b>Text</b> and tap where a label should go. Choose <b>Move</b> to drag any mark, then <b>Delete</b> to remove it. The photo is shown whole, fitted to the screen. <b>Pinch</b> to zoom in for detail (two fingers also drag it around), or use the <b>+</b> / <b>−</b> buttons on the photo, the mouse wheel on a computer, <b>⤢</b> to fit it again and <b>Pan</b> to drag it with one finger; and <b>Save as new photo</b> keeps the original untouched.',
        '<b>Make a before &amp; after photo</b> – pick two photos, then save or share the result.',
        '<b>Send with an offer</b> – adds an offer message to the photo. From a customer it opens Messages or WhatsApp straight to them with the message filled in; the photo is copied, so tap the message box and choose <b>Paste</b>. From the Photo gallery it opens the share sheet.'
      ])
    ]
  },
  quotes: {
    title: 'Quotes',
    body: () => [
      helpP('A quote is a list of items with prices and an optional discount.'),
      helpList([
        'Open a quote and tap <b>Actions</b> to send it, print it, follow it up, or turn it into a customer or a one-off job. Pending, Accepted and Declined stay on the screen so you can change the status in one tap.',
        '<b>Swipe right</b> to accept, <b>left</b> to decline.',
        'The sort button at the top (three lines) changes the order: <b>needs attention first</b> (the default), newest, oldest, highest or lowest value, name / address, or status. It is remembered on this device.',
        'A quote is <b>deleted automatically 3 months after the date it was quoted</b>, whatever its status (the date it goes is shown on the quote). A safety copy is taken first. <b>Settings &gt; Privacy</b> turns this off.',
        'Quotes waiting for a follow-up are flagged and listed first in the Quotes list (and counted on the iPad / computer Today dashboard).'
      ])
    ]
  },
  marketing: {
    title: 'Marketing',
    body: () => [
      helpP('Campaigns are messages you send to groups of customers. Tap one to edit its message, or tap <b>+ Add a campaign</b>.'),
      helpList([
        '<b>Send group text</b> – tick the rounds to include, then tap <b>Send</b> for each customer in turn.',
        'The app cannot see replies, so afterwards record what happened and set a follow-up date if you want one.',
        'Customers marked “Don’t send marketing texts” are always left out.',
        '<b>My rates</b> (Marketing &gt; Pricing) is where you enter what you charge: a price for windows (and, if you like, gutters and fascias) for each property type and range of bedrooms (for example 2–3 bed semi, 4+ bed semi, detached 3–4, detached 5+, bungalow), plus extras for a conservatory, extension or garage door, what fronts only is worth as a percentage, an extra percentage for houses cleaned every 8 weeks or less often, and a minimum price. Tap <b>+ Add a band</b> for any other property or bedroom range; the first band that matches is used. Then, when you add or edit a customer, quote or job and choose the property type and bedrooms, a <b>From my rates</b> box suggests the price. On a customer and on a quote it shows the price for <b>every 4 weeks</b> and for <b>every 8 weeks</b> side by side (the 8-weekly one includes your extra % for cleaning less often, and the customer’s own frequency is shown too if it is something else): on a customer <b>Use</b> puts that price in (and sets how often they are cleaned to match), and on a quote <b>Add to quote</b> adds those lines, saying how often. On a job it is the price for one visit and <b>Add to job</b> adds the lines (with <b>+ Gutter cleaning</b> and <b>+ Fascia cleaning</b> if you set those). It only suggests, so you always decide. <b>Website estimate tool</b>: at the bottom of My rates, tap <b>Save and put these prices on my website</b> and your website shows a <b>Window cleaning estimate</b> (on the home page and the window cleaning page) where a visitor picks their property type, bedrooms, how often and any extras and sees a price, then taps <b>Get a free quote</b>, which fills in the enquiry form. Only your windows prices, the extras, the fronts-only %, the every-N-weeks % and the minimum price go online (never gutters, fascias or anything about a customer), and everyone who visits can see them. Once it is on the website, every time you save My rates the website is updated too (<b>Save and update the website now</b> does it on the spot), and <b>Take the estimate tool off my website</b> removes it. It needs website enquiries to be set up (Sales → Enquiries), the newest Cloudflare worker.js and the website’s estimate section.',
        '<b>Price rises</b> (Marketing &gt; Pricing) is where you follow through on <b>Reports &gt; Price review due</b>. It lists the same customers by round (paused customers are never included) with the suggested new price filled in (you can change any of them), and shows whether each is <b>4-, 8- or 12-weekly</b>. Houses cleaned every 8 weeks or less often are suggested at <b>25% above the average</b> per house for their round and property type (never less than the normal rise). Tick who to raise, choose the <b>date the new prices start</b> (it suggests 4 weeks away) and tap <b>Schedule</b>. Nothing changes for the customer until that day. In the <b>Scheduled</b> list tap <b>Send notice</b> for each customer to open a text with the new price, the date and the reason (costs such as fuel, insurance and equipment have gone up), <b>Print letter</b> for a letter to that customer, or <b>Cancel rise</b>. <b>Print letters for all scheduled</b> prints one letter per customer, in round and address order, one per page on your letterhead (set in Settings). The letter gives the reason for the rise, says how long their price has stayed the same (if it is a year or more), says if their price is being brought up in stages, and gives the old price, new price and start date. You can edit both the text and the letter under <b>Notice wording</b>. The suggested price follows My rates but goes up by no more than the <b>Biggest rise in one go</b> at the top of Price rises (£3 or 15% of their price, whichever is smaller; change either number there, and put 0 in the % box for no % limit). On the start date Round Book applies the new price by itself and notes it in their price history, so they drop off the 12-month list. A scheduled customer shows a 💷 line on their card. After a rise, <b>Reports &gt; Price rise results</b> shows who stayed, paused or left, and the net change in value per clean.',
        '<b>🌐 Website offer banner</b> (at the top of the Marketing screen) puts a <b>special offer banner</b> across the top of your website: type the wording (up to 200 characters), pick a last day (or leave it empty), check the preview and tap <b>Publish offer</b>. It appears within a minute or two and goes by itself after the last day; <b>Take the offer down</b> removes it sooner. Visitors can read it, so keep to the offer itself and nothing private. It needs website enquiries to be set up (Sales → Enquiries), the newest Cloudflare worker.js and the website’s banner.',
        '<b>📷 Website photos</b> (Marketing &gt; On your website) puts photos of your recent work, each with a caption, in a <b>Recent work</b> section of your website. Tap <b>Add a photo</b>, choose one from your camera or library, write a short caption (up to 120 characters) and tap <b>Publish on website</b>. You can also open any customer’s or job’s photo, tap the <b>⋯</b> menu and choose <b>Put on my website…</b>. The screen lists what is on the website: change a caption and tap <b>Save caption</b>, or tap <b>Remove</b>. The newest 24 are kept, so adding one more removes the oldest, and a change can take a minute or two to show. Everyone who visits can see them, so avoid house numbers, number plates, people’s faces and customers’ names or addresses, and if in doubt ask the customer first. The photo is saved smaller, and anything hidden in the original, such as where it was taken, is removed. It needs website enquiries to be set up, the newest Cloudflare worker.js and the website’s Recent work section. Turning off website enquiries also removes these photos from the website.'
      ])
    ]
  },
  enquiries: {
    title: 'Website enquiries',
    body: () => [
      helpP('The enquiry form on your website sends each enquiry here. It is <b>encrypted on the visitor’s device</b> before it is sent, so Cloudflare, which carries it, can’t read it; only your own devices can.'),
      helpList([
        '<b>Setting up</b> (once) – open <b>Sales → Enquiries</b> and tap <b>Set up website enquiries</b>, then <b>Copy settings for the website</b> and paste them into <b>enquiry-config.js</b> on your website’s GitHub. It needs the newest Cloudflare worker and a free Turnstile key (see the website’s README). After that you never need to look at it again; the website settings are tucked away under <b>⚙︎</b> in case you move the website.',
        '<b>Adding one by hand</b> – tap the {accent} <b>+</b> on the Enquiries screen for someone who phoned, texted or was recommended: their name, phone and email, how they got in touch, what they want, the area and any notes. It goes in the list with the website ones, on all your devices, and is dealt with the same way. It needs a connection, and the newest worker.js.',
        '<b>Collecting them</b> – the app checks for new enquiries when it is opened, when you come back to it, every 5 minutes while it is open, and when you tap <b>↻</b>. While the app is closed nothing is collected, but if you have turned on <b>notifications</b> (below) your device alerts you straight away. A red dot on the Sales tab and a number on Enquiries show that something is waiting.',
        '<b>Each enquiry</b> – tap one to <b>Call</b>, <b>Text</b> or <b>Email</b>, to <b>Add as customer</b> (name, phone, email, what they asked for, the property type, bedrooms, any conservatory, extension or garage door, front windows only and how often they want it are filled in, and the postcode goes in the notes; you add the address, round and price) or <b>Make a quote</b>. Either one removes the enquiry from the list. The website form asks for a <b>postcode</b>, <b>type of property</b>, <b>bedrooms</b>, <b>how often</b> (every 4, 8 or 12 weeks) and <b>anything extra</b> (front windows only, conservatory, extension, garage door), which show on the enquiry. They are the same questions, in the same order, as the website’s window cleaning estimate. <b>Photos:</b> a visitor can add up to 4 photos to their request (shown as <b>📷</b> on the enquiry). Open the enquiry to see them, tap one to see it full size, and use <b>Add as customer</b> or <b>Make a quote</b> to keep them: they are saved with the customer or the quote (a quote shows them under its price; when it becomes a customer or a job they go with it). They are encrypted on the visitor’s phone, like the rest of the enquiry, so only your devices can open them. They are not kept anywhere else, so <b>Remove enquiry</b> deletes them. <b>Remove enquiry</b> deletes it without making anything.',
        'Each enquiry from the website shows <b>where they came from</b> (for example “Found you via Google · Jarrow area page”) once the website has the new lead tracking. When you turn an enquiry into a quote or a customer, that source goes with it and feeds <b>Reports &gt; Lead sources</b>. Put a tag on the website address wherever you list it, for example <b>?utm_source=gbp</b> on Google Business Profile or <b>?utm_source=facebook</b> on Facebook, so each source is counted separately.',
        '<b>🔔 Notifications</b> – open <b>⚙︎</b> and tap <b>Turn on notifications</b> on each device you want alerted (your phone, say). When an enquiry arrives from your website that device shows <b>New website enquiry</b>, even with Round Book closed, and tapping it opens the Enquiries screen. The alert never says who the enquiry is from: nothing about it passes through the notification service. The same switch also turns on alerts for <b>messages from your other devices</b> (if live sync is on). It needs the newest Cloudflare worker.js. On an iPhone or iPad, add Round Book to your Home Screen first and open it from there. If a device stops getting them, turn them off and on again here. Enquiries you add by hand do not send an alert. While the app is open you get a short message at the bottom of the screen instead.',
        'An enquiry stays in the list on <b>all</b> your devices until it is dealt with on one of them. Ones nobody collects are deleted from the inbox after 45 days.',
        '<b>⚙︎</b> has the notifications switch, <b>Check the inbox now</b>, the website settings (if you ever need them again) and <b>Turn off website enquiries</b>, which deletes the inbox. The key that unlocks the enquiries is kept in your settings, so it goes to your other devices with live sync, and is in your backups.'
      ])
    ]
  },
  reports: {
    title: 'Reports',
    body: () => [
      helpP('Tap the printer icon for a list of reports. Every report, invoice, quote and receipt opens in a preview first, with <b>Print</b>, <b>Share PDF</b> and <b>Word doc</b> (a Word file, which can be shared or saved to the device, laid out like the PDF: same fonts, colours, tables and invoice boxes, so it can be edited in Word or Pages) along the bottom (down the left side on iPad and computer, with the zoom buttons).'),
      helpList([
        '<b>Price review due</b> is grouped by round. It lists customers who are <b>12+ months since their last price increase</b> (counted to their next clean) or who are <b>priced more than 15% below average</b> (the same as the 💷 Low badge), or who were flagged <b>Review again in 6 months</b> and that time has come. Each row shows what they pay now, the <b>average per house for their round and property type</b>, and a <b>suggested new price</b>: more than 5% below that average → add <b>15%</b>; about average or above → add <b>10%</b>; then round <b>up</b> to the next whole pound. Each round shows what its value per clean would become, and there is an overall total at the end. <b>Where My rates has a price for a customer, that is the suggestion, but never more than the biggest rise in one go (£3 or 15% of their price, whichever is smaller) above what they pay now.</b> If that limit stops them short of their My rates price they are marked <b>⚑ Review again in 6 months</b>: once their rise has taken effect they come back onto this list 6 months later (their customer screen shows the date), even though it is not yet 12 months since the last rise. Someone already at or above their My rates price is suggested nothing. Customers My rates can’t price, and everyone while My rates is empty, use the percentage rule described below. Once you have set prices in <b>My rates</b> (Marketing &gt; Pricing), a <b>From my rates</b> column shows what those prices would charge for that customer (their property type, bedrooms, fronts only, add-ons and how often they are cleaned) and whether it is above or below the suggested price, so you can compare the two; rounds and the overall total show what My rates would give too. It is only a comparison: if a rate can’t be worked out the row says why (for example no property type or bedrooms recorded). The suggested price is still the one <b>Price rises</b> fills in.',
        '<b>Gap to my rates</b> shows how far every customer is below what <b>My rates</b> (Marketing &gt; Pricing) would charge them, so you can plan a catch-up before scheduling anything. It groups customers by the size of the gap (at or above my rates, up to one rise below, up to two rises, up to £10, more than £10) with how many there are, what they pay now, the gap in pounds and how many rises it takes to catch up at your limits, then breaks it down by round, lists each group with the biggest gaps first, and ends with the customers My rates can’t price and why (no property type, no bedrooms, no price) so you can fix their details. Paused customers are left out.',
        '<b>Price rise results</b> shows each price rise that has started: who is staying, who has <b>paused or been removed</b>, who has not been cleaned since the rise (flagged to check), and the net change in value per clean. <b>Lead sources</b> shows where enquiries and customers come from. For <b>website enquiries</b> (last 12 months) it counts enquiries and how many became customers, by where they came from (Google, Facebook, a tagged link such as <b>?utm_source=gbp</b>) and by the page they landed on, with the value of the customers won. The second table covers <b>all your customers</b> by how they found you: web customers are filled in automatically, and for the others choose <b>How did they find you?</b> when you edit a customer.',
        'The average is worked out from the customers of the <b>same property type in the same round</b>. If a round has fewer than 4 of that type, the average for that type across all rounds is used instead, and the row is marked <b>†</b>. A fronts-only customer counts as half a house. Paused customers and the Needs review (imported) round are left out of the averages.'
      ])
    ]
  },
  backup: {
    title: 'Backup and restore',
    body: () => [
      helpP('Your data is stored on this device, so back it up regularly: ⋯ menu → <b>Backup</b> → <b>Export backup</b>. Keep the file somewhere safe, such as iCloud Drive.'),
      helpList([
        'The <b>backup reminder</b> (when there are changes that haven’t been backed up for 24 hours) appears after the app has checked for a new version (and updated itself if there is one) and live sync has brought this device up to date, so a backup is never made from old data.',
        '<b>Export password-protected backup</b> locks the file with a password you choose (strong encryption). Restore asks for the password. It can’t be recovered if you forget it, so keep it somewhere safe. Excel, CSV and contacts exports can’t be password-protected here, so keep those somewhere private.',
        '<b>Keeping Round Book secure</b> – your customer data lives on each of your devices and is only ever copied between them <b>encrypted</b>. What protects it is mostly your devices and your passphrase: (1) set a <b>passcode on every device</b> that has Round Book, because the app itself has no lock; (2) use a <b>strong sync passphrase and backup password</b>, at least 12 characters (the app suggests four random words and refuses easy guesses, and anyone who guesses the sync passphrase can read your synced data), and keep them in a password manager; (3) turn on <b>two-step sign-in</b> for your GitHub, Cloudflare and domain accounts and your email, because someone taking over one of those could change your website or worker; (4) keep the app, worker.js and website up to date. If your sync passphrase is short or something guessable, set live sync up again with a new one.',
        '<b>Restore</b> brings everything back from a backup file.',
        '<b>Safety copies</b> are made automatically about once a day and before any restore, so you can undo a mistake.',
        'You can also export to Excel and <b>import customers</b> from a spreadsheet.'
      ])
    ]
  },
  sync: {
    title: 'Using two devices',
    body: () => [
      helpP('To keep a phone, an iPad and a computer in step, open <b>Backup → Live sync</b>.'),
      helpList([
        '<b>Live sync</b> – on the first device tap <b>Set up live sync</b> and choose a passphrase. On every other device (<b>up to 6 in all</b>, for example a phone, an iPad and a computer) tap <b>Join live sync</b> and enter the same passphrase. Changes then arrive within a minute while the app is open, from whichever device they were made on.',
        '<b>Only the newest version syncs.</b> If another of your devices has been updated to a newer version of the app, live sync <b>pauses on the older ones</b> until they are updated too (the top bar says <b>⬆ Update this device to sync</b>, and the Live sync screen has a <b>Check for updates now</b> button). Nothing is sent or merged meanwhile, so an older version can’t overwrite what the newer one has done. If you see this and no other device has been updated, one that you no longer use may be on a newer version: remove it from the list on the Live sync screen.',
        '<b>The sync note in the top bar</b> – <b>✓ Synced just now</b> means everything is up to date. <b>📷 4 to send</b> or <b>📷 2 to get</b> after it means photos are still going across (they travel a few at a time; <b>(tomorrow)</b> means today’s free photo allowance is used up). <b>☁️ Offline — will sync later</b>, <b>⚠ Sync problem</b> and <b>🔒 Unlock sync</b> say what is wrong; tap the note for the details. On a computer, hover over it for a fuller description.',
        '<b>Which device is which</b> – the Live sync screen lists <b>This device</b> and then each of your other devices, newest first, with the version of the app it is running and when it last sent. Tap <b>✏️ Name this device</b> to call each one “Phone”, “iPad”, “iMac” and so on; the names are sent to the others inside the encrypted copy. A home-screen app and the same app opened in a browser tab count as <b>two</b> devices, and so does a device after its browser data is cleared or the app reinstalled, which is how old ones get left behind. Tap <b>Remove from list</b> on one you no longer use; it is deleted from the mailbox (once the Cloudflare worker has been updated, otherwise it is only hidden) and all your devices ignore it. If it turns out to be in use it comes back by itself the next time it syncs. A device that has not been updated yet shows as “Unnamed device” until it is.',
        'A device you no longer use still counts towards the 6 until its copy expires from the mailbox (about a year after it last synced).',
        '<b>Set up on the device that has your up-to-date data.</b> The device that joins is replaced by it.',
        'If both devices change the same detail, you are shown both versions and tap the one to keep.',
        'To move everything across <b>without</b> live sync, use a <b>password-protected backup</b>: export it on one device (Backup &gt; Export password-protected backup), send it over (AirDrop, Messages or Files) and restore it on the other.'
      ])
    ]
  },
  settings: {
    title: 'Settings',
    body: () => [
      helpList([
        '<b>Today’s text banner</b> – a strip across the top of <b>Today</b>, above the round tile, showing the day’s text from <b>Examining the Scriptures Daily</b> on JW.ORG. Tap it to open the full text and comments in a pop-up, with a <b>Read it on JW.ORG</b> button. Your Cloudflare worker reads the day’s page once a day (it needs website enquiries to be set up, and the newest worker.js) and this device keeps it for the day. It is not saved in your data or backups, and nobody else can get it from your worker. It is © Watch Tower Bible and Tract Society of Pennsylvania, so it is shown with credit and a link back. If the worker can’t read it, the strip is just a link to the day’s page on JW.ORG. In <b>Settings</b> you can <b>Hide</b> it (this device only). It shows when Today is not in the middle of a run.',
        '<b>Appearance</b> – light or dark, text size, <b>Transparency</b> (phone only – on an iPad or computer the screen is always solid; drag from Solid to Clear to make the header, tab bars, the big Today card and the cards see-through; what scrolls underneath stays only lightly blurred, and in light mode the lettering on the header and tab bars turns dark automatically when they become pale enough that white would be hard to read) and colour scheme: Ocean (blue with coral), Slate (charcoal with copper), Rust (terracotta with cobalt), Forest (green with ochre), Plum (purple with teal), <b>Lagoon</b> (teal with raspberry), <b>Cherry</b> (crimson with indigo) or High contrast. Every scheme is drawn flat with firm borders, like High contrast.',
        '<b>Messaging app</b> – Messages or WhatsApp. A customer can have their own under <b>Message by</b> when you edit them.',
        '<b>Swipe to text</b> – turns the “Windows cleaned today” text on or off.',
        '<b>Privacy</b> – <b>Delete after 2 years</b> removes customers (and one-off jobs and quotes that belong to no customer) with no activity for 2 years. You get a 30-day warning on Today and can <b>Keep</b> them; anyone who still owes money is never deleted, a safety copy is taken first, and your tax records are kept separately. <b>Keep everything</b> turns it off.',
        '<b>Business details</b> – your name, company, bank details and Google review link, used on invoices and texts.',
        '<b>Message templates</b> – the wording of every text.',
        '<b>Mileage rates</b> – the allowance rates for the tax year.'
      ])
    ]
  }
};
const FOCUSED_HELP_ORDER = ['today','schedule','rounds','jobs','customer','photos','quotes','marketing','enquiries','reports','backup','sync','settings'];

function openFocusedHelp(topic, explicitReturnTo){
  const h = FOCUSED_HELP[topic];
  const returnTo = explicitReturnTo || helpReturnCallback;
  if(!h){ openHelp(returnTo); return; }
  openSheet(`
    <div class="sheet-head">
      <h2>${escapeHtml(h.title)}</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    ${h.body().join('')}
    <button onclick="openHelp(helpReturnCallback)" style="display:flex; align-items:center; gap:10px; width:100%; text-align:left; background:var(--blue-dim); color:var(--blue-deep); border:1px solid var(--box-border); border-radius:12px; padding:13px 14px; font-size:0.9375rem; font-weight:700; margin-top:18px;">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:18px; height:18px; flex-shrink:0;"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
      <span style="flex:1;">Full user guide</span>
      <span style="opacity:0.6;">›</span>
    </button>
  `, returnTo);
}

function openHelp(returnTo){
  openSheet(`
    <div class="sheet-head">
      <h2>User guide</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>

    ${helpP('Round Book keeps track of your customers, rounds, cleans, payments, one-off jobs and quotes. Everything is stored on this device and it works without a signal.')}

    ${helpH('Getting around')}
    ${helpList([
      'Install it as an app: in Safari tap Share → <b>Add to Home Screen</b>.',
      'The four tabs are <b>Today</b>, <b>Schedule</b>, <b>Work</b> (with <b>Rounds</b> and <b>Jobs</b> underneath) and <b>Sales</b> (with <b>Quotes</b>, <b>Marketing</b> and <b>Enquiries</b> underneath).',
      'The {accent} <b>+</b> button adds a customer, job, quote or enquiry, depending on the screen you are on.',
      'Menus all open as drop-downs under the button you tapped, in the same style (a <b>…</b> after a name means it asks for a little more first); tap the button again, or anywhere else, to close them. Where a screen has a lot of buttons, they are gathered into an <b>Actions</b> drop-down (customers, jobs and quotes) or a <b>⋯</b> button (photos) to leave more room. The top bar has <b>Search</b> (it forgives typos, treats Rd as Road and so on, and lists the closest matches first; tap <b>📅</b> beside the box, or type a date like 14/10, to see everything recorded on that day), the <b>⋯</b> menu (Reports, Photo gallery, Backup, <b>Message other device</b>, <b>Check for updates</b> and About) and <b>Settings</b>.',
      'Tap the <b>🎤</b> in any text box to speak instead of typing.',
      'A <b>?</b> button next to a screen’s title opens help for just that screen.',
      'On an iPad or computer you can also right-click a card for its actions, and use the keyboard: <b>J</b> / <b>K</b> to move down and up the list, <b>Enter</b> to open, <b>C</b> for cleaned and <b>P</b> for paid.'
    ])}

    ${FOCUSED_HELP_ORDER.map(key=>{
      const h = FOCUSED_HELP[key];
      return helpH(h.title) + h.body().join('');
    }).join('')}
  `, returnTo);
}

// Browser-reported estimate of how much of the phone's storage this app is
// actually using, out of what it could use — covers everything now (customer/job
// data and photos both live in IndexedDB), so a single figure is meaningful.
// It's an estimate rather than a hard number (browsers deliberately don't
// guarantee precision here), but on modern iOS this reports a genuinely large
// quota since Apple bases it on a share of the phone's total free disk space.
async function getStorageEstimate(){
  try{
    if(navigator.storage && navigator.storage.estimate){
      const {usage, quota} = await navigator.storage.estimate();
      if(quota) return {usage, quota};
    }
  }catch(e){}
  return null;
}
function formatBytes(bytes){
  if(bytes < 1024) return bytes + ' B';
  if(bytes < 1024*1024) return Math.round(bytes/1024) + ' KB';
  if(bytes < 1024*1024*1024) return (bytes/(1024*1024)).toFixed(1) + ' MB';
  return (bytes/(1024*1024*1024)).toFixed(1) + ' GB';
}

// Backup & restore as a drop-down: the same choices as the full Backup screen, with the last-backup line (and any
// storage or protection warning) as the first lines of the menu.
async function openBackupDropdown(anchor){
  const count = data.customers.length;
  const days = daysSinceBackup();
  const lastText = days === Infinity ? "You haven't backed up yet" : days === 0 ? 'Backed up today' : `Last backup: ${days} day${days===1?'':'s'} ago`;
  const info = [{info: lastText}];
  try{
    const estimate = await getStorageEstimate();
    if(estimate){
      const pct = Math.round((estimate.usage / estimate.quota) * 100);
      if(pct >= 80) info.push({info: `⚠️ Storage is ${pct}% full. Back up now and consider deleting old photos.`});
    }
    if(navigator.storage && navigator.storage.persisted && !(await navigator.storage.persisted()))
      info.push({info: "⚠️ Your phone hasn't promised to keep this data if it runs low on space, so keep a backup in iCloud Drive."});
  }catch(e){}
  let safetyCount = 0;
  try{ safetyCount = (await listSafetyCopies()).length; }catch(e){}
  openDropdown(anchor, info.concat([
    '-',
    {label: 'Export backup', hint: count + (count === 1 ? ' customer' : ' customers'), run: () => exportData()},
    {label: 'Export password-protected backup…', run: () => exportData(true)},
    {label: 'Live sync…', run: () => openSyncSheet()},
    {label: 'Safety copies', hint: String(safetyCount), run: () => openSafetyCopies()},
    '-',
    {label: 'Export as Excel', run: () => exportExcel()},
    {label: 'Export customers (CSV)', run: () => exportCustomersCSV()},
    {label: 'Export contacts', run: () => exportContacts()},
    {label: 'Export for accounting software…', run: () => openAccountingExport()},
    '-',
    {label: 'Restore from backup…', run: () => document.getElementById('importFile').click()},
    {label: 'Import customers from spreadsheet…', run: () => document.getElementById('importSpreadsheetFile').click()},
    '-',
    {label: 'Help', run: () => openFocusedHelp('backup', () => render())}
  ]), 'Backup & restore');
}
async function openBackup(anchor){
  if(anchor){ await openBackupDropdown(anchor); return; }
  const count = data.customers.length;
  const days = daysSinceBackup();
  const lastText = days === Infinity ? "You haven't backed up yet" : days === 0 ? "Backed up today" : `Last backup: ${days} day${days===1?'':'s'} ago`;

  // Storage itself isn't worth showing day-to-day — everything lives in
  // IndexedDB now, and typical phone storage is large enough that nobody needs
  // to think about it. A warning only appears here once it's actually relevant
  // (getting close to full), rather than a running total nobody asked for.
  const estimate = await getStorageEstimate();
  let storageWarning = '';
  if(estimate){
    const pctUsed = Math.round((estimate.usage / estimate.quota) * 100);
    if(pctUsed >= 80){
      const isCritical = pctUsed >= 95;
      storageWarning = `<div style="background:${isCritical?'var(--red-dim)':'var(--amber-dim)'}; border-radius:12px; padding:12px 14px; margin-bottom:16px; font-size:0.8125rem; font-weight:700; color:${isCritical?'var(--red)':'var(--amber)'}; line-height:1.5;">
        ⚠️ Storage is ${pctUsed}% full (${formatBytes(estimate.usage)} of ${formatBytes(estimate.quota)} available on this phone). Back up now, and consider deleting some old photos to free up space.
      </div>`;
    }
  }

  // Whether the phone has agreed to keep this app's data from being cleared automatically.
  let persistLine = '';
  try{
    if(navigator.storage && navigator.storage.persisted){
      const persisted = await navigator.storage.persisted();
      persistLine = persisted
        ? `<p style="color:var(--green); font-size:0.7812rem; font-weight:700; margin:-10px 2px 16px;">🔒 Your phone has agreed to protect this data from automatic clean-ups</p>`
        : `<p style="color:var(--amber); font-size:0.7812rem; font-weight:700; line-height:1.5; margin:-10px 2px 16px;">⚠️ Your phone hasn't promised to protect this data if it runs low on space, so keeping a backup in iCloud Drive or Google Drive matters</p>`;
    }
  }catch(e){}
  let safetyCount = 0;
  try{ safetyCount = (await listSafetyCopies()).length; }catch(e){}

  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Backup &amp; restore</h2>
      ${helpIconBtn('backup', () => openBackup())}
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8438rem; line-height:1.5; margin:0 2px 4px;">
      Everything is stored only on this phone, in this browser. Nothing is sent anywhere. Export a backup regularly — when the share sheet appears, choose <b>Save to Files → iCloud Drive</b> (or <b>Drive</b>, if you have Google Drive) rather than just saving to this phone, in case the app data is ever cleared.
    </p>
    <p style="color:${backupReminderDue()?'var(--amber)':'var(--ink-muted)'}; font-size:0.7812rem; font-weight:700; margin:0 2px 16px;">${lastText}</p>
    ${persistLine}
    ${storageWarning}
    <button class="backup-btn" onclick="exportData()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>
      <div><div class="t1">Export backup</div><div class="t2">${count} customer${count===1?'':'s'} · saves a .json file — choose iCloud Drive or Google Drive when prompted</div></div>
    </button>
    <button class="backup-btn" onclick="exportData(true)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
      <div><div class="t1">Export password-protected backup</div><div class="t2">Locked with a password you choose · can't be opened without it</div></div>
    </button>
    <button class="backup-btn" onclick="openSyncSheet()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>
      <div><div class="t1">Live sync</div><div class="t2">Keeps your phone, iPad and computer up to date, encrypted</div></div>
    </button>
    <button class="backup-btn" onclick="openSafetyCopies()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
      <div><div class="t1">Safety copies</div><div class="t2">${safetyCount} kept automatically on this phone · roll back after a mistake</div></div>
    </button>
    <button class="backup-btn" onclick="exportExcel()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v16H4z"/><path d="M4 10h16M10 4v16"/></svg>
      <div><div class="t1">Export as Excel</div><div class="t2">One sheet per round · .xlsx file</div></div>
    </button>
    <button class="backup-btn" onclick="exportCustomersCSV()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v16H4z"/><path d="M4 9h16M4 14h16M10 4v16"/></svg>
      <div><div class="t1">Export customers (CSV)</div><div class="t2">Name, address, round, price, frequency, dates and more — for moving to another app</div></div>
    </button>
    <button class="backup-btn" onclick="exportContacts()">
      ${ADD_CONTACT_ICON}
      <div><div class="t1">Export contacts</div><div class="t2">Every customer with a phone, email, or address · .vcf file</div></div>
    </button>
    <button class="backup-btn" onclick="openAccountingExport()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
      <div><div class="t1">Export for accounting software</div><div class="t2">Payments received as a CSV — for FreeAgent, Xero, or QuickBooks</div></div>
    </button>
    <button class="backup-btn" onclick="document.getElementById('importFile').click()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>
      <div><div class="t1">Restore from backup</div><div class="t2">Replaces current data with a backup file</div></div>
    </button>
    <button class="backup-btn" onclick="document.getElementById('importSpreadsheetFile').click()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v16H4z"/><path d="M4 10h16M10 4v16"/><path d="M14 14l3 3 3-3" transform="translate(0,-2)"/></svg>
      <div><div class="t1">Import customers from spreadsheet</div><div class="t2">.csv or .xlsx — match columns yourself, then added to a "needs review" round</div></div>
    </button>
  `);
}
async function openSafetyCopies(){
  let copies = [];
  try{ copies = await listSafetyCopies(); }catch(e){}
  const rows = copies.map(c => {
    const d = new Date(c.at);
    const when = d.toLocaleDateString('en-GB',{weekday:'short', day:'numeric', month:'short'}) + ' · ' + d.toLocaleTimeString('en-GB',{hour:'2-digit', minute:'2-digit'});
    const counts = `${c.customers} customer${c.customers===1?'':'s'} · ${c.jobs} job${c.jobs===1?'':'s'} · ${c.quotes} quote${c.quotes===1?'':'s'}`;
    return `<div style="display:flex; align-items:center; gap:10px; background:var(--card-surface); border-radius:12px; padding:12px 14px; margin-bottom:10px;">
      <div style="flex:1; min-width:0;">
        <div style="font-weight:800; font-size:0.875rem; color:var(--ink);">${when}</div>
        <div style="font-size:0.75rem; color:var(--ink-muted); margin-top:2px;">${counts}</div>
        <div style="font-size:0.6875rem; color:var(--ink-muted); margin-top:2px;">${escapeHtml(c.reason || 'Automatic')}</div>
      </div>
      <button class="btn" style="flex-shrink:0; border:none; background:var(--blue-dim); color:var(--blue-deep, var(--blue)); padding:8px 12px;" onclick="confirmRestoreSafetyCopy(${c.at})">Restore</button>
    </div>`;
  }).join('');
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Safety copies</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8438rem; line-height:1.5; margin:0 2px 14px;">
      Round Book keeps a copy of your customers, jobs, quotes and settings automatically about once a day, and just before you restore a backup. The latest ${SAFETY_KEEP} are kept. They stay on this phone, so they protect against a mistake or a bad import — not against losing the phone. For that, keep exporting backups to iCloud Drive or Google Drive. Photos aren't part of safety copies.
    </p>
    ${rows || '<p style="color:var(--ink-muted); font-size:0.875rem; margin:0 2px;">No safety copies yet — the first is taken next time you open the app.</p>'}
  `, () => openBackup());
}
function confirmRestoreSafetyCopy(at){
  appConfirm('Replace everything on this phone with this safety copy? What\'s here now is saved as a safety copy first, so you can switch back.', {title:'Restore safety copy', confirmLabel:'Restore', onConfirm: () => restoreSafetyCopy(at)});
}
async function exportData(protect){
  requestPersistentStorage(); // a tap is a good moment to ask; harmless if already granted
  let password = null;
  if(protect === true){ password = await exportAskPassword('backup'); if(!password) return; } // 08f-privacy.js


  toast('Preparing backup…');
  // Photos live in IndexedDB, not in `data` — bundle them into the export as base64
  // under `_photoBlobs` so a single backup file stays a complete, portable copy of
  // everything, exactly as it was before photos moved out of localStorage.
  const exportObj = JSON.parse(JSON.stringify(data)); // shallow-safe clone before mutating
  let failedPhotoCount = 0;
  if(photoStorageAvailable){
    const referenced = new Set();
    (exportObj.customers||[]).forEach(c => (c.photos||[]).forEach(p=>referenced.add(p.id)));
    (exportObj.oneOffJobs||[]).forEach(j => (j.photos||[]).forEach(p=>referenced.add(p.id)));
    (exportObj.quotes||[]).forEach(q => (q.photos||[]).forEach(p=>referenced.add(p.id)));
    const photoBlobs = {};
    // Each photo is read and encoded independently. This used to be one shared
    // try/catch around the whole Promise.all — a single photo failing to read or
    // convert threw before `_photoBlobs` was ever assigned, silently dropping every
    // photo from the backup with no warning. Now one bad photo just gets skipped
    // (and counted) while the rest of the backup, photos included, still goes out.
    await Promise.all([...referenced].map(async id => {
      try{
        const blob = await idbGetPhoto(id);
        if(blob) photoBlobs[id] = await blobToDataURL(blob);
      }catch(e){ failedPhotoCount++; }
    }));
    exportObj._photoBlobs = photoBlobs;
  }
  let jsonStr = JSON.stringify(exportObj, null, password ? 0 : 2);
  if(password){ toast('Locking it with your password…'); jsonStr = await exportEncryptText(jsonStr, password, 'backup'); }
  // Local date + time, so every backup gets its own name (todayISO() is the UTC date
  // and gave identical names for several backups in one day).
  const _n = new Date(), _p = v => String(v).padStart(2,'0');
  const backupStamp = `${_n.getFullYear()}-${_p(_n.getMonth()+1)}-${_p(_n.getDate())}-${_p(_n.getHours())}${_p(_n.getMinutes())}`;
  const filename = `round-book-backup-${backupStamp}${password ? '-protected' : ''}.json`;

  const markBackedUp = ()=>{
    localStorage.setItem('roundBookLastBackup', todayISO());
    clearPendingBackupChange();
    bannerDismissed = false;
    renderBackupBanner();
  };
  const backedUpToast = (defaultMsg) => toast(failedPhotoCount
    ? `Backup saved, but ${failedPhotoCount} photo${failedPhotoCount===1?'':'s'} couldn't be included`
    : defaultMsg);

  if(navigator.canShare){
    try{
      const file = new File([jsonStr], filename, {type:'application/json'});
      if(navigator.canShare({files:[file]})){
        // File only — no title/text. Some Android share targets turn a shared
        // title into a separate little .txt file saved alongside the backup.
        await navigator.share({files:[file]});
        markBackedUp();
        backedUpToast('Backup shared');
        return;
      }
    }catch(e){
      if(e && e.name === 'AbortError') return;
      // fall through to classic download on any other failure
    }
  }

  const blob = new Blob([jsonStr], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url), 2000);
  markBackedUp();
  backedUpToast('Backup saved');
}
document.getElementById('importFile').addEventListener('change', function(e){
  const file = e.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = async function(evt){
    let parsed;
    try{
      parsed = JSON.parse(evt.target.result);
      if(parsed && parsed.app === 'round-book-export'){ // a password-protected file (08f-privacy.js)
        if(parsed.kind !== 'backup'){ appAlert('That is a single customer\u2019s data export, not a full backup, so it can\u2019t be restored.', {title:'Import backup'}); return; }
        parsed = await exportAskUnlock(parsed);
        if(!parsed) return; // cancelled
      }
      if(!parsed.customers || !Array.isArray(parsed.customers)) throw new Error('bad format');
    }catch(err){
      appAlert('That file could not be read as a Round Book backup.', {title:'Import backup'});
      return;
    }
    appConfirm(`Import ${parsed.customers.length} customers? This will replace all data currently on this phone.`, {title:'Import backup', confirmLabel:'Import', onConfirm: async () => {
      try{
        toast('Restoring backup…');
        await takeSafetyCopy('Before restoring a backup file');
        const migrated = migrateData(parsed);
        // Handles both a backup from this version (photos bundled under
        // _photoBlobs) and an older backup from before photos moved to IndexedDB
        // (photos still embedded per-entry as dataUrl, same as any legacy data
        // already on the phone). Each returns how many photos it couldn't restore,
        // so the user finds out rather than silently ending up with none.
        const failedBundled = await restoreBundledPhotoBlobs(migrated);
        const failedLegacy = await migrateLegacyPhotosToIndexedDB(migrated);
        data = migrated;
        saveData();
        syncForgetBase(); // restored data may be older than what the other device has seen
        // Replacing all data outright — start the photo URL cache fresh rather
        // than trying to reconcile it against whatever was cached before.
        photoUrlCache.forEach(url => URL.revokeObjectURL(url));
        photoUrlCache = new Map();
        await preloadAllPhotoUrls();
        await cleanupOrphanedPhotos();
        closeSheet();
        render();
        const failedPhotos = failedBundled + failedLegacy;
        toast(failedPhotos
          ? `Backup restored, but ${failedPhotos} photo${failedPhotos===1?'':'s'} couldn't be recovered`
          : 'Backup restored');
      }catch(err){
        appAlert('That file could not be read as a Round Book backup.', {title:'Import backup'});
      }
    }});
  };
  reader.readAsText(file);
  e.target.value = '';
});

/* ---------- import customers from spreadsheet ---------- */
// Parsed rows/headers held between picking a file and confirming the column
// mapping (see openImportColumnMapping) — nothing is actually imported until
// the user confirms.
let pendingImportRows = null;
let pendingImportHeaders = null;
const IMPORT_COLUMN_SYNONYMS = {
  address:   ['address','addr','street','street address','property','location'],
  name:      ['name','customer','customer name','client','clientname','contact name'],
  phone:     ['phone','mobile','tel','telephone','contact','contact number','phone number'],
  email:     ['email','email address','e-mail'],
  round:     ['round','route','area','zone','round name'],
  price:     ['price','amount','cost','fee','value','rate','clean price'],
  frequency: ['frequency','freq','weeks','cycle','interval','frequency (weeks)']
};
function normalizeHeader(h){
  return String(h||'').toLowerCase().replace(/[_\-]+/g,' ').replace(/\s+/g,' ').trim();
}
function guessColumnMap(headers){
  const norm = headers.map(normalizeHeader);
  const map = {};
  Object.keys(IMPORT_COLUMN_SYNONYMS).forEach(field=>{
    const synonyms = IMPORT_COLUMN_SYNONYMS[field];
    let found = null;
    // exact match first, then "contains"
    for(const syn of synonyms){
      const idx = norm.indexOf(syn);
      if(idx !== -1){ found = headers[idx]; break; }
    }
    if(!found){
      for(let i=0;i<norm.length;i++){
        if(synonyms.some(syn => norm[i].includes(syn))){ found = headers[i]; break; }
      }
    }
    map[field] = found;
  });
  return map;
}
document.getElementById('importSpreadsheetFile').addEventListener('change', async function(e){
  const input = e.target;
  const file = input.files[0];
  if(!file) return;
  if(typeof XLSX === 'undefined'){
    toast('Loading spreadsheet tools…');
    if(!(await loadLib('xlsx'))){
      toast(LIB_NEEDS_SIGNAL);
      input.value = '';
      return;
    }
  }
  const reader = new FileReader();
  reader.onload = function(evt){
    try{
      const wb = XLSX.read(evt.target.result, {type:'array'});
      const firstSheetName = wb.SheetNames[0];
      const ws = wb.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json(ws, {defval:''});
      if(!rows.length){ appAlert('That spreadsheet looks empty — no rows found on the first sheet.', {title:'Import customers'}); e.target.value=''; return; }
      const headers = Object.keys(rows[0]);
      pendingImportRows = rows;
      pendingImportHeaders = headers;
      openImportColumnMapping(guessColumnMap(headers));
    }catch(err){
      appAlert('That file could not be read. Make sure it\'s a .csv or .xlsx spreadsheet with a header row.', {title:'Import customers'});
    }
    e.target.value = '';
  };
  reader.readAsArrayBuffer(file);
});

const IMPORT_FIELD_META = [
  {key:'address', label:'Address', required:true},
  {key:'name', label:'Name', required:false},
  {key:'phone', label:'Phone', required:false},
  {key:'email', label:'Email', required:false},
  {key:'round', label:'Round', required:false},
  {key:'price', label:'Price', required:false},
  {key:'frequency', label:'Frequency (weeks)', required:false}
];
// Shows the best-guess column mapping (see guessColumnMap) for confirmation —
// or correction — before anything is actually imported, rather than importing
// on the guess and only finding out afterwards that a column was matched wrong.
function openImportColumnMapping(map){
  const headers = pendingImportHeaders;
  const sample = pendingImportRows[0] || {};
  const previewFor = (key)=>{
    const col = map[key];
    return col && sample[col] !== undefined && sample[col] !== '' ? `e.g. "${escapeHtml(String(sample[col]))}"` : '';
  };
  const rowsHtml = IMPORT_FIELD_META.map(f=>`
    <label style="margin-top:14px;">${escapeHtml(f.label)}${f.required?' <span style="color:var(--red);">*</span>':''}</label>
    <select id="colmap_${f.key}" onchange="previewImportColumn('${f.key}')">
      <option value="">— Not mapped —</option>
      ${headers.map(h=>`<option value="${escapeAttr(h)}" ${h===map[f.key]?'selected':''}>${escapeHtml(h)}</option>`).join('')}
    </select>
    <div id="colmap_${f.key}_preview" style="font-size:0.75rem; color:var(--ink-muted); margin:4px 2px 0; min-height:1.2em;">${previewFor(f.key)}</div>
  `).join('');
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Match columns</h2>
      <button class="sheet-close" onclick="cancelSpreadsheetImport()" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 4px; line-height:1.5;">${pendingImportRows.length} row${pendingImportRows.length===1?'':'s'} found. Columns are matched automatically below — check them and adjust any that aren't right, then import.</p>
    ${rowsHtml}
    <div class="form-actions" style="margin-top:20px;">
      <button class="btn-primary" onclick="confirmSpreadsheetImport()">Import</button>
    </div>
  `);
}
function previewImportColumn(key){
  const sel = document.getElementById(`colmap_${key}`);
  const preview = document.getElementById(`colmap_${key}_preview`);
  if(!sel || !preview || !pendingImportRows || !pendingImportRows.length) return;
  const val = sel.value;
  const sampleVal = val ? pendingImportRows[0][val] : '';
  preview.textContent = (val && sampleVal !== undefined && sampleVal !== '') ? `e.g. "${sampleVal}"` : '';
}
function cancelSpreadsheetImport(){
  pendingImportRows = null;
  pendingImportHeaders = null;
  closeSheet();
}
function confirmSpreadsheetImport(){
  if(!pendingImportRows){ closeSheet(); return; }
  const map = {};
  IMPORT_FIELD_META.forEach(f=>{
    const sel = document.getElementById(`colmap_${f.key}`);
    map[f.key] = sel && sel.value ? sel.value : null;
  });
  if(!map.address && !map.name){
    toast('Map at least an Address or a Name column before importing');
    return;
  }

  const rows = pendingImportRows;
  const existingAddresses = new Set(data.customers.map(c => (c.address||'').trim().toLowerCase()).filter(Boolean));
  let imported = 0, skipped = 0;
  const roundCusts = data.customers.filter(x=>(x.round||'Unassigned')===IMPORT_HOLDING_ROUND);
  let nextOrder = roundCusts.reduce((m,x)=>Math.max(m, x.order!=null?x.order:-1), -1) + 1;

  rows.forEach(row=>{
    const address = map.address ? String(row[map.address]||'').trim() : '';
    const name = map.name ? String(row[map.name]||'').trim() : '';
    if(!address && !name) return; // blank row

    const normalized = address.toLowerCase();
    if(address && existingAddresses.has(normalized)){ skipped++; return; }

    const suggestedRound = map.round ? String(row[map.round]||'').trim() : '';
    const priceRaw = map.price ? parseFloat(String(row[map.price]).replace(/[^0-9.]/g,'')) : NaN;
    const freqRaw = map.frequency ? parseInt(String(row[map.frequency]).replace(/[^0-9]/g,''),10) : NaN;

    const notesParts = [];
    if(suggestedRound) notesParts.push(`Imported — suggested round: ${suggestedRound}`);
    else notesParts.push('Imported from spreadsheet');

    data.customers.push({
      id: uid(),
      name, address,
      phone: map.phone ? String(row[map.phone]||'').trim() : '',
      email: map.email ? String(row[map.email]||'').trim() : '',
      round: IMPORT_HOLDING_ROUND,
      order: nextOrder++,
      price: Number.isFinite(priceRaw) ? priceRaw : 0,
      frequencyWeeks: Number.isFinite(freqRaw) && freqRaw>0 ? freqRaw : 4,
      notes: notesParts.join(' · '),
      cleanHistory: [], paymentHistory: [], priceHistory: []
    });
    if(address) existingAddresses.add(normalized);
    imported++;
  });

  pendingImportRows = null;
  pendingImportHeaders = null;
  saveData();
  closeSheet();
  render();

  const summary = skipped
    ? `Imported ${imported} customer${imported===1?'':'s'} — ${skipped} skipped as likely duplicates`
    : `Imported ${imported} customer${imported===1?'':'s'}`;
  if(imported){
    openSheet(`
      <div class="sheet-head">
        <h2>Import complete</h2>
        <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
      </div>
      <p style="color:var(--ink); font-size:0.875rem; line-height:1.6; margin:0 2px 10px;">${escapeHtml(summary)}.</p>
      <p style="color:var(--ink-muted); font-size:0.8125rem; line-height:1.6; margin:0 2px 18px;">They've been placed in a <b>"${escapeHtml(IMPORT_HOLDING_ROUND)}"</b> round rather than their real round. Open each one to check the details and assign it to the right round.</p>
      <button class="btn-primary" style="width:100%;" onclick="closeSheet(); setTab('rounds'); openRound(IMPORT_HOLDING_ROUND);">Review imported customers</button>
    `);
  } else {
    toast(skipped ? `All ${skipped} rows already exist — nothing imported` : 'Nothing to import');
  }
}

// One row per customer (paused ones included, marked as such) with plain ISO
// dates and no currency symbols, so another app's importer can read it without
// guessing. The first columns use the same headings Round Book's own spreadsheet
// import recognises. The leading BOM makes Excel read £ and accents correctly.
async function exportCustomersCSV(){
  if(!data.customers.length){ toast('No customers to export yet'); return; }
  const headers = ['Account Number','Name','Address','Phone','Email','Round','Round Order','Visit Day','Price','Frequency (weeks)','Status','Pause Reason','Last Cleaned','Next Due','Deferred Until','Last Paid','Amount Owed','Property Type','Bedrooms','Fronts Only','Conservatory','Extension','Garage Door','Other Add-ons','Notes','Referred By','Text Before Visit','Marketing Opt-out'];
  const yn = v => v ? 'Yes' : 'No';
  const rounds = groupByRound(data.customers);
  const lines = [headers.map(csvField).join(',')];
  let count = 0;
  Object.keys(rounds).sort((a,b)=>a.localeCompare(b)).forEach(rn => {
    sortByRoute(rounds[rn]).forEach((c, idx) => {
      const st = custStatus(c);
      lines.push([
        c.accountNumber || '', c.name || '', c.address || '', c.phone || '', c.email || '',
        rn, idx + 1, c.visitDay || 1,
        Number(c.price || 0).toFixed(2), c.frequencyWeeks || 4,
        c.paused ? 'Paused' : 'Active', c.pauseReason || '',
        st.lastClean || '', nextDueISO(c) || '', (c.deferUntil && c.deferUntil > todayISO()) ? c.deferUntil : '',
        st.lastPaid || '', (st.owed ? Number(st.balance) : 0).toFixed(2),
        c.propertyType || '', c.bedrooms || '', yn(c.frontsOnly), yn(c.addOnConservatory), yn(c.addOnExtension), yn(c.addOnGarageDoor), c.addOnOther || '',
        c.notes || '', c.referredBy || '', yn(c.textBeforeVisit), yn(c.marketingOptOut)
      ].map(csvField).join(','));
      count++;
    });
  });
  const csvStr = '\uFEFF' + lines.join('\r\n');
  if(await deliverTextFile(csvStr, `round-book-customers-${todayISO()}.csv`, 'text/csv', 'Round Book customers')){
    toast(`${count} customer${count===1?'':'s'} exported`);
  }
}
async function exportExcel(){
  if(typeof XLSX === 'undefined'){
    toast('Loading spreadsheet tools…');
    if(!(await loadLib('xlsx'))){ toast(LIB_NEEDS_SIGNAL); return; }
  }
  const rounds = groupByRound(data.customers);
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));
  if(!roundNames.length){ toast('No customers to export yet'); return; }

  const wb = XLSX.utils.book_new();
  const usedNames = {};
  function safeSheetName(name){
    let base = (name||'Round').replace(/[\\\/:\*\?\[\]]/g,'').trim().slice(0,31) || 'Round';
    let final = base, i = 2;
    while(usedNames[final]){
      const suffix = ` (${i})`;
      final = base.slice(0, 31-suffix.length) + suffix;
      i++;
    }
    usedNames[final] = true;
    return final;
  }

  const summaryRows = roundNames.filter(rn => rn !== IMPORT_HOLDING_ROUND).map(rn=>{ // the imported "needs review" round is left out of the totals
    const custs = rounds[rn].filter(c=>!c.paused);
    const total = custs.reduce((sum,c)=>sum+Number(c.price||0),0);
    const avg = custs.length ? total/custs.length : 0;
    return {
      'Round': rn,
      'Customers': custs.length,
      'Round Value': total,
      'Average / Customer': Math.round(avg * 100) / 100
    };
  });
  const activeOverall = statCustomers().filter(c=>!c.paused);
  const overallCustomers = activeOverall.length;
  const overallValue = activeOverall.reduce((sum,c)=>sum+Number(c.price||0),0);
  summaryRows.push({
    'Round': 'TOTAL (all rounds)',
    'Customers': overallCustomers,
    'Round Value': overallValue,
    'Average / Customer': overallCustomers ? Math.round((overallValue/overallCustomers)*100)/100 : 0
  });
  const summaryWs = XLSX.utils.json_to_sheet(summaryRows);
  summaryWs['!cols'] = [{wch:22},{wch:12},{wch:14},{wch:18}];
  XLSX.utils.book_append_sheet(wb, summaryWs, safeSheetName('Summary'));

  roundNames.forEach(rn=>{
    const custs = sortByRoute(rounds[rn]);
    const rows = custs.map(c=>{
      const s = custStatus(c);
      return {
        'Address': c.address || '',
        'Name': c.name || '',
        'Phone': c.phone || '',
        'Email': c.email || '',
        'Price': Number(c.price || 0),
        'Frequency (weeks)': c.frequencyWeeks || 4,
        'Last Cleaned': s.lastClean ? fmtDate(s.lastClean) : '',
        'Next Due': (()=>{ const d=nextDueISO(c); return d ? fmtDate(d) : ''; })(),
        'Last Paid': s.lastPaid ? fmtDate(s.lastPaid) : '',
        'Amount Owed': s.owed ? s.balance : 0,
        'Notes': c.notes || ''
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{wch:26},{wch:18},{wch:14},{wch:22},{wch:8},{wch:14},{wch:12},{wch:12},{wch:12},{wch:12},{wch:24}];
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName(rn));
  });

  if((data.oneOffJobs||[]).length){
    const jobRows = data.oneOffJobs.map(j=>({
      'Date': j.date ? fmtDate(j.date) : '',
      'Address': j.address || '',
      'Name': j.name || '',
      'Phone': j.phone || '',
      'Price': Number(j.price || 0),
      'Done': j.done ? 'Yes' : 'No',
      'Paid': j.paid ? 'Yes' : 'No',
      'Notes': j.notes || ''
    }));
    const jobsWs = XLSX.utils.json_to_sheet(jobRows);
    jobsWs['!cols'] = [{wch:12},{wch:26},{wch:18},{wch:14},{wch:8},{wch:8},{wch:8},{wch:24}];
    XLSX.utils.book_append_sheet(wb, jobsWs, safeSheetName('One-off Jobs'));
  }

  const filename = `round-book-${todayISO()}.xlsx`;

  if(navigator.canShare){
    try{
      const wbout = XLSX.write(wb, {bookType:'xlsx', type:'array'});
      const file = new File([wbout], filename, {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
      if(navigator.canShare({files:[file]})){
        await navigator.share({files:[file], title:'Round Book Export'});
        toast('Excel file shared');
        return;
      }
    }catch(e){
      if(e && e.name === 'AbortError') return;
      // fall through to classic download on any other failure
    }
  }

  XLSX.writeFile(wb, filename);
  toast('Excel file saved');
}

