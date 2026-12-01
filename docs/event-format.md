# Event format

Every venue writes the same record.

```json
{
  "id": "<sha256>",
  "venue": "solana",
  "account": "<who>",
  "action": "swap",
  "asset": { "kind": "token", "symbol": "USDC", "address": "<mint>" },
  "amount": "250000000",
  "quoteAsset": { "kind": "native", "symbol": "SOL", "address": "native" },
  "quoteAmount": "2000000000",
  "time": "2026-11-30T00:00:00.000Z",
  "proof": {
    "method": "signature",
    "ref": "<transaction signature>",
    "block": "312000111",
    "chainId": "solana",
    "contentHash": "<sha256>"
  }
}
```

`amount` is a base-unit integer string. `time` is UTC ISO-8601 with milliseconds. `id` and `proof.contentHash` are the same SHA-256. An optional `side` is `long` or `short`. It is part of the hash when it is set, and it is left out when it is not. `action` can also be `open`, `close`, `liquidate`, `fund`, `settle`, or `redeem`. `ebti show` turns known units into words: SOL uses 9 decimals, ETH uses 18, USDC uses 6, and an NFT stays a count. Set `decimals` on the asset when the file should use a different scale.

The hashed body is the record without `id` and without `proof.contentHash`. Object keys are sorted, empty fields are omitted, and the bytes are UTF-8 JSON. `ebti verify` recomputes that hash and checks the anchor shape:

| Method | Venue | `proof.ref` |
| --- | --- | --- |
| `signature` | Solana | base58 transaction signature |
| `log` | Robinhood Chain (`4663`) | `0x` transaction hash |
| `source` | file import, or any other venue | `file:line` |

A chain proof says which transaction the row came from. It does not ask a node to re-execute that transaction. Recomputing the hash shows the row was not edited after it was sealed.
