// SHARED by all pages: header/footer, API helper, toast. Agree changes with the team before editing.
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function api(path, method = 'GET', data) {
    const res = await fetch(path, { method, credentials: 'same-origin', headers: data ? { 'Content-Type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(body.error || 'Something went wrong. Please try again.'); e.status = res.status; throw e; }
    return body;
  }

  // Uploads a file (e.g. the item photo) as the request body.
  async function upload(path, blob) {
    const res = await fetch(path, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(body.error || 'The upload failed. Please try again.'); e.status = res.status; throw e; }
    return body;
  }

  let timer;
  function toast(message) {
    const el = $('#toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(timer); timer = setTimeout(() => el.classList.remove('show'), 2800);
  }
  const flash = message => { try { sessionStorage.setItem('flash', message); } catch { /* storage unavailable */ } };
  const statusClass = i => (i.Status === 'Returned' ? 'returned' : i.Type === 'Found' ? 'found' : '');

  // Shows a "please sign in" card when the page needs an account. Returns true when signed in.
  function gate(user) {
    if (user) return true;
    const next = encodeURIComponent(location.pathname.split('/').pop() || 'browse.html');
    $('#content').innerHTML = `<div class="panel gate"><h2>Please sign in</h2><p class="muted">You need an account to use this page.</p><a class="btn" href="login.html?next=${next}">Sign in</a></div>`;
    return false;
  }

  async function init() {
    let user = null;
    try { user = (await api('/api/auth/me')).user; } catch { /* offline: treat as signed out */ }
    const current = document.body.dataset.page;
    const link = (id, label) => `<a href="${id}.html"${id === current ? ' class="active" aria-current="page"' : ''}>${label}</a>`;
    const nav = link('browse', 'Browse items') + link('report', 'Report item') + link('manage', 'My reports') +
      (user && user.role === 'admin' ? link('admin', 'Admin') : '') +
      (user ? link('account', 'Account') + `<a href="#" id="signOut">Sign out</a>` : link('login', 'Sign in'));
    const main = $('main');
    main.insertAdjacentHTML('beforebegin', `<a class="skip" href="#content">Skip to content</a><header class="site-header"><a class="brand" href="browse.html" aria-label="College Lost and Found home"><img class="brand-logo" src="img/logo.svg" alt="" width="56" height="36"><span>College Lost and Found</span></a><nav class="nav" aria-label="Main navigation">${nav}</nav></header>`);
    main.insertAdjacentHTML('afterend', '<footer class="footer">Made for campus communities · Lost something? Let\'s help it find its way home.</footer><div id="toast" class="toast" role="status" aria-live="polite"></div>');
    const out = $('#signOut');
    if (out) out.addEventListener('click', async e => { e.preventDefault(); await api('/api/auth/logout', 'POST').catch(() => {}); flash('You have been signed out.'); location.href = 'browse.html'; });
    let msg = null; try { msg = sessionStorage.getItem('flash'); sessionStorage.removeItem('flash'); } catch { /* ignore */ }
    if (msg) toast(msg);
    return user;
  }

  window.CF = { $, esc, api, upload, toast, flash, init, gate, statusClass };
})();
