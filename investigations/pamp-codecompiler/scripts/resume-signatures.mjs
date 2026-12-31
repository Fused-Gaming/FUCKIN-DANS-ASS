// Continue paging the primary mint's signature history backwards from the oldest stored
// signature until the RPC returns a short page. Stores rows with INSERT OR IGNORE, then
// rewrites exports/onchain/primary_mint_signatures.csv from the database.
import { openDb, addSource, sleep, nowUtc, writeCsv } from '../lib/db.mjs';
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const MINT = '48M84hTFiYj1PUUTrWHjLz1uWm5BTSMEWqBN1gxDpump';
const MAX_PAGES = 60;
const db = openDb();
const src = addSource(db, 'solana-rpc', RPC, 'getSignaturesForAddress paged backwards (resume)');
const ins = db.prepare(`INSERT OR IGNORE INTO mint_signatures (mint, signature, slot, block_time_utc, err, memo, source_id)
  VALUES (?, ?, ?, ?, ?, ?, ?)`);

async function page(before) {
  const params = { limit: 1000, ...(before ? { before } : {}) };
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress', params: [MINT, params] }) });
    const body = await res.json();
    if (res.status === 429 || body.error?.code === -32019) { await sleep(15000 * attempt); continue; }
    if (body.error) throw new Error(JSON.stringify(body.error));
    await sleep(300);
    return body.result;
  }
  throw new Error('rate limited after 6 attempts');
}

let complete = false;
let pages = 0;
let error = null;
try {
  for (; pages < MAX_PAGES; pages++) {
    const oldest = db.prepare('SELECT signature FROM mint_signatures WHERE mint = ? ORDER BY block_time_utc ASC, slot ASC LIMIT 1').get(MINT);
    const batch = await page(oldest?.signature);
    for (const s of batch) {
      ins.run(MINT, s.signature, s.slot, s.blockTime ? new Date(s.blockTime * 1000).toISOString() : null,
        s.err ? JSON.stringify(s.err) : null, s.memo ?? null, src);
    }
    console.log(`page ${pages + 1}: ${batch.length} rows, total stored ${db.prepare('SELECT COUNT(*) n FROM mint_signatures WHERE mint = ?').get(MINT).n}`);
    if (batch.length < 1000) { complete = true; break; }
  }
} catch (err) {
  error = String(err.message || err);
  console.error('stopped:', error);
}
db.prepare('INSERT OR REPLACE INTO case_meta (key, value) VALUES (?, ?)').run('primary_signatures_complete', String(complete));
db.prepare('INSERT OR REPLACE INTO case_meta (key, value) VALUES (?, ?)').run('primary_signatures_resume_utc', nowUtc());
if (error) db.prepare('INSERT OR REPLACE INTO case_meta (key, value) VALUES (?, ?)').run('primary_signatures_error', error);

const rows = db.prepare('SELECT mint, signature, slot, block_time_utc, err, memo FROM mint_signatures WHERE mint = ? ORDER BY block_time_utc ASC, slot ASC').all(MINT);
writeCsv('onchain/primary_mint_signatures.csv', ['mint', 'signature', 'slot', 'block_time_utc', 'err', 'memo'], rows);
console.log(JSON.stringify({ complete, pagesThisRun: pages, totalStored: rows.length, error }));
db.close();
