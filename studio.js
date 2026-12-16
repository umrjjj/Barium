import { ZipBuilder } from './lib/zip.js';

/* ───────────────────────── helpers ───────────────────────── */
const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_H = 30000; // css px cap for endless-scroll pages
const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const SKIP_EXT = /\.(pdf|zip|rar|7z|gz|tar|exe|dmg|apk|mp4|mp3|mov|avi|webm|wav|png|jpe?g|gif|webp|svg|ico|css|js|json|xml|txt|docx?|xlsx?|pptx?|woff2?|ttf|eot)$/i;
const SKIP_PATH = /(\/wp-admin|\/wp-login|\/wp-json|\/logout|\/signout|\/cdn-cgi|\/feed\/?$|add-to-cart|\/cart\/?$|\/checkout)/i;

function withTimeout(p, ms, label) {
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${label} timed out`)), ms); });
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
}
const fmtBytes = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function log(msg) {
  const el = $('#log');
  const t = new Date().toLocaleTimeString([], { hour12: false });
  el.textContent += `[${t}] ${msg}\n`;
  el.scrollTop = el.scrollHeight;
}
function setStatus(sub) { $('#sub').textContent = sub; }
function setPill(kind, text) {
  const p = $('#pill');
  p.className = 'pill ' + (kind || '');
  $('#pillText').textContent = text;
}
function setProgress(f) { $('#fill').style.width = Math.max(0, Math.min(1, f)) * 100 + '%'; }
function banner(text, info) {
  const b = $('#banner');
  b.hidden = false; b.textContent = text; b.className = 'banner' + (info ? ' info' : '');
}
function friendly(e) {
  const m = String(e?.message || e);
  if (/Another debugger/i.test(m)) return 'Another debugger (DevTools, or another extension) is attached to this tab. Close it and try again.';
  if (/Cannot access|Cannot attach|not allowed/i.test(m)) return 'Chrome does not allow capturing this page.';
  if (/No tab with given id|tab was closed/i.test(m)) return 'The tab was closed during the capture.';
  if (/timed out/i.test(m)) return m + '.\nThe page may be hidden behind other windows or very heavy. Keep it visible and try again with fewer widths.';
  return m;
}

/* ───────────────────────── debugger wrapper ───────────────────────── */
class Dbg {
  constructor(tabId) { this.tabId = tabId; this.target = { tabId }; this.attached = false; }
  async attach() {
    await chrome.debugger.attach(this.target, '1.3');
    this.attached = true;
    await this.send('Page.enable');
  }
  send(method, params = {}, timeout = 45000) {
    return withTimeout(chrome.debugger.sendCommand(this.target, method, params), timeout, method);
  }
  async eval(expression, timeout = 60000) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeout);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'Script error');
    return r.result?.value;
  }
  async resetEmulation() {
    await this.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
    await this.send('Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {});
  }
  async detach() {
    if (!this.attached) return;
    this.attached = false;
    try { await chrome.debugger.detach(this.target); } catch { /* already gone */ }
  }
}

/* ───────────────────────── in-page scripts ───────────────────────── */
const AUTOSCROLL = `(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const height = () => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
  document.querySelectorAll('img[loading="lazy"]').forEach(i => { i.loading = 'eager'; });
  const start = Date.now();
  let y = 0;
  const step = Math.max(300, Math.floor(innerHeight * 0.8));
  while (Date.now() - start < 20000) {
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    await sleep(160);
    const h = height();
    if (y + innerHeight >= h) {
      await sleep(450);
      if (height() <= h) break;
    }
    y += step;
    if (y > ${MAX_H}) break;
  }
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  await sleep(300);
  const pending = [...document.images].filter(i => !i.complete);
  if (pending.length) {
    await Promise.race([
      Promise.all(pending.map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))),
      sleep(5000)
    ]);
  }
  if (document.fonts && document.fonts.ready) { await Promise.race([document.fonts.ready, sleep(1500)]); }
  await sleep(250);
  return height();
})()`;

const HIDE_FLOATING = `(() => {
  let n = 0;
  for (const el of document.querySelectorAll('body *')) {
    const p = getComputedStyle(el).position;
    if (p === 'fixed' || p === 'sticky') {
      if (el.dataset.bariumVis === undefined) el.dataset.bariumVis = el.style.getPropertyValue('visibility') + '|' + el.style.getPropertyPriority('visibility');
      el.style.setProperty('visibility', 'hidden', 'important');
      n++;
    }
  }
  return n;
})()`;

const SHOW_FLOATING = `(() => {
  for (const el of document.querySelectorAll('[data-barium-vis]')) {
    const parts = el.dataset.bariumVis.split('|');
    if (parts[0]) el.style.setProperty('visibility', parts[0], parts[1] || ''); else el.style.removeProperty('visibility');
    delete el.dataset.bariumVis;
  }
})()`;

/* ───────────────────────── state ───────────────────────── */
let cfg;
let stopped = false;
let finished = false;
let studioWinId = null;
let workerWinId = null;
let activeDbgTab = null;
const t0 = Date.now();
const pages = []; // { idx, url, title, slug, shots:[{vp, files:[{blob,w,h}], cssH, truncated}], card, thumbUrl }
let totalBytes = 0;
let totalFiles = 0;
const usedSlugs = new Set();

setInterval(() => { if (!finished) $('#sTime').textContent = fmtTime((Date.now() - t0) / 1000); }, 1000);

/* ───────────────────────── naming ───────────────────────── */
function hashStr(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36).slice(0, 5); }
function slugFor(u) {
  const url = new URL(u);
  let s = url.pathname.replace(/\/(index|default|home)\.(html?|php|aspx?)$/i, '/').replace(/\.(html?|php|aspx?)$/i, '').replace(/\/+$/, '').split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } }).join('-');
  if (!s) s = 'home';
  s = s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'page';
  if (url.search) s += '-' + hashStr(url.search);
  let out = s, n = 2;
  while (usedSlugs.has(out)) out = `${s}-${n++}`;
  usedSlugs.add(out);
  return out;
}
const pad2 = (n) => String(n).padStart(2, '0');
function fileName(page, shot, i) {
  const multi = shot.files.length > 1;
  return `${shot.vp}px/${pad2(page.idx)}-${page.slug}${multi ? `_part${i + 1}` : ''}.${EXT[cfg.fmt]}`;
}

/* ───────────────────────── capture ───────────────────────── */
async function b64ToBlob(b64, type) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type });
}

async function shoot(dbg, params) {
  try {
    return await dbg.send('Page.captureScreenshot', params, 30000);
  } catch (e) {
    if (!/timed out/i.test(e.message)) throw e;
    // A hidden or occluded window may not render. Bring it forward once and retry.
    log('Screenshot stalled, bringing the window forward and retrying…');
    const winId = workerWinId ?? (await chrome.tabs.get(dbg.tabId).catch(() => null))?.windowId;
    if (winId != null) { await chrome.windows.update(winId, { focused: true }).catch(() => {}); await chrome.tabs.update(dbg.tabId, { active: true }).catch(() => {}); }
    await sleep(600);
    try { return await dbg.send('Page.captureScreenshot', params, 60000); }
    finally { if (studioWinId != null) chrome.windows.update(studioWinId, { focused: true }).catch(() => {}); }
  }
}

async function captureViewport(dbg, vp) {
  const mobile = vp <= 500;
  const vh = mobile ? 844 : 900;
  await dbg.send('Emulation.setDeviceMetricsOverride', { width: vp, height: vh, deviceScaleFactor: cfg.scale, mobile, screenWidth: vp, screenHeight: vh });
  if (mobile) await dbg.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }).catch(() => {});
  await dbg.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await sleep(700);

  if (cfg.autoscroll) { try { await dbg.eval(AUTOSCROLL); } catch (e) { log('Auto-scroll skipped: ' + e.message); } }
  if (cfg.hideFloating) { try { await dbg.eval(HIDE_FLOATING); } catch { /* ignore */ } }
  await sleep(250);

  const m = await dbg.send('Page.getLayoutMetrics');
  const cs = m.cssContentSize || m.contentSize;
  let H = Math.ceil(cs.height);
  const truncated = H > MAX_H;
  if (truncated) H = MAX_H;
  const maxPx = cfg.slice ? 4096 : 16000;
  const chunk = Math.max(256, Math.floor(maxPx / cfg.scale));
  const files = [];
  const quality = cfg.fmt === 'png' ? undefined : 92;
  for (let y = 0; y < H; y += chunk) {
    if (stopped) break;
    const h = Math.min(chunk, H - y);
    const params = {
      format: cfg.fmt, captureBeyondViewport: true, fromSurface: true,
      clip: { x: 0, y, width: vp, height: h, scale: 1 },
    };
    if (quality) params.quality = quality;
    const r = await shoot(dbg, params);
    files.push({ blob: await b64ToBlob(r.data, MIME[cfg.fmt]), w: Math.round(vp * cfg.scale), h: Math.round(h * cfg.scale) });
  }
  if (cfg.hideFloating) { try { await dbg.eval(SHOW_FLOATING); } catch { /* ignore */ } }
  try { await dbg.eval(`window.scrollTo({top:0,left:0,behavior:'instant'})`); } catch { /* ignore */ }
  return { vp, files, cssH: H, truncated };
}

/* ───────────────────────── results UI ───────────────────────── */
function newPage(url, title) {
  const page = { idx: pages.length + 1, url, title: title || url, slug: slugFor(url), shots: [], card: null, thumbUrl: null };
  pages.push(page);
  return page;
}

function addShot(page, shot) {
  if (!shot.files.length) return;
  page.shots.push(shot);
  for (const f of shot.files) { totalBytes += f.blob.size; totalFiles++; }
  if (!page.card) buildCard(page); else refreshCard(page);
  $('#sPages').textContent = pages.filter((p) => p.shots.length).length;
  $('#sImgs').textContent = totalFiles;
  $('#sSize').textContent = fmtBytes(totalBytes);
  $('#dlAll').disabled = false;
  $('#dlText').textContent = `Download ZIP · ${totalFiles} file${totalFiles > 1 ? 's' : ''}`;
}

function buildCard(page) {
  const first = page.shots[0].files[0].blob;
  page.thumbUrl = URL.createObjectURL(first);
  const card = document.createElement('article');
  card.className = 'card';
  card.innerHTML = `
    <div class="thumb" title="Open full size"><img alt=""></div>
    <div class="cb">
      <div class="ct"></div><div class="cu mono"></div>
      <div class="tags"></div>
      <div class="cbtn"><button class="btn-ghost" data-act="save">Save</button><button class="btn-ghost" data-act="copy">Copy top</button></div>
    </div>`;
  card.querySelector('img').src = page.thumbUrl;
  card.querySelector('.ct').textContent = `${pad2(page.idx)} · ${page.title}`;
  let path = page.url; try { const u = new URL(page.url); path = u.host + u.pathname + u.search; } catch { /* keep */ }
  card.querySelector('.cu').textContent = path;
  card.querySelector('.thumb').addEventListener('click', () => window.open(page.thumbUrl, '_blank'));
  card.querySelector('[data-act=save]').addEventListener('click', () => savePage(page));
  card.querySelector('[data-act=copy]').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    try { await copyBlob(page.shots[0].files[0].blob); b.textContent = 'Copied ✓'; }
    catch (err) { b.textContent = 'Copy failed'; log('Clipboard: ' + err.message); }
    setTimeout(() => (b.textContent = 'Copy top'), 1800);
  });
  page.card = card;
  $('#grid').appendChild(card);
  refreshCard(page);
}

function refreshCard(page) {
  const tags = page.card.querySelector('.tags');
  tags.innerHTML = '';
  for (const s of page.shots) {
    const t = document.createElement('span');
    t.className = 'tag';
    t.textContent = `${s.vp}px · ${s.files.length > 1 ? s.files.length + ' slices' : '1 image'}`;
    tags.appendChild(t);
    if (s.truncated) {
      const w = document.createElement('span');
      w.className = 'tag warn'; w.textContent = `cut at ${MAX_H} px`;
      tags.appendChild(w);
    }
  }
}

async function copyBlob(blob) {
  let b = blob;
  if (b.type !== 'image/png') {
    const bmp = await createImageBitmap(b);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, 0, 0);
    b = await c.convertToBlob({ type: 'image/png' });
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
}

function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function buildZip(list) {
  const z = new ZipBuilder();
  const manifest = { tool: 'Barium', created: new Date().toISOString(), format: cfg.fmt, scale: cfg.scale, pages: [] };
  for (const p of list) {
    const entry = { index: p.idx, url: p.url, title: p.title, captures: [] };
    for (const s of p.shots) {
      const names = [];
      for (let i = 0; i < s.files.length; i++) {
        const name = fileName(p, s, i);
        await z.add(name, s.files[i].blob);
        names.push({ file: name, width: s.files[i].w, height: s.files[i].h });
      }
      entry.captures.push({ viewport: s.vp, truncated: s.truncated, files: names });
    }
    manifest.pages.push(entry);
  }
  await z.add('barium-manifest.json', new Blob([JSON.stringify(manifest, null, 2)]));
  return z.build();
}

async function savePage(p) {
  const total = p.shots.reduce((n, s) => n + s.files.length, 0);
  if (total === 1) { saveBlob(p.shots[0].files[0].blob, fileName(p, p.shots[0], 0).split('/').pop()); return; }
  saveBlob(await buildZip([p]), `${pad2(p.idx)}-${p.slug}.zip`);
}

$('#dlAll').addEventListener('click', async () => {
  const btn = $('#dlAll');
  btn.disabled = true;
  try {
    const host = (() => { try { return new URL(cfg.url).hostname.replace(/^www\./, ''); } catch { return 'site'; } })();
    const d = new Date();
    const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
    saveBlob(await buildZip(pages.filter((p) => p.shots.length)), `barium-${host}-${stamp}.zip`);
  } catch (e) { banner('Could not build the ZIP: ' + e.message); }
  btn.disabled = false;
});
$('#stop').addEventListener('click', () => { stopped = true; $('#stop').disabled = true; setStatus('Stopping after the current step…'); log('Stop requested'); });

/* ───────────────────────── page mode ───────────────────────── */
async function runPage() {
  const tab = await chrome.tabs.get(cfg.tabId).catch(() => null);
  if (!tab) throw new Error('The tab you were on has been closed.');
  const dbg = new Dbg(cfg.tabId);
  activeDbgTab = cfg.tabId;
  await dbg.attach();
  let scroll = [0, 0];
  try {
    scroll = (await dbg.eval('[window.scrollX, window.scrollY]').catch(() => [0, 0])) || [0, 0];
    const page = newPage(tab.url, tab.title);
    for (let i = 0; i < cfg.vps.length; i++) {
      if (stopped) break;
      const vp = cfg.vps[i];
      setStatus(`Capturing at ${vp}px (${i + 1} of ${cfg.vps.length})…`);
      log(`Capturing ${tab.url} at ${vp}px`);
      setProgress(i / cfg.vps.length);
      const shot = await captureViewport(dbg, vp);
      addShot(page, shot);
      log(`  → ${shot.files.length} image(s), ${shot.cssH}px tall${shot.truncated ? ' (cut)' : ''}`);
      setProgress((i + 1) / cfg.vps.length);
    }
  } finally {
    await dbg.resetEmulation();
    await dbg.eval(`window.scrollTo(${+scroll[0] || 0}, ${+scroll[1] || 0})`).catch(() => {});
    await dbg.detach();
  }
}

/* ───────────────────────── site mode ───────────────────────── */
const stripIndex = (path) => path.replace(/\/(index|default|home)\.(html?|php|aspx?)$/i, '/');
const siteKey = (u) => { const x = new URL(u); return x.hostname.replace(/^www\./, '').toLowerCase() + stripIndex(x.pathname).replace(/\/+$/, '') + x.search; };

function normalize(raw, base) {
  let u;
  try { u = new URL(raw, base); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$)/i.test(k)) u.searchParams.delete(k);
  if (SKIP_EXT.test(u.pathname) || SKIP_PATH.test(u.pathname)) return null;
  return u.toString();
}

async function fetchText(u) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(u, { signal: ctrl.signal, credentials: 'omit' });
    return r.ok ? await r.text() : '';
  } catch { return ''; } finally { clearTimeout(t); }
}

async function sitemapUrls(origin) {
  const maps = [];
  const robots = await fetchText(origin + '/robots.txt');
  for (const m of robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)) maps.push(m[1]);
  maps.push(origin + '/sitemap.xml');
  const seenMaps = new Set();
  const out = [];
  async function walk(u, depth) {
    if (seenMaps.has(u) || seenMaps.size > 8) return;
    seenMaps.add(u);
    const xml = await fetchText(u);
    if (!xml) return;
    const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
    if (/<sitemapindex/i.test(xml)) { if (depth < 2) for (const l of locs.slice(0, 6)) await walk(l, depth + 1); }
    else out.push(...locs);
  }
  for (const m of [...new Set(maps)].slice(0, 3)) await walk(m, 0);
  return out.slice(0, 2000);
}

function navigate(tabId, url, timeout = 35000) {
  return new Promise((resolve) => {
    let done = false, seenLoading = false;
    const finish = (ok) => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(listener); clearTimeout(timer); resolve(ok); };
    const listener = (id, info) => {
      if (id !== tabId) return;
      if (info.status === 'loading') seenLoading = true;
      if (info.status === 'complete' && seenLoading) finish(true);
    };
    chrome.tabs.onUpdated.addListener(listener);
    const timer = setTimeout(() => finish(false), timeout);
    chrome.tabs.update(tabId, { url }).catch(() => finish(false));
  });
}

async function extractLinks(tabId) {
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => [...document.querySelectorAll('a[href]')].map((a) => ({
        h: a.href,
        p: a.closest('footer') ? 2 : a.closest('nav,header,[role="navigation"]') ? 0 : 1,
      })),
    });
    return res?.result || [];
  } catch { return []; }
}

async function runSite() {
  const start = new URL(cfg.url);
  const origin = start.origin;
  const siteHost = start.hostname.replace(/^www\./, '').toLowerCase();
  const sameSite = (u) => new URL(u).hostname.replace(/^www\./, '').toLowerCase() === siteHost;

  setStatus('Opening a capture window…');
  const win = await chrome.windows.create({ url: 'about:blank', type: 'normal', focused: false, width: 1280, height: 900 });
  workerWinId = win.id;
  const tabId = win.tabs?.[0]?.id ?? (await chrome.tabs.query({ windowId: win.id }))[0].id;
  if (studioWinId != null) chrome.windows.update(studioWinId, { focused: true }).catch(() => {});
  const dbg = new Dbg(tabId);
  activeDbgTab = tabId;
  await dbg.attach();

  const startUrl = normalize(cfg.url, cfg.url) || cfg.url;
  const primary = [{ url: startUrl, depth: 0 }];
  const secondary = [];
  const queued = new Set([siteKey(startUrl)]);
  const captured = new Set();
  let done = 0;

  if (cfg.useSitemap) {
    setStatus('Reading sitemap…');
    const found = await sitemapUrls(origin);
    for (const raw of found) {
      const u = normalize(raw, origin);
      if (!u || !sameSite(u)) continue;
      const k = siteKey(u);
      if (queued.has(k)) continue;
      queued.add(k); secondary.push({ url: u, depth: 1 });
    }
    log(`Sitemap: ${secondary.length} extra URL(s) found`);
  }

  try {
    while (!stopped && done < cfg.maxPages && (primary.length || secondary.length)) {
      const item = primary.length ? primary.shift() : secondary.shift();
      const label = item.url.replace(/^https?:\/\//, '');
      setStatus(`Page ${done + 1}: loading ${label}`);
      log(`Loading ${item.url}`);
      try {
        const ok = await navigate(tabId, item.url);
        let tab = await chrome.tabs.get(tabId);
        if (!ok && (!tab.url || tab.url === 'about:blank')) { log('  ✗ did not load, skipped'); continue; }
        await sleep(900);
        tab = await chrome.tabs.get(tabId);
        if (!/^https?:/.test(tab.url || '') || !sameSite(tab.url)) { log('  ✗ redirected off-site, skipped'); continue; }
        const key = siteKey(tab.url);
        if (captured.has(key)) { log('  ✗ duplicate after redirect, skipped'); continue; }
        captured.add(key); queued.add(key);

        if (item.depth < cfg.depth) {
          const links = (await extractLinks(tabId)).sort((a, b) => a.p - b.p);
          let added = 0;
          for (const l of links) {
            const u = normalize(l.h, tab.url);
            if (!u || !sameSite(u)) continue;
            const k = siteKey(u);
            if (queued.has(k)) continue;
            queued.add(k); primary.push({ url: u, depth: item.depth + 1 }); added++;
          }
          if (added) log(`  + ${added} link(s) queued`);
        }

        const page = newPage(tab.url, tab.title);
        const total = Math.min(cfg.maxPages, done + 1 + primary.length + secondary.length);
        for (let i = 0; i < cfg.vps.length; i++) {
          if (stopped) break;
          const vp = cfg.vps[i];
          setStatus(`Page ${done + 1} of ~${total}: ${vp}px · ${label}`);
          setProgress((done + i / cfg.vps.length) / total);
          const shot = await captureViewport(dbg, vp);
          addShot(page, shot);
          log(`  ${vp}px → ${shot.files.length} image(s)`);
        }
        await dbg.resetEmulation();
        done++;
        setProgress(done / Math.min(cfg.maxPages, done + primary.length + secondary.length));
      } catch (e) {
        if (!dbg.attached || /Detached|debugger/i.test(e.message)) throw e;
        log(`  ✗ failed: ${e.message}`);
        await dbg.resetEmulation().catch(() => {});
      }
    }
  } finally {
    await dbg.detach();
    if (workerWinId != null) { await chrome.windows.remove(workerWinId).catch(() => {}); workerWinId = null; }
  }
  if (!pages.some((p) => p.shots.length) && !stopped) throw new Error('No pages could be captured. The site may block automated loading.');
}

/* ───────────────────────── main ───────────────────────── */
chrome.debugger.onDetach.addListener((src, reason) => {
  if (src.tabId === activeDbgTab && !finished && reason === 'canceled_by_user') {
    stopped = true;
    log('Debugging was cancelled from Chrome\'s banner. Stopping.');
  }
});

async function main() {
  studioWinId = (await chrome.windows.getCurrent()).id;
  const { barium_job } = await chrome.storage.local.get('barium_job');
  if (!barium_job) {
    $('#title').textContent = 'Nothing to capture';
    setStatus('Click the Barium icon in your toolbar to start a capture.');
    setPill('', 'Idle'); $('#pill i').style.animation = 'none';
    return;
  }
  cfg = barium_job;
  await chrome.storage.local.remove('barium_job');
  let host = cfg.url;
  try { host = new URL(cfg.url).hostname.replace(/^www\./, ''); } catch { /* keep */ }
  $('#title').textContent = cfg.mode === 'site' ? `Capturing ${host}` : (cfg.title || host);
  document.title = `Barium · ${host}`;
  setPill('', 'Working');
  $('#stop').hidden = false;
  log(`Job: ${cfg.mode}, widths ${cfg.vps.join('/')}, ${cfg.scale}x, ${cfg.fmt}${cfg.slice ? ', sliced' : ''}`);

  try {
    if (cfg.mode === 'site') await runSite(); else await runPage();
    const n = pages.filter((p) => p.shots.length).length;
    $('#title').textContent = stopped ? `Stopped · ${n} page${n === 1 ? '' : 's'} captured` : `Done · ${n} page${n === 1 ? '' : 's'} captured`;
    setStatus(totalFiles ? `${totalFiles} image${totalFiles > 1 ? 's' : ''}, ${fmtBytes(totalBytes)}. Download the ZIP or save pages one by one.` : 'No images were captured.');
    setPill(stopped ? '' : 'done', stopped ? 'Stopped' : 'Complete');
    if (stopped) $('#pill i').style.animation = 'none';
    setProgress(stopped ? parseFloat($('#fill').style.width) / 100 : 1);
  } catch (e) {
    log('ERROR: ' + (e?.stack || e));
    banner(friendly(e));
    $('#title').textContent = 'Capture failed';
    setStatus(totalFiles ? 'Partial results are available below.' : 'Nothing was captured.');
    setPill('err', 'Error');
  } finally {
    finished = true;
    $('#stop').hidden = true;
    if (cfg.mode === 'page') { chrome.tabs.update(cfg.tabId, { active: true }).catch(() => {}); }
  }
}
main();
