// PAGE 1 - Browse items. Owner: Member 1.
(async () => {
  const { $, esc, api, toast, flash, init, statusClass } = CF;
  const user = await init();
  $('#heroArt').insertAdjacentHTML('afterbegin', campusIllustration());

  // ---- Download as PDF (signed-in members): choose a month and which items, then save the file ----
  if (user) {
    $('#pdfPanel').hidden = false;
    const pdfQuery = () => new URLSearchParams({ month: $('#pdfMonth').value, filter: $('#pdfFilter').value });
    const pdfCount = async () => {
      try { const r = await api('/api/export/count?' + pdfQuery()); $('#pdfCount').textContent = r.count ? `${r.count} item${r.count === 1 ? '' : 's'} will be included.` : 'No items match these choices.'; $('#pdfBtn').disabled = !r.count; }
      catch { $('#pdfCount').textContent = ''; }
    };
    api('/api/export/months').then(r => { $('#pdfMonth').insertAdjacentHTML('beforeend', r.months.map(m => `<option value="${esc(m.value)}">${esc(m.label)}</option>`).join('')); }).catch(() => {});
    $('#pdfMonth').addEventListener('change', pdfCount); $('#pdfFilter').addEventListener('change', pdfCount); pdfCount();
    $('#pdfBtn').addEventListener('click', async () => {
      const btn = $('#pdfBtn'); btn.disabled = true; btn.textContent = 'Preparing PDF…';
      try {
        const res = await fetch('/api/export/items.pdf?' + pdfQuery(), { credentials: 'same-origin' });
        if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(b.error || 'Could not create the PDF.'); }
        const blob = await res.blob(), m = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = m ? m[1] : 'campusfind-items.pdf';
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        toast('PDF downloaded.');
      } catch (err) { toast(err.message); }
      btn.textContent = '⬇ Download as PDF'; btn.disabled = false;
    });
  }
  const grid = $('#items'); let contactId = null, timer, page = 1;

  const visual = i => i.ImageTag ? `<img src="/api/items/${i.ItemID}/image?v=${encodeURIComponent(i.ImageTag)}" alt="Photo of ${esc(i.Title)}" loading="lazy">` : esc(i.Emoji);
  const card = i => `<article class="item-card"><div class="item-visual">${visual(i)}<span>${esc(i.Type)}</span></div><div class="item-body">
    <h3>${esc(i.Title)}</h3><p>${esc(i.Description)}</p><div class="meta">⌖ ${esc(i.Location)} · ${esc(i.DateReported)}</div>
    <div class="meta">${esc(i.Category)} · <span class="status ${statusClass(i)}">${esc(i.Status)}</span></div>
    ${i.Status === 'Open' ? `<div class="actions"><button class="btn secondary small" data-contact="${i.ItemID}" data-title="${esc(i.Title)}">${i.Type === 'Found' ? 'Ask about item' : 'I found this'}</button></div>` : ''}</div></article>`;

  async function loadStats() {
    try { const s = await api('/api/stats'); $('#stOpen').textContent = s.open; $('#stFound').textContent = s.found; $('#stReturned').textContent = s.returned; } catch { /* leave dashes */ }
  }
  async function loadItems(append = false) {                       // 12 reports at a time; "Load more" adds the next page
    try {
      const search = $('#search').value.trim(), filter = $('#filter').value, category = $('#category').value;
      $('#clearFilters').hidden = !(search || filter !== 'All' || category !== 'All');
      if (search.length > 60) { $('#filterMsg').textContent = 'Search is limited to 60 characters.'; return; }      // checked here first, and again on the server
      $('#filterMsg').textContent = '';
      page = append ? page + 1 : 1;
      const q = new URLSearchParams({ search, filter, category, page, pageSize: 12 });
      const r = await api('/api/items?' + q);
      if (append) grid.insertAdjacentHTML('beforeend', r.items.map(card).join(''));
      else grid.innerHTML = r.items.length ? r.items.map(card).join('') : '<div class="empty">No items match your search or filters. Try another keyword, clear the filters or report a new item.</div>';
      $('#loadMore').hidden = r.page >= r.pages;
      $('#count').textContent = r.total ? `Showing ${Math.min(r.page * 12, r.total)} of ${r.total} reports` : '';
    } catch (err) {
      if (err.status === 400) $('#filterMsg').textContent = err.message;                    // e.g. an unknown category
      else grid.innerHTML = '<div class="empty">Could not load items. Please refresh the page.</div>';
    }
  }
  $('#clearFilters').addEventListener('click', () => { $('#search').value = ''; $('#filter').value = 'All'; $('#category').value = 'All'; loadItems(); });
  $('#category').addEventListener('change', () => loadItems());
  $('#loadMore').addEventListener('click', () => loadItems(true));

  $('#search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => loadItems(), 250); });
  $('#filter').addEventListener('change', () => loadItems());       // (a bare loadItems would receive the click event and append instead of replace)
  $('#focusSearch').addEventListener('click', () => $('#search').focus());

  grid.addEventListener('click', e => {
    const b = e.target.closest('[data-contact]'); if (!b) return;
    if (!user) { flash('Sign in to contact the reporter.'); location.href = 'login.html?next=browse.html'; return; }
    contactId = b.dataset.contact; $('#dialogTitle').textContent = b.dataset.title;
    $('#contactMsg').value = ''; $('#contactError').textContent = ''; $('#contactDialog').showModal();
  });
  $('#cancelContact').addEventListener('click', () => $('#contactDialog').close());
  $('#contactForm').addEventListener('submit', async e => {
    e.preventDefault();
    try { await api(`/api/items/${contactId}/contact`, 'POST', { message: $('#contactMsg').value.trim() }); $('#contactDialog').close(); toast('Message sent to the reporter.'); }
    catch (err) { $('#contactError').textContent = err.message; }
  });

  loadStats(); loadItems();
})();
