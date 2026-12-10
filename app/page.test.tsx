import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import Home from "@/app/page";

test("홈 화면은 소행성 레이더 제목을 보여주고 데이터를 불러오는 중임을 알린다", () => {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

  render(<Home />);

  expect(screen.getByRole("heading", { level: 1, name: "소행성 레이더" })).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("불러오는 중");
});
