// Picture search over Wikipedia and Wikimedia Commons. Only the search words are sent, never photos.
// Results are limited to pictures those sites list as free to reuse, and each one keeps its credit.

async function ask(host, params) {
  const url = new URL(`https://${host}/w/api.php`);
  url.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, origin: '*', ...params });
  const res = await fetch(url, { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout?.(12000) });
  if (!res.ok) throw new Error(`Search answered ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.code);
  return (data.query?.pages || []).sort((a, b) => a.index - b.index);
}

const cleanName = file => file.replace(/^File:/, '').replace(/_/g, ' ');

async function fromArticles(words) {
  const pages = await ask('en.wikipedia.org', {
    generator: 'search', gsrsearch: words, gsrlimit: 12,
    prop: 'pageimages', piprop: 'thumbnail|name', pithumbsize: 330, pilimit: 12, pilicense: 'free',
  });
  return pages.filter(p => p.thumbnail && !p.title.startsWith('List of ')).map(p => ({ title: p.title, thumb: p.thumbnail.source, file: cleanName(p.pageimage) }));
}

async function fromCommons(words) {
  const pages = await ask('commons.wikimedia.org', {
    generator: 'search', gsrnamespace: 6, gsrsearch: `${words} filetype:bitmap`, gsrlimit: 18,
    prop: 'imageinfo', iiprop: 'url', iiurlwidth: 330,
  });
  return pages.filter(p => p.imageinfo?.[0]?.thumburl).map(p => ({
    title: cleanName(p.title).replace(/\.\w+$/, ''), thumb: p.imageinfo[0].thumburl, file: cleanName(p.title),
  }));
}

/** Article pictures first, since they are usually the obvious one. One source failing still gives results. */
export async function searchPictures(words) {
  const both = await Promise.allSettled([fromArticles(words), fromCommons(words)]);
  if (both.every(r => r.status === 'rejected')) throw both[0].reason;
  const seen = new Set();
  return both.flatMap(r => r.value || []).filter(r => !seen.has(r.file) && seen.add(r.file)).slice(0, 24);
}

/** Not img.decode(): that can stall while the tab is in the background. */
export const loaded = img => new Promise((ok, no) => {
  img.onload = ok;
  img.onerror = () => no(new Error('Picture could not be loaded'));
});

const plain = html => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.replace(/\s+/g, ' ').trim();

/** A stalled download would otherwise leave the person waiting forever. */
const inTime = ready => Promise.race([ready, new Promise((_, no) => setTimeout(no, 15000, new Error('Picture took too long')))]);

/** The larger picture, plus who made it. */
export async function getPicture(result) {
  const [page] = await ask('commons.wikimedia.org', {
    titles: `File:${result.file}`, prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: 960,
    iiextmetadatafilter: 'Artist|LicenseShortName',
  });
  const info = page?.imageinfo?.[0];
  if (!info) throw new Error('Picture not found');
  const img = new Image();
  img.crossOrigin = 'anonymous'; // without this the canvas could not be saved
  img.referrerPolicy = 'no-referrer';
  const ready = loaded(img);
  img.src = info.thumburl || info.url;
  await inTime(ready);
  return {
    img,
    credit: {
      title: result.file.replace(/\.\w+$/, ''),
      by: plain(info.extmetadata?.Artist?.value).slice(0, 120) || 'Unknown author',
      license: plain(info.extmetadata?.LicenseShortName?.value) || 'see link',
      url: info.descriptionurl,
    },
  };
}
