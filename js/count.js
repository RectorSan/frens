// Counts visits and saved slides with GoatCounter, which uses no cookies. Only what is listed in send() leaves
// the page: never names, photos, questions or answers.
// The account's address must also be in img-src in index.html. An empty code switches counting off.
const CODE = 'frens';
const SITE = 'frens.rectorsan.com';

const on = CODE !== '' && location.hostname === SITE; // so local testing isn't counted

function send(path, isEvent) {
  if (!on) return;
  let from = '';
  try { from = new URL(document.referrer).origin; } catch { /* opened directly */ }
  const url = new URL(`https://${CODE}.goatcounter.com/count`);
  url.search = new URLSearchParams({
    p: path, t: 'Frens', e: isEvent, r: from === location.origin ? '' : from,
    s: `${screen.width},${screen.height},${devicePixelRatio || 1}`, rnd: Math.random().toString(36).slice(2),
  });
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.src = url;
}

export const countVisit = () => {
  send('/', false);
  document.getElementById('counted').hidden = !on;
};
/** `how` is one of: one-slide, zip, photos. */
export const countSave = how => send(`saved-${how}`, true);
