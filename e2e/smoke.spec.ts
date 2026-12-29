import { expect, test } from '@playwright/test';

test.describe('Arcedia core marketplace smoke & mobile ergonomics (TEST-01)', () => {
  test('renders storefront without UIX-01 crash and maintains 0px mobile overflow with >=16px inputs', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/en');
    await expect(page).toHaveTitle(/Arcedia/i);

    // Storefront page previously crashed on missing {name} ICU parameter (UIX-01).
    await page.goto('/en/s/pixel-foundry');
    await expect(page.getByRole('heading', { name: /Work by Pixel Foundry/i })).toBeVisible();

    const metrics = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const smallInputs = Array.from(document.querySelectorAll('input, textarea, select'))
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        })
        .map((el) => parseFloat(getComputedStyle(el).fontSize))
        .filter((size) => size < 16);
      return { overflow, smallInputs, width: window.innerWidth };
    });

    expect(metrics.overflow).toBeLessThanOrEqual(0);
    if (metrics.width <= 480) {
      expect(metrics.smallInputs).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

  test('completes Guest -> Sign in -> Cart -> Checkout -> Pay -> SafeTrade -> Approve journey', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-chrome',
      'Full stateful purchase runs once on desktop',
    );

    await page.goto('/en/login');
    await page.getByRole('button', { name: /Demo buyer/i }).click();
    await page.waitForURL(/\/en(\/)?$/);

    // Open first asset listing from search and add to cart.
    await page.goto('/en/search?type=asset');
    const firstCard = page.locator('article a[href*="/p/"]').first();
    await expect(firstCard).toBeVisible();
    await firstCard.click();
    await page.waitForURL(/\/en\/p\//);

    await page
      .getByRole('button', { name: /Add to cart/i })
      .first()
      .click();
    await page.goto('/en/cart');
    await expect(page.getByRole('link', { name: /Proceed to checkout/i })).toBeVisible();
    await page.getByRole('link', { name: /Proceed to checkout/i }).click();
    await page.waitForURL(/\/en\/checkout/);

    await page.getByRole('button', { name: /Place order/i }).click();
    await page.waitForURL(/\/en\/pay\//);

    // Pay with saved demo card or simulated card.
    const payButton = page.getByRole('button', { name: /Pay /i }).first();
    await expect(payButton).toBeVisible();
    await payButton.click();

    await expect(page.getByRole('button', { name: /View my order/i })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole('button', { name: /View my order/i }).click();
    await page.waitForURL(/\/en\/account\/orders\//);

    // Open SafeTrade view and approve the unlocked asset delivery.
    const tradeLink = page.locator('a[href*="/trades/"]').first();
    await expect(tradeLink).toBeVisible();
    await tradeLink.click();
    await page.waitForURL(/\/en\/trades\//);

    const approveTrigger = page.getByRole('button', { name: /Approve the work/i });
    await expect(approveTrigger).toBeVisible();
    await approveTrigger.click();
    await page.getByRole('button', { name: /Approve and pay/i }).click();

    await expect(page.getByText(/Completed|Paid out/i).first()).toBeVisible({ timeout: 15_000 });
  });
});
