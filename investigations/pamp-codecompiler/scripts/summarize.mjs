// Quick read-only summary of the case database, printed to stdout.
import { openDb } from '../lib/db.mjs';
const db = openDb();
const q = (sql, ...a) => db.prepare(sql).all(...a);
console.log('signature range:', q('SELECT MIN(block_time_utc) AS first_utc, MAX(block_time_utc) AS last_utc, COUNT(*) AS n, SUM(err IS NOT NULL) AS errored FROM mint_signatures'));
console.log('signatures per day (first 30 days):', q("SELECT substr(block_time_utc,1,10) AS day, COUNT(*) AS n FROM mint_signatures GROUP BY day ORDER BY day LIMIT 30"));
console.log('candidates:', q('SELECT mint, symbol, dex_id, liquidity_usd, volume_h24_usd, market_cap_usd, is_primary, pair_created_ms FROM candidate_tokens ORDER BY liquidity_usd DESC'));
db.close();
