import type { MarketEvent } from "../schema/event.js";

export function parseJsonl(text: string): MarketEvent[] {
  const events: MarketEvent[] = [];
  for (const line of text.split(/\n/)) {
    const trimmed = line.trim();
    if (trimmed === "") {
      continue;
    }
    events.push(JSON.parse(trimmed) as MarketEvent);
  }
  return events;
}

export function dumpJsonl(events: MarketEvent[]): string {
  if (events.length === 0) {
    return "";
  }
  return `${events.map((event) => JSON.stringify(event)).join("\n")}\n`;
}

export function mergeEvents(existing: MarketEvent[], incoming: MarketEvent[]): {
  events: MarketEvent[];
  added: number;
  skipped: number;
} {
  const seen = new Set(existing.map((event) => event.id));
  const events = [...existing];
  let added = 0;
  let skipped = 0;
  for (const event of incoming) {
    if (seen.has(event.id)) {
      skipped += 1;
      continue;
    }
    seen.add(event.id);
    events.push(event);
    added += 1;
  }
  return { events, added, skipped };
}
