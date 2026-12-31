import {
  RestClient,
  type GetUserFillsByTimeRequest,
  type SpotToken,
  type UserFill,
} from "@siebly/hyperliquid-api";
import type { AssetRef, EventDraft } from "../schema/event.js";
import type { VenueAdapter } from "./types.js";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const TX_HASH = /^0x[0-9a-fA-F]{64}$/;
const PAGE_SIZE = 2000;
const MAX_PAGES = 10;

export type HyperliquidClient = Pick<
  RestClient,
  "getUserFills" | "getUserFillsByTime" | "getSpotMetadata" | "getPerpMetadata"
>;

export interface HyperliquidMarket {
  asset: AssetRef;
  quoteAsset: AssetRef;
}

export interface HyperliquidBundle {
  account: string;
  testnet: boolean;
  fills: UserFill[];
  markets: Record<string, HyperliquidMarket>;
}

export interface HyperliquidFetchOptions {
  account: string;
  testnet?: boolean;
  since?: string;
  until?: string;
  coin?: string;
}

export const hyperliquidAdapter: VenueAdapter = {
  id: "hyperliquid",
  ingest(input: unknown): EventDraft[] {
    const bundle = record(input, "hyperliquid input");
    const account = address(bundle.account);
    if (typeof bundle.testnet !== "boolean") {
      throw new Error("hyperliquid input requires testnet: true or false");
    }
    if (!Array.isArray(bundle.fills)) {
      throw new Error("hyperliquid input requires fills[]");
    }
    const markets = record(bundle.markets, "hyperliquid markets");
    const venue = bundle.testnet ? "hyperliquid-testnet" : "hyperliquid";
    const seen = new Set<string>();
    const drafts: EventDraft[] = [];
    for (const value of bundle.fills) {
      const fill = parseFill(value);
      const key = fillKey(fill);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const market = record(
        Object.hasOwn(markets, fill.coin) ? markets[fill.coin] : undefined,
        "hyperliquid market " + fill.coin,
      );
      const asset = readAsset(market.asset);
      const quote = readAsset(market.quoteAsset);
      const size = decimal(fill.sz);
      const price = decimal(fill.px);
      const scale = size.decimals + price.decimals;
      const product = size.value * price.value;
      const quoteDecimals = Math.max(18, scale);
      drafts.push({
        venue,
        account,
        action: fill.side === "B" ? "buy" : "sell",
        asset: { ...asset, decimals: 18 },
        amount: (size.value * 10n ** BigInt(18 - size.decimals)).toString(),
        quoteAsset: { ...quote, decimals: quoteDecimals },
        quoteAmount: (product * 10n ** BigInt(quoteDecimals - scale)).toString(),
        time: new Date(fill.time).toISOString(),
        proof: {
          method: "source",
          ref: [venue, fill.hash, fill.coin, String(fill.time), String(fill.tid), String(fill.oid)].join(":"),
        },
      });
    }
    return drafts;
  },
};

export const hyperliquidTestnetAdapter: VenueAdapter = {
  id: "hyperliquid-testnet",
  ingest(input: unknown): EventDraft[] {
    const bundle = record(input, "hyperliquid input");
    if (bundle.testnet !== true) {
      throw new Error("hyperliquid-testnet requires a Testnet input");
    }
    return hyperliquidAdapter.ingest(input);
  },
};

export async function fetchHyperliquidFills(
  options: HyperliquidFetchOptions,
  client?: HyperliquidClient,
): Promise<HyperliquidBundle> {
  const account = address(options.account);
  const testnet = options.testnet ?? false;
  const start = options.since === undefined ? undefined : parseTime(options.since, "since");
  const end = options.until === undefined ? undefined : parseTime(options.until, "until");
  if (start === undefined && end !== undefined) {
    throw new Error("--until requires --since");
  }
  if (start !== undefined && end !== undefined && start > end) {
    throw new Error("--since must not be after --until");
  }
  const api = client ?? new RestClient({ testnet });
  let fills: UserFill[];
  if (start === undefined) {
    fills = await api.getUserFills({ user: account, aggregateByTime: false });
  } else {
    fills = await readRange(api, account, start, end ?? Date.now());
  }
  if (options.coin !== undefined) {
    fills = fills.filter((fill) => fill.coin === options.coin);
  }
  const markets: HyperliquidBundle["markets"] = Object.create(null);
  if (fills.length === 0) {
    return { account, testnet, fills, markets };
  }
  const spot = await api.getSpotMetadata();
  const dexCollateral = new Map<string, AssetRef>();
  for (const coin of new Set(fills.map((fill) => fill.coin))) {
    const pair = spot.universe.find((candidate) => candidate.name === coin);
    if (pair) {
      markets[coin] = {
        asset: tokenAsset(spot.tokens, pair.tokens[0]),
        quoteAsset: tokenAsset(spot.tokens, pair.tokens[1]),
      };
      continue;
    }
    if (coin.startsWith("@") || coin.includes("/") || coin.startsWith("#")) {
      throw new Error("unsupported Hyperliquid market " + coin);
    }
    const separator = coin.indexOf(":");
    const dex = separator < 0 ? "" : coin.slice(0, separator);
    let collateral = dexCollateral.get(dex);
    if (!collateral) {
      const meta = await api.getPerpMetadata(dex ? { dex } : {});
      collateral = tokenAsset(spot.tokens, meta.collateralToken);
      dexCollateral.set(dex, collateral);
    }
    markets[coin] = {
      asset: { kind: "token", symbol: coin, address: "hyperliquid:perp:" + coin },
      quoteAsset: collateral,
    };
  }
  fills = [...fills].sort((left, right) => left.time - right.time || left.tid - right.tid);
  return { account, testnet, fills, markets };
}

async function readRange(
  api: HyperliquidClient,
  account: string,
  start: number,
  end: number,
): Promise<UserFill[]> {
  const found = new Map<string, UserFill>();
  let cursor = start;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const request: GetUserFillsByTimeRequest = {
      user: account,
      startTime: cursor,
      endTime: end,
      aggregateByTime: false,
    };
    const rows = await api.getUserFillsByTime(request);
    let added = 0;
    let latest = cursor;
    for (const fill of rows) {
      const key = fillKey(fill);
      if (!found.has(key)) {
        found.set(key, fill);
        added += 1;
      }
      latest = Math.max(latest, fill.time);
    }
    if (rows.length < PAGE_SIZE) {
      return [...found.values()];
    }
    if (added === 0) {
      throw new Error("Hyperliquid pagination made no progress; use a narrower time range");
    }
    cursor = latest;
  }
  throw new Error("Hyperliquid returned too many pages; use a narrower time range");
}

function fillKey(fill: Pick<UserFill, "coin" | "time" | "tid" | "oid" | "hash">): string {
  return [fill.coin, fill.time, fill.tid, fill.oid, fill.hash].join(":");
}

function tokenAsset(tokens: SpotToken[], index: number): AssetRef {
  const token = tokens.find((candidate) => candidate.index === index);
  if (!token) {
    throw new Error("unknown Hyperliquid token index " + index);
  }
  return { kind: "token", symbol: token.name, address: "hyperliquid:token:" + token.tokenId };
}

function decimal(value: string): { value: bigint; decimals: number } {
  const match = /^([0-9]+)(?:\.([0-9]+))?$/.exec(value);
  if (!match) {
    throw new Error("invalid Hyperliquid decimal " + value);
  }
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  if (fraction.length > 18) {
    throw new Error("Hyperliquid decimal has too many places: " + value);
  }
  return { value: BigInt((match[1] ?? "0") + fraction), decimals: fraction.length };
}

function parseTime(value: string, name: string): number {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value + "T00:00:00.000Z"
    : value;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(date)) {
    throw new Error("--" + name + " must be a UTC date or ISO timestamp ending in Z");
  }
  const time = Date.parse(date);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date.slice(0, 10)) {
    throw new Error("--" + name + " is not a valid date");
  }
  return time;
}

function parseFill(value: unknown): UserFill {
  const fill = record(value, "hyperliquid fill");
  if (fill.side !== "B" && fill.side !== "A") {
    throw new Error("hyperliquid fill side must be B or A");
  }
  const hash = text(fill.hash, "hash");
  if (!TX_HASH.test(hash)) {
    throw new Error("hyperliquid fill hash must be 32 bytes hex");
  }
  return {
    coin: text(fill.coin, "coin"),
    px: text(fill.px, "px"),
    sz: text(fill.sz, "sz"),
    side: fill.side,
    time: integer(fill.time, "time"),
    tid: integer(fill.tid, "tid"),
    oid: integer(fill.oid, "oid"),
    hash,
    closedPnl: typeof fill.closedPnl === "string" ? fill.closedPnl : "0",
    crossed: fill.crossed === true,
    dir: typeof fill.dir === "string" ? fill.dir : "",
    fee: typeof fill.fee === "string" ? fill.fee : "0",
    feeToken: typeof fill.feeToken === "string" ? fill.feeToken : "",
    startPosition: typeof fill.startPosition === "string" ? fill.startPosition : "0",
  };
}

function readAsset(value: unknown): AssetRef {
  const asset = record(value, "hyperliquid asset");
  if (asset.kind !== "token" && asset.kind !== "native") {
    throw new Error("hyperliquid asset must be a token or native asset");
  }
  return {
    kind: asset.kind,
    symbol: text(asset.symbol, "asset symbol"),
    address: text(asset.address, "asset address"),
  };
}

function address(value: unknown): string {
  if (typeof value !== "string" || !ADDRESS.test(value)) {
    throw new Error("Hyperliquid account must be a 20-byte public address");
  }
  return value.toLowerCase();
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(name + " must be an object");
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, name: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("hyperliquid " + name + " is required");
  }
  return value;
}

function integer(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("hyperliquid " + name + " must be a non-negative integer");
  }
  return value;
}
