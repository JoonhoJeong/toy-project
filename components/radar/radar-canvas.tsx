"use client";

import { useCallback, useEffect, useRef } from "react";

import { moonAzimuth, moonAzimuthAt } from "@/lib/bodies";
import type { Asteroid } from "@/lib/neo";
import {
  azimuthFor,
  distanceToRadius,
  hitTest,
  projectToDisc,
  RING_LDS,
  sizeFor,
  trailLength,
  type DiscView,
  type Hittable,
} from "@/lib/radar";
import { flybyAt } from "@/lib/timelapse";

import { BEAM_MS, CHARGE_MS, DEBRIS_MS, HIT_MS, REDUCED_HIDE_MS } from "./intercept-timing";
import { rng } from "./rng";

export type Intercept = { id: string; startedAt: number; duration: number };

type Props = {
  asteroids: Asteroid[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  intercept: Intercept | null;
  reducedMotion: boolean;
  /** 타임랩스가 가리키는 UTC 시각(epoch ms). null이면 모든 소행성이 근접 접근 거리에 놓인다. */
  clockMs: number | null;
};

const SWEEP_MS = 6300;
const MONO = "ui-monospace, Menlo, monospace";
const GREEN = "94,234,212";
const RED = "244,114,182";

type Placed = Hittable & { asteroid: Asteroid; heading: [number, number]; trail: number; ld: number };

function offscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d");
  return ctx ? [c, ctx] : null;
}

/** 레이더 뷰의 정적 바탕: 격자, 거리 링, 십자선, 방위 눈금. */
function renderRadarBackground(w: number, h: number, dpr: number, radius: number) {
  const made = offscreen(w * dpr, h * dpr);
  if (!made) return null;
  const [canvas, ctx] = made;
  ctx.scale(dpr, dpr);
  const cx = w / 2;
  const cy = h / 2;

  ctx.fillStyle = "#050c14";
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.1);
  glow.addColorStop(0, "rgba(60,200,190,0.18)");
  glow.addColorStop(1, "rgba(60,200,190,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = `rgba(${GREEN},0.05)`;
  ctx.lineWidth = 1;
  for (let x = cx % 24; x < w; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = cy % 24; y < h; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  ctx.strokeStyle = `rgba(${GREEN},0.28)`;
  for (const ld of RING_LDS) {
    ctx.beginPath();
    ctx.arc(cx, cy, distanceToRadius(ld) * radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.strokeStyle = `rgba(${GREEN},${i % 3 === 0 ? 0.28 : 0.12})`;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.stroke();
  }

  ctx.strokeStyle = `rgba(${GREEN},0.55)`;
  for (let deg = 0; deg < 360; deg += 5) {
    const a = (deg * Math.PI) / 180;
    const len = deg % 30 === 0 ? 10 : deg % 10 === 0 ? 6 : 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.lineTo(cx + Math.cos(a) * (radius + len), cy + Math.sin(a) * (radius + len));
    ctx.stroke();
  }

  ctx.font = `10px ${MONO}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = `rgba(${GREEN},0.75)`;
  for (const ld of RING_LDS) {
    ctx.fillText(`${ld} LD`, cx + distanceToRadius(ld) * radius - 4, cy - 3);
  }
  return canvas;
}

export function RadarCanvas({ asteroids, selectedId, onSelect, intercept, reducedMotion, clockMs }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ asteroids, selectedId, intercept, reducedMotion, clockMs });
  const placedRef = useRef<Placed[]>([]);
  const hoverRef = useRef<string | null>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });
  const bgRef = useRef<{ key: string; canvas: HTMLCanvasElement | null }>({ key: "", canvas: null });
  const frameRef = useRef<number | null>(null);
  const drawRef = useRef<(t: number) => void>(() => {});

  useEffect(() => {
    propsRef.current = { asteroids, selectedId, intercept, reducedMotion, clockMs };
  });

  const draw = useCallback((now: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const { w, h, dpr } = sizeRef.current;
    if (!canvas || !ctx || w === 0) return;
    const { asteroids, selectedId, intercept, reducedMotion, clockMs } = propsRef.current;
    const motion = !reducedMotion;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const radius = Math.min(w / 2, h / 2) * 0.88;
    const view: DiscView = { cx: w / 2, cy: h / 2, radius, tilt: 1 };

    const bgKey = `${w}x${h}@${dpr}`;
    if (bgRef.current.key !== bgKey) {
      bgRef.current = { key: bgKey, canvas: renderRadarBackground(w, h, dpr, radius) };
    }
    if (bgRef.current.canvas) ctx.drawImage(bgRef.current.canvas, 0, 0, w, h);
    else ctx.clearRect(0, 0, w, h);

    // 소행성 배치
    const hiddenAfter = intercept ? (reducedMotion ? REDUCED_HIDE_MS : BEAM_MS) : Infinity;
    const elapsed = intercept ? now - intercept.startedAt : 0;
    const placed: Placed[] = asteroids.map((a) => {
      // 타임랩스 중에는 통과 경로의 위치와 진행 방향을 쓰고, 아니면 근접 접근 거리에 놓는다.
      const flyby = clockMs === null ? null : flybyAt(a, clockMs);
      const az = flyby ? flyby.azimuth : azimuthFor(a.id);
      const ld = flyby ? flyby.ld : a.missLd;
      const base = projectToDisc(distanceToRadius(ld), az, view);
      const hAng = azimuthFor(`${a.id}:heading`);
      const heading: [number, number] = flyby ? flyby.heading : [Math.cos(hAng), Math.sin(hAng)];
      const trail = trailLength(a.velocityKps) * (radius / 300);
      const drift =
        motion && !flyby ? Math.sin(now * 0.0002 * (0.5 + a.velocityKps / 20) + az) * trail * 0.12 : 0;
      return {
        id: a.id,
        asteroid: a,
        x: base.x + heading[0] * drift,
        y: base.y + heading[1] * drift,
        size: Math.min(sizeFor(a.diameterMaxM), 9),
        heading,
        trail,
        ld,
      };
    });
    placedRef.current = placed;
    const visible = placed.filter((p) => !(intercept && p.id === intercept.id && elapsed >= hiddenAfter));

    drawTactical(ctx, view, visible, { now, motion, selectedId, hover: hoverRef.current, w, h, clockMs });
    if (intercept) {
      const target = placed.find((p) => p.id === intercept.id);
      if (target) drawIntercept(ctx, view, target, elapsed, reducedMotion);
    }
  }, []);

  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);

  const requestDraw = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame((t) => {
      frameRef.current = null;
      drawRef.current(t);
    });
  }, []);

  // 크기 추적
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = { w: rect.width, h: rect.height, dpr };
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      requestDraw();
    };
    resize();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [requestDraw]);

  // 애니메이션 루프: 모션 감소 상태에서는 요격 연출 때만 돈다.
  useEffect(() => {
    const animate = !reducedMotion || intercept !== null;
    let raf = 0;
    if (animate) {
      const loop = (t: number) => {
        drawRef.current(t);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    } else {
      requestDraw();
    }
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion, intercept, asteroids, selectedId, requestDraw]);

  // 모션 감소 상태에서는 루프가 돌지 않으므로, 타임랩스 시각이 바뀔 때마다 한 번 다시 그린다.
  useEffect(() => {
    requestDraw();
  }, [clockMs, requestDraw]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const pointerPos = (event: React.PointerEvent | React.MouseEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  return (
    <div
      ref={wrapRef}
      className="relative aspect-square w-full overflow-hidden rounded-2xl ring-1 ring-white/10 shadow-[0_0_40px_-10px_oklch(0.75_0.13_180/0.35)] sm:aspect-[16/11] bg-[#050c14]"
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="소행성 레이더. 지구를 가운데 두고 오늘 지나가는 소행성을 거리에 맞춰 보여줍니다. 소행성은 옆의 목록에서도 선택할 수 있습니다."
        className="absolute inset-0 size-full touch-manipulation"
        onPointerMove={(event) => {
          const { x, y } = pointerPos(event);
          const id = hitTest(placedRef.current, x, y);
          if (id !== hoverRef.current) {
            hoverRef.current = id;
            event.currentTarget.style.cursor = id ? "pointer" : "default";
            requestDraw();
          }
        }}
        onPointerLeave={() => {
          hoverRef.current = null;
          requestDraw();
        }}
        onClick={(event) => {
          const { x, y } = pointerPos(event);
          onSelect(hitTest(placedRef.current, x, y));
        }}
      />
    </div>
  );
}

type TacticalState = {
  now: number;
  motion: boolean;
  selectedId: string | null;
  hover: string | null;
  w: number;
  h: number;
  clockMs: number | null;
};

/** 레이더 뷰의 움직이는 층: 스윕, 지구 와이어프레임, 블립, 라벨, 모서리 표기. */
function drawTactical(
  ctx: CanvasRenderingContext2D,
  view: DiscView,
  visible: Placed[],
  { now, motion, selectedId, hover, w, h, clockMs }: TacticalState,
) {
  const { cx, cy, radius } = view;
  const TAU = Math.PI * 2;
  const sweep = motion ? ((now % SWEEP_MS) / SWEEP_MS) * TAU - Math.PI / 2 : -Math.PI / 2;

  // 스윕 쐐기와 선두선
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, TAU);
  ctx.clip();
  if (typeof ctx.createConicGradient === "function") {
    const g = ctx.createConicGradient(sweep - 0.95, cx, cy);
    g.addColorStop(0, `rgba(${GREEN},0)`);
    g.addColorStop(0.15, `rgba(${GREEN},0.32)`);
    g.addColorStop(0.1501, `rgba(${GREEN},0)`);
    g.addColorStop(1, `rgba(${GREEN},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  }
  ctx.restore();
  ctx.strokeStyle = `rgba(${GREEN},0.9)`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(sweep) * radius, cy + Math.sin(sweep) * radius);
  ctx.stroke();

  // 지구: 와이어프레임 구체
  const earthR = Math.max(10, radius * 0.06);
  ctx.fillStyle = "rgba(10,48,56,0.9)";
  ctx.strokeStyle = `rgba(${GREEN},0.9)`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, earthR, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = `rgba(${GREEN},0.5)`;
  for (const k of [0.4, 0.8]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, earthR * k, earthR, 0, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx, cy, earthR, earthR * k, 0, 0, TAU);
    ctx.stroke();
  }

  // 달: 1 LD 링 위의 고정 각도
  const moon = projectToDisc(distanceToRadius(1), clockMs === null ? moonAzimuth(now, motion) : moonAzimuthAt(clockMs), view);
  ctx.fillStyle = `rgba(${GREEN},0.55)`;
  ctx.beginPath();
  ctx.arc(moon.x, moon.y, 3, 0, TAU);
  ctx.fill();

  // 궤적
  for (const p of visible) {
    const [hx, hy] = p.heading;
    const color = p.asteroid.hazardous ? RED : GREEN;
    ctx.strokeStyle = `rgba(${color},0.4)`;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(p.x - hx * p.trail, p.y - hy * p.trail);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 블립과 라벨
  ctx.font = `10px ${MONO}`;
  for (const p of visible) {
    const a = p.asteroid;
    const color = a.hazardous ? RED : GREEN;
    const bearing = Math.atan2(p.y - cy, p.x - cx);
    const since = (((sweep - bearing) % TAU) + TAU) % TAU;
    const glow = motion ? Math.max(0.45, 1 - since / TAU) : 1;

    const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 3);
    halo.addColorStop(0, `rgba(${color},${0.55 * glow})`);
    halo.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * 3, 0, TAU);
    ctx.fill();
    ctx.fillStyle = `rgba(${color},${0.55 + 0.45 * glow})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(3.5, p.size * 0.6), 0, TAU);
    ctx.fill();

    const dx = cx - p.x;
    const dy = cy - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const off = p.size + 8;
    const lx = p.x + ux * off;
    const ly = p.y + uy * off;
    ctx.textAlign = ux > 0.35 ? "left" : ux < -0.35 ? "right" : "center";
    ctx.textBaseline = uy > 0.35 ? "top" : uy < -0.35 ? "bottom" : "middle";
    ctx.shadowColor = "rgba(2,10,16,0.95)";
    ctx.shadowBlur = 4;
    ctx.fillStyle = `rgba(${color},0.95)`;
    ctx.fillText(a.name, lx, ly);
    ctx.fillStyle = `rgba(${color},0.7)`;
    ctx.fillText(`${p.ld.toFixed(1)}LD ${a.velocityKps.toFixed(1)}km/s`, lx, ly + (uy < -0.35 ? -12 : 12));
    ctx.shadowBlur = 0;
  }

  // 락온 브래킷
  for (const id of new Set([selectedId, hover])) {
    const p = visible.find((v) => v.id === id);
    if (!p) continue;
    const r = p.size + 8 + (motion ? 1.5 * Math.sin(now * 0.006) : 0);
    const c = 5;
    ctx.strokeStyle = "rgba(225,255,250,0.95)";
    ctx.lineWidth = 1.6;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(p.x + sx * r, p.y + sy * (r - c));
      ctx.lineTo(p.x + sx * r, p.y + sy * r);
      ctx.lineTo(p.x + sx * (r - c), p.y + sy * r);
      ctx.stroke();
    }
  }

  // 모서리 표기
  const bearingDeg = ((((sweep + Math.PI / 2) * 180) / Math.PI) % 360 + 360) % 360;
  const pad = 14;
  ctx.textBaseline = "top";
  ctx.shadowBlur = 0;
  ctx.fillStyle = `rgba(${GREEN},0.55)`;
  ctx.textAlign = "left";
  ctx.fillText("AZIMUTH", pad, pad);
  ctx.fillText("RANGE", pad, h - pad - 28);
  ctx.textAlign = "right";
  ctx.fillText("SCALE", w - pad, pad);
  ctx.fillText("SWEEP", w - pad, h - pad - 28);
  ctx.fillStyle = `rgba(${GREEN},0.95)`;
  ctx.font = `bold 14px ${MONO}`;
  ctx.textAlign = "left";
  ctx.fillText(`${bearingDeg.toFixed(1)}°`, pad, pad + 14);
  ctx.fillText("200 LD", pad, h - pad - 14);
  ctx.textAlign = "right";
  ctx.fillText("LOG 1–200 LD", w - pad, pad + 14);
  ctx.fillText("9.5 RPM", w - pad, h - pad - 14);
  ctx.textAlign = "left";
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, stops: [number, string][]) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawIntercept(
  ctx: CanvasRenderingContext2D,
  view: DiscView,
  target: Placed,
  elapsed: number,
  reduced: boolean,
) {
  if (elapsed < 0) return;
  if (reduced) {
    if (elapsed < 400) {
      ctx.strokeStyle = `rgba(255,255,255,${1 - elapsed / 400})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(target.x, target.y, target.size + 6 + elapsed / 40, 0, Math.PI * 2);
      ctx.stroke();
    }
    return;
  }

  const { cx, cy } = view;
  const dx = target.x - cx;
  const dy = target.y - cy;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const since = elapsed - BEAM_MS;

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";

  // 1) 지구에서 에너지 충전, 대상에는 조준 링이 조여든다
  if (elapsed < BEAM_MS) {
    const charge = Math.min(1, elapsed / CHARGE_MS);
    const pulse = 1 + (0.1 + 0.25 * charge) * Math.sin(elapsed * (0.02 + 0.04 * charge));
    const cr = rng(Math.floor(elapsed / 60) + 5);
    ctx.strokeStyle = `rgba(160,230,255,${0.8 * charge})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const a = cr() * Math.PI * 2;
      const d = (14 + cr() * 50) * (1.2 - 0.6 * charge);
      const px = cx + Math.cos(a) * d;
      const py = cy + Math.sin(a) * d * view.tilt;
      ctx.moveTo(px, py);
      ctx.lineTo(cx + Math.cos(a) * d * 0.6, cy + Math.sin(a) * d * 0.6 * view.tilt);
    }
    ctx.stroke();
    glow(ctx, cx, cy, (8 + 34 * charge * charge) * pulse, [
      [0, `rgba(255,255,255,${0.9 * charge})`],
      [0.35, `rgba(120,220,255,${0.6 * charge})`],
      [1, "rgba(150,90,255,0)"],
    ]);
    const lock = 1 - Math.min(1, elapsed / HIT_MS);
    const lr = target.size + 8 + 34 * lock * lock;
    ctx.strokeStyle = `rgba(255,90,150,${0.5 + 0.5 * (1 - lock)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(target.x, target.y, lr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + elapsed * 0.012;
      ctx.moveTo(target.x + Math.cos(a) * (lr - 5), target.y + Math.sin(a) * (lr - 5));
      ctx.lineTo(target.x + Math.cos(a) * (lr + 6), target.y + Math.sin(a) * (lr + 6));
    }
    ctx.stroke();
  }

  // 2) 빔: 다층 글로우, 나선 가닥, 선두 불덩이
  const travel = elapsed - CHARGE_MS;
  if (travel > 0) {
    const t = Math.min(1, travel / (HIT_MS - CHARGE_MS));
    const reach = t * t * (3 - 2 * t);
    const fade = since < 0 ? 1 : Math.max(0, 1 - since / 380);
    const ex = cx + dx * reach;
    const ey = cy + dy * reach;
    if (fade > 0) {
      const flicker = 0.85 + 0.15 * Math.sin(elapsed * 0.9);
      const heat = elapsed < HIT_MS ? 0 : Math.min(1, (elapsed - HIT_MS) / (BEAM_MS - HIT_MS));
      const grad = ctx.createLinearGradient(cx, cy, ex, ey);
      grad.addColorStop(0, "rgb(80,170,255)");
      grad.addColorStop(0.6, "rgb(170,120,255)");
      grad.addColorStop(1, "rgb(255,230,255)");
      ctx.strokeStyle = grad;
      for (const [w, a] of [[26, 0.1], [14, 0.22], [6, 0.6]] as const) {
        ctx.globalAlpha = a * fade * flicker;
        ctx.lineWidth = w * (0.6 + 0.4 * fade) * (1 + 0.5 * heat);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
      ctx.globalAlpha = fade;
      ctx.strokeStyle = "rgb(255,255,255)";
      ctx.lineWidth = 2.4 * flicker;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      const L = len * reach;
      const steps = Math.max(8, Math.floor(L / 5));
      for (const [phase, color] of [[0, "rgb(255,90,200)"], [Math.PI, "rgb(90,255,230)"]] as const) {
        ctx.globalAlpha = 0.85 * fade;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          const taper = Math.min(1, f * 6) * Math.min(1, (1 - f) * 6 + 0.25);
          const off = Math.sin(f * L * 0.22 - elapsed * 0.03 + phase) * 8 * taper;
          const px = cx + ux * L * f + nx * off;
          const py = cy + uy * L * f + ny * off;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }

      const sr = rng(Math.floor(elapsed / 45) + 11);
      ctx.globalAlpha = fade;
      ctx.strokeStyle = "rgb(255,245,200)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < 9; i++) {
        const f = sr() * reach;
        const side = (sr() - 0.5) * 2;
        const sx = cx + dx * f + nx * side * 10;
        const sy = cy + dy * f + ny * side * 10;
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + nx * side * (4 + sr() * 9), sy + ny * side * (4 + sr() * 9));
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      glow(ctx, ex, ey, 18 + 6 * flicker + 22 * heat, [
        [0, `rgba(255,255,255,${fade})`],
        [0.4, `rgba(255,170,240,${0.6 * fade})`],
        [1, "rgba(140,100,255,0)"],
      ]);
    }
  }

  // 2.5) 빔이 닿은 뒤 소행성이 달아오르다 폭발 직전까지
  if (elapsed >= HIT_MS && since < 0) {
    const heat = (elapsed - HIT_MS) / (BEAM_MS - HIT_MS);
    glow(ctx, target.x, target.y, target.size * (1.6 + 2.2 * heat), [
      [0, `rgba(255,255,230,${0.5 + 0.5 * heat})`],
      [0.5, `rgba(255,140,60,${0.55 * heat + 0.2})`],
      [1, "rgba(255,60,40,0)"],
    ]);
    const hr = rng(Math.floor(elapsed / 50) + 29);
    ctx.strokeStyle = "rgba(255,200,120,0.9)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < 4 + Math.floor(8 * heat); i++) {
      const a = hr() * Math.PI * 2;
      const r0 = target.size * 0.8;
      const r1 = r0 + 6 + hr() * 16 * (0.5 + heat);
      ctx.moveTo(target.x + Math.cos(a) * r0, target.y + Math.sin(a) * r0 * view.tilt);
      ctx.lineTo(target.x + Math.cos(a) * r1, target.y + Math.sin(a) * r1 * view.tilt);
    }
    ctx.stroke();
  }

  // 3) 충돌: 섬광, 불덩이, 충격파, 방사 스파크, 파편
  if (since >= 0) {
    const asteroidSize = target.size;
    const flash = Math.max(0, 1 - since / 140);
    if (flash > 0) {
      glow(ctx, target.x, target.y, asteroidSize * 16, [
        [0, `rgba(255,255,255,${0.8 * flash})`],
        [1, "rgba(255,255,255,0)"],
      ]);
    }
    const fireT = Math.min(1, since / 420);
    if (fireT < 1) {
      const f = 1 - fireT;
      glow(ctx, target.x, target.y, asteroidSize * (2.5 + 7 * fireT), [
        [0, `rgba(255,255,255,${f})`],
        [0.3, `rgba(255,220,120,${0.85 * f})`],
        [0.65, `rgba(255,100,60,${0.5 * f})`],
        [1, "rgba(200,40,160,0)"],
      ]);
    }

    for (const [delay, maxR, color] of [[0, 110, "255,240,200"], [90, 150, "120,220,255"]] as const) {
      const s = (since - delay) / 650;
      if (s < 0 || s >= 1) continue;
      const e = 1 - (1 - s) * (1 - s);
      ctx.strokeStyle = `rgba(${color},${0.9 * (1 - s)})`;
      ctx.lineWidth = 1 + 5 * (1 - s);
      ctx.beginPath();
      ctx.ellipse(target.x, target.y, maxR * e, maxR * e * view.tilt, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const rays = rng(Math.round(azimuthFor(target.id) * 1000) + 3);
    const rayT = since / 450;
    if (rayT < 1) {
      ctx.strokeStyle = `rgba(255,240,190,${1 - rayT})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = rays() * Math.PI * 2;
        const reachR = 30 + rays() * 70;
        const r0 = reachR * 0.25 * rayT;
        const r1 = reachR * Math.min(1, rayT * 1.8);
        ctx.moveTo(target.x + Math.cos(a) * r0, target.y + Math.sin(a) * r0 * view.tilt);
        ctx.lineTo(target.x + Math.cos(a) * r1, target.y + Math.sin(a) * r1 * view.tilt);
      }
      ctx.stroke();
    }

    const r = rng(Math.round(azimuthFor(target.id) * 1000));
    const life = Math.max(0, 1 - since / DEBRIS_MS);
    const sec = since / 1000;
    for (let i = 0; i < 30; i++) {
      const ang = r() * Math.PI * 2;
      const speed = 40 + r() * 130;
      const hue = r();
      const size = 1.5 + r() * 3;
      const spin = r() * 6;
      const drag = 1 - Math.exp(-sec * 2.2);
      const dist = speed * drag * 0.45;
      const px = target.x + Math.cos(ang) * dist;
      const py = target.y + Math.sin(ang) * dist * view.tilt * 1.4;
      const tailD = Math.max(0, dist - speed * 0.12);
      const tx = target.x + Math.cos(ang) * tailD;
      const ty = target.y + Math.sin(ang) * tailD * view.tilt * 1.4;
      const [cr, cg, cb] = hue < 0.5 ? [255, 190, 90] : hue < 0.8 ? [255, 110, 170] : [120, 220, 255];
      ctx.strokeStyle = `rgba(${cr},${cg},${cb},${0.6 * life})`;
      ctx.lineWidth = size * 0.7;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.fillStyle = `rgba(${cr},${cg},${cb},${life})`;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(spin + since * 0.008);
      ctx.fillRect(-size, -size / 2, size * 2, size);
      ctx.restore();
    }
  }

  ctx.restore();
}
