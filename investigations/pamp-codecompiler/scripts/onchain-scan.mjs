// Scan Solana for tokens named/symbolled "PAMP", record them, and pull on-chain
// facts (authorities, supply, top holders, mint signatures) for the primary candidate.
//
// Read-only: only public RPC reads and public DexScreener search. No keys, no writes
// to any chain. Output goes to case.db and exports/onchain/*.csv.
import { openDb, addSource, nowUtc, writeCsv, sleep } from '../lib/db.mjs';

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const SYMBOL = 'PAMP';

// The public RPC throttles some methods per call (e.g. getTokenLargestAccounts), so
// retries back off progressively. maxAttempts/baseDelayMs are tuned per method.
async function rpc(method, params, maxAttempts = 4, baseDelayMs = 1500) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    if (res.status === 429) { await sleep(baseDelayMs * attempt); continue; }
    const body = await res.json();
    // -32019 "Failed to query long-term storage" is transient on public RPC nodes.
    if (body.error?.code === -32019 && attempt < maxAttempts) { await sleep(baseDelayMs * attempt); continue; }
    if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
    await sleep(250);
    return body.result;
  }
  throw new Error(`${method}: rate limited after ${maxAttempts} attempts`);
}

async function dexSearch() {
  const url = `https://api.dexscreener.com/latest/dex/search?q=${SYMBOL}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`DexScreener HTTP ${res.status}`);
  return { url, json: await res.json() };
}

const db = openDb();
const scanStart = nowUtc();
db.prepare('INSERT OR REPLACE INTO case_meta (key, value) VALUES (?, ?)').run('last_onchain_scan_utc', scanStart);

// 1) Candidate discovery -------------------------------------------------------
const { url: dexUrl, json: dex } = await dexSearch();
const dexSrc = addSource(db, 'dexscreener', dexUrl, 'Token search for symbol PAMP, chain solana filter applied locally');
const solPairs = (dex.pairs || []).filter(
  (p) => p.chainId === 'solana' && p.baseToken?.symbol?.toUpperCase() === SYMBOL
);

// One row per base-token mint; keep the pair with the most liquidity as its representative.
const byMint = new Map();
for (const p of solPairs) {
  const mint = p.baseToken.address;
  const cur = byMint.get(mint);
  const liq = p.liquidity?.usd ?? 0;
  if (!cur || liq > (cur.liquidity?.usd ?? 0)) byMint.set(mint, p);
}
const candidates = [...byMint.values()].sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
const primaryMint = candidates[0]?.baseToken.address;

const upsertCandidate = db.prepare(`
  INSERT INTO candidate_tokens (mint, symbol, name, dex_id, pair_address, liquidity_usd, market_cap_usd,
    volume_h24_usd, pair_created_ms, source_id, is_primary, notes)
  VALUES (@mint, @symbol, @name, @dex_id, @pair_address, @liquidity_usd, @market_cap_usd,
    @volume_h24_usd, @pair_created_ms, @source_id, @is_primary, @notes)
  ON CONFLICT(mint) DO UPDATE SET liquidity_usd = excluded.liquidity_usd,
    market_cap_usd = excluded.market_cap_usd, volume_h24_usd = excluded.volume_h24_usd,
    source_id = excluded.source_id, is_primary = excluded.is_primary`);

for (const p of candidates) {
  upsertCandidate.run({
    mint: p.baseToken.address,
    symbol: p.baseToken.symbol,
    name: p.baseToken.name,
    dex_id: p.dexId,
    pair_address: p.pairAddress,
    liquidity_usd: p.liquidity?.usd ?? null,
    market_cap_usd: p.marketCap ?? null,
    volume_h24_usd: p.volume?.h24 ?? null,
    pair_created_ms: p.pairCreatedAt ?? null,
    source_id: dexSrc,
    is_primary: p.baseToken.address === primaryMint ? 1 : 0,
    notes: p.baseToken.address === primaryMint
      ? 'Highest-liquidity PAMP pair at scan time. Not yet confirmed as the operator-named token.'
      : 'Same symbol, different mint. Name collisions are common; treated as unverified.',
  });
}

// 2) Mint profile for every candidate (cheap: one getAccountInfo each) ----------
const upsertProfile = db.prepare(`
  INSERT INTO token_profile (mint, decimals, supply_raw, supply_ui, mint_authority, freeze_authority, source_id, fetched_utc)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(mint) DO UPDATE SET decimals=excluded.decimals, supply_raw=excluded.supply_raw,
    supply_ui=excluded.supply_ui, mint_authority=excluded.mint_authority,
    freeze_authority=excluded.freeze_authority, source_id=excluded.source_id, fetched_utc=excluded.fetched_utc`);

const rpcSrc = addSource(db, 'solana-rpc', RPC, 'getAccountInfo(jsonParsed) per candidate mint');
const profiles = [];
for (const p of candidates) {
  const mint = p.baseToken.address;
  const info = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
  const parsed = info?.value?.data?.parsed?.info;
  if (!parsed) {
    profiles.push({ mint, error: 'not a parsed SPL mint or account missing' });
    continue;
  }
  const decimals = parsed.decimals;
  const supplyRaw = parsed.supply;
  const supplyUi = Number(supplyRaw) / 10 ** decimals;
  upsertProfile.run(mint, decimals, supplyRaw, supplyUi,
    parsed.mintAuthority ?? null, parsed.freezeAuthority ?? null, rpcSrc, nowUtc());
  profiles.push({ mint, decimals, supplyUi, mintAuthority: parsed.mintAuthority ?? null,
    freezeAuthority: parsed.freezeAuthority ?? null });
}

// 3) Holders and mint signatures for the primary candidate ----------------------
let holderRows = [];
let sigRows = [];
let holderError = null;
if (primaryMint) {
  const profile = profiles.find((x) => x.mint === primaryMint);
  const supplyUi = profile?.supplyUi ?? null;
  try {
    const largest = await rpc('getTokenLargestAccounts', [primaryMint], 6, 20000);
    const accounts = largest.value.slice(0, 20);
    const owners = await rpc('getMultipleAccounts', [accounts.map((a) => a.address), { encoding: 'jsonParsed' }]);

    db.prepare('DELETE FROM token_holders WHERE mint = ?').run(primaryMint);
    const insH = db.prepare(`INSERT INTO token_holders (mint, rank, token_account, owner, amount_ui, pct_supply, source_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    accounts.forEach((a, i) => {
      const owner = owners.value[i]?.data?.parsed?.info?.owner ?? null;
      const amt = a.uiAmount ?? Number(a.amount) / 10 ** (profile?.decimals ?? a.decimals);
      const pct = supplyUi ? (amt / supplyUi) * 100 : null;
      insH.run(primaryMint, i + 1, a.address, owner, amt, pct, rpcSrc);
      holderRows.push({ mint: primaryMint, rank: i + 1, token_account: a.address, owner, amount_ui: amt,
        pct_supply: pct == null ? '' : pct.toFixed(4) });
    });
  } catch (err) {
    holderError = String(err.message || err);
    console.error('holder fetch failed:', holderError);
  }

  // Page backwards through history (newest first) until exhausted or the page cap is hit.
  // A failed page keeps the pages already collected and marks the history as partial.
  const MAX_PAGES = 30;
  const sigs = [];
  let before;
  let sigsComplete = true;
  let sigError = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const opts = { limit: 1000 };
    if (before) opts.before = before;
    let batch;
    try {
      batch = await rpc('getSignaturesForAddress', [primaryMint, opts], 6, 20000);
    } catch (err) {
      sigsComplete = false;
      sigError = String(err.message || err);
      console.error('signature page failed; keeping partial history:', sigError);
      break;
    }
    sigs.push(...batch);
    if (batch.length < 1000) break;
    if (page === MAX_PAGES - 1) sigsComplete = false;
    before = batch[batch.length - 1].signature;
  }
  db.prepare('INSERT OR REPLACE INTO case_meta (key, value) VALUES (?, ?)')
    .run('primary_signatures_complete', String(sigsComplete));
  if (sigError) db.prepare('INSERT OR REPLACE INTO case_meta (key, value) VALUES (?, ?)')
    .run('primary_signatures_error', sigError);
  db.prepare('DELETE FROM mint_signatures WHERE mint = ?').run(primaryMint);
  const insS = db.prepare(`INSERT INTO mint_signatures (mint, signature, slot, block_time_utc, err, memo, source_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  for (const s of sigs) {
    const t = s.blockTime ? new Date(s.blockTime * 1000).toISOString() : null;
    const err = s.err ? JSON.stringify(s.err) : null;
    insS.run(primaryMint, s.signature, s.slot, t, err, s.memo ?? null, rpcSrc);
    sigRows.push({ mint: primaryMint, signature: s.signature, slot: s.slot, block_time_utc: t,
      err: err ?? '', memo: s.memo ?? '' });
  }
}

// 4) CSV exports -----------------------------------------------------------------
const cand = db.prepare(`SELECT c.*, p.decimals, p.supply_ui, p.mint_authority, p.freeze_authority
  FROM candidate_tokens c LEFT JOIN token_profile p USING (mint) ORDER BY liquidity_usd DESC`).all();
writeCsv('onchain/candidate_tokens.csv',
  ['mint', 'symbol', 'name', 'is_primary', 'dex_id', 'pair_address', 'liquidity_usd', 'market_cap_usd',
   'volume_h24_usd', 'pair_created_ms', 'decimals', 'supply_ui', 'mint_authority', 'freeze_authority', 'notes'],
  cand);
writeCsv('onchain/primary_top_holders.csv',
  ['mint', 'rank', 'token_account', 'owner', 'amount_ui', 'pct_supply'], holderRows);
writeCsv('onchain/primary_mint_signatures.csv',
  ['mint', 'signature', 'slot', 'block_time_utc', 'err', 'memo'], sigRows);

console.log(JSON.stringify({
  scanStart,
  dexCandidates: candidates.length,
  primaryMint,
  profiles,
  holdersSaved: holderRows.length,
  holderError,
  signaturesSaved: sigRows.length,
  signaturesComplete: primaryMint ? (db.prepare("SELECT value FROM case_meta WHERE key='primary_signatures_complete'").get()?.value ?? null) : null,
}, null, 2));
db.close();
