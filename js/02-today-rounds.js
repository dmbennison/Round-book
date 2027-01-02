/* 02-today-rounds.js -- Today home tab, route order suggestion, round map, main render() dispatcher, and the Work hub.
   Part of Round Book's split JS bundle; loaded in numeric order from index.html. */

/* ---------- Today briefing ----------
   One screen pulling together everything worth checking first thing: who's
   due for a clean (same definition as the Rounds > Due list), which of those
   need a text before you arrive, any one-off jobs actually dated today (the tile
   only appears when there is one), and marketing follow-ups that have come due.
   Quotes needing follow-up are flagged and listed first in the Quotes list. */
// Everyone marked "text before you arrive" who's also due for a clean today,
// grouped by round (round names sorted, customers within a round sorted by
// how overdue they are) — used by both the Today screen and the "Text all"
// bulk-send screen so the two stay in sync.
// A "Text first" customer counts as already texted once a text-before-visit
// message has been logged AFTER their last clean. Tying it to the last clean
// (rather than a flat flag) means it resets by itself for the next visit, and
// stays set if the visit slips a few days — so nobody gets texted twice.
function textFirstSent(c){
  const lastClean = lastDateOf(c.cleanHistory);
  return (c.messageLog||[]).some(m => m.kind === 'textBefore' && (!lastClean || m.date > lastClean));
}
// The flag on a customer card: tap it to text just that customer. Turns into a
// green "Texted" tick once sent; tapping that asks before sending again.
function textFirstBadgeHtml(c){
  const base = 'border:none; font-family:inherit; cursor:pointer;';
  const tap = `event.stopPropagation(); textFirstTap('${c.id}')`;
  if(!isMobileNumber(c.phone)) return `<button class="badge anniversary" style="${base}" title="Text before you arrive — no mobile number saved" onclick="${tap}">📱 Text first</button>`;
  if(textFirstSent(c)) return `<button class="badge ok" style="${base}" title="Already texted — tap to send again" onclick="${tap}">✓ Texted</button>`;
  return `<button class="badge anniversary" style="${base}" title="Tap to text this customer now" onclick="${tap}">📱 Text first</button>`;
}
function textFirstTap(id){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  if(!isMobileNumber(c.phone)){ toast('No mobile number saved for this customer'); return; }
  if(textFirstSent(c)){
    const first = c.name ? c.name.trim().split(' ')[0] : 'This customer';
    appConfirm(`${first} has already been texted before this visit. Send another?`, {title:'Already texted', confirmLabel:'Send again', danger:false, onConfirm: () => sendBulkReminder(id, 'textBefore')});
    return;
  }
  sendBulkReminder(id, 'textBefore');
}
function textBeforeDueList(){
  const today = todayISO();
  const rounds = groupByRound(statCustomers());
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));
  const byRound = {};
  let all = [];
  roundNames.forEach(rn=>{
    const list = rounds[rn].filter(c=>{
      if(c.paused || !c.textBeforeVisit) return false;
      const s = custStatus(c);
      return s.cleanBadge && s.cleanBadge.type==='due';
    }).sort((a,b)=>{
      const daysDueOf = x => { const lc = lastDateOf(x.cleanHistory); return lc ? daysBetween(lc, today) : 0; };
      return daysDueOf(b) - daysDueOf(a);
    });
    if(list.length){ byRound[rn] = list; all = all.concat(list); }
  });
  return {byRound, all, unsent: all.filter(c=>!textFirstSent(c))};
}
// How many of the "text before visit" list are actually overdue rather than
// just due today. cleanBadge.type is 'due' for both cases (there's no separate
// 'overdue' badge type in the data model — see custStatus) — the distinction
// lives in the badge text ("Due today" vs "Due +N" / "Never cleaned").
function textBeforeOverdueCount(){
  return textBeforeDueList().unsent.filter(c=>{
    const s = custStatus(c);
    return s.cleanBadge && s.cleanBadge.type==='due' && s.cleanBadge.text !== 'Due today';
  }).length;
}

/* ---------- Today home tab ----------
   The app's landing screen: headline numbers only, each one tap away from the
   existing full screen that actually deals with it (Rounds > Due, Rounds >
   Text first, Rounds > Owed, Jobs, Quotes, Marketing) — kept as a dashboard
   rather than a repeat of those screens' own customer-by-customer lists. */
// Value of cleans and one-off jobs actually completed today — same figures
// as the Daily work done report, just for today specifically.
function valueOfWorkDoneToday(){
  const today = todayISO();
  let total = 0;
  statCustomers().forEach(c=>{
    (c.cleanHistory||[]).forEach(e=>{ if(e.date === today) total += Number(e.amount||0); });
  });
  (data.oneOffJobs||[]).forEach(j=>{
    if(j.done && j.date === today) total += Number(j.price||0);
  });
  return total;
}
// Total actually paid in today, across customer payments and paid one-off
// jobs — job amounts go through jobDiscountedTotal so a discounted job's
// payment matches what its receipt/invoice actually said, not the full price.
function valueOfPaymentsReceivedToday(){
  const today = todayISO();
  let total = 0;
  statCustomers().forEach(c=>{
    (c.paymentHistory||[]).forEach(p=>{ if(p.date === today) total += Number(p.amount||0); });
  });
  (data.oneOffJobs||[]).forEach(j=>{
    if(j.paid && j.paidDate === today) total += jobDiscountedTotal(j);
  });
  return total;
}
// How many of a single round's customers have been cleaned today — the
// progress figure shown next to the due count once that round is selected on
// the Today tab.
function cleanedTodayCountForRound(rn){
  const today = todayISO();
  return statCustomers().filter(c=>(c.round||'Unassigned')===rn && (c.cleanHistory||[]).some(e=>e.date===today)).length;
}
function renderTodayHome(main){
  const today = todayISO();
  const rounds = groupByRound(statCustomers());
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));

  // Reset the round the Today tab is tracking at the start of each new day —
  // the same in-memory state persists across re-renders within a day, but a
  // choice made yesterday shouldn't still be scoping today's numbers.
  if(todaySelectedRoundDate !== today){ todaySelectedRound = null; todaySelectedRoundDate = today; }

  let dueCustomers = [];
  const dueByRound = {};
  roundNames.forEach(rn=>{
    const dueCusts = rounds[rn].filter(c=>{
      const s = custStatus(c);
      return !c.paused && s.cleanBadge && s.cleanBadge.type==='due';
    });
    if(dueCusts.length) dueByRound[rn] = dueCusts;
    dueCustomers = dueCustomers.concat(dueCusts);
  });
  // Rounds with anyone due today, busiest first — the list on the hero you
  // pick a round to work from.
  const roundsWithDue = Object.keys(dueByRound).sort((a,b)=> dueByRound[b].length - dueByRound[a].length);

  // A selected round keeps showing (at 0 due) once fully cleaned rather than
  // disappearing from view — dueByRound only lists rounds with 1+ due, so a
  // fully-worked round just falls back to an empty array here, not a reset.
  const heroDueCusts = todaySelectedRound ? (dueByRound[todaySelectedRound]||[]) : dueCustomers;
  const heroCleanedToday = todaySelectedRound ? cleanedTodayCountForRound(todaySelectedRound) : null;
  const doneToday = valueOfWorkDoneToday();
  const paidToday = valueOfPaymentsReceivedToday();

  const textBefore = textBeforeDueList();
  const textBeforeOverdue = textBeforeOverdueCount();
  const todaysJobs = (data.oneOffJobs||[]).filter(j=>!j.done && j.date===today);
  // Paused customers owing for more than 120 days are left off this tile (they stay in the full Owed list).
  const owedCustomers = statCustomers().filter(c=>custStatus(c).owed && !hideFromTodayOwing(c));
  // Bucketed by how long the balance has been outstanding — see
  // daysSinceLastPayment for what "days" means when there's no per-invoice
  // tracking, just a running balance.
  let owed014 = 0, owed1430 = 0, owed30plus = 0;
  owedCustomers.forEach(c=>{
    const bal = custStatus(c).balance;
    const days = daysSinceLastPayment(c);
    if(days < 14) owed014 += bal;
    else if(days < 30) owed1430 += bal;
    else owed30plus += bal;
  });
  // On the wide iPad / computer layout the owing customers are listed under the Owing tile (right-hand column), most
  // overdue first, as the same cards as Rounds > Owed. Phones don't draw it (the tile opens the full Owed list).
  const owedListHtml = (typeof isWideSplitView === 'function' && isWideSplitView() && owedCustomers.length)
    ? `<div class="today-owed-list"><div class="section-label" style="margin:16px 2px 8px;">Owing (${owedCustomers.length})</div>${
        owedCustomers.slice().sort((a,b)=> (daysSinceLastPayment(b)-daysSinceLastPayment(a)) || (custStatus(b).balance-custStatus(a).balance))
          .map(c=>custCardHtml(c,'owed')).join('')}</div>` : '';
  // A note left on today in the Schedule tab (Commit keeps it in settings.dayNotes).
  const todayNote = (data.settings && data.settings.dayNotes && data.settings.dayNotes[today]) || '';
  // Start / Stop and the progress bar (02b-today-run.js): while a run is going the tiles are replaced by the day's list.
  const todayRunOn = !!todayRunState();
  const todayModel = todayListModel();
  const mEntry = todayMileageEntry();
  const mModel = mileageTileModel(mEntry);
  const mStartText = mModel.start != null ? mModel.start : 'Tap to log';
  const mFinishText = mModel.start != null ? (mModel.finish != null ? mModel.finish : 'Tap to log') : '—';
  const mTotalText = mModel.total.toFixed(1);

  // Wide screens (iPad sideways / computer): an optional view-only copy of the day's list, which takes the place of the Text and Mileage tiles (02b-today-run.js).
  const wideListHtml = (!todayRunOn && todayWideListOn()) ? todayReadOnlyListHtml(todayModel) : '';

  main.innerHTML = `
    ${(!todayRunOn && typeof dailyTextBannerHtml === 'function') ? dailyTextBannerHtml() : ''}
    ${todayRunOn ? '' : '<div class="today-cols"><div class="today-left">'}
    ${(!todayRunOn && typeof msgBannerHtml === 'function') ? msgBannerHtml(false) : ''}
    ${(!todayRunOn && typeof retentionBannerHtml === 'function') ? retentionBannerHtml() : ''}
    ${(!todayRunOn && todayNote) ? todayNoteHtml(todayNote) : ''}
    ${renderGettingStartedCard()}
    <div class="today-top${todayRunOn ? ' running' : ''}">
    ${(todayRunOn && typeof msgBannerHtml === 'function') ? msgBannerHtml(true) : ''}
    ${(todayRunOn && todayNote) ? todayNoteHtml(todayNote, true) : ''}
    <div class="today-hero${todayRunOn ? ' compact' : ''}">
      <div onclick="${todaySelectedRound ? `goToRoundDue('${escapeAttr(todaySelectedRound)}')` : `setTab('rounds'); setRoundsView('due');`}" style="cursor:pointer; display:flex; align-items:flex-start; justify-content:space-between; gap:14px;">
        <div>
          <div style="display:flex; align-items:baseline; gap:16px;">
            <div><div class="num">${heroDueCusts.length}</div><div class="lbl" style="margin-top:2px;">To do</div></div>
            ${(heroCleanedToday!=null || wideListHtml) ? `<div><div class="num" style="font-size:1.75rem;">${heroCleanedToday!=null ? heroCleanedToday : todayModel.done}</div><div class="lbl" style="margin-top:2px;">Done</div></div>` : ''}
          </div>
          ${todaySelectedRound ? `<div class="lbl" style="margin-top:8px; color:#fff;">${escapeHtml(todaySelectedRound)}</div>` : ''}
        </div>
        <div style="display:flex; align-items:flex-start; justify-content:flex-end; flex-wrap:wrap; gap:6px 18px; text-align:right; flex-shrink:0;">
          <div><div class="num" style="font-size:1.5rem;">${money(todayWorkValue(todayEligibleRows(null)))}</div><div class="lbl">Total</div></div>
          <div><div class="num" style="font-size:1.5rem;">${money(doneToday)}</div><div class="lbl">Cleaned</div></div>
          <div><div class="num" style="font-size:1.5rem;">${money(paidToday)}</div><div class="lbl">Paid</div></div>
        </div>
      </div>
      ${(roundsWithDue.length && !todayRunOn) ? `
        <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:16px; padding-top:14px; border-top:1px solid rgba(255,255,255,0.15);">
          ${roundsWithDue.map(rn=>`<span onclick="event.stopPropagation(); selectTodayRound('${escapeAttr(rn)}')" style="cursor:pointer; padding:6px 12px; border-radius:20px; font-size:0.75rem; font-weight:800; white-space:nowrap; ${rn===todaySelectedRound ? 'background:#fff; color:var(--navy);' : 'background:rgba(255,255,255,0.15); color:#fff;'}">${escapeHtml(rn)} · ${dueByRound[rn].length}</span>`).join('')}
        </div>
      ` : ''}
      ${todayProgressHtml(todayModel)}
    </div>
    ${todayRunBarHtml(todayRunOn)}
    </div>
    ${todayRunOn ? todayRunListHtml(todayModel) : wideListHtml ? wideListHtml : `<div class="today-grid">
      <div class="today-tile text-tile" onclick="setTab('rounds'); setRoundsView('text');">
        <div class="num">${textBefore.unsent.length}</div>
        <div class="lbl">Text before visit${textBeforeOverdue ? ` · ${textBeforeOverdue} overdue` : ''}</div>
      </div>
      <div class="today-tile mileage-tile" onclick="openMileageEntry();" style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px;">
        <div style="min-width:0;">
          <div style="font-size:0.8125rem; font-weight:800; color:var(--ink);">Mileage${mModel.trips > 1 ? ` · trip ${mModel.trips}` : ''}</div>
          <div style="display:flex; gap:18px; margin-top:6px;">
            <div><div class="lbl" style="font-size:0.625rem;">Start</div><div style="font-size:1.0625rem; font-weight:800; color:var(--ink); margin-top:2px;">${mStartText}</div></div>
            <div><div class="lbl" style="font-size:0.625rem;">Finish</div><div style="font-size:1.0625rem; font-weight:800; color:var(--ink); margin-top:2px;">${mFinishText}</div></div>
          </div>
        </div>
        ${mModel.hasDone ? `
        <div style="text-align:right; flex-shrink:0;">
          <div class="num" style="font-size:1.5rem;">${mTotalText}</div>
          <div class="lbl" style="margin-top:2px;">miles${mModel.trips > 1 ? ` · ${mModel.trips} trips` : ''}</div>
        </div>` : ''}
      </div>
      ${todaysJobs.length ? `<div class="today-tile jobs-tile" onclick="setTab('jobs');">
        <div class="num">${todaysJobs.length}</div>
        <div class="lbl">Job${todaysJobs.length===1?'':'s'} today</div>
      </div>` : ''}
    </div>
    </div><div class="today-right"><div class="today-owed">
      <div class="today-tile" onclick="setTab('rounds'); setRoundsView('owed');">
        <div class="num">${owedCustomers.length}</div>
        <div class="lbl">Customer${owedCustomers.length===1?'':'s'} owing</div>
        ${owedCustomers.length ? `
        <div style="display:flex; gap:10px; margin-top:16px;">
          <div style="flex:1; text-align:center;">
            <div class="lbl" style="font-size:0.6875rem;">0–14 days</div>
            <div style="font-size:1.5rem; font-weight:800; color:var(--ink); margin-top:4px;">${money(owed014)}</div>
          </div>
          <div style="flex:1; text-align:center; border-left:1px solid var(--line); border-right:1px solid var(--line);">
            <div class="lbl" style="font-size:0.6875rem;">14–30 days</div>
            <div style="font-size:1.5rem; font-weight:800; color:var(--ink); margin-top:4px;">${money(owed1430)}</div>
          </div>
          <div style="flex:1; text-align:center;">
            <div class="lbl" style="font-size:0.6875rem;">30+ days</div>
            <div style="font-size:1.5rem; font-weight:800; color:${owed30plus>0.005?'var(--red)':'var(--ink)'}; margin-top:4px;">${money(owed30plus)}</div>
          </div>
        </div>` : ''}
      </div>
      ${owedListHtml}
    </div></div></div>`}
  `;
}

/* ---------- mileage tracking ----------
   data.mileageLog: [{date, trips:[{id, start, end, desc}], start, end}] — one entry per day, holding any number of TRIPS, each with its
   own odometer start and end and an optional description (e.g. "Round 1", "Supplies", "Quote at Park Lane"). The day's miles are the total
   of its finished trips. start/end on the entry are just a copy of the FIRST trip, kept so an older copy of the app on another device still
   shows something; entries from before trips existed (just start/end) are read as a single trip by mileageTrips() and are upgraded the
   first time they are changed.
   Tapping the Today tile: with no trips it asks for a start reading; with a trip under way it asks for that trip's end reading; once every
   trip is finished it opens the list of today's trips, where you can add another, edit one, or remove one. */
function mileageNewId(){ return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
function mileageTrips(entry){
  if(!entry) return [];
  if(Array.isArray(entry.trips)) return entry.trips;
  if(entry.start != null || entry.end != null) return [{ id: 't1', start: entry.start, end: entry.end, desc: '' }];
  return [];
}
function mileageEnsureTrips(entry){ if(!Array.isArray(entry.trips)) entry.trips = mileageTrips(entry).map(t => Object.assign({}, t)); return entry.trips; }
function mileageMirror(entry){ const t = (entry.trips || [])[0]; entry.start = t ? t.start : null; entry.end = t ? t.end : null; }
function mileageTripMiles(t){ return (t && t.start != null && t.end != null && Number(t.end) >= Number(t.start)) ? Number(t.end) - Number(t.start) : 0; }
function mileageDayMiles(entry){ return mileageTrips(entry).reduce((n, t) => n + mileageTripMiles(t), 0); }
function mileageOpenTrip(entry){ return mileageTrips(entry).find(t => t.start != null && t.end == null) || null; }
function todayMileageEntry(){
  data.mileageLog = data.mileageLog || [];
  return data.mileageLog.find(e=>e.date===todayISO());
}
function mileageTileState(entry){
  entry = entry !== undefined ? entry : todayMileageEntry();
  if(!mileageTrips(entry).length) return 'start';
  if(mileageOpenTrip(entry)) return 'end';
  return 'done';
}
// What the Today tile shows: the trip under way (or the last one), and the day's total so far.
function mileageTileModel(entry){
  const trips = mileageTrips(entry);
  const cur = mileageOpenTrip(entry) || trips[trips.length - 1] || null;
  return { trips: trips.length, start: cur ? cur.start : null, finish: cur ? cur.end : null, total: mileageDayMiles(entry), hasDone: trips.some(t => t.end != null) };
}
// Picks up where the last finished trip ended (today, else the last logged day), so most of the time it's just confirming a number.
function mileageSuggestedStart(entry){
  const todays = mileageTrips(entry).filter(t => t.end != null);
  if(todays.length) return todays[todays.length - 1].end;
  const prior = (data.mileageLog || []).filter(e => e.date !== todayISO()).sort((a, b) => b.date.localeCompare(a.date));
  for(const e of prior){ const done = mileageTrips(e).filter(t => t.end != null); if(done.length) return done[done.length - 1].end; }
  return '';
}
// The last dozen different descriptions used, offered as suggestions when typing a new one.
function mileageRecentDescs(){
  const out = [];
  (data.mileageLog || []).slice().sort((a, b) => b.date.localeCompare(a.date)).forEach(e => {
    mileageTrips(e).slice().reverse().forEach(t => { const d = (t.desc || '').trim(); if(d && out.indexOf(d) < 0 && out.length < 12) out.push(d); });
  });
  return out;
}
function mileageDescFieldHtml(value){
  return `<label>What was this trip for? <span style="text-transform:none; font-weight:500; opacity:0.7;">(optional)</span></label>
    <input type="text" id="mileage_desc" maxlength="80" list="mileage_desc_list" value="${escapeAttr(value || '')}" placeholder="e.g. Round 1, supplies, quote visit">
    <datalist id="mileage_desc_list">${mileageRecentDescs().map(d => `<option value="${escapeAttr(d)}">`).join('')}</datalist>`;
}
function openMileageEntry(forceMode, tripId){
  const entry = todayMileageEntry();
  const state = mileageTileState(entry);
  if(!forceMode && state === 'done'){ openMileageSummary(); return; }
  const mode = forceMode || state;
  const trips = mileageTrips(entry);
  let trip = tripId ? (trips.find(t => t.id === tripId) || null) : (mode === 'end' ? mileageOpenTrip(entry) : null);
  if(mode === 'end' && !trip){ toast('Log a start reading first'); return; }
  const n = trip ? trips.indexOf(trip) + 1 : trips.length + 1;
  // "day" wording while it is the only trip of the day, "trip N" once there is more than one
  const title = mode === 'start' ? ((trip ? trips.length === 1 : trips.length === 0) ? 'Start of day mileage' : 'Start of trip ' + n) : (trips.length === 1 ? 'End of day mileage' : 'End of trip ' + n);
  const value = mode === 'start' ? (trip ? trip.start : mileageSuggestedStart(entry)) : (trip.end != null ? trip.end : '');
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">${title}</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <label style="margin-top:0;">Odometer reading now</label>
    <input type="number" id="mileage_input" inputmode="decimal" step="0.1" min="0" value="${value}" placeholder="e.g. 45210">
    ${mode === 'end' ? `<p style="color:var(--ink-muted); font-size:0.75rem; margin:6px 2px 0; line-height:1.5;">Started at ${trip.start}.</p>` : ''}
    ${mileageDescFieldHtml(trip ? trip.desc : '')}
    <div class="form-actions">
      <button class="btn-primary" onclick="saveMileageEntry('${mode}', '${trip ? trip.id : ''}')">Save</button>
    </div>
    ${trips.length >= 1 && !(mode === 'end' && trips.length === 1) ? `<button class="btn-open" style="width:100%; margin-top:10px;" onclick="openMileageSummary()">See today's trips</button>` : ''}
  `, () => setTab('today'));
}
function saveMileageEntry(mode, tripId){
  const raw = document.getElementById('mileage_input').value;
  const val = parseFloat(raw);
  if(raw === '' || isNaN(val) || val < 0){ toast('Enter a valid mileage reading'); return; }
  const desc = ((document.getElementById('mileage_desc') || {}).value || '').trim().slice(0, 80);
  data.mileageLog = data.mileageLog || [];
  const today = todayISO();
  const existing = data.mileageLog.find(e => e.date === today);
  const entry = existing || { date: today, trips: [], start: null, end: null }; // only added to the log once the reading is accepted
  const trips = mileageEnsureTrips(entry);
  let msg;
  if(mode === 'start'){
    const trip = tripId ? trips.find(t => t.id === tripId) : null;
    if(trip){
      if(trip.end != null && val > trip.end){ toast('Start reading should not be more than the end reading'); return; }
      trip.start = val; trip.desc = desc;
      msg = 'Trip updated';
    } else {
      const prevEnd = trips.filter(t => t.end != null).reduce((m, t) => Math.max(m, t.end), -1);
      if(val < prevEnd){ toast('That is lower than your last reading today (' + prevEnd + ')'); return; }
      trips.push({ id: mileageNewId(), start: val, end: null, desc });
      msg = trips.length > 1 ? 'Trip ' + trips.length + ' started' : 'Start mileage logged';
    }
  } else {
    const trip = tripId ? trips.find(t => t.id === tripId) : mileageOpenTrip(entry);
    if(!trip){ toast('Log a start reading first'); return; }
    if(val < trip.start){ toast('End mileage should be more than the start reading'); return; }
    trip.end = val; trip.desc = desc;
    msg = `${(val - trip.start).toFixed(1)} miles logged` + (trips.length > 1 ? ` (${mileageDayMiles(entry).toFixed(1)} today)` : ' for today');
  }
  if(!existing) data.mileageLog.push(entry);
  mileageMirror(entry);
  saveData();
  toast(msg);
  closeSheet();
  render();
}
function openMileageSummary(){
  const entry = todayMileageEntry();
  const trips = mileageTrips(entry);
  if(!trips.length){ openMileageEntry('start'); return; }
  const open = mileageOpenTrip(entry);
  const rows = trips.map((t, i) => `
    <div style="display:flex; align-items:center; gap:10px; padding:10px 12px; margin-bottom:6px; border-radius:10px; background:var(--bg);">
      <div style="flex:1; min-width:0; font-size:0.8125rem;"><b style="overflow-wrap:anywhere;">${escapeHtml(t.desc || 'Trip ' + (i + 1))}</b>
        <div style="color:var(--ink-muted); font-size:0.75rem; margin-top:2px;">${escapeHtml(String(t.start))} → ${t.end != null ? escapeHtml(String(t.end)) : 'in progress'}</div></div>
      <div style="font-weight:800; font-size:0.875rem; flex:none;">${t.end != null ? mileageTripMiles(t).toFixed(1) + ' mi' : '–'}</div>
      <button class="btn-open" style="padding:7px 12px; width:auto; flex:none; margin:0;" onclick="openMileageTrip('${t.id}')">Edit</button>
    </div>`).join('');
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Today's mileage</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <div class="summary-overall" style="margin-bottom:14px;">
      <div class="stat"><div class="num">${trips.length}</div><div class="lbl">Trip${trips.length === 1 ? '' : 's'}</div></div>
      <div class="stat"><div class="num">${mileageDayMiles(entry).toFixed(1)}</div><div class="lbl">Miles</div></div>
    </div>
    ${rows}
    ${open
      ? `<button class="btn-primary" style="width:100%; margin:8px 0 14px;" onclick="openMileageEntry('end')">Finish the current trip</button>`
      : `<button class="btn-primary" style="width:100%; margin:8px 0 14px;" onclick="openMileageEntry('start')">Add another trip</button>`}
    <button class="btn-danger-text" onclick="clearTodayMileage()">Clear today's mileage</button>
  `, () => setTab('today'));
}
// One trip: change its readings or description, or remove it.
function openMileageTrip(tripId){
  const entry = todayMileageEntry();
  const trips = mileageTrips(entry);
  const t = trips.find(x => x.id === tripId);
  if(!t){ openMileageSummary(); return; }
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Trip ${trips.indexOf(t) + 1}</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <label style="margin-top:0;">Start reading</label>
    <input type="number" id="mt_start" inputmode="decimal" step="0.1" min="0" value="${t.start != null ? t.start : ''}">
    <label>End reading <span style="text-transform:none; font-weight:500; opacity:0.7;">(leave empty if the trip is still going)</span></label>
    <input type="number" id="mt_end" inputmode="decimal" step="0.1" min="0" value="${t.end != null ? t.end : ''}">
    ${mileageDescFieldHtml(t.desc)}
    <div class="form-actions">
      <button class="btn-primary" onclick="saveMileageTrip('${t.id}')">Save</button>
    </div>
    <button class="btn-danger-text" onclick="deleteMileageTrip('${t.id}')">Remove this trip</button>
  `, () => setTab('today'));
}
function saveMileageTrip(tripId){
  const entry = todayMileageEntry();
  const trip = entry && mileageEnsureTrips(entry).find(x => x.id === tripId);
  if(!trip) return;
  const rs = document.getElementById('mt_start').value, re = document.getElementById('mt_end').value;
  const start = parseFloat(rs), end = re === '' ? null : parseFloat(re);
  if(rs === '' || isNaN(start) || start < 0){ toast('Enter a valid start reading'); return; }
  if(end !== null && (isNaN(end) || end < start)){ toast('End mileage should be more than the start reading'); return; }
  trip.start = start; trip.end = end;
  trip.desc = ((document.getElementById('mileage_desc') || {}).value || '').trim().slice(0, 80);
  mileageMirror(entry);
  saveData();
  toast('Trip saved');
  render();
  openMileageSummary();
}
function deleteMileageTrip(tripId){
  appConfirm('Remove this trip?', { title: 'Remove trip', confirmLabel: 'Remove', onConfirm: () => {
    const entry = todayMileageEntry();
    if(!entry) return;
    const trips = mileageEnsureTrips(entry);
    entry.trips = trips.filter(t => t.id !== tripId);
    if(!entry.trips.length) data.mileageLog = data.mileageLog.filter(e => e !== entry); else mileageMirror(entry);
    saveData();
    toast('Trip removed');
    render();
    if(todayMileageEntry()) openMileageSummary(); else closeSheet();
  }});
}
function clearTodayMileage(){
  appConfirm("Clear all of today's mileage?", {title:'Clear mileage', confirmLabel:'Clear', onConfirm: () => {
    const today = todayISO();
    data.mileageLog = (data.mileageLog||[]).filter(e=>e.date!==today);
    saveData();
    toast('Cleared');
    closeSheet();
    render();
  }});
}
// Catches the case where a trip's start reading was logged on some earlier day but
// the app was never opened again that evening to log the end reading — asks
// for it the next time the app opens, rather than leaving that day's
// mileage (and the tax allowance calculated from it) permanently missing.
function maybeShowMissingMileagePrompt(){
  const today = todayISO();
  const openEntry = (data.mileageLog||[])
    .filter(e => e.date !== today && mileageOpenTrip(e))
    .sort((a,b)=> b.date.localeCompare(a.date))[0];
  if(!openEntry) return false;
  openMissingMileagePrompt(openEntry, mileageOpenTrip(openEntry));
  return true;
}
// The date (and trip) the "Missing end mileage" sheet is asking about, while it's open (else null). Lets live sync
// merge underneath it and lets it close itself if the other device has already supplied the reading.
let missingMileageSheetDate = null;
let missingMileageTripId = null;
function refreshMissingMileagePrompt(){
  if(!missingMileageSheetDate) return;
  const e = (data.mileageLog || []).find(x => x.date === missingMileageSheetDate);
  const t = e && mileageTrips(e).find(x => x.id === missingMileageTripId);
  if(t && t.start != null && t.end == null) return; // still genuinely missing
  closeSheet();
  toast('End mileage was already logged on another device');
}
function openMissingMileagePrompt(entry, trip){
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Missing end mileage</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 16px; line-height:1.5;">You logged a start reading of <b>${trip.start}</b>${trip.desc ? ` for “${escapeHtml(trip.desc)}”` : ''} on ${fmtDate(entry.date)} but never logged an end reading for that trip. Enter it now so that day's mileage is counted.</p>
    <label style="margin-top:0;">End of trip odometer reading</label>
    <input type="number" id="missing_mileage_input" inputmode="decimal" step="0.1" min="${trip.start}" placeholder="e.g. 45260">
    <div class="form-actions">
      <button class="btn-primary" onclick="saveMissingMileageEntry('${entry.date}', '${trip.id}')">Save</button>
    </div>
    <button class="btn-danger-text" onclick="closeSheet()">I'll do it later</button>
  `, () => { missingMileageSheetDate = null; missingMileageTripId = null; });
  missingMileageSheetDate = entry.date; // after openSheet, which clears any earlier sheet's callbacks
  missingMileageTripId = trip.id;
}
function saveMissingMileageEntry(date, tripId){
  const raw = document.getElementById('missing_mileage_input').value;
  const val = parseFloat(raw);
  const entry = (data.mileageLog||[]).find(e=>e.date===date);
  if(!entry) return;
  const trip = mileageEnsureTrips(entry).find(t => t.id === tripId) || mileageOpenTrip(entry);
  if(!trip) return;
  if(raw === '' || isNaN(val) || val < trip.start){ toast('End mileage should be more than the start reading'); return; }
  trip.end = val;
  mileageMirror(entry);
  saveData();
  toast(`${(val-trip.start).toFixed(1)} miles logged for ${fmtDate(date)}`);
  closeSheet();
  render();
  maybeShowMissingMileagePrompt(); // another trip may still be missing its end reading
}

function quoteNeedsFollowUp(q, today){
  today = today || todayISO();
  if(!q || q.status !== 'pending' || !q.date) return false;
  const followUpDays = q.followUpDays != null ? q.followUpDays : 7;
  // Each chase already sent (quoteFollowUpCount, bumped by sendQuoteText) widens
  // the window before the next one's due — so a quote just followed up on
  // doesn't immediately show as needing another one the very next day.
  const dueAfter = followUpDays * (1 + (q.quoteFollowUpCount||0));
  return daysBetween(q.date, today) >= dueAfter;
}
function quotesNeedingFollowUp(){
  const today = todayISO();
  return (data.quotes||[]).filter(q => quoteNeedsFollowUp(q, today));
}

// A pending marketing action (a call to make, a text to send again) is only
// "due" for the banner once it has a follow-up date that's arrived — an action
// with no date set (or already marked done) doesn't nag until one is actually due.
function marketingFollowUpsDue(){
  const today = todayISO();
  return data.customers.filter(c =>
    c.marketingNextAction !== 'none' && !c.marketingActionDone &&
    c.marketingFollowUpDate && c.marketingFollowUpDate <= today
  );
}
function dismissMarketingFollowUp(){ marketingFollowUpDismissed = true; renderMarketingFollowUpBanner(); }
function renderMarketingFollowUpBanner(){
  const el = document.getElementById('marketingFollowUpBanner');
  if(!el) return;
  if(marketingFollowUpDismissed){ el.innerHTML = ''; return; }
  const due = marketingFollowUpsDue();
  if(!due.length){ el.innerHTML = ''; return; }
  const first = due[0];
  const actionLabel = (MARKETING_ACTION_OPTIONS[first.marketingNextAction] || '').toLowerCase();
  const label = due.length === 1
    ? `📣 Follow up with ${first.address||first.name||'a customer'} — ${actionLabel}`
    : `📣 ${due.length} marketing follow-ups are due`;
  el.innerHTML = `<div style="background:var(--blue-dim); color:var(--blue-deep); border-radius:12px; padding:11px 14px; margin:0 14px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:0.8125rem; font-weight:700;">
    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(label)}</span>
    <span style="display:flex; gap:8px; flex-shrink:0; align-items:center;">
      <button onclick="setTab('marketing'); dismissMarketingFollowUp();" style="background:var(--blue-deep); color:#fff; border:none; border-radius:8px; padding:6px 10px; font-weight:800; font-size:0.7812rem;">View</button>
      <button onclick="dismissMarketingFollowUp()" style="background:none; border:none; color:var(--blue-deep); font-weight:800; font-size:1rem; line-height:1; padding:0 2px;">✕</button>
    </span>
  </div>`;
}

function jobAnniversariesToday(){
  const today = todayISO();
  return (data.oneOffJobs||[]).map(j=>{
    const years = jobAnniversaryInfo(j, today);
    return years ? Object.assign({}, j, { anniversaryYears: years }) : null;
  }).filter(Boolean);
}
function dismissJobAnniversary(){ jobAnniversaryDismissed = true; renderJobAnniversaryBanner(); }
function renderJobAnniversaryBanner(){
  const el = document.getElementById('jobAnniversaryBanner');
  if(!el) return;
  if(jobAnniversaryDismissed){ el.innerHTML = ''; return; }
  const jobs = jobAnniversariesToday();
  if(!jobs.length){ el.innerHTML = ''; return; }
  const first = jobs[0];
  const yrLabel = y => `${y} year${y===1?'':'s'}`;
  const label = jobs.length === 1
    ? `🎉 ${yrLabel(first.anniversaryYears)} since the job at ${first.address||first.name||'this address'} — worth a follow-up?`
    : `🎉 ${jobs.length} one-off jobs are now 365+ days old — worth a follow-up?`;
  el.innerHTML = `<div style="background:var(--blue-dim); color:var(--blue-deep); border-radius:12px; padding:11px 14px; margin:0 14px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:0.8125rem; font-weight:700;">
    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(label)}</span>
    <span style="display:flex; gap:8px; flex-shrink:0; align-items:center;">
      <button onclick="setTab('jobs'); dismissJobAnniversary();" style="background:var(--blue-deep); color:#fff; border:none; border-radius:8px; padding:6px 10px; font-weight:800; font-size:0.7812rem;">View</button>
      <button onclick="dismissJobAnniversary()" style="background:none; border:none; color:var(--blue-deep); font-weight:800; font-size:1rem; line-height:1; padding:0 2px;">✕</button>
    </span>
  </div>`;
}
function renderImportReviewBanner(){
  const el = document.getElementById('importReviewBanner');
  if(!el) return;
  if(importReviewDismissed){ el.innerHTML = ''; return; }
  const count = data.customers.filter(c => (c.round||'Unassigned') === IMPORT_HOLDING_ROUND).length;
  if(!count){ el.innerHTML = ''; return; }
  const label = `📥 ${count} imported customer${count===1?'':'s'} waiting to be checked and assigned to a round`;
  el.innerHTML = `<div style="background:var(--blue-dim); color:var(--blue-deep); border-radius:12px; padding:11px 14px; margin:0 14px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:0.8125rem; font-weight:700;">
    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(label)}</span>
    <span style="display:flex; gap:8px; flex-shrink:0; align-items:center;">
      <button onclick="setTab('rounds'); openRound(IMPORT_HOLDING_ROUND); dismissImportReview();" style="background:var(--blue-deep); color:#fff; border:none; border-radius:8px; padding:6px 10px; font-weight:800; font-size:0.7812rem;">Review</button>
      <button onclick="dismissImportReview()" style="background:none; border:none; color:var(--blue-deep); font-weight:800; font-size:1rem; line-height:1; padding:0 2px;">✕</button>
    </span>
  </div>`;
}
function dismissImportReview(){ importReviewDismissed = true; renderImportReviewBanner(); }

// In route order. A round that runs over several visit days comes out grouped by day (all of Day 1, then all
// of Day 2…), each day in its own route order — whatever order numbers people happen to carry, so the days
// can never be shown mixed up (and every list, print and export that goes through here agrees).
function sortByRoute(custs){
  return custs.slice().sort((a,b)=>{
    const da = a.visitDay || 1, db = b.visitDay || 1;
    if(da !== db) return da - db;
    const oa = a.order!=null ? a.order : 9999;
    const ob = b.order!=null ? b.order : 9999;
    return oa-ob || (a.address||'').localeCompare(b.address||'');
  });
}
function roundDaysUsed(custs){
  return Array.from(new Set(custs.map(c=>c.visitDay||1))).sort((a,b)=>a-b);
}
/* ---------- "what the list is showing" ----------
   The round screen can be narrowed by Day (1-5) and by All / Due / Owed. The map,
   Suggest a route order, directions and Reorder all work from exactly that same
   set — so what you see in the list is what you map, route and re-order. */
// Due now, or already cleaned today. Once cleaned, a customer drops out of "due"
// straight away — but they stay in this view for the rest of the day, so you can
// still see everyone you've worked through without them vanishing mid-round. They
// naturally drop off tomorrow once lastClean no longer matches today.
function roundDuePredicate(c){
  const s = custStatus(c);
  const dueNow = s.cleanBadge && s.cleanBadge.type==='due';
  const cleanedToday = s.lastClean === todayISO();
  return !c.paused && (dueNow || cleanedToday);
}
/* ---------- coming up: due in the next 7 days ----------
   The Due views show who is due now, and below that who will be due in the next 7 days (tomorrow up to a week ahead), so the week can
   be planned. "Due date" is the same one the rest of the app uses (nextDueISO: a date set in the Schedule, else the calculated one);
   a customer deferred to a later date counts from that date; a first clean booked in the Schedule counts too. Paused customers never
   do, and neither does anyone already due, who is in the list above. */
const DUE_SOON_DAYS = 7;
function dueSoonISO(c){
  if(!c || c.paused) return null;
  const s = custStatus(c);
  if(s.cleanBadge && s.cleanBadge.type === 'due') return null;
  let d = nextDueISO(c);
  if(c.deferUntil && c.deferUntil > todayISO() && (!d || c.deferUntil > d)) d = c.deferUntil;
  if(!d) return null;
  const ahead = daysBetween(todayISO(), d);
  return (ahead >= 1 && ahead <= DUE_SOON_DAYS) ? d : null;
}
// Soonest first; the route order breaks ties (sortByRoute keeps each round's own order).
function dueSoonList(custs){
  return sortByRoute(custs).map(c => ({ c, d: dueSoonISO(c) })).filter(x => x.d)
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
}
// "Tomorrow" or "Wed 16 Dec".
function dueSoonLabel(iso){
  if(daysBetween(todayISO(), iso) === 1) return 'tomorrow';
  return isoToDate(iso).toLocaleDateString('en-GB', { weekday:'short', day:'numeric', month:'short' });
}
// The heading, cards and total for a list from dueSoonList. byRound: group under each round's name (the main Due view).
function dueSoonSectionHtml(list, byRound){
  if(!list.length) return '';
  let html = `<div class="section-label" style="margin:22px 2px 2px;">Coming up · next ${DUE_SOON_DAYS} days</div>
    <div style="font-size:0.75rem; color:var(--ink-muted); margin:0 2px 6px;">Not due yet.${byRound ? ' By round, soonest first.' : ' Soonest first.'}</div>`;
  const card = x => custCardHtml(x.c, 'due', { soon: x.d });
  if(byRound){
    const names = [];
    list.forEach(x => { const rn = x.c.round || 'Unassigned'; if(names.indexOf(rn) === -1) names.push(rn); });
    names.sort((a, b) => a.localeCompare(b)).forEach(rn => {
      const items = list.filter(x => (x.c.round || 'Unassigned') === rn);
      html += `<div class="round-group-header" style="display:flex; align-items:center; margin:14px 2px 8px;">
        <div class="section-label" style="margin:0; cursor:pointer;" onclick="goToRoundDue('${escapeAttr(rn)}')">${escapeHtml(rn)} <span style="font-weight:600; color:var(--ink-muted); text-transform:none; letter-spacing:0;">(${items.length})</span></div>
      </div>` + items.map(card).join('');
    });
  } else {
    html += list.map(card).join('');
  }
  const total = list.reduce((sum, x) => sum + Number(x.c.price || 0), 0);
  return html + listTotalHtml(`${list.length} coming up · ${money(total)}`);
}
// In route order, grouped by day. (The Owed view displays its own oldest-first sort within each day.)
function roundScopeList(rn){
  let list = sortByRoute(data.customers.filter(c=>(c.round||'Unassigned')===rn));
  if(roundDaysUsed(list).length > 1 && roundDayFilter !== 'all'){
    list = list.filter(c=>(c.visitDay||1) === roundDayFilter);
  }
  if(roundFilterMode === 'due') list = list.filter(roundDuePredicate);
  else if(roundFilterMode === 'owed') list = list.filter(c=>custStatus(c).owed && matchesOwedAgeFilter(c));
  return list;
}
// The order the Reorder screen shows: when a round runs over several visit days and more than one day
// is on screen, the rows are grouped by day (Day 1, then Day 2…) — each day has its own route, so moving
// a customer only ever means moving them within their own day. (Interleaved by order number, a move
// past someone from another day changed nothing, so it looked like it "snapped back".)
function roundReorderList(rn){
  const list = roundScopeList(rn);
  if(roundDaysUsed(list).length <= 1) return list;
  return list.map((c,i)=>({c,i})).sort((a,b)=>((a.c.visitDay||1)-(b.c.visitDay||1)) || (a.i-b.i)).map(x=>x.c);
}
// e.g. "Due · Day 2" — empty when nothing is filtered.
function roundScopeLabel(rn){
  const parts = [];
  const full = data.customers.filter(c=>(c.round||'Unassigned')===rn);
  if(roundDaysUsed(full).length > 1 && roundDayFilter !== 'all') parts.push('Day ' + roundDayFilter);
  if(roundFilterMode === 'due') parts.push('Due');
  else if(roundFilterMode === 'owed') parts.push('Owed');
  return parts.join(' · ');
}
// Gives the customers in `ordered` (any subset of one round) a new relative order
// while everyone NOT in the subset keeps exactly the place they had: the subset's
// members simply swap among the positions they already occupied. This is done one
// visit day at a time, so a customer can never be shuffled into another day's stretch
// of the route. Then the whole round is renumbered 0,1,2… so no two customers ever
// share an order number.
function reorderRoundSubset(rn, ordered){
  const full = sortByRoute(data.customers.filter(c=>(c.round||'Unassigned')===rn));
  const inRound = new Set(full.map(c=>c.id));
  ordered = ordered.filter(c=>inRound.has(c.id));
  const ids = new Set(ordered.map(c=>c.id));
  const result = full.slice();
  new Set(ordered.map(c=>c.visitDay || 1)).forEach(day => {
    const slots = [];
    full.forEach((c,i)=>{ if(ids.has(c.id) && (c.visitDay||1) === day) slots.push(i); });
    ordered.filter(c=>(c.visitDay||1) === day).forEach((c,k)=>{ result[slots[k]] = c; });
  });
  result.forEach((c,i)=>{ c.order = i; });
}
// The Day / All-Due-Owed filter buttons, shared by the list view and the Reorder view.
function roundFilterBarsHtml(daysUsed, spansMultipleDays){
  let html = '';
  if(spansMultipleDays){
    html += `<div class="seg-row">
      <button class="seg-btn ${roundDayFilter==='all'?'active':''}" onclick="setRoundDayFilter('all')">All</button>
      ${daysUsed.map(d=>`<button class="seg-btn ${roundDayFilter===d?'active':''}" onclick="setRoundDayFilter(${d})">Day ${d}</button>`).join('')}
    </div>`;
  }
  html += `<div class="seg-row">
    <button class="seg-btn seg-btn-sm ${roundFilterMode==='all'?'active':''}" onclick="setRoundFilterMode('all')">All</button>
    <button class="seg-btn seg-btn-sm ${roundFilterMode==='due'?'active':''}" onclick="setRoundFilterMode('due')">Due</button>
    <button class="seg-btn seg-btn-sm ${roundFilterMode==='owed'?'active':''}" onclick="setRoundFilterMode('owed')">Owed</button>
    ${reorderMode ? '' : `<button class="seg-btn seg-btn-sm ${roundFilterMode==='prices'?'active':''}" onclick="setRoundFilterMode('prices')">Prices</button>`}
  </div>`;
  if(roundFilterMode === 'owed'){
    html += `<div class="seg-row">
      <button class="seg-btn seg-btn-sm ${owedAgeFilter==='all'?'active':''}" onclick="setOwedAgeFilter('all')">All</button>
      <button class="seg-btn seg-btn-sm ${owedAgeFilter==='0-14'?'active':''}" onclick="setOwedAgeFilter('0-14')">0–14 days</button>
      <button class="seg-btn seg-btn-sm ${owedAgeFilter==='14-30'?'active':''}" onclick="setOwedAgeFilter('14-30')">14–30 days</button>
      <button class="seg-btn seg-btn-sm ${owedAgeFilter==='30+'?'active':''}" onclick="setOwedAgeFilter('30+')">30+ days</button>
    </div>`;
  }
  return html;
}
/* ---------- the Prices view of a round ----------
   Next to All / Due / Owed in a round: every customer in it, just their address, price and last price review date. Tap one to change
   their date; "Set for whole round" changes it for everyone in the round at once. The date is the same "last price review" date as on
   the customer's own screen (setLastPriceReviewDate), and amber means 12+ months since the last price increase. */
function roundPricesHtml(rn, list, allInRound, byDay){
  if(!allInRound.length) return emptyState('customers');
  const head = `<div style="display:flex; align-items:center; justify-content:space-between; gap:10px; margin:2px 2px 10px;">
    <div style="font-size:0.75rem; color:var(--ink-muted); line-height:1.4;">Tap a customer to change their price review date.</div>
    <button class="btn-open" style="width:auto; padding:8px 12px; font-size:0.75rem; font-weight:800; flex-shrink:0; background:var(--blue-dim); color:var(--blue-deep);" onclick="openRoundPriceDateAll()">Set for whole round</button>
  </div>`;
  if(!list.length) return head + emptyState('filter');
  const cols = `<div style="display:flex; justify-content:space-between; gap:10px; margin:0 6px 6px; font-size:0.6875rem; font-weight:800; letter-spacing:0.04em; text-transform:uppercase; color:var(--ink-muted);"><span>Address</span><span style="text-align:right;">Price · last review</span></div>`;
  let lastDay = null;
  const rows = list.map(c => {
    const last = getLastPriceIncreaseDate(c);
    const old = needsPriceReview(c);
    let divider = '';
    if(byDay && (c.visitDay||1) !== lastDay){ lastDay = c.visitDay||1; divider = `<div class="day-divider">Day ${lastDay}</div>`; }
    return divider + `<div class="cust-card" role="button" tabindex="0" onclick="openRoundPriceDate('${c.id}')" style="display:flex; align-items:center; gap:10px; padding:12px 14px; margin-bottom:8px; cursor:pointer;${c.paused ? ' opacity:0.65;' : ''}">
      <div style="flex:1; min-width:0;">
        <div class="cust-addr" style="font-size:0.9375rem; font-weight:800;">${escapeHtml(c.address || c.name || 'No address')}</div>
        ${c.paused ? `<div style="font-size:0.6875rem; font-weight:700; color:var(--ink-muted); margin-top:2px;">Paused</div>` : ''}
      </div>
      <div style="text-align:right; flex-shrink:0;">
        <div style="font-weight:800; font-size:0.9375rem;">${money(c.price || 0)}</div>
        <div style="font-size:0.75rem; font-weight:700; margin-top:2px; color:${old ? 'var(--amber)' : 'var(--ink-muted)'};">${last ? (old ? '📈 ' : '') + fmtDate(last) : 'Not set'}</div>
      </div>
    </div>`;
  }).join('');
  const active = list.filter(c => !c.paused);
  const total = active.reduce((sum,c) => sum + Number(c.price||0), 0);
  return head + cols + rows + listTotalHtml(`${active.length} customer${active.length === 1 ? '' : 's'} · ${money(total)}`);
}
function openRoundPriceDate(id){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  const last = getLastPriceIncreaseDate(c);
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Price review date</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <div style="margin:0 2px 14px;">
      <div style="font-weight:800;">${escapeHtml(c.address || c.name || 'Customer')}</div>
      <div style="color:var(--ink-muted); font-size:0.8125rem; margin-top:2px;">${money(c.price || 0)} · ${last ? 'last reviewed ' + fmtDate(last) : 'no review date yet'}</div>
    </div>
    <label style="margin-top:0;">Last price review</label>
    <input type="date" id="rpd_date" value="${last || todayISO()}" max="${todayISO()}">
    <div class="form-actions">
      <button class="btn-primary" onclick="saveRoundPriceDate('${c.id}')">Save</button>
    </div>
  `);
}
function saveRoundPriceDate(id){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  const d = (document.getElementById('rpd_date') || {}).value;
  if(!d){ toast('Please choose a date'); return; }
  if(!setLastPriceReviewDate(c, d)){ toast(`Not changed: their price history shows a later price change (${fmtDate(getLastPriceIncreaseDate(c))})`); return; }
  saveData(); closeSheet(); render();
  toast(`Price review date set to ${fmtDate(d)}`);
}
// "Whole round" is everyone in the round, whichever day or filter is showing. (The round is the one open: currentRound.)
function openRoundPriceDateAll(){
  const rn = currentRound;
  const list = data.customers.filter(c=>(c.round||'Unassigned')===rn);
  if(!rn || !list.length) return;
  const paused = list.filter(c=>c.paused).length;
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Whole round</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 14px; line-height:1.5;">Sets the last price review date for all <b>${list.length}</b> customer${list.length === 1 ? '' : 's'} in <b>${escapeHtml(rn)}</b>${paused ? ` (including ${paused} paused)` : ''}. Each customer’s own date is replaced.</p>
    <label style="margin-top:0;">Last price review</label>
    <input type="date" id="rpda_date" value="${todayISO()}" max="${todayISO()}">
    <div class="form-actions">
      <button class="btn-primary" onclick="confirmRoundPriceDateAll()">Set for ${list.length} customer${list.length === 1 ? '' : 's'}</button>
    </div>
  `);
}
function confirmRoundPriceDateAll(){
  const rn = currentRound;
  const d = (document.getElementById('rpda_date') || {}).value;
  if(!d){ toast('Please choose a date'); return; }
  const n = data.customers.filter(c=>(c.round||'Unassigned')===rn).length;
  appConfirm(`Set the price review date to ${fmtDate(d)} for all ${n} customer${n === 1 ? '' : 's'} in ${rn}? Their own dates will be replaced.`, {
    title: 'Whole round', confirmLabel: 'Set date', danger: false,
    onConfirm: () => {
      const list = data.customers.filter(c=>(c.round||'Unassigned')===rn);
      const left = list.filter(c => !setLastPriceReviewDate(c, d));
      saveData(); render();
      const done = list.length - left.length;
      if(!left.length){ closeSheet(); toast(`Price review date set to ${fmtDate(d)} for ${list.length} customer${list.length === 1 ? '' : 's'}`); return; }
      // Rare: a customer whose price history has a later price change keeps it, so say who, rather than leave it unmentioned.
      openSheet(`
        <div class="sheet-head">
          <h2 style="flex:1; min-width:0;">Whole round</h2>
          <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
        </div>
        <p style="margin:0 2px 12px; line-height:1.5;">Price review date set to <b>${fmtDate(d)}</b> for <b>${done}</b> of ${list.length}.</p>
        <p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 8px; line-height:1.5;">These ${left.length} were left as they were, because their price history shows a later price change:</p>
        <ul class="hist-list">${left.map(c => `<li>${escapeHtml(c.address || c.name || 'Customer')} <span style="color:var(--ink-muted); font-weight:500;">— ${fmtDate(getLastPriceIncreaseDate(c))}</span></li>`).join('')}</ul>
        <div class="form-actions"><button class="btn-primary" onclick="closeSheet()">OK</button></div>
      `);
    }
  });
}

/* ---------- Reorder: Day menu and Sort ----------
   In Reorder each customer has a Day menu (Day 1 to 5) for the day they are visited on. The Sort menu changes how the list is laid out,
   without touching the saved route: My route order (the usual, and the only one you can drag), Last cleaned (longest ago first, someone
   never cleaned at the top) or Due (everyone due now, soonest/most overdue first, then everyone due in the next 7 days). Each day stays
   in its own group. A sorted list is for looking, planning and changing days; "Use this order for my route" saves it as the route
   (reorderRoundSubset, so everyone not shown keeps their place). */
function setVisitDay(id, day){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  const d = Math.max(1, Math.min(5, parseInt(day, 10) || 1));
  if((c.visitDay || 1) === d) return;
  c.visitDay = d;
  saveData();
  render();
}
function setReorderSort(mode){ reorderSort = (mode === 'cleaned' || mode === 'due') ? mode : 'route'; render(); }
// Why a customer is in the Due sort, and the date to sort on: overdue / due today (their due date), never cleaned (first), or due in the next 7 days.
function reorderDueInfo(c){
  if(!c || c.paused) return null;
  const s = custStatus(c), today = todayISO();
  if(s.cleanBadge && s.cleanBadge.type === 'due'){
    const d = nextDueISO(c);
    if(!d) return { iso: '0000-00-00', label: 'Never cleaned', late: true };
    const late = daysBetween(d, today);
    return { iso: d, label: late > 0 ? `Overdue ${late} day${late === 1 ? '' : 's'}` : 'Due today', late: late > 0 };
  }
  const soon = dueSoonISO(c);
  return soon ? { iso: soon, label: 'Due ' + dueSoonLabel(soon), late: false } : null;
}
function reorderLastCleaned(c){ return custStatus(c).lastClean || null; }
// The list the Reorder screen shows for a sort (mode 'cleaned' or 'due'). Each day is sorted on its own; ties keep route order.
function roundSortedList(rn, mode){
  let list;
  if(mode === 'due'){
    // Not just who is due now: the next 7 days too, so the Due filter button (due now only) is not applied here; the Day filter and Owed still are.
    list = sortByRoute(data.customers.filter(c=>(c.round||'Unassigned')===rn));
    if(roundDaysUsed(list).length > 1 && roundDayFilter !== 'all') list = list.filter(c=>(c.visitDay||1) === roundDayFilter);
    if(roundFilterMode === 'owed') list = list.filter(c=>custStatus(c).owed && matchesOwedAgeFilter(c));
    list = list.filter(c => reorderDueInfo(c));
  } else {
    list = roundScopeList(rn);
  }
  const key = c => mode === 'due' ? reorderDueInfo(c).iso : (reorderLastCleaned(c) || '0000-00-00');
  return list.map((c,i)=>({c,i,k:key(c)})).sort((a,b)=>((a.c.visitDay||1)-(b.c.visitDay||1)) || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0) || (a.i-b.i)).map(x=>x.c);
}
function useSortedOrderForRoute(){
  const rn = currentRound;
  const list = reorderSort === 'route' ? [] : roundSortedList(rn, reorderSort);
  if(!list.length) return;
  appConfirm(`Use this order as the route for these ${list.length} customer${list.length === 1 ? '' : 's'}? Each day is ordered on its own and everyone not shown keeps their place.`, {
    title: 'Use this order', confirmLabel: 'Use this order', danger: false,
    onConfirm: () => {
      reorderRoundSubset(rn, list);
      saveData();
      reorderSort = 'route';
      render();
      toast('Route order saved');
    }
  });
}
function setRoundDayFilter(day){ roundDayFilter = day; render(); }

/* ---------- tabs and sub tabs ----------
   Four tabs along the bar: Today, Schedule, Work (sub tabs Rounds / Jobs) and Sales (sub tabs Quotes / Marketing / Enquiries).
   The screens themselves keep their old names — currentTab is one of today, schedule, rounds, jobs, quotes, marketing, enquiries —
   and tabGroupOf says which bar tab a screen belongs under. The sub tabs are a fixed bar under the header (see
   renderSubTabs); switching between them, or to another tab and back, puts you back where you were: which round, which
   Due / Text first / Owed view, which day, and how far down the list you had scrolled (screenView).
   Tapping the tab you're already on goes to the top of that screen. */
const SCREEN_GROUP = { today:'today', schedule:'schedule', rounds:'work', jobs:'work', quotes:'sales', marketing:'sales', enquiries:'sales' };
function tabGroupOf(screen){ return SCREEN_GROUP[screen] || screen; }
const SUB_TABS = {
  work:  [['rounds', 'Rounds'], ['jobs', 'Jobs']],
  sales: [['quotes', 'Quotes'], ['marketing', 'Marketing'], ['enquiries', 'Enquiries']]
};
let lastScreenIn = { work: 'rounds', sales: 'quotes' }; // the sub tab each of those was last on
const screenView = {};                                  // per screen: where you were when you left it
function rememberScreen(){
  screenView[currentTab] = { round: currentRound, roundsViewMode, roundDayFilter, roundFilterMode, scrollY: pageScrollY() };
  const g = tabGroupOf(currentTab);
  if(lastScreenIn[g]) lastScreenIn[g] = currentTab;
}
// tab: a screen name, or 'work' / 'sales' (the bar's own buttons). restore: when moving to a screen, resume where it
// was left (the sub tabs and the bar do; a direct jump such as Today's "Owed" tile starts that screen from its top).
function setTab(tab, restore){
  // On the wide split view the right-hand pane may still hold a sheet or report from the tab you're leaving. The Schedule
  // uses the whole width, so put those away first (a form with unsaved changes still asks before closing).
  if(tab === 'schedule' && typeof isWideSplitView === 'function' && isWideSplitView()){
    if(typeof rpDismissForSheet === 'function') rpDismissForSheet();
    const ov = document.getElementById('overlay');
    if(ov && ov.classList.contains('show')) closeSheet();
  }
  if(tab === 'work' || tab === 'sales'){
    if(tabGroupOf(currentTab) === tab){ tab = currentTab; restore = false; } // tapping the tab you're in: back to its top
    else { tab = lastScreenIn[tab]; restore = true; }                       // arriving from elsewhere: where you left off
  }
  const leaving = currentTab;
  const same = tab === leaving;
  if(!same) rememberScreen();
  const saved = (!same && restore) ? screenView[tab] : null;
  // Every screen but Rounds picks its scroll position back up when you switch to it; Rounds does so only when resuming (below).
  let restoreY = (!same && tab !== 'rounds') ? ((screenView[tab] && screenView[tab].scrollY) || 0) : 0;
  currentTab = tab; currentRound = null; reorderMode = false; roundFilterMode = 'all'; roundDayFilter = 'all';
  if(saved && tab === 'rounds'){
    // Only step back inside a round that still exists.
    if(saved.round && groupByRound(data.customers)[saved.round]) currentRound = saved.round;
    roundsViewMode = saved.roundsViewMode;
    roundDayFilter = saved.roundDayFilter || 'all';
    roundFilterMode = saved.roundFilterMode || 'all';
    restoreY = saved.scrollY || 0;
  } else if(tab === 'rounds' && !same){
    restoreY = 0; // a direct jump to Rounds starts from the top of its list
  }
  if(tab === 'schedule') scheduleTabShown();
  else if(leaving === 'schedule') scheduleTabHidden();
  render();
  pageScrollTo(tab === 'schedule' ? 0 : restoreY);
}
// The sub tab bar under the header: two fixed, always-visible buttons for the group you're in; hidden on Today and
// Schedule. Redrawn by render(), so it always follows the screen. Re-measured straight away so the page doesn't jump.
function renderSubTabs(){
  const bar = document.getElementById('subTabBar');
  if(!bar) return;
  const defs = SUB_TABS[tabGroupOf(currentTab)];
  const wasHidden = bar.hidden;
  if(!defs){ bar.hidden = true; bar.innerHTML = ''; }
  else {
    bar.hidden = false;
    bar.innerHTML = defs.map(([id, label]) =>
      `<button class="subtab${currentTab === id ? ' active' : ''}" onclick="setTab('${id}', true)">${label}${id === 'enquiries' && typeof enqCount === 'function' && enqCount() ? `<span class="subtab-badge">${enqCount()}</span>` : ''}</button>`).join('');
  }
  if(wasHidden !== bar.hidden && typeof window.syncHeaderHeights === 'function') window.syncHeaderHeights();
}
// The page itself scrolls (the header and tab bar are fixed), so these are simply the window scroll —
// kept as named helpers so the scrolling area can be changed in one place.
// On the wide split view the list is its own scrolling column (#appScroll, so its scrollbar sits at the column's own
// edge beside the divider rather than at the far side of the window beside the right-hand pane) and the window itself
// never scrolls; everywhere else the window scrolls as it always did. pageScroller() says which: the column, or null.
function pageScroller(){ return (typeof isWideSplitView === 'function' && isWideSplitView()) ? document.getElementById('appScroll') : null; }
function pageScrollY(){ const sc = pageScroller(); return sc ? sc.scrollTop : window.scrollY; }
function pageScrollTo(y){ const sc = pageScroller(); if(sc){ sc.scrollTop = y; return; } if(pageLockY !== null) pageLockY = y; window.scrollTo(0, y); }
function pageScrollBy(dy){ const sc = pageScroller(); if(sc){ sc.scrollTop += dy; return; } if(pageLockY !== null) pageLockY += dy; window.scrollBy(0, dy); }
// Smoothly scrolls the list so `el` sits `gap` px below the top of the visible list area, past `pinned` px of anything
// held over the top of it (the Today hero while a run is going). The visible area starts under the fixed header, or, in
// the scrolling column, at the column's own top.
function pageScrollToEl(el, pinned, gap){
  const sc = pageScroller();
  const viewTop = sc ? sc.getBoundingClientRect().top : (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 0);
  const y = el.getBoundingClientRect().top - viewTop - (pinned || 0) - (gap || 0) + pageScrollY();
  (sc || window).scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
}
function setRoundsView(v){ roundsViewMode = v; render(); }
function toggleReorder(){ reorderMode = !reorderMode; reorderSort = 'route'; if(reorderMode && roundFilterMode === 'prices') roundFilterMode = 'all'; render(); }
function moveInRound(id, direction){
  const rn = currentRound;
  const shown = roundReorderList(rn); // exactly what the Reorder screen is showing
  const idx = shown.findIndex(c=>c.id===id);
  const swapIdx = direction==='up' ? idx-1 : idx+1;
  if(idx<0 || swapIdx<0 || swapIdx>=shown.length) return;
  if((shown[idx].visitDay||1) !== (shown[swapIdx].visitDay||1)){ toast('That’s the edge of the day — use the Day menu to move someone to another day'); return; }
  const ordered = shown.slice();
  const tmp = ordered[idx]; ordered[idx] = ordered[swapIdx]; ordered[swapIdx] = tmp;
  reorderRoundSubset(rn, ordered);
  saveData(); render();
}

/* ---------- drag-to-reorder (Reorder screen) ----------
   Native HTML5 drag-and-drop doesn't support touch at all on iOS Safari, so
   this is done by hand with Pointer Events instead: pressing the ⠿ handle
   lifts that row out of the flow so it follows the finger/cursor, swapping
   past whichever row it's currently nearest to; releasing commits the new
   DOM order back into the customers' `order` field (via reorderRoundSubset, so
   anyone not on screen keeps their place) — the same field moveInRound and
   sortByRoute already use everywhere else. */
let dragState = null;
function startDragReorder(e, id){
  e.preventDefault();
  const row = document.querySelector(`.reorder-row[data-id="${id}"]`);
  const list = document.getElementById('reorderList');
  if(!row || !list) return;
  const rect = row.getBoundingClientRect();
  const placeholder = document.createElement('div');
  placeholder.style.cssText = `height:${rect.height}px; margin-bottom:8px; border:2px dashed var(--blue); border-radius:${getComputedStyle(row).borderRadius}; background:var(--blue-dim); opacity:0.5;`;
  row.parentNode.insertBefore(placeholder, row.nextSibling);
  dragState = { id, row, list, placeholder, startY: e.clientY, startTop: rect.top, height: rect.height };
  row.style.position = 'fixed';
  row.style.left = rect.left + 'px';
  row.style.width = rect.width + 'px';
  row.style.top = rect.top + 'px';
  row.style.zIndex = '999';
  row.style.boxShadow = '0 8px 24px rgba(0,0,0,0.25)';
  row.style.pointerEvents = 'none';
  document.addEventListener('pointermove', onDragReorderMove);
  document.addEventListener('pointerup', endDragReorder, {once:true});
  document.addEventListener('pointercancel', endDragReorder, {once:true});
}
function onDragReorderMove(e){
  if(!dragState) return;
  const { row, startY, startTop, list, placeholder, height } = dragState;
  const newTop = startTop + (e.clientY - startY);
  row.style.top = newTop + 'px';

  // Nudge the page when dragging near the top/bottom of the viewport, so a
  // long round doesn't strand a row off-screen mid-drag.
  const margin = 60;
  if(e.clientY < margin) pageScrollBy(-12);
  else if(e.clientY > window.innerHeight - margin) pageScrollBy(12);

  const rowMidY = newTop + height/2;
  let closest = placeholder, closestDist = Infinity;
  list.querySelectorAll('.reorder-row').forEach(sib=>{
    if(sib === row) return;
    if(sib.dataset.day !== row.dataset.day) return; // a customer can only be placed among their own day's stops
    const r = sib.getBoundingClientRect();
    const mid = r.top + r.height/2;
    const dist = Math.abs(mid - rowMidY);
    if(dist < closestDist){ closestDist = dist; closest = sib; }
  });
  if(closest !== placeholder){
    const r = closest.getBoundingClientRect();
    list.insertBefore(placeholder, rowMidY < r.top + r.height/2 ? closest : closest.nextSibling);
  }
}
function endDragReorder(){
  if(!dragState) return;
  const { row, placeholder, list } = dragState;
  document.removeEventListener('pointermove', onDragReorderMove);
  list.insertBefore(row, placeholder);
  placeholder.remove();
  row.style.position = '';
  row.style.left = '';
  row.style.width = '';
  row.style.top = '';
  row.style.zIndex = '';
  row.style.boxShadow = '';
  row.style.pointerEvents = '';
  dragState = null;

  const ids = [...list.querySelectorAll('.reorder-row')].map(el=>el.dataset.id);
  reorderRoundSubset(currentRound, ids.map(id=>data.customers.find(x=>x.id===id)).filter(Boolean));
  saveData();
  render();
}

/* ---------- route order suggestion ----------
   A free, on-device alternative to a paid routing API: geocode each customer's
   address once (cached on the customer forever after — see c.lat/c.lng) via
   OpenStreetMap's free Nominatim service (the same one already used elsewhere
   for "use my current location"), then work out a good visiting order using
   straight-line distance between those points, entirely in JavaScript with no
   further network calls. This can't know about one-way streets, rivers, or
   which roads actually connect two addresses, so it's a good starting
   suggestion to review, not a guaranteed-shortest route. */

// Straight-line ("as the crow flies") distance between two points in km.
function haversineKm(lat1, lng1, lat2, lng2){
  const R = 6371;
  const dLat = (lat2-lat1) * Math.PI/180;
  const dLng = (lng2-lng1) * Math.PI/180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
// Looks up an address's coordinates via Nominatim. Returns {lat,lng} or null if
// nothing matched or the request failed. Restricted to Great Britain, matching
// the UK-specific assumptions already made elsewhere in the app (phone number
// handling, currency). Callers must space consecutive calls out themselves (see
// suggestRouteOrder) — Nominatim's fair-use policy caps free use at 1 request/sec.
// Matches a UK postcode anywhere in a free-text address string.
const UK_POSTCODE_REGEX = /\b([Gg][Ii][Rr] ?0[Aa]{2}|[A-Za-z][0-9]{1,2} ?[0-9][A-Za-z]{2}|[A-Za-z][A-Za-z][0-9]{1,2} ?[0-9][A-Za-z]{2}|[A-Za-z][0-9][A-Za-z] ?[0-9][A-Za-z]{2}|[A-Za-z][A-Za-z][0-9][A-Za-z] ?[0-9][A-Za-z]{2})\b/;
// api.postcodes.io is a free, unauthenticated UK postcode lookup backed by
// Ordnance Survey/ONS data — it pinpoints a postcode's own precise location,
// rather than matching free text against a place-name index the way Nominatim
// does. That free-text matching is what caused the very wrong (sometimes
// hundreds-of-miles-off) pins: a postcode is unambiguous, so preferring this
// whenever an address contains one fixes almost all of that.
async function geocodePostcode(postcode){
  try{
    const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode.replace(/\s+/g,''))}`);
    if(!res.ok) return null;
    const json = await res.json();
    if(json.status !== 200 || !json.result) return null;
    return { lat: json.result.latitude, lng: json.result.longitude };
  }catch(e){ return null; }
}
async function geocodeAddress(address){
  const postcodeMatch = (address||'').match(UK_POSTCODE_REGEX);
  if(postcodeMatch){
    const viaPostcode = await geocodePostcode(postcodeMatch[0]);
    if(viaPostcode) return viaPostcode;
    // Postcode present but not recognised (typo, or too new for the postcode
    // database) — fall through to the free-text search below instead.
  }
  try{
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=gb&q=${encodeURIComponent(address)}`;
    const res = await fetch(url);
    if(!res.ok) return null;
    const results = await res.json();
    if(!results || !results.length) return null;
    return { lat: parseFloat(results[0].lat), lng: parseFloat(results[0].lon) };
  }catch(e){ return null; }
}
// Straight-line fallback route ordering: nearest-neighbour to build a first
// order, then 2-opt (reverse a stretch of the route if that shortens it) and
// 3-opt (cut the route into three pieces and reconnect them a different way if
// that shortens it), repeated until neither finds anything. Returns an array of
// indices into `points`, in visiting order.
//
// Two modes:
//  - No `depot` (no GPS): starts at points[startIdx], and — exactly as before —
//    both the first and last stop of the nearest-neighbour route stay pinned
//    while the stops in between are improved.
//  - With `depot` ({lat,lng}, e.g. the phone's position): the depot is a virtual
//    start that is NOT one of the points. The route begins at the depot, visits
//    every point once, and ends wherever is shortest — it never returns to the
//    depot, and `startIdx` is ignored. Internally the depot is pinned at the
//    front of the path and a zero-cost "end" sentinel is pinned at the back, so
//    the same 2-opt/3-opt moves can reshape the tail (the final stop is free to
//    change) while the depot can never move. The depot itself is not returned.
function computeRouteOrder(points, startIdx, depot){
  const n = points.length;
  const useDepot = !!(depot && depot.lat != null && depot.lng != null);
  if(n === 0) return [];
  if(n <= 1) return points.map((_,i)=>i);
  // Still respect the requested starting point even with nothing to optimise —
  // with exactly 2 stops there's only one possible order once you fix which one
  // comes first, but which one that is still matters. (With a depot the general
  // code below handles this: it picks whichever of the two is nearer the depot
  // first, or the cheaper overall open path.)
  if(!useDepot && n === 2) return startIdx === 0 ? [0,1] : [1,0];

  // Node ids: 0..n-1 are the points; with a depot, n is the depot; the last id
  // (P) is the zero-distance "end" sentinel used to make the path's end free.
  const pts = useDepot ? points.concat([{lat:depot.lat, lng:depot.lng}]) : points;
  const P = pts.length;
  const END = P;
  const D = [];
  for(let a=0;a<=P;a++) D.push(new Float64Array(P+1));
  for(let a=0;a<P;a++){
    for(let b=a+1;b<P;b++){
      const d = haversineKm(pts[a].lat,pts[a].lng,pts[b].lat,pts[b].lng);
      D[a][b] = d; D[b][a] = d;
    }
  }
  // (row/column END stays all zeros — ending anywhere costs nothing extra)

  // Nearest-neighbour walk, seeded from the depot if there is one.
  const visited = new Array(n).fill(false);
  const first = useDepot ? n : startIdx;
  let t = [first];
  if(!useDepot) visited[startIdx] = true;
  for(let step=useDepot?0:1; step<n; step++){
    const last = t[t.length-1];
    let bestIdx = -1, bestDist = Infinity;
    for(let i=0;i<n;i++){
      if(visited[i]) continue;
      if(D[last][i] < bestDist){ bestDist = D[last][i]; bestIdx = i; }
    }
    t.push(bestIdx);
    visited[bestIdx] = true;
  }
  if(useDepot) t.push(END);
  const L = t.length; // t[0] and t[L-1] are never moved

  // 2-opt: reverse t[i..j] whenever that shortens the path.
  function twoOptPass(){
    let any = false;
    for(let i=1;i<L-2;i++){
      for(let j=i+1;j<L-1;j++){
        const before = D[t[i-1]][t[i]] + D[t[j]][t[j+1]];
        const after = D[t[i-1]][t[j]] + D[t[i]][t[j+1]];
        if(after + 1e-9 < before){
          let lo=i, hi=j;
          while(lo<hi){ const x=t[lo]; t[lo]=t[hi]; t[hi]=x; lo++; hi--; }
          any = true;
        }
      }
    }
    return any;
  }

  // 3-opt: drop three edges, splitting the path into head | S1 | S2 | tail, and
  // try the four ways of rejoining them that 2-opt can't reach in one move
  // (swap S1 and S2; swap them with one or both reversed).
  const deadline = Date.now() + 1500; // never freeze the UI on a very big round
  function threeOptPass(){
    let any = false;
    for(let i=1;i<L-2;i++){
      if(Date.now() > deadline) return any;
      for(let j=i+1;j<L-1;j++){
        for(let k=j+1;k<L;k++){
          const a=t[i-1], b=t[i], c=t[j-1], d=t[j], e=t[k-1], f=t[k];
          const removed = D[a][b] + D[c][d] + D[e][f];
          const c1 = D[a][d] + D[e][b] + D[c][f]; // head S2 S1 tail
          const c2 = D[a][d] + D[e][c] + D[b][f]; // head S2 rev(S1) tail
          const c3 = D[a][e] + D[d][b] + D[c][f]; // head rev(S2) S1 tail
          const c4 = D[a][c] + D[b][e] + D[d][f]; // head rev(S1) rev(S2) tail
          let best = 1, bestCost = c1;
          if(c2 < bestCost){ best = 2; bestCost = c2; }
          if(c3 < bestCost){ best = 3; bestCost = c3; }
          if(c4 < bestCost){ best = 4; bestCost = c4; }
          if(bestCost + 1e-9 < removed){
            const head = t.slice(0,i), s1 = t.slice(i,j), s2 = t.slice(j,k), tail = t.slice(k);
            if(best === 1)      t = head.concat(s2, s1, tail);
            else if(best === 2) t = head.concat(s2, s1.reverse(), tail);
            else if(best === 3) t = head.concat(s2.reverse(), s1, tail);
            else                t = head.concat(s1.reverse(), s2.reverse(), tail);
            any = true;
          }
        }
      }
    }
    return any;
  }

  let guard = 0;
  while(guard < 40){
    guard++;
    let twoGuard = 0;
    while(twoGuard < 40 && twoOptPass()) twoGuard++;
    if(!threeOptPass()) break; // 3-opt found nothing new, so 2-opt is still converged
  }
  return useDepot ? t.slice(1, L-1) : t;
}
// Entry point from the round actions menu. Geocodes whatever isn't already
// cached (one request at a time, a beat apart), then previews a suggested
// order for review — nothing about the round actually changes until the user
// taps "Use this order".
// Real road-based route ordering via OSRM's public Trip service — solves the
// visiting-order problem itself using actual OpenStreetMap road data, so it's
// tried first as the most accurate free option available. Free public demo
// server (no API key), fair-use only — same policy shape as Nominatim above:
// reasonable personal-scale use, no uptime guarantee, may be withdrawn at any
// time. Points are reordered so the desired start is always sent first, since
// OSRM's `source=first` only pins whichever coordinate is literally first in
// the request — the response is then mapped back to the original indices.
// Returns an array of indices into `points` in visiting order, or null if the
// service couldn't be reached, timed out, or didn't return a usable answer.
async function getOsrmTripOrder(points, startIdx){
  try{
    const reordered = [startIdx, ...points.map((_,i)=>i).filter(i=>i!==startIdx)];
    const coordStr = reordered.map(i=>`${points[i].lng},${points[i].lat}`).join(';');
    const url = `https://router.project-osrm.org/trip/v1/driving/${coordStr}?source=first&roundtrip=false&overview=false`;
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(), 8000);
    const res = await fetch(url, {signal: controller.signal});
    clearTimeout(timer);
    if(!res.ok) return null;
    const data = await res.json();
    if(data.code !== 'Ok' || !data.waypoints || !data.waypoints.length) return null;
    // Each returned waypoint corresponds, in order, to a coordinate we sent
    // (`reordered`); its own waypoint_index says where that stop falls in the
    // route OSRM worked out.
    const withRank = data.waypoints.map((wp,sentPos)=>({origIdx: reordered[sentPos], rank: wp.waypoint_index}));
    withRank.sort((a,b)=>a.rank-b.rank);
    return withRank.map(w=>w.origIdx);
  }catch(e){ return null; }
}
// Second choice if OSRM's demo server is unreachable — Valhalla's public demo
// server, also free and fair-use only, also hosted by the FOSSGIS project,
// offering an equivalent "work out the order for me" endpoint over real roads.
async function getValhallaTripOrder(points, startIdx){
  try{
    const reordered = [startIdx, ...points.map((_,i)=>i).filter(i=>i!==startIdx)];
    const locations = reordered.map(i=>({lat:points[i].lat, lon:points[i].lng}));
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(), 8000);
    const res = await fetch('https://valhalla1.openstreetmap.de/optimized_route', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({locations, costing:'auto'}),
      signal: controller.signal
    });
    clearTimeout(timer);
    if(!res.ok) return null;
    const data = await res.json();
    const locs = data && data.trip && data.trip.locations;
    if(!locs || !locs.length) return null;
    // Valhalla returns locations already in the order it worked out, each
    // carrying the position it originally came from in our request.
    return locs.map(l => reordered[l.original_index]);
  }catch(e){ return null; }
}
// `day` is which visit day to plan when the round spans several. The Reorder
// screen has no day tabs to pick from, so when a multi-day round is asked for
// without a day this pops up a small picker first, which then calls back in here
// with the chosen day. Single-day rounds go straight through as before.
async function suggestRouteOrder(rn){
  // Plans exactly what the Reorder screen is showing (Day and All/Due/Owed filters),
  // minus paused customers, who aren't visited. With nothing filtered that's the whole
  // round. If it spans several days (Day: All) each day is planned on its own and the
  // days stay in order, so Day 1's stops don't get mixed in with Day 2's.
  const custs = roundScopeList(rn).filter(c=>!c.paused);
  const days = roundDaysUsed(custs);
  const groups = days.length > 1 ? days.map(d=>custs.filter(c=>(c.visitDay||1) === d)) : [custs];
  const withAddress = custs.filter(c=>c.address);
  if(withAddress.length < 2){ toast('Need at least 2 addresses to suggest an order'); return; }
  closeSheet();

  // Re-fetches every address rather than trusting a previously cached
  // location — a bad geocode (wrong postcode match, ambiguous place name)
  // would otherwise stay wrong forever once cached. Skips anyone whose pin
  // has already been dragged and locked on the map, since re-fetching would
  // just overwrite a correction the user already made.
  const toGeocode = withAddress.filter(c=>!c.latLocked);
  for(let i=0;i<toGeocode.length;i++){
    toast(`Locating addresses… ${i+1} of ${toGeocode.length}`);
    const coords = await geocodeAddress(toGeocode[i].address);
    if(coords){ toGeocode[i].lat = coords.lat; toGeocode[i].lng = coords.lng; }
    if(i < toGeocode.length-1) await new Promise(r=>setTimeout(r, 1100));
  }
  if(toGeocode.length) saveData(); // cache whatever was found, even if this suggestion isn't applied

  const hasPin = c => c.address && c.lat!=null && c.lng!=null;
  if(withAddress.filter(hasPin).length < 2){ toast('Could not locate enough addresses to suggest an order'); return; }

  // Start from wherever the phone currently is, if it'll share that — makes the
  // suggestion "best order from here" rather than an arbitrary starting point.
  const gotLocation = await new Promise(resolve=>{
    if(!navigator.geolocation){ resolve(null); return; }
    const timer = setTimeout(()=>resolve(null), 4000);
    navigator.geolocation.getCurrentPosition(pos=>{
      clearTimeout(timer);
      resolve({lat:pos.coords.latitude, lng:pos.coords.longitude});
    }, ()=>{ clearTimeout(timer); resolve(null); }, {enableHighAccuracy:true, timeout:3500});
  });

  toast('Working out the best route…');
  const rank = {osrm:0, valhalla:1, 'straight-line':2};
  let worstMethod = null;
  const orderedLocated = [], notLocated = [], applyOrder = [];
  for(const group of groups){
    const located = group.filter(hasPin);
    const rest = group.filter(c=>!hasPin(c));
    let ordered = located;
    if(located.length >= 2){
      let startIdx = 0;
      if(gotLocation){
        let bestDist = Infinity;
        located.forEach((c,i)=>{
          const d = haversineKm(gotLocation.lat, gotLocation.lng, c.lat, c.lng);
          if(d < bestDist){ bestDist = d; startIdx = i; }
        });
      }
      const points = located.map(c=>({lat:c.lat, lng:c.lng}));
      let order = await getOsrmTripOrder(points, startIdx);
      let method = 'osrm';
      if(!order){
        order = await getValhallaTripOrder(points, startIdx);
        method = 'valhalla';
      }
      if(!order){
        // Straight-line fallback: the phone's position (if we got it) goes in as a
        // separate depot rather than as a customer, so this solves an open path
        // starting there and ending wherever is shortest. No GPS: startIdx as before.
        order = computeRouteOrder(points, startIdx, gotLocation || undefined);
        method = 'straight-line';
      }
      if(worstMethod === null || rank[method] > rank[worstMethod]) worstMethod = method;
      ordered = order.map(i=>located[i]);
    }
    orderedLocated.push(...ordered);
    notLocated.push(...rest);
    // Anyone who couldn't be placed keeps their relative order but goes at the end
    // of their own day's block, so nobody gets lost.
    applyOrder.push(...ordered, ...sortByRoute(rest));
  }
  renderSuggestedRoutePreview(rn, orderedLocated, notLocated, !!gotLocation, worstMethod || 'straight-line', roundScopeLabel(rn), applyOrder);
}
let suggestedRouteState = null;
// Day divider for the preview list when the suggestion spans several days.
function suggestDivider(list, i, showDays){
  if(!showDays) return '';
  const d = list[i].visitDay || 1;
  return (i === 0 || d !== (list[i-1].visitDay || 1)) ? `<div class="day-divider">Day ${d}</div>` : '';
}
function renderSuggestedRoutePreview(rn, orderedCusts, notLocated, usedCurrentLocation, method, scopeLabel, applyOrder){
  suggestedRouteState = { rn, applyIds: applyOrder.map(c=>c.id) };
  const showDays = new Set(orderedCusts.map(c=>c.visitDay||1)).size > 1;
  const methodText = method === 'straight-line'
    ? `${usedCurrentLocation ? 'Worked out from your current location, based' : 'Based'} on straight-line distance between addresses — the road-routing service wasn't reachable just now, so this is a fallback estimate. It can't know about one-way streets or which roads actually connect two places, so use your own judgement too.`
    : `Worked out ${usedCurrentLocation ? 'from your current location, ' : ''}using real road distances via ${method==='osrm'?'OSRM':'Valhalla'} (a free OpenStreetMap-based routing service) — more accurate than a straight-line guess, though still worth a sanity check before setting off.`;
  const methodName = method === 'osrm' ? 'OSRM road distances' : (method === 'valhalla' ? 'Valhalla road distances' : 'Straight-line fallback');
  const methodPill = method === 'straight-line'
    ? `<span style="display:inline-block; padding:5px 12px; border-radius:999px; font-size:0.75rem; font-weight:800; background:var(--amber-dim, rgba(232,135,30,0.16)); color:var(--amber, #B86A10);">⚠ Method: ${methodName}</span>`
    : `<span style="display:inline-block; padding:5px 12px; border-radius:999px; font-size:0.75rem; font-weight:800; background:var(--blue-dim); color:var(--blue-deep);">✓ Method: ${methodName}</span>`;
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Suggested order${scopeLabel ? ` · ${escapeHtml(scopeLabel)}` : ''}</h2>
      <button class="sheet-close" onclick="suggestedRouteState=null; closeSheet();" aria-label="Close">✕</button>
    </div>
    <div style="margin:0 2px 10px;">${methodPill}</div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 14px; line-height:1.5;">
      ${methodText}
    </p>
    ${orderedCusts.map((c,i)=>suggestDivider(orderedCusts, i, showDays) + `
      <div class="cust-card" style="display:flex; align-items:center; gap:10px;">
        <div style="width:26px; height:26px; border-radius:50%; background:var(--blue-dim); color:var(--blue-deep); display:flex; align-items:center; justify-content:center; font-weight:800; font-size:0.8125rem; flex-shrink:0;">${i+1}</div>
        <div class="cust-addr" style="font-weight:800; font-size:0.9062rem; min-width:0;">${escapeHtml(c.address||c.name||'Customer')}</div>
      </div>
    `).join('')}
    ${notLocated.length ? `<p style="color:var(--ink-muted); font-size:0.75rem; margin:14px 2px 0; line-height:1.5;">${notLocated.length} customer${notLocated.length===1?'':'s'} couldn't be placed (no address, or the address couldn't be found) — they'll be added to the end of the order, unchanged otherwise.</p>` : ''}
    <div class="form-actions">
      <button class="btn-primary" onclick="applySuggestedRouteOrder()">Use this order</button>
    </div>
  `, () => { suggestedRouteState = null; openRound(rn); });
}
function applySuggestedRouteOrder(){
  if(!suggestedRouteState) return;
  const { rn, applyIds } = suggestedRouteState;
  // Only the customers that were planned change places (with each other); everyone
  // else on the round — other days, not due, not owing, paused — keeps their position.
  reorderRoundSubset(rn, applyIds.map(id=>data.customers.find(x=>x.id===id)).filter(Boolean));
  suggestedRouteState = null;
  saveData();
  closeSheet();
  openRound(rn);
  toast('New route order applied');
}

/* ---------- round map ----------
   Shows every customer on a round as a numbered pin (in the round's current
   visiting order, not a re-optimised one) with a route line connecting them.
   Every address gets a pin, even one that fails to geocode — it's placed as
   a best-guess cluster near the round's other pins, clearly marked, so it's
   still visible and can be dragged to the right spot. Dragging any pin locks
   that customer's location so future map/route requests leave it alone. */
let roundMapLeafletInstance = null;
let roundMapRouteLine = null;
let roundMapWatchId = null; // live location watch for the "you are here" pin
async function showRoundMap(rn){
  // Maps exactly what the round list is showing (Day and All/Due/Owed filters), minus
  // paused customers. With nothing filtered that's the whole round.
  return showCustomersMap(roundScopeList(rn).filter(c=>!c.paused), { rn });
}
// The map itself, for any list of customers in visiting order: a round's own list, or the people still to do on Today's list.
// ctx is { rn } for a round, or { title, directions } for Today (directions = the code the button runs).
async function showCustomersMap(custs, ctx){
  const withAddress = custs.filter(c=>c.address);
  if(!withAddress.length){ toast('No addresses to map for this view'); return; }

  // Skips anyone whose pin has already been dragged and locked — re-fetching
  // would just overwrite a correction the user already made.
  const toGeocode = withAddress.filter(c=>!c.latLocked);
  for(let i=0;i<toGeocode.length;i++){
    toast(`Locating addresses… ${i+1} of ${toGeocode.length}`);
    const coords = await geocodeAddress(toGeocode[i].address);
    if(coords){ toGeocode[i].lat = coords.lat; toGeocode[i].lng = coords.lng; }
    if(i < toGeocode.length-1) await new Promise(r=>setTimeout(r, 1100));
  }
  if(toGeocode.length) saveData();

  const located = withAddress.filter(c=>c.lat!=null && c.lng!=null);
  const failed = withAddress.filter(c=>c.lat==null || c.lng==null);
  if(!located.length){ toast('Could not locate any addresses on this round'); return; }

  // Everyone still gets a pin — anyone who failed to geocode is placed in a
  // small ring around the round's other pins (never saved as a real location)
  // rather than left off the map, and marked as approximate so it's obvious
  // it needs dragging into place.
  const fallbackCoords = new Map();
  if(failed.length){
    const centerLat = located.reduce((s,c)=>s+c.lat,0)/located.length;
    const centerLng = located.reduce((s,c)=>s+c.lng,0)/located.length;
    failed.forEach((c,i)=>{
      const angle = (i / failed.length) * Math.PI * 2;
      fallbackCoords.set(c.id, { lat: centerLat + Math.cos(angle)*0.003, lng: centerLng + Math.sin(angle)*0.003 });
    });
  }

  renderRoundMapSheet(ctx, withAddress, fallbackCoords);
}
function destroyRoundMap(){
  if(roundMapWatchId !== null && navigator.geolocation){ navigator.geolocation.clearWatch(roundMapWatchId); }
  roundMapWatchId = null;
  if(roundMapLeafletInstance){ roundMapLeafletInstance.remove(); roundMapLeafletInstance = null; }
  roundMapRouteLine = null;
}
function renderRoundMapSheet(ctx, customers, fallbackCoords){
  if(typeof ctx === 'string') ctx = { rn: ctx };
  const rn = ctx.rn;
  const approxCount = fallbackCoords.size;
  const mapTitle = ctx.title || `${rn} — map${roundScopeLabel(rn) ? ` · ${roundScopeLabel(rn)}` : ''}`;
  const dirCall = ctx.directions || `startRoundDirections('${escapeAttr(rn)}')`;
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">${escapeHtml(mapTitle)}</h2>
      <button class="sheet-close" onclick="destroyRoundMap(); closeSheet();" aria-label="Close">✕</button>
    </div>
    ${approxCount ? `<p style="color:var(--amber); font-size:0.75rem; margin:0 2px 10px; line-height:1.4; font-weight:700;">📍 ${approxCount} address${approxCount===1?'':'es'} couldn't be found automatically — shown as a grey dashed pin near the others. Drag ${approxCount===1?'it':'them'} to the right spot to fix.</p>` : ''}
    <div id="roundMapEl" style="height:min(65vh, 520px); border-radius:14px; overflow:hidden; background:var(--surface); border:1px solid var(--box-border); margin-bottom:12px;"></div>
    <div style="display:flex; flex-wrap:wrap; gap:6px 14px; margin:0 2px 8px; font-size:0.75rem; font-weight:700; color:var(--ink-muted);">
      <span><span class="you-key"></span>You are here</span>
      <span><span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:${PIN_COLOUR_UNMOVED}; margin-right:5px;"></span>Not moved by you</span>
      <span><span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:${PIN_COLOUR_MOVED}; margin-right:5px;"></span>Moved &amp; locked</span>
      ${approxCount ? `<span><span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:${PIN_COLOUR_APPROX}; margin-right:5px;"></span>Approximate</span>` : ''}
    </div>
    <p style="color:var(--ink-muted); font-size:0.75rem; margin:0 2px 14px; line-height:1.4;">Numbered in your current visiting order. Tap a pin for the address, or drag any pin to correct its spot — dragging locks it there so it won't move again.</p>
    <button class="btn btn-primary" style="width:100%;" onclick="${dirCall}">Start round — directions</button>
  `, destroyRoundMap);
  // The sheet needs to finish laying out (real, non-zero size) before Leaflet
  // measures its container, or the map renders as a grey box.
  setTimeout(()=> initRoundMapLeaflet(customers, fallbackCoords), 50);
}
// Pin colours: navy = location has been moved/locked by you (latLocked), orange =
// not moved by you yet (position comes from the address lookup), grey dashed =
// address couldn't be found at all so it's only an approximate spot.
const PIN_COLOUR_MOVED = '#10344C', PIN_COLOUR_UNMOVED = '#E8871E', PIN_COLOUR_APPROX = '#8A97A3';
function roundMapPinIcon(num, isApprox, isMoved){
  const pinColour = isApprox ? PIN_COLOUR_APPROX : (isMoved ? PIN_COLOUR_MOVED : PIN_COLOUR_UNMOVED);
  return L.divIcon({
    className: 'round-map-pin',
    html: `<div style="background:${pinColour}; color:#fff; width:26px; height:26px; border-radius:50% 50% 50% 0; transform:rotate(-45deg); display:flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(0,0,0,0.35); border:2px solid #fff; ${isApprox ? 'border-style:dashed;' : ''}"><span style="transform:rotate(45deg); font-weight:800; font-size:0.75rem;">${num}</span></div>`,
    iconSize: [26,26], iconAnchor: [13,26]
  });
}
async function initRoundMapLeaflet(customers, fallbackCoords){
  const el = document.getElementById('roundMapEl');
  if(!el) return; // sheet was closed again before this fired
  if(typeof L === 'undefined'){
    el.innerHTML = '<div style="padding:24px; text-align:center; color:var(--ink-muted); font-size:0.8125rem;">Loading map…</div>';
    await loadLib('leaflet');
  }
  if(!document.getElementById('roundMapEl')) return; // closed while the map tools were loading
  if(el !== document.getElementById('roundMapEl')) return;
  if(typeof L === 'undefined'){
    el.innerHTML = '<div style="padding:24px; text-align:center; color:var(--ink-muted); font-size:0.8125rem;">Map could not load — check your connection and try again.</div>';
    return;
  }
  destroyRoundMap();
  const map = L.map(el, { zoomControl:true });
  roundMapLeafletInstance = map;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  const pointOf = c => fallbackCoords.has(c.id) ? fallbackCoords.get(c.id) : {lat:c.lat, lng:c.lng};

  customers.forEach((c,i)=>{
    const isApprox = fallbackCoords.has(c.id);
    const pos = pointOf(c);
    const marker = L.marker([pos.lat, pos.lng], {icon: roundMapPinIcon(i+1, isApprox, !!c.latLocked), draggable:true}).addTo(map)
      .bindPopup(`<b>${i+1}. ${escapeHtml(c.address||c.name||'Customer')}</b>${isApprox ? '<br><span style="color:#8A97A3;">Approximate — drag to the right spot</span>' : (c.latLocked ? '' : '<br><span style="color:#E8871E;">Not moved by you yet</span>')}`);
    marker.on('dragend', (e)=>{
      const p = e.target.getLatLng();
      c.lat = p.lat; c.lng = p.lng; c.latLocked = true;
      fallbackCoords.delete(c.id);
      saveData();
      marker.setIcon(roundMapPinIcon(i+1, false, true));
      marker.setPopupContent(`<b>${i+1}. ${escapeHtml(c.address||c.name||'Customer')}</b>`);
      toast('Location saved — locked so it stays put next time');
      redrawRoundMapRoute(customers, fallbackCoords, map);
    });
  });

  redrawRoundMapRoute(customers, fallbackCoords, map);
  const latlngs = customers.map(c=>{ const p = pointOf(c); return [p.lat, p.lng]; });
  if(latlngs.length > 1) map.fitBounds(L.latLngBounds(latlngs), {padding:[30,30]});
  else map.setView(latlngs[0], 15);

  showYouAreHere(map);
}
// A blue pulsing dot (with an accuracy ring) for where you are right now; it follows you while the map is open.
// The ◎ button in the corner of the map centres on it. Blue so it can't be mistaken for a customer pin.
function showYouAreHere(map){
  if(!navigator.geolocation) return;
  let dot = null, ring = null, last = null, told = false;
  const Locate = L.Control.extend({
    options:{ position:'topleft' },
    onAdd(){
      const b = L.DomUtil.create('button', 'locate-btn');
      b.type = 'button'; b.title = 'Show my location'; b.setAttribute('aria-label', 'Show my location'); b.textContent = '◎';
      L.DomEvent.disableClickPropagation(b);
      b.addEventListener('click', () => {
        if(last) map.setView(last, Math.max(map.getZoom(), 16));
        else toast('Still finding your location…');
      });
      return b;
    }
  });
  new Locate().addTo(map);
  roundMapWatchId = navigator.geolocation.watchPosition(pos => {
    if(roundMapLeafletInstance !== map) return;
    last = [pos.coords.latitude, pos.coords.longitude];
    if(!dot){
      ring = L.circle(last, { radius: pos.coords.accuracy || 30, color:'#1A73E8', weight:1, fillColor:'#1A73E8', fillOpacity:0.12, interactive:false }).addTo(map);
      dot = L.marker(last, { icon: L.divIcon({ className:'you-pin', html:'<div class="you-dot"></div>', iconSize:[18,18], iconAnchor:[9,9] }), zIndexOffset:1000, keyboard:false }).addTo(map).bindPopup('<b>You are here</b>');
    } else {
      dot.setLatLng(last); ring.setLatLng(last); ring.setRadius(pos.coords.accuracy || 30);
    }
  }, err => {
    if(!told && err && err.code === 1){ told = true; toast('Allow location access to see where you are on the map'); }
  }, { enableHighAccuracy:true, maximumAge:15000, timeout:20000 });
}
function redrawRoundMapRoute(customers, fallbackCoords, map){
  if(roundMapRouteLine){ roundMapRouteLine.remove(); roundMapRouteLine = null; }
  if(customers.length < 2) return;
  const pointOf = c => fallbackCoords.has(c.id) ? fallbackCoords.get(c.id) : {lat:c.lat, lng:c.lng};
  const latlngs = customers.map(c=>{ const p = pointOf(c); return [p.lat, p.lng]; });
  // Draw a straight-line route immediately (always available), then try to
  // upgrade it to a real road-following line in the background — same
  // road-routing-with-a-fallback approach as "Suggest a route order".
  roundMapRouteLine = L.polyline(latlngs, {color:'#2F9BDE', weight:4, opacity:0.7, dashArray:'6 8'}).addTo(map);
  const thisLine = roundMapRouteLine;
  getOsrmRouteGeometry(customers.map(c=>pointOf(c))).then(roadGeometry=>{
    if(roadGeometry && roundMapLeafletInstance === map && roundMapRouteLine === thisLine){
      thisLine.remove();
      roundMapRouteLine = L.polyline(roadGeometry, {color:'#2F9BDE', weight:4, opacity:0.85}).addTo(map);
    }
  });
}
// Traces an actual road route through the given points, in the order given
// (unlike getOsrmTripOrder above, which is allowed to reorder them) — used to
// draw the route line on the map. Returns null on any failure so the caller
// can fall back to the straight-line version already on screen.
async function getOsrmRouteGeometry(points){
  try{
    const coordStr = points.map(p=>`${p.lng},${p.lat}`).join(';');
    const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`);
    if(!res.ok) return null;
    const json = await res.json();
    if(json.code !== 'Ok' || !json.routes || !json.routes[0]) return null;
    return json.routes[0].geometry.coordinates.map(([lng,lat])=>[lat,lng]);
  }catch(e){ return null; }
}

/* ---------- rendering ---------- */
function render(){
  roundPhaseCache = null;
  if(typeof priceRisesApplyDue === 'function') priceRisesApplyDue(); // scheduled price rises whose start date has come (07-reports-b.js)
  renderBackupBanner();
  renderLastActionBanner();
  renderMarketingFollowUpBanner();
  renderJobAnniversaryBanner();
  renderImportReviewBanner();
  const main = document.getElementById('main');
  main.innerHTML = '';
  document.body.setAttribute('data-tab', currentTab); // lets the landscape CSS lay Today out differently
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tabGroupOf(currentTab)));
  renderSubTabs();

  if(currentTab === 'today'){
    renderTodayHome(main);
  } else if(currentTab === 'schedule'){
    // The editor is this tab's whole page (07c-schedule.js); main stays empty and is hidden by CSS.
    if(typeof scheduleTabRender === 'function') scheduleTabRender();
  } else if(currentTab === 'rounds' && !currentRound){
    renderRoundsList(main);
  } else if(currentTab === 'rounds' && currentRound){
    renderRoundDetail(main, currentRound);
  } else if(currentTab === 'jobs'){
    renderJobs(main);
  } else if(currentTab === 'quotes'){
    renderQuotes(main);
  } else if(currentTab === 'marketing'){
    renderMarketing(main);
  } else if(currentTab === 'enquiries'){
    renderEnquiries(main); // 08g-enquiries.js
  }
  // iPad / desktop extras (08d-desktop.js): the right-pane summary and the keyboard-selected card follow every redraw.
  if(typeof desktopAfterRender === 'function') desktopAfterRender();
  if(typeof todayRunAfterRender === 'function') todayRunAfterRender();
  if(typeof msgAfterRender === 'function') msgAfterRender(); // notes between your two devices (08e-messages.js)
  if(typeof enquiriesCheckStarted === 'function') enquiriesCheckStarted(); // website enquiries set up on another device arrive through live sync (08g-enquiries.js)
  if(typeof enqMarkSalesTab === 'function') enqMarkSalesTab();
  if(typeof todayCelebrateAfterRender === 'function') todayCelebrateAfterRender(); // fireworks when the day's list reaches 100% (02b-today-run.js)
}

// Compact "avg price by property type" row, shown under the Customers/Round
// value/Avg-per-customer stats — both for the all-rounds overview and for a
// single round's own summary (the caller passes in whichever customer list
// applies, already filtered to active/non-paused customers). Square boxes to
// match the stats row above them; short labels so several fit without wrapping.
const PROPERTY_TYPE_ABBR = {'Detached':'Det', 'Semi-detached':'Semi', 'Terraced':'Terr', 'Bungalow':'Bung', 'Flat':'Flat', 'Business':'Biz', 'Not recorded':'NA'};
// A fronts-only clean is a fraction of a full house clean, so it only counts
// as half a house when working out average prices by property type —
// otherwise a handful of cheap fronts-only jobs would drag the average down
// as if they were full cleans.
function houseWeight(c){ return c.frontsOnly ? 0.5 : 1; }
function formatHouseCount(w){ return Number.isInteger(w) ? String(w) : w.toFixed(1); }
// Weighted average £-per-house (via houseWeight) for one property type category,
// over a given list of active customers. Returns null if none of that type.
function avgPricePerHouseForType(list, cat){
  const inCat = list.filter(x => (x.propertyType || 'Not recorded') === cat);
  if(!inCat.length) return null;
  const weight = inCat.reduce((s,x)=>s+houseWeight(x), 0);
  if(!weight) return null;
  const total = inCat.reduce((s,x)=>s+Number(x.price||0),0);
  return total/weight;
}
// The benchmark a customer's price is judged against, for both the "💷 Low"
// badge and the Price review report: the average £-per-house for their own
// property type, within their own round if that round has 4+ active
// customers of that type — otherwise falling back to the average for that
// type across every round, so a small or mixed round can still be judged
// sensibly rather than just being skipped.
function priceReviewBenchmarkInfo(c){
  const cat = c.propertyType || 'Not recorded';
  const roundName = c.round || 'Unassigned';
  const roundTypeCusts = statCustomers().filter(x=>!x.paused && (x.round||'Unassigned')===roundName && (x.propertyType||'Not recorded')===cat);
  if(roundTypeCusts.length >= 4){
    const avg = avgPricePerHouseForType(roundTypeCusts, cat);
    return avg == null ? null : { avg, scope: 'round', n: roundTypeCusts.length };
  }
  const globalTypeCusts = statCustomers().filter(x=>!x.paused && (x.propertyType||'Not recorded')===cat);
  const avg = avgPricePerHouseForType(globalTypeCusts, cat);
  return avg == null ? null : { avg, scope: 'all', n: globalTypeCusts.length };
}
function priceReviewBenchmark(c){ const info = priceReviewBenchmarkInfo(c); return info ? info.avg : null; }
function propertyTypeAvgSummaryHtml(list){
  if(!list || !list.length) return '';
  const categories = [...PROPERTY_TYPES, 'Not recorded'];
  const rows = categories.map(cat=>{
    const inCat = list.filter(c => (c.propertyType || 'Not recorded') === cat);
    if(!inCat.length) return null;
    const weight = inCat.reduce((s,c)=>s+houseWeight(c), 0);
    const total = inCat.reduce((s,c)=>s+Number(c.price||0),0);
    const avg = weight ? total/weight : 0;
    return {cat, weight, avg};
  }).filter(Boolean);
  if(!rows.length) return '';
  return `<div class="summary-overall" style="display:grid; grid-template-columns:repeat(3, 1fr); row-gap:6px;">
    ${rows.map(r=>`<div class="stat"><div class="num">${money(r.avg)}</div><div class="lbl">${escapeHtml(PROPERTY_TYPE_ABBR[r.cat]||r.cat)} (${formatHouseCount(r.weight)})</div></div>`).join('')}
  </div>`;
}

// Bank vs cash: how many customers and how much of the round's value each pays, with percentages.
// Value is the standard price total of active (non-paused) customers, like the round value above.
function paymentMethodSummaryHtml(list){
  if(!list || !list.length) return '';
  const cash = list.filter(isCashCustomer), bank = list.filter(c => !isCashCustomer(c));
  const val = a => a.reduce((s,c) => s + Number(c.price||0), 0);
  const n = list.length, v = val(list);
  const pct = (x, t) => (t > 0 ? Math.round(x / t * 100) : 0) + '%';
  const cell = (num, lbl) => `<div class="stat"><div class="num">${num}</div><div class="lbl">${lbl}</div></div>`;
  return `<div class="summary-overall" style="display:grid; grid-template-columns:repeat(2, 1fr); gap:6px; margin-top:8px;">
    ${cell(`${bank.length} <span style="font-size:0.75rem; font-weight:700; opacity:0.7;">${pct(bank.length, n)}</span>`, '🏦 Bank customers')}
    ${cell(`${cash.length} <span style="font-size:0.75rem; font-weight:700; opacity:0.7;">${pct(cash.length, n)}</span>`, '💷 Cash customers')}
    ${cell(`${money(val(bank))} <span style="font-size:0.75rem; font-weight:700; opacity:0.7;">${pct(val(bank), v)}</span>`, '🏦 Bank value')}
    ${cell(`${money(val(cash))} <span style="font-size:0.75rem; font-weight:700; opacity:0.7;">${pct(val(cash), v)}</span>`, '💷 Cash value')}
  </div>`;
}

// Collapsible "Statistics" box (same look as History / Actions in customer
// details) used on the Work hub and on each round. Remembers whether it was
// left open so a re-render (e.g. after swiping a customer) doesn't snap it shut.
let statsSectionOpen = false;
function statisticsDropdownHtml(innerHtml){
  const chev = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  return `<details class="cust-section"${statsSectionOpen?' open':''} ontoggle="statsSectionOpen=this.open">
    <summary>Statistics ${chev}</summary>
    <div class="cust-section-body">${innerHtml}</div>
  </details>`;
}

/* The old Work landing page (Rounds / Jobs / Schedule buttons) is gone — those are now the Work sub tabs and the
   Schedule tab. Its Statistics box now sits at the top of the Rounds overview (see renderRoundsList). */
function workStatisticsHtml(){
  const activeCustomers = statCustomers().filter(c=>!c.paused);
  const totalCustomers = activeCustomers.length;
  const totalValue = activeCustomers.reduce((sum,c)=>sum+Number(c.price||0),0);
  const totalOwed = activeCustomers.reduce((sum,c)=>{ const s=custStatus(c); return sum + (s.owed ? s.balance : 0); },0);
  const overallAvg = totalCustomers ? totalValue/totalCustomers : 0;
  return statisticsDropdownHtml(`<div class="summary-overall">
      <div class="stat"><div class="num">${totalCustomers}</div><div class="lbl">Customers</div></div>
      <div class="stat"><div class="num">${roundValueOwedHtml(totalValue, totalOwed)}</div><div class="lbl">Round value</div></div>
      <div class="stat"><div class="num">${money(overallAvg)}</div><div class="lbl">Avg / customer</div></div>
    </div>
    ${propertyTypeAvgSummaryHtml(activeCustomers)}
    ${paymentMethodSummaryHtml(activeCustomers)}`);
}

function renderRoundsList(main){
  const rounds = groupByRound(data.customers);
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));

  let html = `<div style="display:flex; align-items:center; justify-content:flex-end; margin-bottom:12px; gap:8px;">
    <div style="display:flex; align-items:center; gap:8px;">
      ${mainScreenHelpBtn('rounds', "()=>setTab('rounds')")}
      <button class="btn-open icon-plain" style="width:38px; height:38px; padding:0;" onclick="openRoundReports(this)" aria-label="Print reports">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/></svg>
      </button>
    </div>
  </div>`;
  html += `<div class="seg-row">
    <button class="seg-btn ${roundsViewMode==='overview'?'active':''}" onclick="setRoundsView('overview')">Rounds</button>
    <button class="seg-btn ${roundsViewMode==='due'?'active':''}" onclick="setRoundsView('due')">Due</button>
    <button class="seg-btn ${roundsViewMode==='text'?'active':''}" onclick="setRoundsView('text')">Text first</button>
    <button class="seg-btn ${roundsViewMode==='owed'?'active':''}" onclick="setRoundsView('owed')">Owed</button>
  </div>`;

  if(!roundNames.length){
    main.innerHTML = html + emptyState('rounds');
    return;
  }

  if(roundsViewMode === 'overview'){
    html += workStatisticsHtml();
    html += `<div class="section-label">Your rounds</div>`;
    let grandCustomers = 0, grandValue = 0, grandOwed = 0;
    roundNames.forEach(rn=>{
      const all = rounds[rn];
      const activeAll = all.filter(c=>!c.paused);
      let activeValue = 0, activeOwed = 0, due=0, owed=0, paused=0;
      all.forEach(c=>{
        const s = custStatus(c);
        if(c.paused){ paused++; return; }
        activeValue += Number(c.price||0);
        if(s.owed) activeOwed += s.balance;
        if(s.cleanBadge && s.cleanBadge.type==='due') due++;
        if(s.owed) owed++;
      });
      const holding = rn === IMPORT_HOLDING_ROUND; // waiting to be checked: shown, but not counted in any total
      if(!holding){ grandCustomers += activeAll.length; grandValue += activeValue; grandOwed += activeOwed; }
      const daysUsed = roundDaysUsed(all);
      html += `<div class="round-card" data-ctx-kind="round" data-ctx-id="${escapeAttr(rn)}" onclick="openRound('${escapeAttr(rn)}')">
        <div>
          <div class="rname">${escapeHtml(rn)}</div>
          <div class="rcount">${activeAll.length} customer${activeAll.length===1?'':'s'} · ${holding ? 'waiting to be checked' : roundValueOwedHtml(activeValue, activeOwed)}${daysUsed.length>1?` · ${daysUsed.length} days`:''}</div>
        </div>
        <div class="badges">
          ${holding ? `<span class="badge due">Needs review</span>` : `${due?`<span class="badge due">${due} due</span>`:''}
          ${owed?`<span class="badge owed">${owed} owe</span>`:''}
          ${paused?`<span class="badge paused">${paused} paused</span>`:''}
          ${(!due&&!owed)?`<span class="badge ok">All clear</span>`:''}`}
          <svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 6l6 6-6 6"/></svg>
        </div>
      </div>`;
    });
    const liveRounds = roundNames.filter(rn => rn !== IMPORT_HOLDING_ROUND).length;
    html += listTotalHtml(`${liveRounds} round${liveRounds===1?'':'s'} · ${grandCustomers} customer${grandCustomers===1?'':'s'} · ${roundValueOwedHtml(grandValue, grandOwed)}`);
  } else if(roundsViewMode === 'due'){
    let anyDue = false;
    let dueGrandCount = 0, dueGrandValue = 0;
    roundNames.forEach(rn=>{
      if(rn === IMPORT_HOLDING_ROUND) return; // not counted until checked
      const dueCusts = rounds[rn].filter(c=>{
        const s = custStatus(c);
        return !c.paused && s.cleanBadge && s.cleanBadge.type==='due';
      }).sort((a,b)=>{
        const daysDueOf = x => { const lc = lastDateOf(x.cleanHistory); return lc ? daysBetween(lc, todayISO()) : 0; };
        return daysDueOf(b) - daysDueOf(a);
      });
      if(!dueCusts.length) return;
      anyDue = true;
      dueGrandCount += dueCusts.length;
      dueGrandValue += dueCusts.reduce((s,c)=>s+Number(c.price||0),0);
      const anyPhone = dueCusts.some(c=>isMobileNumber(c.phone));
      html += `<div class="round-group-header" data-ctx-kind="round" data-ctx-id="${escapeAttr(rn)}" style="display:flex; align-items:center; justify-content:space-between; margin:18px 2px 8px;">
        <div class="section-label" style="margin:0; cursor:pointer;" onclick="goToRoundDue('${escapeAttr(rn)}')">${escapeHtml(rn)} <span style="font-weight:600; color:var(--ink-muted); text-transform:none; letter-spacing:0;">(${dueCusts.length})</span></div>
        ${anyPhone ? `<button onclick="openBulkReminders('due','${escapeAttr(rn)}')" style="background:none; border:none; color:var(--blue); font-size:0.75rem; font-weight:800;">✉️ Remind all</button>` : ''}
      </div>`;
      html += dueCusts.map(c=>custCardHtml(c,'due')).join('');
    });
    const soonAll = dueSoonList(data.customers.filter(c => (c.round||'Unassigned') !== IMPORT_HOLDING_ROUND));
    if(!anyDue){
      html += soonAll.length
        ? `<div style="margin:18px 2px 0; font-weight:800;">Nobody's due today.</div>`
        : `<div class="empty">
        <svg viewBox="0 0 24 24" fill="none" stroke="#66798A" stroke-width="1.6"><path d="M20 6L9 17l-5-5"/></svg>
        <b>Nobody's due</b>
        <p>Everyone's cleaned on schedule.</p>
      </div>`;
    } else {
      html += listTotalHtml(`${dueGrandCount} due · ${money(dueGrandValue)}`);
    }
    html += dueSoonSectionHtml(soonAll, true);
  } else if(roundsViewMode === 'text'){
    const { byRound, all, unsent } = textBeforeDueList();
    if(!all.length){
      html += `<div class="empty">
        <svg viewBox="0 0 24 24" fill="none" stroke="#66798A" stroke-width="1.6"><path d="M20 6L9 17l-5-5"/></svg>
        <b>Nobody to text</b>
        <p>No one due for a clean today needs a text before you arrive.</p>
      </div>`;
    } else {
      if(unsent.some(c=>isMobileNumber(c.phone))){
        html += `<div style="display:flex; justify-content:flex-end; margin:0 2px 10px;">
        <button onclick="openBulkTextBeforeVisit()" style="background:var(--blue-deep); color:#fff; border:none; border-radius:8px; padding:8px 16px; font-weight:800; font-size:0.8125rem;">Text all</button>
      </div>`;
      }
      Object.keys(byRound).forEach(rn=>{
        html += `<div class="section-label" data-ctx-kind="round" data-ctx-id="${escapeAttr(rn)}" style="margin:14px 2px 8px;">${escapeHtml(rn)} <span style="font-weight:600; color:var(--ink-muted); text-transform:none; letter-spacing:0;">(${byRound[rn].length})</span></div>`;
        html += byRound[rn].map(c=>custCardHtml(c)).join('');
      });
      html += listTotalHtml(unsent.length === all.length ? `${all.length} to text` : `${unsent.length} to text · ${all.length - unsent.length} texted`);
    }
  } else if(roundsViewMode === 'owed'){
    html += `<div class="seg-row">
      <button class="seg-btn seg-btn-sm ${owedAgeFilter==='all'?'active':''}" onclick="setOwedAgeFilter('all')">All</button>
      <button class="seg-btn seg-btn-sm ${owedAgeFilter==='0-14'?'active':''}" onclick="setOwedAgeFilter('0-14')">0–14 days</button>
      <button class="seg-btn seg-btn-sm ${owedAgeFilter==='14-30'?'active':''}" onclick="setOwedAgeFilter('14-30')">14–30 days</button>
      <button class="seg-btn seg-btn-sm ${owedAgeFilter==='30+'?'active':''}" onclick="setOwedAgeFilter('30+')">30+ days</button>
    </div>`;
    let anyOwed = false;
    let grandTotal = 0;
    let owedGrandCount = 0;
    roundNames.forEach(rn=>{
      if(rn === IMPORT_HOLDING_ROUND) return; // not counted until checked
      const owedCusts = rounds[rn].filter(c=>custStatus(c).owed && matchesOwedAgeFilter(c))
        .sort((a,b)=> (daysSinceLastPayment(b)-daysSinceLastPayment(a)) || (custStatus(b).balance-custStatus(a).balance));
      if(!owedCusts.length) return;
      anyOwed = true;
      owedGrandCount += owedCusts.length;
      const roundTotal = owedCusts.reduce((s,c)=>s+custStatus(c).balance,0);
      grandTotal += roundTotal;
      const anyPhone = owedCusts.some(c=>isMobileNumber(c.phone));
      html += `<div class="round-group-header" data-ctx-kind="round" data-ctx-id="${escapeAttr(rn)}" style="display:flex; align-items:center; justify-content:space-between; margin:18px 2px 8px;">
        <div class="section-label" style="margin:0;">${escapeHtml(rn)} <span style="font-weight:600; color:var(--ink-muted); text-transform:none; letter-spacing:0;">(owing ${money(roundTotal)})</span></div>
        ${anyPhone ? `<button onclick="openBulkReminders('owed','${escapeAttr(rn)}')" style="background:none; border:none; color:var(--blue); font-size:0.75rem; font-weight:800;">✉️ Remind all</button>` : ''}
      </div>`;
      html += owedCusts.map(c=>custCardHtml(c,'owed')).join('');
    });
    if(!anyOwed){
      html += `<div class="empty">
        <svg viewBox="0 0 24 24" fill="none" stroke="#66798A" stroke-width="1.6"><path d="M20 6L9 17l-5-5"/></svg>
        <b>${owedAgeFilter==='all' ? 'Nobody owes anything' : 'No matches'}</b>
        <p>${owedAgeFilter==='all' ? "Everyone's paid up." : 'Nobody owing falls in that age range.'}</p>
      </div>`;
    } else {
      html += listTotalHtml(`${owedGrandCount} owing · Total owed: ${money(grandTotal)}`);
    }
  }

  main.innerHTML = html;
}

function openRound(rn){ currentRound = rn; reorderMode = false; roundFilterMode = 'all'; roundDayFilter = 'all'; render(); pageScrollTo(0); }
// Same as openRound, but opens straight into that round's Due filter — used
// by the round-name headers on the Rounds > Due overview list.
// Jumps straight to a round's Due list — called both from inside the Rounds
// tab itself, and directly from the Today hero once a round's selected
// there (see selectTodayRound), so this has to switch tabs itself rather
// than assume it's already on the Rounds tab.
function goToRoundDue(rn){
  if(currentTab === 'schedule') scheduleTabHidden();
  rememberScreen();
  currentTab = 'rounds';
  currentRound = rn;
  reorderMode = false;
  roundFilterMode = 'due';
  roundDayFilter = 'all';
  render();
  pageScrollTo(0);
}
// Tapping a round chip on the Today hero picks that round right here on Today: the big card, the list and Start / Map / Reorder
// all narrow to it, ready to press Start, with no jump to the Rounds tab. Tapping the same chip again (or the round's ✕ beside
// Start) goes back to every round. The choice lasts for the day — see todaySelectedRound above for how/when that resets.
// (Tapping the big numbers still opens that round's Due list.)
function selectTodayRound(rn){
  if(todaySelectedRound === rn){ clearTodayRound(); return; }
  todaySelectedRound = rn;
  todaySelectedRoundDate = todayISO();
  render();
}
function backToRounds(){ currentRound = null; reorderMode = false; roundFilterMode = 'all'; roundDayFilter = 'all'; render(); pageScrollTo(0); }
function setRoundFilterMode(v){ roundFilterMode = v; render(); }

// A round's ⋯ button: a drop-down menu (anchor is the button that was tapped).
function openRoundActionsMenu(rn, anchor){
  if(!anchor) return;
  openDropdown(anchor, [
    {label: 'Start round — directions', run: () => startRoundDirections(rn)},
    {label: 'Show map', run: () => showRoundMap(rn)},
    {label: 'Print this round', run: () => printSingleRound(rn)},
    '-',
    {label: 'Defer…', run: () => openDeferSheet('round', rn, anchor)},
    {label: 'Apply price uplift…', run: () => openRoundUpliftSheet(rn)},
    '-',
    {label: 'Delete round…', danger: true, run: () => deleteRound(rn)},
    '-',
    {label: 'Help', run: () => openFocusedHelp('rounds', () => render())}
  ], rn);
}
// Deletes a round and every customer in it (with their history). A safety copy is taken first, and the red bar that
// follows has Undo, which puts the customers back where they were.
function deleteRound(rn){
  const members = [];
  data.customers.forEach((c, i) => { if((c.round || 'Unassigned') === rn) members.push({ c, i }); });
  const n = members.length;
  appConfirm(`Delete the round "${rn}" and its ${n} customer${n === 1 ? '' : 's'}? This removes all their history too. You can undo it straight afterwards.`, {
    title: 'Delete round', confirmLabel: 'Delete round',
    onConfirm: async () => {
      try{ await takeSafetyCopy(`Before deleting the round ${rn}`); }catch(e){}
      const note = getRoundNote(rn);
      const gone = new Set(members.map(m => m.c));
      data.customers = data.customers.filter(c => !gone.has(c));
      if(data.settings.roundNotes) delete data.settings.roundNotes[rn];
      saveData();
      currentRound = null; reorderMode = false;
      render();
      recordLastAction('round', { name: rn, note, members }, 0, `round ${rn} (${n} customer${n === 1 ? '' : 's'})`);
    }
  });
}

/* ---------- round notes ----------
   A short note on a round (e.g. "park on the green", "side gates are locked until 9"), shown under the round's
   name. Kept in settings.roundNotes, keyed by round name. */
function getRoundNote(rn){
  const n = data.settings && data.settings.roundNotes && data.settings.roundNotes[rn];
  return typeof n === 'string' ? n : '';
}
function openRoundNoteSheet(rn){
  const note = getRoundNote(rn);
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">${note ? 'Edit note' : 'Add note'}</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <div style="color:var(--ink-muted); font-size:0.8125rem; font-weight:600; margin-bottom:8px;">${escapeHtml(rn)}</div>
    <textarea id="rn_note" rows="4" placeholder="e.g. Park on the green, side gates locked until 9...">${escapeHtml(note)}</textarea>
    <div class="form-actions">
      <button class="btn-primary" data-rn="${escapeAttr(rn)}" onclick="saveRoundNote(this.dataset.rn)">Save</button>
    </div>
    ${note ? `<button class="btn-danger-text" data-rn="${escapeAttr(rn)}" onclick="saveRoundNote(this.dataset.rn, true)">Remove note</button>` : ''}
  `);
}
function saveRoundNote(rn, remove){
  const el = document.getElementById('rn_note');
  const text = remove || !el ? '' : el.value.trim();
  if(!data.settings.roundNotes) data.settings.roundNotes = {};
  if(text) data.settings.roundNotes[rn] = text; else delete data.settings.roundNotes[rn];
  saveData();
  closeSheet();
  render();
  toast(text ? 'Note saved' : 'Note removed');
}

function renderRoundDetail(main, rn){
  const allInRound = sortByRoute(data.customers.filter(c=>(c.round||'Unassigned')===rn));
  const scope = roundScopeList(rn); // what the filters below select — the list, map, route suggestion and Reorder all use it
  const daysUsed = roundDaysUsed(allInRound);
  const spansMultipleDays = daysUsed.length > 1;

  let shellHtml = `
    <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; gap:8px;">
      <button class="btn-open icon-plain" style="width:auto; padding:8px 14px; display:inline-flex; gap:6px; align-items:center;" onclick="backToRounds()">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M15 6l-6 6 6 6"/></svg> All rounds
      </button>
      <button class="btn-open icon-plain" style="width:auto; padding:8px 14px; font-size:0.7812rem; font-weight:800;" onclick="toggleReorder()">${reorderMode?'Done':'↕ Reorder route'}</button>
    </div>
    <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:8px; margin-bottom:12px;">
      <div style="flex:1; min-width:0;">
        <div data-ctx-kind="round" data-ctx-id="${escapeAttr(rn)}" style="min-height:38px; display:flex; align-items:center;"><h2 style="font-size:1.25rem;">${escapeHtml(rn)}</h2></div>
        ${getRoundNote(rn) ? `<div onclick="openRoundNoteSheet('${escapeAttr(rn)}')" style="margin-top:-2px; font-size:0.8125rem; font-weight:600; color:var(--ink-muted); line-height:1.4; white-space:pre-wrap; overflow-wrap:anywhere;">${escapeHtml(getRoundNote(rn))}</div>` : ''}
      </div>
      <div style="display:flex; align-items:center; flex-shrink:0;">
        <button class="btn-open icon-plain" style="width:38px; height:38px; padding:0; flex-shrink:0;" onclick="openRoundNoteSheet('${escapeAttr(rn)}')" aria-label="${getRoundNote(rn) ? 'Edit note' : 'Add note'}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
        </button>
        <button class="btn-open icon-plain" style="width:38px; height:38px; padding:0; flex-shrink:0;" onclick="openRoundActionsMenu('${escapeAttr(rn)}', this)" aria-label="Round actions">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
        </button>
      </div>
    </div>
  `;

  if(reorderMode){
    const sorted = reorderSort !== 'route';
    shellHtml += `<p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 6px;">Drag the ⠿ handle to set the order you actually visit these customers in (or use the arrows). Use the filters below to reorder just the Due, Owed or a single day's customers.</p>`;
    shellHtml += `<p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 14px;">If this round takes more than one day, use the Day menu on each customer to say which day they are visited on (up to 5).</p>`;
    shellHtml += `<button class="btn-open icon-plain" style="width:100%; margin-bottom:14px; font-weight:800; display:flex; align-items:center; justify-content:center; gap:7px;" onclick="suggestRouteOrder('${escapeAttr(rn)}')">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8a4 4 0 0 0 4-4V7a4 4 0 0 0-4-4H8"/></svg>
      Suggest a route order
    </button>`;
    shellHtml += `<div style="display:flex; align-items:center; gap:10px; margin:0 2px 14px;">
      <label for="reorderSortSel" style="margin:0; font-weight:800; font-size:0.8125rem; flex-shrink:0;">Sort</label>
      <select id="reorderSortSel" onchange="setReorderSort(this.value)" style="flex:1; margin:0;">
        <option value="route"${reorderSort==='route'?' selected':''}>My route order</option>
        <option value="cleaned"${reorderSort==='cleaned'?' selected':''}>Last cleaned (longest ago first)</option>
        <option value="due"${reorderSort==='due'?' selected':''}>Due (now and the next 7 days)</option>
      </select>
    </div>`;
    shellHtml += roundFilterBarsHtml(daysUsed, spansMultipleDays);
    const rscope = sorted ? roundSortedList(rn, reorderSort) : roundReorderList(rn);
    if(sorted){
      shellHtml += `<p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 10px;">${reorderSort === 'due'
        ? 'Showing everyone due now (most overdue first), then everyone due in the next 7 days.'
        : 'Showing the longest since last cleaned first.'} Dragging is off while sorted. You can still change anyone's Day, or save this order as your route.</p>`;
    } else if(scope.length !== allInRound.length){
      shellHtml += `<p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 12px;">Showing ${scope.length} of ${allInRound.length} customers${roundScopeLabel(rn) ? ` (${escapeHtml(roundScopeLabel(rn))})` : ''}. Reordering and route suggestions only affect these — everyone else keeps their place.</p>`;
    }
    if(!allInRound.length){ main.innerHTML = shellHtml + emptyState('customers'); return; }
    if(sorted && !rscope.length){
      main.innerHTML = shellHtml + (reorderSort === 'due' ? `<div style="margin:18px 2px 0; font-weight:800;">Nobody is due now or in the next 7 days.</div>` : emptyState('filter'));
      return;
    }
    if(!sorted && !scope.length){ main.innerHTML = shellHtml + emptyState('filter'); return; }
    if(sorted) shellHtml += `<button class="btn-primary" style="width:100%; margin:0 0 14px;" onclick="useSortedOrderForRoute()">Use this order for my route</button>`;
    const grouped = roundDaysUsed(rscope).length > 1;
    let lastDay = null, dayIdx = 0;
    shellHtml += `<div id="reorderList">` + rscope.map((c,i)=>{
      const day = c.visitDay || 1;
      let head = '';
      if(grouped && day !== lastDay){ head = `<div class="section-label" style="margin:14px 2px 8px;">Day ${day}</div>`; lastDay = day; dayIdx = 0; }
      dayIdx++;
      const first = i === 0 || (grouped && (rscope[i-1].visitDay||1) !== day);
      const last = i === rscope.length-1 || (grouped && (rscope[i+1].visitDay||1) !== day);
      let extra = '';
      if(reorderSort === 'cleaned'){ const lc = reorderLastCleaned(c); extra = `<div style="font-size:0.75rem; font-weight:700; margin-top:2px; color:var(--ink-muted);">${lc ? 'Last cleaned ' + fmtDate(lc) : 'Never cleaned'}${c.paused ? ' · Paused' : ''}</div>`; }
      else if(reorderSort === 'due'){ const di = reorderDueInfo(c); extra = `<div style="font-size:0.75rem; font-weight:700; margin-top:2px; color:${di && di.late ? 'var(--amber)' : 'var(--ink-muted)'};">${di ? escapeHtml(di.label) : ''}</div>`; }
      const dayMenu = `<select aria-label="Day for ${escapeAttr(c.address||'this customer')}" onchange="setVisitDay('${c.id}', this.value)" style="width:auto; min-width:78px; margin:0; padding:6px 8px; font-size:0.75rem; font-weight:800; background:var(--blue-dim); color:var(--blue-deep); border:none; border-radius:10px; flex-shrink:0;">${[1,2,3,4,5].map(d=>`<option value="${d}"${d===day?' selected':''}>Day ${d}</option>`).join('')}</select>`;
      return head + `
      <div class="cust-card reorder-row" data-id="${c.id}" data-day="${day}" style="display:flex; align-items:center; gap:10px; margin-bottom:8px;">
        ${sorted ? '' : `<button type="button" onpointerdown="startDragReorder(event,'${c.id}')" style="background:none; border:none; padding:6px; margin:-6px; color:var(--ink-muted); cursor:grab; touch-action:none; flex-shrink:0;" aria-label="Drag to reorder">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>
        </button>`}
        <div style="flex:1; min-width:0;">
          <div class="cust-addr" style="font-size:0.9375rem; font-weight:800;">${dayIdx}. ${escapeHtml(c.address||'No address')}</div>
          ${c.name?`<div class="cust-name" style="font-size:0.8125rem; color:var(--ink-muted); margin-top:2px;">${escapeHtml(c.name)}</div>`:''}
          ${extra}
        </div>
        ${dayMenu}
        ${sorted ? '' : `<div style="display:flex; flex-direction:column; gap:6px;">
          <button class="btn-open icon-plain" style="width:34px; height:28px; padding:0; opacity:${first?'0.3':'1'};" onclick="moveInRound('${c.id}','up')">▲</button>
          <button class="btn-open icon-plain" style="width:34px; height:28px; padding:0; opacity:${last?'0.3':'1'};" onclick="moveInRound('${c.id}','down')">▼</button>
        </div>`}
      </div>
    `;
    }).join('') + `</div>`;
    main.innerHTML = shellHtml;
    return;
  }

  if(allInRound.length && rn !== IMPORT_HOLDING_ROUND){
    const activeInRound = allInRound.filter(c=>!c.paused);
    const roundTotal = activeInRound.reduce((sum,c)=>sum+Number(c.price||0),0);
    const roundOwed = activeInRound.reduce((sum,c)=>{ const s=custStatus(c); return sum + (s.owed ? s.balance : 0); },0);
    const roundAvg = activeInRound.length ? roundTotal / activeInRound.length : 0;
    shellHtml += statisticsDropdownHtml(`<div class="summary-overall">
      <div class="stat"><div class="num">${activeInRound.length}</div><div class="lbl">Customers</div></div>
      <div class="stat"><div class="num">${roundValueOwedHtml(roundTotal, roundOwed)}</div><div class="lbl">Round value</div></div>
      <div class="stat"><div class="num">${money(roundAvg)}</div><div class="lbl">Avg / customer</div></div>
    </div>
    ${propertyTypeAvgSummaryHtml(activeInRound)}
    ${paymentMethodSummaryHtml(activeInRound)}`);
  }

  shellHtml += roundFilterBarsHtml(daysUsed, spansMultipleDays);

  if(roundFilterMode === 'prices'){
    main.innerHTML = shellHtml + roundPricesHtml(rn, scope, allInRound, spansMultipleDays && roundDayFilter === 'all');
    return;
  }

  let baseList = scope;
  if(roundFilterMode === 'owed'){
    // oldest first — but within each day, so the days stay grouped
    baseList = baseList.slice()
      .sort((a,b)=> ((a.visitDay||1)-(b.visitDay||1)) || (daysSinceLastPayment(b)-daysSinceLastPayment(a)) || (custStatus(b).balance-custStatus(a).balance));
  }
  const custs = baseList;
  // Due and Owed filters show slimmed-down cards (see custCardHtml).
  const cardMode = (roundFilterMode === 'due' || roundFilterMode === 'owed') ? roundFilterMode : undefined;
  // The Due filter also lists who is due in the next 7 days (the same Day filter applies; anyone already in the list above is left out).
  let soonHtml = '';
  if(roundFilterMode === 'due' && rn !== IMPORT_HOLDING_ROUND){
    const shown = new Set(custs.map(c=>c.id));
    const pool = allInRound.filter(c => !shown.has(c.id) && (!spansMultipleDays || roundDayFilter === 'all' || (c.visitDay||1) === roundDayFilter));
    soonHtml = dueSoonSectionHtml(dueSoonList(pool), false);
  }
  if(!custs.length){
    main.innerHTML = shellHtml + (soonHtml ? `<div style="margin:18px 2px 0; font-weight:800;">Nobody's due today.</div>` + soonHtml : emptyState((roundFilterMode!=='all' || roundDayFilter!=='all') ? 'filter' : 'customers'));
    return;
  }
  if(spansMultipleDays && roundDayFilter === 'all'){
    // Insert a divider wherever the visit day changes, so it's clear where one day's
    // work ends and the next begins when viewing the whole round in route order.
    let lastDay = null;
    custs.forEach(c=>{
      const d = c.visitDay || 1;
      if(d !== lastDay){
        shellHtml += `<div class="day-divider">Day ${d}</div>`;
        lastDay = d;
      }
      shellHtml += custCardHtml(c, cardMode);
    });
  } else {
    shellHtml += custs.map(c=>custCardHtml(c, cardMode)).join('');
  }
  if(roundFilterMode === 'owed'){
    const owedTotal = custs.reduce((sum,c)=>sum+custStatus(c).balance,0);
    shellHtml += listTotalHtml(`${custs.length} owing · Total owed: ${money(owedTotal)}`);
  } else if(roundFilterMode === 'due'){
    // custs here includes customers already cleaned today (kept visible per the
    // "stays till end of day" behaviour above) — the total should only count
    // what's actually still left to do, not what's already been done.
    const remaining = custs.filter(c=>!c.paused && custStatus(c).lastClean !== todayISO());
    const remainingTotal = remaining.reduce((sum,c)=>sum+Number(c.price||0),0);
    shellHtml += listTotalHtml(rn === IMPORT_HOLDING_ROUND ? `${remaining.length} remaining` : `${remaining.length} remaining · ${money(remainingTotal)}`);
    shellHtml += soonHtml;
  } else {
    const activeCusts = custs.filter(c=>!c.paused);
    const listTotal = activeCusts.reduce((sum,c)=>sum+Number(c.price||0),0);
    shellHtml += listTotalHtml(`${activeCusts.length} customer${activeCusts.length===1?'':'s'}${rn === IMPORT_HOLDING_ROUND ? '' : ` · ${money(listTotal)}`}`);
  }
  main.innerHTML = shellHtml;
}

function emptyState(kind){
  if(kind==='rounds'){
    return `<div class="empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="#66798A" stroke-width="1.6"><path d="M4 4h16v12H4z"/><path d="M4 10h16M10 4v12"/></svg>
      <b>No customers yet</b>
      <p>Add them one at a time, or bring in a whole round from a spreadsheet.</p>
    </div>
    <button class="backup-btn" onclick="openCustomerForm();">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="16" y1="11" x2="22" y2="11"/></svg>
      <div><div class="t1">Add your first customer</div><div class="t2">Address, price, round, and how often they're due</div></div>
    </button>
    <button class="backup-btn" onclick="document.getElementById('importSpreadsheetFile').click();">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v16H4z"/><path d="M4 10h16M10 4v16"/></svg>
      <div><div class="t1">Import from a spreadsheet</div><div class="t2">.csv or .xlsx — bring in a whole round at once</div></div>
    </button>`;
  }
  return `<div class="empty">
    <svg viewBox="0 0 24 24" fill="none" stroke="#66798A" stroke-width="1.6"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
    <b>No matches</b>
    <p>Try a different filter.</p>
  </div>`;
}

function needsPriceReview(c){
  if(c.paused) return false; // paused customers are left out of the price review (and its 📈 Review badge)
  const lastIncrease = getLastPriceIncreaseDate(c);
  if(!lastIncrease) return false;
  const target = nextDueISO(c) || todayISO();
  return daysBetween(lastIncrease, target) >= 365;
}

// Small "Cash" / "Bank" badge: how this customer usually pays. Shown on one-off job cards linked to a
// customer; customer cards no longer show it (it lives in the press-and-hold info box instead).
function payMethodBadgeHtml(c){
  return isCashCustomer(c)
    ? `<span class="badge paused" title="Pays by cash">💷 Cash</span>`
    : `<span class="badge paused" title="Pays by bank transfer">🏦 Bank</span>`;
}
// mode: 'due' shows only clean-related info (clean status, text-first, day, fronts
// only, the "cleaned today" text button); 'owed' shows only payment info (what's
// owed, chase / reminder badges and the Chase button); anything else shows the lot.
// opts.balance: show what the customer owes or has in credit even on a 'due' card (the Today list does; a settled
// account shows nothing there, rather than a Paid up badge on every card).
function custCardHtml(c, mode, opts){
  const showBal = !!(opts && opts.balance);
  const showClean = mode !== 'owed';
  const showPay = mode !== 'due';
  const showExtras = !mode; // photos, price review, price-low
  const s = custStatus(c);
  const roundCustomers = data.customers.filter(x=>(x.round||'Unassigned')===(c.round||'Unassigned'));
  const showDayBadge = roundDaysUsed(roundCustomers).length > 1;
  // Judged against the average for this customer's own property type — see
  // priceReviewBenchmark for the round-then-global fallback logic.
  const typeBenchmark = priceReviewBenchmark(c);
  const ownPerHouse = Number(c.price||0) / houseWeight(c);
  const belowTypeAvg = typeBenchmark != null && typeBenchmark > 0 && ownPerHouse < typeBenchmark * 0.85;
  // How far under the benchmark they are, for their own house count (a fronts-only
  // customer counts as half a house, matching how the benchmark is worked out).
  const lowBy = belowTypeAvg ? Math.max(0, Math.round((typeBenchmark * houseWeight(c) - Number(c.price||0)) * 100) / 100) : 0;
  return `<div class="swipe-wrap">
    <div class="swipe-bg swipe-bg-left">✓ Cleaned</div>
    <div class="swipe-bg swipe-bg-right">💷 Paid</div>
    <div class="cust-card" data-id="${c.id}" data-kind="customer">
      <div class="cust-top" onclick="${(c.round || 'Unassigned') === IMPORT_HOLDING_ROUND ? `openCustomerEdit('${c.id}')` : `openCustomerInfoBox('${c.id}')`}">
        <div>
          <div class="cust-addr" style="font-size:1rem; font-weight:800; color:var(--ink);">${escapeHtml(c.address||'No address')}</div>
          ${(c.name||c.phone) ? `<div class="cust-name" style="font-size:0.8125rem; font-weight:600; color:var(--ink-muted); margin-top:2px;">${[escapeHtml(c.name||''), c.phone?escapeHtml(c.phone):''].filter(Boolean).join(' · ')}</div>` : ''}
        </div>
        <div class="cust-right">
          <div class="cust-price">${money(c.price)}</div>
          <div class="cust-btn-row">
            ${c.phone ? `<button class="call-btn" onclick="event.stopPropagation(); callCustomer('customer','${c.id}', this)" title="Call" aria-label="Call">${CALL_ICON}</button>` : ''}
            ${c.address ? `<button class="dir-btn" onclick="event.stopPropagation(); openDirections('customer','${c.id}')" title="Directions" aria-label="Directions">${DIRECTIONS_ICON}</button>` : ''}
          </div>
        </div>
      </div>
      <div class="cust-meta">
        ${showClean ? (s.cleanBadge ? `<span class="badge ${s.cleanBadge.type}"${c.paused&&c.pauseDate?` title="Paused since ${fmtDate(c.pauseDate)}"`:''}>${s.cleanBadge.text}</span>` : '') : ''}
        ${(showClean && opts && opts.soon && !s.cleanBadge) ? `<span class="badge scheduled">Due ${dueSoonLabel(opts.soon)}</span>` : ''}
        ${(showPay || showBal) ? (s.owed ? `<span class="badge owed">Owes ${money(s.balance)}${daysSinceLastPayment(c) ? ` · ${daysSinceLastPayment(c)}d` : ''}</span>` : s.credit ? `<span class="badge ok">Credit ${money(Math.abs(s.balance))}</span>` : showPay ? `<span class="badge ok">Paid up</span>` : '') : ''}
        ${(showPay && s.owed && (c.paymentReminderCount||0) >= 2) ? `<span class="badge escalate" title="${c.paymentReminderCount} payment reminders sent, still unpaid">⚠ Chase</span>` : ''}
        ${(showPay && s.owed && c.paymentReminderSent) ? `<span class="badge paused">🔔 ${fmtDate(c.paymentReminderSentDate).split(' ').slice(0,2).join(' ')}</span>` : ''}
        ${(showExtras && c.photos && c.photos.length) ? `<span class="badge paused">📷 ${c.photos.length}</span>` : ''}
        ${(showExtras && needsPriceReview(c)) ? `<span class="badge due" title="12+ months since last price increase">📈 Review</span>` : ''}
        ${(showExtras && belowTypeAvg) ? `<span class="badge due" title="${money(lowBy)} below the average for ${escapeAttr(c.propertyType||'Not recorded')}">💷 Low by ${money(lowBy)}</span>` : ''}
        ${(showClean && couldntCleanActive(c)) ? `<span class="badge escalate" title="Couldn't be cleaned on ${fmtDate(c.couldntCleanDate)}">🚫 Couldn't clean ${fmtDate(c.couldntCleanDate).split(' ').slice(0,2).join(' ')}</span>` : ''}
        ${(showClean && c.frontsOnly) ? `<span class="badge paused">Fronts only</span>` : ''}
        ${(showClean && c.textBeforeVisit) ? textFirstBadgeHtml(c) : ''}
        ${(showClean && showDayBadge) ? `<span class="badge anniversary">Day ${c.visitDay||1}</span>` : ''}
        ${(showPay && s.owed && isMobileNumber(c.phone)) ? `<button onclick="event.stopPropagation(); chaseCustomer('${c.id}')" style="display:inline-flex; align-items:center; gap:4px; background:var(--red-dim); color:var(--red); border:none; border-radius:20px; padding:5px 10px; font-size:0.7188rem; font-weight:800; line-height:1;">✉️ Chase</button>` : ''}
        ${(showClean && isMobileNumber(c.phone) && s.lastClean===todayISO()) ? (
          c.cleanedTodayTextSentDate === s.lastClean
            ? `<button onclick="event.stopPropagation(); sendTemplate('${c.id}','cleanedToday')" title="Sent — tap to send again" style="display:inline-flex; align-items:center; gap:4px; background:var(--green-dim); color:var(--green); border:none; border-radius:20px; padding:5px 10px; font-size:0.7188rem; font-weight:800; line-height:1;">✓ Text sent</button>`
            : `<button onclick="event.stopPropagation(); sendTemplate('${c.id}','cleanedToday')" style="display:inline-flex; align-items:center; gap:4px; background:var(--green-dim); color:var(--green); border:none; border-radius:20px; padding:5px 10px; font-size:0.7188rem; font-weight:800; line-height:1;">💬 Cleaned today</button>`
        ) : ''}
        ${(showClean && s.lastClean===todayISO() && !isMobileNumber(c.phone)) ? `<span class="badge ok">✓ Cleaned today</span>` : ''}
      </div>
    </div>
  </div>`;
}

// fromSwipe: true when this came from swiping a card. A halfway swipe (clean) then jumps straight
// to the messaging app with the "windows cleaned today" text ready to send (see
// prepareCleanedTodayText) — one tap in Messages instead of opening a preview first.
// Swiping all the way (clean and paid) does NOT send a text: it only moves the list on to the next customer.
// After a customer is swiped cleaned, the list moves on: remember who is next, then scroll them to the top.
function nextCustomerIdInList(id){
  if(typeof todayRunActive === 'function' && todayRunActive()) return null; // the Today list moves itself (02b-today-run.js)
  const cards = Array.from(document.querySelectorAll('#main .cust-card[data-kind="customer"]'));
  const i = cards.findIndex(c => c.dataset.id === id);
  return (i >= 0 && i < cards.length - 1) ? cards[i + 1].dataset.id : null;
}
function scrollToCustomerCard(id){
  if(!id) return;
  const el = document.querySelector(`#main .cust-card[data-kind="customer"][data-id="${CSS.escape(id)}"]`);
  if(!el) return;
  pageScrollToEl(el, 0, 14);
}
// A customer can only be cleaned once a day: a second clean on the same date is refused.
function cleanedOn(c, iso){ return (c.cleanHistory || []).some(e => e.date === iso); }
function quickClean(id, fromSwipe){
  const c = data.customers.find(x=>x.id===id);
  if(cleanedOn(c, todayISO())){ toast(`${c.name||c.address||'This customer'} is already marked cleaned today`); return; }
  const prevDeferUntil = c.deferUntil;
  c.cleanHistory = c.cleanHistory || [];
  c.cleanHistory.push({date: todayISO(), amount: c.price||0});
  c.deferUntil = null;
  const text = fromSwipe ? prepareCleanedTodayText(c) : null;
  const nextId = fromSwipe ? nextCustomerIdInList(id) : null;
  saveData(); render();
  if(nextId) scrollToCustomerCard(nextId);
  toast(`Marked ${c.name||c.address||'customer'} as cleaned today`, 'Undo', () => {
    c.cleanHistory.pop();
    c.deferUntil = prevDeferUntil;
    if(text) text.undo();
    saveData(); render();
  });
  if(text) sendPhoneMessage(c.phone, text.msg);
}
function quickPaid(id){
  const c = data.customers.find(x=>x.id===id);
  const prev = { paymentReminderSent: c.paymentReminderSent, paymentReminderSentDate: c.paymentReminderSentDate, paymentReminderCount: c.paymentReminderCount };
  c.paymentHistory = c.paymentHistory || [];
  c.paymentHistory.push({date: todayISO(), amount: c.price||0});
  c.paymentReminderSent = false;
  c.paymentReminderSentDate = null;
  c.paymentReminderCount = 0;
  saveData(); render();
  toast(`Marked ${c.name||c.address||'customer'} as paid`, 'Undo', () => {
    c.paymentHistory.pop();
    Object.assign(c, prev);
    saveData(); render();
  });
}
function quickCleanAndPaid(id, fromSwipe){
  const c = data.customers.find(x=>x.id===id);
  const today = todayISO();
  if(cleanedOn(c, today)){ toast(`${c.name||c.address||'This customer'} is already marked cleaned today`); return; }
  const prev = { deferUntil: c.deferUntil, paymentReminderSent: c.paymentReminderSent, paymentReminderSentDate: c.paymentReminderSentDate, paymentReminderCount: c.paymentReminderCount };
  c.cleanHistory = c.cleanHistory || [];
  c.cleanHistory.push({date: today, amount: c.price||0});
  c.deferUntil = null;
  c.paymentHistory = c.paymentHistory || [];
  c.paymentHistory.push({date: today, amount: c.price||0});
  c.paymentReminderSent = false;
  c.paymentReminderSentDate = null;
  c.paymentReminderCount = 0;
  const nextId = fromSwipe ? nextCustomerIdInList(id) : null;
  saveData(); render();
  if(nextId) scrollToCustomerCard(nextId);
  toast(`Marked ${c.name||c.address||'customer'} as cleaned and paid today`, 'Undo', () => {
    c.cleanHistory.pop();
    c.paymentHistory.pop();
    Object.assign(c, prev);
    saveData(); render();
  });
}

function useCurrentLocation(){
  if(!navigator.geolocation){ toast('Location not available on this device'); return; }
  toast('Getting your location…');
  navigator.geolocation.getCurrentPosition(async (pos)=>{
    const {latitude, longitude} = pos.coords;
    const field = document.getElementById('f_address');
    if(!field) return;
    try{
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${latitude}&lon=${longitude}`);
      if(!res.ok) throw new Error('bad response');
      const json = await res.json();
      const a = (json && json.address) || {};
      const road = [a.house_number, (a.road || a.pedestrian || a.footway || '')].filter(Boolean).join(' ');
      const town = a.town || a.city || a.village || a.suburb || a.hamlet || '';
      const postcode = a.postcode || '';
      const shortAddress = [road, town, postcode].filter(Boolean).join(', ');
      if(shortAddress){
        field.value = shortAddress;
        toast('Address filled from your location');
      } else if(json && json.display_name){
        field.value = json.display_name;
        toast('Address filled from your location');
      } else {
        throw new Error('no address found');
      }
    }catch(e){
      field.value = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
      toast('Got your coordinates — no signal to look up the address');
    }
  }, ()=>{
    toast('Could not get your location — check location permission');
  }, {enableHighAccuracy:true, timeout:12000});
}

