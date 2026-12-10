import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AsteroidRadar } from "@/components/radar/asteroid-radar";
import type { Asteroid, NeoFeed } from "@/lib/neo";

// 3D 뷰가 기본이지만 jsdom에는 WebGL이 없다. 3D 장면과 WebGL 대체 안내는
// space-view-3d.test.tsx가 맡고, 여기서는 화면 틀만 확인하도록 3D 뷰를 대신한다.
vi.mock("@/components/radar/space-view-3d", () => ({
  default: () => <div data-testid="space-view-3d" />,
}));

const NOTICE_3D = "거리, 속도, 지름은 NASA 값이고 방향과 높이는 연출";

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
  elementCount: 3,
  stale: false,
  asteroids: [
    asteroid({ id: "1", name: "2026 AA" }),
    asteroid({ id: "2", name: "2026 BB", hazardous: true, missLd: 0.8 }),
    asteroid({ id: "3", name: "2026 CC", diameterMinM: 3, diameterMaxM: 5 }),
  ],
};

function ok(feed: NeoFeed) {
  return new Response(JSON.stringify(feed), { status: 200 });
}

function stubMotion(reduced: boolean, narrow = false) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: (reduced && query.includes("prefers-reduced-motion")) || (narrow && query.includes("max-width")),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
}

beforeEach(() => {
  stubMotion(false);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderLoaded(feed: NeoFeed = FEED) {
  vi.stubGlobal("fetch", vi.fn(async () => ok(feed)));
  render(<AsteroidRadar />);
  await screen.findByTestId("tracked-count");
}

describe("불러오기", () => {
  it("로딩 상태가 먼저 보이고, 이어서 element_count만큼의 소행성이 나타난다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok(FEED)));
    render(<AsteroidRadar />);
    expect(screen.getByRole("status")).toHaveTextContent("불러오는 중");

    expect(await screen.findByTestId("tracked-count")).toHaveTextContent("3");
    expect(screen.getByTestId("hazard-count")).toHaveTextContent("1");
    expect(
      within(screen.getByRole("list", { name: "소행성 목록" })).getAllByRole("button"),
    ).toHaveLength(FEED.elementCount);
  });

  it("로딩 중에도 NASA 값과 연출 방향 안내가 보인다", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<AsteroidRadar />);
    expect(screen.getAllByText(new RegExp(NOTICE_3D)).length).toBeGreaterThan(0);
  });

  it("오늘 소행성이 없으면 빈 상태 안내를 보여준다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ok({ ...FEED, elementCount: 0, asteroids: [] })),
    );
    render(<AsteroidRadar />);
    expect(await screen.findByText(/소행성이 없습니다/)).toBeInTheDocument();
  });
});

describe("오류", () => {
  it("실패하면 오류 상태와 다시 시도 버튼이 보이고, 다시 시도하면 복구된다", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "rate_limited" }), { status: 429 }))
      .mockResolvedValueOnce(ok(FEED));
    vi.stubGlobal("fetch", fetchMock);
    render(<AsteroidRadar />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/호출 한도/);
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByTestId("tracked-count")).toHaveTextContent("3");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("서버가 stale 응답을 주면 이전 데이터임을 표시하고 소행성은 그대로 보여준다", async () => {
    await renderLoaded({ ...FEED, stale: true });
    expect(screen.getByRole("alert")).toHaveTextContent("이전 데이터");
    expect(screen.getByTestId("tracked-count")).toHaveTextContent("3");
  });

  it("성공한 뒤 다시 불러오다 실패하면 직전 데이터를 유지하고 이전 데이터임을 표시한다", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok(FEED))
      .mockResolvedValueOnce(new Response("{}", { status: 502 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AsteroidRadar />);
    await screen.findByTestId("tracked-count");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "새로고침" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("이전 데이터");
    expect(screen.getByTestId("tracked-count")).toHaveTextContent("3");
  });
});

describe("선택과 정보 패널", () => {
  it("목록에서 키보드로 소행성을 선택하면 패널에 NASA 값이 표시된다", async () => {
    await renderLoaded();
    const item = screen.getByRole("button", { name: /2026 BB/ });
    item.focus();
    fireEvent.click(item); // button의 Enter/Space는 click으로 전달된다
    const panel = screen.getByRole("region", { name: "소행성 정보" });

    expect(within(panel).getByText("2026 BB")).toBeInTheDocument();
    expect(panel).toHaveTextContent("13–28 m");
    expect(panel).toHaveTextContent("12.35 km/s");
    expect(panel).toHaveTextContent("0.80 LD (");
    expect(panel).toHaveTextContent("2026-12-10 04:30 UTC");
    expect(panel).toHaveTextContent("위험 천체");
    expect(panel).toHaveTextContent("시내버스");
    expect(panel).toHaveTextContent(NOTICE_3D);
    expect(item).toHaveAttribute("aria-pressed", "true");
  });

  it("아무것도 선택하지 않았을 때 패널은 선택 안내를 보여준다", async () => {
    await renderLoaded();
    const panel = screen.getByRole("region", { name: "소행성 정보" });
    expect(panel).toHaveTextContent("소행성을 선택");
    expect(within(panel).queryByRole("button", { name: "레이저 요격" })).not.toBeInTheDocument();
  });
});

describe("표시 모드", () => {
  it("3D 뷰가 기본이고, 우주 뷰 버튼은 없으며 소행성 목록과 선택이 그대로 동작한다", async () => {
    await renderLoaded();
    const group = screen.getByRole("group", { name: "표시 모드" });
    expect(within(group).getByRole("button", { name: "3D 뷰" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByTestId("space-view-3d")).toBeInTheDocument();
    expect(within(group).queryByRole("button", { name: "우주 뷰" })).not.toBeInTheDocument();
    expect(screen.getByTestId("tracked-count")).toHaveTextContent("3");

    fireEvent.click(screen.getByRole("button", { name: /2026 BB/ }));
    expect(screen.getByRole("region", { name: "소행성 정보" })).toHaveTextContent("2026 BB");
  });
});

describe("레이저 요격", () => {
  async function selectAndFire(name: RegExp) {
    fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(screen.getByRole("button", { name: "레이저 요격" }));
  }

  it("연출 중에는 요격 버튼이 비활성이고, 끝나면 소행성이 사라지고 요격 완료가 표시된다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderLoaded();
    await selectAndFire(/2026 BB/);

    expect(screen.getByRole("button", { name: "레이저 요격" })).toBeDisabled();
    act(() => void vi.advanceTimersByTime(1500));
    expect(screen.getByRole("button", { name: /2026 BB/ })).toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(1400));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /2026 BB/ })).not.toBeInTheDocument(),
    );
    const panel = screen.getByRole("region", { name: "소행성 정보" });
    expect(panel).toHaveTextContent("요격 완료");
    expect(within(panel).queryByRole("button", { name: "레이저 요격" })).not.toBeInTheDocument();
  });

  it("요격한 만큼 추적 중과 위험 천체 수가 줄고, 초기화하면 모두 복원된다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderLoaded();
    await selectAndFire(/2026 BB/);
    act(() => void vi.advanceTimersByTime(3000));

    await waitFor(() => expect(screen.getByTestId("tracked-count")).toHaveTextContent("2"));
    expect(screen.getByTestId("hazard-count")).toHaveTextContent("0");

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(screen.getByTestId("tracked-count")).toHaveTextContent("3");
    expect(screen.getByTestId("hazard-count")).toHaveTextContent("1");
    expect(screen.getByRole("button", { name: /2026 BB/ })).toBeInTheDocument();
  });

  it("연출 도중 초기화하면 진행 중이던 요격도 취소되어 모두 복원된 채로 남는다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderLoaded();
    await selectAndFire(/2026 BB/);
    act(() => void vi.advanceTimersByTime(3000));
    await waitFor(() => expect(screen.getByTestId("tracked-count")).toHaveTextContent("2"));

    await selectAndFire(/2026 AA/);
    act(() => void vi.advanceTimersByTime(300));
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    act(() => void vi.advanceTimersByTime(3000));

    expect(screen.getByTestId("tracked-count")).toHaveTextContent("3");
    expect(screen.getByRole("button", { name: /2026 AA/ })).toBeInTheDocument();
  });

  it("좁은 화면에서는 요격 버튼이 패널 밖 하단 고정 영역에 하나만 나타난다", async () => {
    stubMotion(false, true);
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: /2026 BB/ }));

    const buttons = screen.getAllByRole("button", { name: "레이저 요격" });
    expect(buttons).toHaveLength(1);
    const panel = screen.getByRole("region", { name: "소행성 정보" });
    expect(panel).not.toContainElement(buttons[0]);
    expect(buttons[0].parentElement).toHaveClass("fixed");
  });

  it("prefers-reduced-motion이면 요격이 짧은 연출로 끝난다", async () => {
    stubMotion(true);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderLoaded();
    await selectAndFire(/2026 AA/);

    act(() => void vi.advanceTimersByTime(600));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /2026 AA/ })).not.toBeInTheDocument(),
    );
  });
});
