import { expect, test, type Page } from "@playwright/test";

async function startAgainstBot(page: Page) {
  await page.goto("/games");
  const game = page
    .getByRole("article")
    .filter({
      has: page.getByRole("heading", { name: "Battleship", exact: true }),
    });
  await game.getByRole("button", { name: "How to play" }).click();
  await expect(
    page.getByRole("dialog").getByRole("heading", { name: "Trade shots" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await game
    .getByRole("button", { name: "Play Battleship", exact: true })
    .click();
  await page.getByPlaceholder("Enter your name").fill("Alex");
  await page.getByRole("button", { name: "Create Room" }).click();
  await page
    .getByRole("button", { name: /^Add bot to seat/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Start Game" }).click();
}

for (const [label, viewport] of [
  ["phone", { width: 390, height: 844 }],
  ["desktop", { width: 1280, height: 900 }],
] as const) {
  test(`a Battleship admiral places a fleet and trades shots with a bot (${label})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await startAgainstBot(page);

    const own = page.getByRole("group", { name: "Your fleet" });
    await expect(page.getByText("Place your Carrier (5)")).toBeVisible();
    await own.getByRole("button", { name: "A1 open water" }).click();
    await expect(own.getByRole("button", { name: "A5 Carrier" })).toBeVisible();
    await page.getByRole("button", { name: /Rotate/ }).click();
    await own.getByRole("button", { name: "C1 open water" }).click();
    await expect(
      own.getByRole("button", { name: "F1 Battleship" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Shuffle" }).click();
    await expect(page.getByText("Fleet ready")).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("placing.png"),
      fullPage: true,
    });
    await page.getByRole("button", { name: "Lock in" }).click();

    const waters = page.getByRole("group", { name: /'s waters$/ });
    for (const square of ["E5", "E6", "F5", "B2", "H8"]) {
      await expect(page.getByText("Your shot. Pick a square.")).toBeVisible({
        timeout: 10_000,
      });
      await waters
        .getByRole("button", { name: `${square} open water` })
        .click();
      await expect(
        waters.getByRole("button", {
          name: new RegExp(`^${square} (hit|miss|sunk)$`),
        }),
      ).toBeVisible();
    }
    await expect(
      own.getByRole("button", { name: /^[A-J]\d+ (hit|miss)$/ }).first(),
    ).toBeVisible({ timeout: 10_000 });
    await page.screenshot({
      path: test.info().outputPath("firing.png"),
      fullPage: true,
    });
  });
}
