import { describe, expect, it } from "vitest";

import {
  busComparison,
  formatDiameter,
  formatDistance,
  formatUtc,
  formatVelocity,
} from "@/lib/format";

describe("formatDiameter", () => {
  it("추정 지름을 최소–최대 m로 표기한다", () => {
    expect(formatDiameter(12.5, 28.04)).toBe("13–28 m");
  });
  it("10m 미만은 소수 한 자리까지 보여준다", () => {
    expect(formatDiameter(2.34, 5.67)).toBe("2.3–5.7 m");
  });
});

describe("formatVelocity", () => {
  it("km/s를 소수 둘째 자리까지 표기한다", () => {
    expect(formatVelocity(12.3456)).toBe("12.35 km/s");
  });
});

describe("formatDistance", () => {
  it("LD와 천 km를 함께 표기한다", () => {
    expect(formatDistance(5.5, 2114200.5)).toBe("5.50 LD (2,114천 km)");
  });
});

describe("formatUtc", () => {
  it("접근 시각을 UTC로 표기한다", () => {
    expect(formatUtc("2026-12-10T04:30:00.000Z")).toBe("2026-12-10 04:30 UTC");
  });
  it("시각이 없으면 정보 없음이다", () => {
    expect(formatUtc(null)).toBe("정보 없음");
  });
});

describe("busComparison (시내버스 12m 기준)", () => {
  it("버스보다 큰 소행성은 버스 몇 대 길이인지 말한다", () => {
    expect(busComparison(30, 42)).toBe("시내버스 약 3.0대를 이은 길이");
  });
  it("버스보다 작은 소행성은 버스 길이의 몇 %인지 말한다", () => {
    expect(busComparison(3, 5)).toBe("시내버스 길이의 약 33%");
  });
});
