import { describe, expect, it } from "vitest";

import { BACKDROP_BODIES, MOON_PERIOD_MS, moonAzimuth, moonAzimuthAt } from "./bodies";
import { DISC_TILT } from "./radar";

describe("BACKDROP_BODIES", () => {
  it("해 하나와 행성 일곱 개를 담는다", () => {
    expect(BACKDROP_BODIES.filter((b) => b.star)).toHaveLength(1);
    expect(BACKDROP_BODIES.filter((b) => !b.star)).toHaveLength(7);
  });

  it("id가 겹치지 않는다", () => {
    const ids = BACKDROP_BODIES.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // 레이더 원판(200 LD 링)을 가리지 않도록, 두 화면 비율 모두에서 원판 바깥에 있어야 한다.
  it.each([
    ["넓은 화면", 1000, 688],
    ["정사각 화면", 390, 390],
  ])("%s에서 모든 천체가 레이더 원판 바깥이다", (_name, w, h) => {
    const radius = Math.min((w / 2) * 0.93, ((h / 2) * 0.93) / DISC_TILT);
    for (const b of BACKDROP_BODIES) {
      const reach = Math.max(b.minPx, b.size * Math.min(w, h)) * (b.ring ? 2.2 : 1);
      const dx = b.x * w - w / 2;
      const dy = b.y * h - h / 2;
      const inside = (dx / (radius + reach)) ** 2 + (dy / (radius * DISC_TILT + reach)) ** 2;
      expect(inside, b.id).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("moonAzimuth", () => {
  it("모션을 줄이면 시간과 상관없이 같은 각도다", () => {
    expect(moonAzimuth(0, false)).toBe(moonAzimuth(50000, false));
  });

  it("모션이 있으면 시간에 따라 돌고 한 주기 뒤 제자리로 온다", () => {
    expect(moonAzimuth(10000, true)).not.toBe(moonAzimuth(0, true));
    expect(moonAzimuth(MOON_PERIOD_MS, true) - moonAzimuth(0, true)).toBeCloseTo(Math.PI * 2);
  });
});

describe("moonAzimuthAt (타임랩스 연동)", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const SIDEREAL_MONTH_DAYS = 27.321661;

  it("같은 시각이면 항상 같은 각도다", () => {
    const t = Date.UTC(2026, 11, 10, 6);
    expect(moonAzimuthAt(t)).toBe(moonAzimuthAt(t));
  });

  it("7일에 실제 공전 속도대로 약 92°(1.61rad) 돈다", () => {
    const t = Date.UTC(2026, 11, 7);
    expect(moonAzimuthAt(t + 7 * DAY) - moonAzimuthAt(t)).toBeCloseTo((Math.PI * 2 * 7) / SIDEREAL_MONTH_DAYS, 2);
  });

  it("한 항성월(약 27.3일) 뒤 제자리로 돌아온다", () => {
    const t = Date.UTC(2026, 11, 7);
    const turn = moonAzimuthAt(t + SIDEREAL_MONTH_DAYS * DAY) - moonAzimuthAt(t);
    expect(Math.abs(Math.abs(turn) - Math.PI * 2) < 0.02 || Math.abs(turn) < 0.02).toBe(true);
  });

  it("시간이 흐르면 같은 방향으로 계속 돈다", () => {
    const t = Date.UTC(2026, 11, 8);
    const a = [0, 1, 2, 3].map((d) => moonAzimuthAt(t + d * DAY));
    for (let i = 0; i < 3; i++) expect(a[i + 1]).toBeGreaterThan(a[i]);
  });
});
