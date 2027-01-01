// Read-only: summarize the stored primary-mint signature history into an hourly profile CSV.
import { openDb, writeCsv } from '../lib/db.mjs';
const MINT = '48M84hTFiYj1PUUTrWHjLz1uWm5BTSMEWqBN1gxDpump';
const db = openDb();
const rows = db.prepare(`SELECT substr(block_time_utc,1,13) || ':00Z' AS hour_utc, COUNT(*) AS signatures,
  SUM(err IS NOT NULL) AS failed, MIN(slot) AS first_slot, MAX(slot) AS last_slot
  FROM mint_signatures WHERE mint = ? GROUP BY hour_utc ORDER BY hour_utc`).all(MINT);
writeCsv('onchain/primary_mint_activity_by_hour.csv', ['hour_utc', 'signatures', 'failed', 'first_slot', 'last_slot'], rows);
const tot = db.prepare('SELECT COUNT(*) n, SUM(err IS NOT NULL) f, MIN(block_time_utc) a, MAX(block_time_utc) b FROM mint_signatures WHERE mint = ?').get(MINT);
console.log(JSON.stringify({ hours: rows.length, signatures: tot.n, failed: tot.f, first: tot.a, last: tot.b }));
db.close();
