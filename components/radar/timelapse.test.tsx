import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AsteroidRadar } from "@/components/radar/asteroid-radar";
import type { Asteroid, NeoFeed } from "@/lib/neo";

const asteroid = (over: Partial<Asteroid>): Asteroid => ({
  id: "1",
  name: "2026 AA",
  diameterMinM: 12.5,
  diameterMaxM: 28,
  velocityKps: 10,
  missLd: 3,
  missKm: 3 * 384400,
  approachAt: "2026-12-10T12:00:00.000Z",
  hazardous: false,
  ...over,
});

const FEED: NeoFeed = {
  date: "2026-12-10",
  elementCount: 3,
  stale: false,
  asteroids: [
    asteroid({ id: "1", name: "2026 AA" }),
    asteroid({ id: "2", name: "2026 BB", hazardous: true, missLd: 0.8, velocityKps: 20 }),
    asteroid({ id: "3", name: "2026 CC", approachAt: null }),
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
  const fetchMock = vi.fn(async () => ok(feed));
  vi.stubGlobal("fetch", fetchMock);
  render(<AsteroidRadar />);
  await screen.findByTestId("tracked-count");
  return fetchMock;
}

function useFakeClock() {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance", "requestAnimationFrame", "cancelAnimationFrame"],
    shouldAdvanceTime: false,
  });
}

const toggle = () => screen.getByRole("button", { name: "타임랩스" });
const clock = () => screen.getByTestId("timelapse-clock");
const scrubber = () => screen.getByRole("slider", { name: "시각 이동" });
const speed = () => screen.getByRole("slider", { name: "재생 속도" });
const playButton = () => screen.getByRole("button", { name: /^(재생|일시정지)$/ });

const DAY_MIN = 24 * 60;
/** 재생 범위의 시작(기준일 3일 전 00:00 UTC, 12-07)부터 기준일(12-10) 00:00까지의 분. */
const REF_DAY_START = 3 * DAY_MIN;
const RANGE_MIN = 7 * DAY_MIN;

/** "MM-DD HH:MM UTC" 표시를 재생 범위 시작부터의 분으로 읽는다. */
function clockMinutes() {
  const m = /(\d{2})-(\d{2}) (\d{2}):(\d{2}) UTC/.exec(clock().textContent ?? "");
  if (!m) throw new Error(`시각 표시를 읽을 수 없습니다: ${clock().textContent}`);
  return (Number(m[2]) - 7) * DAY_MIN + Number(m[3]) * 60 + Number(m[4]);
}

/** 기준일(12-10)의 HH:MM에 해당하는, 재생 범위 시작부터의 분. */
const onRefDay = (h: number, m = 0) => REF_DAY_START + h * 60 + m;

function seekTo(minutes: number) {
  fireEvent.change(scrubber(), { target: { value: String(minutes) } });
}

function advance(ms: number) {
  act(() => void vi.advanceTimersByTime(ms));
}

/**
 * 앱은 타임랩스를 켠 채 ×2로 자동 재생한다. 시나리오를 범위 시작, ×1, 일시정지에서
 * 시작하도록 끄고 다시 켠다. 진짜 requestAnimationFrame 루프를 멈추도록 가짜 시계보다 먼저 부른다.
 */
function restartPaused() {
  fireEvent.click(toggle());
  fireEvent.click(toggle());
  fireEvent.change(speed(), { target: { value: "0" } });
}

describe("타임랩스 켜기와 끄기", () => {
  it("처음에는 켜져 있고 재생 범위 시작부터 ×2로 자동 재생한다", async () => {
    await renderLoaded();
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    expect(playButton()).toHaveAccessibleName("일시정지");
    expect(speed()).toHaveAttribute("aria-valuetext", "×2");
    expect(scrubber()).toBeInTheDocument();
    expect(screen.getAllByText(/직선 근사/).length).toBeGreaterThan(0);
    await waitFor(() => expect(clockMinutes()).toBeGreaterThan(0));
  });

  it("끄면 컨트롤이 사라지고, 다시 켜면 범위 시작에서 일시정지 상태로 시작한다", async () => {
    await renderLoaded();
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("timelapse-clock")).not.toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: "시각 이동" })).not.toBeInTheDocument();

    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    expect(clock()).toHaveTextContent("12-07 00:00 UTC");
    expect(playButton()).toHaveAccessibleName("재생");
  });
});

describe("재생과 시각 이동", () => {
  it("재생하면 1배속에서 7일을 약 60초에 감는다(10초에 28시간)", async () => {
    await renderLoaded();
    restartPaused();
    useFakeClock();
    fireEvent.click(playButton());
    expect(playButton()).toHaveAccessibleName("일시정지");

    advance(10_000);
    expect(clockMinutes()).toBeGreaterThanOrEqual(28 * 60 - 8);
    expect(clockMinutes()).toBeLessThanOrEqual(28 * 60 + 8);
  });

  it("일시정지하면 시각이 멈추고, 다시 재생하면 이어서 흐른다", async () => {
    await renderLoaded();
    restartPaused();
    useFakeClock();
    fireEvent.click(playButton());
    advance(5_000);
    fireEvent.click(playButton());
    const stopped = clockMinutes();

    advance(5_000);
    expect(clockMinutes()).toBe(stopped);

    fireEvent.click(playButton());
    advance(5_000);
    expect(clockMinutes()).toBeGreaterThan(stopped + 100);
  });

  it("속도 슬라이더로 배속을 바꿔도 현재 시각은 그대로이고, 이후 더 빨리 흐른다", async () => {
    await renderLoaded();
    restartPaused();
    useFakeClock();
    seekTo(60);
    expect(speed()).toHaveAttribute("aria-valuetext", "×1");

    fireEvent.change(speed(), { target: { value: "3" } });
    expect(speed()).toHaveAttribute("aria-valuetext", "×8");
    expect(clockMinutes()).toBe(60);

    fireEvent.click(playButton());
    advance(5_000); // 8배속: 7일을 7.5초에 감으므로 5초에 112시간
    expect(clockMinutes()).toBeGreaterThanOrEqual(60 + 112 * 60 - 20);
    expect(clockMinutes()).toBeLessThanOrEqual(60 + 112 * 60 + 20);
  });

  it("스크러버를 움직이면 그 시각으로 이동하고, 재생 중이면 거기서부터 이어서 재생한다", async () => {
    await renderLoaded();
    restartPaused();
    useFakeClock();
    fireEvent.click(playButton());
    advance(2_000);

    seekTo(onRefDay(12));
    expect(clock()).toHaveTextContent("12-10 12:00 UTC");
    expect(playButton()).toHaveAccessibleName("일시정지");

    advance(5_000);
    expect(clockMinutes()).toBeGreaterThan(onRefDay(12) + 100);
  });

  it("탭이 숨겨졌다 돌아와 프레임 간격이 크게 벌어져도 시각이 한꺼번에 건너뛰지 않는다", async () => {
    await renderLoaded();
    restartPaused();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.spyOn(performance, "now").mockReturnValue(1000);
    seekTo(60);
    fireEvent.click(playButton());

    const frame = (t: number) => act(() => frames.splice(0).forEach((cb) => cb(t)));
    frame(1016);
    const before = clockMinutes();

    // 숨겨진 탭은 requestAnimationFrame이 멈춰 있다가, 돌아오면 30초 뒤의 시각으로 한 프레임이 온다.
    frame(1016 + 30_000);
    expect(clockMinutes() - before).toBeLessThan(120);
  });

  it("재생 범위의 끝에 닿으면 시작으로 돌아가 반복한다", async () => {
    await renderLoaded();
    restartPaused();
    useFakeClock();
    seekTo(RANGE_MIN - 10);
    fireEvent.click(playButton());

    advance(3_000);
    expect(clockMinutes()).toBeLessThan(10 * 60);
  });

  it("모션 감소 설정이면 타임랩스는 켜지되 자동으로 재생되지 않고, 사용자가 재생하면 시각이 흐른다", async () => {
    stubMotion(true);
    await renderLoaded();
    useFakeClock();
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    expect(playButton()).toHaveAccessibleName("재생");
    advance(3_000);
    expect(clock()).toHaveTextContent("12-07 00:00 UTC");

    fireEvent.click(playButton());
    advance(5_000);
    expect(clockMinutes()).toBeGreaterThan(100);
  });
});

describe("타임랩스와 표시 모드", () => {
  it("레이더 뷰와 3D 뷰를 오가도 시각과 재생 상태가 유지된다", async () => {
    await renderLoaded();
    restartPaused();
    seekTo(onRefDay(9, 30));

    const group = screen.getByRole("group", { name: "표시 모드" });
    fireEvent.click(within(group).getByRole("button", { name: "레이더 뷰" }));
    expect(clock()).toHaveTextContent("12-10 09:30 UTC");
    fireEvent.click(within(group).getByRole("button", { name: "3D 뷰" }));
    expect(clock()).toHaveTextContent("12-10 09:30 UTC");
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
  });
});

describe("타임랩스 중 정보 패널", () => {
  const panel = () => screen.getByRole("region", { name: "소행성 정보" });

  it("선택한 소행성의 현재 거리와 접근 전후를 접근 거리와 함께 보여준다", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: /2026 AA/ }));
    expect(panel()).toHaveTextContent("현재 거리");
    fireEvent.click(toggle());
    expect(panel()).not.toHaveTextContent("현재 거리");

    fireEvent.click(toggle());
    seekTo(onRefDay(12));
    expect(panel()).toHaveTextContent("현재 거리");
    expect(panel()).toHaveTextContent("3.00 LD (1,153천 km)");
    expect(panel()).toHaveTextContent("접근 중");

    // 10 km/s로 12시간 전: 약 432,000km = 1.12 LD를 옆에서 오므로 √(3² + 1.12²) ≈ 3.20 LD
    seekTo(onRefDay(0));
    expect(panel()).toHaveTextContent("3.20 LD");
    expect(panel()).toHaveTextContent("접근 전");
    expect(panel()).toHaveTextContent("접근 거리");
    expect(panel()).toHaveTextContent("3.00 LD (1,153천 km)");

    seekTo(onRefDay(18));
    expect(panel()).toHaveTextContent("접근 후");

    // 재생 범위 시작(접근 3.5일 전)에는 10 km/s로 약 302만 km = 7.87 LD를 옆에서 와서 √(3² + 7.87²) ≈ 8.42 LD
    seekTo(0);
    expect(panel()).toHaveTextContent("8.42 LD");
    expect(panel()).toHaveTextContent("접근 전");
  });

  it("접근 시각 정보가 없는 소행성은 어느 시각에서나 접근 거리에 고정된다", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: /2026 CC/ }));
    restartPaused();
    seekTo(5 * 60);
    expect(panel()).toHaveTextContent("3.00 LD (1,153천 km)");
    expect(panel()).not.toHaveTextContent("접근 전");
    expect(panel()).not.toHaveTextContent("접근 후");
  });

  it("타임랩스를 끄면 현재 거리 표시가 사라진다", async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole("button", { name: /2026 AA/ }));
    expect(panel()).toHaveTextContent("현재 거리");
    fireEvent.click(toggle());
    expect(panel()).not.toHaveTextContent("현재 거리");
  });
});

describe("타임랩스와 요격", () => {
  it("요격한 소행성은 시각을 되감아도 돌아오지 않고, 초기화하면 복원된다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderLoaded();
    restartPaused();
    seekTo(6 * 60);
    fireEvent.click(screen.getByRole("button", { name: /2026 BB/ }));
    fireEvent.click(screen.getByRole("button", { name: "레이저 요격" }));
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.getByTestId("tracked-count")).toHaveTextContent("2");

    seekTo(0);
    expect(screen.queryByRole("button", { name: /2026 BB/ })).not.toBeInTheDocument();
    expect(screen.getByTestId("tracked-count")).toHaveTextContent("2");

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(screen.getByRole("button", { name: /2026 BB/ })).toBeInTheDocument();
  });
});

describe("타임랩스 조건", () => {
  it("자동 재생 중에도 서버 호출을 늘리지 않는다", async () => {
    const fetchMock = await renderLoaded();
    useFakeClock();
    advance(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("오류 상태와 빈 상태에서는 타임랩스 컨트롤이 보이지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 502 })));
    const { unmount } = render(<AsteroidRadar />);
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "타임랩스" })).not.toBeInTheDocument();
    unmount();

    vi.stubGlobal("fetch", vi.fn(async () => ok({ ...FEED, elementCount: 0, asteroids: [] })));
    render(<AsteroidRadar />);
    await screen.findByText(/소행성이 없습니다/);
    expect(screen.queryByRole("button", { name: "타임랩스" })).not.toBeInTheDocument();
  });

  it("이전 데이터를 보여주는 상태에서도 타임랩스를 쓸 수 있다", async () => {
    await renderLoaded({ ...FEED, stale: true });
    restartPaused();
    expect(clock()).toHaveTextContent("12-07 00:00 UTC");
  });

  it("좁은 화면에서도 모든 컨트롤이 나타난다", async () => {
    stubMotion(false, true);
    await renderLoaded();
    restartPaused();
    expect(playButton()).toBeInTheDocument();
    expect(scrubber()).toBeInTheDocument();
    expect(speed()).toBeInTheDocument();
    expect(clock()).toBeInTheDocument();
  });
});
