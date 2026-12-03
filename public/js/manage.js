// PAGE 3 - My reports. Owner: Member 3.
(async () => {
  const { $, esc, api, toast, init, gate, statusClass } = CF;
  const user = await init(); if (!gate(user)) return;
  const rows = $('#rows');

  const row = i => `<tr><td>${i.ImageTag ? `<img class="thumb" src="/api/items/${i.ItemID}/image?v=${encodeURIComponent(i.ImageTag)}" alt="">` : ''}<b>${i.ImageTag ? '' : esc(i.Emoji) + ' '}${esc(i.Title)}</b><br><span class="muted">${esc(i.Category)}</span></td><td>${esc(i.Type)}</td><td>${esc(i.Location)}</td>
    <td>${i.Approval === 'Approved' ? `<span class="status ${statusClass(i)}">${esc(i.Status)}</span>` : `<span class="status ${i.Approval.toLowerCase()}">${i.Approval === 'Pending' ? 'Awaiting approval' : 'Rejected'}</span>`}</td>
    <td><div class="row-actions"><button class="btn secondary small" data-action="edit" data-id="${i.ItemID}">Edit</button>
    ${i.Status === 'Open' && i.Approval === 'Approved' ? `<button class="btn small" data-action="returned" data-id="${i.ItemID}">Returned</button>` : ''}
    <button class="btn danger small" data-action="delete" data-id="${i.ItemID}">Delete</button></div></td></tr>`;

  // ---- Search and filters (applied in the browser to the list that was loaded; they survive Edit / Returned / Delete) ----
  let all = [], searchTimer;
  const statusOf = i => i.Approval !== 'Approved' ? i.Approval : i.Status;           // what the Status column shows: Open, Returned, Pending or Rejected
  function render() {
    const text = $('#mySearch').value.trim().toLowerCase(), type = $('#myType').value, cat = $('#myCategory').value, status = $('#myStatus').value;
    $('#myClear').hidden = !(text || type !== 'All' || cat !== 'All' || status !== 'All');
    const list = all.filter(i => (!text || [i.Title, i.Description, i.Location, i.Category, i.Type].some(v => String(v).toLowerCase().includes(text)))
      && (type === 'All' || i.Type === type) && (cat === 'All' || i.Category === cat) && (status === 'All' || statusOf(i) === status));
    $('#myCount').textContent = all.length ? `Showing ${list.length} of ${all.length} report${all.length === 1 ? '' : 's'}` : '';
    rows.innerHTML = list.length ? list.map(row).join('')
      : `<tr><td colspan="5" class="empty">${all.length ? 'No reports match your search or filters. Try changing or clearing them.' : 'You have not posted any reports yet.'}</td></tr>`;
  }
  $('#mySearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(render, 150); });
  for (const id of ['#myType', '#myCategory', '#myStatus']) $(id).addEventListener('change', render);
  $('#myClear').addEventListener('click', () => { $('#mySearch').value = ''; $('#myType').value = $('#myCategory').value = $('#myStatus').value = 'All'; render(); });

  async function load() {
    try {
      const [items, msgs] = await Promise.all([api('/api/my/items'), api('/api/my/messages')]);
      all = items;
      $('#stTotal').textContent = items.length;
      $('#stOpen').textContent = items.filter(i => i.Status === 'Open').length;
      $('#stReturned').textContent = items.filter(i => i.Status === 'Returned').length;
      render();
      $('#messages').innerHTML = msgs.length
        ? msgs.map(m => `<div class="msg-item"><b>${esc(m.SenderName)}</b> <span class="muted">(${esc(m.SenderEmail)}) about “${esc(m.Title)}” · ${esc(m.DateSent.slice(0, 10))}</span><p>${esc(m.Body)}</p></div>`).join('')
        : '<p class="muted">No messages yet. When someone contacts you about an item, it will appear here.</p>';
    } catch (e) { toast(e.message); }
  }

  rows.addEventListener('click', async e => {
    const b = e.target.closest('[data-action]'); if (!b) return;
    const { action, id } = b.dataset;
    try {
      if (action === 'edit') { location.href = 'report.html?edit=' + id; return; }
      if (action === 'returned') { await api(`/api/my/items/${id}/returned`, 'POST'); toast('Item marked as returned.'); }
      if (action === 'delete') { if (!confirm('Delete this report? This cannot be undone.')) return; await api(`/api/my/items/${id}`, 'DELETE'); toast('Report deleted.'); }
      load();
    } catch (err) { toast(err.message); }
  });
  load();
})();
