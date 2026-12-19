import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { type SwipeDirection, SwipeCardComponent } from './swipe-card.component';

@Component({
  imports: [SwipeCardComponent],
  template: `
    <jost-swipe-card [canGoBack]="canGoBack()" [canGoNext]="canGoNext()" [behind]="behind()" [hint]="hint()" (swiped)="swipes.push($event)">
      <p>shukran</p>
    </jost-swipe-card>
  `,
})
class HostComponent {
  readonly canGoBack = signal(true);
  readonly canGoNext = signal(true);
  readonly behind = signal(3);
  readonly hint = signal(false);
  readonly swipes: SwipeDirection[] = [];
}

describe('SwipeCardComponent', () => {
  // A test that asks for less motion must not take it from the next ones
  afterEach(() => vi.restoreAllMocks());

  function render(setup: (host: HostComponent) => void = () => undefined) {
    const fixture = TestBed.createComponent(HostComponent);
    setup(fixture.componentInstance);
    fixture.detectChanges();
    const card = document.querySelector<HTMLElement>('jost-swipe-card .card');
    if (!card) throw new Error('No card');
    return { host: fixture.componentInstance, card, fixture };
  }

  /** A finger on the card: down, along the way in steps, up; `ms` from touch to lift. */
  function drag(card: HTMLElement, dx: number, { dy = 0, ms = 400, pointerType = 'touch', lift = true } = {}) {
    const at = (x: number, y: number, time: number) => ({
      clientX: 200 + x,
      clientY: 200 + y,
      pointerId: 7,
      isPrimary: true,
      pointerType,
      bubbles: true,
      timeStamp: time,
    });
    const start = performance.now();
    card.dispatchEvent(new PointerEvent('pointerdown', at(0, 0, start)));
    for (const step of [0.25, 0.5, 0.75, 1]) card.dispatchEvent(new PointerEvent('pointermove', at(dx * step, dy * step, start)));
    if (!lift) return;
    // timeStamp cannot be set on a made-up event, so the speed comes from a pause
    const up = new PointerEvent('pointerup', at(dx, dy, start));
    if (ms > 0) {
      vi.spyOn(up, 'timeStamp', 'get').mockReturnValue(start + ms);
    }
    card.dispatchEvent(up);
  }

  it('follows the finger and tilts with it, before it is let go', () => {
    const { card, fixture } = render();

    drag(card, -60, { lift: false });
    fixture.detectChanges();

    expect(card.style.transform).toBe('translateX(-60px) rotate(-3deg)');
  });

  it('brings the next card past the threshold to the left, the one before to the right', async () => {
    const { host, card } = render();

    drag(card, -120);
    await vi.waitFor(() => expect(host.swipes).toEqual(['next']));
    drag(card, 120);
    await vi.waitFor(() => expect(host.swipes).toEqual(['next', 'back']));
  });

  it('counts a short flick, but not a short slow pull, which springs back', async () => {
    const { host, card, fixture } = render();

    drag(card, -50, { ms: 1000 });
    fixture.detectChanges();
    expect(card.style.transform).toBe('');
    drag(card, -50, { ms: 40 });

    await vi.waitFor(() => expect(host.swipes).toEqual(['next']));
  });

  it('tells the swipe at once, and flies a picture of the card out over the next one', async () => {
    const { host, card } = render();

    drag(card, -120);

    expect(host.swipes).toEqual(['next']);
    expect(card.style.transform).toBe('');
    const picture = document.querySelector<HTMLElement>('jost-swipe-card .leaving');
    expect(picture?.inert).toBe(true);
    expect(picture?.getAttribute('aria-hidden')).toBe('true');
    expect(picture?.textContent).toContain('shukran');
    await vi.waitFor(() => expect(document.querySelector('jost-swipe-card .leaving')).toBeNull());
  });

  it('can go while a card flies out, without errors', async () => {
    const errors = vi.spyOn(console, 'error');
    const warnings = vi.spyOn(console, 'warn');
    const { card, fixture } = render();

    drag(card, -120);
    fixture.destroy();
    await new Promise(resolve => setTimeout(resolve, 300));

    expect(errors).not.toHaveBeenCalled();
    expect(warnings).not.toHaveBeenCalled();
  });

  it('counts a card held sideways, however the finger drifts up or down after', () => {
    const { host, card } = render();

    drag(card, -150, { dy: -90 });

    expect(host.swipes).toEqual(['next']);
  });

  it('leaves scrolling to the page: a move mostly up or down does nothing', async () => {
    const { host, card, fixture } = render();

    drag(card, -90, { dy: 200 });
    fixture.detectChanges();

    expect(card.style.transform).toBe('');
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(host.swipes).toEqual([]);
  });

  it('only gives a little towards a card that is not there, and comes back', async () => {
    const { host, card, fixture } = render(h => h.canGoBack.set(false));

    drag(card, 120, { lift: false });
    fixture.detectChanges();
    expect(card.style.transform).toBe('translateX(30px) rotate(1.5deg)');
    card.dispatchEvent(new PointerEvent('pointerup', { clientX: 320, clientY: 200, pointerId: 7, pointerType: 'touch', bubbles: true }));

    await new Promise(resolve => setTimeout(resolve, 300));
    expect(host.swipes).toEqual([]);
  });

  it('only gives a little to the left while moving on is closed, and comes back', async () => {
    const { host, card, fixture } = render(h => h.canGoNext.set(false));

    drag(card, -120, { lift: false });
    fixture.detectChanges();
    expect(card.style.transform).toBe('translateX(-30px) rotate(-1.5deg)');
    card.dispatchEvent(new PointerEvent('pointerup', { clientX: 80, clientY: 200, pointerId: 7, pointerType: 'touch', bubbles: true }));

    await new Promise(resolve => setTimeout(resolve, 300));
    expect(host.swipes).toEqual([]);
  });

  it('is not dragged with a mouse, which selects text instead', async () => {
    const { host, card } = render();

    drag(card, -120, { pointerType: 'mouse' });

    await new Promise(resolve => setTimeout(resolve, 300));
    expect(host.swipes).toEqual([]);
  });

  it('springs back when the browser takes the touch over', () => {
    const { card, fixture } = render();

    drag(card, -60, { lift: false });
    card.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 7, pointerType: 'touch', bubbles: true }));
    fixture.detectChanges();

    expect(card.style.transform).toBe('');
  });

  it('swipes at once, without flying out, for users who asked for less motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const { host, card } = render();

    drag(card, -120);

    expect(host.swipes).toEqual(['next']);
  });

  it('shows up to two of the cards still to come behind it, drawn only', async () => {
    const { host, fixture } = render();
    const layers = () => document.querySelectorAll('jost-swipe-card .layer');

    expect(layers()).toHaveLength(2);
    expect([...layers()].every(layer => layer.getAttribute('aria-hidden') === 'true')).toBe(true);
    host.behind.set(1);
    fixture.detectChanges();
    expect(layers()).toHaveLength(1);
    host.behind.set(0);
    fixture.detectChanges();
    expect(layers()).toHaveLength(0);

    await expect.element(page.getByText('shukran')).toBeVisible();
  });

  it('stops the nudge for good once a finger is on the card, so the card follows it', () => {
    const { card, fixture } = render(h => h.hint.set(true));
    const element = document.querySelector('jost-swipe-card');

    card.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, clientY: 200, pointerId: 7, isPrimary: true, pointerType: 'touch', bubbles: true }));
    fixture.detectChanges();

    expect(element?.classList.contains('hint')).toBe(false);
  });

  it('marks itself for the nudge while the hint is on', () => {
    const { host, fixture } = render(h => h.hint.set(true));
    const element = document.querySelector('jost-swipe-card');

    expect(element?.classList.contains('hint')).toBe(true);
    host.hint.set(false);
    fixture.detectChanges();
    expect(element?.classList.contains('hint')).toBe(false);
  });
});
