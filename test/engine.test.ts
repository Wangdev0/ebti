import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ingest } from "../src/engine/ingest.js";
import { explainEvent, reportEvents } from "../src/engine/explain.js";
import { run } from "../src/engine/run.js";
import { verify } from "../src/proof/verify.js";
import { parseCsv } from "../src/venues/csv.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("solana fixture keeps the swap and the mint", () => {
  const events = ingest("solana", JSON.parse(readFileSync(join(root, "fixtures/solana.json"), "utf8")));
  assert.equal(events.length, 2);
  const swap = events.find((event) => event.action === "swap");
  const mint = events.find((event) => event.action === "mint");
  if (!swap || !mint) {
    assert.fail("expected a swap and a mint");
  }
  assert.equal(swap.asset.symbol, "USDC");
  assert.equal(swap.amount, "250000000");
  assert.equal(swap.quoteAsset?.symbol, "SOL");
  assert.equal(swap.quoteAmount, "2000000000");
  assert.equal(swap.time, "2026-11-30T00:00:00.000Z");
  assert.equal(swap.proof.method, "signature");
  assert.equal(swap.proof.chainId, "solana");
  assert.equal(swap.proof.block, "312000111");
  assert.equal(mint.asset.kind, "nft");
  assert.equal(mint.asset.tokenId, "1");
  assert.equal(verify(swap).ok, true);
  assert.equal(verify(mint).ok, true);
});

test("solana rpc balances become one swap", () => {
  const owner = "7EqQdEULxWcraVx3mXKFjc84LhCkMG78XXQqHj3nF6nL";
  const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const events = ingest("solana", {
    symbols: { [mint]: "USDC" },
    transactions: [
      {
        signature: "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW",
        slot: 10,
        blockTime: 1795996800,
        meta: {
          err: null,
          preBalances: [2_000_000_000],
          postBalances: [1_000_000_000],
          preTokenBalances: [],
          postTokenBalances: [
            { mint, owner, uiTokenAmount: { amount: "1000000", decimals: 6 } },
          ],
        },
        transaction: { message: { accountKeys: [owner] } },
      },
    ],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0]?.action, "swap");
  assert.equal(events[0]?.asset.symbol, "USDC");
  assert.equal(events[0]?.quoteAmount, "1000000000");
  assert.equal(verify(events[0]!).ok, true);
});

test("robinhood chain mints, swaps, and lists on one record shape", () => {
  const events = ingest(
    "robinhood-chain",
    JSON.parse(readFileSync(join(root, "fixtures/robinhood.json"), "utf8")),
  );
  const wallet = events.filter((event) => event.account === "0x1111111111111111111111111111111111111111");
  assert.deepEqual(
    wallet.map((event) => event.action).sort(),
    ["list", "mint", "swap"],
  );
  const swap = wallet.find((event) => event.action === "swap");
  assert.equal(swap?.asset.symbol, "ETH");
  assert.equal(swap?.quoteAsset?.symbol, "USDC");
  assert.equal(swap?.proof.chainId, "4663");
  assert.equal(swap?.proof.method, "log");
  assert.equal(events.every((event) => verify(event).ok), true);
});

test("file import keeps a brokerage row and a quoted account", () => {
  const csv = readFileSync(join(root, "fixtures/trades.csv"), "utf8");
  assert.equal(parseCsv(csv)[2]?.[1], "acct,2");
  const events = ingest("file", { filename: "trades.csv", csv });
  assert.equal(events.length, 2);
  assert.equal(events[0]?.venue, "broker");
  assert.equal(events[0]?.action, "buy");
  assert.equal(events[0]?.asset.symbol, "AAPL");
  assert.equal(events[0]?.quoteAmount, "25000");
  assert.equal(events[0]?.proof.ref, "export.csv:2");
  assert.equal(events[1]?.account, "acct,2");
  assert.equal(events[1]?.proof.method, "source");
  assert.equal(events.every((event) => verify(event).ok), true);
});

test("a changed amount breaks the proof", () => {
  const [event] = ingest("file", {
    filename: "book.csv",
    csv: "time,account,action,asset_symbol,asset_address,asset_kind,amount\n2026-11-30T00:00:00.000Z,acct-1,buy,AAPL,AAPL,token,10\n",
  });
  assert.ok(event);
  event.amount = "11";
  assert.equal(verify(event).ok, false);
  assert.equal(verify(event).reason, "content hash mismatch");
});

test("cli appends three venues, skips duplicates, and queries", () => {
  const dir = mkdtempSync(join(tmpdir(), "ebti-"));
  const out = join(dir, "events.jsonl");
  const base = ["--out", out] as const;
  assert.equal(
    run(["ingest", "--venue", "solana", "--input", join(root, "fixtures/solana.json"), ...base]).code,
    0,
  );
  assert.equal(
    run(["ingest", "--venue", "robinhood", "--input", join(root, "fixtures/robinhood.json"), ...base, "--append"]).code,
    0,
  );
  assert.equal(
    run(["ingest", "--venue", "csv", "--input", join(root, "fixtures/trades.csv"), ...base, "--append"]).code,
    0,
  );
  const again = run([
    "ingest",
    "--venue",
    "solana",
    "--input",
    join(root, "fixtures/solana.json"),
    ...base,
    "--append",
  ]);
  assert.match(again.stderr, /skipped 2 duplicate/);
  const verified = run(["verify", "--events", out]);
  assert.equal(verified.code, 0);
  assert.match(verified.stdout, /All \d+ records match their proof/);
  const queried = run(["query", "--events", out, "--asset", "AAPL", "--action", "buy"]);
  const rows = queried.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { asset: { symbol: string } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.asset.symbol, "AAPL");
});

test("plain words turn base units into SOL and USDC", () => {
  const events = ingest("solana", JSON.parse(readFileSync(join(root, "fixtures/solana.json"), "utf8")));
  const swap = events.find((event) => event.action === "swap");
  if (!swap) {
    assert.fail("expected a swap");
  }
  assert.equal(
    explainEvent(swap),
    "2026-11-30 00:00 UTC — 7EqQ…F6nL on Solana swapped 2 SOL for 250 USDC.",
  );
});

test("report splits records by day and names who came back on a later day", () => {
  const header = "time,account,action,asset_symbol,asset_address,asset_kind,amount\n";
  const row = (time: string, account: string) =>
    `${time},${account},buy,AAPL,AAPL,token,10\n`;
  const events = ingest("file", {
    filename: "book.csv",
    csv:
      header +
      row("2026-11-30T01:00:00.000Z", "acct-1") +
      row("2026-11-30T02:00:00.000Z", "acct-2") +
      row("2026-11-30T03:00:00.000Z", "acct-3") +
      row("2026-11-30T04:00:00.000Z", "acct-3") +
      row("2026-12-01T01:00:00.000Z", "acct-1"),
  });
  const report = reportEvents(events);
  assert.match(report, /By day\n {2}2026-11-30 — 4\n {2}2026-12-01 — 1\n/);
  const cameBack = report.split("Who came back\n")[1]?.split("\n\nIn plain words")[0] ?? "";
  assert.match(cameBack, /acct-1/);
  assert.doesNotMatch(cameBack, /acct-2/);
  assert.doesNotMatch(cameBack, /acct-3/);

  const sameDay = reportEvents(events.slice(0, 2));
  const nobody = sameDay.split("Who came back\n")[1]?.split("\n\nIn plain words")[0] ?? "";
  assert.match(nobody, /Nobody came back on a later day/);
});

test("build reads every venue and explains the log", () => {
  const dir = mkdtempSync(join(tmpdir(), "ebti-"));
  const out = join(dir, "events.jsonl");
  const built = run([
    "build",
    "--out",
    out,
    "--solana",
    join(root, "fixtures/solana.json"),
    "--robinhood",
    join(root, "fixtures/robinhood.json"),
    "--file",
    join(root, "fixtures/trades.csv"),
  ]);
  assert.equal(built.code, 0);
  assert.match(built.stdout, /8 records/);
  assert.match(built.stdout, /swapped 2 SOL for 250 USDC/);
  assert.match(built.stdout, /bought 10 AAPL/);
  const shown = run(["show", "--events", out, "--action", "mint"]);
  assert.match(shown.stdout, /minted 1 WIDGET #1/);
  assert.match(shown.stdout, /minted 1 WIDGET #7/);
});
