// PAGE 4 - Sign in / create account. Owner: Member 4.
(async () => {
  const { $, api, flash, init } = CF;
  if (await init()) { location.replace('browse.html'); return; }
  const next = new URLSearchParams(location.search).get('next') || '';
  const target = /^[a-z]+\.html$/.test(next) ? next : 'browse.html';     // only allow our own pages

  function setMode(mode) {
    $('#loginForm').hidden = mode !== 'login'; $('#registerForm').hidden = mode !== 'register';
    $('#tabLogin').setAttribute('aria-selected', mode === 'login'); $('#tabRegister').setAttribute('aria-selected', mode === 'register');
  }
  $('#tabLogin').addEventListener('click', () => setMode('login'));
  $('#tabRegister').addEventListener('click', () => setMode('register'));

  // Show / hide password buttons
  document.querySelectorAll('.eye').forEach(b => b.addEventListener('click', () => {
    const input = $('#' + b.dataset.for), show = input.type === 'password';
    input.type = show ? 'text' : 'password'; b.textContent = show ? 'Hide' : 'Show';
    b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  }));

  // Password strength meter (display only - the server still checks the password)
  $('#regPassword').addEventListener('input', e => {
    const v = e.target.value;
    const score = v ? Math.min(4, (v.length >= 8) + /[A-Z]/.test(v) + /\d/.test(v) + /[^A-Za-z0-9]/.test(v)) : 0;
    document.querySelector('.meter').dataset.s = score;
    $('#meterLabel').textContent = ['Use 8+ characters with a letter and a number (capital letter and symbol make it stronger).', 'Weak password', 'Fair password', 'Good password', 'Strong password'][score];
  });

  async function submit(e, url, data, errorEl, welcome) {
    e.preventDefault(); $(errorEl).textContent = '';
    try { const r = await api(url, 'POST', data); flash(welcome(r.user.name)); location.href = target; }
    catch (err) { $(errorEl).textContent = err.message; }
  }
  $('#loginForm').addEventListener('submit', e =>
    submit(e, '/api/auth/login', { email: $('#loginEmail').value.trim(), password: $('#loginPassword').value }, '#loginError', n => `Welcome back, ${n}!`));
  // Registering does not sign you in: an admin has to approve the account first.
  $('#registerForm').addEventListener('submit', async e => {
    e.preventDefault(); $('#registerError').textContent = '';
    if (!/^[^\s@]+@nielsbrock\.dk$/i.test($('#regEmail').value.trim())) { $('#registerError').textContent = 'Only college emails ending in @nielsbrock.dk can register.'; return; }
    if ($('#regPassword').value !== $('#regConfirm').value) { $('#registerError').textContent = 'Passwords do not match.'; return; }
    try {
      const r = await api('/api/auth/register', 'POST', { name: $('#regName').value.trim(), email: $('#regEmail').value.trim(), password: $('#regPassword').value });
      $('#registerForm').reset(); setMode('login');
      $('#loginInfo').textContent = r.message; $('#loginInfo').hidden = false;
    } catch (err) { $('#registerError').textContent = err.message; }
  });
})();
