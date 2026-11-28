import { test, expect, Page } from '@playwright/test';

async function setupAuthenticatedWorkspace(page: Page): Promise<void> {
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

  await page.route('**/api/user/profile-backup**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, profile: null }),
    })
  );

  await page.goto('/');
  const overlay = page.getByTestId('synapes-intro-overlay');
  if ((await overlay.count()) > 0) {
    await page.keyboard.press('Escape');
    await expect(overlay).toBeHidden({ timeout: 6000 });
  }
}

test.describe('Anti-Fake Activity Guardrails E2E', () => {
  test('1. Disables Internet Harvest button when prompt textarea is blank and makes zero network requests', async ({ page }) => {
    let researchApiCalled = false;
    await page.route('**/api/topic-research**', (route) => {
      researchApiCalled = true;
      route.continue();
    });

    await setupAuthenticatedWorkspace(page);
    const createBtn = page
      .locator('button:has-text("Dự Án Mới"), button:has-text("Tạo dự án"), button:has-text("Tạo Dự Án"), button:has-text("Khởi Tạo")')
      .first();
    await expect(createBtn).toBeVisible({ timeout: 10000 });
    await createBtn.click();

    const harvestBtn = page.getByTestId('harvest-internet-data-btn');
    await expect(harvestBtn).toBeVisible({ timeout: 10000 });
    await expect(harvestBtn).toBeDisabled();
    expect(researchApiCalled).toBe(false);
  });

  test('2. Clears stale research stats immediately when user clears the prompt input', async ({ page }) => {
    await page.route('**/api/topic-research**', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          query: 'AI Chip',
          headlines: [{ title: 'Real headline', source: 'Reuters', link: 'https://example.com' }],
          visuals: [{ title: 'Chip die', url: 'https://upload.wikimedia.org/test.jpg', proxyUrl: '/api/proxy-image' }],
          videos: [],
          wikiSummary: 'Real Wikipedia summary.',
        }),
      });
    });

    await setupAuthenticatedWorkspace(page);
    const createBtn = page
      .locator('button:has-text("Dự Án Mới"), button:has-text("Tạo dự án"), button:has-text("Tạo Dự Án"), button:has-text("Khởi Tạo")')
      .first();
    await expect(createBtn).toBeVisible({ timeout: 10000 });
    await createBtn.click();

    const textarea = page.locator('textarea').first();
    await expect(textarea).toBeVisible({ timeout: 10000 });
    await textarea.fill('AI Chip');
    await page.getByTestId('harvest-internet-data-btn').click();
    await expect(page.getByTestId('harvested-research-preview')).toContainText('1 Tin báo chí');

    await textarea.fill('');
    await expect(page.getByTestId('harvested-research-preview')).toHaveCount(0);
  });

  test('3. Shows honest 0 counts and "Wiki: Không tìm thấy" when query has zero matches (zero Unsplash fallback)', async ({ page }) => {
    const response = await page.request.get('/api/topic-research?q=xyzqwert99887766nonexistent');
    expect(response.status()).toBe(200);
    const bodyText = await response.text();
    expect(bodyText).not.toContain('images.unsplash.com');
    const json = JSON.parse(bodyText);
    expect(json.visuals).toEqual([]);
    expect(json.headlines).toEqual([]);
    expect(json.wikiSummary).toBe('');
  });

  test('4. Rejects empty query on /api/topic-research with HTTP 400', async ({ page }) => {
    const response = await page.request.get('/api/topic-research?q=');
    expect(response.status()).toBe(400);
  });
});
