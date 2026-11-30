// Pulls the channel's public long-form RSS feed (UULF playlist, falling back to
// the channel feed with /shorts/ filtered out) and merges it into data/videos.json.
// The feed only lists the 15 newest uploads, so we merge instead of overwrite.
import fs from 'node:fs';

const CHANNEL = 'UCrgATm2Cr_rK_VoARwFBFFA';
const LONG_FORM_PLAYLIST = `UULF${CHANNEL.slice(2)}`;
const FEEDS = [
  `https://www.youtube.com/feeds/videos.xml?playlist_id=${LONG_FORM_PLAYLIST}`,
  `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL}`,
];
const FILE = new URL('../data/videos.json', import.meta.url);

const decode = (s = '') =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
const pick = (s, re) => (s.match(re) || [])[1] || '';

const existing = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { videos: [] };

async function fetchFeed() {
  let lastErr;
  for (const url of FEEDS) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      const entries = xml.split('<entry>').slice(1).map((e) => ({
        id: pick(e, /<yt:videoId>([^<]+)/),
        link: pick(e, /<link rel="alternate" href="([^"]+)"/),
        title: decode(pick(e, /<title>([^<]*)/)),
        published: pick(e, /<published>([^<]+)/),
        views: Number(pick(e, /views="(\d+)"/)) || 0,
        description: decode(pick(e, /<media:description>([\s\S]*?)<\/media:description>/)).trim().slice(0, 500),
      })).filter((v) => v.id && !/\/shorts\//.test(v.link))
        .map(({ link, ...v }) => v);
      if (entries.length) return entries;
      lastErr = new Error('feed had no long-form entries');
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

try {
  const fresh = await fetchFeed();

  const byId = new Map(existing.videos.filter((v) => !v.short).map((v) => [v.id, v]));
  for (const v of fresh) byId.set(v.id, v);
  const videos = [...byId.values()].sort((a, b) => b.published.localeCompare(a.published));
  const out = { channel: CHANNEL, ...(existing.pinned ? { pinned: existing.pinned } : {}), videos };
  fs.writeFileSync(FILE, JSON.stringify(out, null, 2) + '\n');
  console.log(`videos: ${videos.length} long-form total (${fresh.length} from feed)`);
} catch (err) {
  // Never break a deploy because YouTube was unreachable: keep what we have.
  console.warn(`videos: fetch failed (${err.message}); keeping ${existing.videos.length} existing`);
}
