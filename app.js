import { makeZip, readZip } from './zip.js';
import { THEMES, currentTheme, setTheme, systemDark, themeId } from './reader/settings.js';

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
// w.qn: how many questions the sheet has. w.qs: the ones already solved.
const solved = w => w.status === 'done' ? Array.from({ length: w.qn || 0 }, (_, i) => i + 1) : (w.qs || []).filter(q => q <= (w.qn || 0));
const portion = w => w.status === 'doing' && solved(w).length ? `${Math.round(solved(w).length / w.qn * 100)}%` : '50%';
const label = w => w.status === 'doing' && solved(w).length ? `${solved(w).length} of ${w.qn}` : STATUS[w.status];
const SLOTS = { task: 'Exercise', sol: 'Solution' };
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
    c && h('button', { type: 'button', class: 'btn plain', style: 'margin:12px 0 0 -8px', onclick: safe(() => hwDlg(c)) }, 'Add homework without a file'),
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
      h('span', { class: 'meta soft small' }, h('span', {}, h('i', { class: 'dot', c: c.color }), h('bdi', {}, c.name)), label(w)));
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
      mine.length > 0 && h('span', { class: 'strip', 'aria-hidden': 'true' }, mine.map(w => h('i', { class: 'sq ' + w.status, style: `--p:${portion(w)}` }))));
  };
  draw();
  const zipPick = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true, onchange: safe(async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await restore(f); }) });
  return [
    h('div', { class: 'top' }, h('h1', {}, 'Homework'), courses.length > 0 && h('button', { class: 'btn main', onclick: () => courseDlg() }, 'New course')),
    courses.length ? hws.length > 5 && h('input', { type: 'search', dir: 'auto', placeholder: 'Search courses, topics and notes', 'aria-label': 'Search', value: query, oninput: e => { query = e.target.value; draw(); } })
      : h('div', { class: 'empty' }, h('p', {}, 'Add your first course, then give each homework its exercise sheet and your solution.'), h('button', { class: 'btn main', onclick: () => courseDlg() }, 'New course')),
    body,
    h('footer', {}, h('button', { class: 'btn plain', onclick: () => openDlg(h('h2', {}, 'Backup'),
      h('p', { style: 'margin-top:8px' }, 'Your files are stored only on this device. Save a backup now and then, or use one to move to another device.'),
      h('div', { class: 'lines', style: 'margin-top:12px' },
        courses.length > 0 && h('button', { class: 'line', onclick: safe(backup) }, 'Save backup'),
        h('button', { class: 'line', onclick: () => zipPick.click() }, 'Restore backup')),
      h('div', { class: 'end' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Close'))) }, 'Backup'), zipPick)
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
  const pick = picker(l => addHomework(c, l));
  const cells = h('div', { class: 'cells' }, shown.map(w =>
    h('button', { class: `cell ${w.status} ${w.review ? 'review' : ''}`, style: `--p:${portion(w)}`, c: c.color, 'aria-label': `Homework ${w.k}${w.title ? ', ' + w.title : ''}, ${label(w)}${w.review ? ', go over again' : ''}`, onclick: () => go('/h/' + w.id) },
      h('span', { class: 'n' }, String(w.k)), w.title && h('span', { class: 't', dir: 'auto' }, w.title), w.status === 'doing' && h('span', { class: 's' }, label(w)))),
    filter === 'all' && h('button', { class: 'cell add', onclick: () => pick.click() }, 'Add homework'));
  return [
    h('button', { class: 'btn plain back', onclick: () => go('/') }, '‹ All courses'),
    h('div', { class: 'top' }, h('div', {}, h('h1', { dir: 'auto' }, c.name), c.semester && h('p', { class: 'soft', dir: 'auto' }, c.semester)), h('button', { class: 'btn', onclick: () => courseDlg(c) }, 'Edit')),
    (hws.length > 5 || filter !== 'all') && seg({ all: 'All', open: 'Not done', review: 'Go over again' }, filter, v => { filter = v; render(); }),
    cells, pick,
    !shown.length && filter !== 'all' && h('p', { class: 'empty' }, filter === 'open' ? 'Everything here is done.' : 'Nothing marked to go over again.')
  ];
}
function seg(opts, cur, fn, cls = '') {
  return h('div', { class: 'seg ' + cls, role: 'group' }, Object.entries(opts).map(([v, t]) => h('button', { 'aria-pressed': String(v === cur), onclick: () => fn(v) }, t)));
}

/* ---------- Homework: opens straight on the file, everything else is in the menu ---------- */
let tab = 'task', tabFor = null;
const places = new Map(); // where each side was left, while the app is open
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
async function homework(id) {
  const w = await get('hws', id);
  const c = w && await get('courses', w.courseId);
  if (!c) { go('/'); return []; }
  if (tabFor !== id) { tab = 'task'; tabFor = id; }
  const files = (await all('files')).filter(f => f.hwId === id).sort((a, b) => a.order - b.order);
  const of = s => files.filter(f => f.slot === s);
  // Re-read before saving so quick edits to different fields don't overwrite each other.
  const save = async patch => { const cur = await get('hws', id); if (cur) { Object.assign(w, patch); await write([['hws', { ...cur, ...patch }]]); } };
  const wide = matchMedia('(min-width: 900px)').matches, sides = Object.keys(SLOTS);
  const stages = h('div', { class: 'stages' }), opened = {};
  const show = s => {
    tab = s;
    if (send && !wide) send.style.visibility = of(s).length ? '' : 'hidden';
    for (const k of wide ? sides : [s]) if (!opened[k]) stages.append(opened[k] = stage(c, w, k, of(k), save));
    for (const k in opened) opened[k].classList.toggle('off', !wide && k !== s);
  };
  const sw = seg({ ...SLOTS, task: `${SLOTS.task} ${w.k}` }, tab, s => { [...sw.children].forEach((b, i) => b.setAttribute('aria-pressed', String(sides[i] === s))); show(s); });
  const done = h('button', { class: 'icon check', 'aria-label': 'Done', 'aria-pressed': String(w.status === 'done'), onclick: safe(async () => {
    await save({ status: w.status !== 'done' ? 'done' : of('sol').length || w.qs?.length ? 'doing' : 'todo' });
    showDone();
    toast(w.status === 'done' ? `Homework ${w.k} is done.` : `Homework ${w.k} is open again.`);
  }) }, '✓');
  const showDone = () => done.setAttribute('aria-pressed', String(w.status === 'done'));
  const mark = async (qn, qs) => {
    qs = qs.filter(q => q <= qn);
    const any = qs.length || solved(w).length; // changing the count alone doesn't change the status
    await save({ qn, qs, ...(any && { status: qs.length && qs.length === qn ? 'done' : qs.length || of('sol').length ? 'doing' : 'todo' }) });
    showDone();
  };
  const more = h('button', { class: 'icon', 'aria-label': 'More', onclick: () => moreDlg(c, w, save, mark, opened[tab]?.current) }, '⋯');
  // Shares the side being looked at, for example to send the exercise to an iPad.
  const send = touch && h('button', { class: 'icon', 'aria-label': 'Share', onclick: safe(() => opened[tab]?.share?.()) });
  if (send) send.innerHTML = SHARE_ICON;
  const up = '#/c/' + c.id;
  const bar = h('header', { class: 'bar' },
    h('button', { class: 'icon', 'aria-label': 'Back', onclick: () => cameFrom === up || cameFrom === '#/' ? history.back() : go('/c/' + c.id) }, '‹'),
    wide ? h('b', { dir: 'auto' }, `Homework ${w.k}${w.title ? ': ' + w.title : ''}`) : sw,
    h('div', { class: 'icons' }, send, done, more));
  // Pages can only be laid out once the screen is in place.
  setTimeout(() => { if (stages.isConnected) show(tab); });
  return [bar, stages];
}
/* Page color, shared by all homework */
const views = new Set();
function paintPages() {
  const t = currentTheme(), root = document.documentElement.style;
  root.setProperty('--page', t.bg); root.setProperty('--gap', t.dark ? '#454d57' : '#6b7480');
  for (const v of views) v.configure();
}
systemDark.addEventListener('change', paintPages);
paintPages();
function pageColors() {
  const row = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Page color' }, Object.entries(THEMES).map(([id, t]) =>
    h('button', { 'aria-label': t.name, title: t.name, 'aria-pressed': String(id === themeId()), style: `background:${t.bg}`, onclick: e => {
      setTheme(id); paintPages();
      for (const b of row.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    } })));
  return row;
}
// One button per question; + and − correct the number of questions.
function questions(w, mark) {
  const count = h('span', { class: 'soft small' }), chips = h('div', { class: 'chips' });
  const change = (qn, qs) => safe(async () => { await mark(qn, qs); draw(); })();
  const less = h('button', { class: 'icon', 'aria-label': 'One question fewer', onclick: () => change(w.qn - 1, solved(w)) }, '−');
  const draw = () => {
    const n = w.qn || 0, on = solved(w);
    count.textContent = n ? `${on.length} of ${n}` : 'Tap + for each question';
    less.disabled = !n;
    chips.replaceChildren(...Array.from({ length: n }, (_, i) => i + 1).map(q => h('button', { class: 'chip', 'aria-label': `Question ${q}`, 'aria-pressed': String(on.includes(q)),
      onclick: () => { const now = solved(w); change(w.qn, now.includes(q) ? now.filter(x => x !== q) : [...now, q].sort((a, b) => a - b)); } }, String(q))));
  };
  draw();
  return h('section', { class: 'qs', 'aria-label': 'Questions solved' },
    h('div', { class: 'qhead' }, h('b', {}, 'Solved'), count, less, h('button', { class: 'icon', 'aria-label': 'One question more', onclick: () => change((w.qn || 0) + 1, solved(w)) }, '+')), chips);
}
function moreDlg(c, w, save, mark, file) {
  let timer;
  const notes = h('textarea', { dir: 'auto', 'aria-label': 'Notes', placeholder: 'Notes: what was hard, what to remember', value: w.notes || '', oninput: () => { clearTimeout(timer); timer = setTimeout(flush, 400); } });
  const flush = safe(async () => { clearTimeout(timer); if (notes.value !== (w.notes || '')) await save({ notes: notes.value }); });
  dlg.addEventListener('close', flush, { once: true });
  const again = h('button', { class: 'line', 'aria-pressed': String(!!w.review), onclick: safe(async () => { await save({ review: !w.review }); again.setAttribute('aria-pressed', String(w.review)); }) }, 'Go over again');
  const line = (text, fn, cls = '') => h('button', { class: 'line ' + cls, onclick: safe(async () => { await flush(); await fn(); }) }, text);
  const pick = picker(l => { dlg.close(); return addFiles(w.id, file.slot, l); });
  const share = file && shareable(c, w, file);
  const side = file && (file.slot === 'sol' ? 'solution' : 'exercise');
  openDlg(h('div', { class: 'top', style: 'margin-bottom:8px' }, h('h2', { dir: 'auto' }, `Homework ${w.k}${w.title ? ': ' + w.title : ''}`), h('button', { class: 'icon', 'aria-label': 'Close', style: 'margin:-8px -8px 0 0', onclick: () => dlg.close() }, '✕')),
    questions(w, mark),
    pageColors(),
    h('div', { class: 'lines' }, again,
      !touch && file && line(`Download ${side}`, share),
      file && line(`Add pages to ${side}`, () => pick.click()),
      file && line(`Remove ${side}`, () => confirmDlg(`Remove ${side}?`, `“${file.name}” will be deleted from this homework.`, 'Remove', async () => { await write([], [['files', file.id], ['blobs', file.id]]); await render(); }), 'danger'),
      line('Number, topic or delete', () => hwDlg(c, w))),
    notes, pick);
}
// Phones offer the camera, photos and files from this one control.
function picker(fn) {
  return h('input', { type: 'file', accept: 'application/pdf,image/*', multiple: true, hidden: true, onchange: safe(async e => {
    const list = [...e.target.files]; e.target.value = '';
    if (list.length) await fn(list);
  }) });
}
const usable = list => {
  const ok = list.filter(f => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (ok.length < list.length) toast(ok.length ? 'Some files were skipped. Only PDFs and images can be added.' : 'Choose a PDF or an image.');
  return ok;
};
async function filePuts(hwId, slot, f, order) {
  const id = uid(), buf = await f.arrayBuffer();
  return [['files', { id, hwId, slot, name: f.name || 'Photo.jpg', type: f.type || 'application/pdf', size: buf.byteLength, order }], ['blobs', { id, buf }]];
}
// One homework per chosen file. The number in the name ("Exercise 3.pdf") becomes its number when it's free.
async function addHomework(c, list) {
  const files = usable(list);
  if (!files.length) return;
  const used = new Set((await all('hws')).filter(x => x.courseId === c.id).map(x => x.k));
  const named = files.map(f => {
    const name = f.name.replace(/\.[^.]*$/, ''), all = name.match(/\d+/g) || [];
    const n = +(name.match(/(?:תרגיל|תרגול|גיליון|מטלה|exercise|homework|sheet|hw|ex)[\s_.-]*(\d+)/i)?.[1] ?? (all.length === 1 ? all[0] : 0));
    return n > 0 && n < 100 ? n : null;
  });
  const nums = named.map(n => { if (n == null || used.has(n)) return null; used.add(n); return n; });
  let last;
  for (const [i, f] of files.entries()) {
    let k = nums[i];
    if (k == null) { k = Math.max(0, ...used) + 1; used.add(k); }
    last = { id: uid(), courseId: c.id, k, title: '', status: 'todo', review: false, notes: '', created: Date.now() + i };
    await write([['hws', last], ...await filePuts(last.id, 'task', f, Date.now())]);
  }
  navigator.storage?.persist?.().catch(() => {});
  if (files.length === 1) go('/h/' + last.id); else { await render(true); toast(`${files.length} homework added.`); }
}
// Ctrl+V or ⌘V on a computer. There is no Paste button because iPhone gives web pages copied images but never PDFs.
document.addEventListener('paste', safe(async e => {
  const [, kind, id] = location.hash.slice(1).split('/');
  const list = [...(e.clipboardData?.files || [])];
  if (kind !== 'h' || dlg.open || !list.length) return;
  e.preventDefault();
  await addFiles(id, document.querySelector('.stage:hover')?.dataset.slot || tab, list);
}));
// Dropping works on computers, and on iPhone when a file is dragged over from another app.
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', safe(async e => {
  const list = [...(e.dataTransfer?.files || [])];
  if (!list.length) return;
  e.preventDefault();
  const [, kind, id] = location.hash.slice(1).split('/');
  if (kind === 'h' && !dlg.open) await addFiles(id, e.target.closest?.('.stage')?.dataset.slot || tab, list);
}));
async function addFiles(hwId, slot, list) {
  const ok = usable(list), base = Date.now();
  if (!ok.length) return;
  for (const [i, f] of ok.entries()) await write(await filePuts(hwId, slot, f, base + i));
  if (slot === 'sol') { const w = await get('hws', hwId); if (w.status === 'todo') await write([['hws', { ...w, status: 'doing' }]]); }
  navigator.storage?.persist?.().catch(() => {});
  await render();
}
// Read the file before it's asked for: iPhone only opens the share sheet right after a tap.
// The name says what it is once it lands on another device, e.g. "Algebra - Exercise 5.pdf".
function shareable(c, w, f) {
  const ext = f.name.match(/\.[a-z0-9]{2,5}$/i)?.[0] || (f.type === 'application/pdf' ? '.pdf' : '.jpg');
  const ready = get('blobs', f.id).then(b => new Blob([b.buf], { type: f.type }));
  ready.catch(() => {}); // reported when the button is tapped
  return async () => deliver(await ready, `${clean(c.name)} - ${SLOTS[f.slot]} ${w.k}${ext}`);
}
const SHARE_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg>';
function stage(c, w, slot, files, save) {
  const count = h('span', { class: 'count' }), key = w.id + slot;
  const el = h('section', { class: 'stage', 'data-slot': slot, 'aria-label': SLOTS[slot] });
  if (!files.length) {
    const pick = picker(l => addFiles(w.id, slot, l)), cam = picker(l => addFiles(w.id, slot, l));
    cam.setAttribute('accept', 'image/*'); cam.setAttribute('capture', 'environment');
    el.classList.add('blank');
    el.append(h('div', {}, h('p', {}, slot === 'sol' ? 'No solution yet' : 'No exercise yet'),
      h('button', { class: 'btn main', onclick: () => pick.click() }, slot === 'sol' ? 'Add solution' : 'Add exercise'),
      touch && !isIOS && h('button', { class: 'btn', onclick: () => cam.click() }, 'Take photo'), pick, cam));
    return el;
  }
  el.append(h('p', { class: 'wait' }, 'Opening…'), count);
  el.current = files[0];
  const ready = new Map(), prepare = f => ready.get(f.id) || ready.set(f.id, shareable(c, w, f)).get(f.id);
  if (touch) prepare(files[0]);
  el.share = () => prepare(el.current)();
  el.addEventListener('pointerdown', () => { tab = slot; });
  let book, view, closed = false;
  cleanup.push(() => { closed = true; views.delete(view); view?.close(); view?.remove(); book?.destroy(); });
  (async () => {
    const [{ openFiles }, { settings }] = await Promise.all([import('./reader/document.js'), import('./reader/settings.js')]);
    book = await openFiles(files, async f => (await get('blobs', f.id)).buf);
    if (closed) return book.destroy();
    if (book.failed.length) toast(`${book.failed[0].file.name}: ${book.failed[0].error.message}`);
    if (!book.doc.numPages) { el.querySelector('.wait').textContent = 'This can’t be shown here. Use ⋯ to open it in another app.'; return; }
    if (slot === 'task' && w.qn == null) import('./reader/questions.js').then(m => m.countQuestions(book.doc)).then(n => { if (!closed && w.qn == null) return save({ qn: n }); }).catch(console.warn);
    settings.pdfCrop = innerWidth < 700 && slot === 'task' && book.typed;
    view = document.createElement('folio-pdf');
    view.tabIndex = 0;
    el.prepend(view);
    await view.open(book, null);
    if (closed) return;
    view.addEventListener('relocate', ({ detail: d }) => {
      places.set(key, d.cfi);
      count.textContent = `${d.page + 1} of ${book.doc.numPages}`;
      const on = [...book.starts].filter(([, p]) => p <= d.page).pop();
      el.current = files.find(f => f.id === on?.[0]) || el.current;
    });
    tapping(view);
    await view.init({ lastLocation: places.get(key) });
    if (closed) return;
    views.add(view);
    el.querySelector('.wait').remove();
    if (!touch) el.append(h('div', { class: 'zoom' }, [['−', 'Zoom out', 1 / 1.4], ['+', 'Zoom in', 1.4]].map(([t, n, k]) =>
      h('button', { class: 'btn', 'aria-label': n, onclick: () => { const b = view.getBoundingClientRect(); view.zoomTo(view.zoom * k, b.left + b.width / 2, b.top + b.height / 2); } }, t))));
  })().catch(e => { console.error(e); if (!closed) { const p = el.querySelector('.wait'); if (p) p.textContent = 'This file couldn’t be opened. ' + (e.message || ''); } });
  return el;
}
// Double tap zooms, a single tap follows a link. Read from touches because iOS doesn't always send clicks here.
function tapping(view) {
  let from, last = null, lastTouch = -1e4;
  const tap = (x, y, t) => {
    if (last && t - last.t < 320 && Math.hypot(x - last.x, y - last.y) < 30) { last = null; return view.toggleZoom(x, y); }
    last = { x, y, t };
    const l = view.linkAt(x, y);
    if (l?.dest) view.goTo(l);
    else if (/^https?:/i.test(l?.url ?? '')) window.open(l.url, '_blank', 'noopener');
  };
  view.addEventListener('touchstart', e => { const t = e.changedTouches[0]; from = e.touches.length > 1 ? null : { x: t.clientX, y: t.clientY, t: e.timeStamp }; }, { passive: true });
  view.addEventListener('touchend', e => {
    lastTouch = e.timeStamp;
    const t = e.changedTouches[0], f = from; from = null;
    if (!f || e.timeStamp - f.t > 350 || Math.hypot(t.clientX - f.x, t.clientY - f.y) > 10 || getSelection()?.type === 'Range') return;
    if (e.cancelable) e.preventDefault();
    tap(t.clientX, t.clientY, e.timeStamp);
  }, { passive: false });
  view.addEventListener('click', e => { if (e.timeStamp - lastTouch > 800 && getSelection()?.type !== 'Range') tap(e.clientX, e.clientY, e.timeStamp); });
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
    const dir = `${clean(c.name)}/Homework ${w.k}/${f.slot === 'sol' ? 'My solution' : 'Exercise'}/`, nm = clean(f.name);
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
let cleanup = [], turn = 0, cameFrom = null;
const scrolls = new Map(); // so going back returns to the same spot in a list
history.scrollRestoration = 'manual';
async function render(keep = false) {
  const me = ++turn, y = scrollY;
  const old = cleanup; cleanup = [];
  await Promise.all(old.map(f => f()));
  const [, kind, id] = location.hash.slice(1).split('/');
  try {
    const kids = await (kind === 'c' ? course(id) : kind === 'h' ? homework(id) : home());
    if (me !== turn) return;
    document.body.classList.toggle('reading', kind === 'h');
    $('#app').className = kind === 'h' ? 'reader' : '';
    $('#app').replaceChildren(...kids.filter(Boolean));
    scrollTo(0, keep === true ? y : typeof keep === 'number' ? keep : 0);
  } catch (e) {
    document.body.classList.remove('reading'); $('#app').className = '';
    $('#app').replaceChildren(h('div', { class: 'empty' }, 'Your homework couldn’t be loaded. Storage may be blocked, for example in a private window. Open the app in a normal window and try again.'));
    console.error(e);
  }
}
addEventListener('hashchange', e => {
  const from = new URL(e.oldURL).hash || '#/', to = location.hash || '#/', depth = x => x.startsWith('#/h/') ? 2 : x.startsWith('#/c/') ? 1 : 0;
  cameFrom = from; scrolls.set(from, scrollY);
  if (dlg.open) dlg.close();
  const back = depth(to) < depth(from);
  if (!back && depth(to) < 2) filter = 'all';
  render(back ? scrolls.get(to) || 0 : 0);
});
addEventListener('pagehide', () => cleanup.length && document.activeElement?.blur?.());
render();
// Get the PDF reader ready in the background so the first homework opens quickly.
setTimeout(() => import('./reader/document.js').catch(() => {}), 600);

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
