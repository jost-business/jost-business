import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { page } from 'vitest/browser';
import type { Photo } from '@jost/models';
import { LightboxComponent } from './lightbox.component';

const photo = (name: string, labels: string[] = []): Photo => ({ name, url: `/api/photos/t/${name}`, labels });
const PHOTOS = [photo('a.webp', ['Dakhla Club']), photo('b.webp'), photo('c.webp', ['Beach', 'Kite'])];

describe('LightboxComponent', () => {
  let fixture: ComponentFixture<LightboxComponent>;
  let closed: number;

  async function show(index: number, photos = PHOTOS): Promise<void> {
    fixture = TestBed.createComponent(LightboxComponent);
    fixture.componentRef.setInput('photos', photos);
    fixture.componentRef.setInput('index', index);
    closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  }

  const src = () => document.querySelector('.lightbox-image')?.getAttribute('src');
  const dialog = () => document.querySelector('dialog') as HTMLDialogElement;

  /** A finger moving across the photo, from one point to another. */
  function swipe(dx: number, dy: number): void {
    const target = dialog();
    const at = (type: string, x: number, y: number) =>
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y }));
    at('pointerdown', 200, 200);
    at('pointermove', 200 + dx / 2, 200 + dy / 2);
    at('pointermove', 200 + dx, 200 + dy);
    at('pointerup', 200 + dx, 200 + dy);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }

  it('opens as a modal dialog and keeps the page behind from scrolling', async () => {
    await show(0);

    expect(dialog().open).toBe(true);
    expect(dialog().matches(':modal')).toBe(true);
    expect(document.documentElement.style.overflow).toBe('hidden');

    fixture.destroy();
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('says which photo of how many it shows, and its labels', async () => {
    await show(2);

    await expect.element(page.getByText('3 / 3')).toBeVisible();
    await expect.element(page.getByText('Beach')).toBeVisible();
    await expect.element(page.getByText('Kite')).toBeVisible();

    await page.getByRole('button', { name: 'Next' }).click();
    await expect.element(page.getByText('1 / 3')).toBeVisible();
    await expect.element(page.getByText('Dakhla Club')).toBeVisible();
    expect(fixture.componentInstance.index()).toBe(0);
  });

  it('has no counter or arrows for a single photo', async () => {
    await show(0, [photo('only.webp')]);

    expect(document.querySelector('.lightbox-counter')).toBeNull();
    expect(page.getByRole('button', { name: 'Next' }).elements()).toHaveLength(0);
  });

  it('pages with a swipe and does not close on the click that ends it', async () => {
    await show(1);

    swipe(-120, 10);
    await vi.waitFor(() => expect(src()).toContain('c.webp'));
    swipe(120, -5);
    await vi.waitFor(() => expect(src()).toContain('b.webp'));
    expect(closed).toBe(0);
  });

  it('closes with a swipe down, but not with a short wiggle', async () => {
    await show(0);

    swipe(20, 30);
    expect(closed).toBe(0);
    await vi.waitFor(() => expect(src()).toContain('a.webp'));

    swipe(5, 180);
    expect(closed).toBe(1);
  });

  it('tells the page to close on Escape instead of only hiding itself', async () => {
    await show(0);

    const cancel = new Event('cancel', { cancelable: true });
    dialog().dispatchEvent(cancel);

    expect(cancel.defaultPrevented).toBe(true);
    expect(closed).toBe(1);
  });

  it('shows the last photo when the open one was deleted at the end', async () => {
    await show(2);

    fixture.componentRef.setInput('photos', PHOTOS.slice(0, 2));
    await fixture.whenStable();

    expect(src()).toContain('b.webp');
  });
});
