import type { MarketEvent } from "../schema/event.js";

export interface EventQuery {
  account?: string;
  venue?: string;
  action?: string;
  asset?: string;
  since?: string;
  until?: string;
}

export function queryEvents(events: MarketEvent[], query: EventQuery): MarketEvent[] {
  return events.filter((event) => matches(event, query));
}

function matches(event: MarketEvent, query: EventQuery): boolean {
  if (query.account && !sameAccount(event.account, query.account)) {
    return false;
  }
  if (query.venue && event.venue !== query.venue) {
    return false;
  }
  if (query.action && event.action !== query.action) {
    return false;
  }
  if (query.asset && !assetMatches(event, query.asset)) {
    return false;
  }
  if (query.since && event.time < query.since) {
    return false;
  }
  if (query.until && event.time > query.until) {
    return false;
  }
  return true;
}

function assetMatches(event: MarketEvent, asset: string): boolean {
  const needle = asset.toLowerCase();
  return (
    event.asset.symbol.toLowerCase() === needle ||
    event.asset.address.toLowerCase() === needle ||
    event.quoteAsset?.symbol.toLowerCase() === needle ||
    event.quoteAsset?.address.toLowerCase() === needle
  );
}

function sameAccount(left: string, right: string): boolean {
  if (left.startsWith("0x") && right.startsWith("0x")) {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}
