import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { moveHandle, type WaveformRange, WaveformComponent } from './waveform.component';

describe('WaveformComponent', () => {
  function render(range: WaveformRange = { startMs: 1000, endMs: 2000 }, durationMs = 10_000) {
    const fixture = TestBed.createComponent(WaveformComponent);
    fixture.componentRef.setInput(
      'peaks',
      Array.from({ length: 200 }, (_, index) => (index % 10) / 10),
    );
    fixture.componentRef.setInput('durationMs', durationMs);
    fixture.componentRef.setInput('range', range);
    const changes: WaveformRange[] = [];
    // The parent keeps the range: each change comes back in, as the store would do it
    fixture.componentInstance.rangeChanged.subscribe(change => {
      changes.push(change);
      fixture.componentRef.setInput('range', change);
    });
    fixture.detectChanges();
    return { fixture, changes };
  }

  it('shows the range as two sliders read out in seconds', async () => {
    render();

    const start = page.getByRole('slider', { name: 'Start' });
    await expect.element(start).toHaveAttribute('aria-valuenow', '1000');
    await expect.element(start).toHaveAttribute('aria-valuetext', '1.00 s');
    await expect.element(page.getByRole('slider', { name: 'End' })).toHaveAttribute('aria-valuetext', '2.00 s');
    await expect.element(page.getByText('1.00 s – 2.00 s (1.00 s)')).toBeVisible();
  });

  it('moves a handle with the arrow keys by 10 ms, with Shift by 100 ms', async () => {
    const { changes } = render();

    await userEvent.click(page.getByRole('slider', { name: 'Start' }));
    changes.length = 0;
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    await userEvent.keyboard('{PageUp}');

    expect(changes).toEqual([
      { startMs: 1010, endMs: 2000 },
      { startMs: 910, endMs: 2000 },
      // A second on, closer than 0.2 s to the end: the end moves along
      { startMs: 1910, endMs: 2110 },
    ]);
    await expect.element(page.getByRole('slider', { name: 'Start' })).toHaveAttribute('aria-valuetext', '1.91 s');
  });

  it('pushes the other handle along instead of making the range too short', async () => {
    const { changes } = render();

    page.getByRole('slider', { name: 'Start' }).element().focus();
    await userEvent.keyboard('{End}');

    expect(changes.at(-1)).toEqual({ startMs: 9800, endMs: 10_000 });
  });

  it('drags a handle with the pointer', async () => {
    const { changes } = render();
    const track = page.getByRole('slider', { name: 'End' }).element().parentElement as HTMLElement;
    const width = track.getBoundingClientRect().width;

    await userEvent.dragAndDrop(page.getByRole('slider', { name: 'End' }), page.elementLocator(track), {
      targetPosition: { x: width * 0.5, y: 10 },
    });

    expect(changes.at(-1)?.startMs).toBe(1000);
    expect(changes.at(-1)?.endMs).toBeGreaterThan(4800);
    expect(changes.at(-1)?.endMs).toBeLessThan(5200);
  });

  it('moves the whole range to where the waveform is clicked', async () => {
    const { changes } = render();
    const track = page.getByRole('slider', { name: 'End' }).element().parentElement as HTMLElement;
    const width = track.getBoundingClientRect().width;

    await userEvent.click(page.elementLocator(track), { position: { x: width * 0.8, y: 10 } });

    const last = changes.at(-1) as WaveformRange;
    expect(last.endMs - last.startMs).toBe(1000);
    expect(last.startMs).toBeGreaterThan(7300);
    expect(last.startMs).toBeLessThan(7700);
  });

  it('explains the handles to screen readers and stays put while locked', async () => {
    const { fixture, changes } = render();
    fixture.componentRef.setInput('describedBy', 'hint');
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();

    const start = page.getByRole('slider', { name: 'Start' });
    await expect.element(start).toHaveAttribute('aria-describedby', 'hint');
    await expect.element(start).toHaveAttribute('aria-disabled', 'true');
    start.element().focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(changes).toEqual([]);
  });

  it('keeps every range within the recording and the length of a clip', () => {
    const range = { startMs: 1000, endMs: 2000 };
    expect(moveHandle(range, 'start', -500, 10_000)).toEqual({ startMs: 0, endMs: 2000 });
    expect(moveHandle(range, 'end', 1100, 10_000)).toEqual({ startMs: 900, endMs: 1100 });
    expect(moveHandle(range, 'end', 30_000, 60_000)).toEqual({ startMs: 15_000, endMs: 30_000 });
    expect(moveHandle(range, 'start', 9950, 10_000)).toEqual({ startMs: 9800, endMs: 10_000 });
  });
});
