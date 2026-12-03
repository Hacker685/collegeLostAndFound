// ADMIN page - approve / reject accounts and reports, delete reports, reset passwords, audit log.
(async () => {
  const { $, esc, api, toast, init, gate } = CF;
  const user = await init(); if (!gate(user)) return;
  if (user.role !== 'admin') { $('#content').innerHTML = '<div class="panel gate"><h2>Admins only</h2><p class="muted">You do not have access to this page.</p><a class="btn" href="browse.html">Back to browse</a></div>'; return; }

  const badge = s => `<span class="status ${s.toLowerCase()}">${esc(s)}</span>`;
  const btn = (cls, kind, action, id, label, name = '') => `<button class="btn ${cls} small" data-kind="${kind}" data-action="${action}" data-id="${id}" data-name="${esc(name)}">${label}</button>`;
  const buttons = (kind, id, s, name) => `<div class="row-actions">${s !== 'Approved' ? btn('', kind, 'approve', id, 'Approve') : ''}${s !== 'Rejected' ? btn('danger', kind, 'reject', id, 'Reject') : ''}` +
    `${kind === 'users' && s === 'Approved' ? btn('secondary', kind, 'reset', id, 'Reset password', name) : ''}${kind === 'items' ? btn('danger', kind, 'delete', id, 'Delete', name) : ''}</div>`;

  const userRow = u => `<tr><td><b>${esc(u.FullName)}</b></td><td>${esc(u.Email)}</td><td>${esc(u.DateRegistered)}</td><td>${badge(u.Approval)}</td><td>${buttons('users', u.UserID, u.Approval, u.FullName)}</td></tr>`;
  const itemRow = i => `<tr><td>${i.ImageTag ? `<img class="thumb" src="/api/items/${i.ItemID}/image?v=${encodeURIComponent(i.ImageTag)}" alt="">` : ''}<b>${i.ImageTag ? '' : esc(i.Emoji) + ' '}${esc(i.Title)}</b><br><span class="muted">${esc(i.Type)} · ${esc(i.Category)}</span></td>
    <td class="desc">${esc(i.Description)}<br><span class="muted">⌖ ${esc(i.Location)} · ${esc(i.DateReported)}</span></td>
    <td>${esc(i.Owner)}<br><span class="muted">${esc(i.OwnerEmail)}</span></td><td>${badge(i.Approval)}</td><td>${buttons('items', i.ItemID, i.Approval, i.Title)}</td></tr>`;
  const LABELS = { approve_account: 'approved account', reject_account: 'rejected account', approve_report: 'approved report', reject_report: 'rejected report', delete_report: 'deleted report', reset_password: 'reset password for' };
  const logRow = l => `<div class="log-item"><b>${esc(l.AdminName)}</b> ${esc(LABELS[l.Action] || l.Action)} <b>${esc(l.Detail)}</b> <span class="muted">· ${esc(l.DateLogged.replace('T', ' ').slice(0, 16))}</span></div>`;

  async function load() {
    try {
      const [s, users, items, log] = await Promise.all([api('/api/admin/summary'), api('/api/admin/users?status=' + $('#userFilter').value),
        api('/api/admin/items?status=' + $('#itemFilter').value), api('/api/admin/audit')]);
      $('#stUsers').textContent = s.pendingUsers; $('#stItems').textContent = s.pendingItems; $('#stMembers').textContent = s.totalUsers;
      $('#userRows').innerHTML = users.length ? users.map(userRow).join('') : '<tr><td colspan="5" class="empty">Nothing here.</td></tr>';
      $('#itemRows').innerHTML = items.length ? items.map(itemRow).join('') : '<tr><td colspan="5" class="empty">Nothing here.</td></tr>';
      $('#audit').innerHTML = log.length ? log.map(logRow).join('') : '<p class="muted">No admin actions yet.</p>';
    } catch (e) { toast(e.message); }
  }
  $('#userFilter').addEventListener('change', load); $('#itemFilter').addEventListener('change', load);
  $('#content').addEventListener('click', async e => {
    const b = e.target.closest('[data-action]'); if (!b) return;
    const { kind, action, id, name } = b.dataset;
    try {
      if (action === 'delete') { if (!confirm(`Delete the report "${name}" permanently?`)) return; await api(`/api/admin/items/${id}`, 'DELETE'); toast('Report deleted.'); }
      else if (action === 'reset') {
        if (!confirm(`Reset the password for ${name}? They will be signed out everywhere.`)) return;
        const r = await api(`/api/admin/users/${id}/reset-password`, 'POST');
        $('#tempBox').innerHTML = `Temporary password for <b>${esc(name)}</b>: <code>${esc(r.tempPassword)}</code><br><span class="muted">Shown only once. Any lock from wrong password attempts was cleared. Give it to the user and ask them to change it on the Account page.</span>`;
        $('#tempBox').hidden = false; $('#tempBox').scrollIntoView({ block: 'center' });
      } else { await api(`/api/admin/${kind}/${id}/${action}`, 'POST'); toast(action === 'approve' ? 'Approved.' : 'Rejected.'); }
      load();
    } catch (err) { toast(err.message); }
  });
  load();
})();
