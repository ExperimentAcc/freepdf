/* ============================================================
   FreePdf — Image to PDF Converter (app.js)
   Vanilla ES6+. Everything runs locally in the browser:
   jsPDF writes PDFs, JSZip bundles ZIPs, heic2any converts HEIC.
   ============================================================ */
(() => {
  'use strict';

  /* ---------- DOM refs ---------- */
  const byId = (id) => document.getElementById(id);
  const els = {
    themeToggle: byId('themeToggle'), themeToggleIcon: byId('themeToggleIcon'), themeToggleLabel: byId('themeToggleLabel'),
    dropzone: byId('dropzone'), fileInput: byId('fileInput'), browseBtn: byId('browseBtn'), dropHint: byId('dropHint'),
    pagesToolbar: byId('pagesToolbar'), pageStats: byId('pageStats'), clearBtn: byId('clearBtn'),
    pageGrid: byId('pageGrid'), gridHint: byId('gridHint'),
    fileName: byId('fileName'), modeHint: byId('modeHint'),
    pageSize: byId('pageSize'), customSizeRow: byId('customSizeRow'), customW: byId('customW'), customH: byId('customH'), customUnit: byId('customUnit'),
    orientation: byId('orientation'), margins: byId('margins'),
    bgColor: byId('bgColor'), customBgRow: byId('customBgRow'), bgColorValue: byId('bgColorValue'),
    qualityRange: byId('qualityRange'), qualityDesc: byId('qualityDesc'),
    estSize: byId('estSize'), estDetail: byId('estDetail'),
    includePageNumbers: byId('includePageNumbers'), footerText: byId('footerText'), footerPosition: byId('footerPosition'),
    pdfPassword: byId('pdfPassword'), exportBtn: byId('exportBtn'), exportLabel: byId('exportLabel'),
    toasts: byId('toasts')
  };

  /* ---------- Constants ---------- */
  const ACCEPTED_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg', 'heic', 'heif'];
  const SIZE_PRESETS = { a4: [210, 297], letter: [215.9, 279.4], legal: [215.9, 355.6], a5: [148, 210] };
  const MARGIN_MM = { none: 0, narrow: 5, normal: 10, wide: 18 };
  const QUALITY_PRESETS = [
    { key: 'high', label: 'High', jpeg: 0.95, maxDim: 3500, estFactor: 0.32, desc: 'High quality — maximum detail for print and archiving. Larger files.' },
    { key: 'balanced', label: 'Balanced', jpeg: 0.82, maxDim: 2480, estFactor: 0.20, desc: 'Balanced quality — a good everyday size for sharing and printing.' },
    { key: 'web', label: 'Web-optimized', jpeg: 0.68, maxDim: 1600, estFactor: 0.11, desc: 'Web-optimized — smallest files, ideal for email and messaging.' }
  ];
  const DEFAULT_DROP_HINT = els.dropHint.textContent;

  /* ---------- State ---------- */
  let pages = [];           // { id, blob, url, name, kind, width, height, rotation, img }
  let selectedId = null;
  let dragId = null;
  let exporting = false;
  let exportMode = 'merged'; // 'merged' | 'zip'
  let fitMode = 'contain';   // 'contain' | 'cover'
  let bgMode = 'white';      // 'white' | 'black' | 'transparent' | 'custom'
  let uidCounter = 0;

  /* ---------- Small helpers ---------- */
  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 KB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }
  function sanitizeFilename(value) {
    let s = String(value || '').trim().replace(/[^a-zA-Z0-9 _-]/g, '').replace(/ +/g, '-');
    s = s.replace(/^-+|-+$/g, '');
    return s.slice(0, 80);
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function effectiveDims(page) {
    const swapped = page.rotation === 90 || page.rotation === 270;
    return swapped ? { w: page.height, h: page.width } : { w: page.width, h: page.height };
  }
  function hexToRgb(hex) {
    const h = String(hex || '#ffffff').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function toast(message, type) {
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' error' : '');
    el.textContent = message;
    els.toasts.appendChild(el);
    setTimeout(() => { el.classList.add('leaving'); setTimeout(() => el.remove(), 280); }, 4200);
  }
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /* ---------- Theme (light / dark studio) ---------- */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const dark = theme === 'dark';
    els.themeToggleIcon.textContent = dark ? '☀' : '☾';
    els.themeToggleLabel.textContent = dark ? 'Light' : 'Dark';
    els.themeToggle.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    try { localStorage.setItem('freepdf-theme', theme); } catch (e) { /* storage unavailable */ }
  }
  function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem('freepdf-theme'); } catch (e) { saved = null; }
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved === 'dark' || saved === 'light' ? saved : (prefersDark ? 'dark' : 'light'));
  }
  els.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  /* ---------- Settings ---------- */
  function readSettings() {
    const qIndex = parseInt(els.qualityRange.value, 10) || 0;
    return {
      filenameBase: sanitizeFilename(els.fileName.value) || 'freepdf-images',
      mode: exportMode,
      pageSize: els.pageSize.value,
      customW: parseFloat(els.customW.value),
      customH: parseFloat(els.customH.value),
      customUnit: els.customUnit.value,
      orientation: els.orientation.value,
      margin: MARGIN_MM[els.margins.value] != null ? MARGIN_MM[els.margins.value] : 10,
      fit: fitMode,
      bg: bgMode === 'custom' ? (els.bgColor.value || '#ffffff').toLowerCase() : bgMode,
      quality: QUALITY_PRESETS[Math.min(2, Math.max(0, qIndex))],
      includeFooter: els.includePageNumbers.checked,
      footerText: els.footerText.value,
      footerPosition: els.footerPosition.value,
      password: els.pdfPassword.value || ''
    };
  }

  /* ---------- Image loading ---------- */
  function loadImageElement(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not decode that image'));
      img.src = src;
    });
  }
  function getHeicConverter() {
    if (typeof window.heic2any === 'function') return window.heic2any;
    if (typeof heic2any === 'function') return heic2any; // global from CDN build
    return null;
  }
  async function ensureImage(page) {
    if (page.img && page.img.complete && page.img.naturalWidth > 0) return page.img;
    page.img = await loadImageElement(page.url);
    return page.img;
  }
  function fileExtension(file) {
    const name = (file.name || '').toLowerCase();
    const idx = name.lastIndexOf('.');
    return idx >= 0 ? name.slice(idx + 1) : '';
  }
  function classifyFile(file) {
    const ext = fileExtension(file);
    const mime = (file.type || '').toLowerCase();
    if (ext === 'heic' || ext === 'heif' || mime === 'image/heic' || mime === 'image/heif') return 'heic';
    if (ext === 'svg' || mime === 'image/svg+xml') return 'svg';
    if (ACCEPTED_EXTS.indexOf(ext) >= 0) return ext;
    if (mime.indexOf('image/') === 0) return ext || 'image';
    return null;
  }
  // SVGs without intrinsic size: fall back to the viewBox dimensions when available.
  async function svgSizeHint(blob, img) {
    try {
      const text = await blob.text();
      const idx = text.indexOf('viewBox');
      if (idx < 0) return null;
      const nums = text.slice(idx, idx + 90).match(/[-0-9.]+/g);
      if (!nums || nums.length < 4) return null;
      const w = parseFloat(nums[2]); const h = parseFloat(nums[3]);
      if (!(w > 0) || !(h > 0)) return null;
      if (!img.naturalWidth || (img.naturalWidth === 300 && img.naturalHeight === 150)) return { w: Math.round(w), h: Math.round(h) };
    } catch (e) { /* fall through to natural size */ }
    return null;
  }

  /* ---------- Adding files (picker / drop / paste all funnel here) ---------- */
  async function addFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length || exporting) return;
    let added = 0;
    const rejected = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const kind = classifyFile(file);
      if (!kind) { rejected.push(file.name || 'unnamed file'); continue; }
      els.dropHint.textContent = 'Processing ' + (i + 1) + ' of ' + files.length + ' — ' + file.name;
      try {
        let blob = file;
        if (kind === 'heic') {
          const convert = getHeicConverter();
          if (!convert) throw new Error('HEIC engine still loading — try again in a moment');
          const converted = await convert({ blob: file, toType: 'image/jpeg', quality: 0.92 });
          blob = Array.isArray(converted) ? converted[0] : converted;
          if (!(blob instanceof Blob)) blob = new Blob([blob], { type: 'image/jpeg' });
        }
        const url = URL.createObjectURL(blob);
        const img = await loadImageElement(url);
        let width = img.naturalWidth || img.width || 0;
        let height = img.naturalHeight || img.height || 0;
        if (kind === 'svg') {
          const hint = await svgSizeHint(blob, img);
          if (hint) { width = hint.w; height = hint.h; }
        }
        if (!width || !height) { URL.revokeObjectURL(url); throw new Error('Image has no readable dimensions'); }
        const page = {
          id: ++uidCounter, blob: blob, url: url, name: file.name || ('image-' + (uidCounter + 1) + '.jpg'),
          kind: kind, width: width, height: height, rotation: 0, img: img
        };
        pages.push(page);
        selectedId = page.id;
        added++;
      } catch (err) {
        console.error('FreePdf could not add file', file.name, err);
        rejected.push((file.name || 'file') + ' (' + (err && err.message ? err.message : 'unreadable') + ')');
      }
    }
    els.dropHint.textContent = DEFAULT_DROP_HINT;
    renderPages();
    if (added > 0) toast(added + (added === 1 ? ' image' : ' images') + ' added to the studio.');
    if (rejected.length > 0) toast('Skipped: ' + rejected.slice(0, 3).join('; ') + (rejected.length > 3 ? '…' : ''), 'error');
  }

  /* ---------- Page grid rendering ---------- */
  function makeActionButton(action, label, icon, pageId, danger) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn' + (danger ? ' danger' : '');
    btn.dataset.action = action;
    btn.dataset.id = String(pageId);
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.textContent = icon;
    return btn;
  }
  function renderPages() {
    const grid = els.pageGrid;
    grid.innerHTML = '';
    const has = pages.length > 0;
    grid.hidden = !has;
    els.pagesToolbar.hidden = !has;
    els.gridHint.hidden = !has;
    els.pageGrid.style.marginTop = has ? '' : '0';
    els.dropzone.classList.toggle('compact', has);
    if (has) {
      const totalSource = pages.reduce((sum, p) => sum + p.blob.size, 0);
      els.pageStats.textContent = pages.length + (pages.length === 1 ? ' page' : ' pages') + ' · ' + formatBytes(totalSource) + ' source';
    }
    pages.forEach((page, index) => {
      const eff = effectiveDims(page);
      const card = document.createElement('article');
      card.className = 'page-card' + (page.id === selectedId ? ' selected' : '');
      card.dataset.id = String(page.id);
      card.tabIndex = 0;
      card.draggable = true;
      card.setAttribute('aria-label', 'Page ' + (index + 1) + ': ' + page.name);

      const thumb = document.createElement('div');
      thumb.className = 'page-thumb';
      const img = document.createElement('img');
      img.src = page.url; img.alt = ''; img.draggable = false;
      if (page.rotation) img.style.transform = 'rotate(' + page.rotation + 'deg)';
      thumb.appendChild(img);
      const badge = document.createElement('span');
      badge.className = 'page-badge'; badge.textContent = pad2(index + 1);
      thumb.appendChild(badge);
      const handle = document.createElement('span');
      handle.className = 'drag-handle'; handle.textContent = '⠿'; handle.title = 'Drag to reorder';
      thumb.appendChild(handle);
      card.appendChild(thumb);

      const meta = document.createElement('div');
      meta.className = 'page-meta';
      const nameEl = document.createElement('div');
      nameEl.className = 'page-name'; nameEl.textContent = page.name; nameEl.title = page.name;
      const subEl = document.createElement('div');
      subEl.className = 'page-sub';
      subEl.textContent = eff.w + ' × ' + eff.h + ' · ' + formatBytes(page.blob.size) + (page.rotation ? ' · ' + page.rotation + '°' : '');
      meta.appendChild(nameEl); meta.appendChild(subEl);
      card.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'page-actions';
      actions.appendChild(makeActionButton('rotate-left', 'Rotate 90° left', '↺', page.id, false));
      actions.appendChild(makeActionButton('rotate-right', 'Rotate 90° right', '↻', page.id, false));
      actions.appendChild(makeActionButton('duplicate', 'Duplicate page', '⧉', page.id, false));
      actions.appendChild(makeActionButton('delete', 'Delete page', '×', page.id, true));
      card.appendChild(actions);

      grid.appendChild(card);
    });
    updateEstimate();
  }

  /* ---------- Page actions ---------- */
  function findPageIndex(id) { return pages.findIndex((p) => p.id === Number(id)); }
  function rotatePage(id, direction) {
    const page = pages[findPageIndex(id)];
    if (!page) return;
    page.rotation = (page.rotation + (direction === 'right' ? 90 : -90) + 360) % 360;
    selectedId = page.id;
    renderPages();
  }
  function duplicatePage(id) {
    const idx = findPageIndex(id);
    if (idx < 0) return;
    const src = pages[idx];
    const copy = Object.assign({}, src, { id: ++uidCounter, url: URL.createObjectURL(src.blob), img: null, rotation: src.rotation });
    pages.splice(idx + 1, 0, copy);
    selectedId = copy.id;
    renderPages();
  }
  function deletePage(id) {
    const idx = findPageIndex(id);
    if (idx < 0) return;
    const removed = pages.splice(idx, 1)[0];
    try { URL.revokeObjectURL(removed.url); } catch (e) { /* already released */ }
    if (selectedId === removed.id) selectedId = pages.length ? pages[Math.min(idx, pages.length - 1)].id : null;
    renderPages();
  }
  function clearAllPages() {
    pages.forEach((p) => { try { URL.revokeObjectURL(p.url); } catch (e) { /* ignore */ } });
    pages = []; selectedId = null;
    renderPages();
    toast('Studio cleared.');
  }

  /* Grid interactions: selection, actions, drag reorder */
  els.pageGrid.addEventListener('click', (e) => {
    const card = e.target.closest('.page-card');
    if (!card) return;
    const btn = e.target.closest('[data-action]');
    const id = card.dataset.id;
    if (!btn) { selectedId = Number(id); renderPages(); return; }
    const action = btn.dataset.action;
    if (action === 'rotate-left') rotatePage(id, 'left');
    else if (action === 'rotate-right') rotatePage(id, 'right');
    else if (action === 'duplicate') duplicatePage(id);
    else if (action === 'delete') deletePage(id);
  });
  els.pageGrid.addEventListener('keydown', (e) => {
    const card = e.target.closest('.page-card');
    if (!card) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectedId = Number(card.dataset.id); renderPages(); }
  });
  els.pageGrid.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.page-card');
    if (!card) return;
    dragId = Number(card.dataset.id);
    selectedId = dragId;
    card.classList.add('dragging');
    if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(dragId)); } catch (err) { /* noop */ } }
  });
  els.pageGrid.addEventListener('dragend', () => {
    dragId = null;
    els.pageGrid.querySelectorAll('.page-card').forEach((c) => c.classList.remove('dragging', 'drop-target'));
  });
  els.pageGrid.addEventListener('dragover', (e) => {
    const card = e.target.closest('.page-card');
    if (!card || dragId == null) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    els.pageGrid.querySelectorAll('.page-card.drop-target').forEach((c) => { if (c !== card) c.classList.remove('drop-target'); });
    card.classList.add('drop-target');
  });
  els.pageGrid.addEventListener('dragleave', (e) => {
    const card = e.target.closest('.page-card');
    if (card) card.classList.remove('drop-target');
  });
  els.pageGrid.addEventListener('drop', (e) => {
    const card = e.target.closest('.page-card');
    if (!card || dragId == null) return;
    e.preventDefault(); e.stopPropagation();
    const from = findPageIndex(dragId);
    const to = findPageIndex(card.dataset.id);
    if (from >= 0 && to >= 0 && from !== to) {
      const moved = pages.splice(from, 1)[0];
      pages.splice(to, 0, moved);
      selectedId = moved.id;
    }
    dragId = null;
    renderPages();
  });
  els.clearBtn.addEventListener('click', clearAllPages);

  /* ---------- Upload entry points ---------- */
  els.browseBtn.addEventListener('click', (e) => { e.stopPropagation(); els.fileInput.click(); });
  els.dropzone.addEventListener('click', (e) => {
    if (e.target === els.fileInput) return;
    els.fileInput.click();
  });
  els.dropzone.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target === els.dropzone) { e.preventDefault(); els.fileInput.click(); }
  });
  els.fileInput.addEventListener('change', () => { addFiles(els.fileInput.files); els.fileInput.value = ''; });

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; els.dropzone.classList.add('is-dragging'); });
  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('dragleave', (e) => { dragDepth = Math.max(0, dragDepth - 1); if (dragDepth === 0) els.dropzone.classList.remove('is-dragging'); });
  window.addEventListener('drop', (e) => {
    e.preventDefault(); dragDepth = 0; els.dropzone.classList.remove('is-dragging');
    if (e.target.closest && e.target.closest('.page-grid')) return; // grid reorder handles its own drop
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });
  document.addEventListener('paste', (e) => {
    if (!e.clipboardData) return;
    const files = Array.from(e.clipboardData.files || []);
    if (files.length) { e.preventDefault(); addFiles(files); }
  });

  /* ---------- Keyboard shortcuts ---------- */
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); exportPDF(); return; }
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (!typing && e.key === 'Delete' && selectedId != null && !exporting) { e.preventDefault(); deletePage(selectedId); }
  });

  /* ---------- Inspector wiring ---------- */
  // Single source of truth for every toggle group (mode / fit / background):
  // clear .active + aria-pressed="false" on every button in the clicked
  // button's own group, then activate only the clicked button. Callers update
  // their state variable (and the estimate) only after this sync.
  function syncSegmented(clickedBtn) {
    const group = clickedBtn.closest('.segmented, .swatches') || clickedBtn.parentElement;
    const buttons = group ? group.querySelectorAll('button') : document.querySelectorAll('[aria-pressed]');
    buttons.forEach((btn) => {
      const isActive = btn === clickedBtn;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }
  // Normalise initial markup (aria-pressed='true' in index.html) to .active on load.
  document.querySelectorAll('.segmented button[aria-pressed="true"], .swatches .swatch[aria-pressed="true"]').forEach(syncSegmented);
  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncSegmented(btn);
      exportMode = btn.getAttribute('data-mode');
      els.modeHint.textContent = exportMode === 'zip' ? 'One PDF per image, downloaded together as a ZIP.' : 'All images combined into one PDF, in grid order.';
      refreshExportButton(); updateEstimate();
    });
  });
  document.querySelectorAll('[data-fit]').forEach((btn) => {
    btn.addEventListener('click', () => { syncSegmented(btn); fitMode = btn.getAttribute('data-fit'); updateEstimate(); });
  });
  document.querySelectorAll('[data-bg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncSegmented(btn);
      bgMode = btn.getAttribute('data-bg');
      els.customBgRow.hidden = bgMode !== 'custom';
      updateEstimate();
    });
  });
  els.bgColor.addEventListener('input', () => { els.bgColorValue.textContent = els.bgColor.value.toUpperCase(); updateEstimate(); });
  els.pageSize.addEventListener('change', () => { els.customSizeRow.hidden = els.pageSize.value !== 'custom'; updateEstimate(); });
  [els.customW, els.customH, els.customUnit, els.orientation, els.margins].forEach((el) => el.addEventListener('change', updateEstimate));
  els.includePageNumbers.addEventListener('change', () => {
    const on = els.includePageNumbers.checked;
    els.footerText.disabled = !on; els.footerPosition.disabled = !on;
  });
  function syncQuality() {
    const preset = QUALITY_PRESETS[parseInt(els.qualityRange.value, 10) || 0];
    els.qualityDesc.textContent = preset.desc;
    updateEstimate();
  }
  els.qualityRange.addEventListener('input', syncQuality);

  /* ---------- Size estimation ---------- */
  function estimateBytes(settings) {
    let total = 4096;
    pages.forEach((page) => {
      const eff = effectiveDims(page);
      const scale = Math.min(1, settings.quality.maxDim / Math.max(eff.w, eff.h));
      const pixels = Math.max(1, Math.round(eff.w * scale)) * Math.max(1, Math.round(eff.h * scale));
      let factor = settings.quality.estFactor;
      if (settings.bg === 'transparent') factor *= 2.2; // PNG keeps far more data than JPEG
      total += pixels * factor + 2048;
    });
    return total;
  }
  function refreshExportButton() {
    if (exporting) return;
    els.exportBtn.disabled = pages.length === 0;
    els.exportLabel.textContent = pages.length === 0 ? 'Add images to export' : (exportMode === 'zip' ? 'Download ZIP' : 'Export PDF');
  }
  function updateEstimate() {
    if (!pages.length) {
      els.estSize.textContent = '0 KB';
      els.estDetail.textContent = 'Add images to calculate';
      refreshExportButton();
      return;
    }
    const settings = readSettings();
    els.estSize.textContent = '~' + formatBytes(estimateBytes(settings));
    els.estDetail.textContent = pages.length + (pages.length === 1 ? ' page' : ' pages') + ' · ' + settings.quality.label + (exportMode === 'zip' ? ' · ZIP of singles' : ' · merged PDF');
    refreshExportButton();
  }

  /* ---------- Canvas rendering ---------- */
  // Rasterize a page (rotation + background fill + optional downscale for compression).
  async function renderCanvas(page, settings) {
    const img = await ensureImage(page);
    const srcW = img.naturalWidth || page.width;
    const srcH = img.naturalHeight || page.height;
    const swapped = page.rotation === 90 || page.rotation === 270;
    const baseW = swapped ? srcH : srcW;
    const baseH = swapped ? srcW : srcH;
    const scale = Math.min(1, settings.quality.maxDim / Math.max(baseW, baseH));
    const outW = Math.max(1, Math.round(baseW * scale));
    const outH = Math.max(1, Math.round(baseH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW; canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (settings.bg !== 'transparent') { ctx.fillStyle = settings.bg; ctx.fillRect(0, 0, outW, outH); }
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((page.rotation * Math.PI) / 180);
    ctx.drawImage(img, (-srcW * scale) / 2, (-srcH * scale) / 2, srcW * scale, srcH * scale);
    return canvas;
  }
  function cropToAspect(canvas, targetAspect) {
    const current = canvas.width / canvas.height;
    if (Math.abs(current - targetAspect) < 0.001) return canvas;
    const out = document.createElement('canvas');
    if (current > targetAspect) {
      out.width = Math.round(canvas.height * targetAspect); out.height = canvas.height;
      out.getContext('2d').drawImage(canvas, (canvas.width - out.width) / 2, 0, out.width, out.height, 0, 0, out.width, out.height);
    } else {
      out.width = canvas.width; out.height = Math.round(canvas.width / targetAspect);
      out.getContext('2d').drawImage(canvas, 0, (canvas.height - out.height) / 2, canvas.width, out.height, 0, 0, out.width, out.height);
    }
    return out;
  }

  /* ---------- Page geometry ---------- */
  function pageGeometry(page, settings) {
    const eff = effectiveDims(page);
    let w; let h;
    if (settings.pageSize === 'auto') {
      // Assume 96 dpi screen pixels so page proportions mirror the image exactly.
      w = (eff.w * 25.4) / 96; h = (eff.h * 25.4) / 96;
    } else if (settings.pageSize === 'custom') {
      const mult = settings.customUnit === 'in' ? 25.4 : 1;
      w = (settings.customW > 0 ? settings.customW : 210) * mult;
      h = (settings.customH > 0 ? settings.customH : 297) * mult;
    } else {
      const base = SIZE_PRESETS[settings.pageSize] || SIZE_PRESETS.a4;
      w = base[0]; h = base[1];
    }
    if (settings.pageSize !== 'auto' && settings.orientation === 'auto') {
      if (eff.w > eff.h) { const t = w; w = h; h = t; }
    } else if (settings.orientation === 'portrait') {
      w = Math.min(w, h); h = Math.max(w, h) === Math.min(w, h) ? h : Math.max(w, h);
      const lo = Math.min(settings.pageSize === 'auto' ? (eff.w * 25.4) / 96 : w, settings.pageSize === 'auto' ? (eff.h * 25.4) / 96 : h);
      w = Math.min(w, h); h = Math.max(w, h);
    } else if (settings.orientation === 'landscape') {
      const lo = Math.min(w, h); const hi = Math.max(w, h);
      w = hi; h = lo;
    }
    if (settings.orientation === 'portrait') { const lo = Math.min(w, h); const hi = Math.max(w, h); w = lo; h = hi; }
    w = Math.min(1200, Math.max(10, w)); h = Math.min(1200, Math.max(10, h));
    return { w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100, orientation: w >= h ? 'landscape' : 'portrait' };
  }

  /* ---------- Footer text ---------- */
  function footerString(settings, pageNum, total) {
    const tpl = (settings.footerText || '').trim() || 'Page {page} of {total}';
    return tpl.split('{page}').join(String(pageNum)).split('{total}').join(String(total));
  }
  function drawFooter(doc, geom, settings, pageNum, total) {
    const text = footerString(settings, pageNum, total);
    if (!text) return;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(145, 145, 145);
    const pos = settings.footerPosition || 'bottom-center';
    const edge = 7;
    const side = Math.max(5, settings.margin);
    let x = geom.w / 2; let y = geom.h - edge; let align = 'center';
    if (pos === 'bottom-left') { x = side; align = 'left'; }
    else if (pos === 'bottom-right') { x = geom.w - side; align = 'right'; }
    else if (pos === 'top-center') { y = edge + 2; }
    else if (pos === 'top-left') { x = side; y = edge + 2; align = 'left'; }
    else if (pos === 'top-right') { x = geom.w - side; y = edge + 2; align = 'right'; }
    doc.text(text, x, y, { align: align });
  }

  /* ---------- PDF building ---------- */
  async function buildPdfBlob(slicePages, settings, globalOffset, totalPages) {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('PDF engine (jsPDF) failed to load — check your connection and reload');
    const jsPDF = window.jspdf.jsPDF;
    let doc = null;
    for (let i = 0; i < slicePages.length; i++) {
      const page = slicePages[i];
      const geom = pageGeometry(page, settings);
      const margin = settings.margin;
      if (!doc) {
        doc = new jsPDF({ orientation: geom.orientation, unit: 'mm', format: [geom.w, geom.h], compress: true });
      } else {
        doc.addPage([geom.w, geom.h], geom.orientation);
      }
      if (settings.bg !== 'transparent') {
        const rgb = hexToRgb(settings.bg);
        doc.setFillColor(rgb[0], rgb[1], rgb[2]);
        doc.rect(0, 0, geom.w, geom.h, 'F');
      }
      let canvas = await renderCanvas(page, settings);
      const innerW = Math.max(1, geom.w - margin * 2);
      const innerH = Math.max(1, geom.h - margin * 2);
      let drawX = margin; let drawY = margin; let drawW = innerW; let drawH = innerH;
      if (settings.fit === 'cover') {
        canvas = cropToAspect(canvas, innerW / innerH);
      } else {
        const boxAspect = innerW / innerH;
        const imgAspect = canvas.width / canvas.height;
        if (imgAspect > boxAspect) { drawW = innerW; drawH = innerW / imgAspect; }
        else { drawH = innerH; drawW = innerH * imgAspect; }
        drawX = margin + (innerW - drawW) / 2;
        drawY = margin + (innerH - drawH) / 2;
      }
      const usePng = settings.bg === 'transparent';
      const dataUrl = usePng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', settings.quality.jpeg);
      const compression = settings.quality.key === 'high' ? 'SLOW' : (settings.quality.key === 'web' ? 'FAST' : 'MEDIUM');
      doc.addImage(dataUrl, usePng ? 'PNG' : 'JPEG', drawX, drawY, drawW, drawH, undefined, compression);
      if (settings.includeFooter) drawFooter(doc, geom, settings, globalOffset + i + 1, totalPages);
    }
    doc.setProperties({ title: settings.filenameBase + ' — FreePdf', creator: 'FreePdf Local Engine', subject: 'Images converted to PDF locally in your browser' });
    let passwordApplied = false;
    if (settings.password && typeof doc.setEncryption === 'function') {
      try { doc.setEncryption(settings.password, settings.password); passwordApplied = true; } catch (e) { passwordApplied = false; }
    }
    return { blob: doc.output('blob'), passwordApplied: passwordApplied };
  }

  /* ---------- Export ---------- */
  async function exportPDF() {
    if (exporting) return;
    if (!pages.length) { toast('Add at least one image first.', 'error'); return; }
    const settings = readSettings();
    exporting = true;
    els.exportBtn.disabled = true;
    els.exportLabel.textContent = 'Preparing…';
    try {
      let passwordNote = false;
      if (settings.mode === 'zip') {
        if (!window.JSZip) throw new Error('ZIP engine (JSZip) failed to load — check your connection and reload');
        const zip = new window.JSZip();
        for (let i = 0; i < pages.length; i++) {
          els.exportLabel.textContent = 'Building ' + (i + 1) + ' of ' + pages.length + '…';
          const result = await buildPdfBlob([pages[i]], settings, i, pages.length);
          if (settings.password && !result.passwordApplied) passwordNote = true;
          const base = sanitizeFilename(pages[i].name.replace(/\.[^.]+$/, '')) || 'page-' + pad2(i + 1);
          zip.file(pad2(i + 1) + '-' + base + '.pdf', result.blob);
        }
        els.exportLabel.textContent = 'Zipping…';
        const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, (meta) => {
          if (meta && meta.percent) els.exportLabel.textContent = 'Zipping ' + Math.round(meta.percent) + '%…';
        });
        downloadBlob(blob, settings.filenameBase + '.zip');
        toast(pages.length + (pages.length === 1 ? ' PDF' : ' PDFs') + ' packaged into ' + settings.filenameBase + '.zip');
      } else {
        const result = await buildPdfBlob(pages, settings, 0, pages.length);
        if (settings.password && !result.passwordApplied) passwordNote = true;
        downloadBlob(result.blob, settings.filenameBase + '.pdf');
        toast('Exported ' + settings.filenameBase + '.pdf — no watermark, ever.');
      }
      if (passwordNote) toast('Note: this browser PDF engine could not apply password encryption, so the file exported without one. It still never left your device.', 'error');
    } catch (err) {
      console.error('FreePdf export failed', err);
      toast('Export failed: ' + (err && err.message ? err.message : 'unknown error'), 'error');
    } finally {
      exporting = false;
      refreshExportButton();
    }
  }
  els.exportBtn.addEventListener('click', exportPDF);

  /* ---------- Init ---------- */
  initTheme();
  els.bgColorValue.textContent = els.bgColor.value.toUpperCase();
  syncQuality();
  renderPages();
})();
