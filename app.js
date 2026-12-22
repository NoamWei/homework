import { makeZip, readZip } from './zip.js';

/* ---------- Storage: everything lives in this browser (IndexedDB) ---------- */
const wrap = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let dbp;
function db() {
  return dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open('homework', 1);
    r.onupgradeneeded = () => {
      for (const s of ['courses', 'hws', 'files', 'blobs']) r.result.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
const all = async s => wrap((await db()).transaction(s).objectStore(s).getAll());
const get = async (s, id) => wrap((await db()).transaction(s).objectStore(s).get(id));
// One transaction for all writes, so a file and its contents are saved together or not at all.
async function write(puts = [], dels = []) {
  const t = (await db()).transaction(['courses', 'hws', 'files', 'blobs'], 'readwrite');
  for (const [s, v] of puts) t.objectStore(s).put(v);
  for (const [s, id] of dels) t.objectStore(s).delete(id);
  return new Promise((ok, no) => {
    t.oncomplete = () => ok();
    t.onabort = t.onerror = () => no(t.error);
  });
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/* ---------- Small helpers ---------- */
const $ = s => document.querySelector(s);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'c') e.style.setProperty('--c', v);
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  // Re-opening the popover keeps messages above any open dialog.
  if (t.showPopover) { try { t.hidePopover(); } catch {} t.showPopover(); }
  t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3500);
}
function fail(e) {
  console.error(e);
  toast(e?.name === 'QuotaExceededError' ? 'This device is out of storage. Free some space and try again.' : 'That didn’t work: ' + (e?.message || e));
}
const safe = fn => async (...a) => { try { await fn(...a); } catch (e) { fail(e); } };
const go = p => { location.hash = p; };
const COLORS = [['Blue', '#2f5fd0'], ['Teal', '#0f766e'], ['Green', '#3f7a2a'], ['Orange', '#b4540a'], ['Red', '#b93434'], ['Pink', '#ad3a78'], ['Purple', '#7446b8'], ['Gray', '#5a6678']];
const STATUS = { todo: 'To do', doing: 'In progress', done: 'Done' };
const SLOTS = { task: 'Exercise', sol: 'My solution' };
const byK = (a, b) => a.k - b.k || a.created - b.created;
const touch = matchMedia('(pointer: coarse)').matches;

/* ---------- Dialogs ---------- */
const dlg = $('#dlg');
function openDlg(...kids) { dlg.replaceChildren(...kids); dlg.showModal(); }
function confirmDlg(title, text, action, fn) {
  openDlg(h('h2', {}, title), h('p', { style: 'margin-top:8px' }, text),
    h('div', { class: 'end' },
      h('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn danger', style: 'margin:0', onclick: safe(async () => { await fn(); dlg.close(); }) }, action)));
}
function courseDlg(c) {
  let color = c?.color || COLORS[0][1];
  const name = h('input', { type: 'text', required: true, dir: 'auto', value: c?.name || '', placeholder: 'Linear Algebra' });
  const sem = h('input', { type: 'text', dir: 'auto', value: c?.semester || '', placeholder: 'Optional' });
  const colors = h('div', { class: 'colors', role: 'group', 'aria-label': 'Color' }, COLORS.map(([n, v]) =>
    h('button', { type: 'button', c: v, 'aria-label': n, 'aria-pressed': String(v === color), onclick: e => {
      color = v; for (const b of colors.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    } })));
  openDlg(h('form', { onsubmit: safe(async e => {
    e.preventDefault();
    if (!name.value.trim()) return name.focus();
    const v = { id: c?.id || uid(), created: c?.created || Date.now(), name: name.value.trim(), semester: sem.value.trim(), color };
    await write([['courses', v]]);
    dlg.close(); c ? render() : go('/c/' + v.id);
  }) },
    h('h2', {}, c ? 'Edit course' : 'New course'),
    h('label', { class: 'f' }, 'Name', name), h('label', { class: 'f' }, 'Semester', sem),
    h('div', { class: 'f', style: 'margin-top:14px;font-weight:600;font-size:.9rem' }, 'Color'), colors,
    h('div', { class: 'end' },
      c && h('button', { type: 'button', class: 'btn danger', onclick: () => confirmDlg('Delete course?', `This deletes “${c.name}” with all its homework and files. It can’t be undone.`, 'Delete course', async () => {
        const hws = (await all('hws')).filter(x => x.courseId === c.id);
        const ids = new Set(hws.map(x => x.id));
        const fs = (await all('files')).filter(f => ids.has(f.hwId));
        await write([], [['courses', c.id], ...hws.map(x => ['hws', x.id]), ...fs.flatMap(f => [['files', f.id], ['blobs', f.id]])]);
        go('/');
      }) }, 'Delete'),
      h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn main' }, c ? 'Save' : 'Add course'))));
  if (!c) name.focus();
}
async function hwDlg(course, w) {
  const mine = (await all('hws')).filter(x => x.courseId === course.id);
  const k = h('input', { type: 'number', min: 0, step: 1, required: true, inputmode: 'numeric', value: w ? w.k : Math.max(0, ...mine.map(x => x.k)) + 1 });
  const title = h('input', { type: 'text', dir: 'auto', value: w?.title || '', placeholder: 'Optional, e.g. Eigenvalues' });
  openDlg(h('form', { onsubmit: safe(async e => {
    e.preventDefault();
    const num = Number(k.value);
    if (mine.some(x => x.k === num && x.id !== w?.id)) return toast(`Homework ${num} already exists in this course.`);
    const v = { status: 'todo', review: false, notes: '', created: Date.now(), ...(w && await get('hws', w.id)), id: w?.id || uid(), courseId: course.id, k: num, title: title.value.trim() };
    await write([['hws', v]]);
    dlg.close(); w ? render() : go('/h/' + v.id);
  }) },
    h('h2', {}, w ? 'Edit homework' : 'New homework'),
    h('label', { class: 'f' }, 'Number', k), h('label', { class: 'f' }, 'Topic', title),
    h('div', { class: 'end' },
      w && h('button', { type: 'button', class: 'btn danger', onclick: () => confirmDlg('Delete homework?', `This deletes Homework ${w.k} and its files. It can’t be undone.`, 'Delete homework', async () => {
        const fs = (await all('files')).filter(f => f.hwId === w.id);
        await write([], [['hws', w.id], ...fs.flatMap(f => [['files', f.id], ['blobs', f.id]])]);
        go('/c/' + course.id);
      }) }, 'Delete'),
      h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn main' }, w ? 'Save' : 'Add homework'))));
}

/* ---------- Home ---------- */
let query = '';
async function home() {
  const [courses, hws] = await Promise.all([all('courses'), all('hws')]);
  courses.sort((a, b) => a.created - b.created);
  const cmap = new Map(courses.map(c => [c.id, c]));
  const hwItem = w => {
    const c = cmap.get(w.courseId);
    return h('button', { class: 'item', onclick: () => go('/h/' + w.id) },
      h('b', { dir: 'auto' }, `Homework ${w.k}${w.title ? ': ' + w.title : ''}`),
      h('span', { class: 'meta soft small' }, h('span', {}, h('i', { class: 'dot', c: c.color }), h('bdi', {}, c.name)), STATUS[w.status]));
  };
  const body = h('div');
  const draw = () => {
    const q = query.trim().toLowerCase();
    if (q) {
      const cs = courses.filter(c => `${c.name} ${c.semester}`.toLowerCase().includes(q));
      const ws = hws.filter(w => cmap.has(w.courseId) && q.split(/\s+/).every(t =>
        /^\d+$/.test(t) ? w.k === +t : `homework ${w.title} ${w.notes} ${cmap.get(w.courseId).name}`.toLowerCase().includes(t))).sort(byK);
      body.replaceChildren(cs.length + ws.length ? h('div', { class: 'list' }, cs.map(courseItem), ws.map(hwItem)) : h('p', { class: 'empty' }, 'Nothing matches that search.'));
      return;
    }
    const again = hws.filter(w => w.review && cmap.has(w.courseId)).sort(byK);
    body.replaceChildren(h('div', { class: 'list' }, courses.map(courseItem)),
      ...(again.length ? [h('h2', {}, 'Go over again'), h('div', { class: 'list', style: 'margin:0' }, again.map(hwItem))] : []));
  };
  const courseItem = c => {
    const mine = hws.filter(w => w.courseId === c.id).sort(byK);
    const done = mine.filter(w => w.status === 'done').length;
    return h('button', { class: 'item', c: c.color, onclick: () => go('/c/' + c.id) },
      h('b', { dir: 'auto' }, c.name),
      h('span', { class: 'meta soft small' }, h('bdi', {}, c.semester || ''), mine.length ? `${done} of ${mine.length} done` : 'No homework yet'),
      mine.length > 0 && h('span', { class: 'strip', 'aria-hidden': 'true' }, mine.map(w => h('i', { class: 'sq ' + w.status }))));
  };
  draw();
  const picker = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true, onchange: safe(async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await restore(f); }) });
  return [
    h('div', { class: 'top' }, h('h1', {}, 'Homework'), courses.length > 0 && h('button', { class: 'btn main', onclick: () => courseDlg() }, 'New course')),
    courses.length ? h('input', { type: 'search', dir: 'auto', placeholder: 'Search courses, topics and notes', 'aria-label': 'Search', value: query, oninput: e => { query = e.target.value; draw(); } })
      : h('div', { class: 'empty' }, h('p', {}, 'Add your first course, then give each homework its exercise sheet and your solution.'), h('button', { class: 'btn main', onclick: () => courseDlg() }, 'New course')),
    body,
    h('footer', {}, h('p', { class: 'small soft' }, 'Your files are stored only on this device. Save a backup now and then, or use one to move to another device.'),
      h('div', { class: 'row', style: 'margin-top:8px' },
        courses.length > 0 && h('button', { class: 'btn', onclick: safe(backup) }, 'Save backup'),
        h('button', { class: 'btn', onclick: () => picker.click() }, 'Restore backup'), picker))
  ];
}

/* ---------- Course ---------- */
let filter = 'all';
async function course(id) {
  const c = await get('courses', id);
  if (!c) { go('/'); return []; }
  const hws = (await all('hws')).filter(w => w.courseId === id).sort(byK);
  const has = (w, f) => f === 'all' || (f === 'open' ? w.status !== 'done' : w.review);
  const shown = hws.filter(w => has(w, filter));
  const cells = h('div', { class: 'cells' }, shown.map(w =>
    h('button', { class: `cell ${w.status} ${w.review ? 'review' : ''}`, c: c.color, 'aria-label': `Homework ${w.k}${w.title ? ', ' + w.title : ''}, ${STATUS[w.status]}${w.review ? ', go over again' : ''}`, onclick: () => go('/h/' + w.id) },
      h('span', { class: 'n' }, String(w.k)), w.title && h('span', { class: 't', dir: 'auto' }, w.title), h('span', { class: 's' }, STATUS[w.status]))),
    filter === 'all' && h('button', { class: 'cell add', onclick: () => hwDlg(c) }, 'Add homework'));
  return [
    h('button', { class: 'btn plain back', onclick: () => go('/') }, '‹ All courses'),
    h('div', { class: 'top' }, h('div', {}, h('h1', { dir: 'auto' }, c.name), c.semester && h('p', { class: 'soft', dir: 'auto' }, c.semester)), h('button', { class: 'btn', onclick: () => courseDlg(c) }, 'Edit')),
    hws.length > 0 && seg({ all: 'All', open: 'Not done', review: 'Go over again' }, filter, v => { filter = v; render(); }),
    cells,
    !shown.length && filter !== 'all' && h('p', { class: 'empty' }, filter === 'open' ? 'Everything here is done.' : 'Nothing marked to go over again.')
  ];
}
function seg(opts, cur, fn, cls = '') {
  return h('div', { class: 'seg ' + cls, role: 'group' }, Object.entries(opts).map(([v, t]) => h('button', { 'aria-pressed': String(v === cur), onclick: () => fn(v) }, t)));
}

/* ---------- Homework: exercise beside my solution ---------- */
let tab = 'task', tabFor = null;
async function homework(id) {
  const w = await get('hws', id);
  const c = w && await get('courses', w.courseId);
  if (!c) { go('/'); return []; }
  if (tabFor !== id) { tab = 'task'; tabFor = id; }
  const files = (await all('files')).filter(f => f.hwId === id).sort((a, b) => a.order - b.order);
  // Re-read before saving so quick edits to different fields don't overwrite each other.
  const save = async patch => { const cur = await get('hws', id); if (cur) await write([['hws', { ...cur, ...patch }]]); };
  const setPressed = (g, i) => [...g.children].forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
  const stKeys = Object.keys(STATUS);
  const st = seg(STATUS, w.status, safe(async v => { await save({ status: v }); setPressed(st, stKeys.indexOf(v)); }));
  const mark = h('button', { class: 'btn mark', 'aria-pressed': String(!!w.review), onclick: safe(async () => { w.review = !w.review; await save({ review: w.review }); mark.setAttribute('aria-pressed', String(w.review)); }) }, 'Go over again');
  const panes = {};
  for (const slot of Object.keys(SLOTS)) panes[slot] = pane(id, slot, files.filter(f => f.slot === slot));
  const tabs = seg(SLOTS, tab, v => { tab = v; setPressed(tabs, Object.keys(SLOTS).indexOf(v)); showTab(); }, 'tabs');
  const showTab = () => { for (const s in panes) panes[s].classList.toggle('off', s !== tab); };
  showTab();
  let timer, pending = null;
  const flush = safe(async () => { clearTimeout(timer); if (pending != null) { const n = pending; pending = null; await save({ notes: n }); } });
  const notes = h('textarea', { dir: 'auto', 'aria-label': 'Notes', placeholder: 'What was hard, what to remember', value: w.notes || '', oninput: e => { pending = e.target.value; clearTimeout(timer); timer = setTimeout(flush, 400); }, onblur: flush });
  cleanup.push(flush);
  return [
    h('button', { class: 'btn plain back', onclick: () => go('/c/' + c.id) }, '‹ ', h('bdi', {}, c.name)),
    h('div', { class: 'top' }, h('div', {}, h('h1', {}, `Homework ${w.k}`), w.title && h('p', { class: 'soft', dir: 'auto' }, w.title)), h('button', { class: 'btn', onclick: safe(() => hwDlg(c, w)) }, 'Edit')),
    h('div', { class: 'row' }, st, mark), tabs,
    h('div', { class: 'panes' }, panes.task, panes.sol),
    h('div', { class: 'notes' }, h('h2', {}, 'Notes'), notes)
  ];
}
function pane(hwId, slot, files) {
  const onpick = safe(async e => {
    const list = [...e.target.files]; e.target.value = '';
    if (list.length) await addFiles(hwId, slot, list);
  });
  const pick = h('input', { type: 'file', accept: 'application/pdf,image/*', multiple: true, hidden: true, onchange: onpick });
  const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: onpick });
  return h('section', { class: 'pane', 'data-slot': slot, 'aria-label': SLOTS[slot] },
    h('h2', {}, SLOTS[slot]),
    h('div', { class: 'row' },
      h('button', { class: 'btn' + (files.length ? '' : ' main'), onclick: () => pasteDlg(hwId, slot) }, 'Paste'),
      h('button', { class: 'btn', onclick: () => pick.click() }, 'Add files'),
      touch && h('button', { class: 'btn', onclick: () => cam.click() }, 'Take photo'), pick, cam),
    files.map(fileView));
}
/* Pasting. The Paste button asks the browser to paste into a box and listens for the paste event.
   iPhone and iPad give web pages copied images but never copied PDFs. As a way round that, a small Apple
   shortcut can put a file on the clipboard as Base64 text, which we turn back into the file here. */
function fileFromText(text, name) {
  const t = (text || '').replace(/\s+/g, '');
  if (t.length < 100 || !/^[A-Za-z0-9+/]+={0,2}$/.test(t)) return null;
  const kind = [['JVBER', 'application/pdf', 'pdf'], ['/9j/', 'image/jpeg', 'jpg'], ['iVBORw0KGgo', 'image/png', 'png'], [/^.{5,6}(Z0eXB|mdHlw|ZnR5cG)/, 'image/heic', 'heic']]
    .find(([m]) => typeof m === 'string' ? t.startsWith(m) : m.test(t));
  if (!kind) return null;
  try { return new File([Uint8Array.from(atob(t), c => c.charCodeAt(0))], `${name}.${kind[2]}`, { type: kind[1] }); } catch { return null; }
}
function noFileDlg() {
  const { hwId, slot } = pasteInto;
  const pick = h('input', { type: 'file', accept: 'application/pdf,image/*', multiple: true, hidden: true, onchange: safe(async e => { const l = [...e.target.files]; dlg.close(); if (l.length) await addFiles(hwId, slot, l); }) });
  openDlg(h('h2', {}, 'No file came through'),
    touch ? h('div', { class: 'help' },
      h('p', {}, 'iPhone lets web apps paste copied photos, but not copied PDFs. You can add the file instead, or set up a shortcut once:'),
      h('ol', {}, ['In the Shortcuts app, make a new shortcut and add “Base64 Encode”, then “Copy to Clipboard”.', 'In its details, turn on “Show in Share Sheet”.', 'In WhatsApp or Files, share the PDF to that shortcut. Then come back here and tap Paste.'].map(t => h('li', {}, t))))
      : h('p', { style: 'margin-top:8px' }, 'Copy the PDF or photo itself, not a link to it, or add it from your files.'),
    h('div', { class: 'end' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Close'), h('button', { class: 'btn main', onclick: () => pick.click() }, 'Add files'), pick));
}
let pasteInto = null;
function pasteDlg(hwId, slot) {
  const box = h('div', { class: 'pastebox', contenteditable: 'true', inputmode: 'none', role: 'textbox', 'aria-label': 'Paste here', 'data-hint': touch ? 'Press and hold here, then tap Paste' : 'Press Ctrl+V or ⌘V', onbeforeinput: e => e.preventDefault() });
  openDlg(h('h2', {}, `Paste into ${SLOTS[slot]}`), h('p', { class: 'soft', style: 'margin-top:8px' }, touch ? 'Copy a photo first, or share a PDF to your shortcut.' : 'Copy a PDF or photo first.'), box,
    h('div', { class: 'end' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel')));
  pasteInto = { hwId, slot };
  box.focus();
  // On iPhone this shows the system "Paste" bubble right away. Elsewhere it does nothing and the box stays open.
  try { document.execCommand('paste'); } catch {}
}
dlg.addEventListener('close', () => { pasteInto = null; });
document.addEventListener('paste', safe(async e => {
  const [, kind, id] = location.hash.slice(1).split('/');
  if (!dlg.open) pasteInto = null; // the close event can arrive late
  if (kind !== 'h' || (dlg.open && !pasteInto)) return;
  const d = e.clipboardData;
  let list = [...(d?.files || [])];
  if (!list.length) list = [...(d?.items || [])].filter(i => i.kind === 'file').map(i => i.getAsFile()).filter(Boolean);
  const at = pasteInto || { hwId: id, slot: document.querySelector('.pane:hover')?.dataset.slot || tab };
  if (!list.length) list = [fileFromText(d?.getData('text/plain'), SLOTS[at.slot])].filter(Boolean);
  if (!list.length) {
    if (pasteInto) { e.preventDefault(); noFileDlg(); }
    return; // ordinary text pasted into the notes
  }
  e.preventDefault();
  if (dlg.open) dlg.close();
  await addFiles(at.hwId, at.slot, list);
}));
// Dropping works on computers, and on iPhone when a file is dragged over from another app.
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', safe(async e => {
  const list = [...(e.dataTransfer?.files || [])];
  if (!list.length) return;
  e.preventDefault();
  const [, kind, id] = location.hash.slice(1).split('/');
  if (kind === 'h' && !dlg.open) await addFiles(id, e.target.closest?.('.pane')?.dataset.slot || tab, list);
}));
async function addFiles(hwId, slot, list) {
  const ok = list.filter(f => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (!ok.length) return toast('Choose a PDF or an image.');
  const base = Date.now();
  for (const [i, f] of ok.entries()) {
    const id = uid();
    const type = f.type || 'application/pdf';
    const buf = await f.arrayBuffer();
    await write([['files', { id, hwId, slot, name: f.name || 'Photo.jpg', type, size: buf.byteLength, order: base + i }], ['blobs', { id, buf }]]);
  }
  if (slot === 'sol') { const w = await get('hws', hwId); if (w.status === 'todo') await write([['hws', { ...w, status: 'doing' }]]); }
  navigator.storage?.persist?.().catch(() => {});
  if (ok.length < list.length) toast('Some files were skipped. Only PDFs and images can be added.');
  await render(true);
}
function fileView(f) {
  const body = h('div');
  const box = h('div', { class: 'file' },
    h('div', { class: 'head' }, h('span', { dir: 'auto', title: f.name }, f.name),
      h('button', { class: 'btn plain', 'aria-label': 'Save a copy of ' + f.name, onclick: safe(async () => { const b = await get('blobs', f.id); await deliver(new Blob([b.buf], { type: f.type }), f.name); }) }, touch ? 'Share' : 'Download'),
      h('button', { class: 'btn plain danger', 'aria-label': 'Remove ' + f.name, onclick: () => confirmDlg('Remove file?', `“${f.name}” will be deleted from this homework.`, 'Remove file', async () => { await write([], [['files', f.id], ['blobs', f.id]]); await render(true); }) }, 'Remove')), body);
  // Load the contents only when the file is about to be seen.
  whenSeen(box, async () => {
    try {
      const { buf } = await get('blobs', f.id);
      if (f.type.startsWith('image/')) {
        const url = URL.createObjectURL(new Blob([buf], { type: f.type }));
        cleanup.push(() => URL.revokeObjectURL(url));
        body.replaceChildren(h('img', { src: url, alt: f.name, onerror: () => body.replaceChildren(h('p', { class: 'soft small' }, 'This browser can’t show this image type. Use the button above to open it elsewhere.')) }));
      } else await showPdf(buf, body);
    } catch (e) { console.error(e); body.replaceChildren(h('p', { class: 'soft small' }, 'This file couldn’t be shown here. Use the button above to open it elsewhere.')); }
  });
  return box;
}
function whenSeen(el, fn) {
  const o = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { o.disconnect(); fn(); } }, { rootMargin: '400px' });
  o.observe(el); cleanup.push(() => o.disconnect());
}
let pdfjs;
async function showPdf(buf, body) {
  pdfjs ||= import('./vendor/pdf.js').then(m => { m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.js', document.baseURI).href; return m; });
  const lib = await pdfjs;
  const doc = await lib.getDocument({ data: new Uint8Array(buf), standardFontDataUrl: new URL('vendor/fonts/', document.baseURI).href, isEvalSupported: false }).promise;
  cleanup.push(() => doc.destroy());
  const first = (await doc.getPage(1)).getViewport({ scale: 1 });
  for (let n = 1; n <= doc.numPages; n++) {
    const slot = h('div', { class: 'page', style: `aspect-ratio:${first.width}/${first.height}` });
    body.append(slot);
    whenSeen(slot, async () => {
      try {
        const page = await doc.getPage(n), v1 = page.getViewport({ scale: 1 });
        // Render sharper than the screen so pinch-zoom stays readable.
        const v = page.getViewport({ scale: Math.min(2400, Math.max(slot.clientWidth, 300) * Math.max(devicePixelRatio, 2) * 1.25) / v1.width });
        const cv = h('canvas', { width: Math.floor(v.width), height: Math.floor(v.height), role: 'img', 'aria-label': `Page ${n} of ${doc.numPages}` });
        await page.render({ canvasContext: cv.getContext('2d'), viewport: v }).promise;
        slot.style.aspectRatio = 'auto'; slot.replaceChildren(cv);
      } catch (e) { if (slot.isConnected) console.error(e); }
    });
  }
}
async function deliver(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

/* ---------- Backup ---------- */
const clean = s => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_').trim().slice(0, 80) || '_';
async function backup() {
  toast('Preparing your backup…');
  const [courses, hws, files] = await Promise.all([all('courses'), all('hws'), all('files')]);
  const used = new Set(['backup.json']), entries = [], meta = [];
  for (const f of files) {
    const w = hws.find(x => x.id === f.hwId), c = w && courses.find(x => x.id === w.courseId), b = await get('blobs', f.id);
    if (!c || !b) continue;
    const dir = `${clean(c.name)}/Homework ${w.k}/${SLOTS[f.slot]}/`, nm = clean(f.name);
    let path = dir + nm;
    for (let i = 2; used.has(path.toLowerCase()); i++) path = `${dir}${i} ${nm}`;
    used.add(path.toLowerCase()); meta.push({ ...f, path }); entries.push([path, new Uint8Array(b.buf)]);
  }
  entries.unshift(['backup.json', new TextEncoder().encode(JSON.stringify({ app: 'homework', version: 1, courses, hws, files: meta }))]);
  const blob = makeZip(entries), d = new Date();
  const name = `homework-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`;
  // A fresh tap is needed because phones only allow sharing right after one.
  openDlg(h('h2', {}, 'Backup ready'), h('p', { style: 'margin-top:8px' }, `${(blob.size / 1048576).toFixed(1)} MB. Keep it somewhere other than this device, such as your cloud drive.`),
    h('div', { class: 'end' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn main', onclick: safe(async () => { if (await deliver(blob, name)) { dlg.close(); toast('Backup saved.'); } }) }, 'Save file')));
}
async function restore(file) {
  let data, zip;
  try {
    zip = await readZip(file);
    data = JSON.parse(new TextDecoder().decode(zip.get('backup.json')));
    if (data.app !== 'homework') throw 0;
  } catch { return toast('That file isn’t a backup from this app.'); }
  for (const f of data.files) if (!zip.has(f.path)) return toast('This backup is incomplete, so nothing was changed.');
  confirmDlg('Restore backup?', `This brings in ${data.courses.length} courses and ${data.hws.length} homework. Items you already have go back to how they were in the backup. Anything newer is kept.`, 'Restore', async () => {
    await write([...data.courses.map(c => ['courses', c]), ...data.hws.map(w => ['hws', w])]);
    for (const { path, ...f } of data.files) await write([['files', f], ['blobs', { id: f.id, buf: zip.get(path).slice().buffer }]]);
    toast('Backup restored.'); await render();
  });
}

/* ---------- Routing ---------- */
let cleanup = [], turn = 0;
async function render(keep = false) {
  const me = ++turn, y = scrollY;
  const old = cleanup; cleanup = [];
  await Promise.all(old.map(f => f()));
  const [, kind, id] = location.hash.slice(1).split('/');
  try {
    const kids = await (kind === 'c' ? course(id) : kind === 'h' ? homework(id) : home());
    if (me !== turn) return;
    $('#app').className = kind === 'h' ? 'wide' : '';
    $('#app').replaceChildren(...kids.filter(Boolean));
    scrollTo(0, keep === true ? y : 0);
  } catch (e) {
    $('#app').replaceChildren(h('div', { class: 'empty' }, 'Your homework couldn’t be loaded. Storage may be blocked, for example in a private window. Open the app in a normal window and try again.'));
    console.error(e);
  }
}
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); filter = location.hash.startsWith('#/h/') ? filter : 'all'; render(); });
addEventListener('pagehide', () => cleanup.length && document.activeElement?.blur?.());
render();

/* ---------- Updates ---------- */
async function updates() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const sw = navigator.serviceWorker;
  let updating = false;
  sw.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  // Leftovers of the first versions would make sw.js skip the Update button.
  for (const k of ['homework-60dc6640', 'homework-d6e84b0b']) await caches.delete(k);
  const reg = await sw.register('sw.js', { updateViaCache: 'none' });
  const offer = () => {
    if (!reg.waiting || !sw.controller || $('#update')) return;
    document.body.prepend(h('div', { id: 'update', role: 'status' }, h('span', {}, 'A new version is ready'),
      h('button', { class: 'btn main', onclick: safe(async () => {
        await Promise.all(cleanup.map(f => f())); // save notes still being typed
        updating = true;
        reg.waiting ? reg.waiting.postMessage('update') : location.reload();
      }) }, 'Update')));
  };
  const watch = w => w?.addEventListener('statechange', offer);
  offer(); watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg.installing));
  // An installed app is often resumed rather than reopened, so check then too.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
}
updates().catch(console.error);
