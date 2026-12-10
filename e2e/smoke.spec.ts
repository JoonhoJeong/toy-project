import { expect, test } from "@playwright/test";

test("홈 화면이 열리고 소행성 레이더 제목이 보인다", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle("소행성 레이더");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("소행성 레이더");
});
