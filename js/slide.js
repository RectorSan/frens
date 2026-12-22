// Draws a slide. The preview and the exported PNG both come from drawSlide(),
// so what people see is exactly what they save.
export const W = 1080, H = 1920;
export const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const SIDE = 30, PAD = 144, GAP = 18, INSET = 12;
const TILE = '#16161d', PALE = '#d8dce6', MUTED = '#8a8a9a';

export const nameOf = (state, i) => state.friends[i].name.trim() || `Friend ${i + 1}`;

/**
 * Where every box goes for 1 to 5 friends. The title sits over the join between two rows.
 * With 3 or 5 friends that is the join above the middle, because dead centre would cover a face.
 */
export function layout(n) {
  const full = W - SIDE * 2, half = (full - GAP) / 2;
  const lines = n === 1 ? 2 : n; // one friend is stacked, as two tall slivers would look wrong
  const h = (H - PAD * 2 - GAP * (lines - 1)) / lines;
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
 * (they added a friend, say) the framed area is widened rather than cut, so a face
 * they framed stays in as far as the picture allows. The result always has the
 * box's exact shape, so nothing is ever stretched.
 */
export function cropRect(w, h, crop, shape, middleY = 0.5) {
  let cw, cx = 0.5, cy = middleY;
  if (crop) {
    ({ cx, cy } = crop);
    cw = Math.max(crop.w * w, crop.h * h * shape);
  } else cw = Infinity;
  cw = Math.min(cw, w, h * shape);
  const ch = cw / shape;
  return { x: clamp(cx * w - cw / 2, 0, w - cw), y: clamp(cy * h - ch / 2, 0, h - ch), w: cw, h: ch };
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

const LINE = 1.08;
const setFont = (ctx, size, weight) => { ctx.font = `${weight} ${size}px ${FONT}`; };

/** Largest size at which the text fits. Words are split only if no size fits them whole. */
function fit(ctx, text, { w, h, max, min, lines: maxLines, weight = 700 }) {
  for (const breakWords of [false, true]) {
    for (let size = breakWords ? Math.min(max, min * 1.5) : max; size >= min; size -= 2) {
      setFont(ctx, size, weight);
      const lines = wrap(ctx, text, w, breakWords);
      if (lines && lines.length <= maxLines && lines.length * size * LINE <= h) return { size, lines, weight };
    }
  }
  setFont(ctx, min, weight);
  const keep = Math.max(1, Math.min(maxLines, Math.floor(h / (min * LINE))));
  const lines = wrap(ctx, text, w, true).slice(0, keep);
  let last = graphemes(lines[keep - 1]);
  while (last.length > 1 && ctx.measureText(last.join('') + '…').width > w) last.pop();
  lines[keep - 1] = last.join('').trimEnd() + '…';
  return { size: min, lines, weight };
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
export function drawPicture(ctx, img, box, crop, whole, backdrop, middleY, below = 0) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  ctx.fillStyle = backdrop;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.imageSmoothingQuality = 'high';
  if (whole) {
    const room = box.h - below, k = Math.min(box.w / iw, room / ih);
    ctx.drawImage(img, box.x + (box.w - iw * k) / 2, box.y + (room - ih * k) / 2, iw * k, ih * k);
    return;
  }
  const r = cropRect(iw, ih, crop, box.w / box.h, middleY);
  ctx.drawImage(img, r.x, r.y, r.w, r.h, box.x, box.y, box.w, box.h);
}

function fill(ctx, box, color) {
  ctx.fillStyle = color;
  ctx.fillRect(box.x, box.y, box.w, box.h);
}

const fitBar = (ctx, text, box) => fit(ctx, text, { w: box.w - 54, h: 100, max: 39, min: 30, lines: 2 });
const barHeight = t => t.lines.length * t.size * LINE + 20;

/** The dark strip along the bottom of a box, for captions and names. `lift` raises it clear of a long title. */
function drawBar(ctx, text, box, lift = 0) {
  if (!text.trim()) return;
  const t = fitBar(ctx, text, box), h = barHeight(t), y = box.y + box.h - INSET - lift - h;
  ctx.fillStyle = 'rgba(0,0,0,.65)';
  ctx.beginPath();
  ctx.roundRect(box.x + INSET, y, box.w - INSET * 2, h, INSET);
  ctx.fill();
  putLines(ctx, t, box.x + box.w / 2, y + h / 2, '#fff');
}

function putMuted(ctx, text, box) {
  const t = fit(ctx, text, { w: box.w - 60, h: box.h - 60, max: 57, min: 36, lines: 3, weight: 'italic 500' });
  putLines(ctx, t, box.x + box.w / 2, box.y + box.h / 2, MUTED);
}

export function drawFriend(ctx, state, i, box, img, crop, lift = 0) {
  if (!img) {
    fill(ctx, box, '#1f1f27');
    putLines(ctx, fit(ctx, nameOf(state, i), { w: box.w - 60, h: box.h - 60, max: 72, min: 34, lines: 3 }), box.x + box.w / 2, box.y + box.h / 2, '#fff');
    return;
  }
  drawPicture(ctx, img, box, crop, false, TILE, 0.4);
  if (state.names) drawBar(ctx, state.friends[i].name, box, lift);
}

export function drawPictureAnswer(ctx, img, box, { crop, whole, text }, lift = 0) {
  const below = whole && text.trim() ? barHeight(fitBar(ctx, text, box)) + INSET + lift : 0;
  drawPicture(ctx, img, box, crop, whole, whole ? PALE : TILE, 0.5, below);
  drawBar(ctx, text, box, lift);
}

function drawEmoji(ctx, emoji, text, box, lift) {
  fill(ctx, box, PALE);
  const room = box.h - (text ? barHeight(fitBar(ctx, text, box)) + INSET + lift : 0);
  let size = Math.min(room * 0.7, 330);
  ctx.font = `${size}px ${EMOJI}`;
  const wide = ctx.measureText(emoji).width;
  if (wide > box.w * 0.84) { size *= box.w * 0.84 / wide; ctx.font = `${size}px ${EMOJI}`; }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = TILE;
  const m = ctx.measureText(emoji);
  ctx.fillText(emoji, box.x + box.w / 2, box.y + room / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  drawBar(ctx, text, box, lift);
}

/** The friend picked in a vote, or null. Someone no longer in the set doesn't count. */
export const votedFor = (state, answer) => answer.vote != null && answer.vote < state.count ? answer.vote : null;

export const isBlank = (state, question, answer) => question.vote
  ? votedFor(state, answer) === null
  : !answer.text.trim() && !(answer.kind === 'picture' && answer.img) && !(answer.kind === 'emoji' && answer.emoji);

/** A vote's answer is the picked friend's own photo, framed the way it is on the left, with their name. */
function drawVote(ctx, state, answer, box, images, editing, lift) {
  const pick = votedFor(state, answer);
  if (pick === null) {
    fill(ctx, box, TILE);
    if (editing) putMuted(ctx, 'Tap to pick', box);
    return;
  }
  const friend = state.friends[pick], img = friend.img && images.get(friend.img);
  drawFriend(ctx, { ...state, names: true }, pick, box, img, friend.crop, lift);
}

const NO_ANSWER = /^(nil|none|nothing|n\/a|-+)$/i;

function drawAnswer(ctx, answer, box, images, editing, lift) {
  const text = answer.text.trim();
  const img = answer.kind === 'picture' && answer.img && images.get(answer.img);
  if (img) return drawPictureAnswer(ctx, img, box, answer, lift);
  if (answer.kind === 'emoji' && answer.emoji) return drawEmoji(ctx, answer.emoji, text, box, lift);
  fill(ctx, box, TILE);
  if (!text) { if (editing) putMuted(ctx, 'Tap to answer', box); }
  else if (NO_ANSWER.test(text)) putMuted(ctx, text, box);
  else putLines(ctx, fit(ctx, text, { w: box.w - 60, h: box.h - 60, max: 57, min: 32, lines: 6 }), box.x + box.w / 2, box.y + box.h / 2, '#fff');
}

/** White with a black outline and soft shadow, so it reads over any picture. */
function drawTitle(ctx, t, cx, cy) {
  setFont(ctx, t.size, t.weight);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const top = cy - (t.lines.length * t.size * LINE) / 2;
  const each = paint => t.lines.forEach((l, i) => paint(l, cx, top + t.size * LINE * (i + 0.5) + t.size * 0.34));
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 15;
  ctx.strokeStyle = '#000';
  ctx.shadowColor = 'rgba(0,0,0,.9)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 10;
  each((...a) => ctx.strokeText(...a));
  ctx.restore();
  ctx.fillStyle = '#fff';
  each((...a) => ctx.fillText(...a));
}

export function drawSlide(ctx, state, question, images, editing = false) {
  const { rows, above, title } = layout(state.count);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const words = question.title.trim() || (editing ? 'Your question' : '');
  const t = words && fit(ctx, words, { w: title.w, h: 130, max: 72, min: 54, lines: 2, weight: 800 });
  const lift = t && t.lines.length > 1 ? 56 : 0;
  rows.forEach((row, i) => {
    const friend = state.friends[i];
    // One friend is stacked, so only the photo is above the title.
    const raise = i === above ? lift : 0;
    drawFriend(ctx, state, i, row.photo, friend.img && images.get(friend.img), friend.crop, raise);
    const answerRaise = state.count === 1 ? 0 : raise;
    if (question.vote) drawVote(ctx, state, question.answers[i], row.answer, images, editing, answerRaise);
    else drawAnswer(ctx, question.answers[i], row.answer, images, editing, answerRaise);
  });
  if (t) drawTitle(ctx, t, W / 2, title.y + title.h / 2);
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
