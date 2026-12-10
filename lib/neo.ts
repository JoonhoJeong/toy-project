export type Asteroid = {
  id: string;
  name: string;
  diameterMinM: number;
  diameterMaxM: number;
  velocityKps: number;
  missLd: number;
  missKm: number;
  approachAt: string | null;
  hazardous: boolean;
};

export type NeoFeed = {
  date: string;
  elementCount: number;
  asteroids: Asteroid[];
  stale: boolean;
};

export type NeoErrorCode = "rate_limited" | "upstream_error";

export class NeoError extends Error {
  code: NeoErrorCode;
  constructor(code: NeoErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_BASE_URL = "https://api.nasa.gov/neo/rest/v1/feed";

type Rec = Record<string, unknown>;

function isRec(value: unknown): value is Rec {
  return typeof value === "object" && value !== null;
}

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) throw new NeoError("upstream_error", "invalid number");
  return n;
}

function parseAsteroid(raw: unknown, date: string): Asteroid {
  if (!isRec(raw)) throw new NeoError("upstream_error", "invalid asteroid");
  const meters = (raw.estimated_diameter as Rec | undefined)?.meters as Rec;
  const approaches = raw.close_approach_data;
  if (!isRec(meters) || !Array.isArray(approaches) || approaches.length === 0) {
    throw new NeoError("upstream_error", "invalid asteroid");
  }
  const approach = (approaches.find(
    (a) => isRec(a) && a.close_approach_date === date,
  ) ?? approaches[0]) as Rec;
  const velocity = approach.relative_velocity as Rec;
  const miss = approach.miss_distance as Rec;
  const epoch = Number(approach.epoch_date_close_approach);

  return {
    id: String(raw.id),
    name: String(raw.name).replace(/^\((.*)\)$/, "$1"),
    diameterMinM: num(meters.estimated_diameter_min),
    diameterMaxM: num(meters.estimated_diameter_max),
    velocityKps: num(velocity.kilometers_per_second),
    missLd: num(miss.lunar),
    missKm: num(miss.kilometers),
    approachAt: Number.isFinite(epoch) ? new Date(epoch).toISOString() : null,
    hazardous: raw.is_potentially_hazardous_asteroid === true,
  };
}

export function parseFeed(raw: unknown, date: string): NeoFeed {
  if (!isRec(raw) || !isRec(raw.near_earth_objects)) {
    throw new NeoError("upstream_error", "unexpected feed shape");
  }
  const groups = Object.values(raw.near_earth_objects);
  const asteroids = groups.flatMap((group) => {
    if (!Array.isArray(group)) throw new NeoError("upstream_error", "unexpected feed shape");
    return group.map((item) => parseAsteroid(item, date));
  });
  return {
    date,
    elementCount: Number.isFinite(Number(raw.element_count))
      ? Number(raw.element_count)
      : asteroids.length,
    asteroids,
    stale: false,
  };
}

export function createNeoService(options: {
  fetchImpl?: typeof fetch;
  apiKey: string;
  baseUrl?: string;
  now?: () => number;
}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
  let cached: { feed: NeoFeed; fetchedAt: number } | null = null;
  let inflight: Promise<NeoFeed> | null = null;

  async function load(date: string): Promise<NeoFeed> {
    const url = new URL(baseUrl);
    url.searchParams.set("start_date", date);
    url.searchParams.set("end_date", date);
    url.searchParams.set("api_key", options.apiKey);

    let response: Response;
    try {
      response = await fetchImpl(url, { next: { revalidate: 3600 } } as RequestInit);
    } catch {
      throw new NeoError("upstream_error", "NeoWs request failed");
    }
    if (response.status === 429) {
      throw new NeoError("rate_limited", "NeoWs rate limit reached");
    }
    if (!response.ok) {
      throw new NeoError("upstream_error", `NeoWs responded ${response.status}`);
    }
    try {
      return parseFeed(await response.json(), date);
    } catch {
      throw new NeoError("upstream_error", "NeoWs response could not be read");
    }
  }

  return {
    async getTodayFeed(): Promise<NeoFeed> {
      const current = now();
      const date = new Date(current).toISOString().slice(0, 10);
      if (cached && cached.feed.date === date && current - cached.fetchedAt < HOUR_MS) {
        return cached.feed;
      }
      // 응답이 오기 전에 들어온 요청은 진행 중인 호출을 함께 기다린다.
      inflight ??= load(date)
        .then((feed) => {
          cached = { feed, fetchedAt: current };
          return feed;
        })
        .catch((error: unknown) => {
          if (cached) return { ...cached.feed, stale: true };
          throw error;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    },
  };
}
