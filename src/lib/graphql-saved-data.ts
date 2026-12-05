export interface SavedGraphQLEntry {
  savedAt?: string;
  source?: string;
  operationName?: string;
  variables?: Record<string, unknown>;
  payload?: unknown;
}

export interface SavedGraphQLDumpResponse {
  ok: boolean;
  count: number;
  operations: Record<string, SavedGraphQLEntry>;
  snapshots: Array<{ file: string; content: SavedGraphQLEntry | null }>;
}

export async function fetchAllSavedGraphQLData(): Promise<SavedGraphQLDumpResponse> {
  const res = await fetch('/api/graphql/saved-data', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Errore caricamento dati GraphQL salvati: HTTP ${res.status}`);
  }
  return (await res.json()) as SavedGraphQLDumpResponse;
}
