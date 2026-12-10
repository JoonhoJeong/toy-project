// 3D 뷰의 좌표. 거리와 평면 방위각은 우주 뷰, 레이더 뷰와 같고 연출 고도각만 더한다.
// 지구 주변 평면은 x-z 평면이고 y가 높이다. 우주 뷰의 화면 아래쪽(sin 방위각 > 0)이 +z다.
// 근거: docs/decisions/radar-rendering.md
import type { Asteroid } from "@/lib/neo";
import { azimuthFor, distanceToRadius } from "@/lib/radar";
import { flybyPhase, travelledLd, travelSign, type FlybyPhase } from "@/lib/timelapse";

export type Vec3 = [number, number, number];

/** 정규화 반지름 공간(200 LD = 1)의 위치와 진행 방향. */
export type Placement3d = { position: Vec3; ld: number; heading: Vec3; phase: FlybyPhase };

const MAX_ELEVATION = Math.PI / 6;
const HEADING_SPAN_MS = 5 * 60_000;

/** 소행성 `id`를 시드로 한 연출 고도각(−30°～+30°). 새로고침해도 같다. */
export function elevationFor(id: string): number {
  return (azimuthFor(`${id}:elevation`) / Math.PI - 1) * MAX_ELEVATION;
}

/** 방위각과 고도각 방향의 단위 벡터. */
export function direction(azimuth: number, elevation: number): Vec3 {
  const c = Math.cos(elevation);
  return [c * Math.cos(azimuth), Math.sin(elevation), c * Math.sin(azimuth)];
}

function normalize([x, y, z]: Vec3): Vec3 {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** 근접 접근점을 지나며 직선으로 움직인다고 근사한 위치(LD 공간 → 정규화 반지름 공간). */
function pathPoint(asteroid: Asteroid, along: number): { position: Vec3; ld: number } {
  const az = azimuthFor(asteroid.id);
  const toward = direction(az, elevationFor(asteroid.id));
  const tangent: Vec3 = [-Math.sin(az), 0, Math.cos(az)];
  const d = asteroid.missLd;
  const real: Vec3 = [
    toward[0] * d + tangent[0] * along,
    toward[1] * d + tangent[1] * along,
    toward[2] * d + tangent[2] * along,
  ];
  const ld = Math.hypot(d, along);
  const r = distanceToRadius(ld);
  const [ux, uy, uz] = normalize(real);
  return { position: [ux * r, uy * r, uz * r], ld };
}

/**
 * 3D 뷰에서 소행성의 위치. `clockMs`가 null이면 타임랩스를 끈 기본 화면(근접 접근 거리)이고,
 * 시각이 있으면 우주 뷰, 레이더 뷰와 같은 통과 경로를 고도각만큼 기울인 평면 위에서 따른다.
 */
export function place3d(asteroid: Asteroid, clockMs: number | null): Placement3d {
  const az = azimuthFor(asteroid.id);
  const sign = travelSign(asteroid.id);
  const still: Vec3 = [-Math.sin(az) * sign, 0, Math.cos(az) * sign];
  const along = clockMs === null ? null : travelledLd(asteroid, clockMs);

  if (clockMs === null || along === null) {
    const { position } = pathPoint(asteroid, 0);
    return {
      position,
      ld: asteroid.missLd,
      heading: still,
      phase: clockMs === null ? "fixed" : flybyPhase(asteroid, clockMs),
    };
  }

  const now = pathPoint(asteroid, along);
  const a = pathPoint(asteroid, travelledLd(asteroid, clockMs - HEADING_SPAN_MS / 2)!).position;
  const b = pathPoint(asteroid, travelledLd(asteroid, clockMs + HEADING_SPAN_MS / 2)!).position;
  const move: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  return {
    position: now.position,
    ld: now.ld,
    heading: Math.hypot(...move) > 1e-12 ? normalize(move) : still,
    phase: flybyPhase(asteroid, clockMs),
  };
}
