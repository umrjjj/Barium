const DEFAULTS = {
  mode: 'page', vps: [1440], customVp: '', scale: 1, fmt: 'png',
  slice: true, autoscroll: true, hideFloating: false,
  maxPages: 20, depth: 2, useSitemap: true,
};
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
let state = { ...DEFAULTS };
let tab = null;
let capturable = false;

function fmtHost(u) { try { return new URL(u).host; } catch { return u || ''; } }

function customWidth() {
  const n = parseInt($('#customVp').value, 10);
  return n >= 320 && n <= 3840 ? n : null;
}
function chosenViewports() {
  const set = new Set(state.vps);
  const c = customWidth();
  if (c) set.add(c);
  return [...set].sort((a, b) => b - a);
}

function render() {
  document.body.classList.toggle('site-mode', state.mode === 'site');
  $$('.seg').forEach((seg) => {
    const g = seg.dataset.group;
    seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(state[g]) === b.dataset.value));
  });
  $$('.chip').forEach((c) => c.classList.toggle('on', state.vps.includes(+c.dataset.vp)));
  ['slice', 'autoscroll', 'hideFloating', 'useSitemap'].forEach((k) => ($('#' + k).checked = !!state[k]));
  $('#maxPages').value = state.maxPages;
  if (document.activeElement !== $('#customVp')) $('#customVp').value = state.customVp || '';

  const vps = chosenViewports();
  $('#goText').textContent = state.mode === 'site' ? 'Capture whole site' : 'Capture page';
  const per = vps.length;
  $('#summary').textContent = !per ? 'Choose at least one viewport'
    : state.mode === 'site'
      ? `Up to ${state.maxPages} pages × ${per} width${per > 1 ? 's' : ''} = ${state.maxPages * per} captures`
      : `${per} capture${per > 1 ? 's' : ''} · ${vps.join(' / ')} px`;
  $('#go').disabled = !capturable || !per;
}

function save() {
  state.customVp = $('#customVp').value;
  chrome.storage.local.set({ barium_settings: state });
}

async function init() {
  const stored = (await chrome.storage.local.get('barium_settings')).barium_settings;
  state = { ...DEFAULTS, ...(stored || {}) };

  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || '';
  capturable = /^https?:\/\//i.test(url) && !/^https?:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(url);
  $('#pTitle').textContent = tab?.title || 'No active tab';
  $('#pUrl').textContent = capturable ? fmtHost(url) + new URL(url).pathname : url || '';
  if (tab?.favIconUrl) $('#fav').src = tab.favIconUrl; else $('#fav').style.visibility = 'hidden';
  if (!capturable) {
    const n = $('#notice');
    n.hidden = false;
    n.textContent = 'Chrome blocks extensions on this kind of page (chrome://, the Web Store, new tab). Open a normal website and try again.';
  }
  render();
}

document.addEventListener('click', (e) => {
  const segBtn = e.target.closest('.seg button');
  if (segBtn) {
    const g = segBtn.parentElement.dataset.group;
    const v = segBtn.dataset.value;
    state[g] = ['scale', 'depth'].includes(g) ? +v : v;
    save(); render(); return;
  }
  const chip = e.target.closest('.chip');
  if (chip) {
    const v = +chip.dataset.vp;
    state.vps = state.vps.includes(v) ? state.vps.filter((x) => x !== v) : [...state.vps, v];
    save(); render();
  }
});
['slice', 'autoscroll', 'hideFloating', 'useSitemap'].forEach((k) =>
  $('#' + k).addEventListener('change', (e) => { state[k] = e.target.checked; save(); render(); }));
$('#maxPages').addEventListener('input', (e) => {
  state.maxPages = Math.max(1, Math.min(200, parseInt(e.target.value, 10) || 1)); save(); render();
});
$('#customVp').addEventListener('input', () => { save(); render(); });

$('#go').addEventListener('click', async () => {
  const vps = chosenViewports();
  if (!capturable || !vps.length) return;
  const job = {
    id: Date.now(), mode: state.mode, vps, scale: state.scale, fmt: state.fmt,
    slice: state.slice, autoscroll: state.autoscroll, hideFloating: state.hideFloating,
    maxPages: state.maxPages, depth: state.depth, useSitemap: state.useSitemap,
    tabId: tab.id, url: tab.url, title: tab.title || '',
  };
  await chrome.storage.local.set({ barium_job: job });
  await chrome.windows.create({ url: chrome.runtime.getURL('studio.html'), type: 'popup', width: 1080, height: 800, focused: true });
  window.close();
});

init();
