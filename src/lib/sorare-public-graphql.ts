export interface GraphQLExecutionResult<T = any> {
  data?: T;
  errors?: Array<{ message: string }>;
  raw: any;
}

const PUBLIC_GRAPHQL_DIRECT = 'https://api.sorare.com/graphql';
const PROXY_GRAPHQL_PATH = '/api/graphql';

export async function runSorareGraphQL<T = any>(
  query: string,
  variables: Record<string, any> = {},
  options?: {
    apiKey?: string;
    endpoint?: 'graphql' | 'federation';
  }
): Promise<GraphQLExecutionResult<T>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options?.apiKey && options.apiKey.trim() !== '') {
    headers['API-KEY'] = options.apiKey.trim();
  }

  const payload = JSON.stringify({
    query,
    variables,
    endpoint: options?.endpoint || 'graphql',
  });

  try {
    const res = await fetch(PROXY_GRAPHQL_PATH, {
      method: 'POST',
      headers,
      body: payload,
    });
    if (res.ok || res.status === 400) {
      const json = await res.json();
      return { data: json?.data, errors: json?.errors, raw: json };
    }
  } catch {
    // Fallback diretto verso Sorare se il proxy locale non è avviato
  }

  const directUrl =
    options?.endpoint === 'federation'
      ? 'https://api.sorare.com/federation/graphql'
      : PUBLIC_GRAPHQL_DIRECT;

  const directRes = await fetch(directUrl, {
    method: 'POST',
    headers,
    body: payload,
  });
  const directJson = await directRes.json();
  return {
    data: directJson?.data,
    errors: directJson?.errors,
    raw: directJson,
  };
}

export const PUBLIC_QUERIES = {
  competitionsAndLeaderboards: `
    query PublicCompetitionsAndLeaderboards {
      football {
        so5Fixtures(first: 3) {
          nodes {
            slug
            gameWeek
            aasmState
            startDate
            endDate
            so5Leaderboards(first: 25) {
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
};

export async function fetchPublicCompetitions(apiKey?: string) {
  return runSorareGraphQL(PUBLIC_QUERIES.competitionsAndLeaderboards, {}, { apiKey });
}

export async function fetchPublicPlayer(slug: string, apiKey?: string) {
  return runSorareGraphQL(
    PUBLIC_QUERIES.playerOverview,
    { slug: slug.trim().toLowerCase() },
    { apiKey }
  );
}

export async function fetchPublicMarketOffers(first = 20, apiKey?: string) {
  return runSorareGraphQL(PUBLIC_QUERIES.liveMarketAuctions, { first }, { apiKey });
}