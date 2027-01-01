// Parses saved waybacktweets results (from the hosted Streamlit app, via Playwright)
// into exports/social/<handle>.csv and the social_posts table. Read-only against the archive.
import { readFileSync } from 'node:fs';
import { openDb, addSource, writeCsv, nowUtc } from '../lib/db.mjs';

const [handle, pagesFile] = process.argv.slice(2);
if (!handle || !pagesFile) throw new Error('usage: parse-wayback-tweets.mjs <handle> <pages-json>');
const pages = JSON.parse(readFileSync(pagesFile, 'utf8'));
const MINT_RE = /\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/g;
const rows = [];
for (const pg of pages) {
  const archived = pg.links.filter((l) => l.text === 'archived url').map((l) => l.href);
  const original = pg.links.filter((l) => l.text === 'original url').map((l) => l.href);
  const parts = pg.text.split('archived url').slice(1);
  parts.forEach((part, i) => {
    const saved = (part.match(/Saved at: ([\d-]+ [\d:]+)/) || [])[1] || '';
    const afterHeader = part.split(/Saved at: [\d-]+ [\d:]+\n\n/)[1] || '';
    const lines = afterHeader.split('\n').map((s) => s.trim()).filter(Boolean);
    const author = lines.length ? lines[lines.length - 1] : '';
    const body = lines.slice(0, -1).join(' ');
    const originalUrl = original[i] || '';
    const postId = (originalUrl.match(/status\/(\d+)/) || [])[1] || '';
    const mints = [...new Set([...body.matchAll(MINT_RE)].map((m) => m[1]))];
    rows.push({
      platform: 'x', handle, post_id: postId, saved_at_utc: saved, author_line: author,
      text: body, is_retweet: /^RT @|^Retweet\b/.test(body) || /\bRetweet\b/.test(lines[0] || '') ? 1 : 0,
      archived_url: archived[i] || '', original_url: originalUrl, page: pg.p, mints: mints.join(' '),
    });
  });
}
const cols = ['platform', 'handle', 'post_id', 'saved_at_utc', 'author_line', 'text', 'is_retweet', 'archived_url', 'original_url', 'page', 'mints'];
writeCsv(`social/${handle}.csv`, cols, rows);
const db = openDb();
const src = addSource(db, 'waybacktweets-hosted', 'https://waybacktweets-legacy.streamlit.app/ (Playwright)', 'Wayback CDX via hosted Streamlit app, pages 1..n');
const ins = db.prepare(`INSERT OR IGNORE INTO social_posts (platform, handle, post_id, created_utc, text, url, is_retweet, source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
for (const r of rows) ins.run('x', handle, r.post_id || r.archived_url, null, r.text, r.original_url, r.is_retweet, src);
db.close();
console.log(JSON.stringify({ handle, rows: rows.length, fetched_utc: nowUtc(), mint_hits: rows.filter((r) => r.mints).length }));
