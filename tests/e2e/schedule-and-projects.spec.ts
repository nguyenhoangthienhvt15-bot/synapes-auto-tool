import { test, expect } from '@playwright/test';

test.describe('Lịch phát sóng & Khung giờ vàng Goldtime', () => {
  test('Kiểm tra chuyển đổi tab Lịch phát sóng', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'synapes_active_user_session',
        JSON.stringify({
          code: 'SNP_E2E_TEST',
          name: 'E2E Verifier',
          email: 'e2e@synapes.local',
          isLoggedIn: true,
          planTier: 'enterprise',
          isDefaultPassword: false,
        })
      );
    });

    await page.route('**/api/sheet-gviz**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, restricted: false, text: '' }),
      })
    );

    await page.goto('/');
    const overlay = page.getByTestId('synapes-intro-overlay');
    if ((await overlay.count()) > 0) {
      await page.keyboard.press('Escape');
      await expect(overlay).toBeHidden({ timeout: 6000 });
    }

    const scheduleNav = page.locator('button:has-text("Lịch Phát Sóng"), nav a:has-text("Lịch")').first();
    await expect(scheduleNav).toBeVisible({ timeout: 10000 });
    await scheduleNav.click();

    await expect(page.locator('body')).toContainText('Lịch Phát Sóng Video');
    const weeklyTab = page.locator('button:has-text("Lịch Tuần")').first();
    await expect(weeklyTab).toBeVisible({ timeout: 5000 });
    await weeklyTab.click();
    await expect(page.locator('body')).toContainText('Khung Giờ');
  });
});
