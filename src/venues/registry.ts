import { csvAdapter } from "./csv.js";
import { robinhoodAdapter } from "./robinhood.js";
import { solanaAdapter } from "./solana.js";
import { hyperliquidAdapter, hyperliquidTestnetAdapter } from "./hyperliquid.js";
import type { VenueAdapter } from "./types.js";

const ALIASES: Record<string, string> = {
  solana: "solana",
  robinhood: "robinhood-chain",
  "robinhood-chain": "robinhood-chain",
  hyperliquid: "hyperliquid",
  "hyperliquid-testnet": "hyperliquid-testnet",
  csv: "file",
  file: "file",
};

export const adapters: VenueAdapter[] = [solanaAdapter, robinhoodAdapter, csvAdapter, hyperliquidAdapter, hyperliquidTestnetAdapter];

export function getAdapter(venue: string): VenueAdapter {
  const id = ALIASES[venue.trim()] ?? venue.trim();
  const adapter = adapters.find((candidate) => candidate.id === id);
  if (!adapter) {
    throw new Error(`unknown venue "${venue}". Known: solana, robinhood-chain, hyperliquid, hyperliquid-testnet, file`);
  }
  return adapter;
}
