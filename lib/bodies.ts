// 3D 뷰의 먼 하늘에 그리는 해와 행성. 거리와 크기는 척도가 아니라 연출이다.
// 근거: docs/decisions/radar-rendering.md

export type Backdrop = {
  id: string;
  name: string;
  /** 상대 크기(연출) */
  size: number;
  star?: boolean;
  /** 태양을 향한 밝은 쪽 색, 반대쪽 어두운 색 */
  light: string;
  dark: string;
  ring?: boolean;
};

export const BACKDROP_BODIES: Backdrop[] = [
  { id: "sun", name: "태양", size: 0.055, star: true, light: "#fff6d0", dark: "#ff8a1f" },
  { id: "mercury", name: "수성", size: 0.011, light: "#c4bdb2", dark: "#4d4943" },
  { id: "venus", name: "금성", size: 0.019, light: "#f6e3b0", dark: "#8a6b32" },
  { id: "mars", name: "화성", size: 0.015, light: "#f09a72", dark: "#5a2417" },
  { id: "jupiter", name: "목성", size: 0.034, light: "#ecd5b0", dark: "#7a5438" },
  { id: "saturn", name: "토성", size: 0.028, light: "#f3e3b6", dark: "#7d6a3f", ring: true },
  { id: "uranus", name: "천왕성", size: 0.02, light: "#c4f4f5", dark: "#3e8a95" },
  { id: "neptune", name: "해왕성", size: 0.019, light: "#8fb0ff", dark: "#1c2f8f" },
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
