import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { generateTotpCode } from "../../src/lib/auth/totp";

const DEMO_PASSWORD = "NezamDemo#2026";
const ADMIN_TOTP = "JBSWY3DPEHPK3PXP";
const SUP_TOTP = "KRSXG5CTMVRXEZLU";
const SCREENSHOT_DIR = path.join(process.cwd(), "docs", "screenshots");

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.describe("Nezam E2E: 5 User Journeys, 2FA, RTL/LTR, Exports & Responsive Viewports", () => {
  test("Login page renders Tailwind CSS styles, fonts, and layout in AR & EN at 360px and 1280px", async ({
    page,
  }) => {
    const failedCssRequests: string[] = [];
    const consoleErrors: string[] = [];

    page.on("response", (res) => {
      if (res.url().includes(".css") && res.status() >= 400) {
        failedCssRequests.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    for (const locale of ["ar", "en"] as const) {
      for (const width of [360, 1280] as const) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/${locale}/login`, { waitUntil: "networkidle" });

        // Verify Tailwind utility classes are applied (not browser defaults)
        const card = page.locator("main > div").first();
        const submitBtn = page.locator('button[type="submit"]');

        const cardStyles = await card.evaluate((el) => {
          const cs = getComputedStyle(el);
          return {
            borderRadius: cs.borderRadius,
            padding: cs.paddingTop,
            maxWidth: cs.maxWidth,
          };
        });
        const btnBg = await submitBtn.evaluate((el) => getComputedStyle(el).backgroundColor);

        expect(cardStyles.borderRadius).not.toBe("0px");
        expect(cardStyles.padding).not.toBe("0px");
        expect(cardStyles.maxWidth).toBe("448px"); // max-w-md = 28rem = 448px
        expect(btnBg).toBe("rgb(15, 118, 110)"); // #0f766e teal accent

        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `login-${locale}-${width}.png`),
        });
      }
    }

    expect(failedCssRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("Admin journey (2FA + Dashboard + Clients + Contracts + Invoices + Exports + Audit) in Arabic RTL & English LTR", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/ar/login");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "login-ar.png") });

    // Sign in with email/password
    await page.fill("#email", "admin@example.com");
    await page.fill("#password", DEMO_PASSWORD);
    await page.click('button[type="submit"]');

    await page.waitForURL("**/ar/two-factor");
    const code = generateTotpCode(ADMIN_TOTP);
    await page.fill("#totp-code", code);
    await page.click('button[type="submit"]');

    await page.waitForURL("**/ar/dashboard");
    await expect(page.locator("h1")).toContainText("لوحة التحكم");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "dashboard-ar.png") });

    // Visit Clients, Contracts, Audit
    await page.goto("/ar/clients");
    await expect(page.locator("table")).toContainText("آفاق النيل للتطوير");

    await page.goto("/ar/contracts");
    await expect(page.locator("table")).toContainText("CTR-2026-001");

    await page.goto("/ar/audit");
    await expect(page.locator("table")).toContainText("DEMO_SEED_COMPLETED");

    // Verify PDF export queues an async ExportJob and XLSX returns a valid workbook
    const pdfRes = await page.request.get("/api/v1/exports?report=invoices&format=pdf&locale=ar");
    expect(pdfRes.status()).toBe(202);
    const pdfJson = await pdfRes.json();
    expect(pdfJson.data.id).toBeTruthy();
    expect(pdfJson.data.status).toBe("PENDING");

    const xlsxRes = await page.request.get("/api/v1/exports?report=invoices&format=xlsx&locale=ar");
    expect(xlsxRes.status()).toBe(200);
    expect(xlsxRes.headers()["content-type"]).toContain("spreadsheetml.sheet");

    // Switch to English LTR
    await page.goto("/en/dashboard");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "dashboard-en.png") });
  });

  test("Supervisor journey via Demo Mock Google still enforces 2FA challenge", async ({ page }) => {
    await page.goto("/en/login");
    await page.click('button:has-text("supervisor1@example.com")');
    await page.waitForURL("**/en/two-factor");

    // Direct access to /en/dashboard before 2FA redirects back to /en/two-factor
    await page.goto("/en/dashboard");
    await page.waitForURL("**/en/two-factor");

    const code = generateTotpCode(SUP_TOTP);
    await page.fill("#totp-code", code);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/en/dashboard");
    await expect(page.locator("h1")).toContainText("Dashboard");
  });

  test("Employee, Client, and Resident journeys + responsive viewports (360, 768, 1280, 1920)", async ({
    page,
  }) => {
    // Employee
    await page.goto("/ar/login");
    await page.fill("#email", "employee1@example.com");
    await page.fill("#password", DEMO_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/ar/dashboard");
    await page.goto("/ar/tasks");
    await expect(page.locator("h1")).toContainText("المهام");

    // Sign out -> Client
    await page.click('button[aria-label="تسجيل الخروج"]');
    await page.waitForURL("**/ar/login");
    await page.fill("#email", "client1@example.com");
    await page.fill("#password", DEMO_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/ar/dashboard");
    await page.goto("/ar/invoices");
    await expect(page.locator("h1")).toContainText("الفواتير");

    // Sign out -> Resident + responsive widths
    await page.click('button[aria-label="تسجيل الخروج"]');
    await page.waitForURL("**/ar/login");
    await page.fill("#email", "resident1@example.com");
    await page.fill("#password", DEMO_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/ar/dashboard");

    for (const width of [360, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/ar/units");
      await expect(page.locator("h1")).toBeVisible();
    }
  });
});
