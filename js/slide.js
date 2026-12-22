// Draws a slide. The preview and the exported PNG both come from drawSlide(),
// so what people see is exactly what they save.
export const W = 1080;
/**
 * Every box is the same size, 540 x 384, so a slide grows by one row per friend and 5 friends exactly fill
 * TikTok's screen (1080 x 1920). One friend's photo and answer are stacked at full width, in the same shape.
 */
export const slideHeight = n => n === 1 ? 2 * 768 : n * 384;
export const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const LINE = 1.08; // line height
const SIDE = 0, PAD = 0, GAP = 0, INSET = 12; // boxes meet each other and the edges
// Sits just under the question: TikTok covers the top and bottom of a slide with its own buttons and text.
const CREDIT = { size: 30, lines: ['made with frens.rectorsan.com'], weight: 700, leading: LINE }, CREDIT_ROOM = 38;

// Slides match the page: black in dark mode, white in light mode.
const DARK = { back: '#000', tile: '#16161d', line: '#2b2b36', name: '#1f1f27', pale: '#d8dce6', ink: '#fff', muted: '#8a8a9a',
  words: '#fff', edge: '#000', glow: 'rgba(0,0,0,.9)', bar: 'rgba(0,0,0,.65)' };
const LIGHT = { back: '#fff', tile: '#fff', line: '#dcdce5', name: '#eceef4', pale: '#e3e7f1', ink: '#17171d', muted: '#66667a',
  words: '#17171d', edge: '#fff', glow: 'rgba(255,255,255,.9)', bar: 'rgba(255,255,255,.86)' };
let look = DARK;
export const setLight = light => { look = light ? LIGHT : DARK; };

export const nameOf = (state, i) => state.friends[i].name.trim() || `Friend ${i + 1}`;

/**
 * Where every box goes for 1 to 5 friends. The title sits over the join between two rows.
 * With 3 or 5 friends that is the join above the middle, because dead centre would cover a face.
 */
export function layout(n) {
  const full = W - SIDE * 2, half = (full - GAP) / 2;
  const lines = n === 1 ? 2 : n; // one friend is stacked, as two tall slivers would look wrong
  const h = (slideHeight(n) - PAD * 2 - GAP * (lines - 1)) / lines;
  const top = i => PAD + i * (h + GAP);
  const rows = n === 1
    ? [{ photo: { x: SIDE, y: top(0), w: full, h }, answer: { x: SIDE, y: top(1), w: full, h } }]
    : Array.from({ length: n }, (_, i) => ({
      photo: { x: SIDE, y: top(i), w: half, h }, answer: { x: SIDE + half + GAP, y: top(i), w: half, h },
    }));
  const above = Math.floor(lines / 2) - 1; // the line of boxes just above the title
  return { rows, above, title: { x: 54, y: top(above + 1) - GAP / 2 - 45, w: W - 108, h: 90 } };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The part of a w×h picture to show in a box of the given shape (width / height).
 * `crop` is what the person framed, as fractions. If the box has changed shape since
 * (they added a friend, say) the framed area is widened rather than cut, as far as the
 * picture allows. `face` is where the face is, if one was found: it always stays in.
 * With `clear` set and no crop, the picture is also centred on the face, and closer if it's small and certain.
 * `clear` is how much of the box's top, as a fraction, the head should stay out of if it can.
 * The result always has the box's exact shape, so nothing is ever stretched.
 */
export function cropRect(w, h, crop, shape, middleY = 0.5, face = null, clear = null) {
  const widest = Math.min(w, h * shape);
  let cw = widest, cx = 0.5, cy = middleY;
  if (crop) {
    ({ cx, cy } = crop);
    cw = Math.min(widest, Math.max(crop.w * w, crop.h * h * shape));
  } else if (face && clear !== null) {
    if (face.sure) cw = Math.min(widest, face.w * w * 4.2); // zooming in on a mistake would be worse than not zooming
    cx = face.cx;
    const tall = cw / shape, sit = Math.max(0.44, clear + 0.85 * face.h * h / tall); // where in the box the face goes
    cy = face.cy + (0.5 - sit) * tall / h;
  }
  const ch = cw / shape;
  let x = clamp(cx * w - cw / 2, 0, w - cw), y = clamp(cy * h - ch / 2, 0, h - ch);
  if (face) {
    // The whole head, hair and chin included.
    let left = (face.cx - face.w * 0.55) * w, right = (face.cx + face.w * 0.55) * w;
    let top = (face.cy - face.h * 0.85) * h, bottom = (face.cy + face.h * 0.65) * h;
    if (crop) { // only what the person kept in: their own framing wins
      left = Math.max(left, (crop.cx - crop.w / 2) * w); right = Math.min(right, (crop.cx + crop.w / 2) * w);
      top = Math.max(top, (crop.cy - crop.h / 2) * h); bottom = Math.min(bottom, (crop.cy + crop.h / 2) * h);
    }
    const hold = (at, size, from, to, end) => from >= to ? at
      : clamp(to - from > size ? (from + to - size) / 2 : clamp(at, to - size, from), 0, end - size);
    // A close-up too tall for the box loses hair before chin.
    if (bottom - top > ch) top = Math.max(top, Math.min(bottom - ch, (face.cy - face.h * 0.45) * h));
    x = hold(x, cw, left, right, w);
    y = hold(y, ch, top, bottom, h);
  }
  return { x, y, w: cw, h: ch };
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
export const graphemes = s => segmenter ? Array.from(segmenter.segment(s), x => x.segment) : Array.from(s);

function wrap(ctx, text, max, breakWords) {
  const lines = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const joined = line ? `${line} ${word}` : word;
    if (ctx.measureText(joined).width <= max) { line = joined; continue; }
    if (line) lines.push(line);
    line = word;
    if (ctx.measureText(word).width > max) {
      if (!breakWords) return null;
      line = '';
      for (const g of graphemes(word)) {
        if (line && ctx.measureText(line + g).width > max) { lines.push(line); line = ''; }
        line += g;
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

const setFont = (ctx, size, weight) => { ctx.font = `${weight} ${size}px ${FONT}`; };

/** Narrows the wrap until the lines are about even, without adding a line. */
function balance(ctx, text, w, lines, breakWords) {
  if (lines.length < 2) return lines;
  let lo = w / lines.length * 0.8, hi = w, best = lines;
  while (hi - lo > 4) {
    const mid = (lo + hi) / 2, tried = wrap(ctx, text, mid, breakWords);
    if (tried && tried.length <= lines.length) { best = tried; hi = mid; } else lo = mid;
  }
  return best;
}

/** Largest size at which the text fits. Words are split only if no size fits them whole. */
function fit(ctx, text, { w, h, max, min, lines: maxLines, weight = 700, leading = LINE, even = false }) {
  for (const breakWords of [false, true]) {
    for (let size = breakWords ? Math.min(max, min * 1.5) : max; size >= min; size -= 2) {
      setFont(ctx, size, weight);
      const lines = wrap(ctx, text, w, breakWords);
      if (lines && lines.length <= maxLines && lines.length * size * leading <= h) {
        return { size, lines: even ? balance(ctx, text, w, lines, breakWords) : lines, weight, leading };
      }
    }
  }
  setFont(ctx, min, weight);
  const keep = Math.max(1, Math.min(maxLines, Math.floor(h / (min * leading))));
  const lines = wrap(ctx, text, w, true).slice(0, keep);
  let last = graphemes(lines[lines.length - 1]);
  while (last.length > 1 && ctx.measureText(last.join('') + '…').width > w) last.pop();
  lines[lines.length - 1] = last.join('').trimEnd() + '…';
  return { size: min, lines, weight, leading };
}

function putLines(ctx, { size, lines, weight }, cx, cy, color) {
  setFont(ctx, size, weight);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const top = cy - (lines.length * size * LINE) / 2;
  lines.forEach((l, i) => ctx.fillText(l, cx, top + size * LINE * (i + 0.5) + size * 0.34));
}

/** `below` is space to leave free under a whole picture, for its caption. */
export function drawPicture(ctx, img, box, crop, whole, backdrop, middleY, below = 0, face = null, clear = null) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  ctx.fillStyle = backdrop;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.imageSmoothingQuality = 'high';
  if (whole) {
    const room = box.h - below, k = Math.min(box.w / iw, room / ih);
    ctx.drawImage(img, box.x + (box.w - iw * k) / 2, box.y + (room - ih * k) / 2, iw * k, ih * k);
    return;
  }
  const r = cropRect(iw, ih, crop, box.w / box.h, middleY, face, clear);
  ctx.drawImage(img, r.x, r.y, r.w, r.h, box.x, box.y, box.w, box.h);
}

function fill(ctx, box, color) {
  ctx.fillStyle = color;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  // Boxes without a picture get a thin line, or neighbours would run together.
  ctx.fillStyle = look.line;
  ctx.fillRect(box.x, box.y + box.h - 2, box.w, 2);
  ctx.fillRect(box.x + box.w - 2, box.y, 2, box.h);
}

/** White with a black outline (the reverse in light mode) and a soft glow, so it reads over any picture. */
function putOutlined(ctx, t, cx, cy, { outline, blur, drop }) {
  setFont(ctx, t.size, t.weight);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const step = t.size * t.leading, top = cy - (t.lines.length * step) / 2;
  const each = paint => t.lines.forEach((l, i) => paint(l, cx, top + step * (i + 0.5) + t.size * 0.34));
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = outline;
  ctx.strokeStyle = look.edge;
  ctx.shadowColor = look.glow;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = drop;
  each((...a) => ctx.strokeText(...a));
  ctx.restore();
  ctx.fillStyle = look.words;
  each((...a) => ctx.fillText(...a));
}

const TITLE = { outline: 15, blur: 30, drop: 10 }, ANSWER = { outline: 12, blur: 24, drop: 9 }, SMALL = { outline: 9, blur: 14, drop: 4 };

/**
 * How answers are written, chosen once for the whole set:
 * outlined (like the title), boxed (on a strip), or hidden wherever there is a picture.
 * Sets saved before this could be chosen were boxed, and stay that way.
 */
export const CAPTIONS = ['outlined', 'boxed', 'hidden'];
export const captionStyle = state => CAPTIONS.includes(state.captions) ? state.captions : 'boxed';

/**
 * Text along the bottom of a picture. `under` is how much of the box's bottom the title covers.
 * Returns the caption's height from the bottom of the box, and a function that draws it.
 */
function caption(ctx, text, box, style, under) {
  if (!text.trim()) return { height: 0, draw() {} };
  const cx = box.x + box.w / 2, bottom = box.y + box.h;
  if (style === 'boxed') {
    const t = fit(ctx, text, { w: box.w - 54, h: 130, max: 39, min: 30, lines: 3 });
    const h = t.lines.length * t.size * LINE + 20, up = Math.max(INSET, under + 8);
    return { height: up + h, draw() {
      ctx.fillStyle = look.bar;
      ctx.beginPath();
      ctx.roundRect(box.x + INSET, bottom - up - h, box.w - INSET * 2, h, INSET);
      ctx.fill();
      putLines(ctx, t, cx, bottom - up - h / 2, look.ink);
    } };
  }
  const up = Math.max(42, under + 14);
  const t = fit(ctx, text, { w: box.w - 24, h: box.h * 0.62 - up, max: 51, min: 32, lines: 4, weight: 800, leading: 1.15, even: true });
  const h = t.lines.length * t.size * t.leading;
  return { height: up + h, draw: () => putOutlined(ctx, t, cx, bottom - up - h / 2, ANSWER) };
}

/** The part of a box the title leaves free, for text that sits in the middle. */
const free = (box, cover) => {
  // A one-line title takes so little that text can stay centred in the box, lined up with the others.
  const under = cover.under === 0 && cover.over <= 80 ? cover.over : cover.under;
  return { ...box, y: box.y + cover.over, h: box.h - cover.over - under };
};
const UNCOVERED = { over: 0, under: 0 };

/** On a full-screen slide TikTok's tabs cover the top 150 or so, so the first row's faces sit lower. */
export const topCover = (n, i) => i === 0 && slideHeight(n) === 1920 ? 150 / layout(n).rows[0].photo.h : 0;

function putMuted(ctx, text, box) {
  const t = fit(ctx, text, { w: box.w - 60, h: box.h - 60, max: 57, min: 36, lines: 3, weight: 'italic 500' });
  putLines(ctx, t, box.x + box.w / 2, box.y + box.h / 2, look.muted);
}

export function drawFriend(ctx, state, i, box, img, { crop, face }, cover = UNCOVERED, label = state.names) {
  if (!img) {
    fill(ctx, box, look.name);
    const at = free(box, cover);
    putLines(ctx, fit(ctx, nameOf(state, i), { w: at.w - 60, h: at.h - 60, max: 72, min: 34, lines: 3 }), at.x + at.w / 2, at.y + at.h / 2, look.ink);
    return;
  }
  drawPicture(ctx, img, box, crop, false, look.tile, 0.4, 0, face, cover.clear || 0);
  // Hiding answers doesn't hide names, which have their own switch.
  if (label) caption(ctx, state.friends[i].name, box, captionStyle(state) === 'boxed' ? 'boxed' : 'outlined', cover.under).draw();
}

export function drawPictureAnswer(ctx, img, box, { crop, whole, text, face }, style, cover = UNCOVERED) {
  const words = caption(ctx, style === 'hidden' ? '' : text, box, style, cover.under);
  drawPicture(ctx, img, box, crop, whole, whole ? look.pale : look.tile, 0.5, words.height, face);
  words.draw();
}

function drawEmoji(ctx, emoji, text, box, style, cover) {
  fill(ctx, box, look.pale);
  const words = caption(ctx, style === 'hidden' ? '' : text, box, style, cover.under);
  const room = box.h - words.height - cover.over;
  let size = Math.min(room * 0.7, 330);
  ctx.font = `${size}px ${EMOJI}`;
  const wide = ctx.measureText(emoji).width;
  if (wide > box.w * 0.84) { size *= box.w * 0.84 / wide; ctx.font = `${size}px ${EMOJI}`; }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#17171d'; // only for symbols that aren't drawn in colour
  const m = ctx.measureText(emoji);
  ctx.fillText(emoji, box.x + box.w / 2, box.y + cover.over + room / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  words.draw();
}

/** The friend picked in a vote, or null. Someone no longer in the set doesn't count. */
export const votedFor = (state, answer) => answer.vote != null && answer.vote < state.count ? answer.vote : null;

export const isBlank = (state, question, answer) => question.vote
  ? votedFor(state, answer) === null
  : !answer.text.trim() && !(answer.kind === 'picture' && answer.img) && !(answer.kind === 'emoji' && answer.emoji);

/** A vote's answer is the picked friend's own photo, framed the way it is on the left. */
function drawVote(ctx, state, answer, box, images, editing, cover) {
  const pick = votedFor(state, answer);
  if (pick === null) {
    fill(ctx, box, look.tile);
    if (editing) putMuted(ctx, 'Tap to pick', free(box, cover));
    return;
  }
  const friend = state.friends[pick], img = friend.img && images.get(friend.img);
  drawFriend(ctx, state, pick, box, img, friend, cover, captionStyle(state) !== 'hidden');
}

const NO_ANSWER = /^(nil|none|nothing|n\/a|-+)$/i;

function drawAnswer(ctx, answer, box, images, editing, style, cover) {
  const text = answer.text.trim();
  const img = answer.kind === 'picture' && answer.img && images.get(answer.img);
  if (img) return drawPictureAnswer(ctx, img, box, answer, style, cover);
  if (answer.kind === 'emoji' && answer.emoji) return drawEmoji(ctx, answer.emoji, text, box, style, cover);
  // With no picture the text always shows, even when captions are hidden.
  fill(ctx, box, look.tile);
  const at = free(box, cover), cx = at.x + at.w / 2, cy = at.y + at.h / 2;
  if (!text) { if (editing) putMuted(ctx, 'Tap to answer', at); }
  else if (style !== 'boxed') putOutlined(ctx, fit(ctx, text, { w: at.w - 40, h: at.h - 40, max: 51, min: 32, lines: 6, weight: 800, leading: 1.15, even: true }), cx, cy, ANSWER);
  else if (NO_ANSWER.test(text)) putMuted(ctx, text, at);
  else putLines(ctx, fit(ctx, text, { w: at.w - 60, h: at.h - 60, max: 57, min: 32, lines: 6 }), cx, cy, look.ink);
}

export function drawSlide(ctx, state, question, images, editing = false) {
  const { rows, above, title } = layout(state.count), H = slideHeight(state.count);
  if (ctx.canvas.height !== H) ctx.canvas.height = H;
  ctx.fillStyle = look.back;
  ctx.fillRect(0, 0, W, H);
  const words = question.title.trim() || (editing ? 'Your question' : '');
  // One size and place on every slide. A long title takes more lines instead of shrinking.
  const t = words && fit(ctx, words, { w: W * 0.96, h: H, max: 72, min: 72, lines: 3, weight: 800, even: true });
  const covered = t && t.lines.length > 1 ? t.lines.length * t.size * LINE / 2 - GAP / 2 : 0;
  const below = Math.max(covered, 72 * LINE / 2 - GAP / 2) + CREDIT_ROOM;
  const style = captionStyle(state);
  rows.forEach((row, i) => {
    const friend = state.friends[i];
    const cover = { over: i === above + 1 ? below : 0, under: i === above ? covered : 0, clear: topCover(state.count, i) };
    drawFriend(ctx, state, i, row.photo, friend.img && images.get(friend.img), friend, cover);
    // One friend is stacked: the photo is above the title and the answer below it.
    const mine = state.count === 1 ? { over: below, under: 0 } : cover;
    if (question.vote) drawVote(ctx, state, question.answers[i], row.answer, images, editing, mine);
    else drawAnswer(ctx, question.answers[i], row.answer, images, editing, style, mine);
  });
  if (t) putOutlined(ctx, t, W / 2, title.y + title.h / 2, TITLE);
  const titleHalf = (t ? t.lines.length : 1) * 72 * LINE / 2;
  putOutlined(ctx, CREDIT, W / 2, title.y + title.h / 2 + titleHalf + CREDIT_ROOM / 2 - 4, SMALL);
}

/** Which box is at a point on the slide, for tapping the preview. */
export function hit(n, x, y) {
  const { title, rows } = layout(n);
  const has = b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  if (has(title)) return { type: 'title' };
  for (let i = 0; i < rows.length; i++) {
    if (has(rows[i].photo)) return { type: 'friend', i };
    if (has(rows[i].answer)) return { type: 'answer', i };
  }
  return null;
}

// Browsers from before 2022-23 lack roundRect; square corners are fine there.
CanvasRenderingContext2D.prototype.roundRect ||= function (x, y, w, h) { this.rect(x, y, w, h); };
