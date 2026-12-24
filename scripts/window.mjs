// Photographs the GitHub window of my portfolio, light and dark.
// node scripts/window.mjs <folder>
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const out = process.argv[2] ?? "dist";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });

for (const theme of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: 2 });
  await page.goto("https://gma-portfolio.vercel.app/?app=github", { waitUntil: "load", timeout: 60_000 });
  const pane = page.locator("[data-window]").first();
  await pane.locator("canvas").first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(7000); // the city takes a moment to rise
  const { width, height } = await pane.boundingBox();
  const shot = (await pane.screenshot()).toString("base64");

  // The same picture again, with the round corners cut out.
  const frame = await browser.newPage({ viewport: { width: Math.round(width), height: Math.round(height) }, deviceScaleFactor: 2 });
  await frame.setContent(`<style>*{margin:0}img{display:block;width:100vw;height:100vh;border-radius:20px}</style><img src="data:image/png;base64,${shot}">`);
  await frame.locator("img").evaluate((img) => img.decode());
  await frame.screenshot({ path: join(out, `github-${theme}.png`), omitBackground: true });
}
await browser.close();
