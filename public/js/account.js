// ACCOUNT page - view your details and change your password.
(async () => {
  const { $, api, toast, init, gate } = CF;
  const user = await init(); if (!gate(user)) return;
  $('#accName').textContent = user.name; $('#accEmail').textContent = user.email; $('#accRole').textContent = user.role === 'admin' ? 'Administrator' : 'Member';
  $('#pwForm').addEventListener('submit', async e => {
    e.preventDefault(); $('#pwError').textContent = '';
    const cur = $('#curPw').value, next = $('#newPw').value;
    if (next !== $('#newPw2').value) { $('#pwError').textContent = 'The new passwords do not match.'; return; }
    $('#pwBtn').disabled = true;
    try { await api('/api/auth/password', 'POST', { current: cur, next }); $('#pwForm').reset(); toast('Password updated.'); }
    catch (err) { $('#pwError').textContent = err.message; }
    $('#pwBtn').disabled = false;
  });
})();
