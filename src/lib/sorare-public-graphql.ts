export interface GraphQLExecutionResult<T = any> {
  data?: T;
  errors?: Array<{ message: string; [key: string]: any }>;
  raw: any;
}

export interface SorareGraphQLOptions {
  apiKey?: string;
  endpoint?: 'graphql' | 'federation';
  timeoutMs?: number;
  dedupe?: boolean;
}

const PUBLIC_GRAPHQL_DIRECT = 'https://api.sorare.com/graphql';
const PUBLIC_FEDERATION_DIRECT = 'https://api.sorare.com/federation/graphql';
const PROXY_GRAPHQL_PATH = '/api/graphql';

const inflightRequests = new Map<string, Promise<GraphQLExecutionResult<any>>>();

export async function runSorareGraphQL<T = any>(
  query: string,
  variables: Record<string, any> = {},
  options?: SorareGraphQLOptions
): Promise<GraphQLExecutionResult<T>> {
  const endpointMode = options?.endpoint || 'graphql';
  const apiKey = options?.apiKey?.trim() || '';
  const dedupe = options?.dedupe !== false;
  const dedupeKey = `${endpointMode}:${apiKey}:${query}:${JSON.stringify(variables)}`;

  if (dedupe && inflightRequests.has(dedupeKey)) {
    return inflightRequests.get(dedupeKey)! as Promise<GraphQLExecutionResult<T>>;
  }

  const execPromise = (async (): Promise<GraphQLExecutionResult<T>> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers['API-KEY'] = apiKey;
    }

    const body = JSON.stringify({
      query,
      variables,
      endpoint: endpointMode,
    });

    const fetchWithTimeout = async (url: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 15000);
      try {
        return await fetch(url, {
          method: 'POST',
          headers,
          body,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };

    const parseResponse = async (res: Response): Promise<GraphQLExecutionResult<T>> => {
      const text = await res.text();
      let json: any = null;
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        return {
          errors: [{ message: `Risposta non JSON (HTTP ${res.status})` }],
          raw: text,
        };
      }
      const errors =
        Array.isArray(json?.errors)
          ? json.errors
          : !res.ok
            ? [{ message: json?.message || `HTTP ${res.status}` }]
            : undefined;
      return { data: json?.data, errors, raw: json };
    };

    try {
      const proxyRes = await fetchWithTimeout(PROXY_GRAPHQL_PATH);
      if (proxyRes.ok || proxyRes.status === 400 || proxyRes.status === 429) {
        return await parseResponse(proxyRes);
      }
    } catch {
      // Fallback diretto verso Sorare se il proxy locale non e avviato o non espone /api/graphql
    }

    const directUrl =
      endpointMode === 'federation' ? PUBLIC_FEDERATION_DIRECT : PUBLIC_GRAPHQL_DIRECT;
    const directRes = await fetchWithTimeout(directUrl);
    return parseResponse(directRes);
  })();

  if (dedupe) {
    inflightRequests.set(dedupeKey, execPromise);
  }

  try {
    return await execPromise;
  } finally {
    if (dedupe) {
      inflightRequests.delete(dedupeKey);
    }
  }
}

export const PUBLIC_QUERIES = {
  competitionsAndLeaderboards: `
    query PublicCompetitionsAndLeaderboards($firstFixtures: Int = 3, $firstLeaderboards: Int = 25) {
      football {
        so5Fixtures(first: $firstFixtures) {
          nodes {
            slug
            gameWeek
            aasmState
            startDate
            endDate
            so5Leaderboards(first: $firstLeaderboards) {
              nodes {
                slug
                displayName
                rarity
                NBTeams
              }
            }
          }
        }
      }
    }
  `,
  playerOverview: `
    query PublicPlayerOverview($slug: String!) {
      football {
        player(slug: $slug) {
          slug
          displayName
          position
          age
          activeClub {
            name
            code
          }
          country {
            name
          }
          anyPositions
          activeInjuries {
            kind
            expectedEndDate
          }
          activeSuspensions {
            reason
            endDate
          }
          lastFiveSo5Appearances {
            so5Score {
              score
            }
          }
        }
      }
    }
  `,
  liveMarketAuctions: `
    query PublicMarketAuctions($first: Int = 20) {
      tokens {
        liveSingleSaleOffers(first: $first) {
          nodes {
            id
            price
            currency
            endAt
            anyCard {
              slug
              name
              rarity
              serialNumber
            }
          }
        }
      }
    }
  `,
  cardsBySlugs: `
    query PublicCardsBySlugs($slugs: [String!]!) {
      tokens {
        cards(slugs: $slugs) {
          slug
          name
          rarity
          serialNumber
          player {
            slug
            displayName
          }
          liveSingleSaleOffer {
            id
            price
            currency
          }
        }
      }
    }
  `,
  userGalleryPreview: `
    query PublicUserGalleryPreview($slug: String!, $after: String) {
      user(slug: $slug) {
        slug
        nickname
        cards(after: $after, first: 50) {
          pageInfo {
            endCursor
            hasNextPage
          }
          nodes {
            slug
            name
            rarity
            serialNumber
          }
        }
      }
    }
  `,
} as const;

export async function fetchPublicCompetitions(options?: SorareGraphQLOptions | string) {
  const opts = typeof options === "string" ? { apiKey: options } : options;
  return runSorareGraphQL(
    PUBLIC_QUERIES.competitionsAndLeaderboards,
    { firstFixtures: 3, firstLeaderboards: 25 },
    opts
  );
}

export async function fetchPublicPlayerOverview(slug: string, options?: SorareGraphQLOptions) {
  return runSorareGraphQL(PUBLIC_QUERIES.playerOverview, { slug }, options);
}

export async function fetchPublicMarketAuctions(first = 20, options?: SorareGraphQLOptions) {
  return runSorareGraphQL(PUBLIC_QUERIES.liveMarketAuctions, { first }, options);
}

export async function fetchPublicCardsBySlugs(slugs: string[], options?: SorareGraphQLOptions) {
  if (!slugs.length) return { data: { tokens: { cards: [] } }, raw: null };
  return runSorareGraphQL(PUBLIC_QUERIES.cardsBySlugs, { slugs }, options);
}

export async function fetchPublicPlayer(
  slug: string,
  options?: SorareGraphQLOptions | string
) {
  const opts = typeof options === "string" ? { apiKey: options } : options;
  return fetchPublicPlayerOverview(slug, opts);
}

export async function fetchPublicMarketOffers(
  first = 20,
  options?: SorareGraphQLOptions | string
) {
  const opts = typeof options === "string" ? { apiKey: options } : options;
  return fetchPublicMarketAuctions(first, opts);
}
