import { describe, expect, it } from "vitest";

import {
  azimuthFor,
  distanceToRadius,
  hitTest,
  projectToDisc,
  RING_LDS,
  sizeFor,
  trailLength,
} from "@/lib/radar";

describe("distanceToRadius (로그 거리)", () => {
  it("1, 10, 50, 200 LD 링은 안쪽에서 바깥쪽으로 늘어난다", () => {
    const radii = RING_LDS.map(distanceToRadius);
    expect(RING_LDS).toEqual([1, 10, 50, 200]);
    for (let i = 1; i < radii.length; i++) expect(radii[i]).toBeGreaterThan(radii[i - 1]);
  });

  it("로그 간격이라 1→10 간격이 선형 스케일보다 훨씬 넓다", () => {
    const r1 = distanceToRadius(1);
    const r10 = distanceToRadius(10);
    const r200 = distanceToRadius(200);
    // 선형이면 (10-1)/(200-1) ≈ 0.045. 로그면 한 자릿수 구간이 눈에 띄게 넓다.
    expect((r10 - r1) / (r200 - r1)).toBeGreaterThan(0.3);
  });

  it("더 가까운 접근은 더 안쪽에 그려지고 지구 표면 밖에 머문다", () => {
    expect(distanceToRadius(0.5)).toBeLessThan(distanceToRadius(5));
    expect(distanceToRadius(0.0001)).toBeGreaterThan(0.05);
  });

  it("200 LD 밖도 화면 밖으로 나가지 않는다", () => {
    expect(distanceToRadius(5000)).toBeLessThanOrEqual(1.05);
  });
});

describe("azimuthFor (연출 방위각)", () => {
  it("같은 id는 늘 같은 방향이고 0..2π 범위다", () => {
    const a = azimuthFor("3542519");
    expect(azimuthFor("3542519")).toBe(a);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(Math.PI * 2);
  });

  it("다른 id는 다른 방향이다", () => {
    expect(azimuthFor("3542519")).not.toBeCloseTo(azimuthFor("54016849"), 3);
  });
});

describe("projectToDisc (기울인 원판)", () => {
  const view = { cx: 400, cy: 300, radius: 200, tilt: 0.45 };

  it("방위각 0이면 가운데에서 오른쪽, 90도면 아래쪽(가까운 쪽)이며 세로가 눌린다", () => {
    const right = projectToDisc(1, 0, view);
    expect(right.x).toBeCloseTo(600);
    expect(right.y).toBeCloseTo(300);
    const down = projectToDisc(1, Math.PI / 2, view);
    expect(down.x).toBeCloseTo(400);
    expect(down.y).toBeCloseTo(300 + 200 * 0.45);
  });

  it("화면 아래쪽(가까운 쪽)일수록 depth가 커서 더 크고 밝게 그릴 수 있다", () => {
    const far = projectToDisc(1, -Math.PI / 2, view);
    const near = projectToDisc(1, Math.PI / 2, view);
    expect(near.depth).toBeGreaterThan(far.depth);
  });
});

describe("sizeFor (확대 표시)", () => {
  it("추정 지름이 클수록 크게 그린다", () => {
    expect(sizeFor(10)).toBeLessThan(sizeFor(100));
    expect(sizeFor(100)).toBeLessThan(sizeFor(1000));
  });

  it("아주 작아도 눈에 보이는 최소 크기가 있다", () => {
    expect(sizeFor(1)).toBeGreaterThanOrEqual(3);
  });
});

describe("trailLength (궤적)", () => {
  it("상대 속도에 비례한다", () => {
    expect(trailLength(20)).toBeCloseTo(trailLength(10) * 2);
  });
});

describe("hitTest", () => {
  const items = [
    { id: "a", x: 100, y: 100, size: 6 },
    { id: "b", x: 300, y: 100, size: 6 },
  ];

  it("클릭 지점에 가장 가까운 소행성의 id를 돌려준다", () => {
    expect(hitTest(items, 104, 98)).toBe("a");
    expect(hitTest(items, 296, 103)).toBe("b");
  });

  it("빈 곳이면 null이다", () => {
    expect(hitTest(items, 200, 200)).toBeNull();
  });

  it("작은 소행성도 손가락으로 누를 수 있는 최소 반경을 가진다", () => {
    expect(hitTest([{ id: "s", x: 50, y: 50, size: 2 }], 62, 50)).toBe("s");
  });
});
