import type { EventDraft } from "../schema/event.js";

export interface VenueAdapter {
  id: string;
  ingest(input: unknown): EventDraft[];
}
