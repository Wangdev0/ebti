import type { AssetRef, MarketEvent } from "../schema/event.js";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export function explainEvent(event: MarketEvent): string {
  const when = speakTime(event.time);
  const who = shortAccount(event.account);
  const where = place(event.venue);
  const got = speakAmount(event.asset, event.amount);
  const gave = event.quoteAsset && event.quoteAmount !== undefined
    ? speakAmount(event.quoteAsset, event.quoteAmount)
    : undefined;
  const action = event.action;
  switch (action) {
    case "swap":
      return gave
        ? `${when} — ${who} ${where} swapped ${gave} for ${got}.`
        : `${when} — ${who} ${where} swapped into ${got}.`;
    case "buy":
      return gave
        ? `${when} — ${who} ${where} bought ${got} for ${gave}.`
        : `${when} — ${who} ${where} bought ${got}.`;
    case "sell":
      return gave
        ? `${when} — ${who} ${where} sold ${got} for ${gave}.`
        : `${when} — ${who} ${where} sold ${got}.`;
    case "mint":
      return `${when} — ${who} ${where} minted ${got}.`;
    case "transfer":
      return event.counterparty
        ? `${when} — ${who} ${where} moved ${got} with ${shortAccount(event.counterparty)}.`
        : `${when} — ${who} ${where} moved ${got}.`;
    case "list":
      return `${when} — ${who} ${where} listed ${got}.`;
    case "cancel":
      return `${when} — ${who} ${where} canceled a listing for ${got}.`;
    case "fill":
      return `${when} — ${who} ${where} filled an order for ${got}.`;
    default: {
      const unexpected: never = action;
      throw new Error(`unknown action ${String(unexpected)}`);
    }
  }
}

export function reportEvents(events: MarketEvent[]): string {
  const lines = [
    `${events.length} ${events.length === 1 ? "record" : "records"}.`,
    "",
    "Where they came from",
  ];
  for (const [name, count] of counts(events, (event) => venueTitle(event.venue))) {
    lines.push(`  ${name} — ${count}`);
  }
  lines.push("", "What happened");
  for (const [name, count] of counts(events, (event) => event.action)) {
    lines.push(`  ${name} — ${count}`);
  }
  lines.push("", "By day");
  for (const [day, count] of byDay(events)) {
    lines.push(`  ${day} — ${count}`);
  }
  lines.push("", "Who came back");
  const returned = accountsWhoReturned(events);
  if (returned.length === 0) {
    lines.push("  No account came back on a later day.");
  } else {
    for (const [account, days] of returned) {
      lines.push(`  ${shortAccount(account)} — ${days} days`);
    }
  }
  lines.push("", "In plain words");
  const sorted = orderEvents(events);
  for (const event of sorted.slice(0, 20)) {
    lines.push(explainEvent(event));
  }
  if (sorted.length > 20) {
    lines.push(`… and ${sorted.length - 20} more. Run ebti show to read every line.`);
  }
  return `${lines.join("\n")}\n`;
}

export function orderEvents(events: MarketEvent[]): MarketEvent[] {
  return [...events].sort((left, right) => left.time.localeCompare(right.time) || left.id.localeCompare(right.id));
}

export function speakAmount(asset: AssetRef, amount: string): string {
  const decimals = displayDecimals(asset);
  const shown = decimals === undefined ? amount : formatUnits(amount, decimals);
  const token = asset.tokenId ? ` #${asset.tokenId}` : "";
  return `${shown} ${asset.symbol}${token}`;
}

export function displayDecimals(asset: AssetRef): number | undefined {
  if (asset.decimals !== undefined) {
    return asset.decimals;
  }
  if (asset.kind === "nft") {
    return 0;
  }
  if (asset.kind === "native" && asset.symbol === "SOL") {
    return 9;
  }
  if (asset.kind === "native" && asset.symbol === "ETH") {
    return 18;
  }
  if (asset.symbol === "USDC" || asset.address === USDC_MINT) {
    return 6;
  }
  return undefined;
}

function formatUnits(amount: string, decimals: number): string {
  if (decimals === 0) {
    return amount;
  }
  const padded = amount.padStart(decimals + 1, "0");
  const whole = padded.slice(0, padded.length - decimals);
  const fraction = padded.slice(padded.length - decimals).replace(/0+$/, "");
  return fraction === "" ? whole : `${whole}.${fraction}`;
}

function speakTime(iso: string): string {
  const [date, clock] = iso.split("T");
  return `${date ?? iso} ${(clock ?? "").replace("Z", "").slice(0, 5)} UTC`;
}

export function shortAccount(account: string): string {
  if (account.length <= 12) {
    return account;
  }
  return `${account.slice(0, 4)}…${account.slice(-4)}`;
}

function place(venue: string): string {
  switch (venue) {
    case "solana":
      return "on Solana";
    case "robinhood-chain":
      return "on Robinhood Chain";
    case "broker":
      return "in a brokerage file";
    case "file":
      return "in a file";
    default:
      return `in ${venue}`;
  }
}

function venueTitle(venue: string): string {
  switch (venue) {
    case "solana":
      return "Solana";
    case "robinhood-chain":
      return "Robinhood Chain";
    case "broker":
      return "Brokerage file";
    case "file":
      return "File";
    default:
      return venue;
  }
}

function byDay(events: MarketEvent[]): Array<[string, number]> {
  const map = new Map<string, number>();
  for (const event of events) {
    const day = event.time.slice(0, 10);
    map.set(day, (map.get(day) ?? 0) + 1);
  }
  return [...map.entries()].sort((left, right) => left[0].localeCompare(right[0]));
}

function accountsWhoReturned(events: MarketEvent[]): Array<[string, number]> {
  const daysByAccount = new Map<string, Set<string>>();
  for (const event of events) {
    const days = daysByAccount.get(event.account) ?? new Set<string>();
    days.add(event.time.slice(0, 10));
    daysByAccount.set(event.account, days);
  }
  return [...daysByAccount.entries()]
    .filter((entry) => entry[1].size > 1)
    .map(([account, days]) => [account, days.size] as [string, number])
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
}

function counts(events: MarketEvent[], label: (event: MarketEvent) => string): Array<[string, number]> {
  const map = new Map<string, number>();
  for (const event of events) {
    const name = label(event);
    map.set(name, (map.get(name) ?? 0) + 1);
  }
  return [...map.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
}
