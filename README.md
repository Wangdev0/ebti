<p align="center">
  <img src="assets/cover.png" alt="Ebti cover" width="960" />
</p>

<p align="center">
  <img src="assets/logo.png" alt="Ebti logo" width="96" />
</p>

<h1 align="center">Ebti</h1>

<p align="center">Open-source market event engine. One record for every venue.</p>

Ebti reads activity from Solana, Robinhood Chain, and a file import, then writes one normalized event: who did what, to which asset, when, and a proof you can recompute.

The same program can take another venue later. A brokerage export is already a file import. The record does not change.

## Run

Node 22 or newer.

```bash
npm install
npm test
npm run demo
```

`npm run demo` writes `out/events.jsonl` from the three sample venues and verifies every row.

```bash
npx ebti ingest --venue solana --input fixtures/solana.json --out out/events.jsonl
npx ebti ingest --venue robinhood-chain --input fixtures/robinhood.json --out out/events.jsonl --append
npx ebti ingest --venue file --input fixtures/trades.csv --out out/events.jsonl --append
npx ebti verify --events out/events.jsonl
npx ebti query --events out/events.jsonl --asset USDC
```

## Record

| Field | Meaning |
| --- | --- |
| `account` | Who |
| `action` | `buy`, `sell`, `swap`, `mint`, `transfer`, `list`, `cancel`, `fill` |
| `asset` / `amount` | What moved, in base units |
| `quoteAsset` / `quoteAmount` | What was given in a buy, sell, or swap |
| `time` | UTC time, `2026-11-30T00:00:00.000Z` |
| `proof` | Transaction signature, transaction hash, or `file:line`, plus the content hash |

`id` is that content hash. Details are in [docs/event-format.md](docs/event-format.md).

## Venues

- `solana` reads balance changes. One asset in and one asset out is a swap. A fee-sized SOL change is ignored. A failed transaction is skipped.
- `robinhood-chain` reads chain `4663` transfer logs. A mint from the zero address, a two-sided swap, and an explicit `list` / `cancel` / `fill` all land on the same record.
- `file` (alias `csv`) reads a headered CSV. Put any other venue name in the `venue` column. Amounts are base-unit integers.

## Proof

`ebti verify` recomputes the hash and checks the anchor shape. Editing a field breaks the hash. The anchor points at the source transaction or source line. It does not re-execute the chain.

## License

MIT. See [LICENSE](LICENSE).
