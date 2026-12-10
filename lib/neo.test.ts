import { beforeEach, describe, expect, it, vi } from "vitest";

import { createNeoService, NeoError, parseFeed } from "@/lib/neo";

const DATE = "2026-12-10";
const KEY = "SECRET_TEST_KEY_123";

function rawAsteroid(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `(2026 ${id})`,
    estimated_diameter: {
      meters: { estimated_diameter_min: 12.5, estimated_diameter_max: 28.0 },
    },
    is_potentially_hazardous_asteroid: false,
    close_approach_data: [
      {
        close_approach_date: DATE,
        close_approach_date_full: "2026-Dec-10 04:30",
        epoch_date_close_approach: 1796877000000,
        relative_velocity: { kilometers_per_second: "12.3456" },
        miss_distance: { lunar: "5.5", kilometers: "2114200.5" },
      },
    ],
    ...overrides,
  };
}

function rawFeed(items: unknown[], count = items.length) {
  return {
    element_count: count,
    near_earth_objects: items.length ? { [DATE]: items } : {},
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("parseFeed", () => {
  it("element_count와 같은 수의 소행성을 NASA 값 그대로 돌려준다", () => {
    const feed = parseFeed(
      rawFeed([
        rawAsteroid("3001", { is_potentially_hazardous_asteroid: true }),
        rawAsteroid("3002"),
      ]),
      DATE,
    );

    expect(feed.date).toBe(DATE);
    expect(feed.elementCount).toBe(2);
    expect(feed.asteroids).toHaveLength(2);
    expect(feed.asteroids[0]).toEqual({
      id: "3001",
      name: "2026 3001",
      diameterMinM: 12.5,
      diameterMaxM: 28,
      velocityKps: 12.3456,
      missLd: 5.5,
      missKm: 2114200.5,
      approachAt: "2026-12-10T04:30:00.000Z",
      hazardous: true,
    });
    expect(feed.asteroids[1].hazardous).toBe(false);
  });

  it("번호가 붙은 이름은 괄호를 그대로 둔다", () => {
    const feed = parseFeed(
      rawFeed([rawAsteroid("1", { name: "871399 (2017 RD15)" })]),
      DATE,
    );
    expect(feed.asteroids[0].name).toBe("871399 (2017 RD15)");
  });

  it("오늘 소행성이 없으면 빈 목록을 돌려준다", () => {
    const feed = parseFeed(rawFeed([]), DATE);
    expect(feed.elementCount).toBe(0);
    expect(feed.asteroids).toEqual([]);
  });

  it("예상한 구조가 아니면 NeoError를 던진다", () => {
    expect(() => parseFeed({ foo: 1 }, DATE)).toThrow(NeoError);
  });
});

describe("createNeoService", () => {
  const now = new Date("2026-12-10T05:00:00Z").getTime();
  let clock: number;
  let fetchImpl: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    clock = now;
    fetchImpl = vi.fn();
  });

  function service() {
    return createNeoService({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      apiKey: KEY,
      now: () => clock,
    });
  }

  it("오늘(UTC) 날짜로 NeoWs 피드를 한 번 요청한다", async () => {
    fetchImpl.mockResolvedValue(jsonResponse(rawFeed([rawAsteroid("1")])));
    const feed = await service().getTodayFeed();

    expect(feed.asteroids).toHaveLength(1);
    expect(feed.stale).toBe(false);
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.searchParams.get("start_date")).toBe(DATE);
    expect(url.searchParams.get("end_date")).toBe(DATE);
    expect(url.searchParams.get("api_key")).toBe(KEY);
  });

  it("UTC 자정이 지나기 전에는 한국 시간 날짜가 아니라 UTC 날짜를 쓴다", async () => {
    clock = new Date("2026-12-10T23:30:00Z").getTime();
    fetchImpl.mockResolvedValue(jsonResponse(rawFeed([])));
    await service().getTodayFeed();
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.searchParams.get("start_date")).toBe("2026-12-10");
  });

  it("1시간 안의 반복 요청은 NASA를 다시 호출하지 않는다", async () => {
    fetchImpl.mockResolvedValue(jsonResponse(rawFeed([rawAsteroid("1")])));
    const s = service();
    await s.getTodayFeed();
    clock += 59 * 60 * 1000;
    await s.getTodayFeed();
    await s.getTodayFeed();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("첫 응답이 오기 전에 동시에 들어온 요청도 NASA를 한 번만 호출한다", async () => {
    fetchImpl.mockImplementation(async () =>
      jsonResponse(rawFeed([rawAsteroid("1")])),
    );
    const s = service();
    const feeds = await Promise.all([
      s.getTodayFeed(),
      s.getTodayFeed(),
      s.getTodayFeed(),
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(feeds.every((f) => f.asteroids.length === 1)).toBe(true);
  });

  it("1시간이 지나면 다시 호출한다", async () => {
    fetchImpl.mockImplementation(async () =>
      jsonResponse(rawFeed([rawAsteroid("1")])),
    );
    const s = service();
    await s.getTodayFeed();
    clock += 61 * 60 * 1000;
    await s.getTodayFeed();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("429가 오면 rate_limited 오류를 던지고 키를 메시지에 싣지 않는다", async () => {
    fetchImpl.mockResolvedValue(jsonResponse({ error: "OVER_RATE_LIMIT" }, 429));
    const error = await service()
      .getTodayFeed()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NeoError);
    expect((error as NeoError).code).toBe("rate_limited");
    expect(JSON.stringify(error) + (error as Error).message).not.toContain(KEY);
  });

  it("다른 실패(500, 네트워크 오류)는 upstream_error로 던진다", async () => {
    fetchImpl.mockResolvedValueOnce(jsonResponse({}, 500));
    const s = service();
    await expect(s.getTodayFeed()).rejects.toMatchObject({
      code: "upstream_error",
    });
    fetchImpl.mockRejectedValueOnce(new TypeError(`fetch failed ${KEY}`));
    const error = await s.getTodayFeed().catch((e: unknown) => e);
    expect((error as NeoError).code).toBe("upstream_error");
    expect((error as Error).message).not.toContain(KEY);
  });

  it("실패했을 때 직전에 성공한 응답이 있으면 stale 표시를 달아 돌려준다", async () => {
    fetchImpl.mockResolvedValueOnce(jsonResponse(rawFeed([rawAsteroid("1")])));
    const s = service();
    await s.getTodayFeed();

    clock += 2 * 60 * 60 * 1000;
    fetchImpl.mockResolvedValueOnce(jsonResponse({}, 429));
    const feed = await s.getTodayFeed();

    expect(feed.stale).toBe(true);
    expect(feed.asteroids).toHaveLength(1);
  });

  it("실패 직후에도 곧바로 다시 시도할 수 있다", async () => {
    fetchImpl.mockResolvedValueOnce(jsonResponse({}, 500));
    const s = service();
    await expect(s.getTodayFeed()).rejects.toBeInstanceOf(NeoError);
    fetchImpl.mockResolvedValueOnce(jsonResponse(rawFeed([rawAsteroid("1")])));
    const feed = await s.getTodayFeed();
    expect(feed.stale).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
