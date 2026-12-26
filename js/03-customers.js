/* 03-customers.js -- Sheet infrastructure, property details (type/add-ons/fronts-only), and the customer add/edit form and detail screen.
   Part of Round Book's split JS bundle; loaded in numeric order from index.html. */

/* ---------- sheets ---------- */
let sheetOnClose = null;
// Lets a sheet intercept an attempt to close it — set to a function that returns
// true once it's safe to actually close, or false if it's decided to handle the
// close itself (e.g. after showing its own confirm dialog) and closeSheet()
// shouldn't proceed on this call. null (the default) means no interception at
// all, which is what almost every sheet wants. See openCustomerForm for the one
// current use — warning about unsaved changes — which works no matter how the
// sheet is being closed (✕ button, tapping outside it, or anything else), since
// every close path funnels through here.
let sheetCloseGuard = null;
// onClose lets a sheet redirect back to another screen (e.g. a customer's history
// list returning to that customer's detail screen) no matter how it's dismissed —
// the ✕ button, tapping outside the sheet, or any other close path all funnel
// through closeSheet(), so this only needs to be handled in one place.
function openSheet(html, onClose){
  // On the wide split view a report preview can be showing in the pane this sheet is about to use (see 06).
  if(typeof rpDismissForSheet === 'function') rpDismissForSheet();
  sheetOnClose = onClose || null;
  if(typeof missingMileageSheetDate !== 'undefined') missingMileageSheetDate = null; // set again by that prompt, after this
  sheetCloseGuard = null; // each new sheet starts unguarded; set one after opening if needed
  document.getElementById('sheet').innerHTML = `<div class="sheet-handle"></div>` + html;
  pageScrollLock('sheet', true);
  // Anything with somewhere to type opens at the top of the screen, clear of the keyboard.
  document.getElementById('overlay').classList.toggle('top-sheet', !!document.querySelector('#sheet ' + SHEET_TEXT_ENTRY.split(',').join(', #sheet ')));
  document.getElementById('overlay').classList.add('show');
  fitTopSheetToViewport();
  if(typeof rateBoxRefreshAll === 'function') rateBoxRefreshAll(); // the suggested price under the property fields of a form (05b-rates.js)
}
// Fields that bring up the keyboard (or, for dates and times, a picker at the bottom of the screen).
const SHEET_TEXT_ENTRY = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=button]):not([type=submit]):not([type=hidden]):not([type=color]),textarea';
function isWideSplitView(){
  return !!(window.matchMedia && window.matchMedia('screen and (orientation: landscape) and (min-width: 960px) and (min-height: 600px)').matches);
}
// While a top-anchored sheet is open, make the overlay exactly the visible area (the screen minus the
// keyboard), so the sheet sits at the top and never runs underneath it.
function fitTopSheetToViewport(){
  const ov = document.getElementById('overlay');
  if(!ov) return;
  const vv = window.visualViewport;
  if(!vv || !ov.classList.contains('top-sheet') || !ov.classList.contains('show') || isWideSplitView()){
    ov.style.top = ''; ov.style.height = ''; ov.style.bottom = '';
    return;
  }
  ov.style.top = vv.offsetTop + 'px';
  ov.style.height = vv.height + 'px';
  ov.style.bottom = 'auto';
}
// Pop-ups that aren't sheets — the app's own prompt box (appConfirm, for example editing a history amount) and the
// Schedule editor's dialogs — also open at the top when they have a field to type in, and register here so they are
// sized to the visible area exactly like a top sheet. Without that the keyboard slid up over the bottom of them.
const keyboardFitEls = new Set();
function fitKeyboardPopups(){
  const vv = window.visualViewport;
  if(!vv) return;
  keyboardFitEls.forEach((el) => {
    if(!el.isConnected){ keyboardFitEls.delete(el); return; }
    // A fixed pop-up measures from the screen's top; one inside another box (the Schedule editor) from that box's.
    const hostTop = (getComputedStyle(el).position === 'fixed' || !el.parentElement) ? 0 : el.parentElement.getBoundingClientRect().top;
    const top = Math.max(0, vv.offsetTop - hostTop);
    el.style.top = top + 'px';
    el.style.height = Math.max(0, vv.offsetTop + vv.height - hostTop - top) + 'px';
    el.style.bottom = 'auto';
  });
}
function trackKeyboardFit(el){ keyboardFitEls.add(el); fitKeyboardPopups(); }
function untrackKeyboardFit(el){ keyboardFitEls.delete(el); el.style.top = ''; el.style.height = ''; el.style.bottom = ''; }
if(window.visualViewport){
  window.visualViewport.addEventListener('resize', () => {
    fitTopSheetToViewport();
    fitKeyboardPopups();
    // Keep the field being typed in on screen once the keyboard has shrunk the space.
    setTimeout(() => {
      const a = document.activeElement;
      if(a && a.closest && a.closest('#sheet') && a.scrollIntoView) a.scrollIntoView({block:'nearest'});
    }, 50);
  });
  window.visualViewport.addEventListener('scroll', () => { fitTopSheetToViewport(); fitKeyboardPopups(); });
}
window.addEventListener('resize', () => { fitTopSheetToViewport(); fitKeyboardPopups(); });
// A field added to an open sheet after it opened (e.g. tapping "Add a note") still moves the sheet up.
document.addEventListener('focusin', (e) => {
  const t = e.target, ov = document.getElementById('overlay');
  if(!ov || !ov.classList.contains('show') || ov.classList.contains('top-sheet')) return;
  if(t && t.matches && t.matches(SHEET_TEXT_ENTRY) && t.closest('#sheet')){ ov.classList.add('top-sheet'); fitTopSheetToViewport(); }
});
function closeSheet(){
  if(sheetCloseGuard && !sheetCloseGuard()) return;
  sheetCloseGuard = null;
  document.getElementById('overlay').classList.remove('show', 'top-sheet');
  fitTopSheetToViewport();
  pageScrollLock('sheet', false);
  // Wide screens: the pane falls back to its summary panel, so bring it up to date with whatever the sheet changed.
  if(typeof renderPaneDash === 'function') renderPaneDash();
  if(typeof liveUiFreed === 'function') liveUiFreed(); // live sync may have been waiting for this screen to close
  if(sheetOnClose){
    const cb = sheetOnClose;
    sheetOnClose = null;
    cb();
  }
}

/* ---------- property details (type / add-ons / fronts only) ----------
   Shared by the customer, one-off job, and quote forms so a property's
   details can be recorded wherever it's first captured and carried
   through when a quote becomes a job or a customer, etc. */
const PROPERTY_TYPES = ['Detached','Semi-detached','Terraced','Bungalow','Flat','Business'];
function propertyFieldsHtml(obj, prefix){
  obj = obj || {};
  return `
    <label>Property type <span style="text-transform:none; font-weight:500; opacity:0.7;">(optional)</span></label>
    <select id="${prefix}_propertyType" onchange="rateBoxUpdate('${prefix}')">
      <option value="">— Not set —</option>
      ${PROPERTY_TYPES.map(t=>`<option value="${escapeAttr(t)}" ${obj.propertyType===t?'selected':''}>${t}</option>`).join('')}
    </select>
    <label style="margin-top:10px;">Bedrooms <span style="text-transform:none; font-weight:500; opacity:0.7;">(optional)</span></label>
    <select id="${prefix}_bedrooms" onchange="rateBoxUpdate('${prefix}')">
      <option value="">— Not set —</option>
      ${['Studio','1','2','3','4','5','6+'].map(b=>`<option value="${b}" ${String(obj.bedrooms||'')===b?'selected':''}>${b === '6+' ? '6 or more' : b}</option>`).join('')}
    </select>
    <label style="display:flex; align-items:center; gap:8px; margin-top:10px; text-transform:none; font-weight:600; cursor:pointer;">
      <input type="checkbox" id="${prefix}_frontsOnly" onchange="rateBoxUpdate('${prefix}')" ${obj.frontsOnly?'checked':''} style="width:18px; height:18px; margin:0;">
      Fronts only
    </label>
    <label style="margin-top:12px;">Add-ons <span style="text-transform:none; font-weight:500; opacity:0.7;">(optional)</span></label>
    <div style="display:flex; flex-wrap:wrap; gap:8px 16px; margin:2px 2px 8px;">
      <label style="display:flex; align-items:center; gap:6px; text-transform:none; font-weight:600; margin:0; cursor:pointer;">
        <input type="checkbox" id="${prefix}_addOnConservatory" onchange="rateBoxUpdate('${prefix}')" ${obj.addOnConservatory?'checked':''} style="width:17px; height:17px; margin:0;"> Conservatory
      </label>
      <label style="display:flex; align-items:center; gap:6px; text-transform:none; font-weight:600; margin:0; cursor:pointer;">
        <input type="checkbox" id="${prefix}_addOnExtension" onchange="rateBoxUpdate('${prefix}')" ${obj.addOnExtension?'checked':''} style="width:17px; height:17px; margin:0;"> Extension
      </label>
      <label style="display:flex; align-items:center; gap:6px; text-transform:none; font-weight:600; margin:0; cursor:pointer;">
        <input type="checkbox" id="${prefix}_addOnGarageDoor" onchange="rateBoxUpdate('${prefix}')" ${obj.addOnGarageDoor?'checked':''} style="width:17px; height:17px; margin:0;"> Garage door
      </label>
    </div>
    <input type="text" id="${prefix}_addOnOther" value="${escapeAttr(obj.addOnOther||'')}" placeholder="Other add-ons, e.g. summer house (optional)">
    <div id="${prefix}_rateBox" style="margin:10px 2px 4px;"></div>
  `;
}
// Reads the property fields for a given form-field prefix — used both for
// saving (payload) and for change-detection snapshots (customer form).
function readPropertyPayload(prefix){
  const el = (elId) => document.getElementById(prefix+elId);
  const typeEl = el('_propertyType'), bedsEl = el('_bedrooms'), frontsEl = el('_frontsOnly'),
        consEl = el('_addOnConservatory'), extEl = el('_addOnExtension'),
        garageEl = el('_addOnGarageDoor'), otherEl = el('_addOnOther');
  return {
    propertyType: typeEl ? typeEl.value : '',
    bedrooms: bedsEl ? bedsEl.value : '',
    frontsOnly: frontsEl ? frontsEl.checked : false,
    addOnConservatory: consEl ? consEl.checked : false,
    addOnExtension: extEl ? extEl.checked : false,
    addOnGarageDoor: garageEl ? garageEl.checked : false,
    addOnOther: otherEl ? otherEl.value.trim() : ''
  };
}
// Short human-readable summary, e.g. "Semi-detached · Conservatory, Garage door · Fronts only"
function propertySummaryText(obj){
  if(!obj) return '';
  const parts = [];
  if(obj.propertyType) parts.push(obj.propertyType);
  if(obj.bedrooms) parts.push(obj.bedrooms === 'Studio' ? 'Studio' : (obj.bedrooms === '1' ? '1 bed' : obj.bedrooms + ' bed'));
  const addOns = [];
  if(obj.addOnConservatory) addOns.push('Conservatory');
  if(obj.addOnExtension) addOns.push('Extension');
  if(obj.addOnGarageDoor) addOns.push('Garage door');
  if(obj.addOnOther) addOns.push(obj.addOnOther);
  if(addOns.length) parts.push(addOns.join(', '));
  if(obj.frontsOnly) parts.push('Fronts only');
  return parts.join(' · ');
}
// Picks out just the property-detail keys from a source object — used to carry
// these details across when a quote becomes a job or a customer, etc.
function propertyDetailsOf(obj){
  if(!obj) return {};
  return {
    propertyType: obj.propertyType||'',
    bedrooms: obj.bedrooms||'',
    frontsOnly: !!obj.frontsOnly,
    addOnConservatory: !!obj.addOnConservatory,
    addOnExtension: !!obj.addOnExtension,
    addOnGarageDoor: !!obj.addOnGarageDoor,
    addOnOther: obj.addOnOther||''
  };
}

// Tapping a customer in the imported "needs review" round goes straight here: they all need their details checking.
function openCustomerEdit(id){
  const c = data.customers.find(x => x.id === id);
  if(c) openCustomerForm(c);
}
function openCustomerForm(existing, prefill){
  const c = existing || prefill || {}; // prefill: a new customer started from a website enquiry (08g-enquiries.js)
  const rounds = [...new Set(data.customers.map(x=>x.round).filter(Boolean))];
  openSheet(`
    <div class="sheet-head">
      <h2>${existing?'Edit customer':'Add customer'}</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <div style="display:flex; align-items:center; justify-content:space-between; margin:0 2px 6px;">
      <label style="margin:0;">Address</label>
      <button type="button" onclick="useCurrentLocation()" style="background:none; border:none; color:var(--blue); font-size:0.7812rem; font-weight:700; padding:2px;">📍 Use my location</button>
    </div>
    ${prefill && prefill.enquiryId ? `<input type="hidden" id="f_enquiryId" value="${escapeAttr(prefill.enquiryId)}"><p style="color:var(--green); font-size:0.75rem; font-weight:700; margin:0 2px 10px;">✅ From a website enquiry — add the address, round and price${prefill.photoCount ? ` (its ${prefill.photoCount} photo${prefill.photoCount === 1 ? '' : 's'} will be saved with this customer)` : ''}</p>` : ''}
    <input type="text" id="f_address" value="${escapeAttr(c.address||'')}" placeholder="e.g. 12 Elm Grove">
    <label>Name <span style="text-transform:none; font-weight:500; opacity:0.7;">(optional)</span></label>
    <input type="text" id="f_name" value="${escapeAttr(c.name||'')}" placeholder="e.g. Mrs Patterson">
    <div class="row2">
      <div>
        <label>Telephone (optional)</label>
        <input type="text" id="f_phone" value="${escapeAttr(c.phone||'')}" placeholder="07..." inputmode="tel">
      </div>
      <div>
        <label>Email (optional)</label>
        <input type="text" id="f_email" value="${escapeAttr(c.email||'')}" placeholder="name@email.com" inputmode="email">
      </div>
    </div>
    <label>Message by <span style="text-transform:none; font-weight:500; opacity:0.7;">(texts, reminders, receipts)</span></label>
    <select id="f_msgApp">
      <option value="" ${(c.msgApp==='sms'||c.msgApp==='whatsapp')?'':'selected'}>Use my default (${data.settings.messagingApp==='whatsapp'?'WhatsApp':'text message'})</option>
      <option value="sms" ${c.msgApp==='sms'?'selected':''}>Text message</option>
      <option value="whatsapp" ${c.msgApp==='whatsapp'?'selected':''}>WhatsApp</option>
    </select>
    <label>Round</label>
    <input type="text" id="f_round" value="${escapeAttr(c.round||'')}" placeholder="e.g. Tuesday Round" list="roundOptions">
    <datalist id="roundOptions">${rounds.map(r=>`<option value="${escapeAttr(r)}">`).join('')}</datalist>
    <div class="row2">
      <div>
        <label>Price per clean</label>
        <input type="number" id="f_price" value="${c.price!=null?c.price:''}" placeholder="£" min="0" step="0.5">
      </div>
      <div>
        <label>Clean every (weeks)</label>
        <input type="number" id="f_freq" value="${c.frequencyWeeks||4}" min="1" oninput="rateBoxUpdate('f')">
      </div>
    </div>
    <label>Notes</label>
    <textarea id="f_notes" rows="2" placeholder="Gate code, dog, access notes...">${escapeHtml(c.notes||'')}</textarea>
    ${propertyFieldsHtml(c, 'f')}
    <label>Referred by <span style="text-transform:none; font-weight:500; opacity:0.7;">(optional)</span></label>
    <input type="text" id="f_referredBy" value="${escapeAttr(c.referredBy||'')}" placeholder="e.g. Mrs Patterson, 12 Elm Grove">
    <label>How did they find you? <span style="text-transform:none; font-weight:500; opacity:0.7;">(optional, feeds Reports &gt; Lead sources)</span></label>
    ${foundViaSelectHtml(c.foundVia || '')}
    <label>Account number <span style="text-transform:none; font-weight:500; opacity:0.7;">(shown on invoices/receipts)</span></label>
    <input type="text" id="f_accountNumber" data-novoice value="${escapeAttr(c.accountNumber || (existing ? '' : String(data.settings.nextAccountNumber)))}" placeholder="e.g. 1001">
    <label>Pays by</label>
    <div class="seg-row" id="f_payMethodRow">
      <button type="button" class="seg-btn ${c.paymentMethod==='cash'?'':'active'}" data-pm="bank" onclick="setFormPayMethod('bank')">🏦 Bank</button>
      <button type="button" class="seg-btn ${c.paymentMethod==='cash'?'active':''}" data-pm="cash" onclick="setFormPayMethod('cash')">💷 Cash</button>
    </div>
    <label style="display:flex; align-items:center; gap:8px; margin:10px 2px 0; text-transform:none; font-weight:600;">
      <input type="checkbox" id="f_textBefore" ${c.textBeforeVisit?'checked':''} style="width:18px; height:18px; margin:0;">
      Text before I arrive
    </label>
    <label style="display:flex; align-items:center; gap:8px; margin:10px 2px 0; text-transform:none; font-weight:600;">
      <input type="checkbox" id="f_marketingOptOut" ${c.marketingOptOut?'checked':''} style="width:18px; height:18px; margin:0;">
      Don't send marketing texts to this customer
    </label>
    <div class="form-actions">
      <button class="btn-primary" onclick="saveCustomerForm('${existing?existing.id:''}')">${existing?'Save changes':'Add customer'}</button>
    </div>
    ${existing?`<button class="btn-danger-text" onclick="deleteCustomer('${existing.id}')">Delete customer</button>`:''}
  `, existing ? (() => openCustomerDetail(existing.id)) : null);
  customerFormSnapshot = JSON.stringify(readCustomerFormFields());
  sheetCloseGuard = () => confirmCustomerFormClose(existing ? existing.id : '');
}
function getFormPayMethod(){
  const on = document.querySelector('#f_payMethodRow .seg-btn.active');
  return on && on.dataset.pm === 'cash' ? 'cash' : 'bank';
}
function setFormPayMethod(v){
  document.querySelectorAll('#f_payMethodRow .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.pm === v));
}
// Plain field values, read fresh — used only to detect whether the form's been
// edited since it opened (see openCustomerForm/confirmCustomerFormClose).
// saveCustomerForm does its own separate reading with its own parsing/validation,
// left untouched to avoid risking its already-working behaviour.
function readCustomerFormFields(){
  return {
    name: document.getElementById('f_name').value.trim(),
    address: document.getElementById('f_address').value.trim(),
    phone: document.getElementById('f_phone').value.trim(),
    email: document.getElementById('f_email').value.trim(),
    msgApp: document.getElementById('f_msgApp').value,
    round: document.getElementById('f_round').value.trim(),
    price: document.getElementById('f_price').value,
    frequencyWeeks: document.getElementById('f_freq').value,
    notes: document.getElementById('f_notes').value.trim(),
    referredBy: document.getElementById('f_referredBy').value.trim(),
    foundVia: (document.getElementById('f_foundVia') || { value: '' }).value,
    textBeforeVisit: document.getElementById('f_textBefore').checked,
    paymentMethod: getFormPayMethod(),
    marketingOptOut: document.getElementById('f_marketingOptOut').checked,
    accountNumber: document.getElementById('f_accountNumber').value.trim(),
    property: readPropertyPayload('f')
  };
}
let customerFormSnapshot = null;
// The sheetCloseGuard for the customer form (see openSheet/closeSheet) — returns
// true to let the close go ahead untouched, or handles things itself (showing a
// prompt to save, then either saving-and-closing or discarding-and-closing) and
// returns false so closeSheet() doesn't also try to close on the same call.
function confirmCustomerFormClose(id){
  // Defensive: if this guard is ever left set while some other sheet is showing
  // (shouldn't happen, but the consequence of it happening was exactly this bug),
  // the form's own fields won't be present — treat that as nothing to guard
  // rather than throwing and leaving the ✕ button looking dead.
  if(!document.getElementById('f_name')) return true;
  const current = JSON.stringify(readCustomerFormFields());
  if(current === customerFormSnapshot) return true;
  sheetCloseGuard = null; // avoid re-triggering this guard when a choice below calls closeSheet() itself
  showUnsavedChangesPrompt(id);
  return false;
}
// Laid over the still-open form (the app's standard confirm dialog, with a middle
// "Discard" button) rather than replacing it, so the form's own fields are untouched
// underneath if the person picks "Keep editing", and Save can still read straight
// from those same fields exactly as saveCustomerForm normally would.
function showUnsavedChangesPrompt(id){
  appConfirm('Save your changes before closing?', {
    title: 'Unsaved changes',
    confirmLabel: 'Save changes', danger: false,
    altLabel: 'Discard changes', onAlt: () => closeSheet(),
    cancelLabel: 'Keep editing',
    onConfirm: () => unsavedChangesPromptSave(id),
    onCancel: () => unsavedChangesPromptKeepEditing(id)
  });
}
// "Keep editing" (and tapping the dark backdrop, which means the same thing)
// dismisses the prompt but the form's still open with unsaved changes sitting in
// it — the guard needs restoring, or the very next close attempt would silently
// discard with no warning at all, the same bug this feature exists to prevent.
function unsavedChangesPromptKeepEditing(id){
  sheetCloseGuard = () => confirmCustomerFormClose(id);
}
function unsavedChangesPromptSave(id){
  // reads straight from the still-open form's own fields
  saveCustomerForm(id, (saved) => {
    if(!saved){
      // saveCustomerForm didn't end up saving (e.g. validation failed, or a
      // duplicate-address warning was declined) — restore the guard so unsaved
      // changes are still protected on the next attempt too.
      sheetCloseGuard = () => confirmCustomerFormClose(id);
    }
    // If it did save, saveCustomerForm has already closed this form (and cleared
    // the guard) — whatever sheet is open now, if any, is unrelated and must be
    // left alone. Checking the overlay's visibility here would be wrong: a
    // successful save can itself reopen another sheet (e.g. back to the
    // customer's detail screen), which leaves the overlay showing too and would
    // look identical to a failed save that never closed.
  });
}

// Calls afterAttempt(true) if the customer was actually saved (and the form
// closed), or afterAttempt(false) if it stopped short of saving (missing
// name/address, or a declined duplicate-address warning) — see
// unsavedChangesPromptSave, the one caller that needs to tell the difference.
// Async because the duplicate-address warning goes through the app's own
// confirm dialog, so the save can finish after this function has returned.
function saveCustomerForm(id, afterAttempt){
  const name = document.getElementById('f_name').value.trim();
  const address = document.getElementById('f_address').value.trim();
  if(!name && !address){ toast('Please enter at least a name or an address'); if(afterAttempt) afterAttempt(false); return; }
  const proceedSave = () => finishSavingCustomerForm(id, afterAttempt);
  if(address){
    const normalized = address.toLowerCase();
    const dupe = data.customers.find(x=> x.id!==id && (x.address||'').trim().toLowerCase()===normalized);
    if(dupe){
      appConfirm(`This address is already saved for ${dupe.name || 'another customer'} (${dupe.round||'Unassigned'} round). Add it again anyway?`, {
        title: 'Duplicate address', confirmLabel: 'Add anyway', danger: false,
        onConfirm: proceedSave,
        onCancel: () => { if(afterAttempt) afterAttempt(false); }
      });
      return;
    }
  }
  proceedSave();
}
function finishSavingCustomerForm(id, afterAttempt){
  const payload = {
    name: document.getElementById('f_name').value.trim(),
    address: document.getElementById('f_address').value.trim(),
    phone: document.getElementById('f_phone').value.trim(),
    email: document.getElementById('f_email').value.trim(),
    msgApp: document.getElementById('f_msgApp').value,
    round: document.getElementById('f_round').value.trim() || 'Unassigned',
    price: parseFloat(document.getElementById('f_price').value) || 0,
    frequencyWeeks: parseInt(document.getElementById('f_freq').value) || 4,
    notes: document.getElementById('f_notes').value.trim(),
    referredBy: document.getElementById('f_referredBy').value.trim(),
    textBeforeVisit: document.getElementById('f_textBefore').checked,
    paymentMethod: getFormPayMethod(),
    marketingOptOut: document.getElementById('f_marketingOptOut').checked,
    foundVia: (document.getElementById('f_foundVia') || { value: '' }).value,
    ...readPropertyPayload('f')
  };
  const accountNumberEntered = document.getElementById('f_accountNumber').value.trim();
  const dupeAccount = accountNumberEntered && data.customers.find(x=>x.id!==id && x.accountNumber===accountNumberEntered);
  if(id){
    const c = data.customers.find(x=>x.id===id);
    const oldPrice = c.price;
    const oldRound = c.round || 'Unassigned';
    Object.assign(c, payload);
    if(accountNumberEntered) c.accountNumber = accountNumberEntered;
    if(oldPrice !== payload.price){
      c.priceHistory = c.priceHistory || [];
      c.priceHistory.push({date: todayISO(), price: payload.price});
    }
    if(oldRound !== (payload.round || 'Unassigned')){
      const roundCusts = data.customers.filter(x=>x.id!==id && (x.round||'Unassigned')===(payload.round||'Unassigned'));
      const maxOrder = roundCusts.reduce((m,x)=>Math.max(m, x.order!=null?x.order:-1), -1);
      c.order = maxOrder + 1;
    }
    toast('Customer updated');
  } else {
    const roundCusts = data.customers.filter(x=>(x.round||'Unassigned')===(payload.round||'Unassigned'));
    const maxOrder = roundCusts.reduce((m,x)=>Math.max(m, x.order!=null?x.order:-1), -1);
    let accountNumber = accountNumberEntered;
    if(!accountNumber){
      accountNumber = String(data.settings.nextAccountNumber);
      data.settings.nextAccountNumber++;
    } else if(/^\d+$/.test(accountNumber) && parseInt(accountNumber,10) >= data.settings.nextAccountNumber){
      // Keeps the auto-numbering sequence sensible if someone manually enters a
      // higher number than the next one due — future auto-assigned numbers pick
      // up after whatever's actually been used.
      data.settings.nextAccountNumber = parseInt(accountNumber,10) + 1;
    }
    // A customer with no clean history yet would otherwise show up as
    // immediately due (see custStatus) the moment they're added — instead,
    // line their first due date up with whenever the rest of the round is
    // actually next due, if that's known and still in the future.
    const majorityDue = roundMajorityDueDate(payload.round || 'Unassigned');
    const newCust = Object.assign({
      id: uid(), cleanHistory: [], paymentHistory: [],
      priceHistory: [{date: todayISO(), price: payload.price}],
      order: maxOrder + 1, accountNumber
    }, payload);
    if(majorityDue && majorityDue > todayISO()) newCust.deferUntil = majorityDue;
    data.customers.push(newCust);
    toast('Customer added' + (newCust.deferUntil ? ` — due ${fmtDate(newCust.deferUntil)} with the rest of the round` : ''));
    const fromEnquiry = document.getElementById('f_enquiryId');
    if(fromEnquiry && fromEnquiry.value && typeof leadLogMark === 'function') leadLogMark(fromEnquiry.value, 'customer', newCust.id); // lead tracking (08g-enquiries.js)
    if(fromEnquiry && fromEnquiry.value && typeof enquiryHandled === 'function'){ // the website enquiry is dealt with: off the list and out of the inbox, once its photos (if any) are saved with the customer
      const eid = fromEnquiry.value;
      if(typeof enquiryTakePhotos === 'function') enquiryTakePhotos(eid, newCust).then(n => { if(n) render(); enquiryHandled(eid); }).catch(() => toast('The enquiry’s photos couldn’t be saved, so the enquiry is kept in your inbox'));
      else enquiryHandled(eid);
    }
  }
  if(dupeAccount){
    // Fires after the "Customer added/updated" toast above (same reasoning as the
    // storage-full warning) so this warning can't be silently overwritten before
    // anyone reads it.
    setTimeout(() => toast(`Note: account number ${accountNumberEntered} is already used by ${dupeAccount.name||dupeAccount.address||'another customer'}`), 1800);
  }
  saveData(); sheetCloseGuard = null; closeSheet(); render();
  if(afterAttempt) afterAttempt(true);
}

function deleteCustomer(id){
  const idx = data.customers.findIndex(x=>x.id===id);
  if(idx===-1) return;
  const removed = data.customers[idx];
  appConfirm(`Delete ${removed.address||removed.name||'this customer'}? This removes all their history too.`, {title:'Delete customer', confirmLabel:'Delete', onConfirm: () => {
    data.customers.splice(idx,1);
    saveData(); closeSheet(); render();
    recordLastAction('customer', removed, idx, removed.address||removed.name||'customer');
  }});
}

/* ---------- quick info box (tap a customer card) ----------
   Everything worth knowing at the door, without opening the full record. */
// Average number of days between a clean and the payment that covered it.
// There's no per-invoice tracking, so payments are matched to cleans oldest
// first (FIFO): each clean counts as paid on the date cumulative payments
// first reached the cumulative total of cleans up to and including it. Cleans
// not yet fully covered are left out; a payment made before the clean counts
// as 0 days. Returns null if nothing's been paid off yet.
function averageDaysToPay(c){
  const byDate = (a,b)=> a.date<b.date ? -1 : a.date>b.date ? 1 : 0;
  const charges = (c.cleanHistory||[]).filter(e=>e.date).map(e=>({date:e.date, amount:Number(e.amount||0)})).sort(byDate);
  const payments = (c.paymentHistory||[]).filter(p=>p.date && Number(p.amount||0) > 0).map(p=>({date:p.date, amount:Number(p.amount)})).sort(byDate);
  if(!charges.length || !payments.length) return null;
  let cumCharge = 0, cumPaid = 0, pi = 0;
  const gaps = [];
  for(const ch of charges){
    if(ch.amount <= 0) continue;
    cumCharge += ch.amount;
    while(pi < payments.length && cumPaid < cumCharge - 0.005){ cumPaid += payments[pi].amount; pi++; }
    if(cumPaid < cumCharge - 0.005) break; // this clean (and any after it) isn't paid off yet
    gaps.push(Math.max(0, daysBetween(ch.date, payments[pi-1].date)));
  }
  if(!gaps.length) return null;
  return { days: gaps.reduce((a,b)=>a+b,0) / gaps.length, count: gaps.length };
}
// Switches a customer between Bank and Cash straight from the press-and-hold info box.
function setInfoPayMethod(id, method){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  c.paymentMethod = method === 'cash' ? 'cash' : 'bank';
  document.querySelectorAll('#ibPayRow .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.pm === c.paymentMethod));
  saveData();
  render();
  toast(c.paymentMethod === 'cash' ? 'Marked as pays by cash' : 'Marked as pays by bank');
}
// Add / edit a customer's note from the info box. It's the same note as the "Gate code, dog, access notes..."
// field on the customer form, so it also shows on their full record. Saving (or backing out) returns to the info box.
function openCustomerNoteSheet(id){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">${c.notes ? 'Edit note' : 'Add note'}</h2>
      <button class="sheet-close" onclick="openCustomerInfoBox('${id}')" aria-label="Close">✕</button>
    </div>
    <div style="color:var(--ink-muted); font-size:0.8125rem; font-weight:600; margin-bottom:8px;">${escapeHtml(c.address || c.name || 'Customer')}</div>
    <textarea id="cn_note" rows="4" placeholder="Gate code, dog, access notes...">${escapeHtml(c.notes||'')}</textarea>
    <div class="form-actions">
      <button class="btn-primary" onclick="saveCustomerNote('${id}')">Save</button>
    </div>
    ${c.notes ? `<button class="btn-danger-text" onclick="saveCustomerNote('${id}', true)">Remove note</button>` : ''}
  `);
}
function saveCustomerNote(id, remove){
  const c = data.customers.find(x=>x.id===id);
  const el = document.getElementById('cn_note');
  if(!c) return;
  c.notes = remove || !el ? '' : el.value.trim();
  saveData();
  render();
  openCustomerInfoBox(id);
  toast(c.notes ? 'Note saved' : 'Note removed');
}
function openCustomerInfoBox(id){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  const s = custStatus(c);
  const today = todayISO();
  const ago = (iso)=>{
    const d = daysBetween(iso, today);
    return d<=0 ? 'today' : d===1 ? 'yesterday' : `${d} days ago`;
  };
  const extras = [];
  if(c.addOnConservatory) extras.push('Conservatory');
  if(c.addOnExtension) extras.push('Extension');
  if(c.addOnGarageDoor) extras.push('Garage door');
  if(c.addOnOther) extras.push(c.addOnOther);
  const totalRevenue = (c.paymentHistory||[]).reduce((sum,p)=>sum+Number(p.amount||0), 0);
  const weeks = c.frequencyWeeks || 4;
  const pay = averageDaysToPay(c);
  const lastReview = getLastPriceIncreaseDate(c);
  let reviewHtml = '<span style="color:var(--ink-muted);">No price history</span>';
  if(lastReview){
    const months = daysBetween(lastReview, today) / 30.4375;
    const whole = Math.floor(months);
    const text = whole < 1 ? 'Under a month' : `${whole} month${whole===1?'':'s'}`;
    reviewHtml = `<span style="${months>=12?'color:var(--red);':''}">${text}</span><div class="ib-sub">since ${fmtDate(lastReview)}</div>${c.priceReviewDue ? `<div class="ib-sub" style="color:var(--amber, #B45309);">⚑ review again ${fmtDate(c.priceReviewDue)} (last rise was short of my rates)</div>` : ''}`;
  }
  let payHtml = '<span style="color:var(--ink-muted);">Not enough history</span>';
  if(pay){
    const d = Math.round(pay.days);
    payHtml = `${d===0 ? 'Same day' : d===1 ? '1 day' : d+' days'}<div class="ib-sub">across ${pay.count} paid clean${pay.count===1?'':'s'}</div>`;
  }
  // Next due: same rules the card used to follow — paused and deferred customers say so, a customer
  // who has never been cleaned is due now, everyone else gets their aligned due date.
  let nextVal = '<span style="color:var(--ink-muted);">—</span>', nextSub = '';
  if(c.paused){
    nextVal = '<span style="color:var(--ink-muted);">Paused</span>';
  } else if(c.deferUntil && c.deferUntil > today){
    nextVal = fmtDate(c.deferUntil); nextSub = 'deferred to then';
  } else if(s.lastClean){
    const nd = nextDueISO(c);
    if(nd){
      const dd = daysBetween(today, nd);
      nextVal = dd < 0 ? `<span style="color:var(--red);">${fmtDate(nd)}</span>` : fmtDate(nd);
      nextSub = dd===0 ? 'today' : dd===1 ? 'tomorrow' : dd>1 ? `in ${dd} days` : `${-dd} day${-dd===1?'':'s'} overdue`;
    }
  } else {
    nextVal = 'Due now'; nextSub = 'never cleaned';
  }
  const row = (label, valueHtml)=>`<div class="ib-row"><div class="ib-label">${label}</div><div class="ib-value">${valueHtml}</div></div>`;
  const quickLine = [
    escapeHtml(c.propertyType || 'Not recorded') + (c.frontsOnly ? ' (fronts only)' : ''),
    extras.length ? extras.map(escapeHtml).join(', ') : 'No extras',
    money(c.price),
    `Every ${weeks} week${weeks===1?'':'s'}`
  ].join(' · ');
  openSheet(`
    <style>
      .ib-row{display:flex; align-items:flex-start; justify-content:space-between; gap:16px; padding:11px 2px; border-bottom:1px solid var(--line);}
      .ib-row:last-child{border-bottom:none;}
      .ib-label{font-size:0.8125rem; font-weight:700; color:var(--ink-muted); padding-top:2px;}
      .ib-value{font-size:1.0625rem; font-weight:800; color:var(--ink); text-align:right;}
      .ib-sub{font-size:0.7188rem; font-weight:600; color:var(--ink-muted); margin-top:1px;}
      .ib-half{flex:1; min-width:0; padding:8px 8px; background:var(--card-tint); border-radius:10px;}
      .ib-half-label{font-size:0.7188rem; font-weight:700; color:var(--ink-muted);}
      .ib-half-value{font-size:0.9375rem; font-weight:800; color:var(--ink); margin-top:2px;}
    </style>
    <div class="sheet-head">
      <div style="flex:1; min-width:0;">
        <h2 style="margin:0;">${escapeHtml(c.address||'No address')}</h2>
        ${c.name ? `<div style="font-size:0.8125rem; font-weight:600; color:var(--ink-muted); margin-top:2px;">${escapeHtml(c.name)}</div>` : ''}
        ${c.notes ? `<div onclick="openCustomerNoteSheet('${c.id}')" style="margin-top:6px; font-size:0.8125rem; font-weight:600; color:var(--ink); line-height:1.4; white-space:pre-wrap; overflow-wrap:anywhere; background:var(--card-tint); border-radius:8px; padding:6px 9px;">${escapeHtml(c.notes)}</div>` : ''}
        <div style="font-size:0.75rem; font-weight:600; color:var(--ink-muted); margin-top:4px; line-height:1.4;">${quickLine}</div>
      </div>
      <button class="sheet-close" style="flex-shrink:0; margin-right:6px;" onclick="document.getElementById('ibPhotoInput').click()" aria-label="Take a photo of this customer's property">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
      </button>
      <input type="file" accept="image/*" capture="environment" id="ibPhotoInput" style="display:none;" onchange="handlePhotoSelected('${c.id}', this, true)">
      <button class="sheet-close" style="flex-shrink:0; margin-right:6px;" onclick="openCustomerNoteSheet('${c.id}')" aria-label="${c.notes ? 'Edit note' : 'Add note'}">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
      </button>
      <button class="sheet-close" style="flex-shrink:0;" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <div style="display:flex; gap:8px; margin:4px 0 4px;">
      <div class="ib-half">
        <div class="ib-half-label">Last cleaned</div>
        <div class="ib-half-value">${s.lastClean ? fmtDate(s.lastClean) : '<span style="color:var(--ink-muted);">Never</span>'}</div>
        ${s.lastClean ? `<div class="ib-sub">${ago(s.lastClean)}</div>` : ''}
      </div>
      <div class="ib-half">
        <div class="ib-half-label">Next due</div>
        <div class="ib-half-value">${nextVal}</div>
        ${nextSub ? `<div class="ib-sub">${nextSub}</div>` : ''}
      </div>
      <div class="ib-half">
        <div class="ib-half-label">Last paid</div>
        <div class="ib-half-value">${s.lastPaid ? fmtDate(s.lastPaid) : '<span style="color:var(--ink-muted);">Never</span>'}</div>
        ${s.lastPaid ? `<div class="ib-sub">${ago(s.lastPaid)}</div>` : ''}
      </div>
    </div>
    ${row('Pays by', `<div class="seg-row" id="ibPayRow" style="margin:0; min-width:190px;">
      <button type="button" class="seg-btn seg-btn-sm ${isCashCustomer(c)?'':'active'}" data-pm="bank" onclick="setInfoPayMethod('${c.id}','bank')">🏦 Bank</button>
      <button type="button" class="seg-btn seg-btn-sm ${isCashCustomer(c)?'active':''}" data-pm="cash" onclick="setInfoPayMethod('${c.id}','cash')">💷 Cash</button>
    </div>`)}
    ${row('Total revenue', money(totalRevenue))}
    ${row('Average time to pay', payHtml)}
    ${row('Since last price review', reviewHtml)}
    <button class="btn" style="width:100%; background:var(--blue-dim); color:var(--blue-deep); margin-top:14px;" onclick="closeSheet(); openCustomerDetail('${c.id}')">Open full details</button>
  `);
}

function openCustomerDetail(id){
  const c = data.customers.find(x=>x.id===id);
  const s = custStatus(c);
  const linkedJobs = (data.oneOffJobs||[]).filter(j=>j.customerId===id);
  const chev = `<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;

  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">${escapeHtml(c.address || c.name || 'Customer')}</h2>
      <button class="sheet-close" style="flex-shrink:0; margin-right:6px;" onclick="printCustomerRecord('${id}')" aria-label="Print this customer">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/></svg>
      </button>
      ${helpIconBtn('customer', () => openCustomerDetail(id))}
      <button class="sheet-close" style="flex-shrink:0;" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    ${(c.name && c.address) ? `<div style="color:var(--ink); font-size:0.9375rem; font-weight:700; margin-bottom:2px;">${escapeHtml(c.name)}</div>` : ''}
    <div style="color:var(--ink-muted); font-size:0.8125rem; margin-bottom:10px;">${escapeHtml(c.round||'Unassigned')} · ${money(c.price)} standard · every ${c.frequencyWeeks||4} week${(c.frequencyWeeks||4)===1?'':'s'}${c.accountNumber?` · Acct #${escapeHtml(c.accountNumber)}`:''}${c.paused?` · <span style="color:var(--ink-muted); font-weight:700;">Paused${c.pauseReason?' — '+escapeHtml(c.pauseReason):''}${c.pauseDate?' ('+fmtDate(c.pauseDate)+')':''}</span>`:''}</div>
    ${needsPriceReview(c) ? `<div style="color:var(--amber); font-size:0.75rem; font-weight:700; margin:-6px 2px 10px;">📈 12+ months since last price increase</div>` : ''}
    <div style="color:var(--ink-muted); font-size:0.75rem; font-weight:700; margin:-6px 2px 10px;">${isCashCustomer(c) ? '💷 Pays by cash' : '🏦 Pays by bank transfer'}</div>
    ${c.textBeforeVisit ? `<div style="color:var(--blue-deep); font-size:0.75rem; font-weight:700; margin:-6px 2px 10px;">📱 Text before you arrive${textFirstSent(c) ? ' · ✓ Texted' : ''}</div>` : ''}
    ${c.referredBy ? `<div style="color:var(--ink-muted); font-size:0.75rem; font-weight:700; margin:-6px 2px 10px;">🤝 Referred by ${escapeHtml(c.referredBy)}</div>` : ''}
    ${c.marketingOptOut ? `<div style="color:var(--red); font-size:0.75rem; font-weight:700; margin:-6px 2px 10px;">🚫 Opted out of marketing texts</div>` : ''}
    ${propertySummaryText(c) ? `<div style="color:var(--ink-muted); font-size:0.75rem; font-weight:700; margin:-6px 2px 10px;">🏠 ${escapeHtml(propertySummaryText(c))}</div>` : ''}
    ${c.notes?`<div style="background:var(--surface); border:1px solid var(--line); border-radius:10px; padding:10px 12px; font-size:0.8438rem; margin-bottom:14px;">${escapeHtml(c.notes)}</div>`:''}
    ${(c.phone||c.email)?`<div style="display:flex; gap:8px; margin-bottom:14px;">
      ${c.phone?`<a href="tel:${escapeAttr(c.phone.replace(/\\s+/g,''))}" style="flex:1; text-decoration:none; background:var(--blue-dim); color:var(--blue-deep); border-radius:10px; padding:9px; font-size:0.8125rem; font-weight:700; text-align:center;">📞 ${escapeHtml(c.phone)}</a>`:''}
      ${c.email?`<button onclick="emailCustomer('${id}')" style="flex:1; min-width:0; background:var(--bg); color:var(--ink); border:1px solid var(--box-border); border-radius:10px; padding:9px; font-size:0.8125rem; font-weight:700; text-align:center; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">✉️ ${escapeHtml(c.email)}</button>`:''}
      <button class="icon-plain" onclick="addToContacts('customer','${id}')" title="Add to Contacts" aria-label="Add to Contacts" style="flex:0 0 auto; width:40px; background:var(--bg); color:var(--ink); border:1px solid var(--box-border); border-radius:10px; display:flex; align-items:center; justify-content:center; padding:0;">${ADD_CONTACT_ICON.replace('viewBox="0 0 24 24"','viewBox="0 0 24 24" width="17" height="17"')}</button>
    </div>`:''}

    <div style="background:${s.owed?'var(--red-dim)':s.credit?'var(--green-dim)':'var(--green-dim)'}; color:${s.owed?'var(--red)':'var(--green)'}; border-radius:10px; padding:12px; font-weight:800; text-align:center; margin-bottom:14px;">
      ${s.owed ? `Owes ${money(s.balance)}` : s.credit ? `In credit: ${money(Math.abs(s.balance))} (carries onto next bill)` : 'Fully paid up'}
      ${(s.owed && c.paymentReminderSent) ? `<div style="font-size:0.75rem; font-weight:700; margin-top:4px; opacity:0.85;">🔔 Payment reminder sent ${fmtDate(c.paymentReminderSentDate)}${(c.paymentReminderCount||0) >= 2 ? ` · ⚠ ${c.paymentReminderCount} reminders sent` : ''}</div>` : ''}
    </div>

    ${c.pendingPrice ? `<div style="margin:0 2px 10px; padding:10px 12px; border-radius:12px; background:var(--blue-dim); font-size:0.8125rem; font-weight:700;">💷 New price ${money(c.pendingPrice.price)} from ${escapeHtml(fmtDate(c.pendingPrice.from))} · ${c.pendingPrice.noticeAt ? 'notice sent' : 'notice not sent yet'}</div>` : ''}
    <div class="stat-row">
      <div class="stat"><div class="num">${fmtDate(s.lastClean).split(' ').slice(0,2).join(' ')}</div><div class="lbl">Last cleaned</div></div>
      <div class="stat"><div class="num">${fmtDate(s.lastPaid).split(' ').slice(0,2).join(' ')}</div><div class="lbl">Last paid</div></div>
    </div>

    <div class="row2" style="margin-bottom:14px;">
      <div>${actionMenuBtn('Actions', `openCustomerActionsMenu('${id}', this)`)}</div>
      <div>${actionMenuBtn('History', `openCustomerHistoryMenu('${id}', this)`)}</div>
    </div>
    ${(!c.paused && s.cleanBadge && s.cleanBadge.type === 'deferred') ? `<div style="font-size:0.75rem; font-weight:700; color:var(--ink-muted); margin:-6px 2px 10px;">⏭ Deferred to ${fmtDate(c.deferUntil)}${couldntCleanActive(c) ? ` · couldn't clean ${fmtDate(c.couldntCleanDate)}` : ''}</div>` : ''}

    <details class="cust-section"${((c.photos&&c.photos.length) || linkedJobs.some(j=>j.photos&&j.photos.length))?' open':''}>
      <summary>Photos${(() => { const total = (c.photos||[]).length + linkedJobs.reduce((sum,j)=>sum+(j.photos||[]).length,0); return total ? ` (${total})` : ''; })()} ${chev}</summary>
      <div class="cust-section-body">
        <div style="display:flex; flex-wrap:wrap; gap:8px;">
          ${(c.photos||[]).map(p=>`<img src="${photoUrlCache.get(p.id) || p.dataUrl || ''}" onclick="viewPhoto('${id}','${p.id}')" style="width:72px; height:72px; object-fit:cover; border-radius:10px; border:1px solid var(--line); cursor:pointer;">`).join('')}
          ${linkedJobs.flatMap(j => (j.photos||[]).map(p=>`<img src="${photoUrlCache.get(p.id) || p.dataUrl || ''}" onclick="viewJobPhoto('${j.id}','${p.id}','customer:${id}')" style="width:72px; height:72px; object-fit:cover; border-radius:10px; border:1px solid var(--line); cursor:pointer;">`)).join('')}
          <button onclick="document.getElementById('photoInput_${id}').click()" style="width:72px; height:72px; border-radius:10px; border:2px dashed var(--line); background:none; color:var(--ink-muted); font-size:1.625rem; display:flex; align-items:center; justify-content:center;">+</button>
          <input type="file" accept="image/*" id="photoInput_${id}" style="display:none;" onchange="handlePhotoSelected('${id}', this)">
        </div>
        ${linkedJobs.some(j=>j.photos&&j.photos.length) ? `<p style="color:var(--ink-muted); font-size:0.7188rem; margin:8px 2px 0;">Includes photos from this customer's one-off jobs.</p>` : ''}
      </div>
    </details>

    <div class="form-actions">
      <button class="btn-primary" style="background:var(--navy);" onclick="openCustomerForm(data.customers.find(x=>x.id==='${id}'))">Edit customer</button>
    </div>
  `);
}

// Opens a standalone list for one of a customer's history types (clean, pay, jobs).
// Closing it — via the ✕ or the browser/gesture back action — returns to the
// customer detail screen rather than dropping back to a blank sheet, since these
// lists only make sense in the context of the customer they belong to.
function openCustomerHistoryList(id, kind){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  let title, rowsHtml;
  if(kind === 'clean'){
    title = 'Clean history';
    rowsHtml = (c.cleanHistory||[]).slice().sort((a,b)=>a.date<b.date?1:-1)
      .map(e=>`<li style="cursor:pointer;" onclick="openHistEntryActions('${id}','clean','${e.date}',${e.amount}, this)">${fmtDate(e.date)} — ${money(e.amount)}</li>`).join('') || '<li style="color:var(--ink-muted)">No cleans logged yet</li>';
  } else if(kind === 'pay'){
    title = 'Payment history';
    rowsHtml = (c.paymentHistory||[]).slice().sort((a,b)=>a.date<b.date?1:-1)
      .map(p=>`<li style="cursor:pointer;" onclick="openHistEntryActions('${id}','pay','${p.date}',${p.amount}, this)">${fmtDate(p.date)} — ${money(p.amount)}</li>`).join('') || '<li style="color:var(--ink-muted)">No payments logged yet</li>';
  } else if(kind === 'jobs'){
    title = 'One-off jobs';
    const linkedJobs = (data.oneOffJobs||[]).filter(j=>j.customerId===id).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
    rowsHtml = linkedJobs
      .map(j=>`<li style="cursor:pointer;" onclick="openJobForm(data.oneOffJobs.find(x=>x.id==='${j.id}'), null, ()=>openCustomerHistoryList('${id}','jobs'))">${fmtDate(j.date)}${j.time?` at ${fmtTime(j.time)}`:''} — ${money(j.price)} <span style="color:var(--ink-muted); font-weight:500;">(${j.done?'done':'not done'}, ${j.paid?'paid':'unpaid'})</span></li>`).join('') || '<li style="color:var(--ink-muted)">No one-off jobs for this customer</li>';
  } else {
    title = 'Price history';
    rowsHtml = (c.priceHistory||[]).slice().sort((a,b)=>a.date<b.date?1:-1)
      .map((p,i)=>`<li style="cursor:pointer;" onclick="openHistEntryActions('${id}','price','${p.date}',${p.price}, this)">${fmtDate(p.date)} — ${money(p.price)}${i===0?' <span style="color:var(--ink-muted); font-weight:500;">(current)</span>':''}</li>`).join('') || '<li style="color:var(--ink-muted)">No price changes recorded</li>';
  }
  const reviewBtn = kind === 'price' ? `
    <button class="backup-btn" onclick="openSetPriceReviewDate('${id}')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
      <div><div class="t1">Set last price review date</div><div class="t2">${getLastPriceIncreaseDate(c) ? `Currently ${fmtDate(getLastPriceIncreaseDate(c))}` : 'Not set yet'} — for customers brought over from a spreadsheet</div></div>
    </button>` : '';
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">${title}</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    ${reviewBtn}
    <ul class="hist-list">${rowsHtml}</ul>
  `, () => openCustomerDetail(id));
}
// The "last price review" date is the date of the customer's most recent price
// increase (see getLastPriceIncreaseDate). This changes that date directly —
// or, for a customer with no price history at all (e.g. imported from a
// spreadsheet), creates an entry at their current price with the date given.
function openSetPriceReviewDate(id){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Last price review</h2>
      <button class="sheet-close" onclick="openCustomerHistoryList('${id}','price')" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 14px; line-height:1.5;">The date this customer's price was last set or increased. The price review reminder counts from here.</p>
    <label style="margin-top:0;">Date</label>
    <input type="date" id="pr_date" value="${getLastPriceIncreaseDate(c) || todayISO()}" max="${todayISO()}">
    <div class="form-actions">
      <button class="btn-primary" onclick="saveSetPriceReviewDate('${id}')">Save</button>
    </div>
  `);
}
// Sets one customer's last price review date (see the note above openSetPriceReviewDate). Used by that editor and by the Prices
// view of a round, which can do it for one customer or for the whole round. Returns true when the date now reads back as asked.
// When a customer's price history has a later price change that would still win (for example a price that went down after the
// date chosen), nothing is changed and it returns false, rather than altering their history without effect.
function setLastPriceReviewDate(c, newDate){
  const before = JSON.stringify(c.priceHistory || []);
  c.priceHistory = c.priceHistory || [];
  const current = getLastPriceIncreaseDate(c);
  const entry = current ? c.priceHistory.find(p=>p.date===current) : null;
  if(entry) entry.date = newDate;
  else c.priceHistory.push({date: newDate, price: Number(c.price||0)});
  if(getLastPriceIncreaseDate(c) === newDate) return true;
  c.priceHistory = JSON.parse(before);
  return false;
}
function saveSetPriceReviewDate(id){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  const newDate = document.getElementById('pr_date').value;
  if(!newDate){ toast('Please choose a date'); return; }
  if(!setLastPriceReviewDate(c, newDate)){ toast(`Not changed: their price history shows a later price change (${fmtDate(getLastPriceIncreaseDate(c))})`); return; }
  saveData();
  openCustomerHistoryList(id, 'price');
  render();
  toast(`Last price review set to ${fmtDate(newDate)}`);
}

// Read-only log of every message actually sent for a customer or job — reminders,
// receipts, quotes, marketing texts. Newest first. Nothing here is editable; it's
// just a record of what's already gone out, so you can tell at a glance whether
// someone's been chased today without reopening every message type separately.
function openMessageLog(kind, id){
  const item = kind === 'job' ? data.oneOffJobs.find(x=>x.id===id) : data.customers.find(x=>x.id===id);
  if(!item) return;
  const log = item.messageLog || [];
  const rowsHtml = log.map(entry => {
    const label = MESSAGE_LOG_LABELS[entry.kind] || entry.kind;
    const time = entry.time ? new Date(entry.time).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : '';
    return `<li>${escapeHtml(label)} <span style="color:var(--ink-muted); font-weight:500;">— ${fmtDate(entry.date)}${time?` at ${time}`:''}</span></li>`;
  }).join('') || '<li style="color:var(--ink-muted)">No messages sent yet</li>';
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Messages</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <ul class="hist-list">${rowsHtml}</ul>
  `, () => kind === 'job' ? openJobForm(data.oneOffJobs.find(x=>x.id===id)) : openCustomerDetail(id));
}

// Tapping a clean/payment/price row opens this small menu instead of showing
// Edit/Remove (and Receipt, for payments) inline on every row — keeps the list
// itself scannable, with the actions just one tap further in.
// A customer's Actions button: every action in one drop-down (no Mark cleaned / Mark paid here - swipe the card for those).
function openCustomerActionsMenu(id, anchor){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  const mobile = isMobileNumber(c.phone);
  const back = () => openCustomerDetail(id);
  openDropdown(anchor, [
    {label: 'Add a clean…', run: () => openAddCleanForm(id)},
    {label: 'Add a payment…', run: () => openAddPaymentForm(id)},
    mobile ? '-' : null,
    mobile ? {label: 'Send cleaning reminder…', run: () => sendTemplate(id, 'clean', back)} : null,
    mobile ? {label: 'Send payment reminder…', run: () => sendTemplate(id, 'pay', back)} : null,
    mobile ? {label: c.reviewRequestedDate ? `Ask for a Google review… (asked ${fmtDate(c.reviewRequestedDate)})` : 'Ask for a Google review…', run: () => sendTemplate(id, 'review', back)} : null,
    '-',
    !c.paused ? {label: 'Defer…', run: () => openDeferSheet('customer', id, anchor)} : null,
    !c.paused ? {label: 'Couldn\u2019t clean \u2014 defer to next clean', run: () => markCouldntClean(id)} : null,
    c.paused ? {label: 'Resume this customer', run: () => resumeCustomer(id)} : {label: 'Pause…', run: () => openPauseReasonSheet(id)},
    '-',
    {label: 'Apply price uplift…', run: () => openCustomerUpliftSheet(id)},
    {label: 'Get a quote…', run: () => quoteForCustomer(id)},
    {label: 'Schedule a one-off job…', run: () => scheduleJobForCustomer(id)},
    '-',
    {label: 'Export their data…', run: () => openCustomerExport(id)},
    '-',
    {label: 'Help', run: () => openFocusedHelp('customer', back)}
  ], 'Actions');
}
// The History button of a customer: a drop-down of what to look at.
function openCustomerHistoryMenu(id, anchor){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  const linked = (data.oneOffJobs || []).filter(j => j.customerId === id).length;
  openDropdown(anchor, [
    {label: 'Clean history', hint: String((c.cleanHistory||[]).length), run: () => openCustomerHistoryList(id, 'clean')},
    {label: 'Payment history', hint: String((c.paymentHistory||[]).length), run: () => openCustomerHistoryList(id, 'pay')},
    {label: 'One-off jobs', hint: String(linked), run: () => openCustomerHistoryList(id, 'jobs')},
    {label: 'Price history', hint: String((c.priceHistory||[]).length), run: () => openCustomerHistoryList(id, 'price')},
    '-',
    {label: 'Messages', hint: String((c.messageLog||[]).length), run: () => openMessageLog('customer', id)}
  ], 'History');
}
function openHistEntryActions(id, kind, dateVal, amount, anchor){
  const _label = kind==='clean' ? 'Clean' : kind==='pay' ? 'Payment' : 'Price entry';
  // Tapped from a row of a history list: a drop-down by the row. (Without a row to hang it from, the sheet below is used.)
  if(anchor){
    openDropdown(anchor, [
      kind === 'pay' ? {label: 'Send receipt…', run: () => openReceiptOptions(id, dateVal, amount, anchor)} : null,
      {label: kind === 'price' ? 'Edit date or price' : 'Edit amount', run: () => kind === 'price' ? editPriceHistoryEntry(id, dateVal) : editHistAmount(id, kind, dateVal)},
      '-',
      {label: 'Remove entry', danger: true, run: () => kind === 'price' ? removePriceHistoryEntry(id, dateVal) : removeHist(id, kind, dateVal)}
    ], `${_label} — ${fmtDate(dateVal)} · ${money(amount)}`);
    return;
  }
  const label = kind==='clean' ? 'Clean' : kind==='pay' ? 'Payment' : 'Price entry';
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">${label} — ${fmtDate(dateVal)}</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; margin:0 2px 16px;">${money(amount)}</p>
    ${kind==='pay' ? `<button class="backup-btn" onclick="openReceiptOptions('${id}','${dateVal}',${amount})">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
      <div><div class="t1">Send receipt</div><div class="t2">Text message or a formatted PDF receipt</div></div>
    </button>` : ''}
    <button class="backup-btn" onclick="${kind==='price'?`editPriceHistoryEntry('${id}','${dateVal}')`:`editHistAmount('${id}','${kind}','${dateVal}')`}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>
      <div><div class="t1">${kind==='price'?'Edit date or price':'Edit amount'}</div><div class="t2">${kind==='price'?'Change when this price took effect, or the price itself':`Change the ${kind==='clean'?'amount charged':'amount paid'}`}</div></div>
    </button>
    <button class="backup-btn" style="color:var(--red);" onclick="${kind==='price'?`removePriceHistoryEntry('${id}','${dateVal}')`:`removeHist('${id}','${kind}','${dateVal}')`}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--red);"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
      <div><div class="t1" style="color:var(--red);">Remove entry</div><div class="t2">Deletes this ${label.toLowerCase()}</div></div>
    </button>
  `, () => openCustomerHistoryList(id, kind));
}

// Resolves a compressed Blob (not a dataURL) — used for customer/job photos, which
// are stored in IndexedDB rather than embedded in the main data object. A Blob also
// avoids the ~33% size inflation that base64/dataURL encoding would otherwise add.
function compressImage(file, maxDim, quality){
  return new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onload = (e)=>{
      const img = new Image();
      img.onload = ()=>{
        let w = img.width, h = img.height;
        if(w > h && w > maxDim){ h = Math.round(h * maxDim / w); w = maxDim; }
        else if(h >= w && h > maxDim){ w = Math.round(w * maxDim / h); h = maxDim; }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob)=>{
          if(blob) resolve(blob); else reject(new Error('toBlob failed'));
        }, 'image/jpeg', quality);
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
// Logos are usually small graphics with a transparent background, unlike photos — so this
// keeps PNG output (lossless, preserves transparency) rather than compressImage's JPEG.
function compressLogo(file, maxDim){
  return new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onload = (e)=>{
      const img = new Image();
      img.onload = ()=>{
        let w = img.width, h = img.height;
        if(w > maxDim || h > maxDim){
          if(w >= h){ h = Math.round(h * maxDim / w); w = maxDim; }
          else { w = Math.round(w * maxDim / h); h = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleLogoSelected(inputEl){
  const file = inputEl.files[0];
  if(!file) return;
  toast('Adding logo…');
  try{
    const dataUrl = await compressLogo(file, 500);
    data.settings.logo = dataUrl;
    if(await saveData()){
      openBusinessDetails();
      toast('Logo added');
    }
  }catch(e){
    toast('Could not add that logo — try again');
  }
  inputEl.value = '';
}
function removeLogo(){
  appConfirm('Remove your logo?', {title:'Remove logo', confirmLabel:'Remove', onConfirm: () => {
    data.settings.logo = '';
    saveData();
    openBusinessDetails();
    toast('Logo removed');
  }});
}

// fromInfoBox: the photo came from the camera button in the press-and-hold info box, so go back to that box afterwards.
async function handlePhotoSelected(id, inputEl, fromInfoBox){
  const file = inputEl.files[0];
  if(!file) return;
  toast('Adding photo…');
  try{
    // 1600px/0.85 quality — photos live in IndexedDB (see PHOTO_STORE), which uses
    // the phone's actual available storage rather than a tight fixed pool, so
    // there's no need to compress aggressively.
    const blob = await compressImage(file, 1600, 0.85);
    const photoId = uid();
    if(photoStorageAvailable){
      await idbSavePhoto(photoId, blob);
      cachePhotoBlob(photoId, blob);
      const c = data.customers.find(x=>x.id===id);
      c.photos = c.photos || [];
      c.photos.push({id: photoId, date: todayISO()});
    } else {
      // IndexedDB unavailable (rare) — fall back to the old embedded-dataURL
      // behaviour rather than losing the photo.
      const dataUrl = await blobToDataURL(blob);
      const c = data.customers.find(x=>x.id===id);
      c.photos = c.photos || [];
      c.photos.push({id: photoId, dataUrl, date: todayISO()});
    }
    if(await saveData()){
      if(fromInfoBox){
        // Straight into the photo screen (Annotate / Share / Send with an offer); closing it returns to the info box.
        const list = buildCustomerPhotoList(id);
        const idx = list.findIndex(e => e.photoId === photoId);
        if(idx !== -1) openPhotoViewerAt(list, idx, () => openCustomerInfoBox(id));
        else openCustomerInfoBox(id);
      } else openCustomerDetail(id);
      render();
      toast('Photo added');
    }
  }catch(e){
    toast('Could not add that photo — try again');
  }
  inputEl.value = '';
}

// Builds an ordered list of every photo shown on a customer's screen — their own
// photos followed by photos from any linked one-off jobs, matching the same merge
// order used when rendering that Photos section. Used to power swipe navigation
// and the cross-customer photo gallery below.
function buildCustomerPhotoList(customerId){
  const c = data.customers.find(x=>x.id===customerId);
  if(!c) return [];
  const linkedJobs = (data.oneOffJobs||[]).filter(j=>j.customerId===customerId);
  const list = (c.photos||[]).map(p => ({photoId:p.id, date:p.date, kind:'customer', ownerId:customerId}));
  linkedJobs.forEach(j => {
    (j.photos||[]).forEach(p => list.push({photoId:p.id, date:p.date, kind:'job', ownerId:j.id}));
  });
  return list;
}
function buildJobPhotoList(jobId){
  const j = data.oneOffJobs.find(x=>x.id===jobId);
  if(!j) return [];
  return (j.photos||[]).map(p => ({photoId:p.id, date:p.date, kind:'job', ownerId:jobId}));
}
// Looks up the legacy embedded dataUrl fallback for an entry (see Photo storage —
// photoUrlCache is the normal path, dataUrl only exists for un-migrated photos).
function photoEntrySrc(entry){
  const cached = photoUrlCache.get(entry.photoId);
  if(cached) return cached;
  const owner = entry.kind === 'customer'
    ? data.customers.find(x=>x.id===entry.ownerId)
    : data.oneOffJobs.find(x=>x.id===entry.ownerId);
  const p = owner && (owner.photos||[]).find(x=>x.id===entry.photoId);
  return (p && p.dataUrl) || '';
}

// Shared full-screen photo viewer with swipe/arrow navigation across a list of
// photos, used by both a single customer's/job's Photos section and the cross-
// customer Photo gallery. onClose is called once, when the viewer is dismissed
// (any route — ✕, swiping past the ends does nothing, or after deleting the last
// photo in the list).
let photoViewerList = [];
let photoViewerIndex = 0;
let photoViewerOnClose = null;
let photoViewerSource = null; // 'gallery' when opened from the Photo gallery (sharing there always uses the share sheet)

function openPhotoViewerAt(list, index, onClose, source){
  if(!list.length || index < 0 || index >= list.length) return;
  photoViewerList = list;
  photoViewerIndex = index;
  photoViewerOnClose = onClose || null;
  photoViewerSource = source || null;
  renderPhotoViewer();
}
function renderPhotoViewer(){
  const entry = photoViewerList[photoViewerIndex];
  if(!entry){ closeSheet(); return; }
  const src = photoEntrySrc(entry);
  const hasPrev = photoViewerIndex > 0;
  const hasNext = photoViewerIndex < photoViewerList.length - 1;
  const navBtn = (dir, symbol) => `<button onclick="navigatePhotoViewer(${dir})" aria-label="${dir<0?'Previous':'Next'} photo" class="pv-nav" style="position:absolute; ${dir<0?'left':'right'}:6px; top:50%; transform:translateY(-50%); width:36px; height:36px; border-radius:50%; border:none; background:rgba(0,0,0,0.45); color:#fff; font-size:1.25rem; line-height:1; display:flex; align-items:center; justify-content:center;">${symbol}</button>`;
  const sub = `Added ${fmtDate(entry.date)}${photoViewerList.length > 1 ? ` · ${photoViewerIndex+1} of ${photoViewerList.length}` : ''}`;
  openSheet(`
    <div class="sheet-head" style="padding-bottom:8px;">
      <div style="flex:1; min-width:0;">
        <h2 style="margin:0;">Photo</h2>
        <div style="color:var(--ink-muted); font-size:0.75rem; font-weight:600; margin-top:1px;">${sub}</div>
      </div>
      <button class="sheet-close" style="flex-shrink:0; margin-right:6px;" onclick="openPhotoViewerMenu(this)" aria-label="Photo actions" aria-haspopup="menu">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
      </button>
      <button class="sheet-close" style="flex-shrink:0;" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <div style="position:relative; margin-bottom:6px;">
      <div id="photoZoomBox" style="overflow:hidden; border-radius:12px; touch-action:pan-y; position:relative;">
        <img id="photoViewerImg" src="${src}" draggable="false" style="width:100%; display:block; transform-origin:0 0; will-change:transform; -webkit-user-drag:none;">
      </div>
      ${hasPrev ? navBtn(-1,'‹') : ''}
      ${hasNext ? navBtn(1,'›') : ''}
    </div>
  `, () => { if(photoViewerOnClose) photoViewerOnClose(); });
  attachPhotoViewerSwipe();
}
// Everything you can do with the photo being viewed, in one drop-down above it so the photo gets the screen.
function openPhotoViewerMenu(anchor){
  if(!photoViewerList[photoViewerIndex]) return;
  openDropdown(anchor, [
    {label: 'Annotate', run: () => openPhotoAnnotator()},
    {label: 'Share', run: () => sharePhotoViewerEntry()},
    {label: 'Send with an offer…', run: () => openPhotoUpsell()},
    {label: 'Make a before & after photo…', run: () => openBeforeAfter()},
    {label: 'Put on my website…', run: () => putPhotoOnWebsite()},
    '-',
    {label: 'Delete photo', danger: true, run: () => deletePhotoViewerEntry()},
    '-',
    {label: 'Help', run: () => openFocusedHelp('photos', () => renderPhotoViewer())}
  ], 'Photo');
}
function navigatePhotoViewer(delta){
  const next = photoViewerIndex + delta;
  if(next < 0 || next >= photoViewerList.length) return;
  photoViewerIndex = next;
  renderPhotoViewer();
}
// Touch handling for the photo: pinch with two fingers, double-tap (or double-click)
// to zoom in/out, drag to move around while zoomed, Ctrl + wheel on a computer. While
// not zoomed, a clear sideways swipe still moves to the next/previous photo and
// vertical movement still scrolls the sheet.
function attachPhotoViewerSwipe(){
  const box = document.getElementById('photoZoomBox');
  const img = document.getElementById('photoViewerImg');
  if(!box || !img) return;
  const MAX = 5;
  let s = 1, x = 0, y = 0;
  let mode = null, startX = 0, startY = 0, startT = 0, lastX = 0, lastY = 0, moved = false;
  let pinch = null, lastTap = 0, lastTapX = 0, lastTapY = 0, mouseDown = false;
  const navs = () => box.parentElement.querySelectorAll('.pv-nav');
  const apply = () => {
    const W = box.clientWidth, H = box.clientHeight;
    x = Math.min(0, Math.max(W - W*s, x));
    y = Math.min(0, Math.max(H - H*s, y));
    img.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    box.style.touchAction = s > 1 ? 'none' : 'pan-y';
    navs().forEach(n => { n.style.display = s > 1 ? 'none' : ''; });
  };
  const zoomAt = (px, py, ns) => {
    ns = Math.max(1, Math.min(MAX, ns));
    const cx = (px - x) / s, cy = (py - y) / s;
    s = ns; x = px - cx*s; y = py - cy*s;
    if(s <= 1.02){ s = 1; x = 0; y = 0; }
    apply();
  };
  const rel = (cx, cy) => { const r = box.getBoundingClientRect(); return {x: cx - r.left, y: cy - r.top}; };
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = t => rel((t[0].clientX + t[1].clientX)/2, (t[0].clientY + t[1].clientY)/2);
  const toggleZoom = (p) => { if(s > 1) zoomAt(0, 0, 1); else zoomAt(p.x, p.y, 2.5); };

  box.addEventListener('touchstart', (e) => {
    if(e.touches.length === 2){
      const m = mid(e.touches);
      pinch = { d: dist(e.touches), s, px: (m.x - x) / s, py: (m.y - y) / s };
      mode = 'pinch';
    } else if(e.touches.length === 1){
      const t = e.touches[0];
      startX = lastX = t.clientX; startY = lastY = t.clientY; startT = Date.now(); moved = false;
      mode = s > 1 ? 'pan' : 'swipe';
    }
  }, {passive:true});
  box.addEventListener('touchmove', (e) => {
    if(mode === 'pinch' && e.touches.length >= 2 && pinch){
      e.preventDefault();
      const m = mid(e.touches);
      s = Math.max(1, Math.min(MAX, pinch.s * dist(e.touches) / pinch.d));
      x = m.x - pinch.px * s; y = m.y - pinch.py * s;
      apply();
    } else if(mode === 'pan' && e.touches.length === 1){
      e.preventDefault();
      const t = e.touches[0];
      x += t.clientX - lastX; y += t.clientY - lastY;
      lastX = t.clientX; lastY = t.clientY;
      if(Math.abs(t.clientX - startX) > 8 || Math.abs(t.clientY - startY) > 8) moved = true;
      apply();
    } else if(mode === 'swipe' && e.touches.length === 1){
      const t = e.touches[0];
      if(Math.abs(t.clientX - startX) > 8 || Math.abs(t.clientY - startY) > 8) moved = true;
    }
  }, {passive:false});
  const finish = (e) => {
    if(mode === 'pinch'){
      if(e.touches.length < 2){
        pinch = null;
        if(s < 1.05){ s = 1; x = 0; y = 0; apply(); }
        if(e.touches.length === 1 && s > 1){
          mode = 'pan'; lastX = e.touches[0].clientX; lastY = e.touches[0].clientY; moved = true;
        } else mode = null;
      }
      return;
    }
    const t = e.changedTouches[0];
    const dx = t.clientX - startX, dy = t.clientY - startY;
    const wasTap = !moved && Date.now() - startT < 300;
    if(mode === 'swipe' && s === 1){
      // Require a clearly horizontal, decent-sized gesture so vertical scrolling
      // inside the sheet never gets mistaken for a page-to-page swipe.
      if(Math.abs(dx) >= 40 && Math.abs(dx) >= Math.abs(dy) * 1.5){ mode = null; navigatePhotoViewer(dx < 0 ? 1 : -1); return; }
    }
    if(wasTap){
      const now = Date.now();
      if(now - lastTap < 300 && Math.abs(t.clientX - lastTapX) < 30 && Math.abs(t.clientY - lastTapY) < 30){
        lastTap = 0; toggleZoom(rel(t.clientX, t.clientY));
      } else { lastTap = now; lastTapX = t.clientX; lastTapY = t.clientY; }
    }
    mode = null;
  };
  box.addEventListener('touchend', finish, {passive:true});
  box.addEventListener('touchcancel', () => { mode = null; pinch = null; }, {passive:true});
  // iOS Safari's own page-zoom gesture must not fight this one.
  ['gesturestart','gesturechange'].forEach(n => box.addEventListener(n, e => e.preventDefault()));
  // Computer: Ctrl + wheel (also what a trackpad pinch sends), double-click, drag when zoomed.
  box.addEventListener('wheel', (e) => {
    if(!e.ctrlKey) return;
    e.preventDefault();
    const p = rel(e.clientX, e.clientY);
    zoomAt(p.x, p.y, s * Math.exp(-e.deltaY * 0.01));
  }, {passive:false});
  box.addEventListener('dblclick', (e) => toggleZoom(rel(e.clientX, e.clientY)));
  box.addEventListener('mousedown', (e) => { if(s > 1){ mouseDown = true; lastX = e.clientX; lastY = e.clientY; e.preventDefault(); } });
  window.addEventListener('mousemove', (e) => {
    if(!mouseDown) return;
    if(!document.body.contains(box)){ mouseDown = false; return; }
    x += e.clientX - lastX; y += e.clientY - lastY; lastX = e.clientX; lastY = e.clientY; apply();
  });
  window.addEventListener('mouseup', () => { mouseDown = false; });
}
function sharePhotoViewerEntry(){
  const entry = photoViewerList[photoViewerIndex];
  if(!entry) return;
  if(entry.kind === 'customer') sharePhoto(entry.ownerId, entry.photoId);
  else shareJobPhoto(entry.ownerId, entry.photoId);
}
function deletePhotoViewerEntry(){
  const entry = photoViewerList[photoViewerIndex];
  if(!entry) return;
  appConfirm('Delete this photo?', {title:'Delete photo', confirmLabel:'Delete', onConfirm: () => {
    if(entry.kind === 'customer'){
      const c = data.customers.find(x=>x.id===entry.ownerId);
      if(c) c.photos = (c.photos||[]).filter(p=>p.id!==entry.photoId);
    } else {
      const j = data.oneOffJobs.find(x=>x.id===entry.ownerId);
      if(j) j.photos = (j.photos||[]).filter(p=>p.id!==entry.photoId);
    }
    saveData();
    if(photoStorageAvailable){
      idbDeletePhoto(entry.photoId).then(()=>{}).catch(()=>{});
      uncachePhoto(entry.photoId);
    }
    photoViewerList.splice(photoViewerIndex, 1);
    if(photoViewerIndex >= photoViewerList.length) photoViewerIndex = photoViewerList.length - 1;
    if(photoViewerList.length){
      renderPhotoViewer();
    } else {
      closeSheet();
    }
  }});
}

function viewPhoto(id, photoId){
  const list = buildCustomerPhotoList(id);
  const index = list.findIndex(e => e.kind==='customer' && e.photoId===photoId);
  if(index === -1) return;
  openPhotoViewerAt(list, index, () => openCustomerDetail(id));
}

