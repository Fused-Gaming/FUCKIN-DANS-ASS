# Case workspace: $PAMP / CodeCompiler (Dru Mundorff)

Investigation of a reported Solana memecoin ($PAMP) and the people and accounts
associated with it. Status: **in progress; the allegation linking the named people
to $PAMP is not yet corroborated by public sources.** See `FINDINGS.md`.

## Layout

| Path | What it is |
| --- | --- |
| `case.db` | SQLite case database (gitignored by the repo's `*.db` rule). Schema in `schema.sql`. |
| `schema.sql` | Tables: sources, candidate tokens, token profile, holders, mint signatures, social accounts, social posts. |
| `lib/db.mjs` | Shared helpers (DB open, source logging, CSV writer). |
| `scripts/onchain-scan.mjs` | Read-only Solana scan: candidate mints, authorities, supply, holders, signatures. |
| `scripts/export-social.mjs` | Exports public X post history per account to `exports/social/<handle>.csv`. Needs `X_BEARER_TOKEN`. |
| `seeds/accounts.csv` | Social handles in scope. **Empty until handles are confirmed with a cited source.** |
| `exports/onchain/` | CSVs from the on-chain scan. |
| `exports/social/` | One CSV per account (created only when posts are retrieved). |

## Reproduce

```bash
cd investigations/pamp-codecompiler
node scripts/onchain-scan.mjs
# after adding handles to seeds/accounts.csv:
X_BEARER_TOKEN=<read-only token> node scripts/export-social.mjs
```

Node 22+ is required (uses the built-in `node:sqlite`; no native install).

## Method and limits

- **Token identity.** Many Solana tokens are named "PAMP". The scan records every
  DexScreener match for symbol `PAMP` on Solana and flags the highest-liquidity pair
  as *primary*. That flag is a working assumption, not a confirmed identity. The
  operator's verified mint address should replace it.
- **Authorities.** A null mint or freeze authority means the authority was revoked
  at the time of the read. It says nothing about who controls the other tokens.
- **Holders.** Top holders are token accounts, not people. Owners are read from the
  token account and may be exchanges, pools, custodians, or program-owned accounts.
  Nothing here identifies a natural person.
- **Social history.** The X API returns public posts only and is limited by the
  plan's quota. Deleted or suspended content is not recovered. The Wayback
  Machine route was not usable from this environment (see `FINDINGS.md`).
- **No attribution by resemblance.** Accounts or wallets are added only with a
  cited source. Shared names, similar avatars, or similar wording are not evidence.

## Privacy

Victim and beneficiary lists are wallet-level and built from public chain data.
Do not publish personal details about individuals who are not public figures.
Exports contain public posts and public on-chain records only.
