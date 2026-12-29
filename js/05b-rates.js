/* ---------- My rates ----------
   What you charge, entered once (Marketing > Pricing > My rates) and used to suggest a price whenever you add a customer, quote or job:
   - bands: a property type and a range of bedrooms (2-3 semi, 4+ semi, detached 3-4, detached 5+, bungalow...) with a price for
     windows, and optionally for gutters and fascias. The first band that matches is used.
   - extras added to a regular clean (conservatory, extension, garage door), fronts only as a percentage of the price, an extra
     percentage for houses cleaned every 8 weeks or less often, and a minimum price.
   Prices are for one regular (4-weekly) clean. Where a percentage makes a price that is not a whole number it is rounded up to the next pound.
   It only ever suggests: nothing changes until you tap "Use" or "Add to quote". Stored in data.settings.rateCard. */
const RATE_BEDROOM_CHOICES = ['Studio', '1', '2', '3', '4', '5', '6+'];
const RATE_START_BANDS = [
  { type: 'Terraced' },
  { type: 'Semi-detached', minBeds: 2, maxBeds: 3 },
  { type: 'Semi-detached', minBeds: 4 },
  { type: 'Detached', minBeds: 3, maxBeds: 4 },
  { type: 'Detached', minBeds: 5 },
  { type: 'Bungalow' },
  { type: 'Flat' },
  { type: 'Business' }
];
// A bedrooms choice as a number for comparing with a band (Studio counts as 0, "6+" as 6); null when not set.
function bedroomsNum(v){
  const s = String(v == null ? '' : v).trim();
  if(!s) return null;
  if(s === 'Studio') return 0;
  if(s === '6+') return 6;
  const n = parseInt(s, 10);
  return (isFinite(n) && n >= 0 && n <= 20) ? n : null;
}
function bedroomsText(v){
  const s = String(v == null ? '' : v).trim();
  if(!s) return '';
  if(s === 'Studio') return 'Studio';
  return s === '1' ? '1 bedroom' : s + ' bedrooms';
}
// A price or percentage typed in: a number of at least 0 (pence kept), or null when blank / not a number.
function rateNum(v){
  if(v === '' || v == null) return null;
  const n = Number(v);
  return (isFinite(n) && n >= 0 && n <= 100000) ? Math.round(n * 100) / 100 : null;
}
function rateBeds(v){
  const n = rateNum(v);
  return (n == null || n > 20) ? null : Math.round(n);
}
// Whatever is stored (or typed in) as a safe rate card: only known property types, only numbers, sensible limits.
function rateCardClean(raw){
  raw = (raw && typeof raw === 'object') ? raw : {};
  const srcBands = Array.isArray(raw.bands) ? raw.bands : (raw.bands === undefined ? RATE_START_BANDS : []);
  const bands = srcBands.slice(0, 40).filter(b => b && PROPERTY_TYPES.indexOf(b.type) !== -1).map(b => {
    let min = rateBeds(b.minBeds), max = rateBeds(b.maxBeds);
    if(min != null && max != null && min > max){ const t = min; min = max; max = t; }
    return { type: b.type, minBeds: min, maxBeds: max, windows: rateNum(b.windows), gutters: rateNum(b.gutters), fascias: rateNum(b.fascias) };
  });
  const ex = (raw.extras && typeof raw.extras === 'object') ? raw.extras : {};
  const pct = (v, dflt) => { const n = rateNum(v); return n == null ? dflt : Math.min(n, 1000); };
  return {
    bands,
    extras: { conservatory: rateNum(ex.conservatory), extension: rateNum(ex.extension), garageDoor: rateNum(ex.garageDoor) },
    frontsOnlyPct: Math.min(pct(raw.frontsOnlyPct, 50), 100),
    longGapWeeks: Math.max(2, Math.round(pct(raw.longGapWeeks, 8))),
    longGapPct: pct(raw.longGapPct, 25),
    minPrice: rateNum(raw.minPrice)
  };
}
function rateCardGet(){ return rateCardClean(data.settings && data.settings.rateCard); }
function rateCardHasRates(rc){ return rc.bands.some(b => b.windows != null); }
function rateCardSetCount(rc){ return rc.bands.filter(b => b.windows != null).length; }
// "Semi-detached · 2–3 bedrooms", "Detached · 5+ bedrooms", "Bungalow"
function rateBandLabel(b){
  let beds = '';
  if(b.minBeds != null && b.maxBeds != null) beds = b.minBeds === b.maxBeds ? `${b.minBeds} bedroom${b.minBeds === 1 ? '' : 's'}` : `${b.minBeds}–${b.maxBeds} bedrooms`;
  else if(b.minBeds != null) beds = `${b.minBeds}+ bedrooms`;
  else if(b.maxBeds != null) beds = `up to ${b.maxBeds} bedrooms`;
  return b.type + (beds ? ' · ' + beds : '');
}
// Which band applies: { band } or { reason } where reason is 'type' (nothing chosen), 'noBand', 'bedrooms' (needed to choose) or 'noRate' (band has no price yet).
function rateBandFor(rc, type, beds){
  if(!type) return { reason: 'type' };
  const cands = rc.bands.filter(b => b.type === type);
  if(!cands.length) return { reason: 'noBand' };
  const n = bedroomsNum(beds);
  let band = null;
  if(n == null){
    if(cands.every(b => b.minBeds == null && b.maxBeds == null)) band = cands[0];
    else return { reason: 'bedrooms' };
  } else {
    band = cands.find(b => (b.minBeds == null || n >= b.minBeds) && (b.maxBeds == null || n <= b.maxBeds)) || null;
    if(!band) return { reason: 'noBand' };
  }
  return band.windows == null ? { reason: 'noRate', band } : { band };
}
// Two bands of the same type whose bedroom ranges overlap (the first listed wins), as "A and B" label pairs.
function rateBandOverlaps(rc){
  const lo = b => b.minBeds == null ? -1 : b.minBeds, hi = b => b.maxBeds == null ? 99 : b.maxBeds, out = [];
  for(let i = 0; i < rc.bands.length; i++) for(let j = i + 1; j < rc.bands.length; j++){
    const a = rc.bands[i], b = rc.bands[j];
    if(a.type === b.type && lo(a) <= hi(b) && lo(b) <= hi(a)) out.push(`${rateBandLabel(a)} and ${rateBandLabel(b)}`);
  }
  return out;
}
// The price from the rate card for one property. input: propertyType, bedrooms, frontsOnly, addOnConservatory, addOnExtension,
// addOnGarageDoor and weeks (how often they are cleaned; omit for 4). Returns { ok:true, band, lines, price, missing } or { ok:false, reason, band? }.
function rateCardQuote(rc, input){
  input = input || {};
  const f = rateBandFor(rc, input.propertyType, input.bedrooms);
  if(f.reason || !f.band) return { ok: false, reason: f.reason || 'noBand', band: f.band };
  const band = f.band, lines = [], missing = [];
  let sub = band.windows;
  lines.push({ kind: 'windows', label: rateBandLabel(band), amount: band.windows });
  if(input.frontsOnly && rc.frontsOnlyPct < 100){
    const fr = roundUpToPound(band.windows * rc.frontsOnlyPct / 100);
    lines.push({ kind: 'fronts', label: `Fronts only (${rc.frontsOnlyPct}%)`, amount: fr - band.windows });
    sub = fr;
  }
  [['addOnConservatory', 'conservatory', 'Conservatory'], ['addOnExtension', 'extension', 'Extension'], ['addOnGarageDoor', 'garageDoor', 'Garage door']].forEach(([flag, key, label]) => {
    if(!input[flag]) return;
    if(rc.extras[key] == null){ missing.push(label); return; }
    lines.push({ kind: key, label, amount: rc.extras[key] });
    sub += rc.extras[key];
  });
  const weeks = Number(input.weeks) || 4;
  if(weeks >= rc.longGapWeeks && rc.longGapPct > 0){
    const up = roundUpToPound(sub * (1 + rc.longGapPct / 100));
    if(up > sub){ lines.push({ kind: 'gap', label: `Every ${weeks} weeks (+${rc.longGapPct}%)`, amount: up - sub }); sub = up; }
  }
  if(rc.minPrice != null && sub < rc.minPrice){ lines.push({ kind: 'min', label: 'Minimum price', amount: rc.minPrice - sub }); sub = rc.minPrice; }
  return { ok: true, band, lines, price: Math.round(sub * 100) / 100, missing };
}
// The same, as quote / job lines: windows (fronts only and the minimum folded in), then each extra. Not the every-N-weeks percentage: a quote is for one visit.
// With weeks (4, 8...) it is the price for a regular clean at that frequency instead: the every-N-weeks percentage is folded into the windows line
// (so the lines add up to rateCardQuote's price for those weeks) and the line says how often.
function rateCardItems(rc, input, weeks){
  const wk = Number(weeks) || 0;
  const q = rateCardQuote(rc, Object.assign({}, input, { weeks: wk || 4 }));
  if(!q.ok) return [];
  const keep = q.lines.filter(l => wk || l.kind !== 'gap');
  const windows = keep.filter(l => l.kind === 'windows' || l.kind === 'fronts' || l.kind === 'min' || l.kind === 'gap').reduce((s, l) => s + l.amount, 0);
  const items = [{ desc: 'Window cleaning' + (input && input.frontsOnly ? ' (fronts only)' : '') + (wk ? ` (every ${wk} weeks)` : '') + ' — ' + q.band.type + (q.band.minBeds != null || q.band.maxBeds != null ? ' ' + rateBandLabel(q.band).split(' · ')[1] : ''), price: Math.round(windows * 100) / 100 }];
  keep.filter(l => ['conservatory', 'extension', 'garageDoor'].indexOf(l.kind) !== -1).forEach(l => items.push({ desc: l.label, price: l.amount }));
  return items;
}

/* ----- the suggestion shown under the property fields of the customer, quote and job forms ----- */
function rateFormInput(prefix){
  const el = id => document.getElementById(prefix + id);
  const fq = document.getElementById('f_freq');
  return {
    propertyType: el('_propertyType') ? el('_propertyType').value : '',
    bedrooms: el('_bedrooms') ? el('_bedrooms').value : '',
    frontsOnly: !!(el('_frontsOnly') && el('_frontsOnly').checked),
    addOnConservatory: !!(el('_addOnConservatory') && el('_addOnConservatory').checked),
    addOnExtension: !!(el('_addOnExtension') && el('_addOnExtension').checked),
    addOnGarageDoor: !!(el('_addOnGarageDoor') && el('_addOnGarageDoor').checked),
    weeks: (prefix === 'f' && fq) ? (parseInt(fq.value, 10) || 4) : 4
  };
}
function rateBoxUpdate(prefix){
  const box = document.getElementById(prefix + '_rateBox');
  if(!box) return;
  const rc = rateCardGet(), inp = rateFormInput(prefix);
  const small = 'font-size:0.75rem; color:var(--ink-muted); line-height:1.45;';
  const link = `<button type="button" style="background:none; border:none; padding:0; color:var(--accent); font-weight:700; font-size:0.75rem;" onclick="openRateCard()">My rates</button>`;
  if(!rateCardHasRates(rc)){
    box.innerHTML = inp.propertyType ? `<div style="${small}">💷 Set up ${link} (Marketing › Pricing) to see a suggested price here.</div>` : '';
    return;
  }
  const q = rateCardQuote(rc, inp);
  if(!q.ok){
    const msg = { type: '', noBand: `No rate set for ${escapeHtml(inp.propertyType)}${inp.bedrooms ? ' with ' + escapeHtml(bedroomsText(inp.bedrooms)) : ''} yet.`,
      bedrooms: 'Choose the number of bedrooms to see your rate.', noRate: `No windows price set yet for ${escapeHtml(q.band ? rateBandLabel(q.band) : inp.propertyType)}.` }[q.reason];
    box.innerHTML = msg ? `<div style="${small}">💷 ${msg} ${q.reason === 'bedrooms' ? '' : link}</div>` : '';
    return;
  }
  const parts = q.lines.filter(l => l.kind !== 'gap').map(l => `${escapeHtml(l.label)} ${l.amount < 0 ? '−' : (l.kind === 'windows' ? '' : '+')}${money(Math.abs(l.amount))}`).join(' · ');
  const miss = q.missing.length ? `<div style="${small} color:var(--amber);">No price set for ${escapeHtml(q.missing.join(', '))}. ${link}</div>` : '';
  const box2 = 'background:var(--blue-dim); border-radius:12px; padding:10px 12px;';
  const extra = (label, amt, key) => amt != null ? `<button type="button" class="btn-open" style="width:auto; padding:6px 10px; font-size:0.75rem; font-weight:800;" onclick="rateAddService('${prefix}','${key}')">+ ${label} ${money(amt)}</button>` : '';
  const both = (w) => rateCardQuote(rc, Object.assign({}, inp, { weeks: w }));
  const gapNote = (qq, w) => { const g = qq.lines.find(l => l.kind === 'gap'); return g ? ` · includes ${money(g.amount)} (+${rc.longGapPct}%) for cleaning less often` : ''; };
  if(prefix === 'f'){
    // The price for 4-weekly and for 8-weekly cleans side by side (plus their own frequency when it is something else).
    const cur = parseFloat((document.getElementById('f_price') || {}).value);
    const freqs = [4, 8]; if(freqs.indexOf(inp.weeks) === -1) freqs.push(inp.weeks);
    freqs.sort((a, b) => a - b);
    const row = w => {
      const qq = both(w), same = isFinite(cur) && Math.abs(cur - qq.price) < 0.005;
      return `<div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:5px 0;">
        <div><div style="font-weight:800;">Every ${w} weeks: ${money(qq.price)}</div>${gapNote(qq, w) ? `<div style="${small}">${gapNote(qq, w).slice(3)}</div>` : ''}</div>
        ${same ? `<span style="${small} font-weight:700;">✓ matches</span>` : `<button type="button" class="btn-open" style="width:auto; padding:7px 12px; font-size:0.8125rem; font-weight:800;" onclick="rateUsePrice('f', ${w})">Use ${money(qq.price)}</button>`}
      </div>`;
    };
    box.innerHTML = `<div style="${box2}">
      <div style="font-weight:800; margin-bottom:2px;">💷 From my rates</div>
      ${freqs.map(row).join('')}
      <div style="${small} margin-top:3px;">${parts}</div>${miss}
    </div>`;
    return;
  }
  if(prefix === 'q'){
    // A quote: the price at 4-weekly and at 8-weekly, each with its own button to put those lines on the quote.
    const row = w => {
      const qq = both(w), total = rateCardItems(rc, inp, w).reduce((s, i) => s + i.price, 0);
      return `<div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:5px 0;">
        <div><div style="font-weight:800;">Every ${w} weeks: ${money(total)}</div>${gapNote(qq, w) ? `<div style="${small}">${gapNote(qq, w).slice(3)}</div>` : ''}</div>
        <button type="button" class="btn-open" style="width:auto; padding:7px 12px; font-size:0.8125rem; font-weight:800;" onclick="rateAddItems('q', ${w})">Add to quote</button>
      </div>`;
    };
    box.innerHTML = `<div style="${box2}">
      <div style="font-weight:800; margin-bottom:2px;">💷 From my rates</div>
      ${row(4)}${row(8)}
      <div style="${small} margin-top:3px;">${parts}</div>${miss}
      ${(q.band.gutters != null || q.band.fascias != null) ? `<div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:8px;">${extra('Gutter cleaning', q.band.gutters, 'gutters')}${extra('Fascia cleaning', q.band.fascias, 'fascias')}</div>` : ''}
    </div>`;
    return;
  }
  box.innerHTML = `<div style="${box2}">
    <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
      <div style="font-weight:800;">💷 From my rates: ${money(rateCardItems(rc, inp).reduce((s, i) => s + i.price, 0))}</div>
      <button type="button" class="btn-open" style="width:auto; padding:7px 12px; font-size:0.8125rem; font-weight:800;" onclick="rateAddItems('${prefix}')">Add to ${prefix === 'q' ? 'quote' : 'job'}</button>
    </div>
    <div style="${small} margin-top:3px;">${parts}</div>${miss}
    ${(q.band.gutters != null || q.band.fascias != null) ? `<div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:8px;">${extra('Gutter cleaning', q.band.gutters, 'gutters')}${extra('Fascia cleaning', q.band.fascias, 'fascias')}</div>` : ''}
  </div>`;
}
function rateBoxRefreshAll(){
  document.querySelectorAll('#sheet [id$="_rateBox"]').forEach(el => rateBoxUpdate(el.id.replace(/_rateBox$/, '')));
}
// weeks (4 or 8...): the price for that frequency, and the customer's frequency is set to match.
function rateUsePrice(prefix, weeks){
  const inp = rateFormInput(prefix);
  if(weeks) inp.weeks = weeks;
  const q = rateCardQuote(rateCardGet(), inp);
  const el = document.getElementById(prefix + '_price');
  if(!q.ok || !el) return;
  const fq = document.getElementById('f_freq');
  if(weeks && prefix === 'f' && fq){ fq.value = weeks; fq.dispatchEvent(new Event('input', { bubbles: true })); }
  el.value = q.price;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  rateBoxUpdate(prefix);
  toast(weeks && prefix === 'f' ? `Price set to ${money(q.price)}, cleaned every ${weeks} weeks` : `Price set to ${money(q.price)}`);
}
// Puts a line in a quote / job form's list: into the empty line if there is one, else a new line.
function rateFillItem(prefix, desc, price){
  const wrap = document.getElementById(prefix + '_itemRows');
  if(!wrap) return;
  let rows = wrap.querySelectorAll('.q-item-row'), last = rows[rows.length - 1];
  if(!last || last.querySelector('.q-item-desc').value.trim() || last.querySelector('.q-item-price').value){
    addQuoteItemRow(prefix);
    rows = wrap.querySelectorAll('.q-item-row'); last = rows[rows.length - 1];
  }
  last.querySelector('.q-item-desc').value = desc;
  last.querySelector('.q-item-price').value = price;
}
function rateAddItems(prefix, weeks){
  const items = rateCardItems(rateCardGet(), rateFormInput(prefix), weeks);
  if(!items.length) return;
  items.forEach(i => rateFillItem(prefix, i.desc, i.price));
  recalcQuoteTotals(prefix);
  toast(`Added ${items.length} line${items.length === 1 ? '' : 's'} from my rates`);
}
function rateAddService(prefix, key){
  const q = rateCardQuote(rateCardGet(), rateFormInput(prefix));
  const amt = q.ok && q.band ? q.band[key] : null;
  if(amt == null) return;
  rateFillItem(prefix, key === 'gutters' ? 'Gutter cleaning' : 'Fascia cleaning', amt);
  recalcQuoteTotals(prefix);
  toast(`${key === 'gutters' ? 'Gutter' : 'Fascia'} cleaning added`);
}

/* ----- the My rates screen ----- */
function rateBandRowHtml(b){
  b = b || { type: PROPERTY_TYPES[0] };
  const cap = 'font-size:0.6875rem; font-weight:800; letter-spacing:0.04em; text-transform:uppercase; color:var(--ink-muted); margin-bottom:3px;';
  const num = (cls, v, ph, step) => `<input class="${cls}" type="number" inputmode="decimal" min="0" step="${step}" placeholder="${ph}" value="${v != null ? v : ''}" style="margin:0; width:100%;">`;
  return `<div class="rc-band" style="border:1px solid var(--line); border-radius:14px; padding:10px 10px 12px; margin:0 2px 10px;">
    <div style="display:flex; gap:8px; align-items:center;">
      <select class="rc-type" aria-label="Property type" style="flex:1; margin:0;">${PROPERTY_TYPES.map(t => `<option value="${escapeAttr(t)}"${t === b.type ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('')}</select>
      <button type="button" class="sheet-close" style="flex:none;" onclick="rateRemoveBand(this)" aria-label="Remove this band">✕</button>
    </div>
    <div style="display:flex; gap:8px; align-items:center; margin-top:8px;">
      <span style="${cap} margin:0; flex-shrink:0;">Bedrooms</span>
      <input class="rc-min" type="number" inputmode="numeric" min="0" max="20" step="1" placeholder="any" value="${b.minBeds != null ? b.minBeds : ''}" aria-label="Bedrooms from" style="margin:0; width:72px;">
      <span style="color:var(--ink-muted);">to</span>
      <input class="rc-max" type="number" inputmode="numeric" min="0" max="20" step="1" placeholder="any" value="${b.maxBeds != null ? b.maxBeds : ''}" aria-label="Bedrooms to" style="margin:0; width:72px;">
    </div>
    <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px; margin-top:10px;">
      <div><div style="${cap}">Windows £</div>${num('rc-win', b.windows, '£', 0.5)}</div>
      <div><div style="${cap}">Gutters £ <span style="text-transform:none; font-weight:500; letter-spacing:0;">(optional)</span></div>${num('rc-gut', b.gutters, '—', 0.5)}</div>
      <div><div style="${cap}">Fascias £ <span style="text-transform:none; font-weight:500; letter-spacing:0;">(optional)</span></div>${num('rc-fas', b.fascias, '—', 0.5)}</div>
    </div>
  </div>`;
}
function openRateCard(startAgain){
  const rc = startAgain ? rateCardClean({}) : rateCardGet();
  const field = (id, label, v, ph, step) => `<div><label for="${id}" style="margin-top:0;">${label}</label><input id="${id}" type="number" inputmode="decimal" min="0" step="${step || 0.5}" placeholder="${ph || '£'}" value="${v != null ? v : ''}"></div>`;
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">My rates</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 12px; line-height:1.5;">What you charge for one regular clean. Round Book uses it to suggest a price when you add a customer, quote or job (you always choose whether to use it). Leave a price blank if you don't do it. The first band that matches is used.</p>
    <label style="margin-top:0;">Prices by property</label>
    <div id="rc_bands">${rc.bands.map(rateBandRowHtml).join('')}</div>
    <button type="button" class="btn-open" style="width:100%; margin:0 0 16px; font-weight:800;" onclick="rateAddBand()">+ Add a band</button>
    <label>Extras added to a regular clean (£ each)</label>
    <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px; margin-bottom:6px;">
      ${field('rc_conservatory', 'Conservatory', rc.extras.conservatory)}
      ${field('rc_extension', 'Extension', rc.extras.extension)}
      ${field('rc_garage', 'Garage door', rc.extras.garageDoor)}
    </div>
    <label>Adjustments</label>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:6px;">
      ${field('rc_frontsPct', 'Fronts only: % of price', rc.frontsOnlyPct, '%', 1)}
      ${field('rc_minPrice', 'Minimum price £', rc.minPrice)}
      ${field('rc_gapWeeks', 'Cleaned every … weeks or more', rc.longGapWeeks, 'weeks', 1)}
      ${field('rc_gapPct', '…add this %', rc.longGapPct, '%', 1)}
    </div>
    <div class="form-actions" style="margin-top:14px;">
      <button class="btn-primary" onclick="saveRateCard()">Save my rates</button>
    </div>
    ${rateWebsiteBoxHtml()}
    <button class="btn-danger-text" onclick="rateStartAgain()" style="color:var(--ink-muted);">Start again with the usual list</button>
  `);
}
function rateAddBand(){
  const wrap = document.getElementById('rc_bands'); if(!wrap) return;
  wrap.insertAdjacentHTML('beforeend', rateBandRowHtml({ type: PROPERTY_TYPES[0] }));
  const rows = wrap.querySelectorAll('.rc-band'); rows[rows.length - 1].scrollIntoView({ block: 'nearest' });
}
function rateRemoveBand(btn){ const row = btn.closest('.rc-band'); if(row) row.remove(); }
function rateStartAgain(){
  appConfirm('Replace what is on this screen with the usual list of properties and clear the prices? Nothing is saved until you tap Save.', {
    title: 'Start again', confirmLabel: 'Start again', danger: true, onConfirm: () => openRateCard(true)
  });
}
// Reads the screen: { rc (cleaned), problems }.
function rateCardRead(){
  const v = id => (document.getElementById(id) || {}).value;
  const problems = [];
  const raw = { bands: [], extras: { conservatory: v('rc_conservatory'), extension: v('rc_extension'), garageDoor: v('rc_garage') },
    frontsOnlyPct: v('rc_frontsPct'), minPrice: v('rc_minPrice'), longGapWeeks: v('rc_gapWeeks'), longGapPct: v('rc_gapPct') };
  document.querySelectorAll('#rc_bands .rc-band').forEach(row => {
    const g = cls => row.querySelector(cls).value;
    const band = { type: g('.rc-type'), minBeds: g('.rc-min'), maxBeds: g('.rc-max'), windows: g('.rc-win'), gutters: g('.rc-gut'), fascias: g('.rc-fas') };
    const a = rateBeds(band.minBeds), b = rateBeds(band.maxBeds);
    if(a != null && b != null && a > b) problems.push(`${band.type}: bedrooms “from” can’t be more than “to”`);
    raw.bands.push(band);
  });
  const fp = rateNum(raw.frontsOnlyPct);
  if(fp != null && fp > 100) problems.push('Fronts only can’t be more than 100% of the price');
  return { rc: rateCardClean(raw), problems };
}
function saveRateCard(){
  const { rc, problems } = rateCardRead();
  if(problems.length){ toast(problems[0]); return; }
  data.settings = data.settings || {};
  data.settings.rateCard = rc;
  saveData();
  closeSheet();
  render();
  const overlaps = rateBandOverlaps(rc);
  const msg = overlaps.length ? `Saved. Note: ${overlaps[0]} overlap, so the first one listed is used` : (rateCardHasRates(rc) ? 'My rates saved' : 'Saved, but no prices are set yet');
  toast(msg);
  // Already on the website: keep the estimate tool in step with what was just saved.
  if(data.settings.rateCardPublished) rateWebsiteSync(rc, msg);
}

/* ----- the website estimate tool -----
   The website's "Window cleaning estimate" works from the same prices as My rates. They are published to the Cloudflare worker (the same
   one that carries the website offer banner), which serves them to the website. Public by design: only the windows prices by property
   type and bedrooms, the extras, the fronts-only %, the every-N-weeks % and the minimum price go (never gutters, fascias or anything
   about a customer). Published only when you tap Publish; once published, every save of My rates updates the website too. */
function ratePublicPayload(rc){
  rc = rateCardClean(rc);
  return {
    bands: rc.bands.filter(b => b.windows != null).map(b => ({ type: b.type, minBeds: b.minBeds, maxBeds: b.maxBeds, windows: b.windows })),
    extras: { conservatory: rc.extras.conservatory, extension: rc.extras.extension, garageDoor: rc.extras.garageDoor },
    frontsOnlyPct: rc.frontsOnlyPct, longGapWeeks: rc.longGapWeeks, longGapPct: rc.longGapPct, minPrice: rc.minPrice
  };
}
function rateWebsiteBoxHtml(){
  const on = !!(data.settings && data.settings.rateCardPublished);
  const small = 'font-size:0.75rem; color:var(--ink-muted); line-height:1.5; margin:0 2px 10px;';
  return `<div style="border-top:1px solid var(--line); margin-top:18px; padding-top:14px;">
    <label style="margin-top:0;">Website estimate tool</label>
    <p style="${small}">${on
      ? 'Your windows prices are on your website’s <b>Window cleaning estimate</b>, and saving here keeps it up to date. Visitors can see the prices, but never your gutters, fascias or customers.'
      : 'Let visitors to your website work out an estimate from these windows prices. Everyone who visits can see them (gutters and fascias are never shown). Nothing goes online until you tap the button.'}</p>
    ${on
      ? '<button type="button" class="btn-open" style="width:100%; margin:0 0 6px; font-weight:800;" onclick="rateWebsitePublish()">Save and update the website now</button><button type="button" class="btn-danger-text" onclick="rateWebsiteTakeDown()">Take the estimate tool off my website</button>'
      : '<button type="button" class="btn-open" style="width:100%; margin:0 0 6px; font-weight:800;" onclick="rateWebsitePublish()">Save and put these prices on my website</button>'}
  </div>`;
}
async function ratePush(cfg, rc){
  return enqApi(cfg, 'PUT', '/rates', JSON.stringify({ rates: ratePublicPayload(rc) }));
}
function rateWebsiteProblemText(r){
  if(r.status === 404) return 'Your Cloudflare worker needs the newest worker.js first';
  if(r.status === 403) return 'The website’s service refused this device';
  if(r.status === 400) return 'Set at least one windows price first';
  return 'Couldn’t update the website just now — try again';
}
// Called after a save when the prices are already on the website; says so if it could not update.
async function rateWebsiteSync(rc, savedMsg){
  const cfg = enqCfg(); if(!cfg) return;
  try{
    if(!rateCardHasRates(rc)){ await enqApi(cfg, 'DELETE', '/rates'); toast(`${savedMsg}. With no prices set, the estimate tool has come off the website`); return; }
    const r = await ratePush(cfg, rc);
    if(!r.ok) toast(`Saved here, but the website wasn’t updated: ${rateWebsiteProblemText(r)}`);
  }catch(e){
    toast(navigator.onLine === false ? OFFLINE_MSG : 'Saved here, but the website couldn’t be updated just now — open My rates and tap Update');
  }
}
async function rateWebsitePublish(){
  const cfg = enqCfg();
  if(!cfg){ toast('Set up website enquiries first (Sales → Enquiries)'); return; }
  const { rc, problems } = rateCardRead();
  if(problems.length){ toast(problems[0]); return; }
  if(!rateCardHasRates(rc)){ toast('Set at least one windows price first'); return; }
  data.settings = data.settings || {};
  data.settings.rateCard = rc;
  saveData();
  try{
    const r = await ratePush(cfg, rc);
    if(!r.ok){ toast(rateWebsiteProblemText(r)); return; }
    data.settings.rateCardPublished = true;
    saveData();
    closeSheet();
    render();
    toast('My rates saved — the estimate tool shows on your website within a minute or two');
  }catch(e){
    toast(navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t update the website just now — try again');
  }
}
function rateWebsiteTakeDown(){
  appConfirm('Take the window cleaning estimate off your website? Your rates in the app are not changed.', {
    title: 'Take it off the website', confirmLabel: 'Take it off', danger: true,
    onConfirm: async () => {
      const cfg = enqCfg(); if(!cfg) return;
      try{
        const r = await enqApi(cfg, 'DELETE', '/rates');
        if(r.ok || r.status === 404){
          data.settings.rateCardPublished = false; saveData();
          if(document.getElementById('rc_bands')) openRateCard();
          toast('Taken off — it can take a minute or two to disappear');
        } else toast(rateWebsiteProblemText(r));
      }catch(e){ toast(navigator.onLine === false ? OFFLINE_MSG : 'Couldn’t take it off just now — try again'); }
    }
  });
}

/* ----- the rate card price for an existing customer (used by Reports > Price review due) -----
   What My rates would charge this customer for a regular clean at the way they are cleaned now (their property type, bedrooms, fronts only,
   add-ons and how often). Returns { ok:true, price } or { ok:false, why } where why is a short reason it can't be worked out. */
function rateForCustomer(rc, c){
  if(!rc || !rateCardHasRates(rc)) return { ok: false, why: 'No rates set' };
  if(!c.propertyType) return { ok: false, why: 'No property type' };
  const q = rateCardQuote(rc, {
    propertyType: c.propertyType, bedrooms: c.bedrooms, frontsOnly: !!c.frontsOnly,
    addOnConservatory: !!c.addOnConservatory, addOnExtension: !!c.addOnExtension, addOnGarageDoor: !!c.addOnGarageDoor,
    weeks: Number(c.frequencyWeeks) || 4
  });
  if(!q.ok) return { ok: false, why: { type: 'No property type', noBand: 'No rate for this property', bedrooms: 'No bedrooms recorded', noRate: 'No price set' }[q.reason] || 'No rate' };
  return { ok: true, price: q.price, missing: q.missing };
}
