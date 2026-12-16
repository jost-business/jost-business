import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, queueCard, test } from './fixtures';

/**
 * A real finger, through the browser's own input (Chrome DevTools Protocol):
 * touch events as a phone sends them, with touch-action and pointer events
 * worked out by the browser. Playwright's touchscreen only taps.
 */
class Finger {
  private constructor(private readonly cdp: CDPSession) {}

  static async on(page: Page): Promise<Finger> {
    return new Finger(await page.context().newCDPSession(page));
  }

  async down(x: number, y: number): Promise<void> {
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  }

  /** In steps, as a finger moves: the page sees the way, not a jump. */
  async moveTo(fromX: number, x: number, y: number): Promise<void> {
    for (let step = 1; step <= 8; step++) {
      await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: fromX + ((x - fromX) * step) / 8, y }] });
    }
  }

  async up(): Promise<void> {
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
}

async function middleOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Not on screen');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe('swiping the cards on a phone', () => {
  test.use({ viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true });

  test('the card follows the finger, goes on when let go, and the hint stays away once learnt', async ({ page, learnApi }) => {
    learnApi.notDue = [queueCard('a', 'khobz', 'Bread'), queueCard('b', 'atay', 'Tea'), queueCard('c', 'bshhal', 'How much')];
    await page.goto('/');
    const hint = page.getByText('Swipe the card to the left for the next one.');
    const card = page.locator('jost-swipe-card .card');
    await expect(page.getByText('1 of 3')).toBeVisible();
    await expect(hint).toBeVisible();

    const finger = await Finger.on(page);
    const { x, y } = await middleOf(card);
    await finger.down(x, y);
    await finger.moveTo(x, x - 150, y);

    // Still held: pulled to the left and tilted, the same card
    await expect(card).toHaveAttribute('style', /translateX\(-150px\) rotate\(-7\.5deg\)/);
    await page.screenshot({ path: test.info().outputPath('held.png') });
    await expect(page.getByText('1 of 3')).toBeVisible();
    await finger.up();

    await expect(page.getByText('2 of 3')).toBeVisible();
    await expect(page.getByText('atay')).toBeVisible();
    await expect(hint).toBeHidden();

    // A short pull springs back
    await finger.down(x, y);
    await finger.moveTo(x, x - 40, y);
    await finger.up();
    await expect(card).not.toHaveAttribute('style', /translateX/);
    await expect(page.getByText('2 of 3')).toBeVisible();

    await page.reload();
    await expect(page.getByText('1 of 3')).toBeVisible();
    await expect(hint).toBeHidden();
  });
});
