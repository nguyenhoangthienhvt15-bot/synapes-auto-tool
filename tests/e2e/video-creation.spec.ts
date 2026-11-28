import { test, expect } from '@playwright/test';

test.describe('Khuôn mẫu Tạo Video & Phong cách biên tập', () => {
  test('Kiểm tra các thành phần giao diện tạo video cốt lõi', async ({ page }) => {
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

    const createBtn = page
      .locator('button:has-text("Dự Án Mới"), button:has-text("Tạo dự án"), button:has-text("Tạo Dự Án"), button:has-text("Khởi Tạo")')
      .first();
    await expect(createBtn).toBeVisible({ timeout: 10000 });
    await createBtn.click();

    const modal = page.locator('div[role="dialog"], .fixed').first();
    await expect(modal).toBeVisible({ timeout: 10000 });

    const text = await modal.textContent();
    expect(text).toContain('16:9');
    expect(text).toContain('9:16');
    expect(text).not.toContain('Lấy Tin Nóng Live');
  });
});
