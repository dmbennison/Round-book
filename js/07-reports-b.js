/* 07-reports-b.js -- The rest of the print/export reports, plus the Marketing tab (campaigns list, campaign detail, group-text sending, response tracking).
   Part of Round Book's split JS bundle; loaded in numeric order from index.html. */

function printRoundsLastCleaned(){
  const rounds = groupByRound(statCustomers());
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));
  if(!roundNames.length){
    runPrint('Round Cleaning Dates', '<div class="rpt-empty-note">No rounds yet.</div>', false, false, null);
    return;
  }
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 35);
  const cutoffISO = localISO(cutoff);

  const rows = roundNames.map(rn=>{
    const custs = rounds[rn];
    const dateCounts = {};
    let latestOverall = null;
    // Only 4-weekly customers set the round's rhythm; 8 / 12 week (and other) customers are left out.
    const fourWeekly = custs.filter(c => (c.frequencyWeeks || 4) === 4);
    fourWeekly.forEach(c=>{
      (c.cleanHistory||[]).forEach(e=>{
        if(!e.date) return;
        if(e.date >= cutoffISO) dateCounts[e.date] = (dateCounts[e.date]||0) + 1;
        if(!latestOverall || e.date > latestOverall) latestOverall = e.date;
      });
    });
    // Only counts as a real round day if at least 4 houses were actually
    // cleaned then — otherwise it's just a one-off reclean or straggler
    // catch-up, not a day the round as a whole was done. Oldest first.
    const sortedDates = Object.keys(dateCounts).filter(d=>dateCounts[d] >= 4).sort();
    const datesCell = !fourWeekly.length
      ? `<span style="color:#66798A;">No 4-weekly customers in this round</span>`
      : sortedDates.length
      ? sortedDates.map(d=>fmtDate(d)).join(', ')
      : `<span style="color:#66798A;">None in the last 5 weeks${latestOverall ? ' · last cleaned ' + fmtDate(latestOverall) : ' · never cleaned'}</span>`;
    return `<tr>
      <td>${escapeHtml(rn)}</td>
      <td>${datesCell}</td>
    </tr>`;
  }).join('');
  const body = `<table class="rpt-table rpt-table-as-tabs"><thead><tr><th>Round</th><th>Dates cleaned (last 5 weeks)</th></tr></thead><tbody>${rows}</tbody></table>
`;
  runPrint('Round Cleaning Dates', body, false, false, null);
}

function printRoundsLastCleanedCalendar(){
  if(!statCustomers().length){
    runPrint('Round Cleaning Dates — Calendar', '<div class="rpt-empty-note">No rounds yet.</div>', false, false, null);
    return;
  }
  const today = new Date();
  today.setHours(0,0,0,0);
  const rangeStart = new Date(today);
  rangeStart.setDate(rangeStart.getDate() - 34); // 35-day (5-week) window including today

  const rsDow = rangeStart.getDay();
  const rsDiffToMonday = (rsDow === 0) ? 6 : rsDow - 1;
  const gridStart = new Date(rangeStart);
  gridStart.setDate(gridStart.getDate() - rsDiffToMonday);

  const countsByDate = {}; // date -> {round: count of customers cleaned}
  statCustomers().forEach(c=>{
    if((c.frequencyWeeks || 4) !== 4) return; // 4-weekly customers only
    (c.cleanHistory||[]).forEach(e=>{
      if(!e.date) return;
      const rn = c.round || 'Unassigned';
      if(!countsByDate[e.date]) countsByDate[e.date] = {};
      countsByDate[e.date][rn] = (countsByDate[e.date][rn]||0) + 1;
    });
  });

  const totalWeeks = Math.ceil((Math.round((today - gridStart) / 86400000) + 1) / 7);
  let bodyRows = '';
  for(let w=0; w<totalWeeks; w++){
    bodyRows += '<tr>';
    for(let d=0; d<7; d++){
      const cellDate = new Date(gridStart);
      cellDate.setDate(cellDate.getDate() + w*7 + d);
      const iso = localISO(cellDate);
      const outside = cellDate < rangeStart || cellDate > today;
      const roundsCleaned = countsByDate[iso]
        ? Object.keys(countsByDate[iso]).filter(rn=>countsByDate[iso][rn] >= 4).sort((a,b)=>a.localeCompare(b))
        : [];
      const dayNum = cellDate.getDate();
      const monthLabel = (dayNum === 1) ? cellDate.toLocaleDateString('en-GB',{month:'short'}) + ' ' : '';
      bodyRows += `<td class="${outside?'outside':''}">
        <div class="daynum">${monthLabel}${dayNum}</div>
        ${roundsCleaned.map(rn=>`<span class="round-chip" style="background:#E2F5EA; color:#1F7A46;">${escapeHtml(rn)}</span>`).join('')}
      </td>`;
    }
    bodyRows += '</tr>';
  }

  const body = `
    <table class="rpt-calendar">
      <thead><tr><th>Mon</th><th>Tue</th><th>Wed</th><th>Thu</th><th>Fri</th><th>Sat</th><th>Sun</th></tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>

  `;
  runPrint('Round Cleaning Dates — Calendar', body, false, false, null);
}

function printWindowsDue(){
  const rounds = groupByRound(statCustomers());
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));
  let body = '';
  let anyRoundShown = false;
  roundNames.forEach((rn)=>{
    const custs = rounds[rn].filter(c=>{
      const s = custStatus(c);
      return !c.paused && s.cleanBadge && s.cleanBadge.type==='due';
    }).sort((a,b)=>{
      const daysDueOf = x => { const lc = lastDateOf(x.cleanHistory); return lc ? daysBetween(lc, todayISO()) : 0; };
      return daysDueOf(b) - daysDueOf(a);
    });
    if(!custs.length) return;
    body += `<div class="rpt-round-title${anyRoundShown?' rpt-page-break':''}">${escapeHtml(rn)}</div>`;
    anyRoundShown = true;
    const rows = custs.map(c=>{
      const s = custStatus(c);
      return `<tr>
        <td>${escapeHtml(c.address||'')}${c.name?`<br><span style="color:#66798A">${escapeHtml(c.name)}</span>`:''}${c.accountNumber?`<br><span style="color:#66798A">Acct #${escapeHtml(c.accountNumber)}</span>`:''}</td>
        <td>${fmtDate(s.lastClean)}</td>
        <td>${fmtDate(nextDueISO(c))}</td>
        <td class="rpt-flag due">${escapeHtml(s.cleanBadge.text)}</td>
      </tr>`;
    }).join('');
    body += `<table class="rpt-table"><thead><tr><th>Customer</th><th>Last cleaned</th><th>Next due</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>`;
  });
  if(!anyRoundShown) body = '<div class="rpt-empty-note">Nobody\'s due a clean right now.</div>';
  runPrint('Windows Due, by Round', body, false, false, null);
}

function printMoneyOwed(){
  const owedCusts = statCustomers().filter(c=>custStatus(c).owed);
  const rounds = groupByRound(owedCusts);
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));
  let total = 0;
  let rows = '';
  roundNames.forEach(rn=>{
    const custs = rounds[rn].slice().sort((a,b)=>custStatus(b).balance-custStatus(a).balance);
    custs.forEach(c=>{
      const s = custStatus(c);
      total += s.balance;
      rows += `<tr>
        <td style="font-weight:700;">${escapeHtml(rn)}</td>
        <td>${escapeHtml(c.address||'')}${(c.name||c.phone)?`<br><span style="color:#66798A">${[escapeHtml(c.name||''), c.phone?escapeHtml(c.phone):''].filter(Boolean).join(' · ')}</span>`:''}${c.accountNumber?`<br><span style="color:#66798A">Acct #${escapeHtml(c.accountNumber)}</span>`:''}</td>
        <td>${fmtDate(s.lastPaid)}</td>
        <td class="rpt-flag overdue" style="text-align:right;">${money(s.balance)}</td>
      </tr>`;
    });
  });
  let body;
  if(!rows){
    body = '<div class="rpt-empty-note">Nobody currently owes money — everyone is paid up.</div>';
  } else {
    body = `<table class="rpt-table"><thead><tr><th>Round</th><th>Customer</th><th>Last paid</th><th style="text-align:right;">Owed</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rpt-total" style="border-top:2px solid #10344C; padding-top:10px; margin-top:12px; font-size:16px;">Total outstanding: ${money(total)}</div>`;
  }
  runPrint('Money Owed', body, false, false, null);
}

function printFullRounds(){
  const rounds = groupByRound(statCustomers());
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));
  let body = '';
  let grandTotal = 0;
  let grandCount = 0;
  roundNames.forEach((rn, idx)=>{
    body += `<div class="rpt-round-title${idx>0?' rpt-page-break':''}">${escapeHtml(rn)}</div>`;
    const custs = sortByRoute(rounds[rn]);
    const spansMultipleDays = roundDaysUsed(custs).length > 1;
    let roundTotal = 0;
    const rows = custs.map(c=>{
      roundTotal += Number(c.price||0);
      return `<tr>
        <td>${escapeHtml(c.address||'')}${c.name?`<br><span style="color:#66798A">${escapeHtml(c.name)}</span>`:''}${c.accountNumber?`<br><span style="color:#66798A">Acct #${escapeHtml(c.accountNumber)}</span>`:''}</td>
        ${spansMultipleDays ? `<td>Day ${c.visitDay||1}</td>` : ''}
        <td>${escapeHtml(c.phone||'')}${c.phone&&c.email?'<br>':''}${escapeHtml(c.email||'')}</td>
        <td>${money(c.price)}</td>
        <td>Every ${c.frequencyWeeks||4}wk</td>
      </tr>`;
    }).join('');
    grandTotal += roundTotal;
    grandCount += custs.length;
    const roundAvg = custs.length ? roundTotal/custs.length : 0;
    body += `<table class="rpt-table"><thead><tr><th>Customer</th>${spansMultipleDays ? '<th>Day</th>' : ''}<th>Contact</th><th>Price</th><th>Frequency</th></tr></thead><tbody>${rows}</tbody></table>`;
    body += `<div class="rpt-total">${custs.length} customer${custs.length===1?'':'s'} · Round total: ${money(roundTotal)} · Avg: ${money(roundAvg)}</div>`;
  });
  if(!roundNames.length){
    body = '<div class="rpt-empty-note">No customers added yet.</div>';
  } else {
    const grandAvg = grandCount ? grandTotal/grandCount : 0;
    body += `<div class="rpt-total" style="border-top:2px solid #10344C; padding-top:10px; margin-top:16px; font-size:16px;">Grand total (all rounds): ${grandCount} customers · ${money(grandTotal)} · Avg: ${money(grandAvg)}</div>`;
  }
  runPrint('Full Round Lists', body, false, false, null);
}

function printSingleRound(roundName){
  const rounds = groupByRound(data.customers);
  const custs = sortByRoute(rounds[roundName] || []);
  if(!custs.length){ toast('No customers in this round yet'); return; }
  const spansMultipleDays = roundDaysUsed(custs).length > 1;
  let roundTotal = 0;
  let activeCount = 0;
  const rows = custs.map(c=>{
    if(!c.paused){ roundTotal += Number(c.price||0); activeCount++; }
    const s = custStatus(c);
    return `<tr>
      <td>${escapeHtml(c.address||'')}${c.name?`<br><span style="color:#66798A">${escapeHtml(c.name)}</span>`:''}${c.accountNumber?`<br><span style="color:#66798A">Acct #${escapeHtml(c.accountNumber)}</span>`:''}</td>
      ${spansMultipleDays ? `<td>Day ${c.visitDay||1}</td>` : ''}
      <td>${escapeHtml(c.phone||'')}${c.phone&&c.email?'<br>':''}${escapeHtml(c.email||'')}</td>
      <td>${money(c.price)}</td>
      <td>Every ${c.frequencyWeeks||4}wk</td>
      <td>${c.paused ? `Paused${c.pauseReason?' — '+escapeHtml(c.pauseReason):''}${c.pauseDate?' ('+fmtDate(c.pauseDate)+')':''}` : (s.owed ? 'Owes '+money(s.balance) : 'OK')}</td>
    </tr>`;
  }).join('');
  const roundAvg = activeCount ? roundTotal / activeCount : 0;
  const body = `
    <table class="rpt-table"><thead><tr><th>Customer</th>${spansMultipleDays ? '<th>Day</th>' : ''}<th>Contact</th><th>Price</th><th>Frequency</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rpt-total" style="border-top:2px solid #10344C; padding-top:10px; margin-top:16px; font-size:16px;">${custs.length} customer${custs.length===1?'':'s'} · Round total: ${money(roundTotal)} · Avg: ${money(roundAvg)}</div>
  `;
  runPrint(roundName, body, false, false, () => render());
}

function printCustomerRecord(id){
  const c = data.customers.find(x=>x.id===id);
  if(!c) return;
  const s = custStatus(c);

  const infoRows = [
    c.name ? ['Name', escapeHtml(c.name)] : null,
    c.accountNumber ? ['Account no.', escapeHtml(c.accountNumber)] : null,
    ['Round', escapeHtml(c.round||'Unassigned')],
    ['Price', `${money(c.price)} · every ${c.frequencyWeeks||4} week${(c.frequencyWeeks||4)===1?'':'s'}`],
    c.phone ? ['Phone', escapeHtml(c.phone)] : null,
    c.email ? ['Email', escapeHtml(c.email)] : null,
    propertySummaryText(c) ? ['Property', escapeHtml(propertySummaryText(c))] : null,
    ['Status', c.paused ? `Paused${c.pauseReason?' — '+escapeHtml(c.pauseReason):''}${c.pauseDate?' since '+fmtDate(c.pauseDate):''}` : 'Active']
  ].filter(Boolean).map(([label,val])=>`<tr><td style="font-weight:700; width:110px;">${label}</td><td>${val}</td></tr>`).join('');

  const cleanRows = (c.cleanHistory||[]).slice().sort((a,b)=>a.date<b.date?1:-1)
    .map(e=>`<tr><td>${fmtDate(e.date)}</td><td style="text-align:right;">${money(e.amount)}</td></tr>`).join('')
    || '<tr><td colspan="2" style="color:#66798A;">No cleans logged yet</td></tr>';
  const payRows = (c.paymentHistory||[]).slice().sort((a,b)=>a.date<b.date?1:-1)
    .map(p=>`<tr><td>${fmtDate(p.date)}</td><td style="text-align:right;">${money(p.amount)}</td></tr>`).join('')
    || '<tr><td colspan="2" style="color:#66798A;">No payments logged yet</td></tr>';

  const balanceText = s.owed ? `Owes ${money(s.balance)}` : s.credit ? `In credit: ${money(Math.abs(s.balance))}` : 'Fully paid up';

  const photosHtml = (c.photos && c.photos.length) ? `
    <div class="rpt-round-title">Photos</div>
    <div style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:16px;">
      ${c.photos.map(p=>`<img src="${photoUrlCache.get(p.id) || p.dataUrl || ''}" style="width:160px; height:160px; object-fit:cover; border-radius:6px; border:1px solid #E3E9EC;">`).join('')}
    </div>
  ` : '';

  const body = `
    <table class="rpt-table" style="margin-bottom:16px;"><tbody>${infoRows}</tbody></table>
    ${c.notes ? `<div style="background:#F5F7F8; border:1px solid #E3E9EC; border-radius:8px; padding:10px 12px; font-size:13px; margin-bottom:16px;">${escapeHtml(c.notes)}</div>` : ''}
    <div class="rpt-total" style="text-align:left; font-size:15px; margin-bottom:16px;">Balance: ${balanceText}</div>
    <div class="rpt-round-title" style="margin-top:0;">Clean history</div>
    <table class="rpt-table"><thead><tr><th>Date</th><th style="text-align:right;">Amount</th></tr></thead><tbody>${cleanRows}</tbody></table>
    <div class="rpt-round-title">Payment history</div>
    <table class="rpt-table"><thead><tr><th>Date</th><th style="text-align:right;">Amount</th></tr></thead><tbody>${payRows}</tbody></table>
    ${photosHtml}
  `;
  runPrint(c.address || c.name || 'Customer Record', body, false, false, () => openCustomerDetail(id));
}

function printJobInvoice(id){
  const j = data.oneOffJobs.find(x=>x.id===id);
  if(!j) return;
  const linkedCustomer = j.customerId ? data.customers.find(x=>x.id===j.customerId) : null;
  const invoiceNumber = 'INV-' + (j.date||todayISO()).replace(/-/g,'') + '-' + j.id.slice(-4).toUpperCase();
  const company = data.settings.companyName || '';
  const companyAddress = data.settings.companyAddress || '';
  const companyPhone = data.settings.companyPhone || '';
  const yourName = data.settings.yourName || '';
  const fromLine = [yourName, company].filter(Boolean).join(' · ');

  const metaRows = [
    ['Invoice number', invoiceNumber],
    ['Invoice date', fmtDate(todayISO())],
    ['Job date', fmtDate(j.date)],
    ['Status', j.paid ? 'Paid' : 'Payment due']
  ].map(([label,val])=>`<tr><td style="font-weight:700; width:140px; color:#66798A;">${label}</td><td>${escapeHtml(String(val))}</td></tr>`).join('');

  const billToLines = [
    j.name ? escapeHtml(j.name) : '',
    j.address ? escapeHtml(j.address) : '',
    j.phone ? escapeHtml(j.phone) : '',
    linkedCustomer && linkedCustomer.accountNumber ? `Account: ${escapeHtml(linkedCustomer.accountNumber)}` : ''
  ].filter(Boolean).map(l=>`<div>${l}</div>`).join('');

  const invItems = jobItems(j);
  const invRows = (invItems.length ? invItems : [{desc:'', price: j.price||0}]).map(i=>
    `<tr><td>${escapeHtml(i.desc || 'Window cleaning — one-off job')}</td><td style="text-align:right;">${money(i.price)}</td></tr>`).join('');
  const discountPct = Math.max(0, Math.min(100, Number(j.discountPercent||0)));
  const total = jobDiscountedTotal(j);

  // Logo (its own top-level block, so the docx exporter's image branch picks it up cleanly)
  // and the company name / address / phone (separate top-level blocks, left-aligned, so they
  // fall through to the exporter's plain-paragraph handling) are kept as siblings rather than
  // nested inside one div — a div mixing an <img> with text would have its text silently
  // dropped by the exporter, which only pulls images out of an image-bearing node.
  const letterheadHtml = invoiceLetterheadHtml();

  const body = `
    ${letterheadHtml}
    <div class="rpt-round-title" style="margin-top:0;">Invoice</div>
    <table class="rpt-table inv-meta-table" style="margin-bottom:20px;"><tbody>${metaRows}</tbody></table>

    <div class="rpt-round-title">Bill to</div>
    <div class="inv-billto">
      <span class="inv-label">Customer</span>
      ${billToLines || '<div style="color:#66798A;">No customer details on file</div>'}
    </div>

    <div class="rpt-round-title">Details</div>
    <table class="rpt-table" style="margin-bottom:4px;">
      <thead><tr><th>Description</th><th style="text-align:right;">Amount</th></tr></thead>
      <tbody>
        ${invRows}
        ${discountPct ? `<tr><td style="color:#66798A; font-weight:700;">Subtotal</td><td style="text-align:right;">${money(j.price)}</td></tr>
        <tr><td style="color:#66798A; font-weight:700;">Discount (${discountPct}%)</td><td style="text-align:right;">−${money(j.price - total)}</td></tr>` : ''}
      </tbody>
    </table>
    <div class="rpt-total inv-total-box"><span>Total</span><span class="inv-total-amount">${money(total)}</span></div>
    <div style="margin-top:14px;"><span class="inv-stamp ${j.paid?'paid':'due'}">${j.paid?'✓ Paid':'Payment due'}</span></div>

    <div class="rpt-footer" style="text-align:left; border-top:none; margin-top:28px; padding-top:0;">
      Thank you for your business.${fromLine ? '<br>' + escapeHtml(fromLine) : ''}
    </div>
  `;
  // Always suppress the generic report header's company-name subtitle for invoices — the
  // letterhead block above already covers name/logo/address/phone, so showing both would
  // duplicate the company name under itself when there's no logo.
  runPrint(`Invoice — ${j.address || j.name || invoiceNumber}`, body, true, true, () => openJobForm(data.oneOffJobs.find(x=>x.id===id)), j.phone);
}

function printQuote(id){
  const q = data.quotes.find(x=>x.id===id);
  if(!q) return;
  const quoteNumber = 'QUO-' + (q.date||todayISO()).replace(/-/g,'') + '-' + q.id.slice(-4).toUpperCase();
  const company = data.settings.companyName || '';
  const companyAddress = data.settings.companyAddress || '';
  const companyPhone = data.settings.companyPhone || '';
  const yourName = data.settings.yourName || '';
  const fromLine = [yourName, company].filter(Boolean).join(' · ');

  // Same letterhead construction as printJobInvoice (see the notes there on why the
  // logo / name / address / phone are kept as separate sibling blocks for the Word export).
  const letterheadHtml = invoiceLetterheadHtml();

  // A quote deliberately has no "Status: Payment due" row, no due date and no
  // payment stamp — it must read as an estimate, not a bill.
  const metaRows = [
    ['Quote number', quoteNumber],
    ['Quote date', fmtDate(q.date || todayISO())],
    ['Document type', 'Quotation (not an invoice)']
  ].map(([label,val])=>`<tr><td style="font-weight:700; width:140px; color:#66798A;">${label}</td><td>${escapeHtml(String(val))}</td></tr>`).join('');

  const quoteForLines = [
    q.name ? escapeHtml(q.name) : '',
    q.address ? escapeHtml(q.address) : '',
    q.phone ? escapeHtml(q.phone) : '',
    q.email ? escapeHtml(q.email) : ''
  ].filter(Boolean).map(l=>`<div>${l}</div>`).join('');

  const pItems = quoteItems(q);
  const pTot = quoteTotals(pItems, q.discountPct);
  const propertyLine = propertySummaryText(q);
  const itemRows = (pItems.length ? pItems : [{desc:'', price: q.price||0}]).map(i=>
    `<tr><td>${escapeHtml(i.desc || 'Window cleaning')}</td><td style="text-align:right;">${money(i.price)}</td></tr>`).join('');
  const discountRows = pTot.pct > 0 ? `
        <tr><td style="color:#66798A; font-weight:700;">Subtotal</td><td style="text-align:right;">${money(pTot.subtotal)}</td></tr>
        <tr><td style="color:#66798A; font-weight:700;">Discount (${pTot.pct}%)</td><td style="text-align:right;">\u2212${money(pTot.discount)}</td></tr>` : '';

  const body = `
    ${letterheadHtml}
    <div class="rpt-round-title" style="margin-top:0;">Quote</div>
    <table class="rpt-table inv-meta-table" style="margin-bottom:20px;"><tbody>${metaRows}</tbody></table>

    <div class="rpt-round-title">Quote for</div>
    <div class="inv-billto">
      <span class="inv-label">Customer</span>
      ${quoteForLines || '<div style="color:#66798A;">No customer details on file</div>'}
    </div>

    <div class="rpt-round-title">Details</div>
    <table class="rpt-table" style="margin-bottom:4px;">
      <thead><tr><th>Description</th><th style="text-align:right;">Price</th></tr></thead>
      <tbody>
        ${itemRows}${discountRows}
      </tbody>
    </table>
    ${propertyLine ? `<div style="color:#66798A; font-size:12px; margin:4px 0 8px;">${escapeHtml(propertyLine)}</div>` : ''}
    <div class="rpt-total inv-total-box"><span>Quoted price</span><span class="inv-total-amount">${money(pTot.total)}</span></div>
    <div style="margin-top:14px;"><span class="inv-stamp quote">Quote \u2014 no payment due</span></div>

    <div class="rpt-footer" style="text-align:left; border-top:none; margin-top:28px; padding-top:0;">
      This is a quotation only — nothing is due for payment now. If you would like to go ahead, or have any questions, please get in touch.<br>
      Thank you for the opportunity to quote.${fromLine ? '<br>' + escapeHtml(fromLine) : ''}
    </div>
  `;
  // Sending the PDF counts as sending the quote: it's recorded in the quote's
  // History, and (the first time) starts the follow-up clock like a text would.
  const onPdfShared = () => {
    logMessage(q, 'quotePdf');
    if(!q.quoteFollowUpCount) q.quoteFollowUpCount = 1;
    saveData(); render();
  };
  runPrint(`Quote — ${q.address || q.name || quoteNumber}`, body, true, true, () => openQuoteDetail(id), q.phone, onPdfShared);
}

function printJobRecord(id){
  const j = data.oneOffJobs.find(x=>x.id===id);
  if(!j) return;
  const linkedCustomer = j.customerId ? data.customers.find(x=>x.id===j.customerId) : null;
  const infoRows = [
    ['Date', fmtDate(j.date)],
    j.name ? ['Name', escapeHtml(j.name)] : null,
    j.phone ? ['Phone', escapeHtml(j.phone)] : null,
    linkedCustomer && linkedCustomer.accountNumber ? ['Account no.', escapeHtml(linkedCustomer.accountNumber)] : null,
    ['Price', money(j.price)],
    propertySummaryText(j) ? ['Property', escapeHtml(propertySummaryText(j))] : null,
    ['Done', j.done ? 'Yes' : 'No'],
    ['Paid', j.paid ? 'Yes' : 'No']
  ].filter(Boolean).map(([label,val])=>`<tr><td style="font-weight:700; width:110px;">${label}</td><td>${val}</td></tr>`).join('');
  const photosHtml = (j.photos && j.photos.length) ? `
    <div class="rpt-round-title">Photos</div>
    <div style="display:flex; flex-wrap:wrap; gap:10px;">
      ${j.photos.map(p=>`<img src="${photoUrlCache.get(p.id) || p.dataUrl || ''}" style="width:160px; height:160px; object-fit:cover; border-radius:6px; border:1px solid #E3E9EC;">`).join('')}
    </div>
  ` : '';
  const body = `
    <table class="rpt-table" style="margin-bottom:16px;"><tbody>${infoRows}</tbody></table>
    ${j.notes ? `<div style="background:#F5F7F8; border:1px solid #E3E9EC; border-radius:8px; padding:10px 12px; font-size:13px; margin-bottom:16px;">${escapeHtml(j.notes)}</div>` : ''}
    ${photosHtml}
  `;
  runPrint(j.address || j.name || 'One-off Job', body, false, false, () => openJobForm(data.oneOffJobs.find(x=>x.id===id)));
}

function printAllJobs(){
  const jobs = (data.oneOffJobs||[]).slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  if(!jobs.length){
    runPrint('One-off Jobs', '<div class="rpt-empty-note">No one-off jobs added yet.</div>', false, false);
    return;
  }
  let total = 0;
  const rows = jobs.map(j=>{
    total += Number(j.price||0);
    const linkedCustomer = j.customerId ? data.customers.find(x=>x.id===j.customerId) : null;
    return `<tr>
      <td>${fmtDate(j.date)}</td>
      <td>${escapeHtml(j.address||'')}${(j.name||j.phone)?`<br><span style="color:#66798A">${[escapeHtml(j.name||''), j.phone?escapeHtml(j.phone):''].filter(Boolean).join(' · ')}</span>`:''}${linkedCustomer&&linkedCustomer.accountNumber?`<br><span style="color:#66798A">Acct #${escapeHtml(linkedCustomer.accountNumber)}</span>`:''}</td>
      <td style="text-align:right;">${money(j.price)}</td>
      <td class="rpt-flag ${j.done?'':'due'}">${j.done?'Done':'Not done'}</td>
      <td class="rpt-flag ${j.paid?'':'overdue'}">${j.paid?'Paid':'Unpaid'}</td>
    </tr>`;
  }).join('');
  const body = `
    <table class="rpt-table"><thead><tr><th>Date</th><th>Job</th><th style="text-align:right;">Price</th><th>Status</th><th>Payment</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rpt-total" style="border-top:2px solid #10344C; padding-top:10px; margin-top:12px; font-size:16px;">Total value: ${money(total)}</div>
  `;
  runPrint('One-off Jobs', body, false, false);
}

function printQuotes(){
  const quotes = (data.quotes||[]).slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  if(!quotes.length){
    runPrint('Quotes', '<div class="rpt-empty-note">No quotes added yet.</div>', false, false);
    return;
  }
  const statusLabel = q => q.status==='accepted' ? 'Accepted' : q.status==='declined' ? 'Declined' : q.status==='converted' ? 'Converted' : 'Pending';
  const statusClass = q => q.status==='accepted' ? '' : q.status==='declined' ? 'overdue' : q.status==='converted' ? '' : (quoteNeedsFollowUp(q, todayISO()) ? 'due' : '');
  let total = 0;
  const rows = quotes.map(q=>{
    total += Number(q.price||0);
    const followUp = quoteNeedsFollowUp(q, todayISO());
    return `<tr>
      <td>${fmtDate(q.date)}</td>
      <td>${escapeHtml(q.address||'')}${(q.name||q.phone)?`<br><span style="color:#66798A">${[escapeHtml(q.name||''), q.phone?escapeHtml(q.phone):''].filter(Boolean).join(' · ')}</span>`:''}</td>
      <td style="text-align:right;">${money(q.price)}</td>
      <td class="rpt-flag ${statusClass(q)}">${statusLabel(q)}${followUp?' — needs follow-up':''}</td>
    </tr>`;
  }).join('');
  const body = `
    <table class="rpt-table"><thead><tr><th>Date</th><th>Quote</th><th style="text-align:right;">Price</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rpt-total" style="border-top:2px solid #10344C; padding-top:10px; margin-top:12px; font-size:16px;">Total quoted value: ${money(total)}</div>
  `;
  runPrint('Quotes', body, false, false);
}

function getLastPriceIncreaseDate(c){
  const hist = (c.priceHistory||[]).slice().sort((a,b)=>a.date<b.date?1:-1);
  if(!hist.length) return null;
  let lastIncrease = hist[0].date;
  for(let i=1; i<hist.length; i++){
    if(hist[i].price > hist[i-1].price) lastIncrease = hist[i].date;
  }
  return lastIncrease;
}
// Earliest recorded clean — the closest thing this app has to "customer
// since" (there's no separate signup date field), used by the upsell report
// below to judge how long someone's actually been on the books.
function earliestCleanDate(c){
  const dates = (c.cleanHistory||[]).map(e=>e.date);
  return dates.length ? [...dates].sort()[0] : null;
}

// Price review: who is due a price rise, grouped by round, with a suggested new price.
// "About average" means within 5% below the average £-per-house for the customer's own round and property type (or above it).
// Anyone more than 5% below it is "lower than average". Lower: add 15%; about or over: add 10%; either way round UP to the next £1.
// These are the only numbers to change if the rule changes.
const PRICE_REVIEW_ABOUT = 0.95;   // at or above 95% of the average counts as "about average"
const PRICE_REVIEW_RAISE_LOWER = 0.15;
const PRICE_REVIEW_RAISE_ABOUT = 0.10;
function roundUpToPound(pounds){ return Math.ceil(Math.round(Number(pounds) * 100) / 100 - 1e-9); } // works in pence first so 20 × 1.15 is 23, not 24
// price: what the customer pays now; ownPerHouse and benchmark are £ per house (a fronts-only customer counts as half a house).
// A house cleaned every 8 weeks or less often is dirtier and takes longer, so it is suggested at 25% above the average per house (never
// less than the normal rise above, so nobody is ever suggested a price below what they would get from the normal rule).
const PRICE_REVIEW_LONG_GAP_WEEKS = 8;
const PRICE_REVIEW_LONG_GAP_ABOVE_AVERAGE = 0.25;
function priceReviewWeeks(c){ return Number(c && c.frequencyWeeks) || 4; }
function priceReviewFreqLabel(c){ return priceReviewWeeks(c) + '-weekly'; }
function priceReviewRuleLabel(sug){ return sug.longGap ? Math.round(PRICE_REVIEW_LONG_GAP_ABOVE_AVERAGE * 100) + '% above average' : Math.round(sug.rate * 100) + '% rule'; }
// weeks and weight (1, or 0.5 for fronts only) are optional; without them the long-gap rule is not applied.
function priceReviewSuggestion(price, ownPerHouse, benchmark, weeks, weight){
  price = Number(price) || 0;
  const lower = benchmark != null && benchmark > 0 && ownPerHouse < benchmark * PRICE_REVIEW_ABOUT;
  const rate = lower ? PRICE_REVIEW_RAISE_LOWER : PRICE_REVIEW_RAISE_ABOUT;
  if(price <= 0) return { lower, rate, suggested: null, rise: 0, longGap: false };
  let suggested = roundUpToPound(price * (1 + rate)), longGap = false;
  if(Number(weeks) >= PRICE_REVIEW_LONG_GAP_WEEKS && benchmark != null && benchmark > 0){
    const target = roundUpToPound(benchmark * (Number(weight) || 1) * (1 + PRICE_REVIEW_LONG_GAP_ABOVE_AVERAGE));
    if(target > suggested){ suggested = target; longGap = true; }
  }
  return { lower, rate, suggested, rise: suggested - price, longGap };
}

// ---- bringing prices in line with My rates ----
// When My rates (Marketing > Pricing) has a price for a customer, that is what they are suggested, but never more than £3 (or 15% of their
// price, if that is less; both can be changed in Price rises) more than they pay now. Anyone the cap stops short of their My rates price is flagged "Review again in 6 months": once their rise has taken effect
// they come back onto this list 6 months later (c.priceReviewDue), even though it is not yet 12 months since the last rise. Anyone already
// at or above their My rates price is suggested nothing. A customer My rates can't price (no rate for their type, no bedrooms...) keeps
// the percentage rule above.
const PRICE_REVIEW_MAX_RISE = 3;       // pounds: the usual biggest rise in one go (can be changed in Price rises)
const PRICE_REVIEW_MAX_RISE_PCT = 15;  // and no more than this % of their price, whichever is smaller (0 turns the % limit off)
const PRICE_REVIEW_RECHECK_MONTHS = 6;
function priceRiseLimits(){
  const s = (data.settings && data.settings.priceRiseLimits) || {};
  const pounds = Number(s.pounds), pct = s.pct == null || s.pct === '' ? NaN : Number(s.pct);
  return { pounds: pounds > 0 ? pounds : PRICE_REVIEW_MAX_RISE, pct: pct >= 0 ? pct : PRICE_REVIEW_MAX_RISE_PCT };
}
// The most this price may go up in one go: the pound limit, or the % limit if that is smaller, in whole 50ps and never under 50p.
function priceReviewMaxRise(price, limits){
  limits = limits || priceRiseLimits();
  let max = limits.pounds;
  if(limits.pct > 0) max = Math.min(max, Number(price) * limits.pct / 100);
  return Math.max(0.5, Math.floor(max * 2 + 1e-9) / 2);
}
function priceRiseLimitsText(limits){
  limits = limits || priceRiseLimits();
  return limits.pct > 0 ? `${money(limits.pounds)} or ${limits.pct}% of their price, whichever is smaller` : money(limits.pounds);
}
// ratePrice: what My rates would charge them (rateForCustomer). Returns null when there is nothing to go by.
function priceReviewRateSuggestion(price, ratePrice, limits){
  price = Number(price) || 0;
  if(price <= 0 || ratePrice == null) return null;
  if(ratePrice <= price) return { byRate: true, ratePrice, suggested: null, rise: 0, capped: false, review6: false, atRate: true };
  const cap = Math.round((price + priceReviewMaxRise(price, limits)) * 100) / 100, capped = ratePrice > cap;
  const suggested = capped ? cap : ratePrice;
  return { byRate: true, ratePrice, suggested, rise: Math.round((suggested - price) * 100) / 100, capped, review6: capped, atRate: false };
}
// The same day n months on (31 Aug + 6 months is 28 Feb, never a day that doesn't exist).
function addMonthsISO(iso, n){
  const d = isoToDate(iso), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return localISO(d);
}

// Who is due a price review, with each one's suggested price. Customers whose rise is already scheduled are left out.
function priceReviewCandidates(){
  const rc = rateCardGet(), haveRates = rateCardHasRates(rc);
  const listed = [];
  statCustomers().forEach(c=>{
    if(c.paused) return; // a paused customer is never in the price review, however long since their last increase
    if(c.pendingPrice) return; // already scheduled (see Price rises)
    const lastIncrease = getLastPriceIncreaseDate(c);
    let due = null;
    if(lastIncrease){
      const target = nextDueISO(c) || todayISO();
      if(daysBetween(lastIncrease, target) >= 365) due = { lastIncrease, target };
    }
    const info = priceReviewBenchmarkInfo(c);
    const bench = info ? info.avg : null;
    const ownPerHouse = Number(c.price||0) / houseWeight(c);
    const low = bench != null && bench > 0 && ownPerHouse < bench * 0.85;
    // flagged for a second look 6 months after a rise that stopped short of My rates
    const recheck = !!(c.priceReviewDue && c.priceReviewDue <= (nextDueISO(c) || todayISO()));
    if(!due && !low && !recheck) return;
    let sug = priceReviewSuggestion(c.price, ownPerHouse, bench, priceReviewWeeks(c), houseWeight(c));
    if(haveRates){
      const r = rateForCustomer(rc, c), rs = r.ok ? priceReviewRateSuggestion(c.price, r.price) : null;
      if(rs) sug = Object.assign({ lower: sug.lower, rate: sug.rate, longGap: false }, rs);
    }
    if(recheck && !due && !low && sug.suggested == null) return; // they have caught up with My rates since: nothing to review
    listed.push({ c, weeks: priceReviewWeeks(c), due, low, recheck, info, bench, ownPerHouse, sug, roundName: c.round || 'Unassigned' });
  });
  return listed;
}

// The "From my rates" cell for one customer on the price review: the rate card price, and how it compares with the suggested price
// (or, when there is no suggestion, with what they pay now). sub wraps small grey text under a figure. Returns { price, html }.
function priceReviewRateCell(rc, c, sug, sub){
  const r = rateForCustomer(rc, c);
  if(!r.ok) return { price: null, html: '–' + sub(escapeHtml(r.why)) };
  const base = sug.suggested != null ? sug.suggested : Number(c.price || 0);
  const diff = Math.round((r.price - base) * 100) / 100;
  const vs = sug.suggested != null ? 'suggested' : 'now';
  const note = diff === 0 ? `Same as ${vs}` : (diff > 0 ? `${money(diff)} above ${vs}` : `${money(-diff)} below ${vs}`);
  const miss = r.missing && r.missing.length ? sub('No price set for ' + escapeHtml(r.missing.join(', ').toLowerCase())) : '';
  return { price: r.price, html: `<b>${money(r.price)}</b>${sub(note)}${miss}` };
}

function printPriceReview(){
  // Who is on the report: 12+ months since their last price increase (counting to their next clean), and/or priced more than 15%
  // below the average for their round and property type (the same >15% as the "💷 Low" badge, so the two always agree).
  const listed = priceReviewCandidates();

  if(!listed.length){
    runPrint('Price Review Due', '<div class="rpt-empty-note">Nobody is due a price review right now.</div>', false, false, null);
    return;
  }

  const rounds = {};
  listed.forEach(x => { (rounds[x.roundName] = rounds[x.roundName] || []).push(x); });
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));
  const sub = t => `<br><span style="color:#66798A; font-size:11px;">${t}</span>`;
  let grandNow = 0, grandNew = 0, anyFallback = false;
  // My rates (Marketing > Pricing): when prices are set, each row also shows what they would give for that customer, beside the suggested price.
  const rc = rateCardGet(), showRates = rateCardHasRates(rc);
  let grandRate = 0, grandRateN = 0;
  let body = '';
  roundNames.forEach((rn, idx)=>{
    const items = rounds[rn].sort((a,b)=> (b.sug.rise - a.sug.rise) || String(a.c.address||'').localeCompare(String(b.c.address||'')));
    let nowTotal = 0, newTotal = 0, rateTotal = 0, rateN = 0;
    const rows = items.map(x=>{
      const c = x.c, sug = x.sug;
      const rate = showRates ? priceReviewRateCell(rc, c, sug, sub) : null;
      if(rate && rate.price != null){ rateTotal += rate.price; rateN++; }
      nowTotal += Number(c.price||0);
      newTotal += sug.suggested == null ? Number(c.price||0) : sug.suggested;
      const reasons = [];
      if(x.due) reasons.push(`12+ months since last increase (${fmtDate(x.due.lastIncrease)}), next clean ${fmtDate(x.due.target)}`);
      if(x.recheck) reasons.push(`6-month review: the last rise stopped short of my rates (review date ${fmtDate(c.priceReviewDue)})`);
      if(x.low) reasons.push('Priced below average');
      let avgCell = '–';
      if(x.bench != null){
        const pct = Math.round((x.ownPerHouse / x.bench - 1) * 100);
        if(x.info.scope === 'all') anyFallback = true;
        avgCell = `${money(x.bench)}${x.info.scope === 'all' ? ' †' : ''}${sub(pct === 0 ? 'Level' : (pct < 0 ? `${Math.abs(pct)}% below` : `${pct}% above`))}`;
      }
      const sugCell = sug.byRate && sug.suggested == null ? '–' + sub('Already at or above my rates')
        : sug.byRate ? `<b>${money(sug.suggested)}</b>${sub(sug.capped ? `+${money(sug.rise)} (the most in one go) · my rates ${money(sug.ratePrice)}` : `+${money(sug.rise)} · to my rates`)}${sug.review6 ? '<div style="font-size:10px; font-weight:700; color:#B45309; margin-top:2px;">⚑ Review again in 6 months</div>' : ''}`
        : sug.suggested == null ? '–'
        : `<b>${money(sug.suggested)}</b>${sub(`+${money(sug.rise)} · ${sug.longGap ? Math.round(PRICE_REVIEW_LONG_GAP_ABOVE_AVERAGE * 100) + '% above avg' : Math.round(sug.rate * 100) + '%'}`)}`;
      return `<tr>
        <td>${escapeHtml(c.address||'')}${c.name?`<br><span style="color:#66798A">${escapeHtml(c.name)}</span>`:''}${c.accountNumber?`<br><span style="color:#66798A">Acct #${escapeHtml(c.accountNumber)}</span>`:''}${sub(escapeHtml(reasons.join(' · ')))}</td>
        <td>${escapeHtml(c.propertyType || 'Not recorded')}${sub(priceReviewFreqLabel(c))}</td>
        <td style="text-align:right;">${money(c.price)}${c.frontsOnly ? sub(`Fronts only · ${money(x.ownPerHouse)} per house`) : ''}</td>
        <td style="text-align:right;">${avgCell}</td>
        <td style="text-align:right;">${sugCell}</td>${rate ? `\n        <td style="text-align:right;">${rate.html}</td>` : ''}
      </tr>`;
    }).join('');
    grandNow += nowTotal; grandNew += newTotal; grandRate += rateTotal; grandRateN += rateN;
    body += `<div class="rpt-round-title${idx>0?' rpt-page-break':''}">${escapeHtml(rn)}</div>
      <div style="font-size:12px; color:#66798A; margin:-2px 0 8px;">${items.length} customer${items.length===1?'':'s'} · now ${money(nowTotal)} per clean → ${money(newTotal)} suggested (+${money(newTotal - nowTotal)})${showRates && rateN ? ` · my rates ${money(rateTotal)} ${rateN === items.length ? '' : ' for the ' + rateN + ' with a rate'}` : ''}</div>
      <table class="rpt-table"><thead><tr><th>Customer</th><th>Property</th><th style="text-align:right;">Now</th><th style="text-align:right;">Average per house<br>(this round, this type)</th><th style="text-align:right;">Suggested</th>${showRates ? '<th style="text-align:right;">From my rates<br>(for comparison)</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>`;
  });
  body += `<div class="rpt-total" style="border-top:2px solid #10344C; padding-top:10px; margin-top:14px; font-size:15px;">All rounds: ${money(grandNow)} per clean now → ${money(grandNew)} suggested (+${money(grandNew - grandNow)})${showRates && grandRateN ? `<br><span style="font-size:12px; font-weight:600;">My rates would give ${money(grandRate)} for the ${grandRateN} customer${grandRateN === 1 ? '' : 's'} with a rate</span>` : ''}</div>
    <div style="font-size:11px; color:#66798A; margin-top:8px; line-height:1.5;">${showRates ? `Suggested prices: where my rates has a price for the customer, that is the suggestion, but never more than ${priceRiseLimitsText()} above what they pay now. If that limit stops it short of my rates it is marked ⚑ <b>Review again in ${PRICE_REVIEW_RECHECK_MONTHS} months</b>: ${PRICE_REVIEW_RECHECK_MONTHS} months after that rise takes effect they come back onto this list. Someone already at or above my rates is suggested nothing. Customers my rates can’t price (see the dash in the last column) use the percentage rule: ` : 'Suggested prices: '}priced more than ${Math.round((1 - PRICE_REVIEW_ABOUT) * 100)}% below the average for their round and property type → add ${Math.round(PRICE_REVIEW_RAISE_LOWER * 100)}%; about average or above → add ${Math.round(PRICE_REVIEW_RAISE_ABOUT * 100)}%. Each is then rounded up to the next whole pound. Averages are per house (a fronts-only customer counts as half). Houses cleaned every ${PRICE_REVIEW_LONG_GAP_WEEKS} weeks or less often are suggested at ${Math.round(PRICE_REVIEW_LONG_GAP_ABOVE_AVERAGE * 100)}% above the average (if that is higher than the rule above).${showRates ? '<br>From my rates: what your My rates prices (Marketing &gt; Pricing) would charge for that customer’s property type, bedrooms, fronts only, add-ons and how often they are cleaned. It is the full my rates price, so where the limit applies it is higher than the Suggested price, which is the one Price rises fills in. “–” means a rate could not be worked out, with the reason.' : ''}${anyFallback ? '<br>† Fewer than 4 customers of that property type in the round, so the average for that type across all rounds is used.' : ''}</div>`;
  runPrint('Price Review Due, by Round', body, false, false, null);
}

// ---- Gap to my rates ----
// How far each customer is from what My rates would charge them, grouped by size of gap, so a catch-up can be planned before anything is
// scheduled. Pure calculation (rateGapData) first so it can be tested, then the printed report.
const RATE_GAP_MAX_STEPS = 12;
// How many rises, at the current limits, it takes to get from price up to ratePrice (null if it can't be worked out).
function rateGapSteps(price, ratePrice, limits){
  let p = Number(price) || 0, n = 0;
  if(p <= 0) return null;
  while(p < ratePrice && n < RATE_GAP_MAX_STEPS){
    const s = priceReviewRateSuggestion(p, ratePrice, limits);
    if(!s || s.suggested == null || s.suggested <= p) break;
    p = s.suggested; n++;
  }
  return p >= ratePrice ? n : null;
}
// The group edges in pounds below My rates: within one rise, within two, up to £10 (or three rises if that is more), then beyond.
function rateGapEdges(limits){
  const m = (limits || priceRiseLimits()).pounds;
  return [m, 2 * m, 2 * m < 10 ? 10 : 3 * m];
}
function rateGapData(customers, rc, limits){
  limits = limits || priceRiseLimits();
  const e = rateGapEdges(limits);
  const buckets = [
    { key: 'at', label: 'At or above my rates', short: 'At/above', items: [] },
    { key: 'g1', label: `Up to ${money(e[0])} below`, short: `≤${money(e[0])}`, items: [] },
    { key: 'g2', label: `${money(e[0])} to ${money(e[1])} below`, short: `${money(e[0])}–${money(e[1])}`, items: [] },
    { key: 'g3', label: `${money(e[1])} to ${money(e[2])} below`, short: `${money(e[1])}–${money(e[2])}`, items: [] },
    { key: 'g4', label: `More than ${money(e[2])} below`, short: `>${money(e[2])}`, items: [] }
  ];
  const unpriced = [];
  (customers || []).forEach(c => {
    if(c.paused) return;
    const price = Number(c.price) || 0, round = c.round || 'Unassigned';
    if(price <= 0){ unpriced.push({ c, round, why: 'No price set' }); return; }
    const r = rateForCustomer(rc, c);
    if(!r.ok){ unpriced.push({ c, round, why: r.why }); return; }
    const gap = Math.round((r.price - price) * 100) / 100;
    const b = gap <= 0 ? 0 : gap <= e[0] ? 1 : gap <= e[1] ? 2 : gap <= e[2] ? 3 : 4;
    buckets[b].items.push({ c, round, price, rate: r.price, gap, pct: Math.round(gap / price * 100), steps: gap > 0 ? rateGapSteps(price, r.price, limits) : 0 });
  });
  buckets.forEach(b => b.items.sort((x, y) => (y.gap - x.gap) || String(x.c.address || '').localeCompare(String(y.c.address || ''), undefined, { numeric: true })));
  const all = buckets.reduce((a, b) => a.concat(b.items), []);
  const sum = f => Math.round(all.reduce((s, x) => s + f(x), 0) * 100) / 100;
  return { buckets, unpriced, limits, edges: e,
    totals: { n: all.length, now: sum(x => x.price), rate: sum(x => x.rate), below: all.filter(x => x.gap > 0).length, gapSum: sum(x => Math.max(0, x.gap)) } };
}

function printRateGap(){
  const rc = rateCardGet();
  if(!rateCardHasRates(rc)){ toast('Set your prices in My rates first (Marketing → Pricing)'); return; }
  const d = rateGapData(statCustomers(), rc);
  const sub = t => t ? `<div style="font-size:10px; color:#66798A;">${t}</div>` : '';
  const R = 'text-align:right;';
  const t0 = d.totals, pctOf = (a, b) => b ? Math.round(100 * a / b) + '%' : '–';
  const stepsText = items => {
    const s = items.map(x => x.steps).filter(x => x != null);
    if(!s.length) return '–';
    const lo = Math.min.apply(null, s), hi = Math.max.apply(null, s);
    return (lo === hi ? String(lo) : lo + '–' + hi) + (s.length < items.length ? '+' : '');
  };
  let body = `<div class="rpt-round-title" style="margin-top:0;">Gap to my rates</div>
    <div style="font-size:12px; color:#66798A; margin:-2px 0 10px; line-height:1.5;">${t0.n} customer${t0.n === 1 ? '' : 's'} compared (paused customers left out). ${t0.below} ${t0.below === 1 ? 'is' : 'are'} below my rates. Bringing ${t0.below === 1 ? 'them' : 'them'} up to my rates would add ${money(t0.gapSum)} per clean, on top of the ${money(t0.now)} that all ${t0.n} pay now (${t0.now ? '+' + Math.round(t0.gapSum / t0.now * 100) : 0}%).${d.unpriced.length ? ` ${d.unpriced.length} can’t be compared (see the end).` : ''}</div>
    <table class="rpt-table"><thead><tr><th>How far below my rates</th><th style="${R}">Customers</th><th style="${R}">Share</th><th style="${R}">Pay now<br>(per clean)</th><th style="${R}">At my rates</th><th style="${R}">Gap</th><th style="${R}">Rises to get there<br>(at the current limits)</th></tr></thead><tbody>`;
  d.buckets.forEach(b => {
    const now = Math.round(b.items.reduce((s, x) => s + x.price, 0) * 100) / 100, rate = Math.round(b.items.reduce((s, x) => s + x.rate, 0) * 100) / 100;
    body += `<tr><td><b>${escapeHtml(b.label)}</b></td><td style="${R}">${b.items.length}</td><td style="${R}">${pctOf(b.items.length, t0.n)}</td><td style="${R}">${b.items.length ? money(now) : '–'}</td><td style="${R}">${b.items.length ? money(rate) : '–'}</td><td style="${R}">${b.items.length && b.key !== 'at' ? '+' + money(Math.round((rate - now) * 100) / 100) : '–'}</td><td style="${R}">${b.key === 'at' ? '–' : stepsText(b.items)}</td></tr>`;
  });
  body += `</tbody></table>
    <div style="font-size:11px; color:#66798A; margin-top:6px; line-height:1.5;">Rises to get there: how many price rises it takes if each is the most the limit allows (${escapeHtml(priceRiseLimitsText(d.limits))}), one about every 6 months once flagged. You can change the limit in Price rises.</div>`;

  // by round
  const rounds = {};
  d.buckets.forEach((b, bi) => b.items.forEach(x => { const r = rounds[x.round] = rounds[x.round] || { c: [0, 0, 0, 0, 0], np: 0, gap: 0 }; r.c[bi]++; r.gap += Math.max(0, x.gap); }));
  d.unpriced.forEach(u => { (rounds[u.round] = rounds[u.round] || { c: [0, 0, 0, 0, 0], np: 0, gap: 0 }).np++; });
  const rn = Object.keys(rounds).sort((a, b) => a.localeCompare(b));
  body += `<div style="font-size:13px; font-weight:800; margin:16px 0 4px;">By round</div>
    <table class="rpt-table"><thead><tr><th>Round</th>${d.buckets.map(b => `<th style="${R}">${escapeHtml(b.short)}</th>`).join('')}<th style="${R}">Can’t compare</th><th style="${R}">Total</th><th style="${R}">Gap per round</th></tr></thead><tbody>${rn.map(k => {
      const r = rounds[k], tot = r.c.reduce((a, b) => a + b, 0) + r.np;
      return `<tr><td>${escapeHtml(k)}</td>${r.c.map(n => `<td style="${R}">${n || '–'}</td>`).join('')}<td style="${R}">${r.np || '–'}</td><td style="${R}"><b>${tot}</b></td><td style="${R}">${r.gap ? '+' + money(Math.round(r.gap * 100) / 100) : '–'}</td></tr>`;
    }).join('')}</tbody></table>
    <div style="font-size:11px; color:#66798A; margin-top:6px;">“Gap per round” is how much more each round would take per clean if everyone below my rates were at my rates.</div>`;

  // each group, biggest gap first (the 'at or above' group is only counted)
  let firstList = true;
  d.buckets.slice(1).forEach(b => {
    if(!b.items.length) return;
    const first = firstList; firstList = false;
    body += `<div class="rpt-round-title${first ? ' rpt-page-break' : ''}" style="margin-top:${first ? '0' : '18px'};">${escapeHtml(b.label)} · ${b.items.length}</div>`;
    if(b.key === 'g4') body += `<div style="font-size:12px; color:#66798A; margin:-2px 0 6px; line-height:1.5;">The furthest from my rates. You may want to speak to these customers yourself rather than send a notice, and to accept that a few may choose to go.</div>`;
    body += `<table class="rpt-table"><thead><tr><th>Customer</th><th>Round</th><th>Property</th><th style="${R}">Now</th><th style="${R}">My rates</th><th style="${R}">Gap</th><th style="${R}">Rises</th></tr></thead><tbody>${b.items.map(x => `<tr>
      <td>${escapeHtml(x.c.address || '')}${x.c.name ? `<br><span style="color:#66798A">${escapeHtml(x.c.name)}</span>` : ''}</td>
      <td>${escapeHtml(x.round)}</td>
      <td>${escapeHtml(x.c.propertyType || '')}${sub(escapeHtml(priceReviewFreqLabel(x.c)) + (x.c.frontsOnly ? ' · fronts only' : ''))}</td>
      <td style="${R}">${money(x.price)}</td><td style="${R}">${money(x.rate)}</td>
      <td style="${R}"><b>+${money(x.gap)}</b>${sub(x.pct + '%')}</td><td style="${R}">${x.steps == null ? '–' : x.steps}</td></tr>`).join('')}</tbody></table>`;
  });

  if(d.unpriced.length){
    const byWhy = {};
    d.unpriced.forEach(u => { (byWhy[u.why] = byWhy[u.why] || []).push(u); });
    body += `<div class="rpt-round-title rpt-page-break">Can’t be compared · ${d.unpriced.length}</div>
      <div style="font-size:12px; color:#66798A; margin:-2px 0 6px; line-height:1.5;">My rates can’t work out a price for these customers. Fill in what is missing on the customer (or add the rate in My rates) and they will show in the groups above.</div>
      ${Object.keys(byWhy).sort((a, b) => byWhy[b].length - byWhy[a].length).map(why => `<div style="font-size:13px; font-weight:800; margin:10px 0 4px;">${escapeHtml(why)} · ${byWhy[why].length}</div>
      <table class="rpt-table"><thead><tr><th>Customer</th><th>Round</th><th>Property</th><th style="${R}">Now</th></tr></thead><tbody>${byWhy[why].sort((a, b) => String(a.c.address || '').localeCompare(String(b.c.address || ''), undefined, { numeric: true })).map(u => `<tr><td>${escapeHtml(u.c.address || '')}${u.c.name ? `<br><span style="color:#66798A">${escapeHtml(u.c.name)}</span>` : ''}</td><td>${escapeHtml(u.round)}</td><td>${escapeHtml(u.c.propertyType || 'Not recorded')}${u.c.bedrooms ? sub(escapeHtml(String(u.c.bedrooms)) + ' bed') : ''}</td><td style="${R}">${Number(u.c.price) ? money(u.c.price) : '–'}</td></tr>`).join('')}</tbody></table>`).join('')}`;
  }
  runPrint('Gap to my rates', body, false, false, null);
}

// Lead sources: where customers come from. Pure calculation first (so it can be tested), then the printed report.
// log: settings.leadLog entries {at, lp, ref, utm, status, cid}; customers: data.customers; now: a timestamp.
// Counts website enquiries from the last 12 months; "became a customer" = the enquiry was turned into a customer (directly, or
// through a quote). Value is the customers' price per clean, and a yearly estimate (price x 52 / weeks between cleans).
function leadYearly(c){ return (Number(c.price) || 0) * 52 / (Number(c.frequencyWeeks) || 4); }
function leadReportData(log, customers, now){
  const since = now - 365 * 86400000;
  const byId = {}; (customers || []).forEach(c => { byId[c.id] = c; });
  const make = () => ({ n: 0, customers: 0, removed: 0, value: 0, yearly: 0 });
  const bySource = {}, byPage = {}, tot = make();
  (log || []).filter(x => (x.at || 0) >= since).forEach(x => {
    const rows = [[bySource, leadChannelKey(x) || 'direct'], [byPage, x.lp || '']];
    const cust = x.status === 'customer' ? byId[x.cid] : null;
    const add = r => {
      r.n++;
      if(x.status === 'customer'){ r.customers++; if(cust){ r.value += Number(cust.price) || 0; r.yearly += leadYearly(cust); } }
      if(x.status === 'removed') r.removed++;
    };
    rows.forEach(([map, key]) => { add(map[key] = map[key] || make()); });
    add(tot);
  });
  const list = map => Object.keys(map).map(k => Object.assign({ key: k }, map[k])).sort((a, b) => (b.customers - a.customers) || (b.n - a.n) || String(a.key).localeCompare(String(b.key)));
  // Every customer, by how they said they found you (web conversions are filled in automatically)
  const all = {};
  (customers || []).filter(c => !c.paused).forEach(c => {
    const k = c.foundVia || '';
    const r = all[k] = all[k] || { n: 0, value: 0, yearly: 0 };
    r.n++; r.value += Number(c.price) || 0; r.yearly += leadYearly(c);
  });
  const allList = Object.keys(all).map(k => Object.assign({ key: k }, all[k])).sort((a, b) => {
    if(!a.key !== !b.key) return a.key ? -1 : 1; // "Not recorded" last
    return (b.yearly - a.yearly) || (b.n - a.n);
  });
  return { bySource: list(bySource), byPage: list(byPage), total: tot, all: allList, allCount: allList.reduce((n, r) => n + r.n, 0) };
}

function printLeadSources(){
  const d = leadReportData((data.settings && data.settings.leadLog) || [], data.customers, Date.now());
  const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '–';
  const head = (first) => `<thead><tr><th>${first}</th><th style="text-align:right;">Enquiries</th><th style="text-align:right;">Became customers</th><th style="text-align:right;">Rate</th><th style="text-align:right;">Value per clean</th><th style="text-align:right;">Est. a year</th></tr></thead>`;
  const rowHtml = (label, r) => `<tr><td>${escapeHtml(label)}</td><td style="text-align:right;">${r.n}</td><td style="text-align:right;">${r.customers}</td><td style="text-align:right;">${pct(r.customers, r.n)}</td><td style="text-align:right;">${r.customers ? money(r.value) : '–'}</td><td style="text-align:right;">${r.customers ? money(Math.round(r.yearly)) : '–'}</td></tr>`;
  let body = '';
  body += `<div class="rpt-round-title">Website enquiries, last 12 months</div>`;
  if(!d.total.n){
    body += `<div class="rpt-empty-note">No website enquiries have been recorded yet. This fills in as new enquiries arrive from the website. It needs the newest website files and Round Book, and the enquiry has to have been sent through the new form.</div>`;
  } else {
    body += `<div style="font-size:12px; color:#66798A; margin:-2px 0 8px;">${d.total.n} enquir${d.total.n === 1 ? 'y' : 'ies'} · ${d.total.customers} became customer${d.total.customers === 1 ? '' : 's'} (${pct(d.total.customers, d.total.n)}) · ${money(Math.round(d.total.yearly))} a year in regular work</div>
      <div style="font-size:13px; font-weight:800; margin:10px 0 4px;">By where they came from</div>
      <table class="rpt-table">${head('Source')}<tbody>${d.bySource.map(r => rowHtml(leadLabel(r.key), r)).join('')}</tbody></table>
      <div style="font-size:13px; font-weight:800; margin:14px 0 4px;">By the page they landed on</div>
      <table class="rpt-table">${head('Page')}<tbody>${d.byPage.map(r => rowHtml(leadPageLabel(r.key), r)).join('')}</tbody></table>`;
  }
  body += `<div class="rpt-round-title rpt-page-break">All your customers, by how they found you</div>
    <div style="font-size:12px; color:#66798A; margin:-2px 0 8px;">${d.allCount} active customer${d.allCount === 1 ? '' : 's'}. Customers from the website are filled in automatically; for the rest, choose “How did they find you?” when you edit a customer.</div>
    <table class="rpt-table"><thead><tr><th>How they found you</th><th style="text-align:right;">Customers</th><th style="text-align:right;">Share</th><th style="text-align:right;">Value per clean</th><th style="text-align:right;">Est. a year</th></tr></thead><tbody>${
      d.all.map(r => `<tr><td>${escapeHtml(leadLabel(r.key))}</td><td style="text-align:right;">${r.n}</td><td style="text-align:right;">${pct(r.n, d.allCount)}</td><td style="text-align:right;">${money(r.value)}</td><td style="text-align:right;">${money(Math.round(r.yearly))}</td></tr>`).join('')}</tbody></table>
    <div style="font-size:11px; color:#66798A; margin-top:10px; line-height:1.5;">“Est. a year” is each customer's price × 52 ÷ weeks between cleans, so it counts regular work only. Put a tag on the website address wherever you list it (for example <b>?utm_source=gbp</b> on Google Business Profile, <b>?utm_source=facebook</b> on Facebook) so each source shows up separately. Google searches are recognised automatically.</div>`;
  runPrint('Lead Sources', body, false, false, null);
}

/* ---------- Price rises: schedule the suggested rises, tell customers, and see what happened ----------
   Marketing > Price rises. You tick who to raise (the same people as Reports > Price review due, with the suggested price filled in
   and editable), choose the date the new prices start, and the rises are SCHEDULED on each customer (c.pendingPrice). Nothing changes
   for the customer until that date; you send each a notice text (reuse of the normal text flow) in the meantime. On the start date the
   new price is applied by priceRisesApplyDue() (price + price history, so they drop off the 12-month list), and a record is kept in
   c.priceRises. Each batch is also remembered in settings.priceRiseBatches with who was in it and what they paid before, so
   Reports > Price rise results can show who stayed, paused or left, even for a customer who has since been removed. */
const DEFAULT_PRICE_RISE_TEMPLATE = "Hi {name}, just letting you know that from {date} the price of your clean will change from {old} to {new}. Costs like fuel, insurance and equipment have gone up, so I need to adjust my prices. Thank you for your continued custom, it's much appreciated. {yourname} {company}";
// The printable letter (one per customer, from Price rises > Scheduled). Blank lines start a new paragraph. Use {name}, {old}, {new}, {date},
// {yourname}, {company}, {held} (a sentence that says how long their price has been the same, left out if it is under a year) and {steps}
// (a sentence about the rise being in stages, only for customers whose rise stops short of My rates).
const DEFAULT_PRICE_RISE_LETTER = `I am writing to let you know about a change to the price of your window cleaning.

From {date}, the price of your clean will change from {old} to {new}.

{held}Like every business, my costs have risen. Fuel, insurance, vehicle running costs, equipment and materials have all gone up, and I now need to adjust my prices so that I can keep providing the reliable, quality service you expect. {steps}

I appreciate that nobody likes a price rise, and I have kept it as small as I reasonably can. If you would like to talk about your service, or have any questions, please do get in touch.

Thank you for your custom. It is very much appreciated.`;
const PRICE_RISE_NOTICE_DAYS = 28;
let prState = null; // {from, sel:{id:true}, price:{id:number}}

function prDateLong(iso){
  const d = iso ? isoToDate(iso) : null;
  if(!d || isNaN(d)) return iso || '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}
function priceRiseTemplate(){ return (data.settings && data.settings.priceRiseTemplate) || DEFAULT_PRICE_RISE_TEMPLATE; }
function priceRiseText(c){
  const p = c.pendingPrice || {};
  const firstName = c.name ? c.name.trim().split(' ')[0] : '';
  return priceRiseTemplate()
    .replace(/\{name\}/g, firstName || 'there')
    .replace(/\{old\}/g, money(p.oldPrice != null ? p.oldPrice : c.price))
    .replace(/\{new\}/g, money(p.price))
    .replace(/\{date\}/g, prDateLong(p.from))
    .replace(/\{yourname\}/g, (data.settings && data.settings.yourName) || '')
    .replace(/\{company\}/g, (data.settings && data.settings.companyName) || '')
    .replace(/[ \t]{2,}/g, ' ').trim();
}
function priceRiseLetterTemplate(){ return (data.settings && data.settings.priceRiseLetter) || DEFAULT_PRICE_RISE_LETTER; }
function letterDateLong(iso){ const d = isoToDate(iso); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); }
// The letter for one customer with a scheduled rise: { greeting, paragraphs: [html, ...] } (figures in bold; everything else escaped).
function priceRiseLetterParts(c){
  const p = c.pendingPrice || {}, today = todayISO();
  const firstName = c.name ? c.name.trim().split(' ')[0] : '';
  const last = getLastPriceIncreaseDate(c);
  const held = last && daysBetween(last, today) >= 365
    ? `Your price has stayed the same since ${isoToDate(last).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}, and I have held it for as long as I reasonably could. ` : '';
  const steps = p.review ? 'To keep the change manageable, I am bringing your price up in stages rather than all at once. ' : '';
  const b = s => `<b>${escapeHtml(s)}</b>`;
  const paragraphs = escapeHtml(priceRiseLetterTemplate()).split(/\n\s*\n/).map(par => par
    .replace(/\{name\}/g, escapeHtml(firstName || 'there'))
    .replace(/\{old\}/g, b(money(p.oldPrice != null ? p.oldPrice : c.price)))
    .replace(/\{new\}/g, b(money(p.price)))
    .replace(/\{date\}/g, b(letterDateLong(p.from)))
    .replace(/\{held\}/g, escapeHtml(held))
    .replace(/\{steps\}/g, escapeHtml(steps))
    .replace(/\{yourname\}/g, escapeHtml((data.settings && data.settings.yourName) || ''))
    .replace(/\{company\}/g, escapeHtml((data.settings && data.settings.companyName) || ''))
    .replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').trim().replace(/\n/g, '<br>')).filter(Boolean);
  return { greeting: firstName ? `Dear ${escapeHtml(firstName)},` : 'Dear customer,', paragraphs };
}
// Letters for these customers (ids), or for everyone with a scheduled rise, one per page, in round and address order.
function prPrintLetters(ids){
  const list = (data.customers || []).filter(c => c.pendingPrice && (!ids || ids.indexOf(c.id) !== -1))
    .sort((a, b) => String(a.round || '').localeCompare(String(b.round || '')) || String(a.address || '').localeCompare(String(b.address || ''), undefined, { numeric: true }));
  if(!list.length){ toast('No scheduled price rises to write letters for'); return; }
  const yourName = (data.settings && data.settings.yourName) || '', company = (data.settings && data.settings.companyName) || '';
  const today = letterDateLong(todayISO());
  const body = list.map((c, i) => {
    const lp = priceRiseLetterParts(c);
    const head = invoiceLetterheadHtml() || '<div class="inv-letterhead" style="height:1px;"></div>';
    const addr = [c.name ? escapeHtml(c.name) : '', ...String(c.address || '').split(/\n|,\s*/).map(s => escapeHtml(s.trim()))].filter(Boolean).join('<br>');
    return (i ? head.replace('class="inv-letterhead"', 'class="inv-letterhead rpt-page-break"') : head)
      + `<div style="text-align:right; font-size:13px; margin:0 0 18px;">${escapeHtml(today)}</div>`
      + `<div style="font-size:13px; line-height:1.5; margin:0 0 18px;">${addr}</div>`
      + `<div style="font-size:13px; margin:0 0 12px;">${lp.greeting}</div>`
      + lp.paragraphs.map(par => `<div style="font-size:13px; line-height:1.6; margin:0 0 11px;">${par}</div>`).join('')
      + `<div style="font-size:13px; line-height:1.6; margin:18px 0 0;">Yours sincerely,</div>`
      + `<div style="font-size:13px; line-height:1.6; margin:34px 0 0;">${escapeHtml(yourName)}${yourName && company ? '<br>' : ''}${escapeHtml(company)}</div>`;
  }).join('');
  runPrint(list.length === 1 ? 'Price rise letter — ' + (list[0].address || list[0].name || '') : `Price rise letters (${list.length})`, body, true, true, () => openPriceRises(), list.length === 1 ? list[0].phone : '');
}

// Turns every scheduled rise whose start date has come into the customer's actual price. Safe to run again and on any device.
function priceRisesApplyDue(){
  const today = todayISO();
  let n = 0;
  (data.customers || []).forEach(c => {
    const p = c.pendingPrice;
    if(!p || !p.from || p.from > today) return;
    const oldPrice = c.price;
    c.price = Number(p.price) || c.price;
    c.priceHistory = c.priceHistory || [];
    const last = c.priceHistory[c.priceHistory.length - 1];
    if(!last || last.date !== p.from || last.price !== c.price) c.priceHistory.push({ date: p.from, price: c.price });
    c.priceRises = c.priceRises || [];
    if(!c.priceRises.some(r => r.batch === p.batch && r.from === p.from)) c.priceRises.push({ batch: p.batch, from: p.from, oldPrice: p.oldPrice != null ? p.oldPrice : oldPrice, newPrice: c.price });
    // short of My rates: back on the price review 6 months after it starts; otherwise any earlier flag is done with
    if(p.review) c.priceReviewDue = addMonthsISO(p.from, PRICE_REVIEW_RECHECK_MONTHS); else delete c.priceReviewDue;
    delete c.pendingPrice;
    n++;
  });
  if(n){ saveData(); toast(n === 1 ? '1 scheduled price rise has taken effect' : n + ' scheduled price rises have taken effect'); }
  return n;
}

function openPriceRises(){
  const today = todayISO();
  if(!prState) prState = { from: addDaysISO(today, PRICE_RISE_NOTICE_DAYS), sel: {}, price: {} };
  if(!prState.from || prState.from < today) prState.from = addDaysISO(today, PRICE_RISE_NOTICE_DAYS);
  const cands = priceReviewCandidates();
  cands.forEach(x => { if(prState.price[x.c.id] == null) prState.price[x.c.id] = x.sug.suggested; });
  const byRound = {};
  cands.forEach(x => { (byRound[x.roundName] = byRound[x.roundName] || []).push(x); });
  const roundNames = Object.keys(byRound).sort((a, b) => a.localeCompare(b));
  const rowStyle = 'display:flex; align-items:center; gap:10px; padding:9px 10px; margin-bottom:6px; border-radius:10px; background:var(--bg);';
  const list = roundNames.map(rn => `<div class="section-label" style="margin:10px 2px 6px;">${escapeHtml(rn)}</div>` + byRound[rn].map(x => {
    const c = x.c, why = [x.due ? '12+ months' : '', x.recheck ? '6-month review' : '', x.low ? 'below average' : '', x.sug.byRate ? (x.sug.atRate ? 'at or above my rates' : (x.sug.capped ? `my rates ${money(x.sug.ratePrice)} · ⚑ review in 6 months` : 'to my rates')) : ''].filter(Boolean).join(' · ');
    return `<label style="${rowStyle} cursor:pointer;">
      <input type="checkbox" ${prState.sel[c.id] ? 'checked' : ''} onchange="prToggle('${c.id}', this.checked)" style="width:1.2rem; height:1.2rem; flex:none;">
      <span style="flex:1; min-width:0; font-size:0.8125rem;"><b>${escapeHtml(c.address || c.name || 'Customer')}</b>${c.name && c.address ? ' · ' + escapeHtml(c.name) : ''}<br><span style="color:var(--ink-muted); font-size:0.75rem;">Now ${money(c.price)} · ${x.weeks >= PRICE_REVIEW_LONG_GAP_WEEKS ? '<b>' + escapeHtml(priceReviewFreqLabel(c)) + '</b>' : escapeHtml(priceReviewFreqLabel(c))} · ${escapeHtml(why)} · ${escapeHtml(priceReviewRuleLabel(x.sug))}</span></span>
      <input type="number" value="${prState.price[c.id] == null ? '' : prState.price[c.id]}" min="0" step="0.5" oninput="prSetPrice('${c.id}', this.value)" onclick="event.stopPropagation()" aria-label="New price" style="width:4.6rem; flex:none; text-align:right; margin:0;">
    </label>`;
  }).join('')).join('');
  const sched = (data.customers || []).filter(c => c.pendingPrice).sort((a, b) => (a.pendingPrice.from || '').localeCompare(b.pendingPrice.from || '') || String(a.address || '').localeCompare(String(b.address || '')));
  const schedHtml = sched.length ? `<div class="section-label" style="margin:16px 2px 6px;">Scheduled (${sched.length})</div>
    <button class="btn-open" style="width:100%; margin:0 0 8px;" onclick="prPrintLetters()">Print letters for all ${sched.length} scheduled</button>` + sched.map(c => {
    const p = c.pendingPrice;
    const btn = 'padding:8px 12px; flex:1; width:auto; min-width:0; white-space:nowrap; margin:0;';
    return `<div style="${rowStyle} flex-direction:column; align-items:stretch; gap:8px;">
      <span style="font-size:0.8125rem;"><b>${escapeHtml(c.address || c.name || 'Customer')}</b>${c.name && c.address ? ' · ' + escapeHtml(c.name) : ''}<br><span style="color:var(--ink-muted); font-size:0.75rem;">${money(p.oldPrice != null ? p.oldPrice : c.price)} → <b>${money(p.price)}</b> from ${escapeHtml(prDateLong(p.from))} · ${p.noticeAt ? '✓ notice sent ' + escapeHtml(fmtDate(p.noticeAt)) : 'no notice sent yet'}</span></span>
      <div style="display:flex; gap:8px;">
        <button class="btn-open" style="${btn}" onclick="prSendNotice('${c.id}')" ${c.phone ? '' : 'disabled'}>${c.phone ? (p.noticeAt ? 'Resend notice' : 'Send notice') : 'No phone number'}</button>
        <button class="btn-open" style="${btn}" onclick="prCancel('${c.id}')">Cancel rise</button>
      </div>
      <button class="btn-open" style="${btn} width:100%; flex:none;" onclick="prPrintLetters(['${c.id}'])">Print letter</button>
    </div>`;
  }).join('') : '';
  const picked = cands.filter(x => prState.sel[x.c.id]).length;
  openSheet(`
    <div class="sheet-head">
      <h2 style="flex:1; min-width:0;">Price rises</h2>
      <button class="sheet-close" onclick="closeSheet()" aria-label="Close">✕</button>
    </div>
    <p style="color:var(--ink-muted); font-size:0.8125rem; line-height:1.45; margin:0 2px 10px;">Tick who to raise (the same customers as <b>Price review due</b>, with the suggested price filled in; change any of them). Their prices are <b>scheduled</b> for the start date and only change on that day. Send each a notice text before then.</p>
    <details style="margin:0 0 10px;"><summary style="font-weight:800; font-size:0.8125rem; cursor:pointer;">Biggest rise in one go: ${escapeHtml(priceRiseLimitsText())}</summary>
      <p style="color:var(--ink-muted); font-size:0.75rem; line-height:1.45; margin:6px 2px;">The suggested price follows My rates but never goes up by more than the £ amount, or this % of their price if that is less. Anyone it leaves short of My rates is flagged to be reviewed again in ${PRICE_REVIEW_RECHECK_MONTHS} months. Leave the % at 0 for no % limit.</p>
      <div style="display:flex; gap:8px; align-items:flex-end;">
        <div style="flex:1;"><label style="margin-top:0;">Most in pounds</label><input type="number" id="pr_lim_pounds" value="${priceRiseLimits().pounds}" min="0.5" step="0.5"></div>
        <div style="flex:1;"><label style="margin-top:0;">Most as a %</label><input type="number" id="pr_lim_pct" value="${priceRiseLimits().pct}" min="0" step="1"></div>
        <button class="btn-open" style="width:auto; margin:0 0 2px; padding:10px 14px;" onclick="prSaveLimits()">Save</button>
      </div>
    </details>
    ${cands.length ? `
    <label style="margin-top:0;">New prices start on</label>
    <input type="date" id="pr_from" value="${prState.from}" min="${today}" onchange="prState.from = this.value">
    <div style="display:flex; gap:8px; margin:10px 0 4px;">
      <button class="btn-open" style="padding:8px 12px; flex:1; width:auto; min-width:0; white-space:nowrap; margin:0;" onclick="prSelectAll(true)">Select all</button>
      <button class="btn-open" style="padding:8px 12px; flex:1; width:auto; min-width:0; white-space:nowrap; margin:0;" onclick="prSelectAll(false)">Clear</button>
    </div>
    ${list}
    <button class="btn-primary" id="pr_go" style="width:100%; margin-top:10px;" onclick="prSchedule()" ${picked ? '' : 'disabled'}>${picked ? `Schedule ${picked} price rise${picked === 1 ? '' : 's'}` : 'Tick customers to schedule'}</button>` : `<div style="padding:12px; border-radius:12px; background:var(--bg); font-size:0.8125rem; margin-bottom:6px;">Nobody is due a price review right now.</div>`}
    ${schedHtml}
    <details style="margin-top:16px;"><summary style="font-weight:800; font-size:0.8125rem; cursor:pointer;">Notice wording</summary>
      <p style="color:var(--ink-muted); font-size:0.75rem; margin:6px 2px;">Text message. Use {name}, {old}, {new}, {date}, {yourname} and {company}.</p>
      <textarea id="pr_tpl" rows="5">${escapeHtml(priceRiseTemplate())}</textarea>
      <button class="btn-open" style="margin-top:6px;" onclick="prSaveTemplate()">Save text wording</button>
      <p style="color:var(--ink-muted); font-size:0.75rem; margin:14px 2px 6px;">Printed letter. A blank line starts a new paragraph. As above, plus {held} (how long their price has stayed the same, left out if under a year) and {steps} (says the rise is in stages, only where it stops short of My rates).</p>
      <textarea id="pr_letter" rows="12">${escapeHtml(priceRiseLetterTemplate())}</textarea>
      <button class="btn-open" style="margin-top:6px;" onclick="prSaveLetter()">Save letter wording</button>
    </details>
    <button class="btn-open" style="width:100%; margin-top:16px;" onclick="printPriceRiseResults()">See results of past price rises</button>
  `);
}
function prToggle(id, on){ prState.sel[id] = !!on; prRefreshButton(); }
function prSetPrice(id, v){ prState.price[id] = v; }
function prSelectAll(on){ priceReviewCandidates().forEach(x => { prState.sel[x.c.id] = on; }); openPriceRises(); }
function prRefreshButton(){
  const n = priceReviewCandidates().filter(x => prState.sel[x.c.id]).length, b = document.getElementById('pr_go');
  if(!b) return;
  b.disabled = !n; b.textContent = n ? `Schedule ${n} price rise${n === 1 ? '' : 's'}` : 'Tick customers to schedule';
}
function prSaveLimits(){
  const pounds = parseFloat((document.getElementById('pr_lim_pounds') || {}).value), pct = parseFloat((document.getElementById('pr_lim_pct') || {}).value);
  if(!(pounds >= 0.5)){ toast('The most in pounds needs to be at least 50p'); return; }
  if(isNaN(pct) || pct < 0){ toast('Put 0 in the % box for no % limit'); return; }
  data.settings.priceRiseLimits = { pounds, pct };
  prState.price = {}; // suggested prices are worked out again with the new limits
  saveData(); toast('Limits saved'); openPriceRises();
}
function prSaveLetter(){
  const v = ((document.getElementById('pr_letter') || {}).value || '').trim();
  data.settings.priceRiseLetter = v && v !== DEFAULT_PRICE_RISE_LETTER ? v : '';
  saveData(); toast('Letter wording saved');
}
function prSaveTemplate(){
  const v = ((document.getElementById('pr_tpl') || {}).value || '').trim();
  data.settings.priceRiseTemplate = v && v !== DEFAULT_PRICE_RISE_TEMPLATE ? v : '';
  saveData(); toast('Text wording saved');
}
function prSchedule(){
  const from = (document.getElementById('pr_from') || {}).value || prState.from, today = todayISO();
  if(!from || from < today){ toast('Choose a start date from today onwards'); return; }
  const picked = priceReviewCandidates().filter(x => prState.sel[x.c.id]);
  // review: the new price is still short of what My rates would charge them, so they come back for a look 6 months after it starts
  const items = picked.map(x => ({ c: x.c, price: parseFloat(prState.price[x.c.id]), review: x.sug.ratePrice != null && parseFloat(prState.price[x.c.id]) < x.sug.ratePrice })).filter(i => i.price > 0 && i.price > Number(i.c.price));
  if(!items.length){ toast(picked.length ? 'The new prices need to be higher than what they pay now' : 'Tick at least one customer'); return; }
  const skipped = picked.length - items.length;
  const batch = { id: 'pr' + Date.now().toString(36), at: today, from, members: [] };
  items.forEach(i => {
    i.c.pendingPrice = { price: i.price, from, batch: batch.id, oldPrice: i.c.price };
    if(i.review) i.c.pendingPrice.review = true;
    batch.members.push({ id: i.c.id, name: i.c.name || '', address: i.c.address || '', round: i.c.round || 'Unassigned', oldPrice: i.c.price, newPrice: i.price });
  });
  data.settings.priceRiseBatches = (data.settings.priceRiseBatches || []).concat([batch]).slice(-24);
  prState.sel = {}; prState.price = {};
  saveData();
  const reviews = items.filter(i => i.review).length;
  toast(`${items.length} price rise${items.length === 1 ? '' : 's'} scheduled for ${prDateLong(from)}` + (reviews ? ` (${reviews} to review again in ${PRICE_REVIEW_RECHECK_MONTHS} months)` : '') + (skipped ? ` (${skipped} skipped: not higher than now)` : ''));
  openPriceRises();
}
function prCancel(id){
  const c = data.customers.find(x => x.id === id);
  if(!c || !c.pendingPrice) return;
  const bid = c.pendingPrice.batch;
  delete c.pendingPrice;
  const b = (data.settings.priceRiseBatches || []).find(x => x.id === bid), m = b && b.members.find(x => x.id === id);
  if(m) m.cancelled = true;
  saveData(); toast('Scheduled rise cancelled'); openPriceRises();
}
function prSendNotice(id){
  const c = data.customers.find(x => x.id === id);
  if(!c || !c.pendingPrice) return;
  if(!c.phone){ toast('No phone number for this customer'); return; }
  const text = priceRiseText(c);
  c.pendingPrice.noticeAt = todayISO();
  logMessage(c, 'priceRise', { text });
  saveData();
  setTimeout(openPriceRises, 500); // the list shows the tick when you come back from your messaging app
  sendPhoneMessage(c.phone, text);
}

// What happened to each customer in a batch. lastClean: that customer's latest clean (ISO date) or ''.
function priceRiseMemberStatus(batch, m, c, today, lastClean){
  if(!c) return 'left';
  const applied = (c.priceRises || []).some(r => r.batch === batch.id);
  if(c.pendingPrice && c.pendingPrice.batch === batch.id) return c.pendingPrice.from > today ? 'scheduled' : 'due';
  if(!applied) return 'cancelled';
  if(c.paused) return 'paused';
  if(lastClean && lastClean >= batch.from) return 'cleaned';
  const waitDays = Math.max(21, 2 * 7 * (Number(c.frequencyWeeks) || 4));
  return daysBetween(batch.from, today) > waitDays ? 'quiet' : 'waiting';
}
const PRICE_RISE_STATUS = { scheduled: 'Not started yet', due: 'Starting', cleaned: 'Cleaned at the new price', waiting: 'Not due a clean yet', quiet: 'No clean since the rise: check', paused: 'Paused', left: 'Removed', cancelled: 'Cancelled before it started' };
function priceRiseResultsData(batches, customers, today, lastCleanOf){
  const byId = {}; (customers || []).forEach(c => { byId[c.id] = c; });
  return (batches || []).filter(b => b.from <= today).map(b => {
    const members = b.members.map(m => {
      const c = byId[m.id];
      return Object.assign({}, m, { status: m.cancelled ? 'cancelled' : priceRiseMemberStatus(b, m, c, today, c ? lastCleanOf(c) : '') }); // cancelled stays cancelled, even if the customer is later removed
    });
    const of = list => members.filter(m => list.indexOf(m.status) >= 0);
    const stayed = of(['cleaned', 'waiting', 'quiet', 'due', 'scheduled']), lost = of(['left', 'paused']);
    const sum = (arr, f) => arr.reduce((n, m) => n + f(m), 0);
    return { batch: b, members, counts: { total: members.filter(m => m.status !== 'cancelled').length, stayed: stayed.length, lost: lost.length, quiet: of(['quiet']).length },
      gained: sum(stayed, m => m.newPrice - m.oldPrice), lostValue: sum(lost, m => m.oldPrice) };
  });
}
function printPriceRiseResults(){
  const today = todayISO();
  const res = priceRiseResultsData((data.settings && data.settings.priceRiseBatches) || [], data.customers, today, c => custStatus(c).lastClean || '').reverse();
  let body = '';
  if(!res.length){
    body = '<div class="rpt-empty-note">No price rises have started yet. Schedule some in Marketing &gt; Price rises; results appear here once their start date has passed.</div>';
  } else {
    res.forEach((r, idx) => {
      const k = r.counts, net = r.gained - r.lostValue;
      const rows = r.members.filter(m => m.status !== 'cancelled').sort((a, b) => (a.round.localeCompare(b.round)) || String(a.address).localeCompare(String(b.address))).map(m => {
        const bad = m.status === 'left' || m.status === 'paused' || m.status === 'quiet';
        return `<tr><td>${escapeHtml(m.address || m.name || 'Customer')}${m.name && m.address ? `<br><span style="color:#66798A">${escapeHtml(m.name)}</span>` : ''}</td><td>${escapeHtml(m.round)}</td><td style="text-align:right;">${money(m.oldPrice)} → ${money(m.newPrice)}</td><td${bad ? ' style="font-weight:800;"' : ''}>${escapeHtml(PRICE_RISE_STATUS[m.status])}</td></tr>`;
      }).join('');
      body += `<div class="rpt-round-title${idx > 0 ? ' rpt-page-break' : ''}">Price rise from ${escapeHtml(prDateLong(r.batch.from))}</div>
        <div style="font-size:12px; color:#66798A; margin:-2px 0 8px;">${k.total} customer${k.total === 1 ? '' : 's'} · ${k.stayed} staying · ${k.lost} paused or removed (${k.total ? Math.round(100 * k.lost / k.total) : 0}%)${k.quiet ? ` · ${k.quiet} with no clean since` : ''}</div>
        <div style="font-size:13px; margin:0 0 8px;">Extra from those staying: <b>+${money(r.gained)}</b> per clean. Lost with those paused or removed: <b>${money(r.lostValue)}</b> per clean. Net: <b>${net >= 0 ? '+' : '−'}${money(Math.abs(net))}</b> per clean.</div>
        <table class="rpt-table"><thead><tr><th>Customer</th><th>Round</th><th style="text-align:right;">Price</th><th>What happened</th></tr></thead><tbody>${rows}</tbody></table>`;
    });
    body += `<div style="font-size:11px; color:#66798A; margin-top:10px; line-height:1.5;">“Paused” and “Removed” are taken from the customer's record now. “No clean since the rise: check” means they have not been cleaned for more than twice their normal gap since the new price started. Per-clean figures are not yearly figures.</div>`;
  }
  runPrint('Price Rise Results', body, false, false, null);
}

// Flat, easy-to-tweak uplift figures per reason. frontsToBacks is a fraction
// of the customer's current price (a full clean scales with house size, so a
// flat figure wouldn't make sense there); the rest are one-off flat prices
// for a specific add-on job.
const UPSELL_UPLIFT = {
  frontsToBacks: 0.5,
  conservatoryRoof: 20,
  garageDoor: 10,
  gutters: 60
};
// Detects who qualifies for an upsell suggestion, and why, for the printed
// Upsell opportunities report. Paused customers are left out — no point
// suggesting an upsell to someone who's stopped the service, matching how
// other reports (e.g. property types) treat them as inactive.
function upsellOpportunitiesList(){
  const today = todayISO();
  const opportunities = [];
  statCustomers().forEach(c=>{
    if(c.paused) return;
    const firstClean = earliestCleanDate(c);
    let reason = null, uplift = 0;
    // Checked in this order, first match wins — each customer gets one
    // suggestion, not a stack of every add-on they happen to be missing.
    if(c.frontsOnly && firstClean && daysBetween(firstClean, today) >= 90){
      reason = 'Fronts-only — backs could add ~50% of price';
      uplift = Number(c.price||0) * UPSELL_UPLIFT.frontsToBacks;
    } else if(c.addOnConservatory && !/roof/i.test(c.addOnOther||'')){
      reason = 'Conservatory roof clean';
      uplift = UPSELL_UPLIFT.conservatoryRoof;
    } else if((c.propertyType === 'Detached' || c.propertyType === 'Semi-detached') && !c.addOnGarageDoor){
      reason = 'Garage door clean';
      uplift = UPSELL_UPLIFT.garageDoor;
    } else if(!c.addOnConservatory && !c.addOnExtension && !c.addOnGarageDoor && !c.addOnOther && firstClean && daysBetween(firstClean, today) >= 182){
      reason = 'Gutter/fascia upsell';
      uplift = UPSELL_UPLIFT.gutters;
    }
    if(reason) opportunities.push({ c, reason, uplift });
  });
  opportunities.sort((a,b)=> b.uplift - a.uplift);
  return opportunities;
}
function printUpsellOpportunities(){
  const opportunities = upsellOpportunitiesList();

  if(!opportunities.length){
    runPrint('Upsell Opportunities', '<div class="rpt-empty-note">No upsell opportunities spotted right now.</div>', false, false, null);
    return;
  }

  const rows = opportunities.map(({c, reason, uplift})=>`<tr>
    <td>${escapeHtml(c.address||'')}${c.name?`<br><span style="color:#66798A">${escapeHtml(c.name)}</span>`:''}${c.accountNumber?`<br><span style="color:#66798A">Acct #${escapeHtml(c.accountNumber)}</span>`:''}</td>
    <td>${escapeHtml(c.round||'Unassigned')}</td>
    <td>${escapeHtml(reason)}</td>
    <td style="text-align:right;">${money(uplift)}</td>
  </tr>`).join('');
  const totalUplift = opportunities.reduce((sum,o)=>sum+o.uplift, 0);
  const body = `
    <table class="rpt-table"><thead><tr><th>Customer</th><th>Round</th><th>Reason</th><th style="text-align:right;">Suggested uplift</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rpt-total" style="border-top:2px solid #10344C; padding-top:10px; margin-top:12px; font-size:16px;">Total potential uplift: ${money(totalUplift)}</div>

  `;
  runPrint('Upsell Opportunities', body, false, false, null);
}

function printPropertyTypesReport(){
  // Paused customers are left out, matching how round counts/values are worked
  // out everywhere else (e.g. the Rounds tab, the exported summary sheet).
  const active = statCustomers().filter(c=>!c.paused);
  if(!active.length){
    runPrint('Property Types Report', '<div class="rpt-empty-note">No customers recorded yet.</div>', false, false, null);
    return;
  }
  // "Not recorded" catches anyone with no property type set — since the field
  // is optional, silently dropping them would make counts add up to less than
  // the round/total customer count, which would be confusing on a report.
  const categories = [...PROPERTY_TYPES, 'Not recorded'];
  function breakdown(list){
    return categories.map(cat=>{
      const inCat = list.filter(c => (c.propertyType || 'Not recorded') === cat);
      const weight = inCat.reduce((sum,c)=>sum+houseWeight(c), 0);
      const total = inCat.reduce((sum,c)=>sum+Number(c.price||0),0);
      return { cat, weight, avg: weight ? total/weight : 0 };
    }).filter(row => row.weight > 0);
  }
  function tableHtml(list){
    const rows = breakdown(list);
    const totalWeight = list.reduce((sum,c)=>sum+houseWeight(c), 0);
    const totalValue = list.reduce((sum,c)=>sum+Number(c.price||0),0);
    const totalAvg = totalWeight ? totalValue/totalWeight : 0;
    const bodyRows = rows.map(r=>`<tr><td>${escapeHtml(r.cat)}</td><td style="text-align:right;">${formatHouseCount(r.weight)}</td><td style="text-align:right;">${money(r.avg)}</td></tr>`).join('');
    return `<table class="rpt-table"><thead><tr><th>Property type</th><th style="text-align:right;">Houses</th><th style="text-align:right;">Average price</th></tr></thead><tbody>${bodyRows}
      <tr style="font-weight:800;"><td>All</td><td style="text-align:right;">${formatHouseCount(totalWeight)}</td><td style="text-align:right;">${money(totalAvg)}</td></tr>
    </tbody></table>`;
  }

  const rounds = groupByRound(active);
  const roundNames = Object.keys(rounds).sort((a,b)=>a.localeCompare(b));
  const roundSections = roundNames.map(rn =>
    `<div class="rpt-round-title">${escapeHtml(rn)}</div>${tableHtml(rounds[rn])}`
  ).join('');

  const body = `
    <div class="rpt-round-title" style="margin-top:0;">All rounds — total</div>
    ${tableHtml(active)}
    ${roundSections}

  `;
  runPrint('Property Types Report', body, false, false, null);
}

// UK tax year runs 6 April to 5 April the following year — returns the ISO
// date (YYYY-MM-DD) the current tax year started, given any date within it.
function taxYearStart(dateStr){
  const d = isoToDate(dateStr);
  const y = d.getFullYear();
  const aprSixThisYear = `${y}-04-06`;
  return dateStr >= aprSixThisYear ? aprSixThisYear : `${y-1}-04-06`;
}
// Monday of the week containing this date, as an ISO date — used to group
// mileage into Monday–Sunday weeks.
function mondayOfWeek(dateStr){
  const d = isoToDate(dateStr);
  const dayIdx = (d.getDay()+6)%7; // 0 = Monday
  d.setDate(d.getDate()-dayIdx);
  return localISO(d);
}
// HMRC's standard mileage allowance: 45p/mile for the first 10,000 business
// miles in a tax year, 25p/mile after that. The 10,000-mile threshold resets
// every tax year, so this only works correctly applied per tax year, never
// as a single running total across everything ever logged.
const MILEAGE_RATE_HIGH = 0.45, MILEAGE_RATE_LOW = 0.25, MILEAGE_HIGH_RATE_MILES = 10000;
// The rates can be changed per tax year in Settings → Mileage rates, stored as
// data.settings.mileageRates = { '2026': {high, low, threshold}, ... } keyed by the
// calendar year the tax year starts in (so '2026' = 6 Apr 2026 – 5 Apr 2027).
// A tax year with nothing saved uses HMRC's standard 45p / 25p / 10,000 miles.
// Because the rate is looked up from the tax year, changing it re-prices ALL the
// mileage in that tax year — past and future — not just entries logged afterwards.
function mileageRatesForTaxYear(tyStart){
  const saved = ((data.settings && data.settings.mileageRates) || {})[String(tyStart).slice(0,4)];
  return {
    high: saved && saved.high != null ? Number(saved.high) : MILEAGE_RATE_HIGH,
    low: saved && saved.low != null ? Number(saved.low) : MILEAGE_RATE_LOW,
    threshold: saved && saved.threshold != null ? Number(saved.threshold) : MILEAGE_HIGH_RATE_MILES
  };
}
function mileageAllowanceForMiles(miles, tyStart){
  const r = mileageRatesForTaxYear(tyStart || taxYearStart(todayISO()));
  if(miles <= r.threshold) return miles * r.high;
  return r.threshold * r.high + (miles - r.threshold) * r.low;
}
function mileageRateText(r){
  const pence = v => { const p = Math.round(v*10000)/100; return (p % 1 ? p.toFixed(2).replace(/0$/,'') : p) + 'p'; };
  return `${pence(r.high)}/mile for the first ${Number(r.threshold).toLocaleString('en-GB')} miles, ${pence(r.low)}/mile after that`;
}
function printMileageReport(){
  // One row per day: the total of that day's finished trips (older days with just a start and end count as one trip)
  const entries = (data.mileageLog||[])
    .map(e=>{
      const trips = mileageTrips(e).filter(t=>t.start!=null && t.end!=null && Number(t.end)>=Number(t.start));
      return {date:e.date, miles: trips.reduce((n,t)=>n+(Number(t.end)-Number(t.start)),0), trips};
    })
    .filter(d=>d.trips.length)
    .sort((a,b)=>a.date.localeCompare(b.date));
  // The round(s) worked each day, taken from the cleans logged on that date (a customer's
  // cleanHistory entry on that day counts as working their round). Days with only one-off
  // jobs show those instead; days with nothing recorded show a dash.
  const roundsByDate = {};
  data.customers.forEach(c=>{
    (c.cleanHistory||[]).forEach(h=>{
      if(!h || !h.date) return;
      (roundsByDate[h.date] = roundsByDate[h.date] || new Set()).add(c.round || 'Unassigned');
    });
  });
  (data.oneOffJobs||[]).forEach(j=>{
    if(j.done && j.date) (roundsByDate[j.date] = roundsByDate[j.date] || new Set()).add('One-off jobs');
  });
  const roundWorkedText = date => roundsByDate[date] ? Array.from(roundsByDate[date]).sort((a,b)=>a.localeCompare(b)).join(', ') : '—';
  if(!entries.length){
    runPrint('Mileage Report', '<div class="rpt-empty-note">No mileage logged yet — use the mileage tile on the Today tab to start.</div>', false, false, null);
    return;
  }
  const today = todayISO();
  const tyStart = taxYearStart(today);
  const tyEnd = (()=>{ const d = isoToDate(tyStart); d.setFullYear(d.getFullYear()+1); d.setDate(d.getDate()-1); return localISO(d); })();
  const tyMiles = entries.filter(e=>e.date >= tyStart).reduce((s,e)=>s+e.miles,0);

  // Every tax year that has any logged mileage, oldest first for the table —
  // each year's 10,000-mile threshold is worked out independently.
  const tyTotals = {};
  entries.forEach(e=>{ const ty = taxYearStart(e.date); tyTotals[ty] = (tyTotals[ty]||0) + e.miles; });
  const tyAllowanceRows = Object.keys(tyTotals).sort((a,b)=>b.localeCompare(a)).map(ty=>{
    const miles = tyTotals[ty];
    const end = isoToDate(ty); end.setFullYear(end.getFullYear()+1); end.setDate(end.getDate()-1);
    const label = `6 Apr ${ty.slice(0,4)} – ${fmtDate(localISO(end))}`;
    return `<tr><td>${label}</td><td style="text-align:right;">${miles.toFixed(1)}</td><td style="text-align:right;">${money(mileageAllowanceForMiles(miles, ty))}</td></tr>`;
  }).join('');

  const monthTotals = {};
  entries.forEach(e=>{ const mk = e.date.slice(0,7); monthTotals[mk] = (monthTotals[mk]||0) + e.miles; });
  const monthRows = Object.keys(monthTotals).sort((a,b)=>b.localeCompare(a)).map(mk=>{
    const label = new Date(mk+'-01T00:00:00').toLocaleDateString('en-GB', {month:'long', year:'numeric'});
    return `<tr><td>${label}</td><td style="text-align:right;">${monthTotals[mk].toFixed(1)}</td></tr>`;
  }).join('');

  const weekTotals = {};
  entries.forEach(e=>{ const wk = mondayOfWeek(e.date); weekTotals[wk] = (weekTotals[wk]||0) + e.miles; });
  const weekRows = Object.keys(weekTotals).sort((a,b)=>b.localeCompare(a)).map(wk=>{
    const end = isoToDate(wk); end.setDate(end.getDate()+6);
    return `<tr><td>${fmtDate(wk)} – ${fmtDate(localISO(end))}</td><td style="text-align:right;">${weekTotals[wk].toFixed(1)}</td></tr>`;
  }).join('');

  // A day with more than one trip, or with trip descriptions, lists each trip under the day's total
  const dailyRows = entries.slice().reverse().map(e=>{
    const detail = e.trips.length > 1 || e.trips.some(t=>t.desc);
    const main = `<tr${detail ? ' style="font-weight:700;"' : ''}><td>${fmtDate(e.date)}</td><td>${escapeHtml(roundWorkedText(e.date))}</td><td style="text-align:right;">${e.miles.toFixed(1)}</td></tr>`;
    const subs = detail ? e.trips.map((t,i)=>`<tr><td></td><td style="color:#66798A; font-size:11px;">↳ ${escapeHtml(t.desc || 'Trip ' + (i+1))} (${escapeHtml(String(t.start))} → ${escapeHtml(String(t.end))})</td><td style="text-align:right; color:#66798A; font-size:11px;">${(Number(t.end)-Number(t.start)).toFixed(1)}</td></tr>`).join('') : '';
    return main + subs;
  }).join('');

  const body = `
    <div class="rpt-round-title" style="margin-top:0;">Tax year to date (6 Apr ${tyStart.slice(0,4)} – ${fmtDate(tyEnd)})</div>
    <table class="rpt-table"><tbody>
      <tr style="font-weight:800;"><td>Total miles</td><td style="text-align:right;">${tyMiles.toFixed(1)}</td></tr>
      <tr><td>Mileage allowance</td><td style="text-align:right;">${money(mileageAllowanceForMiles(tyMiles, tyStart))}</td></tr>
    </tbody></table>

    <div class="rpt-round-title">Mileage allowance by tax year</div>
    <table class="rpt-table"><thead><tr><th>Tax year</th><th style="text-align:right;">Miles</th><th style="text-align:right;">Allowance</th></tr></thead><tbody>${tyAllowanceRows}</tbody></table>
    <p style="font-size:11px; color:#66798A; margin-top:8px;">Rates used:${Object.keys(tyTotals).sort((a,b)=>b.localeCompare(a)).map(ty=>`<br>${ty.slice(0,4)}/${String(Number(ty.slice(0,4))+1).slice(2)}: ${mileageRateText(mileageRatesForTaxYear(ty))}`).join('')}</p>

    <div class="rpt-round-title">Monthly totals</div>
    <table class="rpt-table"><thead><tr><th>Month</th><th style="text-align:right;">Miles</th></tr></thead><tbody>${monthRows}</tbody></table>

    <div class="rpt-round-title">Weekly totals</div>
    <table class="rpt-table"><thead><tr><th>Week (Mon–Sun)</th><th style="text-align:right;">Miles</th></tr></thead><tbody>${weekRows}</tbody></table>

    <div class="rpt-round-title">Daily mileage</div>
    <table class="rpt-table"><thead><tr><th>Date</th><th>Round worked</th><th style="text-align:right;">Miles</th></tr></thead><tbody>${dailyRows}</tbody></table>
    <p style="font-size:11px; color:#66798A; margin-top:8px;">Days with more than one trip, or with trip descriptions, list each trip under the day's total.</p>
  `;
  runPrint('Mileage Report', body, false, false, null);
}

function printEarnings(){
  const payments = [];
  data.customers.forEach(c=>{
    (c.paymentHistory||[]).forEach(p=>{
      payments.push({date: p.date, amount: Number(p.amount||0)});
    });
  });
  (data.oneOffJobs||[]).forEach(j=>{
    if(j.paid){
      payments.push({date: j.paidDate || j.date, amount: Number(j.price||0)});
    }
  });

  if(!payments.length){
    runPrint('Earnings Report', '<div class="rpt-empty-note">No payments recorded yet.</div>', false, false, null);
    return;
  }

  const now = new Date();
  const weekAgo = new Date(now); weekAgo.setDate(weekAgo.getDate()-7);
  const monthAgo = new Date(now); monthAgo.setMonth(monthAgo.getMonth()-1);
  const yearAgo = new Date(now); yearAgo.setFullYear(yearAgo.getFullYear()-1);
  const sumSince = (from) => payments.filter(p=>isoToDate(p.date) >= from).reduce((s,p)=>s+p.amount,0);
  const allTime = payments.reduce((s,p)=>s+p.amount,0);

  const byMonth = {};
  payments.forEach(p=>{
    const key = (p.date||'').slice(0,7);
    if(!key) return;
    byMonth[key] = (byMonth[key]||0) + p.amount;
  });
  const monthKeys = Object.keys(byMonth).sort().reverse().slice(0,12);

  const body = `
    <table class="rpt-table" style="margin-bottom:20px;">
      <tbody>
        <tr><td>Last 7 days</td><td style="text-align:right; font-weight:800;">${money(sumSince(weekAgo))}</td></tr>
        <tr><td>Last 30 days</td><td style="text-align:right; font-weight:800;">${money(sumSince(monthAgo))}</td></tr>
        <tr><td>Last 12 months</td><td style="text-align:right; font-weight:800;">${money(sumSince(yearAgo))}</td></tr>
        <tr><td>All time</td><td style="text-align:right; font-weight:800;">${money(allTime)}</td></tr>
      </tbody>
    </table>
    <div class="rpt-round-title" style="margin-top:0;">By month</div>
    <table class="rpt-table">
      <thead><tr><th>Month</th><th style="text-align:right;">Total</th></tr></thead>
      <tbody>
        ${monthKeys.map(k=>{
          const d = new Date(k+'-01T00:00:00');
          const label = d.toLocaleDateString('en-GB',{month:'long', year:'numeric'});
          return `<tr><td>${label}</td><td style="text-align:right;">${money(byMonth[k])}</td></tr>`;
        }).join('')}
      </tbody>
    </table>
  `;
  runPrint('Earnings Report', body, false, false, null);
}

function printDailyWork(){
  const dailyTotals = {};
  function addToDay(dateISO, amount){
    if(!dateISO) return;
    if(!dailyTotals[dateISO]) dailyTotals[dateISO] = { total: 0, count: 0 };
    dailyTotals[dateISO].total += Number(amount || 0);
    dailyTotals[dateISO].count += 1;
  }

  data.customers.forEach(c=>{
    (c.cleanHistory||[]).forEach(e=> addToDay(e.date, e.amount));
  });
  (data.oneOffJobs||[]).forEach(j=>{
    if(j.done) addToDay(j.date, j.price);
  });

  const today = new Date();
  const rows = [];
  let grandTotal = 0;
  let grandCount = 0;
  for(let i=29; i>=0; i--){
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const iso = localISO(d);
    const info = dailyTotals[iso] || { total: 0, count: 0 };
    grandTotal += info.total;
    grandCount += info.count;
    rows.push(`<tr>
      <td>${fmtDate(iso)}</td>
      <td>${info.count || ''}</td>
      <td style="text-align:right; ${info.total ? 'font-weight:700;' : 'color:#66798A;'}">${info.total ? money(info.total) : '—'}</td>
    </tr>`);
  }

  const body = `
    <table class="rpt-table">
      <thead><tr><th>Date</th><th>Cleans / jobs</th><th style="text-align:right;">Value</th></tr></thead>
      <tbody>${rows.join('')}</tbody>
    </table>
    <div class="rpt-total" style="border-top:2px solid #10344C; padding-top:10px; margin-top:16px; font-size:16px;">
      30-day total: ${money(grandTotal)} across ${grandCount} clean${grandCount===1?'':'s'}/job${grandCount===1?'':'s'}
    </div>
  `;
  runPrint('Daily Work Done — Last 30 Days', body, false, false, null);
}

function printSchedule(){
  const today = new Date();
  today.setHours(0,0,0,0);
  const rangeEnd = new Date(today);
  rangeEnd.setDate(rangeEnd.getDate() + 30);

  // Find the Monday on/before today so the calendar always shows full weeks
  const dow = today.getDay(); // 0=Sun..6=Sat
  const diffToMonday = (dow === 0) ? 6 : dow - 1;
  const gridStart = new Date(today);
  gridStart.setDate(gridStart.getDate() - diffToMonday);

  // Rounds that actually span more than one visit day get a "(Day N)" suffix on their chip,
  // so a round split across several days shows up correctly on each of those days rather
  // than as one ambiguous chip. Single-day rounds are shown exactly as before.
  const roundsAll = groupByRound(statCustomers());
  const multiDayRounds = new Set(Object.keys(roundsAll).filter(rn => roundDaysUsed(roundsAll[rn]).length > 1));

  // Which rounds have a customer next due on each date, within the next 30 days
  const dueByDate = {};
  statCustomers().forEach(c=>{
    if(c.paused) return;
    const next = nextDueISO(c);
    if(!next) return;
    if(!dueByDate[next]) dueByDate[next] = new Set();
    const rn = c.round || 'Unassigned';
    dueByDate[next].add(multiDayRounds.has(rn) ? `${rn} (Day ${c.visitDay||1})` : rn);
  });

  // One-off jobs scheduled on each date, within the next 30 days
  const jobsByDate = {};
  (data.oneOffJobs||[]).forEach(j=>{
    if(j.done || !j.date) return;
    if(!jobsByDate[j.date]) jobsByDate[j.date] = [];
    jobsByDate[j.date].push(j);
  });

  // Notes left on days in the Schedule tab (settings.dayNotes). Short ones print in the day's box; a long one is cut
  // short there and given in full under the calendar, so nothing is lost or makes a box balloon.
  const dayNotes = (data.settings && data.settings.dayNotes) || {};
  const NOTE_IN_CELL = 60;
  const longNotes = [];
  let bodyRows = '';
  for(let w=0; w<5; w++){
    bodyRows += '<tr>';
    for(let d=0; d<7; d++){
      const cellDate = new Date(gridStart);
      cellDate.setDate(cellDate.getDate() + w*7 + d);
      const iso = localISO(cellDate);
      const outside = cellDate < today || cellDate > rangeEnd;
      const roundsDue = dueByDate[iso] ? Array.from(dueByDate[iso]).sort((a,b)=>a.localeCompare(b)) : [];
      const jobsDue = jobsByDate[iso] || [];
      const dayNum = cellDate.getDate();
      const monthLabel = (dayNum === 1) ? cellDate.toLocaleDateString('en-GB',{month:'short'}) + ' ' : '';
      const note = dayNotes[iso] || '';
      if(note.length > NOTE_IN_CELL) longNotes.push({ iso, note });
      bodyRows += `<td class="${outside?'outside':''}">
        <div class="daynum">${monthLabel}${dayNum}</div>
        ${note ? `<div class="day-note">📝 ${escapeHtml(note.length > NOTE_IN_CELL ? note.slice(0, NOTE_IN_CELL - 1).trimEnd() + '…' : note)}</div>` : ''}
        ${roundsDue.map(rn=>`<span class="round-chip">${escapeHtml(rn)}</span>`).join('')}
        ${jobsDue.map(j=>`<span class="round-chip job-chip">🔧 ${escapeHtml(j.address||j.name||'Job')}</span>`).join('')}
      </td>`;
    }
    bodyRows += '</tr>';
  }

  const body = `
    <table class="rpt-calendar">
      <thead><tr><th>Mon</th><th>Tue</th><th>Wed</th><th>Thu</th><th>Fri</th><th>Sat</th><th>Sun</th></tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
    ${longNotes.length ? `<div class="rpt-notes"><b>Notes in full</b>${longNotes.map(n => `<div>📝 <b>${escapeHtml(fmtDate(n.iso))}</b> — ${escapeHtml(n.note)}</div>`).join('')}</div>` : ''}
  `;
  runPrint('Monthly Schedule', body, false, false, null);
}

