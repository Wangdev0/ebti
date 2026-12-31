import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PerpMeta, SpotMeta, SpotToken, UserFill } from "@siebly/hyperliquid-api";
import { runHyperliquid } from "../src/engine/hyperliquid.js";
import { ingest } from "../src/engine/ingest.js";
import { explainEvent } from "../src/engine/explain.js";
import { run } from "../src/engine/run.js";
import { parseJsonl } from "../src/engine/store.js";
import { verifyAll } from "../src/proof/verify.js";
import { fetchHyperliquidFills, type HyperliquidClient } from "../src/venues/hyperliquid.js";

const account = "0x1111111111111111111111111111111111111111";
const token = (index: number, name: string): SpotToken => ({
  deployerTradingFeeShare: "0",
  evmContract: null,
  fullName: null,
  index,
  isCanonical: true,
  name,
  szDecimals: 2,
  tokenId: "token-" + index,
  weiDecimals: 8,
});
const spot: SpotMeta = {
  tokens: [token(0, "USDC"), token(1, "HYPE"), token(2, "USDH")],
  universe: [{ index: 107, name: "@107", tokens: [1, 0], isCanonical: false }],
};
const fill = (overrides: Partial<UserFill> = {}): UserFill => ({
  closedPnl: "0",
  coin: "BTC",
  crossed: true,
  dir: "Open Long",
  fee: "0.01",
  feeToken: "USDC",
  hash: "0x" + "a".repeat(64),
  oid: 1,
  px: "100.25",
  side: "B",
  startPosition: "0",
  sz: "0.5",
  time: Date.parse("2026-12-30T00:00:00.000Z"),
  tid: 1,
  ...overrides,
});

function mock(fills: UserFill[]): HyperliquidClient {
  return {
    getUserFills: async () => fills,
    getUserFillsByTime: async (request) => fills.filter(
      (item) => item.time >= request.startTime && item.time <= (request.endTime ?? Infinity),
    ).slice(0, 2000),
    getSpotMetadata: async () => spot,
    getPerpMetadata: async (params): Promise<PerpMeta> => ({
      collateralToken: params?.dex === "xyz" ? 2 : 0,
      marginTables: [],
      universe: [],
    }),
  };
}

test("hyperliquid perpetual, HIP-3 and spot fills become readable events", async () => {
  const client = mock([
    fill(),
    fill({ tid: 2 }),
    fill({ coin: "@107", side: "A", tid: 3 }),
    fill({ coin: "xyz:AAPL", tid: 4 }),
  ]);
  const dir = mkdtempSync(join(tmpdir(), "ebti-hyperliquid-"));
  const out = join(dir, "events.jsonl");
  const saved = join(dir, "input.json");
  const result = await runHyperliquid(["--account", account, "--out", out, "--save-input", saved], client);
  assert.equal(result.code, 0, result.stderr);
  const events = parseJsonl(readFileSync(out, "utf8"));
  assert.equal(events.length, 4);
  assert.equal(verifyAll(events).ok, true);
  const perp = events.find((event) => event.asset.symbol === "BTC");
  const spotEvent = events.find((event) => event.asset.symbol === "HYPE");
  const hip = events.find((event) => event.asset.symbol === "xyz:AAPL");
  assert.ok(perp && spotEvent && hip);
  assert.ok(explainEvent(perp).endsWith("on Hyperliquid bought 0.5 BTC for 50.125 USDC."));
  assert.ok(explainEvent(spotEvent).endsWith("on Hyperliquid sold 0.5 HYPE for 50.125 USDC."));
  assert.equal(hip.quoteAsset?.symbol, "USDH");
  const again = await runHyperliquid(["--account", account, "--out", out, "--append"], client);
  assert.match(again.stderr, /wrote 0 new, skipped 4 duplicate, 4 total/);
  assert.deepEqual(ingest("hyperliquid", JSON.parse(readFileSync(saved, "utf8"))).map((e) => e.id).sort(), events.map((e) => e.id).sort());
  assert.equal(run(["ingest", "--venue", "hyperliquid", "--input", saved, "--out", join(dir, "offline.jsonl")]).code, 0);
});

test("hyperliquid time ranges paginate and deduplicate overlapping fills", async () => {
  const start = Date.parse("2026-12-30T00:00:00.000Z");
  const fills = Array.from({ length: 2050 }, (_, i) => fill({ tid: i + 1, time: start + Math.floor(i / 2) }));
  const bundle = await fetchHyperliquidFills({ account, since: "2026-12-30", until: "2026-12-31" }, mock(fills));
  assert.equal(bundle.fills.length, 2050);
});

test("hyperliquid Testnet and invalid input", async () => {
  const bundle = await fetchHyperliquidFills({ account, testnet: true }, mock([fill()]));
  const events = ingest("hyperliquid-testnet", bundle);
  assert.equal(events[0]?.venue, "hyperliquid-testnet");
  await assert.rejects(fetchHyperliquidFills({ account: "invalid" }, mock([])), /public address/);
  await assert.rejects(fetchHyperliquidFills({ account, since: "2026-02-31" }, mock([])), /not a valid date/);
  await assert.rejects(fetchHyperliquidFills({ account, since: "2026-12-31", until: "2026-12-30" }, mock([])), /must not be after/);
  const bad = await runHyperliquid(["--account", account]);
  assert.equal(bad.code, 1);
});
