import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { type CardFaceItem, CardFaceComponent } from './card-face.component';

const CARD: CardFaceItem = { language: 'darija', front: 'ghali bzaf', back: "It's too expensive", usage: 'When haggling', example: 'Had chi ghali bzaf!' };

describe('CardFaceComponent', () => {
  function render(card: CardFaceItem, revealed: boolean) {
    const fixture = TestBed.createComponent(CardFaceComponent);
    fixture.componentRef.setInput('card', card);
    fixture.componentRef.setInput('revealed', revealed);
    let played = 0;
    fixture.componentInstance.played.subscribe(() => played++);
    fixture.detectChanges();
    return { fixture, played: () => played };
  }

  it('shows the Darija word to hear, and keeps the answer back', async () => {
    const { played } = render(CARD, false);

    await expect.element(page.getByText('ghali bzaf')).toHaveAttribute('lang', 'ary-Latn');
    expect(page.getByText("It's too expensive").elements()).toHaveLength(0);

    await userEvent.click(page.getByRole('button', { name: 'Play' }));
    expect(played()).toBe(1);
  });

  it('shows the answer once revealed and moves the keyboard to it', async () => {
    const { fixture } = render(CARD, false);

    fixture.componentRef.setInput('revealed', true);
    await fixture.whenStable();

    const back = page.getByText("It's too expensive");
    await expect.element(back).toHaveAttribute('lang', 'en');
    await expect.element(page.getByText('When haggling')).toBeVisible();
    await expect.element(page.getByText('Had chi ghali bzaf!')).toHaveAttribute('lang', 'ary-Latn');
    expect(document.activeElement?.contains(back.element())).toBe(true);
  });

  it('keeps the Play button a flat pill on a card higher than its content', async () => {
    render(CARD, false);
    const play = page.getByRole('button', { name: 'Play' });
    await expect.element(play).toBeVisible();

    // min-height is 3rem: stretched by the card it grew to an oval
    const { height } = play.element().getBoundingClientRect();
    expect(height).toBeLessThanOrEqual(3 * parseFloat(getComputedStyle(document.documentElement).fontSize) + 1);
  });

  it('leaves out usage and example when the card has none', async () => {
    render({ ...CARD, usage: null, example: null }, true);

    await expect.element(page.getByText("It's too expensive")).toBeVisible();
    expect(page.getByText('When haggling').elements()).toHaveLength(0);
  });
});
