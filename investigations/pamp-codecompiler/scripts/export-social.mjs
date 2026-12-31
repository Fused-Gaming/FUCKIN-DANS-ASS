// Export public post history for each account listed in social_accounts to
// exports/social/<handle>.csv, and record posts in case.db.
//
// Requires an X API v2 bearer token in X_BEARER_TOKEN (read-only app token).
// Without it the script does nothing and says so. It never writes an empty CSV
// as if it were a real export.
//
// Usage:
//   X_BEARER_TOKEN=... node scripts/export-social.mjs                # all accounts in seeds/accounts.csv
//   X_BEARER_TOKEN=... node scripts/export-social.mjs somehandle     # one account
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb, addSource, nowUtc, writeCsv, sleep, CASE_DIR } from '../lib/db.mjs';

const TOKEN = process.env.X_BEARER_TOKEN;
if (!TOKEN) {
  console.error('X_BEARER_TOKEN is not set. No social exports were produced.');
  process.exit(2);
}

const API = 'https://api.x.com/2';
const MAX_PAGES = 50; // 50 pages x 100 posts = 5,000 posts per account ceiling

async function xget(path, params = {}) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetch(url, { headers: { authorization: `Bearer ${TOKEN}` } });
    if (res.status === 429) {
      const reset = Number(res.headers.get('x-rate-limit-reset') || 0);
      const waitMs = reset ? Math.max(reset * 1000 - Date.now(), 1000) + 1000 : 60000 * attempt;
      console.error(`rate limited; waiting ${Math.round(waitMs / 1000)}s`);
      await sleep(waitMs);
      continue;
    }
    if (!res.ok) throw new Error(`X API ${res.status} for ${path}: ${(await res.text()).slice(0, 300)}`);
    return res.json();
  }
  throw new Error(`X API rate limit persisted for ${path}`);
}

function loadSeed() {
  const seed = join(CASE_DIR, 'seeds', 'accounts.csv');
  if (!existsSync(seed)) return [];
  const [header, ...lines] = readFileSync(seed, 'utf8').trim().split(/\r?\n/);
  const cols = header.split(',').map((c) => c.trim());
  return lines.filter(Boolean).map((line) => {
    const cells = line.split(',');
    return Object.fromEntries(cols.map((c, i) => [c, (cells[i] ?? '').trim()]));
  });
}

const db = openDb();
const only = process.argv[2]?.replace(/^@/, '');
const seed = loadSeed();
const accounts = seed.filter((a) => a.handle && (!only || a.handle.toLowerCase() === only.toLowerCase()));

if (accounts.length === 0) {
  console.error('No accounts to export. Add handles to seeds/accounts.csv first.');
  process.exit(3);
}

const upsertAcct = db.prepare(`INSERT INTO social_accounts (handle, platform, display_name, role, basis, source_id, added_utc)
  VALUES (?, 'x', ?, ?, ?, ?, ?) ON CONFLICT(handle) DO UPDATE SET role=excluded.role, basis=excluded.basis`);
const upsertPost = db.prepare(`INSERT INTO social_posts (platform, handle, post_id, created_utc, text, url, is_reply,
  is_retweet, like_count, repost_count, reply_count, quote_count, view_count, source_id)
  VALUES ('x', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(platform, post_id) DO UPDATE SET like_count=excluded.like_count, repost_count=excluded.repost_count`);

const columns = ['handle', 'post_id', 'created_utc', 'is_reply', 'is_retweet', 'text', 'url',
  'like_count', 'repost_count', 'reply_count', 'quote_count', 'view_count'];

for (const acct of accounts) {
  const handle = acct.handle.replace(/^@/, '');
  console.error(`== @${handle}`);
  const apiSrc = addSource(db, 'x-api', `${API}/users/by/username/${handle}`, 'Public posts via X API v2, read-only token');
  const user = (await xget(`/users/by/username/${handle}`, { 'user.fields': 'created_at,description,public_metrics' })).data;
  if (!user) throw new Error(`no user record for @${handle}`);

  upsertAcct.run(handle, user.name ?? null, acct.role || null, acct.basis || null, apiSrc, nowUtc());

  const rows = [];
  let token;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = {
      max_results: 100,
      'tweet.fields': 'created_at,public_metrics,referenced_tweets,in_reply_to_user_id',
      exclude: '',
    };
    if (token) params.pagination_token = token;
    const body = await xget(`/users/${user.id}/tweets`, params);
    for (const t of body.data ?? []) {
      const m = t.public_metrics ?? {};
      const refs = t.referenced_tweets ?? [];
      const row = {
        handle,
        post_id: t.id,
        created_utc: t.created_at ?? null,
        is_reply: t.in_reply_to_user_id ? 1 : 0,
        is_retweet: refs.some((r) => r.type === 'retweeted') ? 1 : 0,
        text: t.text,
        url: `https://x.com/${handle}/status/${t.id}`,
        like_count: m.like_count ?? null,
        repost_count: m.retweet_count ?? null,
        reply_count: m.reply_count ?? null,
        quote_count: m.quote_count ?? null,
        view_count: m.impression_count ?? null,
      };
      rows.push(row);
      upsertPost.run(handle, t.id, row.created_utc, row.text, row.url, row.is_reply, row.is_retweet,
        row.like_count, row.repost_count, row.reply_count, row.quote_count, row.view_count, apiSrc);
    }
    token = body.meta?.next_token;
    if (!token) break;
  }

  const file = writeCsv(`social/${handle}.csv`, columns, rows);
  console.error(`   ${rows.length} posts -> ${file}`);
}

db.close();
