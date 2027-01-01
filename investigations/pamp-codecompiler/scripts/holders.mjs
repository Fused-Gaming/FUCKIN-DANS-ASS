// Top-20 token accounts and their owner wallets for a mint. Read-only RPC calls.
import { openDb, addSource, writeCsv, nowUtc } from '../lib/db.mjs';
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const MINT = process.argv[2];
if (!MINT) throw new Error('usage: holders.mjs <mint>  (SOLANA_RPC_URL for the endpoint)');
const call = async (method, params) => {
  const r = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  if (r.error) throw new Error(JSON.stringify(r.error));
  return r.result;
};
const db = openDb();
const src = addSource(db, 'solana-rpc', 'SOLANA_RPC_URL (key redacted)', 'getTokenLargestAccounts + getMultipleAccounts(jsonParsed)');
const supply = Number(db.prepare('SELECT supply_ui FROM token_profile WHERE mint = ?').get(MINT)?.supply_ui ?? 0);
const largest = (await call('getTokenLargestAccounts', [MINT])).value.slice(0, 20);
const accts = await call('getMultipleAccounts', [largest.map((a) => a.address), { encoding: 'jsonParsed' }]);
const rows = largest.map((a, i) => ({
  mint: MINT, rank: i + 1, token_account: a.address,
  owner: accts.value[i]?.data?.parsed?.info?.owner ?? null,
  amount_ui: a.uiAmount, pct_supply: supply ? +((a.uiAmount / supply) * 100).toFixed(4) : null,
}));
db.prepare('DELETE FROM token_holders WHERE mint = ?').run(MINT);
const ins = db.prepare('INSERT INTO token_holders (mint, rank, token_account, owner, amount_ui, pct_supply, source_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
for (const r of rows) ins.run(r.mint, r.rank, r.token_account, r.owner, r.amount_ui, r.pct_supply, src);
writeCsv(`onchain/holders_${MINT.slice(0, 8)}.csv`, ['mint', 'rank', 'token_account', 'owner', 'amount_ui', 'pct_supply'], rows);
console.log(JSON.stringify({ fetched_utc: nowUtc(), mint: MINT, holders: rows.length }));
for (const r of rows) console.log(r.rank, r.owner, r.amount_ui, r.pct_supply + '%');
db.close();
