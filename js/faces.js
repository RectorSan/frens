// Finds the main face in a photo, on the visitor's own device, so framing never cuts it off.
const SIDE = 560, LIKELY = 20, SURE = 60; // patterns such as jewellery can reach 30, clear faces go well past 60

let ready;
const load = () => ready ||= Promise.all([import('../vendor/pico.js'), import('../vendor/facefinder.js')]).then(([pico, data]) => {
  const bytes = Int8Array.from(atob(data.default), c => c.charCodeAt(0));
  return { pico: pico.default, isFace: pico.default.unpack_cascade(bytes) };
});

/** The face as fractions of the picture: { cx, cy, w, h, sure }, or null when there isn't a clear one. */
export async function findFace(img) {
  try {
    const { pico, isFace } = await load();
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const k = Math.min(1, SIDE / Math.max(iw, ih)), w = Math.round(iw * k), h = Math.round(ih * k);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    let best = null;
    for (const degrees of [0, -20, 20]) { // every angle is tried: a tilted head can score far above a chance upright match
      const a = degrees * Math.PI / 180;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      g.translate(w / 2, h / 2);
      g.rotate(a);
      g.drawImage(img, -w / 2, -h / 2, w, h);
      const rgba = g.getImageData(0, 0, w, h).data, pixels = new Uint8Array(w * h);
      for (let i = 0; i < pixels.length; i++) pixels[i] = (2 * rgba[4 * i] + 7 * rgba[4 * i + 1] + rgba[4 * i + 2]) / 10;
      const found = pico.run_cascade({ pixels, nrows: h, ncols: w, ldim: w }, isFace,
        { shiftfactor: 0.08, minsize: 32, maxsize: Math.max(w, h), scalefactor: 1.1 });
      for (const [y, x, size, score] of pico.cluster_detections(found, 0.2)) {
        if (score < LIKELY || score <= (best?.score || 0)) continue;
        const dx = x - w / 2, dy = y - h / 2; // turn the spot back to where it is in the upright picture
        best = { score, cx: (dx * Math.cos(a) + dy * Math.sin(a)) / w + 0.5, cy: (dy * Math.cos(a) - dx * Math.sin(a)) / h + 0.5, w: size / w, h: size / h };
      }
    }
    return best && { cx: best.cx, cy: best.cy, w: best.w, h: best.h, sure: best.score >= SURE };
  } catch (e) {
    console.error(e); // framing still works without it
    return null;
  }
}
