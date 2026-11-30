<p align="center">
  <img src="assets/cover.png" alt="Ebti cover" width="960" />
</p>

<p align="center">
  <img src="assets/logo.png" alt="Ebti logo" width="96" />
</p>

<h1 align="center">Ebti</h1>

<p align="center">
  <strong>Open-source market event engine. One record for every venue.</strong><br />
  Solana, Robinhood Chain, and a file import become the same event: who, action, asset, time, and a proof.
</p>

<p align="center">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-blue" />
  <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D22-339933" />
  <img alt="Tests" src="https://github.com/Wangdev0/ebti/actions/workflows/test.yml/badge.svg" />
</p>

A wallet on Solana, a transfer on Robinhood Chain, and a row from a brokerage file do not share a format. Ebti gives them one. Each row says who acted, what they did, which asset moved, when it happened, and which transaction or source line it came from. Edit the row and the proof no longer matches.

## Run

Node 22 or newer.

```bash
npm install
npm test
npm run demo
```

`npm run demo` reads the three samples, writes `out/events.jsonl`, and checks every row.

```bash
npx ebti ingest --venue solana --input fixtures/solana.json --out out/events.jsonl
npx ebti ingest --venue robinhood-chain --input fixtures/robinhood.json --out out/events.jsonl --append
npx ebti ingest --venue file --input fixtures/trades.csv --out out/events.jsonl --append
npx ebti verify --events out/events.jsonl
npx ebti query --events out/events.jsonl --asset USDC
```

`--venue` accepts `solana`, `robinhood-chain` (`robinhood`), and `file` (`csv`).

## One record

This swap comes from `fixtures/solana.json`. The `id` is the content hash.

```json
{
  "id": "89fa49dc0383f184fec18af001d5ce51c2758ecb4e8a6a72cc52e7b2453ae378",
  "venue": "solana",
  "account": "7EqQdEULxWcraVx3mXKFjc84LhCkMG78XXQqHj3nF6nL",
  "action": "swap",
  "asset": { "kind": "token", "symbol": "USDC", "address": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  "amount": "250000000",
  "quoteAsset": { "kind": "native", "symbol": "SOL", "address": "native" },
  "quoteAmount": "2000000000",
  "time": "2026-11-30T00:00:00.000Z",
  "proof": {
    "method": "signature",
    "ref": "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW",
    "block": "312000111",
    "chainId": "solana",
    "contentHash": "89fa49dc0383f184fec18af001d5ce51c2758ecb4e8a6a72cc52e7b2453ae378"
  }
}
```

| Field | Meaning |
| --- | --- |
| `account` | Who |
| `action` | `buy`, `sell`, `swap`, `mint`, `transfer`, `list`, `cancel`, `fill` |
| `asset` / `amount` | What moved, in base units |
| `quoteAsset` / `quoteAmount` | What was given, for a buy, sell, or swap |
| `time` | UTC, `2026-11-30T00:00:00.000Z` |
| `proof` | Solana signature, chain transaction hash, or `file:line`, plus the content hash |

The hash rules are in [docs/event-format.md](docs/event-format.md).

## Venues

- **Solana.** Balance changes. One asset in and one asset out is a swap. A fee-sized SOL change is ignored. A failed transaction is skipped.
- **Robinhood Chain.** Chain id `4663`. A mint from the zero address, a two-sided swap, and an explicit list, cancel, or fill use the same record.
- **File.** A headered CSV. Set the `venue` column to name the source, including a brokerage export. Amounts are base-unit integers.

## Proof

`ebti verify` recomputes the hash and checks the anchor. The anchor points at the transaction or the source line. It does not re-execute the chain.

## License

MIT. See [LICENSE](LICENSE).
