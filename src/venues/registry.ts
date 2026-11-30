import { csvAdapter } from "./csv.js";
import { robinhoodAdapter } from "./robinhood.js";
import { solanaAdapter } from "./solana.js";
import type { VenueAdapter } from "./types.js";

const ALIASES: Record<string, string> = {
  solana: "solana",
  robinhood: "robinhood-chain",
  "robinhood-chain": "robinhood-chain",
  csv: "file",
  file: "file",
};

export const adapters: VenueAdapter[] = [solanaAdapter, robinhoodAdapter, csvAdapter];

export function getAdapter(venue: string): VenueAdapter {
  const id = ALIASES[venue.trim()] ?? venue.trim();
  const adapter = adapters.find((candidate) => candidate.id === id);
  if (!adapter) {
    throw new Error(`unknown venue "${venue}". Known: solana, robinhood-chain, file`);
  }
  return adapter;
}
