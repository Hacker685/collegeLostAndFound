// PAGE 2 - Report an item (also used for editing with report.html?edit=ID). Owner: Member 2.
(async () => {
  const { $, api, upload, flash, init, gate } = CF;
  const user = await init(); if (!gate(user)) return;
  const editId = new URLSearchParams(location.search).get('edit');
  $('#date').max = $('#date').value = new Date().toISOString().slice(0, 10);

  // ---------- Photo: ask permission, take a picture or choose a file, resize/crop it to the Browse frame, shrink it to a JPEG ----------
  const OUT_W = 1024, OUT_H = 768, MIN_W = 200, MIN_H = 150, MAX_BYTES = 700000;   // 4:3 = the frame the Browse cards and the PDF use
  let photo = null, photoUrl = null, hasExisting = false, removeExisting = false, stream = null, lastSource = null;
  const dlg = $('#photoDialog'), cropCanvas = $('#cropCanvas'), g = cropCanvas.getContext('2d');

  function showPhoto(src) { $('#photoPreview').src = src; $('#photoPreview').hidden = false; $('#photoEmpty').hidden = true; $('#removePhoto').hidden = false; $('#addPhoto').textContent = '📷 Change photo'; }
  function resetPhotoUI() { $('#photoPreview').hidden = true; $('#photoPreview').removeAttribute('src'); $('#photoEmpty').hidden = false; $('#removePhoto').hidden = true; $('#adjustPhoto').hidden = true; $('#addPhoto').textContent = '📷 Add photo'; }
  function setPhoto(blob) {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photo = blob; photoUrl = URL.createObjectURL(blob); removeExisting = false; $('#photoError').textContent = ''; showPhoto(photoUrl); $('#adjustPhoto').hidden = !lastSource;
  }
  $('#removePhoto').addEventListener('click', () => {
    if (photoUrl) URL.revokeObjectURL(photoUrl); photo = photoUrl = lastSource = null; removeExisting = hasExisting; resetPhotoUI();
  });

  // Copies a decoded picture (image or video frame) onto a canvas of at most 3000 px, so the editor does not depend on the original file.
  function toSourceCanvas(src, w, h) {
    const k = Math.min(1, 3000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c;
  }
  async function fromFile(file) {
    if (!file.type.startsWith('image/')) throw new Error('Please choose an image file (JPEG, PNG or WebP).');
    if (file.size > 15 * 1024 * 1024) throw new Error('That image is bigger than 15 MB.');
    const url = URL.createObjectURL(file), img = new Image(); img.src = url;
    try { await img.decode(); } catch { URL.revokeObjectURL(url); throw new Error('Your browser cannot open this image format. Please choose a JPEG or PNG photo.'); }
    try { return toSourceCanvas(img, img.naturalWidth, img.naturalHeight); } finally { URL.revokeObjectURL(url); }
  }

  // ----- The resize / crop editor. The canvas is the 4:3 frame; what you see here is what Browse shows. -----
  let src = null, sw = 0, sh = 0, scale = 1, ox = 0, oy = 0, coverScale = 1, containScale = 1;
  const view = name => { $('#consentView').hidden = name !== 'consent'; $('#cameraView').hidden = name !== 'camera'; $('#editView').hidden = name !== 'edit'; };
  function clampOffsets() {
    const w = sw * scale, h = sh * scale;
    ox = w <= OUT_W ? (OUT_W - w) / 2 : Math.min(0, Math.max(OUT_W - w, ox));            // a picture bigger than the frame always covers it;
    oy = h <= OUT_H ? (OUT_H - h) / 2 : Math.min(0, Math.max(OUT_H - h, oy));            // a smaller one ("fit whole photo") stays centred
  }
  function draw() {
    g.fillStyle = '#fff'; g.fillRect(0, 0, OUT_W, OUT_H); g.imageSmoothingQuality = 'high';
    g.drawImage(src, ox, oy, sw * scale, sh * scale);
  }
  function setZoom(percent, keepCentre = true) {                                         // percent of the "fill frame" size
    const cx = (OUT_W / 2 - ox) / scale, cy = (OUT_H / 2 - oy) / scale;
    scale = coverScale * percent / 100;
    if (keepCentre) { ox = OUT_W / 2 - cx * scale; oy = OUT_H / 2 - cy * scale; }
    clampOffsets(); draw(); $('#zoom').value = percent; $('#zoomOut').textContent = Math.round(percent) + '%';
  }
  function openEditor(canvas) {
    if (canvas.width < MIN_W || canvas.height < MIN_H) throw new Error(`That photo is too small (at least ${MIN_W} × ${MIN_H} pixels).`);
    src = canvas; sw = canvas.width; sh = canvas.height;
    coverScale = Math.max(OUT_W / sw, OUT_H / sh); containScale = Math.min(OUT_W / sw, OUT_H / sh);
    $('#zoom').min = Math.max(10, Math.floor(containScale / coverScale * 100)); $('#zoom').max = 300; $('#editMsg').textContent = '';
    scale = coverScale; ox = (OUT_W - sw * scale) / 2; oy = (OUT_H - sh * scale) / 2; setZoom(100, false);
    view('edit'); if (!dlg.open) dlg.showModal();
  }
  $('#zoom').addEventListener('input', e => setZoom(Number(e.target.value)));
  $('#fillFrame').addEventListener('click', () => { ox = oy = 0; scale = coverScale; ox = (OUT_W - sw * scale) / 2; oy = (OUT_H - sh * scale) / 2; setZoom(100, false); });
  $('#fitPhoto').addEventListener('click', () => { scale = containScale; setZoom(containScale / coverScale * 100, false); });
  let drag = null;
  cropCanvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; cropCanvas.setPointerCapture(e.pointerId); });
  cropCanvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const k = OUT_W / cropCanvas.getBoundingClientRect().width; ox += (e.clientX - drag.x) * k; oy += (e.clientY - drag.y) * k; drag = { x: e.clientX, y: e.clientY }; clampOffsets(); draw();
  });
  for (const ev of ['pointerup', 'pointercancel']) cropCanvas.addEventListener(ev, () => { drag = null; });
  cropCanvas.addEventListener('wheel', e => { e.preventDefault(); setZoom(Math.min(300, Math.max(Number($('#zoom').min), Number($('#zoom').value) - Math.sign(e.deltaY) * 6))); }, { passive: false });
  cropCanvas.addEventListener('keydown', e => {                                          // keyboard: arrows move, + and - zoom
    const step = 24, keys = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (keys[e.key]) { e.preventDefault(); ox += keys[e.key][0]; oy += keys[e.key][1]; clampOffsets(); draw(); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoom(Math.min(300, Number($('#zoom').value) + 10)); }
    else if (e.key === '-') { e.preventDefault(); setZoom(Math.max(Number($('#zoom').min), Number($('#zoom').value) - 10)); }
  });

  // Saves the frame as a JPEG under 700 KB (smaller if needed). Drawing it on a canvas also removes any location data in the original.
  async function canvasToJpeg(c) {
    let cur = c;
    for (let attempt = 0; attempt < 3; attempt++) {
      for (const q of [0.85, 0.7, 0.55]) { const blob = await new Promise(r => cur.toBlob(r, 'image/jpeg', q)); if (blob && blob.size <= MAX_BYTES) return blob; }
      const smaller = document.createElement('canvas'); smaller.width = Math.round(cur.width * 0.75); smaller.height = Math.round(cur.height * 0.75);
      smaller.getContext('2d').drawImage(cur, 0, 0, smaller.width, smaller.height); cur = smaller;
    }
    throw new Error('That photo is too large. Please try a smaller one.');
  }
  $('#usePhoto').addEventListener('click', async () => {
    $('#usePhoto').disabled = true;
    try { const blob = await canvasToJpeg(cropCanvas); lastSource = src; dlg.close(); setPhoto(blob); }
    catch (err) { $('#editMsg').textContent = err.message; }
    $('#usePhoto').disabled = false;
  });
  $('#adjustPhoto').addEventListener('click', () => { if (lastSource) { try { openEditor(lastSource); } catch (err) { $('#photoError').textContent = err.message; } } });

  function stopCamera() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; $('#camVideo').srcObject = null; }   // switch the camera off
  dlg.addEventListener('close', stopCamera); window.addEventListener('pagehide', stopCamera);
  dlg.addEventListener('click', e => { if (e.target.closest('[data-close]')) dlg.close(); });

  async function showPermissionState() {
    $('#permState').textContent = '';
    try {
      const p = await navigator.permissions.query({ name: 'camera' });
      $('#permState').textContent = { granted: 'Camera permission: already allowed for this site.', denied: 'Camera permission: blocked in your browser settings. Choose a file instead, or allow the camera from the address bar.', prompt: 'Camera permission: your browser will ask you when you press “Allow camera”.' }[p.state] || '';
    } catch { /* this browser cannot tell - the prompt will still appear */ }
  }
  $('#addPhoto').addEventListener('click', () => { $('#consentMsg').textContent = ''; $('#camMsg').textContent = ''; view('consent'); showPermissionState(); dlg.showModal(); });

  // 1) Files: the browser's own file picker opens - we only ever receive the one image you pick.
  $('#allowFile').addEventListener('click', () => $('#photoFile').click());
  $('#photoFile').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try { openEditor(await fromFile(file)); } catch (err) { dlg.close(); $('#photoError').textContent = err.message; }
  });

  // 2) Camera: the browser asks for permission now, at the moment you press the button.
  $('#allowCamera').addEventListener('click', async () => {
    $('#consentMsg').textContent = '';
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('#consentMsg').textContent = 'The camera needs a secure page (https:// or localhost) and a supported browser. Please choose a file instead.'; return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      const v = $('#camVideo'); v.srcObject = stream; await v.play(); view('camera');
    } catch (err) {
      stopCamera();
      $('#consentMsg').textContent = err.name === 'NotAllowedError' ? 'Camera access was not allowed. You can allow it from the camera icon in the address bar, or choose a file instead.'
        : err.name === 'NotFoundError' || err.name === 'OverconstrainedError' ? 'No camera was found on this device. Please choose a file instead.'
        : err.name === 'NotReadableError' ? 'The camera is being used by another app. Close it and try again, or choose a file.' : 'The camera could not be started. Please choose a file instead.';
    }
  });
  $('#snap').addEventListener('click', () => {
    const v = $('#camVideo'); if (!v.videoWidth) return;
    try { const frame = toSourceCanvas(v, v.videoWidth, v.videoHeight); stopCamera(); openEditor(frame); } catch (err) { $('#camMsg').textContent = err.message; }
  });

  if (editId) {
    try {
      const it = await api('/api/items/' + encodeURIComponent(editId));
      $('#pageHeading').textContent = 'Edit your report'; $('#saveBtn').textContent = 'Save changes →';
      $('#type').value = it.Type; $('#title').value = it.Title; $('#category').value = it.Category;
      $('#description').value = it.Description; $('#location').value = it.Location; $('#date').value = it.DateReported;
      if (it.ImageTag) { hasExisting = true; showPhoto(`/api/items/${encodeURIComponent(editId)}/image?v=${encodeURIComponent(it.ImageTag)}`); }
    } catch (e) { flash(e.message); location.href = 'manage.html'; return; }
  }

  $('#reportForm').addEventListener('submit', async e => {
    e.preventDefault(); $('#formError').textContent = '';
    const data = { type: $('#type').value, title: $('#title').value.trim(), category: $('#category').value,
      description: $('#description').value.trim(), location: $('#location').value.trim(), date: $('#date').value };
    // client-side checks (the server validates again)
    if (data.title.length < 2) return void ($('#formError').textContent = 'Item name must be at least 2 characters.');
    if (data.description.length < 10) return void ($('#formError').textContent = 'Description must be at least 10 characters.');
    if (data.location.length < 2) return void ($('#formError').textContent = 'Please say where it was lost or found.');
    if (!data.date || data.date > new Date().toISOString().slice(0, 10)) return void ($('#formError').textContent = 'Choose a date that is not in the future.');
    $('#saveBtn').disabled = true;
    try {
      const r = await api(editId ? '/api/items/' + encodeURIComponent(editId) : '/api/items', editId ? 'PUT' : 'POST', data);
      const id = editId || r.id; let photoProblem = '';
      try {                                                        // the photo is only uploaded now, when you submit
        if (photo) await upload(`/api/items/${encodeURIComponent(id)}/image`, photo);
        else if (removeExisting) await api(`/api/items/${encodeURIComponent(id)}/image`, 'DELETE');
      } catch (err) { photoProblem = err.message; }
      const live = r.approval === 'Approved' && !photoProblem;
      flash(photoProblem ? `Your report was saved, but the photo was not: ${photoProblem} You can add it again by editing the report.`
        : live ? (editId ? 'Your report was updated.' : 'Your report has been added to the board!') : 'Thanks! Your report was sent to an admin for approval.');
      location.href = live && !editId ? 'browse.html' : 'manage.html';
    } catch (err) { $('#formError').textContent = err.message; $('#saveBtn').disabled = false; }
  });
})();
