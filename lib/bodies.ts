// 우주 뷰 배경에 그리는 해와 행성. 거리와 크기는 척도가 아니라 연출이다.
// 근거: docs/decisions/radar-rendering.md

export type Backdrop = {
  id: string;
  name: string;
  /** 캔버스 폭 대비 중심 x(0..1) */
  x: number;
  /** 캔버스 높이 대비 중심 y(0..1) */
  y: number;
  /** min(폭, 높이) 대비 반지름 */
  size: number;
  /** 지름이 작은 화면에서도 보이도록 하는 최소 반지름(px) */
  minPx: number;
  star?: boolean;
  /** 태양을 향한 밝은 쪽 색, 반대쪽 어두운 색 */
  light: string;
  dark: string;
  ring?: boolean;
  bands?: boolean;
};

/** 레이더 원판(200 LD 링) 바깥인 위아래 띠에만 둔다. */
export const BACKDROP_BODIES: Backdrop[] = [
  { id: "sun", name: "태양", x: 0.07, y: 0.11, size: 0.055, minPx: 16, star: true, light: "#fff6d0", dark: "#ff8a1f" },
  { id: "mercury", name: "수성", x: 0.2, y: 0.06, size: 0.011, minPx: 3, light: "#c4bdb2", dark: "#4d4943" },
  { id: "venus", name: "금성", x: 0.3, y: 0.12, size: 0.019, minPx: 5, light: "#f6e3b0", dark: "#8a6b32" },
  { id: "mars", name: "화성", x: 0.5, y: 0.07, size: 0.015, minPx: 4, light: "#f09a72", dark: "#5a2417" },
  { id: "jupiter", name: "목성", x: 0.76, y: 0.1, size: 0.034, minPx: 9, light: "#ecd5b0", dark: "#7a5438", bands: true },
  { id: "saturn", name: "토성", x: 0.9, y: 0.89, size: 0.028, minPx: 8, light: "#f3e3b6", dark: "#7d6a3f", ring: true },
  { id: "uranus", name: "천왕성", x: 0.7, y: 0.9, size: 0.02, minPx: 5, light: "#c4f4f5", dark: "#3e8a95" },
  { id: "neptune", name: "해왕성", x: 0.5, y: 0.91, size: 0.019, minPx: 5, light: "#8fb0ff", dark: "#1c2f8f" },
];

/** 달이 지구를 한 바퀴 도는 데 걸리는 화면 시간(ms). 실제 공전 주기가 아니다. */
export const MOON_PERIOD_MS = 90000;
const MOON_START = -0.75;

/** 달의 연출 방위각. 모션을 줄이면 시작 각도에 고정한다. */
export function moonAzimuth(now: number, motion: boolean): number {
  return motion ? MOON_START + (now / MOON_PERIOD_MS) * Math.PI * 2 : MOON_START;
}

/** 달의 항성월(지구를 한 바퀴 도는 실제 주기, 일). */
const MOON_SIDEREAL_DAYS = 27.321661;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 타임랩스 시각(UTC epoch ms)에 맞춘 달의 연출 방위각. 속도는 실제 공전 비율이고 위상은 연출이다. */
export function moonAzimuthAt(clockMs: number): number {
  return MOON_START + (clockMs / (MOON_SIDEREAL_DAYS * DAY_MS)) * Math.PI * 2;
}
