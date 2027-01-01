# $PAMP / CodeCompiler: findings to date

Status as of 2026-12-31 02:52 UTC. **Partial.** The people-to-token link is not corroborated, and most of the investigation tracks are blocked. Read the "Blocked" section before relying on anything here.

## 1. The allegation: not corroborated

- Searches for "Dru Mundorff", "codecompiler" and "$PAMP" with crypto terms returned no public record linking any of these names to a token, a promotion, or a scheme. Results were general rug-pull material and unrelated people with similar names. None were linked to this case.
- No X handle, wallet, or post has been supplied or found for the named people, so no social or wallet attribution has been made.
- Treat the premise as **unverified** until a primary source is supplied: the post, report, or thread that names the account and the token.

## 2. Which "$PAMP"? Eight Solana tokens share the symbol

DexScreener search for symbol `PAMP` on Solana returned eight distinct mints. Name collisions like this are common and are sometimes used to promote the wrong token. Each candidate is in `case.db` (`candidate_tokens`) and `exports/onchain/candidate_tokens.csv`.

| Role | Mint | DEX | Liquidity (USD) | 24h volume (USD) |
| --- | --- | --- | --- | --- |
| Primary (highest liquidity, working assumption) | `48M84hTFiYj1PUUTrWHjLz1uWm5BTSMEWqBN1gxDpump` | PumpSwap | ~1,433 | ~417 |
| Other | 6 more mints, liquidity under $1 or null | Meteora / pump.fun | 0 to 0.53 | under $70 |

The operator should confirm the correct mint. Every figure above is a snapshot from DexScreener and will change.

**Operator-supplied mint.** Later the operator supplied `FkJDv75u37igkb7safRWV5qS4cpwrTQfpuiRiihepump` as a $PAMP mint. Its on-chain profile is recorded in `candidate_tokens` and `token_profile` (decimals 6, supply about 999,950,224.07, mint and freeze authority revoked). At retrieval it listed no DEX pairs on DexScreener. Its top holders were not retrieved because the public RPC throttled the query. It is not yet linked to the named individuals or to the primary mint.

## 3. On-chain facts for the primary mint (read from Solana RPC)

- **Decimals** 6; **supply** 965,596,928.868649.
- **Mint authority: revoked (null).** **Freeze authority: revoked (null).** Nobody can mint new supply or freeze accounts. This is the same for all eight candidates.
- **Activity:** 268,234 signatures touch the mint (retrieved so far), 39,365 of them failed. Retrieved range: **2026-12-29 08:24:49 UTC to 2026-12-31 01:36:10 UTC.** Activity is heavily concentrated in the first hours (see `exports/onchain/primary_mint_activity_by_hour.csv`).
- **History is incomplete.** Paging was still returning older signatures when the run stopped, so the true first-activity time is earlier than 08:24:49. The 08:00 hour bucket is partial for the same reason.
- The pair was created 2026-12-29 09:10:46 UTC (DexScreener). Activity before that is consistent with pump.fun bonding-curve trading before the PumpSwap pair existed. This is an inference; verify before relying on it.

Signature counts show activity, not who did it or whether it was wash trading, bundled sniping or retail buying. Those questions need transaction-level parsing (see Blocked).

## 4. Victims and beneficiaries: not yet determined

- **Top holders: not retrieved.** The public Solana RPC throttled `getTokenLargestAccounts` on every attempt (six backoff attempts, repeated across runs). The code path is in place; re-run `scripts/onchain-scan.mjs` with a dedicated RPC endpoint.
- **Buyer and seller P&L (victims):** needs each swap parsed per wallet. That is not feasible on the public RPC for ~268k signatures. It needs an indexed data source.
- **Beneficiary concentration:** not computable yet. The first-hour volume is large and concentrated, which is worth a targeted look once holders are available.
- No individual has been identified as a victim or beneficiary. Attribution will be wallet-level and based on public chain data only.

## 5. Social accounts and post history: not started

- `seeds/accounts.csv` is empty. Accounts are added only with a cited source. No handles have been confirmed.
- The export pipeline (`scripts/export-social.mjs`) is written and waits for `X_BEARER_TOKEN`. It writes one CSV per account to `exports/social/` only when posts are actually retrieved. It has **not** been run against a live account, because no token or handle is available.
- The "tweet way back" utility was not found in this repository or by npm search by name. The Wayback Machine host (`web.archive.org`) is refused by this environment's network proxy, so that route is not available from here.

## 6. Blocked items and what unblocks them

| Item | Blocker | To unblock |
| --- | --- | --- |
| Top holders, victim and beneficiary analysis | Public Solana RPC throttles holder queries | Provide a dedicated Solana RPC URL (`SOLANA_RPC_URL`) and re-run `scripts/onchain-scan.mjs` |
| Full signature history | Public RPC paging, ~60k rows per run | Same RPC; run `scripts/resume-signatures.mjs` until it reports `complete: true` |
| Transaction-level flows (who bought, sold, where funds went) | Needs parsed transactions or an indexer | Provide an indexer or enrichment key, or approve a slower per-transaction scan |
| Social post history | No X API token, no confirmed handles | Provide a read-only `X_BEARER_TOKEN` and the handles with a cited source |
| "Tweet way back" recovery | Wayback host refused by proxy | Provide the utility's package name or a source with the same data, or an allowed network path |
| Link between named people and $PAMP | No public source found | Provide the source that makes the claim |

## 7. Files

- `case.db`: case database (gitignored). Tables: `sources`, `candidate_tokens`, `token_profile`, `token_holders` (empty), `mint_signatures`, `social_accounts` (empty), `social_posts` (empty).
- `exports/onchain/candidate_tokens.csv`: eight candidate mints with authorities and supply.
- `exports/onchain/primary_mint_activity_by_hour.csv`: hourly signature counts for the primary mint.
- `exports/onchain/primary_mint_signatures.csv`: about 46 MB, 268,234 rows. Large; consider keeping it out of version control.
- `exports/social/`: not created. No posts retrieved.

## 8. Sources

- DexScreener token search (`https://api.dexscreener.com/latest/dex/search?q=PAMP`): pair and liquidity snapshots. Retrieved 2026-12-31.
- Solana mainnet RPC (`https://api.mainnet-beta.solana.com`): `getAccountInfo`, `getTokenSupply`, `getSignaturesForAddress`. Retrieved 2026-12-31.
- Web searches for the named people and token (no corroborating results). Recorded as text here; there is no retrievable URL for the empty results.
