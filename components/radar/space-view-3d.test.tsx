import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AsteroidRadar } from "@/components/radar/asteroid-radar";
import type { Asteroid, NeoFeed } from "@/lib/neo";

// jsdom에는 WebGL이 없다. 3D 장면 자체는 런타임 검증(agent-browser)으로 확인하고,
// 여기서는 모드 전환과 WebGL을 쓸 수 없을 때의 동작을 확인한다.

const asteroid = (over: Partial<Asteroid>): Asteroid => ({
  id: "1",
  name: "2026 AA",
  diameterMinM: 12.5,
  diameterMaxM: 28,
  velocityKps: 12.3456,
  missLd: 5.5,
  missKm: 2114200.5,
  approachAt: "2026-12-10T04:30:00.000Z",
  hazardous: false,
  ...over,
});

const FEED: NeoFeed = {
  date: "2026-12-10",
  elementCount: 2,
  stale: false,
  asteroids: [asteroid({ id: "1", name: "2026 AA" }), asteroid({ id: "2", name: "2026 BB", hazardous: true })],
};

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(FEED), { status: 200 })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderLoaded() {
  render(<AsteroidRadar />);
  await screen.findByTestId("tracked-count");
}

const modeButton = (name: string) =>
  within(screen.getByRole("group", { name: "표시 모드" })).getByRole("button", { name });

describe("표시 모드", () => {
  it("3D 뷰, 레이더 뷰 순서로 두 가지가 있고 처음에는 3D 뷰가 선택돼 있다", async () => {
    await renderLoaded();
    const buttons = within(screen.getByRole("group", { name: "표시 모드" })).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["3D 뷰", "레이더 뷰"]);
    expect(modeButton("3D 뷰")).toHaveAttribute("aria-pressed", "true");
    expect(modeButton("레이더 뷰")).toHaveAttribute("aria-pressed", "false");
  });

  it("3D 뷰에서는 방향과 높이가 연출이라는 안내가, 레이더 뷰에서는 방향이 연출이라는 안내가 보인다", async () => {
    await renderLoaded();
    const notice3d = "거리, 속도, 지름은 NASA 값이고 방향과 높이는 연출입니다.";
    // 상단 안내와 정보 패널 안내가 모두 3D 기준이다.
    expect(screen.getAllByText(notice3d)).toHaveLength(2);
    expect(screen.queryByText(/NASA 값이고 방향은 연출입니다/)).not.toBeInTheDocument();
    fireEvent.click(modeButton("레이더 뷰"));
    expect(screen.queryByText(notice3d)).not.toBeInTheDocument();
    expect(screen.getAllByText(/NASA 값이고 방향은 연출입니다/)).toHaveLength(2);
  });
});

describe("WebGL을 쓸 수 없는 브라우저", () => {
  it("처음 3D 뷰 자리에 안내가 보이고, 레이더 뷰로 돌아가면 레이더가 보인다", async () => {
    await renderLoaded();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("이 브라우저에서는 3D 뷰를 쓸 수 없습니다");

    // 정보 패널과 목록은 그대로 쓸 수 있다.
    fireEvent.click(within(screen.getByRole("list", { name: "소행성 목록" })).getByRole("button", { name: /2026 BB/ }));
    const panel = screen.getByRole("region", { name: "소행성 정보" });
    expect(within(panel).getByText("2026 BB")).toBeInTheDocument();

    fireEvent.click(within(alert).getByRole("button", { name: "레이더 뷰로 보기" }));
    expect(modeButton("레이더 뷰")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("이 브라우저에서는 3D 뷰를 쓸 수 없습니다")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: /소행성 레이더/ })).toBeInTheDocument();
    // 모드를 바꿔도 선택은 유지된다.
    expect(within(screen.getByRole("region", { name: "소행성 정보" })).getByText("2026 BB")).toBeInTheDocument();
  });
});
