import { seal } from "../proof/anchor.js";
import type { MarketEvent } from "../schema/event.js";
import { getAdapter } from "../venues/registry.js";

export function ingest(venue: string, input: unknown): MarketEvent[] {
  return getAdapter(venue).ingest(input).map(seal);
}
