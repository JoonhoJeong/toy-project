// 타임랩스의 통과 경로. 근접 접근 한 순간의 NASA 값(시각, 거리, 속도)만으로
// 그 전후 위치를 직선으로 근사한다. 진행 방향만 id 기반 연출이다.
// 근거: docs/decisions/radar-rendering.md
import type { Asteroid } from "@/lib/neo";
import { azimuthFor, distanceToRadius } from "@/lib/radar";

export const DAY_MS = 24 * 60 * 60 * 1000;

const LD_KM = 384400;
/** 재생 범위: 기준일 앞뒤로 이만큼의 날을 더 본다. 소행성은 모두 기준일에 근접 접근한다. */
const RANGE_DAYS_AROUND = 3;
/** 이 시간 안이면 "근접 접근 중"으로 본다. */
const AT_WINDOW_MS = 60_000;
/** 진행 방향을 구할 때 보는 시간 폭. */
const HEADING_SPAN_MS = 5 * 60_000;

export type FlybyPhase = "before" | "at" | "after" | "fixed";

export type Flyby = {
  /** 지구까지 거리(LD). */
  ld: number;
  km: number;
  /** 지구에서 본 연출 방위각(라디안). */
  azimuth: number;
  phase: FlybyPhase;
  /** 화면(원판 평면)에서 소행성이 나아가는 방향의 단위 벡터. */
  heading: [number, number];
};

export type TimelapseRange = { startMs: number; endMs: number; lengthMs: number };

/** 타임랩스 재생 범위: 기준일 3일 전 00:00 UTC부터 3일 뒤 24:00 UTC까지(7일). */
export function timelapseRange(date: string): TimelapseRange {
  const startMs = dayStartMs(date) - RANGE_DAYS_AROUND * DAY_MS;
  const lengthMs = (2 * RANGE_DAYS_AROUND + 1) * DAY_MS;
  return { startMs, endMs: startMs + lengthMs, lengthMs };
}

/** 피드 날짜(YYYY-MM-DD)의 UTC 00:00 시각(ms). */
export function dayStartMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

/** 근접 접근 지점에서 어느 쪽으로 지나갈지(연출). id마다 고정이다. */
export function travelSign(id: string): 1 | -1 {
  return azimuthFor(`${id}:dir`) < Math.PI ? 1 : -1;
}

/**
 * 근접 접근점에서 진행 방향으로 지나간 거리(LD, 부호 포함). 접근 전이면 음수 쪽이다.
 * 접근 시각 정보가 없으면 null.
 */
export function travelledLd(asteroid: Asteroid, atMs: number): number | null {
  const approachMs = asteroid.approachAt ? Date.parse(asteroid.approachAt) : NaN;
  if (!Number.isFinite(approachMs)) return null;
  return ((asteroid.velocityKps * ((atMs - approachMs) / 1000)) / LD_KM) * travelSign(asteroid.id);
}

/** 근접 접근 시각과 비교한 단계. 접근 시각 정보가 없으면 "fixed". */
export function flybyPhase(asteroid: Asteroid, atMs: number): FlybyPhase {
  const approachMs = asteroid.approachAt ? Date.parse(asteroid.approachAt) : NaN;
  if (!Number.isFinite(approachMs)) return "fixed";
  const dt = atMs - approachMs;
  return Math.abs(dt) < AT_WINDOW_MS ? "at" : dt < 0 ? "before" : "after";
}

function position(asteroid: Asteroid, atMs: number) {
  const base = azimuthFor(asteroid.id);
  const signed = travelledLd(asteroid, atMs) ?? 0;
  return {
    ld: Math.hypot(asteroid.missLd, signed),
    azimuth: base + Math.atan2(signed, asteroid.missLd),
  };
}

function planar(ld: number, azimuth: number): [number, number] {
  const r = distanceToRadius(ld);
  return [r * Math.cos(azimuth), r * Math.sin(azimuth)];
}

/** `atMs`(UTC epoch ms) 시각의 소행성 위치와 진행 방향. */
export function flybyAt(asteroid: Asteroid, atMs: number): Flyby {
  const approachMs = asteroid.approachAt ? Date.parse(asteroid.approachAt) : NaN;
  const azimuth = azimuthFor(asteroid.id);
  const tangent: [number, number] = [-Math.sin(azimuth), Math.cos(azimuth)];

  if (!Number.isFinite(approachMs)) {
    const sign = travelSign(asteroid.id);
    return {
      ld: asteroid.missLd,
      km: asteroid.missLd * LD_KM,
      azimuth,
      phase: "fixed",
      heading: [tangent[0] * sign, tangent[1] * sign],
    };
  }

  const now = position(asteroid, atMs);
  const a = position(asteroid, atMs - HEADING_SPAN_MS / 2);
  const b = position(asteroid, atMs + HEADING_SPAN_MS / 2);
  const [ax, ay] = planar(a.ld, a.azimuth);
  const [bx, by] = planar(b.ld, b.azimuth);
  const len = Math.hypot(bx - ax, by - ay);
  const sign = travelSign(asteroid.id);
  const heading: [number, number] =
    len > 1e-12
      ? [(bx - ax) / len, (by - ay) / len]
      : [tangent[0] * sign, tangent[1] * sign];

  return {
    ld: now.ld,
    km: now.ld * LD_KM,
    azimuth: now.azimuth,
    phase: flybyPhase(asteroid, atMs),
    heading,
  };
}
