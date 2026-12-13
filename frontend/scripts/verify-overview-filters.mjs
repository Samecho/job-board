import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
});
try {
  const page = await browser.newPage({ acceptDownloads: true });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https:\/\//, (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>',
    }),
  );
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4173/");
  const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
  const nav = (name) => page.locator("nav").getByRole("button", { name, exact: true }).click();
  const field = (name) => page.getByLabel(name, { exact: true });
  const visible = (text) => page.getByText(text, { exact: true }).waitFor();
  const fit = async () =>
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "Horizontal overflow on " + (await page.url()) + " at " + page.viewportSize().width,
    );
  const search = page.getByPlaceholder("Search companies, roles, notes…");
  await button("Next page").click();
  assert.equal(await field("Page").inputValue(), "1");
  await search.fill("Jane Street");
  await field("Application status").selectOption("Not Applied");
  await button("Filters").click();
  await page.getByText("All tiers", { exact: true }).first().click();
  await page.getByRole("checkbox", { name: "S+", exact: true }).check();
  await field("Internship history").selectOption("regular");
  await button("Sort by company").click();
  await button("Sort by company").click();
  await button("Cards").click();
  await visible("Jane Street");
  for (const tab of ["Analytics", "Resume"]) {
    await nav(tab);
    await nav("Companies");
    assert.equal(await search.inputValue(), "Jane Street");
    assert.equal(await button("Cards").getAttribute("aria-pressed"), "true");
    assert.equal(await field("Application status").inputValue(), "Not Applied");
    assert.match(await button("Sort by company").innerText(), /↓/);
    await button("Filters (2)").click();
    assert.equal(await field("Internship history").inputValue(), "regular");
    await visible("Tiers (1)");
  }
  await button("Table").click();
  await button("Edit Jane Street").click();
  await field("My locations").fill("My QA city");
  await button("Save changes").click();
  await field("Filter by SWE hiring location").fill("QA city");
  await visible("Jane Street");
  await button("Add role").click();
  await field("Job title").fill("Platform Engineering Intern — Distributed Systems and Cloud Services");
  await field("Job ID").fill("QA-2204");
  await button("Save draft").click();
  await visible("Draft saved");
  await button("Close").click();
  await nav("Applications");
  await visible("0 submitted · 1 draft");
  await button("Draft").click();
  await page.getByRole("combobox", { name: "Stage", exact: true }).selectOption("OA");
  await field("Assessment deadline").fill("2020-05-12");
  await button("Save application").click();
  await visible("Application saved");
  await button("Close").click();
  await page.getByText(/Overdue/).waitFor();
  await button(/^Complete OA for/).click();
  await visible("Awaiting result");
  await button("Undo").click();
  await page.locator(".next-step").filter({ hasText: "Check assessment" }).waitFor();
  await nav("Analytics");
  await button(/^OA 1/).click();
  assert.equal(await field("Filter by stage").inputValue(), "OA");
  const roleSearch = page.getByPlaceholder("Search jobs, companies, IDs, notes…");
  await roleSearch.fill("no such job");
  await visible("No matches");
  await roleSearch.fill("QA-2204");
  await page.locator(".next-step").filter({ hasText: "Check assessment" }).waitFor();
  await nav("Resume");
  await field("First name").fill("Local navigation");
  await nav("Settings");
  const download = page.waitForEvent("download");
  await button("Download backup").click();
  const file = await download;
  await nav("Resume");
  assert.equal(await field("First name").inputValue(), "Local navigation");
  await field("First name").fill("After export");
  await nav("Settings");
  const restore = async () => {
    const chooser = page.waitForEvent("filechooser");
    await button("Restore from ZIP").click();
    return chooser;
  };
  await (
    await restore()
  ).setFiles({ name: "invalid.zip", mimeType: "application/zip", buffer: Buffer.from("broken") });
  await page.getByRole("alert").waitFor();
  const safety = page.waitForEvent("download");
  page.once("dialog", async (d) => {
    assert.match(d.message(), /1 roles?/);
    await d.accept();
  });
  await (await restore()).setFiles(await file.path());
  await page.getByText(/^Restored 1/).waitFor();
  assert.match((await safety).suggestedFilename(), /before-restore/);
  await nav("Resume");
  assert.equal(await field("First name").inputValue(), "Local navigation");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const tab of ["Settings", "Resume", "Analytics", "Console", "Companies", "Applications"]) {
      await nav(tab);
      await fit();
    }
    await button("OA").click();
    await field("Job title").waitFor();
    await fit();
    await button("Close").click();
  }
  assert.deepEqual(errors, []);
  console.log(
    "Company filters, role lifecycle, OA undo, analytics, autosave, backup recovery and responsive pages passed.",
  );
} finally {
  await browser.close();
}
