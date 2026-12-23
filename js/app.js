import { W, slideHeight, nameOf, layout, cropRect, drawPicture, drawFriend, drawPictureAnswer, drawSlide, hit, graphemes, votedFor, isBlank, captionStyle, setLight, topCover } from './slide.js';
import { GROUPS } from './questions.js';
import { countVisit, countSave } from './count.js';
import { findFace } from './faces.js';
import * as store from './store.js';
import { searchPictures, getPicture, loaded } from './search.js';
import { zipSync } from '../vendor/fflate.js';

const QUICK_EMOJI = ['😂', '😍', '😴', '😎', '🤷', '💀', '❤️', '🔥', '⚽', '🏀', '🎾', '🏊', '🎮', '📚', '🎬', '🎧', '🎤', '🎸',
  '🍕', '🍔', '🍜', '🍣', '🍰', '🥤', '☕', '🧋', '🚗', '🏎️', '✈️', '🏝️', '🏔️', '📱', '💸', '👑', '🐶', '🐱'];
const MAX_FRIENDS = 5, MAX_QUESTIONS = 20;

const $ = id => document.getElementById(id);
const uid = () => Array.from(crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join('');

/** Build an element. Text only ever goes in as text nodes or .value, never as HTML. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
}

/* ---------- state ---------- */

const blankAnswer = () => ({ kind: 'text', text: '', emoji: '', img: null, crop: null, whole: false, vote: null });
const newQuestion = (title, vote = false) => ({ id: uid(), title, vote, answers: Array.from({ length: MAX_FRIENDS }, blankAnswer) });
const freshState = () => ({
  count: 3,
  names: false,
  captions: 'outlined',
  friends: Array.from({ length: MAX_FRIENDS }, () => ({ name: '', img: null, crop: null })),
  questions: [], // people choose their own
});

const NO_QUESTION = newQuestion(''); // drawn in the preview until one is chosen
let state = freshState();
let current = 0;
let tab = 'friends';
const images = new Map(); // id -> decoded <img>, plus its object URL as .src

let saveTimer = 0, saving = Promise.resolve();
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
}
function flush() {
  if (!saveTimer) return saving;
  clearTimeout(saveTimer);
  saveTimer = 0;
  const copy = structuredClone(state);
  saving = saving.then(() => store.saveState(copy)).catch(cantSave);
  return saving;
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

function cantSave(err) {
  console.error(err);
  notice(err?.name === 'QuotaExceededError'
    ? 'This browser is out of storage space, so your latest changes will be lost if you close the page. Save your slides now.'
    : "This browser won't let the page keep your work, so it will be lost if you close or refresh. Save your slides before you leave.");
}
function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }

/* ---------- pictures ---------- */

async function decode(blob) {
  const img = new Image();
  const ready = loaded(img);
  img.src = URL.createObjectURL(blob);
  try { await ready; } catch (e) { URL.revokeObjectURL(img.src); throw e; }
  if (!img.naturalWidth) throw new Error('Picture has no size');
  return img;
}

function toCanvas(src, w, h, paint) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  paint ? paint(ctx, c) : ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Shrink big photos so storage and phones cope. The browser has already applied the photo's rotation. */
async function readPicture(file, maxSide) {
  const img = await decode(file);
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = toCanvas(img, img.naturalWidth * k, img.naturalHeight * k);
  URL.revokeObjectURL(img.src);
  return c;
}

/** Not canvas.toBlob(): Chrome holds that until the page is idle, which can add a second or more per picture. */
function toBlob(canvas, type, q) {
  const [head, data] = canvas.toDataURL(type, q).split(',');
  if (!data) throw new Error('Could not make the picture');
  return new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) });
}
const breathe = () => new Promise(r => setTimeout(r));

function hasClearPixels(canvas) {
  const s = toCanvas(canvas, 64, 64);
  const d = s.getContext('2d').getImageData(0, 0, 64, 64).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

/** Usable at once; encoding and storing it (about a second on a slow phone) happens behind the scenes. */
function keepPicture(canvas) {
  const id = uid();
  images.set(id, canvas);
  (async () => {
    await breathe();
    const blob = hasClearPixels(canvas) ? toBlob(canvas, 'image/png') : toBlob(canvas, 'image/jpeg', 0.9);
    const img = await decode(blob);
    if (!images.has(id)) return; // everything was cleared meanwhile
    images.set(id, img); // lighter on memory than the canvas
    await store.saveImage(id, blob);
  })().catch(cantSave);
  return id;
}

const usedImages = () => new Set([...state.friends, ...state.questions.flatMap(q => q.answers)].map(x => x.img).filter(Boolean));

let onPicked = null;
function pickPicture(then) {
  onPicked = then;
  $('file').value = '';
  $('file').click();
}
$('file').addEventListener('change', () => {
  const file = $('file').files[0];
  if (file && onPicked) onPicked(file);
});

/* ---------- preview ---------- */

const ctx = $('preview').getContext('2d');
let drawQueued = false;
function draw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    const n = state.questions.length, q = state.questions[current] || NO_QUESTION;
    drawSlide(ctx, state, q, images, true);
    document.documentElement.style.setProperty('--ratio', slideHeight(state.count) / W); // sizes the preview and Save pictures
    $('counter').textContent = n ? `${current + 1} of ${n}` : 'No questions';
    $('prev').disabled = $('next').disabled = n < 2;
    $('preview').setAttribute('aria-label', n ? `Slide ${current + 1}: ${q.title || 'no question yet'}` : 'Example slide, no question chosen yet');
  });
}
function changed() {
  save();
  draw();
}

function go(i, focusTitle) {
  const n = state.questions.length;
  current = n ? (i + n) % n : 0;
  if (tab === 'slides') renderPanel();
  draw();
  if (focusTitle) $('question')?.focus();
}
$('prev').onclick = () => go(current - 1);
$('next').onclick = () => go(current + 1);

let press = null;
$('preview').addEventListener('pointerdown', e => { press = { x: e.clientX, y: e.clientY }; });
$('preview').addEventListener('pointercancel', () => { press = null; });
$('preview').addEventListener('pointerup', e => {
  if (!press) return;
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  press = null;
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) return go(current + (dx < 0 ? 1 : -1));
  if (Math.hypot(dx, dy) > 12) return;
  const r = $('preview').getBoundingClientRect();
  const target = hit(state.count, (e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * slideHeight(state.count));
  if (target?.type === 'friend') editFriend(target.i);
  else if (target && !state.questions.length) chooseQuestions();
  else if (target?.type === 'answer') editAnswer(target.i);
  else if (target?.type === 'title') { if (tab !== 'slides') show('slides'); $('question').focus(); $('question').select(); }
});

/* ---------- tabs ---------- */

function show(name) {
  if (name !== tab) hideToast();
  tab = name;
  $('main').dataset.tab = name;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === name ? 'step' : 'false'));
  renderPanel();
  draw();
  scrollTo(0, 0);
}
document.querySelectorAll('.tabs button').forEach(b => { b.onclick = () => show(b.dataset.tab); });

function renderPanel() {
  exportRun++; // stops any export still drawing
  $('panel').replaceChildren(...({ friends: friendsPanel, slides: slidesPanel, save: savePanel })[tab]().filter(Boolean));
  if (tab === 'slides') document.querySelector('.strip [aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

/** A small picture of what's in a box, for the lists. */
function thumb(img, { crop, face, whole }, friend) {
  const c = h('canvas', { width: 96, height: 96, className: 'thumb' });
  drawPicture(c.getContext('2d'), img, { x: 0, y: 0, w: 96, h: 96 }, crop, whole, '#d8dce6', friend ? 0.4 : 0.5, 0, face, friend ? 0 : null);
  return c;
}

function friendsPanel() {
  return [
    h('fieldset', { className: 'count' },
      h('legend', {}, 'How many friends?'),
      [1, 2, 3, 4, 5].map(n => h('label', {},
        h('input', { type: 'radio', name: 'count', value: n, checked: state.count === n, onchange: () => {
          state.count = n;
          changed();
          renderPanel();
          document.querySelector(`input[name=count][value="${n}"]`).focus();
          if (state.friends.slice(0, n).some(f => f.img)) toast('The slide changed size. Tap a photo to check its framing.');
        } }),
        h('span', {}, String(n))))),
    h('ul', { className: 'friends' }, state.friends.slice(0, state.count).map((f, i) => {
      const img = f.img && images.get(f.img);
      return h('li', {},
        h('button', { type: 'button', className: 'face', 'aria-label': `${img ? 'Change' : 'Add'} photo for ${nameOf(state, i)}`, onclick: () => editFriend(i) },
          img ? thumb(img, f, true) : h('span', {}, 'Add photo')),
        h('input', { type: 'text', value: f.name, maxLength: 24, placeholder: `Friend ${i + 1}`, autocomplete: 'off',
          'aria-label': `Name of friend ${i + 1}`, oninput: e => { f.name = e.target.value; changed(); } }),
        i > 0 && h('button', { type: 'button', className: 'round', 'aria-label': `Move ${nameOf(state, i)} up`, onclick: () => swapFriends(i, i - 1) }, '↑'));
    })),
    h('label', { className: 'check' },
      h('input', { type: 'checkbox', checked: !!state.names, onchange: e => { state.names = e.target.checked; changed(); } }),
      'Show names on the photos'),
    h('button', { type: 'button', className: 'main', onclick: () => state.questions.length ? show('slides') : chooseQuestions() }, state.questions.length ? 'Next: fill in answers' : 'Next: choose questions'),
  ];
}

function swapFriends(a, b) {
  const swap = list => { [list[a], list[b]] = [list[b], list[a]]; };
  swap(state.friends);
  state.questions.forEach(q => {
    swap(q.answers);
    q.answers.forEach(x => { if (x.vote === a) x.vote = b; else if (x.vote === b) x.vote = a; }); // votes follow the person
  });
  changed();
  renderPanel();
}

let toolsOpen = false;
/** Goes to the Answers tab first, so closing the list lands on the new questions. */
function chooseQuestions() {
  if (tab !== 'slides') show('slides');
  openBank();
}

const emptyPanel = () => [
  h('h2', {}, 'No questions yet'),
  h('p', {}, `Pick from the list or write your own, up to ${MAX_QUESTIONS}. Each question becomes one slide.`),
  h('button', { type: 'button', className: 'main', onclick: chooseQuestions }, 'Choose questions'),
];

function slidesPanel() {
  if (!state.questions.length) return emptyPanel();
  const q = state.questions[current];
  const chips = state.questions.map((x, i) => h('button', { type: 'button', 'aria-current': String(i === current), onclick: () => go(i) }, x.title || 'Untitled'));
  return [
    h('div', { className: 'strip' }, h('button', { type: 'button', className: 'add', 'aria-label': 'Add questions', onclick: openBank }, '+ Add'), chips),
    h('div', { className: 'question' },
      h('input', { id: 'question', type: 'text', value: q.title, maxLength: 60, placeholder: 'Type a question', autocomplete: 'off', 'aria-label': 'Question',
        oninput: e => { q.title = e.target.value; chips[current].textContent = q.title || 'Untitled'; changed(); } }),
      h('button', { type: 'button', className: 'round', 'aria-label': 'Change, move or remove this question', 'aria-expanded': String(toolsOpen), onclick: e => {
        toolsOpen = $('question-tools').hidden;
        $('question-tools').hidden = !toolsOpen;
        e.currentTarget.setAttribute('aria-expanded', String(toolsOpen));
      } }, '⋯')),
    h('div', { id: 'question-tools', className: 'tools', hidden: !toolsOpen },
      h('button', { type: 'button', className: 'quiet', disabled: current === 0, onclick: () => moveQuestion(-1) }, '← Move'),
      h('button', { type: 'button', className: 'quiet', disabled: current === state.questions.length - 1, onclick: () => moveQuestion(1) }, 'Move →'),
      h('button', { type: 'button', className: 'quiet', onclick: removeQuestion }, 'Remove'),
      h('label', { className: 'check' },
        h('input', { type: 'checkbox', checked: !!q.vote, onchange: e => { q.vote = e.target.checked; changed(); renderPanel(); } }),
        'Everyone votes for a friend')),
    q.vote ? votes(q) : h('ul', { className: 'answers' }, q.answers.slice(0, state.count).map((a, i) => {
      const img = a.kind === 'picture' && a.img && images.get(a.img);
      const emoji = a.kind === 'emoji' && a.emoji;
      const id = `answer-${i}`;
      return h('li', {},
        h('label', { htmlFor: id }, nameOf(state, i)),
        h('input', { id, type: 'text', value: a.text, maxLength: 80, placeholder: 'Type, or tap + for a picture', autocomplete: 'off', enterKeyHint: 'next',
          oninput: e => { a.text = e.target.value; changed(); },
          onkeydown: e => {
            if (e.key !== 'Enter' || e.isComposing) return;
            const next = $(`answer-${i + 1}`);
            next ? next.focus() : e.target.blur();
          } }),
        h('button', { type: 'button', className: 'tile', 'aria-label': `Picture or emoji for ${nameOf(state, i)}`, onclick: () => editAnswer(i) },
          img ? thumb(img, a) : emoji ? h('span', { className: graphemes(a.emoji).length > 1 ? 'emoji many' : 'emoji' }, a.emoji) : h('span', { className: 'plus' }, '+')));
    })),
    current < state.questions.length - 1
      ? h('button', { type: 'button', className: 'main', onclick: () => go(current + 1) }, 'Next question')
      : h('button', { type: 'button', className: 'main', onclick: () => show('save') }, 'Next: save slides'),
    captionPicker(),
  ];
}

function captionPicker() {
  const styles = [['outlined', 'Outlined'], ['boxed', 'Boxed'], ['hidden', 'Hidden']];
  const buttons = styles.map(([style, label]) => h('button', { type: 'button', 'aria-pressed': String(captionStyle(state) === style), onclick: () => {
    state.captions = style;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(styles[i][0] === style)));
    changed();
  } }, label));
  return h('div', { className: 'captions' },
    h('p', { id: 'captions-label' }, 'Captions on every slide'),
    h('div', { className: 'kinds', role: 'group', 'aria-labelledby': 'captions-label' }, buttons));
}

/** One row per friend, each a set of faces to pick from. Tapping the picked face again clears it. */
function votes(q) {
  const everyone = state.friends.slice(0, state.count);
  return h('ul', { className: 'votes' }, q.answers.slice(0, state.count).map((a, i) => {
    const faces = everyone.map((f, n) => {
      const img = f.img && images.get(f.img);
      return h('button', { type: 'button', 'aria-pressed': String(votedFor(state, a) === n), 'aria-label': `${nameOf(state, i)} picks ${nameOf(state, n)}`, onclick: () => {
        a.vote = a.vote === n ? null : n;
        faces.forEach((b, k) => b.setAttribute('aria-pressed', String(a.vote === k)));
        changed();
      } }, h('span', { className: 'pic' }, img ? thumb(img, f, true) : graphemes(f.name.trim())[0]?.toUpperCase() || String(n + 1)),
      h('span', { className: 'who' }, nameOf(state, n)));
    });
    return h('li', { role: 'group', 'aria-label': `${nameOf(state, i)}'s pick` }, h('p', {}, h('b', {}, nameOf(state, i)), ' picks'), h('div', {}, faces));
  }));
}

/* ---------- choosing questions ---------- */

const sameTitle = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
let bankOpen = false;
let bankAdded = null; // the first question added while the list is open, to show afterwards

function bankStatus(message) {
  const n = state.questions.length;
  $('bank-status').textContent = message || (n >= MAX_QUESTIONS
    ? `${n} of ${MAX_QUESTIONS} questions. Remove one to add another.` : `${n} of ${MAX_QUESTIONS} questions`);
}

function addQuestion(title, vote) {
  if (state.questions.length >= MAX_QUESTIONS) {
    bankStatus(`That's the most you can have: ${MAX_QUESTIONS}. Remove one to add another.`);
    return false;
  }
  const q = newQuestion(title, vote);
  state.questions.push(q);
  bankAdded ||= q;
  changed();
  return true;
}

/** Add a listed question, or take it out again if nobody has answered it. */
function toggleQuestion(title, vote, button) {
  const at = state.questions.findIndex(q => sameTitle(q.title, title));
  if (at < 0) {
    if (!addQuestion(title, vote)) return;
  } else {
    const q = state.questions[at];
    if (q.answers.some(a => a.text.trim() || a.img || a.emoji || a.vote != null)) return bankStatus(`“${q.title}” has answers. To remove it, close this and tap ⋯.`);
    state.questions.splice(at, 1);
    if (bankAdded === q) bankAdded = null;
    if (at < current) current--;
    current = Math.max(0, Math.min(current, state.questions.length - 1));
    changed();
  }
  button.setAttribute('aria-pressed', String(at < 0));
  bankStatus();
}

function openBank() {
  bankAdded = null;
  bankOpen = true;
  const own = h('input', { id: 'own', type: 'text', maxLength: 60, autocomplete: 'off', enterKeyHint: 'done', placeholder: 'Type a question' });
  const vote = h('input', { type: 'checkbox' });
  const inSet = title => state.questions.some(q => sameTitle(q.title, title));
  $('bank').replaceChildren(
    h('h2', { id: 'bank-title' }, 'Questions'),
    h('form', { className: 'search', onsubmit: e => {
      e.preventDefault();
      const title = own.value.trim();
      if (!title) return own.focus();
      if (inSet(title)) return bankStatus('That question is already in your set.');
      if (!addQuestion(title, vote.checked)) return;
      own.value = '';
      own.focus();
      $('bank').querySelectorAll('.bank button').forEach(b => { if (sameTitle(b.textContent, title)) b.setAttribute('aria-pressed', 'true'); });
      bankStatus(`Added “${title}”. ${state.questions.length} of ${MAX_QUESTIONS} questions`);
    } },
      h('label', { htmlFor: 'own' }, 'Write your own'), own,
      h('button', { type: 'submit', className: 'main' }, 'Add'),
      h('label', { className: 'check' }, vote, 'Everyone votes for a friend')),
    ...GROUPS.map(g => h('section', { className: 'bank' },
      h('h3', {}, g.name),
      g.vote && h('p', { className: 'hint' }, 'Each friend picks someone, and that person’s photo is the answer.'),
      h('div', {}, g.questions.map(title => h('button', { type: 'button', 'aria-pressed': String(inSet(title)), onclick: e => toggleQuestion(title, !!g.vote, e.currentTarget) }, title))))),
    h('div', { className: 'ends' },
      h('p', { id: 'bank-status', role: 'status' }),
      h('button', { type: 'button', className: 'main', onclick: () => { $('bank').close(); leaveBank(); } }, 'Done')));
  bankStatus();
  $('bank').showModal();
  $('bank').scrollTop = 0;
}
/** Called by Done straight away, and by the close event (which can lag) for the Escape key and back gesture. */
function leaveBank() {
  if (!bankOpen) return;
  bankOpen = false;
  go(state.questions.includes(bankAdded) ? state.questions.indexOf(bankAdded) : current);
}
$('bank').addEventListener('close', () => { if (!$('bank').open) leaveBank(); });

function moveQuestion(by) {
  const [q] = state.questions.splice(current, 1);
  state.questions.splice(current + by, 0, q);
  changed();
  go(current + by);
}
function removeQuestion() {
  const at = current, [gone] = state.questions.splice(at, 1);
  changed();
  go(Math.max(0, Math.min(at, state.questions.length - 1)));
  toast(`Removed “${gone.title || 'Untitled'}”`, 'Undo', () => {
    state.questions.splice(Math.min(at, state.questions.length), 0, gone);
    changed();
    go(state.questions.indexOf(gone));
  });
}

let toastTimer;
const toastBox = $('toast');
function hideToast() { clearTimeout(toastTimer); toastBox.hidden = true; }
function toast(text, action, then) {
  // An open dialog covers the rest of the page, so the message has to go inside it.
  (document.querySelector('dialog[open]') || document.body).append(toastBox);
  toastBox.replaceChildren(h('span', {}, text), action ? h('button', { type: 'button', onclick: () => { hideToast(); then(); } }, action) : '');
  toastBox.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 7000);
}

/* ---------- editor for a photo or an answer ---------- */

let draft = null;

function editFriend(i) {
  const f = state.friends[i];
  draft = { type: 'friend', i, kind: 'picture', img: f.img, crop: f.crop, face: f.face, source: f.img && images.get(f.img) };
  // With no photo yet, go straight to the picker rather than showing an empty box first.
  if (draft.source) openEditor(); else choosePicture();
}
function editAnswer(i) {
  if (state.questions[current].vote) {
    if (tab !== 'slides') show('slides');
    const row = document.querySelectorAll('.votes li')[i];
    row.scrollIntoView({ block: 'center' });
    return (row.querySelector('[aria-pressed=true]') || row.querySelector('button')).focus();
  }
  const a = state.questions[current].answers[i];
  draft = { type: 'answer', i, ...structuredClone(a), source: a.img && images.get(a.img) };
  if (a.kind === 'text') draft.kind = 'picture';
  openEditor();
}

function choosePicture() {
  const mine = draft;
  pickPicture(async file => {
    if (draft !== mine) return;
    toast('Getting your picture ready…');
    try {
      mine.source = await readPicture(file, mine.type === 'friend' ? 1600 : 1280);
      mine.face = await findFace(mine.source);
    } catch (e) {
      console.error(e);
      return toast("That picture couldn't be opened. Try a JPG or PNG.");
    }
    hideToast();
    if (draft !== mine) return;
    usePicture(mine, null);
  });
}

function usePicture(d, credit) {
  Object.assign(d, { kind: 'picture', crop: null, whole: false, dirty: true, picking: false, credit });
  openEditor();
}

async function search(d) {
  const words = d.query.trim();
  if (!words) return $('query').focus();
  const run = d.run = (d.run || 0) + 1;
  const report = (message, results = []) => {
    if (draft !== d || d.run !== run) return;
    Object.assign(d, { message, results });
    showResults(d);
  };
  report('Searching…');
  try {
    const found = await searchPictures(words);
    report(found.length ? '' : 'Nothing found. Try fewer or different words, or upload your own.', found);
  } catch (e) {
    console.error(e);
    report("Search isn't working right now. Check your connection and try again, or upload your own.");
  }
}

async function takeResult(d, result) {
  const run = d.run = (d.run || 0) + 1;
  d.message = 'Getting that picture…';
  showResults(d);
  try {
    const { img, credit } = await getPicture(result);
    if (draft !== d || d.run !== run) return;
    d.source = toCanvas(img, img.naturalWidth, img.naturalHeight);
    d.face = await findFace(d.source);
    if (draft !== d || d.run !== run) return;
    if (!d.text.trim()) d.text = d.query.trim();
    usePicture(d, credit);
  } catch (e) {
    console.error(e);
    if (draft !== d || d.run !== run) return;
    d.message = "That picture couldn't be loaded. Try another one.";
    showResults(d);
  }
}

function showResults(d) {
  if (!$('results')) return;
  $('search-status').textContent = d.message || '';
  $('results').replaceChildren(...(d.results || []).map(r => h('button', { type: 'button', 'aria-label': `Use ${r.title}`, title: r.title, onclick: () => takeResult(d, r) },
    h('img', { src: r.thumb, alt: '', referrerPolicy: 'no-referrer', onerror: e => e.target.parentNode.remove() }))));
}

function pickerParts(d) {
  d.query ??= d.text;
  return [
    h('form', { className: 'search', role: 'search', onsubmit: e => { e.preventDefault(); search(d); } },
      h('label', { htmlFor: 'query' }, 'Search for a picture'),
      h('input', { id: 'query', type: 'text', value: d.query, maxLength: 80, autocomplete: 'off', enterKeyHint: 'search', placeholder: 'A person, place, food…',
        oninput: e => { d.query = e.target.value; } }),
      h('button', { type: 'submit', className: 'main' }, 'Search')),
    h('p', { id: 'search-status', role: 'status' }),
    h('div', { id: 'results' }),
    h('button', { type: 'button', className: 'quiet', onclick: choosePicture }, 'Upload my own picture'),
    h('p', { className: 'hint' }, 'Searches use Wikipedia. Only your search words are sent, never your photos.'),
  ];
}

function openEditor() {
  drawEditor();
  if (!$('editor').open) $('editor').showModal();
  if (draft.type === 'answer') showResults(draft);
  paintCrop();
}
$('editor').addEventListener('close', () => { if (!$('editor').open) draft = null; });

function drawEditor() {
  const d = draft, friend = d.type === 'friend';
  const parts = [h('h2', { id: 'editor-title' }, friend ? `${nameOf(state, d.i)}'s photo` : `${nameOf(state, d.i)}'s answer`)];
  if (!friend) {
    parts.push(h('div', { className: 'kinds', role: 'group', 'aria-label': 'Answer type' },
      [['picture', 'Picture'], ['emoji', 'Emoji'], ['text', 'Text only']].map(([kind, label]) =>
        h('button', { type: 'button', 'aria-pressed': String(d.kind === kind), onclick: () => { d.kind = kind; openEditor(); $('editor').querySelector('[aria-pressed=true]').focus(); } }, label))));
  }
  if (d.kind === 'picture') parts.push(...pictureParts(d, friend));
  if (d.kind === 'emoji') parts.push(...emojiParts(d));
  if (!friend) {
    parts.push(h('label', { className: 'field' }, d.kind === 'text' ? 'Answer' : 'Caption (optional)',
      h('input', { type: 'text', value: d.text, maxLength: 80, autocomplete: 'off', oninput: e => { d.text = e.target.value; paintCrop(); } })));
  }
  parts.push(h('div', { className: 'ends' },
    h('button', { type: 'button', className: 'quiet', onclick: () => $('editor').close() }, 'Cancel'),
    h('button', { type: 'button', className: 'main', onclick: saveDraft }, 'Done')));
  $('editor').replaceChildren(...parts);
}

function emojiParts(d) {
  const input = h('input', { type: 'text', className: 'emoji', value: d.emoji, autocomplete: 'off', placeholder: '🙂', 'aria-label': 'Emoji, up to three',
    oninput: e => { if (!e.isComposing) { d.emoji = graphemes(e.target.value.trim()).slice(0, 3).join(''); if (e.target.value !== d.emoji) e.target.value = d.emoji; } } });
  return [
    h('label', { className: 'field' }, "Pick one, or type up to three from your keyboard", input),
    h('div', { className: 'emoji-grid' }, QUICK_EMOJI.map(x => h('button', { type: 'button', 'aria-label': `Use ${x}`, onclick: () => { d.emoji = input.value = x; } }, x))),
  ];
}

/* The cropper: the frame has the same shape as the box on the slide. */
const boxShape = d => { const b = layout(state.count).rows[d.i][d.type === 'friend' ? 'photo' : 'answer']; return b.w / b.h; };
const sizeOf = src => ({ w: src.naturalWidth || src.width, h: src.naturalHeight || src.height });
const MAX_ZOOM = 6;

function viewOf(d) {
  const { w, h: ih } = sizeOf(d.source), shape = boxShape(d);
  const r = cropRect(w, ih, d.crop, shape, d.type === 'friend' ? 0.4 : 0.5, d.face, d.type === 'friend' ? topCover(state.count, d.i) : null);
  return { r, w, h: ih, shape, widest: Math.min(w, ih * shape) };
}
function setView(d, cx, cy, cw) {
  const v = viewOf(d);
  cw = Math.min(v.widest, Math.max(v.widest / MAX_ZOOM, cw));
  const r = cropRect(v.w, v.h, { cx: cx / v.w, cy: cy / v.h, w: cw / v.w, h: cw / v.shape / v.h }, v.shape);
  d.crop = { cx: (r.x + r.w / 2) / v.w, cy: (r.y + r.h / 2) / v.h, w: r.w / v.w, h: r.h / v.h };
  d.whole = false;
  paintCrop();
}
/** Zoom keeping the point at (fx, fy), as fractions of the frame, where it is. */
function zoomTo(d, cw, fx = 0.5, fy = 0.5) {
  const { r, widest, shape } = viewOf(d);
  cw = Math.min(widest, Math.max(widest / MAX_ZOOM, cw));
  setView(d, r.x + fx * r.w + (0.5 - fx) * cw, r.y + fy * r.h + (0.5 - fy) * cw / shape, cw);
}
function pan(d, fx, fy) {
  const { r } = viewOf(d);
  setView(d, r.x + r.w / 2 - fx * r.w, r.y + r.h / 2 - fy * r.h, r.w);
}
function paintCrop() {
  const c = $('crop');
  if (!c || !draft?.source) return;
  const friend = draft.type === 'friend', g = c.getContext('2d');
  const real = layout(state.count).rows[draft.i][friend ? 'photo' : 'answer'], box = { x: 0, y: 0, w: real.w, h: real.h };
  g.setTransform(c.width / real.w, 0, 0, c.height / real.h, 0, 0);
  // The name or caption is shown too, so nobody frames a face underneath it.
  if (friend) {
    drawFriend(g, state, draft.i, box, draft.source, draft, { over: 0, under: 0, clear: topCover(state.count, draft.i) });
  } else drawPictureAnswer(g, draft.source, box, draft, captionStyle(state));
  const v = viewOf(draft);
  $('zoom').value = Math.log(v.widest / v.r.w) / Math.log(MAX_ZOOM);
  $('zoom').disabled = !!draft.whole;
  if ($('whole')) $('whole').checked = !!draft.whole;
}

function pictureParts(d, friend) {
  if (!friend && (!d.source || d.picking)) return pickerParts(d);
  const shape = boxShape(d);
  const c = h('canvas', { id: 'crop', className: 'crop', width: 800, height: Math.round(800 / shape), tabIndex: 0, role: 'img',
    'aria-label': 'Picture framing. Drag, or use the arrow keys, to move it.' });
  c.style.setProperty('--shape', shape);
  const points = new Map();
  const at = e => { const b = c.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height }; };
  c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); points.set(e.pointerId, at(e)); });
  for (const type of ['pointerup', 'pointercancel']) c.addEventListener(type, e => points.delete(e.pointerId));
  c.addEventListener('pointermove', e => {
    if (!points.has(e.pointerId) || d.whole) return;
    const old = [...points.values()], was = points.get(e.pointerId), now = at(e);
    points.set(e.pointerId, now);
    if (old.length === 1) return pan(d, now.x - was.x, now.y - was.y);
    const [a, b] = old, [p, q] = [...points.values()];
    const gap = (m, n) => Math.hypot((m.x - n.x) * shape, m.y - n.y);
    const mid = (m, n) => ({ x: (m.x + n.x) / 2, y: (m.y + n.y) / 2 });
    const from = mid(a, b), to = mid(p, q);
    pan(d, to.x - from.x, to.y - from.y);
    zoomTo(d, viewOf(d).r.w * gap(a, b) / Math.max(gap(p, q), 0.01), to.x, to.y);
  });
  c.addEventListener('wheel', e => {
    e.preventDefault();
    if (d.whole) return;
    const p = at(e);
    zoomTo(d, viewOf(d).r.w * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) / 400), p.x, p.y);
  }, { passive: false });
  c.addEventListener('keydown', e => {
    const step = { ArrowLeft: [0.04, 0], ArrowRight: [-0.04, 0], ArrowUp: [0, 0.04], ArrowDown: [0, -0.04] }[e.key];
    if (!step || d.whole) return;
    e.preventDefault();
    pan(d, ...step);
  });

  const turn = async () => {
    const { w, h: ih } = sizeOf(d.source), src = d.source;
    d.source = toCanvas(null, ih, w, (g, k) => { g.translate(k.width, 0); g.rotate(Math.PI / 2); g.drawImage(src, 0, 0); });
    Object.assign(d, { crop: null, dirty: true, face: null });
    paintCrop();
    const turned = d.source, face = await findFace(turned);
    if (d.source === turned) { d.face = face; if (draft === d) paintCrop(); }
  };
  const flip = () => {
    const { w, h: ih } = sizeOf(d.source), src = d.source;
    d.source = toCanvas(null, w, ih, (g, k) => { g.translate(k.width, 0); g.scale(-1, 1); g.drawImage(src, 0, 0); });
    if (d.crop) d.crop = { ...d.crop, cx: 1 - d.crop.cx };
    if (d.face) d.face = { ...d.face, cx: 1 - d.face.cx };
    d.dirty = true;
    paintCrop();
  };
  return [
    c,
    h('label', { className: 'zoom' }, 'Zoom', h('input', { id: 'zoom', type: 'range', min: 0, max: 1, step: 0.01,
      oninput: e => zoomTo(d, viewOf(d).widest / MAX_ZOOM ** e.target.value) })),
    !friend && h('label', { className: 'check' }, h('input', { id: 'whole', type: 'checkbox', onchange: e => { d.whole = e.target.checked; paintCrop(); } }), 'Show the whole picture'),
    h('div', { className: 'tools' },
      h('button', { type: 'button', className: 'quiet', onclick: turn }, 'Rotate'),
      h('button', { type: 'button', className: 'quiet', onclick: flip }, 'Flip'),
      h('button', { type: 'button', className: 'quiet', onclick: () => { if (friend) return choosePicture(); d.picking = true; openEditor(); } }, 'Replace'),
      h('button', { type: 'button', className: 'quiet', onclick: () => {
        Object.assign(d, { source: null, img: null, crop: null, whole: false, dirty: false, credit: null });
        if (friend) saveDraft(); else openEditor();
      } }, 'Remove')),
  ].filter(Boolean);
}

function saveDraft() {
  const d = draft;
  if (!d) return;
  const target = d.type === 'friend' ? state.friends[d.i] : state.questions[current].answers[d.i];
  if (d.dirty && d.source) d.img = keepPicture(d.source);
  target.img = d.img;
  target.crop = d.crop;
  target.face = d.face;
  if (d.type === 'answer') {
    // An empty picture or emoji choice is really just a text answer.
    const kind = (d.kind === 'picture' && !d.img) || (d.kind === 'emoji' && !d.emoji) ? 'text' : d.kind;
    Object.assign(target, { kind, text: d.text, emoji: d.emoji, whole: d.whole, credit: d.credit || null });
  }
  if ($('editor').open) $('editor').close();
  changed();
  renderPanel();
}

/* ---------- saving slides ---------- */

let exportRun = 0, exportUrls = [];
const touch = matchMedia('(pointer: coarse)').matches;
const canShare = files => { try { return !!navigator.canShare?.({ files }); } catch { return false; } };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function fileName(q, i) {
  const slug = q.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 50);
  return `${String(i + 1).padStart(2, '0')}-${slug || 'slide'}.png`;
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function share(files, how) {
  try {
    await navigator.share({ files });
    countSave(how);
  }
  catch (e) { if (e.name !== 'AbortError') toast("Sharing didn't work here. Try the zip, or press and hold a picture to save it."); }
}

function savePanel() {
  if (!state.questions.length) return emptyPanel();
  const run = ++exportRun;
  exportUrls.forEach(u => URL.revokeObjectURL(u));
  exportUrls = [];
  const qs = state.questions;
  const blanks = qs.map(q => q.answers.slice(0, state.count).filter(a => isBlank(state, q, a)).length);
  const blankTotal = blanks.reduce((a, b) => a + b, 0);
  const credits = [...new Map(qs.filter(q => !q.vote).flatMap(q => q.answers.slice(0, state.count))
    .filter(a => a.kind === 'picture' && a.img && a.credit).map(a => [a.credit.url, a.credit])).values()];
  const files = [];
  const status = h('p', { role: 'status' }, 'Drawing your slides…');
  const zip = h('button', { type: 'button', className: touch ? 'quiet' : 'main', disabled: true, onclick: async () => {
    const entries = {};
    for (const f of files) entries[f.name] = [new Uint8Array(await f.arrayBuffer()), { level: 0 }]; // PNGs are already compressed
    if (credits.length) {
      const text = credits.map(c => `${c.title}\nBy ${c.by}. Licence: ${c.license}\n${c.url}\n`).join('\n');
      entries['picture-credits.txt'] = new TextEncoder().encode(`Pictures from Wikimedia Commons\n\n${text}`);
    }
    download(new Blob([zipSync(entries)], { type: 'application/zip' }), 'frens.zip');
    countSave('zip');
  } }, 'Download all as a zip');
  const shareAll = h('button', { type: 'button', className: 'main', disabled: true, hidden: true, onclick: () => share(files, 'photos') }, 'Save all to photos');
  const cards = qs.map((q, i) => h('li', {},
    h('button', { type: 'button', className: 'shot', 'aria-label': `Edit slide ${i + 1}: ${q.title || 'Untitled'}`, onclick: () => { current = i; show('slides'); } }),
    blanks[i] > 0 && h('span', { className: 'blank' }, `${blanks[i]} blank`),
    h('button', { type: 'button', className: 'quiet', disabled: true, 'aria-label': `Save slide ${i + 1}: ${q.title || 'Untitled'}`,
      onclick: () => {
        if (touch && canShare([files[i]])) return share([files[i]], 'one-slide');
        download(files[i], files[i].name);
        countSave('one-slide');
      } }, 'Save')));

  (async () => {
    const c = document.createElement('canvas');
    c.width = W; c.height = slideHeight(state.count);
    const g = c.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < qs.length; i++) {
      if (run !== exportRun) return;
      drawSlide(g, state, qs[i], images);
      const blob = toBlob(c, 'image/png');
      const file = new File([blob], fileName(qs[i], i), { type: 'image/png' });
      files.push(file);
      const url = URL.createObjectURL(file);
      exportUrls.push(url);
      cards[i].firstChild.append(h('img', { src: url, alt: '', width: W, height: slideHeight(state.count) }));
      cards[i].lastChild.disabled = false;
      status.textContent = `Drawing your slides… ${i + 1} of ${qs.length}`;
      await breathe();
    }
    status.textContent = `${plural(qs.length, 'slide')} ready` + (blankTotal ? `, with ${plural(blankTotal, 'answer')} still blank.` : '.');
    zip.disabled = false;
    if (touch && canShare(files)) { shareAll.hidden = false; shareAll.disabled = false; } else zip.className = 'main';
  })().catch(e => {
    console.error(e);
    if (run === exportRun) status.textContent = 'Your slides could not be drawn. Close some other tabs and try again.';
  });

  return [
    status,
    h('div', { className: 'bulk' }, shareAll, zip),
    touch && h('p', { className: 'hint' }, "If saving does nothing, you may be inside another app's browser. Press and hold a picture to save it, or open this page in Safari or Chrome."),
    h('ol', { className: 'shots' }, cards),
    credits.length > 0 && h('details', {},
      h('summary', {}, `Picture credits (${credits.length})`),
      h('p', { className: 'hint' }, 'Many of these licences ask you to credit the maker when you post.'),
      h('ul', { className: 'credits' }, credits.map(c => h('li', {},
        /^https:\/\/commons\.wikimedia\.org\//.test(c.url) ? h('a', { href: c.url, target: '_blank', rel: 'noopener noreferrer' }, c.title) : c.title,
        ` by ${c.by} (${c.license})`)))),
  ];
}

/* ---------- light and dark ---------- */

const root = document.documentElement;
function showTheme() {
  const light = root.dataset.theme === 'light';
  setLight(light);
  $('theme').textContent = light ? 'Dark' : 'Light';
  $('theme').setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
  document.querySelector('meta[name=theme-color]').content = light ? '#f1f1f5' : '#0f0f13';
}
$('theme').onclick = () => {
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem('theme', root.dataset.theme); } catch { /* it just won't be remembered */ }
  showTheme();
  draw();
  if (tab === 'save') renderPanel(); // the slides themselves change colour
};
showTheme();

/* ---------- clear all ---------- */

$('clear-all').onclick = () => $('confirm').showModal();
$('confirm-no').onclick = () => $('confirm').close();
$('confirm-yes').onclick = async () => {
  clearTimeout(saveTimer);
  saveTimer = 0;
  await saving;
  try { await store.clearAll(); } catch (e) {
    console.error(e);
    $('confirm').close();
    return toast("Your work couldn't be cleared. Try again, or clear this site's data in your browser settings.");
  }
  images.forEach(img => URL.revokeObjectURL(img.src));
  images.clear();
  state = freshState();
  current = 0;
  hideToast(); // its Undo belongs to the work that was just deleted
  notice('');
  $('confirm').close();
  show('friends');
  toast('Everything has been cleared.');
};

/* ---------- start ---------- */

(async () => {
  try {
    const saved = await store.loadState();
    if (saved) state = saved;
    const used = usedImages();
    await store.dropUnusedImages(used);
    await Promise.all([...used].map(async id => {
      const blob = await store.loadImage(id);
      if (blob) images.set(id, await decode(blob).catch(() => null));
    }));
  } catch (e) { cantSave(e); }
  show('friends');
  // Nothing can be edited until saved work is back, or the edit would be overwritten.
  document.querySelectorAll('[inert]').forEach(el => { el.inert = false; });
  countVisit();
  // Photos saved before faces were looked for.
  const pictures = [...state.friends, ...state.questions.flatMap(q => q.answers)].filter(x => x.img && x.face === undefined && images.get(x.img));
  for (const x of pictures) {
    const id = x.img, face = await findFace(images.get(id));
    if (x.img === id && x.face === undefined) x.face = face;
    await breathe();
  }
  if (pictures.length) { changed(); if (tab !== 'slides') renderPanel(); }
})();
