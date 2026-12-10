"use client";

// 3D 뷰. three로 장면(별, 지구, 달, 거리 링, 소행성, 배경 천체)을 그리고,
// 라벨, 궤적, 락온, 요격 연출은 3D 좌표를 투영해 위에 겹친 2D 캔버스에 그린다.
// 근거: docs/decisions/radar-rendering.md
import { AlertTriangleIcon, LocateFixedIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { BACKDROP_BODIES, moonAzimuth, moonAzimuthAt } from "@/lib/bodies";
import type { Asteroid } from "@/lib/neo";
import { azimuthFor, distanceToRadius, hitTest, RING_LDS, sizeFor, trailLength, type Hittable } from "@/lib/radar";
import { direction, place3d, type Vec3 } from "@/lib/space3d";

import { drawIntercept3d, type Projected } from "./intercept-3d";
import { BEAM_MS, REDUCED_HIDE_MS } from "./intercept-timing";
import type { Intercept } from "./radar-canvas";
import { rng } from "./rng";

export type CameraState = { position: Vec3; target: Vec3 };

type Props = {
  asteroids: Asteroid[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  intercept: Intercept | null;
  reducedMotion: boolean;
  /** 타임랩스가 가리키는 UTC 시각(epoch ms). null이면 모든 소행성이 근접 접근 거리에 놓인다. */
  clockMs: number | null;
  /** 3D 뷰를 떠났다 돌아와도 시점을 이어 가도록 부모가 보관하는 카메라 상태. */
  camera: { current: CameraState | null };
  /** 3D 뷰를 쓸 수 없을 때 다른 뷰로 돌아간다. */
  onExit: () => void;
};

/** 정규화 반지름 1(200 LD)의 월드 길이. */
const R = 10;
/** 2D 연출의 1px에 해당하는 월드 길이(2D 원판 반지름 약 300px 기준). */
const UNIT = R / 300;
const EARTH_R = 0.075 * R;
const MOON_R = 0.22;
const FOV = 45;
const START_ELEVATION = (30 * Math.PI) / 180;
const SKY = 600;
const SUN_DIR = new THREE.Vector3(-0.75, 0.35, -0.55).normalize();
const DRAG_PX = 6;
const MONO = "ui-monospace, Menlo, monospace";
const SANS = "ui-sans-serif, system-ui, sans-serif";

/** 어느 각도에서 보든 200 LD 링 전체가 화면에 들어오는 카메라 거리(축소 한계). */
function fitDistance(aspect: number) {
  const vHalf = THREE.MathUtils.degToRad(FOV / 2);
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  return (R * 1.08) / Math.sin(Math.min(vHalf, hHalf));
}

function cameraAt(distance: number): CameraState {
  return {
    position: [0, distance * Math.sin(START_ELEVATION), distance * Math.cos(START_ELEVATION)],
    target: [0, 0, 0],
  };
}

/** 3D 뷰의 처음 시점: 우주 뷰처럼 비스듬히(약 30°) 내려다보고, 200 LD 링이 화면에 꽉 차는 거리. */
function startCamera(aspect: number): CameraState {
  const probe = new THREE.PerspectiveCamera(FOV, aspect, 0.05, SKY);
  const ring = Array.from({ length: 64 }, (_, i) => {
    const a = (i / 64) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R);
  });
  const p = new THREE.Vector3();
  const fits = (distance: number) => {
    probe.position.set(...cameraAt(distance).position);
    probe.lookAt(0, 0, 0);
    probe.updateMatrixWorld();
    return ring.every((v) => {
      p.copy(v).project(probe);
      return Math.abs(p.x) < 0.94 && Math.abs(p.y) < 0.94 && p.z < 1;
    });
  };
  let lo = R;
  let hi = fitDistance(aspect);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return cameraAt(hi);
}

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

function canvasTexture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (ctx) paint(ctx);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function glowTexture(stops: [number, string][]) {
  return canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [o, c] of stops) g.addColorStop(o, c);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

function glowSprite(texture: THREE.Texture, size: number, opacity = 1) {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  sprite.scale.set(size, size, 1);
  return sprite;
}

/** 지구 표면(바다, 대륙, 구름)과 밤 쪽 도시 불빛. 우주 뷰의 절차적 지구와 같은 색을 쓴다. */
function earthTextures() {
  const W = 1024;
  const H = 512;
  const r = rng(42);
  const blobs = Array.from({ length: 16 }, (_, i) => ({
    x: r() * W,
    y: H * (0.18 + r() * 0.64),
    base: H * (0.06 + r() * 0.09),
    radii: Array.from({ length: 13 }, () => 0.6 + r() * 0.7),
    color: i % 3 === 0 ? "#b49a5a" : "#3d8a4a",
  }));
  const map = canvasTexture(W, H, (ctx) => {
    const ocean = ctx.createLinearGradient(0, 0, 0, H);
    ocean.addColorStop(0, "#1a4f9a");
    ocean.addColorStop(0.5, "#1f66c0");
    ocean.addColorStop(1, "#1a4f9a");
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, W, H);
    for (const b of blobs) {
      for (const shift of [-W, 0, W]) {
        ctx.beginPath();
        b.radii.forEach((k, i) => {
          const a = (i / 12) * Math.PI * 2;
          ctx.lineTo(b.x + shift + Math.cos(a) * b.base * k * 1.6, b.y + Math.sin(a) * b.base * k);
        });
        ctx.closePath();
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.92;
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#e8f0f6";
    ctx.fillRect(0, 0, W, H * 0.05);
    ctx.fillRect(0, H * 0.95, W, H * 0.05);
    const cloud = rng(7);
    for (let i = 0; i < 40; i++) {
      const cx = cloud() * W;
      const cy = cloud() * H;
      const cr = H * (0.03 + cloud() * 0.07);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr);
      g.addColorStop(0, "rgba(255,255,255,0.55)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(cx - cr, cy - cr, cr * 2, cr * 2);
    }
  });
  const lights = canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    const l = rng(99);
    for (const b of blobs) {
      if (b.color !== "#3d8a4a") continue;
      for (let i = 0; i < 30; i++) {
        const a = l() * Math.PI * 2;
        const d = Math.sqrt(l()) * b.base;
        ctx.fillStyle = `rgba(255,205,120,${0.5 + l() * 0.5})`;
        ctx.fillRect(b.x + Math.cos(a) * d * 1.4, b.y + Math.sin(a) * d * 0.8, 2, 2);
      }
    }
  });
  return { map, lights };
}

/** 불규칙한 암석. 같은 id는 같은 모양이다. */
function rockGeometry(id: string) {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const pos = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // 같은 꼭짓점을 공유하는 면이 벌어지지 않도록 위치로 시드를 정한다.
    const key = `${id}:${Math.round(v.x * 100)},${Math.round(v.y * 100)},${Math.round(v.z * 100)}`;
    v.multiplyScalar(0.72 + 0.5 * (azimuthFor(key) / (Math.PI * 2)));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

type Rock = { mesh: THREE.Mesh; spin: THREE.Vector3 };

type Frame = Hittable & { asteroid: Asteroid; world: Vec3; heading: Vec3; ld: number; sizeWorld: number };

function disposeScene(scene: THREE.Scene) {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of materials) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
      m.dispose();
    }
  });
}

export default function SpaceView3d(props: Props) {
  const { camera, onExit } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  const resetRef = useRef<() => void>(() => {});
  const [failed, setFailed] = useState(() => !webglAvailable());

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    const wrap = wrapRef.current;
    const overlay = overlayRef.current;
    if (failed || !wrap || !overlay) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- WebGL 컨텍스트를 만들지 못하면 안내로 바꾼다.
      setFailed(true);
      return;
    }
    const octx = overlay.getContext("2d");
    renderer.setClearColor("#060916");
    renderer.domElement.className = "absolute inset-0 size-full";
    renderer.domElement.setAttribute("role", "img");
    renderer.domElement.setAttribute(
      "aria-label",
      "소행성 3D 뷰. 드래그로 돌리고 휠이나 핀치로 확대합니다. 소행성은 옆의 목록에서도 선택할 수 있습니다.",
    );
    wrap.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(FOV, 1, 0.05, SKY * 3);
    const controls = new OrbitControls(cam, renderer.domElement);
    controls.enablePan = false;
    controls.minPolarAngle = 0.02;
    controls.maxPolarAngle = Math.PI - 0.02;
    controls.minDistance = EARTH_R * 3;
    controls.rotateSpeed = 0.7;

    const box = wrap.getBoundingClientRect();
    let aspect = box.width / Math.max(1, box.height) || 1;
    const saved = camera.current;
    const initial = saved ?? startCamera(aspect);
    cam.position.set(...initial.position);
    controls.target.set(...initial.target);
    controls.update();
    resetRef.current = () => {
      const s = startCamera(aspect);
      cam.position.set(...s.position);
      controls.target.set(...s.target);
      controls.update();
    };
    const remember = () => {
      camera.current = { position: cam.position.toArray() as Vec3, target: controls.target.toArray() as Vec3 };
    };
    controls.addEventListener("change", remember);

    // 조명: 해 쪽에서 비춘다.
    const sun = new THREE.DirectionalLight("#fff4e0", 3);
    sun.position.copy(SUN_DIR).multiplyScalar(50);
    scene.add(sun, new THREE.AmbientLight("#8090c0", 0.35));

    // 별: 일부는 반짝인다(모션 감소 시 멈춤).
    const starGroups = [0, 1, 2].map((g) => {
      const r = rng(7 + g);
      const count = g === 0 ? 1400 : 260;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const z = r() * 2 - 1;
        const a = r() * Math.PI * 2;
        const s = Math.sqrt(1 - z * z);
        positions.set([s * Math.cos(a) * SKY, z * SKY, s * Math.sin(a) * SKY], i * 3);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const points = new THREE.Points(
        geometry,
        new THREE.PointsMaterial({ color: "#ebf0ff", size: g === 0 ? 1.4 : 2, sizeAttenuation: false, transparent: true, opacity: 0.8 }),
      );
      scene.add(points);
      return points;
    });

    // 은하수와 성운: 먼 하늘의 은은한 빛
    const nebulae: [Vec3, number, string][] = [
      [[0.6, 0.4, -0.7], 520, "rgba(140,100,240,0.35)"],
      [[-0.5, -0.3, 0.8], 480, "rgba(40,200,190,0.28)"],
      [[0.2, -0.6, 0.7], 400, "rgba(220,80,190,0.22)"],
      [[-0.8, 0.1, -0.2], 600, "rgba(170,160,235,0.22)"],
    ];
    for (const [dir, size, color] of nebulae) {
      const sprite = glowSprite(glowTexture([[0, color], [1, "rgba(0,0,0,0)"]]), size);
      sprite.position.set(...dir).normalize().multiplyScalar(SKY * 0.95);
      scene.add(sprite);
    }

    // 해와 행성: 먼 하늘의 배경 연출(거리와 크기 척도 아님)
    const sunSprite = glowSprite(
      glowTexture([
        [0, "rgba(255,250,230,1)"],
        [0.12, "rgba(255,240,200,0.95)"],
        [0.3, "rgba(255,200,120,0.35)"],
        [1, "rgba(255,160,80,0)"],
      ]),
      110,
    );
    sunSprite.position.copy(SUN_DIR).multiplyScalar(SKY * 0.8);
    scene.add(sunSprite);
    const planets = BACKDROP_BODIES.filter((b) => !b.star).map((b, i, list) => {
      const az = Math.PI * 0.15 + (i / list.length) * Math.PI * 1.7;
      const el = (i % 2 === 0 ? 1 : -1) * (0.08 + 0.05 * i);
      const size = Math.max(2, b.size * 160);
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(size, 24, 16),
        new THREE.MeshStandardMaterial({ color: b.light, emissive: b.dark, emissiveIntensity: 0.25, roughness: 0.9 }),
      );
      mesh.position.set(...direction(az, el)).multiplyScalar(SKY * 0.85);
      if (b.ring) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(size * 1.4, size * 2.2, 48),
          new THREE.MeshBasicMaterial({ color: b.light, side: THREE.DoubleSide, transparent: true, opacity: 0.6 }),
        );
        ring.rotation.x = Math.PI / 2.4;
        mesh.add(ring);
      }
      scene.add(mesh);
      return { name: b.name, mesh, size };
    });

    // 거리 링: 지구 주변 평면의 점선
    for (const ld of RING_LDS) {
      const points = Array.from({ length: 129 }, (_, i) => {
        const a = (i / 128) * Math.PI * 2;
        const r = distanceToRadius(ld) * R;
        return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
      });
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineDashedMaterial({ color: "#a0beff", transparent: true, opacity: 0.4, dashSize: 0.05 * R * distanceToRadius(ld), gapSize: 0.1 * R * distanceToRadius(ld) }),
      );
      line.computeLineDistances();
      scene.add(line);
    }

    // 지구와 대기
    const { map, lights } = earthTextures();
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_R, 64, 32),
      new THREE.MeshStandardMaterial({ map, emissiveMap: lights, emissive: "#ffffff", emissiveIntensity: 0.6, roughness: 0.85 }),
    );
    earth.rotation.z = 0.41;
    scene.add(earth, glowSprite(glowTexture([[0.5, "rgba(110,175,255,0.55)"], [1, "rgba(110,175,255,0)"]]), EARTH_R * 3.4));

    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(MOON_R, 32, 16),
      new THREE.MeshStandardMaterial({ color: "#d8d8de", roughness: 1 }),
    );
    scene.add(moon);

    const rocks = new Map<string, Rock>();
    const rockMaterial = {
      normal: new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(34 / 360, 0.09, 0.5), roughness: 0.95, flatShading: true }),
      hazard: new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(14 / 360, 0.32, 0.5), roughness: 0.95, flatShading: true }),
    };

    let size = { w: 0, h: 0, dpr: 1 };
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = { w: rect.width, h: rect.height, dpr };
      renderer.setPixelRatio(dpr);
      renderer.setSize(rect.width, rect.height, false);
      overlay.width = Math.max(1, Math.round(rect.width * dpr));
      overlay.height = Math.max(1, Math.round(rect.height * dpr));
      cam.aspect = rect.width / Math.max(1, rect.height);
      cam.updateProjectionMatrix();
      aspect = cam.aspect;
      // 최대 거리를 넘는 시점은 controls.update()가 안으로 당긴다.
      controls.maxDistance = fitDistance(aspect);
      controls.update();
    };
    resize();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    ro?.observe(wrap);

    const tmp = new THREE.Vector3();
    const project = (v: Vec3): Projected => {
      tmp.set(...v).applyMatrix4(cam.matrixWorldInverse);
      const depth = -tmp.z;
      if (depth <= cam.near) return null;
      tmp.applyMatrix4(cam.projectionMatrix);
      const scale = size.h / 2 / (Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * depth);
      return { x: ((tmp.x + 1) / 2) * size.w, y: ((1 - tmp.y) / 2) * size.h, scale };
    };

    let frames: Frame[] = [];
    let hover: string | null = null;
    let raf = 0;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const { asteroids, selectedId, intercept, reducedMotion, clockMs } = propsRef.current;
      const motion = !reducedMotion;
      controls.enableDamping = motion;
      controls.update();
      // 투영과 클릭 판정이 이번 프레임의 카메라를 쓰도록 렌더 전에 행렬을 갱신한다.
      cam.updateMatrixWorld();

      starGroups.forEach((s, g) => {
        if (g === 0) return;
        (s.material as THREE.PointsMaterial).opacity = motion ? 0.45 + 0.4 * Math.sin(now * (0.0012 + g * 0.0009) + g * 2) : 0.7;
      });
      if (motion) earth.rotation.y = now * 0.00005;

      const moonAz = clockMs === null ? moonAzimuth(now, motion) : moonAzimuthAt(clockMs);
      moon.position.set(...direction(moonAz, 0)).multiplyScalar(distanceToRadius(1) * R);

      // 소행성 배치
      const elapsed = intercept ? now - intercept.startedAt : 0;
      const hideAfter = intercept ? (reducedMotion ? REDUCED_HIDE_MS : BEAM_MS) : Infinity;
      const ids = new Set(asteroids.map((a) => a.id));
      for (const [id, rock] of rocks) {
        if (ids.has(id)) continue;
        scene.remove(rock.mesh);
        rock.mesh.geometry.dispose();
        rocks.delete(id);
      }
      frames = [];
      for (const a of asteroids) {
        let rock = rocks.get(a.id);
        if (!rock) {
          const r = rng(Math.round(azimuthFor(`${a.id}:spin`) * 1e6));
          rock = {
            mesh: new THREE.Mesh(rockGeometry(a.id), a.hazardous ? rockMaterial.hazard : rockMaterial.normal),
            spin: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(),
          };
          rocks.set(a.id, rock);
          scene.add(rock.mesh);
        }
        const p = place3d(a, clockMs);
        const world: Vec3 = [p.position[0] * R, p.position[1] * R, p.position[2] * R];
        const sizeWorld = sizeFor(a.diameterMaxM) * UNIT;
        rock.mesh.position.set(...world);
        rock.mesh.scale.setScalar(sizeWorld);
        if (motion) rock.mesh.rotateOnAxis(rock.spin, 0.006);
        const hidden = intercept?.id === a.id && elapsed >= hideAfter;
        rock.mesh.visible = !hidden;
        const proj = project(world);
        if (!proj || hidden) continue;
        frames.push({
          id: a.id,
          asteroid: a,
          world,
          heading: p.heading,
          ld: p.ld,
          sizeWorld,
          x: proj.x,
          y: proj.y,
          size: sizeWorld * proj.scale,
        });
      }

      renderer.render(scene, cam);

      if (!octx) return;
      const { w, h, dpr } = size;
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.clearRect(0, 0, w, h);
      const earthP = project([0, 0, 0]);

      // 거리 링 표기, 달과 배경 천체 이름
      octx.font = `11px ${MONO}`;
      octx.textAlign = "right";
      octx.textBaseline = "middle";
      octx.fillStyle = "rgba(190,210,255,0.7)";
      for (const ld of RING_LDS) {
        const p = project([...direction(0.42, 0)].map((v) => v * distanceToRadius(ld) * R) as Vec3);
        if (p) octx.fillText(`${ld} LD`, p.x - 5, p.y + 2);
      }
      octx.font = `10px ${SANS}`;
      octx.textAlign = "center";
      octx.textBaseline = "top";
      octx.fillStyle = "rgba(210,220,240,0.75)";
      const mp = project(moon.position.toArray() as Vec3);
      if (mp) octx.fillText("달", mp.x, mp.y + MOON_R * mp.scale + 3);
      octx.fillStyle = "rgba(210,220,240,0.6)";
      const sp = project(sunSprite.position.toArray() as Vec3);
      if (sp) octx.fillText("태양", sp.x, sp.y + 16);
      for (const pl of planets) {
        const pp = project(pl.mesh.position.toArray() as Vec3);
        if (pp) octx.fillText(pl.name, pp.x, pp.y + pl.size * pp.scale + 4);
      }

      // 높이 기준선과 궤적
      for (const f of frames) {
        const base = project([f.world[0], 0, f.world[2]]);
        if (base) {
          octx.strokeStyle = "rgba(160,190,255,0.25)";
          octx.lineWidth = 1;
          octx.setLineDash([2, 4]);
          octx.beginPath();
          octx.moveTo(f.x, f.y);
          octx.lineTo(base.x, base.y);
          octx.stroke();
          octx.setLineDash([]);
          octx.fillStyle = "rgba(160,190,255,0.35)";
          octx.fillRect(base.x - 1.5, base.y - 1.5, 3, 3);
        }
        const trail = trailLength(f.asteroid.velocityKps) * UNIT;
        const tail = project([f.world[0] - f.heading[0] * trail, f.world[1] - f.heading[1] * trail, f.world[2] - f.heading[2] * trail]);
        const head = project([
          f.world[0] + f.heading[0] * trail * 0.8,
          f.world[1] + f.heading[1] * trail * 0.8,
          f.world[2] + f.heading[2] * trail * 0.8,
        ]);
        const color = f.asteroid.hazardous ? "255,120,110" : "160,200,255";
        if (tail) {
          const g = octx.createLinearGradient(tail.x, tail.y, f.x, f.y);
          g.addColorStop(0, `rgba(${color},0)`);
          g.addColorStop(1, `rgba(${color},0.75)`);
          octx.strokeStyle = g;
          octx.lineWidth = 1.5;
          octx.beginPath();
          octx.moveTo(tail.x, tail.y);
          octx.lineTo(f.x, f.y);
          octx.stroke();
        }
        if (head) {
          octx.strokeStyle = `rgba(${color},0.5)`;
          octx.setLineDash([2, 5]);
          octx.beginPath();
          octx.moveTo(f.x, f.y);
          octx.lineTo(head.x, head.y);
          octx.stroke();
          octx.setLineDash([]);
        }
      }

      // 위험 천체 링과 라벨(먼 쪽부터)
      for (const f of [...frames].sort((a, b) => a.size - b.size)) {
        const a = f.asteroid;
        if (a.hazardous) {
          const pulse = motion ? 0.5 + 0.5 * Math.sin(now * 0.004) : 0.6;
          octx.strokeStyle = `rgba(255,70,60,${0.35 + 0.5 * pulse})`;
          octx.lineWidth = 1.5;
          octx.beginPath();
          octx.arc(f.x, f.y, Math.max(4, f.size) * (1.7 + 0.5 * pulse), 0, Math.PI * 2);
          octx.stroke();
        }
        const dx = (earthP?.x ?? w / 2) - f.x;
        const dy = (earthP?.y ?? h / 2) - f.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const off = f.size + 10;
        const lx = f.x + ux * off;
        const ly = f.y + uy * off;
        octx.font = `11px ${SANS}`;
        octx.textAlign = ux > 0.35 ? "left" : ux < -0.35 ? "right" : "center";
        octx.textBaseline = uy > 0.35 ? "top" : uy < -0.35 ? "bottom" : "middle";
        octx.shadowColor = "rgba(0,0,10,0.9)";
        octx.shadowBlur = 4;
        octx.fillStyle = a.hazardous ? "rgba(255,190,180,0.95)" : "rgba(220,232,255,0.92)";
        octx.fillText(a.name, lx, ly);
        octx.fillStyle = "rgba(170,190,230,0.85)";
        octx.fillText(`${f.ld.toFixed(1)} LD`, lx, ly + (uy < -0.35 ? -13 : 13));
        octx.shadowBlur = 0;
      }

      // 락온 브래킷
      for (const id of new Set([selectedId, hover])) {
        const f = frames.find((v) => v.id === id);
        if (!f) continue;
        const r = Math.max(4, f.size) + 9 + (motion ? 1.5 * Math.sin(now * 0.006) : 0);
        const c = 5;
        octx.strokeStyle = "rgba(125,211,252,0.95)";
        octx.lineWidth = 1.6;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          octx.beginPath();
          octx.moveTo(f.x + sx * r, f.y + sy * (r - c));
          octx.lineTo(f.x + sx * r, f.y + sy * r);
          octx.lineTo(f.x + sx * (r - c), f.y + sy * r);
          octx.stroke();
        }
      }

      // 요격 연출
      if (intercept) {
        const a = asteroids.find((v) => v.id === intercept.id);
        if (a) {
          const rock = rocks.get(a.id);
          if (rock) {
            drawIntercept3d(
              octx,
              project,
              { id: a.id, position: rock.mesh.position.toArray() as Vec3, size: rock.mesh.scale.x },
              elapsed,
              reducedMotion,
              UNIT,
            );
          }
        }
      }

      octx.font = `10px ${SANS}`;
      octx.textAlign = "left";
      octx.textBaseline = "bottom";
      octx.fillStyle = "rgba(200,210,235,0.6)";
      octx.fillText("해와 행성은 배경 연출입니다(거리와 크기 척도 아님)", 12, h - 8);
    };
    raf = requestAnimationFrame(loop);

    // 클릭과 드래그를 구분해, 카메라를 돌리고 손을 뗀 것은 선택으로 치지 않는다.
    // 두 손가락 핀치처럼 포인터가 둘 이상 눌린 제스처도 선택으로 치지 않는다.
    const el = renderer.domElement;
    const pressed = new Set<number>();
    let down: { x: number; y: number } | null = null;
    const local = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const onDown = (e: PointerEvent) => {
      pressed.add(e.pointerId);
      down = pressed.size === 1 ? local(e) : null;
    };
    const onCancel = (e: PointerEvent) => {
      pressed.delete(e.pointerId);
      down = null;
    };
    const onUp = (e: PointerEvent) => {
      pressed.delete(e.pointerId);
      if (!down) return;
      const p = local(e);
      const moved = Math.hypot(p.x - down.x, p.y - down.y);
      down = null;
      if (moved > DRAG_PX) return;
      propsRef.current.onSelect(hitTest(frames, p.x, p.y));
    };
    const onMove = (e: PointerEvent) => {
      if (pressed.size > 0) return;
      const p = local(e);
      const id = hitTest(frames, p.x, p.y);
      if (id !== hover) {
        hover = id;
        el.style.cursor = id ? "pointer" : "grab";
      }
    };
    const onLeave = () => {
      hover = null;
    };
    el.style.cursor = "grab";
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onCancel);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      remember();
      controls.removeEventListener("change", remember);
      controls.dispose();
      disposeScene(scene);
      rockMaterial.normal.dispose();
      rockMaterial.hazard.dispose();
      renderer.dispose();
      el.remove();
    };
  }, [failed, camera]);

  if (failed) {
    return (
      <div className="flex aspect-square w-full items-center justify-center rounded-2xl p-4 sm:aspect-[16/11]">
        <Alert role="alert">
          <AlertTriangleIcon />
          <AlertTitle>이 브라우저에서는 3D 뷰를 쓸 수 없습니다</AlertTitle>
          <AlertDescription>
            WebGL을 지원하지 않거나 3D 장면을 만들지 못했습니다. 우주 뷰나 레이더 뷰에서 같은 소행성을 볼 수 있습니다.
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={onExit}>
              우주 뷰로 보기
            </Button>
          </AlertAction>
        </Alert>
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      data-testid="space-view-3d"
      className="relative aspect-square w-full overflow-hidden rounded-2xl bg-[#060916] ring-1 ring-white/10 shadow-[0_0_40px_-10px_oklch(0.75_0.13_180/0.35)] sm:aspect-[16/11]"
    >
      <canvas ref={overlayRef} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
      <Button
        variant="secondary"
        size="sm"
        className="absolute top-3 right-3"
        onClick={() => resetRef.current()}
      >
        <LocateFixedIcon data-icon="inline-start" />
        카메라 초기화
      </Button>
    </div>
  );
}
