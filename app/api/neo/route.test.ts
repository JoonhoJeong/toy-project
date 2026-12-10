import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "ROUTE_TEST_SECRET_KEY";

function feedBody() {
  return {
    element_count: 1,
    near_earth_objects: {
      d: [
        {
          id: "9",
          name: "(2026 XX)",
          estimated_diameter: {
            meters: { estimated_diameter_min: 1, estimated_diameter_max: 2 },
          },
          is_potentially_hazardous_asteroid: false,
          close_approach_data: [
            {
              close_approach_date: "d",
              epoch_date_close_approach: 1796877000000,
              relative_velocity: { kilometers_per_second: "5" },
              miss_distance: { lunar: "3", kilometers: "1000" },
            },
          ],
        },
      ],
    },
  };
}

describe("GET /api/neo", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NASA_API_KEY", KEY);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("성공하면 피드를 돌려주고 응답 어디에도 API 키가 없다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(feedBody()), { status: 200 })),
    );
    const { GET } = await import("@/app/api/neo/route");
    const res = await GET();
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(JSON.parse(text).asteroids).toHaveLength(1);
    expect(text).not.toContain(KEY);
  });

  it("호출 한도(429)면 429와 rate_limited 코드를 돌려준다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 429 })));
    const { GET } = await import("@/app/api/neo/route");
    const res = await GET();

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
  });

  it("그 밖의 실패는 502와 upstream_error 코드를 돌려준다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { GET } = await import("@/app/api/neo/route");
    const res = await GET();

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream_error" });
  });

  it("NASA_API_KEY가 없으면 DEMO_KEY로 요청한다", async () => {
    vi.stubEnv("NASA_API_KEY", "");
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify(feedBody()), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/neo/route");
    await GET();

    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
    expect(url.searchParams.get("api_key")).toBe("DEMO_KEY");
  });
});
