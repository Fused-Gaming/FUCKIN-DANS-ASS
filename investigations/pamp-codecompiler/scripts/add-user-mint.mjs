// Record an operator-supplied mint in the case database and read its on-chain profile.
import { openDb, addSource, nowUtc, writeCsv } from '../lib/db.mjs';
const MINT = process.argv[2];
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
if (!MINT) throw new Error('usage: add-user-mint.mjs <mint>');
const db = openDb();
const res = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [MINT, { encoding: 'jsonParsed' }] }) });
const info = (await res.json()).result?.value?.data?.parsed?.info;
if (!info) throw new Error('mint not found or not a parsed SPL mint');
const src = addSource(db, 'solana-rpc', RPC, 'getAccountInfo(jsonParsed) for operator-supplied mint');
const supplyUi = Number(info.supply) / 10 ** info.decimals;
db.prepare(`INSERT INTO candidate_tokens (mint, symbol, name, source_id, is_primary, notes)
  VALUES (?, 'PAMP', NULL, ?, 0, 'Operator-supplied mint. Confirmed by the user in conversation; no DEX pair listed at retrieval time.')
  ON CONFLICT(mint) DO NOTHING`).run(MINT, src);
db.prepare(`INSERT INTO token_profile (mint, decimals, supply_raw, supply_ui, mint_authority, freeze_authority, source_id, fetched_utc)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(mint) DO UPDATE SET supply_raw=excluded.supply_raw, supply_ui=excluded.supply_ui`)
  .run(MINT, info.decimals, info.supply, supplyUi, info.mintAuthority ?? null, info.freezeAuthority ?? null, src, nowUtc());
let holders = [];
let holderError = null;
try {
  const largest = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenLargestAccounts', params: [MINT] }) })).json();
  if (largest.error) throw new Error(JSON.stringify(largest.error));
  const accts = largest.result.value.slice(0, 20);
  const owners = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [accts.map((a) => a.address), { encoding: 'jsonParsed' }] }) })).json();
  holders = accts.map((a, i) => ({ mint: MINT, rank: i + 1, token_account: a.address,
    owner: owners.result.value[i]?.data?.parsed?.info?.owner ?? null, amount_ui: a.uiAmount,
    pct_supply: ((a.uiAmount / supplyUi) * 100).toFixed(4) }));
} catch (e) { holderError = String(e.message || e); }
db.prepare('DELETE FROM token_holders WHERE mint = ?').run(MINT);
const ins = db.prepare('INSERT INTO token_holders (mint, rank, token_account, owner, amount_ui, pct_supply, source_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
for (const h of holders) ins.run(h.mint, h.rank, h.token_account, h.owner, h.amount_ui, Number(h.pct_supply), src);
writeCsv('onchain/user_mint_top_holders.csv', ['mint', 'rank', 'token_account', 'owner', 'amount_ui', 'pct_supply'], holders);
console.log(JSON.stringify({ mint: MINT, decimals: info.decimals, supplyUi, mintAuthority: info.mintAuthority, freezeAuthority: info.freezeAuthority, holders: holders.length, holderError }));
db.close();
