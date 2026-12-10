// 3D 뷰의 요격 연출. 2D 연출(radar-canvas의 drawIntercept)과 같은 단계, 색, 시간을 쓰되
// 위치는 모두 3D 공간에서 계산하고 매 프레임 카메라로 투영해 겹침 캔버스에 그린다.
// 그래서 카메라를 돌려도 빔과 파편이 제자리에 남는다.
import { azimuthFor } from "@/lib/radar";
import type { Vec3 } from "@/lib/space3d";

import { BEAM_MS, CHARGE_MS, DEBRIS_MS, HIT_MS } from "./intercept-timing";
import { rng } from "./rng";

/** 화면 좌표와 그 지점에서 월드 길이 1이 몇 px인지. 카메라 뒤면 null. */
export type Projected = { x: number; y: number; scale: number } | null;
export type Projector = (v: Vec3) => Projected;

export type Intercept3dTarget = {
  id: string;
  position: Vec3;
  /** 소행성 반지름(월드 단위). */
  size: number;
};

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** 시드 난수로 고른 구면 위의 단위 벡터. */
function randomDir(next: () => number): Vec3 {
  const z = next() * 2 - 1;
  const a = next() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(a), z, r * Math.sin(a)];
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, stops: [number, string][]) {
  if (!(r > 0)) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function segment(ctx: CanvasRenderingContext2D, project: Projector, a: Vec3, b: Vec3) {
  const pa = project(a);
  const pb = project(b);
  if (!pa || !pb) return;
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
}

/**
 * @param unit 2D 연출의 1px에 해당하는 월드 길이. 2D 값을 그대로 옮겨 쓰기 위한 환산값이다.
 */
export function drawIntercept3d(
  ctx: CanvasRenderingContext2D,
  project: Projector,
  target: Intercept3dTarget,
  elapsed: number,
  reduced: boolean,
  unit: number,
) {
  if (elapsed < 0) return;
  const T = target.position;
  const pt = project(T);
  const pe = project([0, 0, 0]);
  /** 2D 연출의 px 값을 그 지점의 원근에 맞춘 화면 px로 바꾼다. */
  const px = (v: number, at: Projected) => (at ? v * unit * at.scale : 0);
  const sizePx = pt ? target.size * pt.scale : 0;

  if (reduced) {
    if (pt && elapsed < 400) {
      ctx.strokeStyle = `rgba(255,255,255,${1 - elapsed / 400})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, sizePx + 6 + elapsed / 40, 0, Math.PI * 2);
      ctx.stroke();
    }
    return;
  }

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
      const dir = randomDir(cr);
      const d = (14 + cr() * 50) * (1.2 - 0.6 * charge) * unit;
      segment(ctx, project, add([0, 0, 0], dir, d), add([0, 0, 0], dir, d * 0.6));
    }
    ctx.stroke();
    if (pe) {
      glow(ctx, pe.x, pe.y, px((8 + 34 * charge * charge) * pulse, pe), [
        [0, `rgba(255,255,255,${0.9 * charge})`],
        [0.35, `rgba(120,220,255,${0.6 * charge})`],
        [1, "rgba(150,90,255,0)"],
      ]);
    }
    if (pt) {
      const lock = 1 - Math.min(1, elapsed / HIT_MS);
      const lr = sizePx + px(8 + 34 * lock * lock, pt);
      ctx.strokeStyle = `rgba(255,90,150,${0.5 + 0.5 * (1 - lock)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, lr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + elapsed * 0.012;
        ctx.moveTo(pt.x + Math.cos(a) * (lr - 5), pt.y + Math.sin(a) * (lr - 5));
        ctx.lineTo(pt.x + Math.cos(a) * (lr + 6), pt.y + Math.sin(a) * (lr + 6));
      }
      ctx.stroke();
    }
  }

  // 2) 빔: 다층 글로우, 나선 가닥, 선두 불덩이. 빔은 지구에서 대상까지의 3D 선분을 투영한다.
  const travel = elapsed - CHARGE_MS;
  if (travel > 0 && pe) {
    const t = Math.min(1, travel / (HIT_MS - CHARGE_MS));
    const reach = t * t * (3 - 2 * t);
    const fade = since < 0 ? 1 : Math.max(0, 1 - since / 380);
    const pend = project(add([0, 0, 0], T, reach));
    if (fade > 0 && pend) {
      const { x: cx, y: cy } = pe;
      const { x: ex, y: ey } = pend;
      const dx = ex - cx;
      const dy = ey - cy;
      const L = Math.hypot(dx, dy) || 1;
      const ux = dx / L;
      const uy = dy / L;
      const nx = -uy;
      const ny = ux;
      const k = (px(1, pe) + px(1, pend)) / 2;
      const flicker = 0.85 + 0.15 * Math.sin(elapsed * 0.9);
      const heat = elapsed < HIT_MS ? 0 : Math.min(1, (elapsed - HIT_MS) / (BEAM_MS - HIT_MS));
      const grad = ctx.createLinearGradient(cx, cy, ex, ey);
      grad.addColorStop(0, "rgb(80,170,255)");
      grad.addColorStop(0.6, "rgb(170,120,255)");
      grad.addColorStop(1, "rgb(255,230,255)");
      ctx.strokeStyle = grad;
      for (const [w, a] of [[26, 0.1], [14, 0.22], [6, 0.6]] as const) {
        ctx.globalAlpha = a * fade * flicker;
        ctx.lineWidth = w * k * (0.6 + 0.4 * fade) * (1 + 0.5 * heat);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
      ctx.globalAlpha = fade;
      ctx.strokeStyle = "rgb(255,255,255)";
      ctx.lineWidth = Math.max(1, 2.4 * k) * flicker;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      const steps = Math.max(8, Math.floor(L / 5));
      for (const [phase, color] of [[0, "rgb(255,90,200)"], [Math.PI, "rgb(90,255,230)"]] as const) {
        ctx.globalAlpha = 0.85 * fade;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          const taper = Math.min(1, f * 6) * Math.min(1, (1 - f) * 6 + 0.25);
          const off = Math.sin((f * L * 0.22) / Math.max(k, 0.3) - elapsed * 0.03 + phase) * 8 * k * taper;
          const x = cx + ux * L * f + nx * off;
          const y = cy + uy * L * f + ny * off;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      const sr = rng(Math.floor(elapsed / 45) + 11);
      ctx.globalAlpha = fade;
      ctx.strokeStyle = "rgb(255,245,200)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < 9; i++) {
        const f = sr();
        const side = (sr() - 0.5) * 2;
        const sx = cx + dx * f + nx * side * 10 * k;
        const sy = cy + dy * f + ny * side * 10 * k;
        ctx.moveTo(sx, sy);
        const len = (4 + sr() * 9) * k;
        ctx.lineTo(sx + nx * side * len, sy + ny * side * len);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      glow(ctx, ex, ey, px(18 + 6 * flicker + 22 * heat, pend), [
        [0, `rgba(255,255,255,${fade})`],
        [0.4, `rgba(255,170,240,${0.6 * fade})`],
        [1, "rgba(140,100,255,0)"],
      ]);
    }
  }

  // 2.5) 빔이 닿은 뒤 소행성이 달아오르다 폭발 직전까지
  if (pt && elapsed >= HIT_MS && since < 0) {
    const heat = (elapsed - HIT_MS) / (BEAM_MS - HIT_MS);
    glow(ctx, pt.x, pt.y, sizePx * (1.6 + 2.2 * heat), [
      [0, `rgba(255,255,230,${0.5 + 0.5 * heat})`],
      [0.5, `rgba(255,140,60,${0.55 * heat + 0.2})`],
      [1, "rgba(255,60,40,0)"],
    ]);
    const hr = rng(Math.floor(elapsed / 50) + 29);
    ctx.strokeStyle = "rgba(255,200,120,0.9)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < 4 + Math.floor(8 * heat); i++) {
      const dir = randomDir(hr);
      const r0 = target.size * 0.8;
      const r1 = r0 + (6 + hr() * 16 * (0.5 + heat)) * unit;
      segment(ctx, project, add(T, dir, r0), add(T, dir, r1));
    }
    ctx.stroke();
  }

  // 3) 충돌: 섬광, 불덩이, 충격파, 방사 스파크, 파편. 충격파는 지구 주변 평면과 나란한 고리다.
  if (pt && since >= 0) {
    const flash = Math.max(0, 1 - since / 140);
    if (flash > 0) {
      glow(ctx, pt.x, pt.y, sizePx * 16, [
        [0, `rgba(255,255,255,${0.8 * flash})`],
        [1, "rgba(255,255,255,0)"],
      ]);
    }
    const fireT = Math.min(1, since / 420);
    if (fireT < 1) {
      const f = 1 - fireT;
      glow(ctx, pt.x, pt.y, sizePx * (2.5 + 7 * fireT), [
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
      const radius = maxR * e * unit;
      ctx.strokeStyle = `rgba(${color},${0.9 * (1 - s)})`;
      ctx.lineWidth = 1 + 5 * (1 - s);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const p = project([T[0] + Math.cos(a) * radius, T[1], T[2] + Math.sin(a) * radius]);
        if (!p) {
          started = false;
          continue;
        }
        if (started) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
        started = true;
      }
      ctx.stroke();
    }

    const rays = rng(Math.round(azimuthFor(target.id) * 1000) + 3);
    const rayT = since / 450;
    if (rayT < 1) {
      ctx.strokeStyle = `rgba(255,240,190,${1 - rayT})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const dir = randomDir(rays);
        const reachR = (30 + rays() * 70) * unit;
        segment(ctx, project, add(T, dir, reachR * 0.25 * rayT), add(T, dir, reachR * Math.min(1, rayT * 1.8)));
      }
      ctx.stroke();
    }

    const r = rng(Math.round(azimuthFor(target.id) * 1000));
    const life = Math.max(0, 1 - since / DEBRIS_MS);
    const sec = since / 1000;
    for (let i = 0; i < 30; i++) {
      const dir = randomDir(r);
      const speed = 40 + r() * 130;
      const hue = r();
      const size = 1.5 + r() * 3;
      const spin = r() * 6;
      const drag = 1 - Math.exp(-sec * 2.2);
      const dist = speed * drag * 0.45 * unit;
      const tailD = Math.max(0, dist - speed * 0.12 * unit);
      const p = project(add(T, dir, dist));
      const tail = project(add(T, dir, tailD));
      if (!p || !tail) continue;
      const k = px(1, p);
      const [cr, cg, cb] = hue < 0.5 ? [255, 190, 90] : hue < 0.8 ? [255, 110, 170] : [120, 220, 255];
      ctx.strokeStyle = `rgba(${cr},${cg},${cb},${0.6 * life})`;
      ctx.lineWidth = size * 0.7 * k;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.fillStyle = `rgba(${cr},${cg},${cb},${life})`;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(spin + since * 0.008);
      ctx.fillRect(-size * k, (-size * k) / 2, size * 2 * k, size * k);
      ctx.restore();
    }
  }

  ctx.restore();
}
