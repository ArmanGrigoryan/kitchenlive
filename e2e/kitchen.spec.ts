import { expect, test, type Browser, type Page } from "@playwright/test";
import { cleanup } from "./db";

const stamp = String(Date.now()).slice(-6);
const LABEL_A = `E2E ${stamp} A`;
const LABEL_B = `E2E ${stamp} B`;

test.describe.configure({ mode: "serial" });
test.afterAll(async () => {
  await cleanup();
});

const login = async (page: Page, who: "owner" | "cook") => {
  await page.goto("/en/login");
  await page.getByLabel("Email").fill(`${who}@kitchenlive.demo`);
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/en\/admin$/);
};
const newPage = async (browser: Browser) => (await browser.newContext()).newPage();
const dish = (page: Page, name: string) => page.locator("li", { has: page.getByRole("heading", { name, exact: true }) });
const card = (page: Page, label: string) => page.getByTestId("order-card").filter({ hasText: label });
let orderUrl = "";

test("public site: languages, menu and SEO files", async ({ page, request }) => {
  await page.goto("/nl");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Bestel van de kaart");
  await page.goto("/fr");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Commandez à la carte");
  await page.goto("/en");
  await expect(dish(page, "Beef burger")).toContainText("Extra cheese");
  expect(await page.locator("section[aria-label='Drinks'] li").count()).toBeGreaterThanOrEqual(3);
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain("/order/");
  expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /*/order/");
  expect((await request.get("/en/order/not-a-real-token-123")).status()).toBe(404);
});

test("admin requires login; kitchen staff cannot open the menu setup", async ({ page }) => {
  await page.goto("/en/admin/kitchen");
  await expect(page).toHaveURL(/\/en\/login/);
  await login(page, "cook");
  await page.goto("/en/admin/menu");
  await expect(page).toHaveURL(/\/en\/admin\?forbidden=1/);
  await page.goto("/en/admin/kitchen");
  await expect(page.getByRole("heading", { name: "Kitchen display" })).toBeVisible();
});

test("a customer orders several items with options; the total follows the cart", async ({ page }) => {
  await page.goto("/en");
  const burger = dish(page, "Beef burger");
  await burger.getByLabel("Extra cheese").check();
  await burger.getByLabel("No onions").check();
  await burger.getByLabel("Note for the kitchen (optional)").fill("well done");
  await burger.getByRole("button", { name: "Add to order" }).click();
  await expect(page.getByTestId("cart-total")).toHaveText("€14.50"); // 13.50 + 1.00 extra cheese
  await dish(page, "Caesar salad").getByRole("button", { name: "Add to order" }).click();
  const cola = dish(page, "Cola");
  await cola.getByRole("button", { name: "Add to order" }).click();
  await cola.getByRole("button", { name: "Add to order" }).click(); // the same item and options merge into one line
  await expect(page.getByTestId("cart-line")).toHaveCount(3);
  await expect(page.getByTestId("cart-line").filter({ hasText: "Cola" }).getByTestId("line-qty")).toHaveText("2");
  await expect(page.getByTestId("cart-total")).toHaveText("€30.00"); // 14.50 + 9.50 + 2 x 3.00
  await page.getByLabel("Table number").fill(LABEL_A);
  await page.getByTestId("place").click();
  await expect(page).toHaveURL(/\/en\/order\/[\w-]+\?new=1/);
  orderUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId("order-status")).toHaveText("Order received");
  await expect(page.getByTestId("order-total")).toHaveText("€30.00");
  await expect(page.getByTestId("order-item")).toHaveCount(3);
  await expect(page.locator("body")).toContainText("about 20 minutes"); // longest item 15 min + 5 base minutes
  await expect(page.locator("body")).toContainText("target, not a promise");
});

test("the kitchen screen: order card with options, persisted timers, priority and filters", async ({ browser }) => {
  const cook = await newPage(browser);
  await login(cook, "cook");
  await cook.goto("/en/admin/kitchen");
  const c = card(cook, LABEL_A);
  await expect(c).toHaveCount(1);
  await expect(c).toContainText("Extra cheese, No onions");
  await expect(c).toContainText("well done");
  await expect(c).toContainText("Target 20 min");
  await expect(c.getByTestId("priority")).toHaveText("On time");
  // Timers come from the stored timestamp: they tick, and after a reload they continue (they do not restart at 0:00).
  const s1 = Number(await c.getByTestId("timer").getAttribute("data-seconds"));
  await cook.waitForTimeout(2200);
  const s2 = Number(await card(cook, LABEL_A).getByTestId("timer").getAttribute("data-seconds"));
  expect(s2).toBeGreaterThanOrEqual(s1 + 2);
  await cook.reload();
  const s3 = Number(await card(cook, LABEL_A).getByTestId("timer").getAttribute("data-seconds"));
  expect(s3).toBeGreaterThanOrEqual(s2);

  // The seeded order that has been waiting longer than its target is shown as late.
  await expect(cook.locator('[data-priority="LATE"]').first()).toBeVisible();

  // Station and category filters.
  const station = async (name: string) => {
    const v = await cook.locator("#station option", { hasText: name }).first().getAttribute("value");
    await cook.locator("#station").selectOption(v!);
    await cook.getByRole("button", { name: "Apply" }).click();
  };
  await station("Bar");
  await expect(card(cook, LABEL_A)).toContainText("Cola");
  await expect(card(cook, LABEL_A)).not.toContainText("Beef burger");
  await station("Fry");
  await expect(card(cook, LABEL_A)).toHaveCount(0); // nothing of this order is cooked at the fry station
  await cook.goto("/en/admin/kitchen?category=DESSERT");
  await expect(card(cook, LABEL_A)).toHaveCount(0);
  await cook.goto("/en/admin/kitchen?category=MAIN");
  await expect(card(cook, LABEL_A)).toContainText("Beef burger");
  await expect(card(cook, LABEL_A)).not.toContainText("Cola");
});

test("the demo workflow: advance the order in the kitchen and the customer's page follows", async ({ page, browser }) => {
  await page.goto(orderUrl);
  const cook = await newPage(browser);
  await login(cook, "cook");
  await cook.goto("/en/admin/kitchen");
  const c = () => card(cook, LABEL_A);

  await c().getByTestId("accept").click();
  await expect(c()).toHaveAttribute("data-status", "ACCEPTED");
  await expect(page.getByTestId("order-status")).toHaveText("Accepted by the kitchen", { timeout: 15_000 }); // refreshes by itself
  await c().getByTestId("start").click();
  await expect(c()).toHaveAttribute("data-status", "PREPARING");
  await expect(page.getByTestId("order-status")).toHaveText("Being prepared", { timeout: 15_000 });
  await expect(page.getByTestId("steps").locator('[data-state="current"]')).toContainText("Being prepared");

  // Items are marked ready one by one; the order becomes ready with the last one.
  await expect(c().getByTestId("complete")).toHaveCount(0);
  await c().getByTestId("kitchen-item").filter({ hasText: "Cola" }).getByTestId("item-ready").click();
  await expect(c().getByTestId("kitchen-item").filter({ hasText: "Cola" })).toHaveAttribute("data-status", "READY");
  await expect(page.getByTestId("order-item").filter({ hasText: "Cola" })).toContainText("ready", { timeout: 15_000 });
  await expect(c()).toHaveAttribute("data-status", "PREPARING");
  await c().getByTestId("kitchen-item").filter({ hasText: "Caesar" }).getByTestId("item-ready").click();
  await expect(c()).toHaveAttribute("data-status", "PREPARING");
  await c().getByTestId("kitchen-item").filter({ hasText: "Beef burger" }).getByTestId("item-ready").click();
  await expect(c()).toHaveAttribute("data-status", "READY");
  await expect(page.getByTestId("order-ready")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("order-status")).toHaveText("Ready");

  await c().getByTestId("complete").click();
  await expect(card(cook, LABEL_A)).toHaveCount(0); // finished orders leave the kitchen screen
  await expect(page.getByTestId("order-status")).toHaveText("Completed", { timeout: 15_000 });
});

test("flagging and cancelling an order", async ({ browser }) => {
  const cust = await newPage(browser);
  await cust.goto("/en");
  await dish(cust, "Fish and chips").getByRole("button", { name: "Add to order" }).click();
  await cust.getByLabel("Pickup", { exact: true }).check();
  await cust.getByLabel("Name for pickup").fill(LABEL_B);
  await cust.getByTestId("place").click();
  await expect(cust).toHaveURL(/\/en\/order\//);
  const cook = await newPage(browser);
  await login(cook, "cook");
  await cook.goto("/en/admin/kitchen");
  const c = () => card(cook, LABEL_B);
  await expect(c()).toContainText("Pickup");
  await c().getByLabel("Reason").fill("Allergy: no gluten");
  await c().getByTestId("flag").click();
  await expect(c()).toHaveAttribute("data-priority", "FLAGGED");
  await expect(c().getByTestId("flag-reason")).toContainText("Allergy: no gluten");
  await c().getByTestId("unflag").click();
  await expect(c()).toHaveAttribute("data-priority", "NORMAL");
  await c().getByTestId("cancel").click();
  await expect(card(cook, LABEL_B)).toHaveCount(0);
  await expect(cust.getByTestId("order-status")).toHaveText("Cancelled", { timeout: 15_000 });
});

test("dashboard, order history with every timestamp, and owner menu changes", async ({ browser }) => {
  const owner = await newPage(browser);
  await login(owner, "owner");
  await expect(owner.getByTestId("stat-late")).not.toHaveText("0");
  await expect(owner.getByTestId("stat-prep")).toBeVisible();
  expect(await owner.getByTestId("busy-row").count()).toBeGreaterThan(0);
  await owner.goto("/en/admin/orders");
  const row = owner.getByTestId("order-row").filter({ hasText: LABEL_A });
  await expect(row).toContainText("Completed");
  expect((await row.innerText()).includes("—")).toBe(false); // placed, accepted, started, ready and completed are all stored

  await owner.goto("/en/admin/menu");
  await owner.getByRole("form", { name: "Add station" }).getByLabel("Name").fill(`E2E Station ${stamp}`);
  await owner.getByTestId("btn-add-station").click();
  await expect(owner.getByTestId("flash-ok")).toBeVisible();
  const f = owner.getByRole("form", { name: "Add menu item" });
  await f.getByLabel("Name").fill(`E2E Dish ${stamp}`);
  await f.getByLabel("Price (EUR)").fill("7.50");
  await f.getByLabel("Preparation (min)").fill("6");
  const stationValue = await f.locator("#ni-st option", { hasText: `E2E Station ${stamp}` }).getAttribute("value");
  await f.getByLabel("Station").selectOption(stationValue!);
  await owner.getByTestId("btn-create-item").click();
  await expect(owner.getByTestId(`item-E2E Dish ${stamp}`)).toBeVisible();
  const customer = await newPage(browser);
  await customer.goto("/en");
  await expect(dish(customer, `E2E Dish ${stamp}`)).toContainText("€7.50");
  // Deactivate it: it disappears from the public menu.
  await owner.goto("/en/admin/menu");
  const item = owner.getByTestId(`item-E2E Dish ${stamp}`);
  await item.getByLabel("Active").uncheck();
  await item.getByRole("button", { name: "Save" }).click();
  await expect(owner.getByTestId("flash-ok")).toBeVisible();
  await expect(owner.getByTestId(`item-E2E Dish ${stamp}`).getByLabel("Active")).not.toBeChecked();
  await customer.reload();
  await expect(customer.getByRole("heading", { name: `E2E Dish ${stamp}` })).toHaveCount(0);
});
