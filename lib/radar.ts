// 레이더 좌표 수학. 거리와 크기는 NASA 값에서 오고, 방향은 id 기반 연출이다.
// 근거: docs/decisions/radar-rendering.md

export const RING_LDS = [1, 10, 50, 200];

/** 우주 뷰에서 원판을 기울이는 비율(세로 압축). */
export const DISC_TILT = 0.5;

const LOG_OFFSET = 1.3;
const LOG_SPAN = Math.log10(200) + LOG_OFFSET;
const MIN_RADIUS = 0.1;
const MAX_RADIUS = 1.05;

/** LD 거리를 0..1 정규화 반지름으로 바꾼다(로그 스케일, 200 LD = 1). */
export function distanceToRadius(ld: number): number {
  const n = (Math.log10(Math.max(ld, 1e-6)) + LOG_OFFSET) / LOG_SPAN;
  return Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, n));
}

/** 소행성 id를 시드로 한 연출 방위각(0..2π). 새로고침해도 같다. */
export function azimuthFor(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // 마지막에 한 번 더 섞어 비슷한 id끼리 비슷한 각도가 되지 않게 한다.
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}

export type DiscView = { cx: number; cy: number; radius: number; tilt: number };

/** 기울인 원판 위의 점. y가 클수록(화면 아래) 가까워 depth가 커진다. */
export function projectToDisc(
  normRadius: number,
  azimuth: number,
  view: DiscView,
): { x: number; y: number; depth: number } {
  const sin = Math.sin(azimuth);
  return {
    x: view.cx + Math.cos(azimuth) * normRadius * view.radius,
    y: view.cy + sin * normRadius * view.radius * view.tilt,
    depth: 1 + 0.3 * sin * Math.min(normRadius, 1),
  };
}

/** 확대 표시용 화면 반지름(px). 지름의 로그에 비례한다. */
export function sizeFor(diameterM: number): number {
  return Math.max(3, 3.5 + 3.2 * Math.log10(Math.max(diameterM, 1)));
}

/** 궤적 길이(px). 상대 속도(km/s)에 비례한다. */
export function trailLength(velocityKps: number): number {
  return velocityKps * 4;
}

export type Hittable = { id: string; x: number; y: number; size: number };

const MIN_HIT_RADIUS = 14;

/** 클릭 지점에 닿는 소행성 중 가장 가까운 것의 id. 없으면 null. */
export function hitTest(items: Hittable[], x: number, y: number): string | null {
  let best: { id: string; d: number } | null = null;
  for (const item of items) {
    const d = Math.hypot(item.x - x, item.y - y);
    if (d <= Math.max(item.size + 6, MIN_HIT_RADIUS) && (!best || d < best.d)) {
      best = { id: item.id, d };
    }
  }
  return best ? best.id : null;
}
