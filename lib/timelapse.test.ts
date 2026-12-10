import { describe, expect, it } from "vitest";

import type { Asteroid } from "@/lib/neo";
import { azimuthFor, distanceToRadius } from "@/lib/radar";
import { dayStartMs, DAY_MS, flybyAt, timelapseRange } from "@/lib/timelapse";

const APPROACH = "2026-12-10T12:00:00.000Z";
const APPROACH_MS = Date.parse(APPROACH);

const asteroid = (over: Partial<Asteroid> = {}): Asteroid => ({
  id: "1",
  name: "2026 AA",
  diameterMinM: 10,
  diameterMaxM: 20,
  velocityKps: 10,
  missLd: 3,
  missKm: 3 * 384400,
  approachAt: APPROACH,
  hazardous: false,
  ...over,
});

// 10 km/s로 153,760초를 가면 3 LD(접근 거리) 옆으로 4 LD를 간 셈이라 3-4-5 직각삼각형이 된다.
const SECONDS_FOR_4_LD = 153_760;

describe("dayStartMs", () => {
  it("피드 날짜의 UTC 00:00 시각(ms)을 돌려준다", () => {
    expect(dayStartMs("2026-12-10")).toBe(Date.UTC(2026, 11, 10));
  });
});

describe("timelapseRange", () => {
  it("기준일 3일 전 00:00 UTC부터 3일 뒤 24:00 UTC까지 7일이다", () => {
    const r = timelapseRange("2026-12-10");
    expect(r.startMs).toBe(Date.UTC(2026, 11, 7));
    expect(r.endMs).toBe(Date.UTC(2026, 11, 14));
    expect(r.lengthMs).toBe(7 * DAY_MS);
  });
});

describe("통과 경로: 지구까지 거리", () => {
  it("근접 접근 시각에는 NeoWs의 접근 거리와 연출 방위각 그대로다", () => {
    const a = asteroid();
    const f = flybyAt(a, APPROACH_MS);
    expect(f.ld).toBeCloseTo(3, 9);
    expect(f.km).toBeCloseTo(3 * 384400, 3);
    expect(f.azimuth).toBeCloseTo(azimuthFor(a.id), 9);
  });

  it("접근 거리와 속도로 √(d² + (v·Δt)²)를 따른다(3-4-5)", () => {
    const a = asteroid();
    const before = flybyAt(a, APPROACH_MS - SECONDS_FOR_4_LD * 1000);
    const after = flybyAt(a, APPROACH_MS + SECONDS_FOR_4_LD * 1000);
    expect(before.ld).toBeCloseTo(5, 6);
    expect(after.ld).toBeCloseTo(5, 6);
  });

  it("접근 전에는 거리가 줄고, 접근 후에는 늘어난다", () => {
    const a = asteroid({ velocityKps: 20, missLd: 0.5 });
    const hours = [-12, -6, -2, -0.5, 0, 0.5, 2, 6, 12];
    const lds = hours.map((h) => flybyAt(a, APPROACH_MS + h * 3_600_000).ld);
    for (let i = 0; i < 4; i++) expect(lds[i]).toBeGreaterThan(lds[i + 1]);
    for (let i = 4; i < 8; i++) expect(lds[i]).toBeLessThan(lds[i + 1]);
    expect(Math.min(...lds)).toBe(lds[4]);
  });

  it("접근 거리가 작고 빠를수록 하루 동안의 거리 변화가 크다", () => {
    const swing = (a: Asteroid) =>
      flybyAt(a, APPROACH_MS - 12 * 3_600_000).ld - flybyAt(a, APPROACH_MS).ld;
    const slow = asteroid({ velocityKps: 5 });
    const fast = asteroid({ velocityKps: 25 });
    expect(swing(fast)).toBeGreaterThan(swing(slow));
  });
});

describe("통과 경로: 방향", () => {
  it("같은 소행성과 시각이면 항상 같은 위치와 방향이다", () => {
    const a = asteroid();
    const t = APPROACH_MS - 5 * 3_600_000;
    expect(flybyAt(a, t)).toEqual(flybyAt({ ...a }, t));
  });

  it("진행 방향은 단위 벡터이고, 접근 시각에는 지구 쪽/바깥쪽 성분이 없다", () => {
    const a = asteroid();
    const f = flybyAt(a, APPROACH_MS);
    const [hx, hy] = f.heading;
    expect(Math.hypot(hx, hy)).toBeCloseTo(1, 6);
    const radial = hx * Math.cos(f.azimuth) + hy * Math.sin(f.azimuth);
    expect(radial).toBeCloseTo(0, 3);
  });

  it("접근 전에는 지구 쪽으로, 접근 후에는 지구에서 멀어지는 쪽으로 향한다", () => {
    const a = asteroid({ velocityKps: 20, missLd: 0.5 });
    const radialOf = (ms: number) => {
      const f = flybyAt(a, ms);
      return f.heading[0] * Math.cos(f.azimuth) + f.heading[1] * Math.sin(f.azimuth);
    };
    expect(radialOf(APPROACH_MS - 3 * 3_600_000)).toBeLessThan(-0.3);
    expect(radialOf(APPROACH_MS + 3 * 3_600_000)).toBeGreaterThan(0.3);
  });

  it("방위각은 시간이 흐르며 한쪽으로만 계속 돌고, 방향은 id마다 정해진다", () => {
    const turn = (id: string) => {
      const a = asteroid({ id, velocityKps: 20, missLd: 0.5 });
      const at = (h: number) => flybyAt(a, APPROACH_MS + h * 3_600_000).azimuth;
      const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));
      return [wrap(at(-6) - at(-3)), wrap(at(-3) - at(0)), wrap(at(0) - at(3)), wrap(at(3) - at(6))];
    };
    const ids = ["1", "2", "3", "4", "5", "6"];
    const signs = new Set<number>();
    for (const id of ids) {
      const steps = turn(id);
      const sign = Math.sign(steps[0]);
      expect(sign).not.toBe(0);
      for (const s of steps) expect(Math.sign(s)).toBe(sign);
      signs.add(sign);
    }
    // 여러 id를 보면 두 방향이 모두 나온다(연출이 한쪽으로 쏠리지 않는다).
    expect(signs.size).toBe(2);
  });

  it("화면 좌표(로그 반지름)로 본 진행 방향이 heading과 일치한다", () => {
    const a = asteroid({ velocityKps: 20, missLd: 0.5 });
    const t = APPROACH_MS - 2 * 3_600_000;
    const plane = (ms: number) => {
      const f = flybyAt(a, ms);
      const r = distanceToRadius(f.ld);
      return [r * Math.cos(f.azimuth), r * Math.sin(f.azimuth)];
    };
    const [x0, y0] = plane(t);
    const [x1, y1] = plane(t + 60_000);
    const len = Math.hypot(x1 - x0, y1 - y0);
    const f = flybyAt(a, t);
    expect((x1 - x0) / len).toBeCloseTo(f.heading[0], 1);
    expect((y1 - y0) / len).toBeCloseTo(f.heading[1], 1);
  });
});

describe("통과 경로: 접근 전후 구분과 예외", () => {
  it("접근 전, 접근 중, 접근 후를 구분한다", () => {
    const a = asteroid();
    expect(flybyAt(a, APPROACH_MS - 3_600_000).phase).toBe("before");
    expect(flybyAt(a, APPROACH_MS).phase).toBe("at");
    expect(flybyAt(a, APPROACH_MS + 3_600_000).phase).toBe("after");
  });

  it("접근 시각 정보가 없으면 어느 시각에서나 접근 거리에 고정된다", () => {
    const a = asteroid({ approachAt: null });
    for (const h of [-10, 0, 10]) {
      const f = flybyAt(a, APPROACH_MS + h * 3_600_000);
      expect(f.ld).toBe(3);
      expect(f.azimuth).toBeCloseTo(azimuthFor(a.id), 9);
      expect(f.phase).toBe("fixed");
    }
  });
});
