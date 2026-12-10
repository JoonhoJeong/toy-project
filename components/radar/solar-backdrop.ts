import { BACKDROP_BODIES, type Backdrop } from "@/lib/bodies";

const TAU = Math.PI * 2;

function drawSun(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, b: Backdrop) {
  const corona = ctx.createRadialGradient(x, y, r * 0.8, x, y, r * 3.4);
  corona.addColorStop(0, "rgba(255,214,130,0.55)");
  corona.addColorStop(1, "rgba(255,190,100,0)");
  ctx.fillStyle = corona;
  ctx.beginPath();
  ctx.arc(x, y, r * 3.4, 0, TAU);
  ctx.fill();

  const body = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  body.addColorStop(0, b.light);
  body.addColorStop(0.6, "#ffc04a");
  body.addColorStop(1, b.dark);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function drawPlanet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  b: Backdrop,
  sun: { x: number; y: number },
) {
  // 빛은 태양 쪽에서 온다.
  const dx = sun.x - x;
  const dy = sun.y - y;
  const len = Math.hypot(dx, dy) || 1;
  const hx = x + (dx / len) * r * 0.45;
  const hy = y + (dy / len) * r * 0.45;

  const ringRx = r * 2.1;
  const ringRy = r * 0.55;
  const ringRot = -0.3;
  const drawRing = (from: number, to: number) => {
    ctx.strokeStyle = "rgba(226,208,160,0.6)";
    ctx.lineWidth = Math.max(1.2, r * 0.3);
    ctx.beginPath();
    ctx.ellipse(x, y, ringRx, ringRy, ringRot, from, to);
    ctx.stroke();
  };
  if (b.ring) drawRing(Math.PI, TAU);

  const g = ctx.createRadialGradient(hx, hy, r * 0.1, x, y, r * 1.1);
  g.addColorStop(0, b.light);
  g.addColorStop(1, b.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();

  if (b.bands) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.clip();
    ctx.strokeStyle = "rgba(120,78,52,0.35)";
    ctx.lineWidth = Math.max(1, r * 0.16);
    for (const k of [-0.5, -0.1, 0.3, 0.65]) {
      ctx.beginPath();
      ctx.moveTo(x - r, y + r * k);
      ctx.lineTo(x + r, y + r * k);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (b.ring) drawRing(0, Math.PI);
}

/** 우주 뷰 배경에 해와 행성을 그린다. 크기와 위치는 연출이며 거리 척도가 아니다. */
export function drawSolarBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const m = Math.min(w, h);
  const sunBody = BACKDROP_BODIES.find((b) => b.star);
  const sun = sunBody ? { x: sunBody.x * w, y: sunBody.y * h } : { x: 0, y: 0 };

  ctx.save();
  ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  for (const b of BACKDROP_BODIES) {
    const x = b.x * w;
    const y = b.y * h;
    const r = Math.max(b.minPx, b.size * m);
    if (b.star) drawSun(ctx, x, y, r, b);
    else drawPlanet(ctx, x, y, r, b, sun);

    // 라벨은 원판에서 먼 쪽(위쪽 띠는 아래, 아래쪽 띠는 위)에 둔다.
    const above = b.y > 0.5;
    const reach = r * (b.ring ? 1.4 : 1) + 6;
    ctx.textBaseline = above ? "bottom" : "top";
    ctx.fillStyle = "rgba(200,215,245,0.6)";
    ctx.fillText(b.name, x, above ? y - reach : y + reach);
  }

  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = "rgba(170,190,230,0.5)";
  ctx.fillText("해와 행성은 배경 연출입니다(거리와 크기 척도 아님)", 12, h - 8);
  ctx.restore();
}
