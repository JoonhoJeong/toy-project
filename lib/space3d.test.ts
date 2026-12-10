import { describe, expect, it } from "vitest";

import type { Asteroid } from "@/lib/neo";
import { azimuthFor, distanceToRadius } from "@/lib/radar";
import { elevationFor, place3d, type Vec3 } from "@/lib/space3d";
import { flybyAt } from "@/lib/timelapse";

const APPROACH = "2026-12-10T12:00:00.000Z";
const APPROACH_MS = Date.parse(APPROACH);
// 10 km/s로 153,760초를 가면 3 LD(접근 거리) 옆으로 4 LD를 간 셈이라 3-4-5 직각삼각형이 된다.
const SECONDS_FOR_4_LD = 153_760;
const MAX_ELEVATION = Math.PI / 6;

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

const length = ([x, y, z]: Vec3) => Math.hypot(x, y, z);
/** 지구 주변 평면(x-z)에서 본 방위각. 우주 뷰의 화면 아래쪽(sin > 0)이 +z다. */
const planarAzimuth = ([x, , z]: Vec3) => Math.atan2(z, x);
const sameAngle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const ids = Array.from({ length: 300 }, (_, i) => `${3000000 + i * 7919}`);

describe("연출 고도각", () => {
  it("같은 id는 언제나 같은 고도각이다", () => {
    expect(elevationFor("3542519")).toBe(elevationFor("3542519"));
  });

  it("−30°～+30° 안에서 위아래로 고르게 흩어진다", () => {
    const elevations = ids.map(elevationFor);
    expect(Math.max(...elevations.map(Math.abs))).toBeLessThanOrEqual(MAX_ELEVATION);
    expect(Math.min(...elevations)).toBeLessThan(-0.8 * MAX_ELEVATION);
    expect(Math.max(...elevations)).toBeGreaterThan(0.8 * MAX_ELEVATION);
    const above = elevations.filter((e) => e > 0).length / elevations.length;
    expect(above).toBeGreaterThan(0.4);
    expect(above).toBeLessThan(0.6);
    const nearPlane = elevations.filter((e) => Math.abs(e) < MAX_ELEVATION / 3).length / elevations.length;
    expect(nearPlane).toBeLessThan(0.5);
  });
});

describe("3D 배치: 타임랩스를 끈 기본 화면", () => {
  it("지구까지 로그 반지름과 평면 방위각이 우주 뷰, 레이더 뷰와 같다", () => {
    for (const id of ids.slice(0, 40)) {
      const a = asteroid({ id, missLd: 7.5, approachAt: null });
      const p = place3d(a, null);
      expect(p.ld).toBe(7.5);
      expect(length(p.position)).toBeCloseTo(distanceToRadius(7.5), 9);
      expect(sameAngle(planarAzimuth(p.position), azimuthFor(id))).toBeLessThan(1e-9);
    }
  });

  it("높이는 연출 고도각만큼 평면 위아래에 있다", () => {
    const a = asteroid({ id: "3542519" });
    const p = place3d(a, null);
    expect(Math.asin(p.position[1] / length(p.position))).toBeCloseTo(elevationFor("3542519"), 9);
  });
});

describe("3D 배치: 타임랩스 통과 경로", () => {
  it("지구까지 거리는 우주 뷰, 레이더 뷰의 통과 경로와 같다(3-4-5)", () => {
    const a = asteroid();
    for (const dt of [-SECONDS_FOR_4_LD, SECONDS_FOR_4_LD]) {
      const at = APPROACH_MS + dt * 1000;
      const p = place3d(a, at);
      expect(p.ld).toBeCloseTo(5, 6);
      expect(p.ld).toBeCloseTo(flybyAt(a, at).ld, 9);
      expect(length(p.position)).toBeCloseTo(distanceToRadius(5), 9);
    }
  });

  it("근접 접근 시각에는 타임랩스를 끈 3D 위치와 같다", () => {
    const a = asteroid({ id: "2001" });
    const still = place3d(a, null).position;
    const at = place3d(a, APPROACH_MS).position;
    still.forEach((v, i) => expect(at[i]).toBeCloseTo(v, 9));
    expect(place3d(a, APPROACH_MS).phase).toBe("at");
  });

  it("근접 접근 전에는 다가오고 후에는 멀어진다", () => {
    const a = asteroid();
    expect(place3d(a, APPROACH_MS - 3_600_000).phase).toBe("before");
    expect(place3d(a, APPROACH_MS + 3_600_000).phase).toBe("after");
    expect(place3d(a, APPROACH_MS - 3_600_000).ld).toBeGreaterThan(place3d(a, APPROACH_MS - 600_000).ld);
    expect(place3d(a, APPROACH_MS + 3_600_000).ld).toBeGreaterThan(place3d(a, APPROACH_MS + 600_000).ld);
  });

  it("접근 시각 정보가 없는 소행성은 시각이 흘러도 제자리에 고정된다", () => {
    const a = asteroid({ approachAt: null });
    const early = place3d(a, APPROACH_MS - 86_400_000);
    const late = place3d(a, APPROACH_MS + 86_400_000);
    expect(early.phase).toBe("fixed");
    early.position.forEach((v, i) => expect(late.position[i]).toBeCloseTo(v, 12));
    expect(early.ld).toBe(3);
  });

  it("진행 방향은 3D 공간에서 실제로 움직이는 방향을 따른다", () => {
    const a = asteroid({ id: "4242" });
    const at = APPROACH_MS + 3 * 3_600_000;
    const { position, heading } = place3d(a, at);
    const next = place3d(a, at + 60_000).position;
    const move: Vec3 = [next[0] - position[0], next[1] - position[1], next[2] - position[2]];
    const cos = (move[0] * heading[0] + move[1] * heading[1] + move[2] * heading[2]) / length(move);
    expect(length(heading)).toBeCloseTo(1, 9);
    expect(cos).toBeGreaterThan(0.999);
  });
});
