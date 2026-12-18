import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { type CardListItem, CardListComponent } from './card-list.component';

const CARD: CardListItem = { id: 'a', language: 'darija', front: 'bzzaf', back: 'a lot', startMs: 1300, endMs: 2050, clipUrl: '/api/learn/clips/a-1.m4a' };

describe('CardListComponent', () => {
  function render(cards: CardListItem[], editingId: string | null = null) {
    const fixture = TestBed.createComponent(CardListComponent);
    fixture.componentRef.setInput('cards', cards);
    fixture.componentRef.setInput('editingId', editingId);
    const played: { url: string }[] = [];
    const chosen: CardListItem[] = [];
    const deleted: { id: string }[] = [];
    fixture.componentInstance.played.subscribe(event => played.push(event));
    fixture.componentInstance.chosen.subscribe(card => chosen.push(card));
    fixture.componentInstance.deleted.subscribe(event => deleted.push(event));
    fixture.detectChanges();
    return { fixture, played, chosen, deleted };
  }

  it('shows each card with its range, to play and to change', async () => {
    const { played, chosen } = render([CARD]);

    await expect.element(page.getByText('1.30–2.05 s')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Play bzzaf' }));
    await userEvent.click(page.getByRole('button', { name: 'Edit bzzaf' }));

    expect(played).toEqual([{ url: CARD.clipUrl }]);
    expect(chosen).toEqual([CARD]);
  });

  it('marks the card being changed', async () => {
    render([CARD], 'a');

    await expect.element(page.getByRole('button', { name: 'Edit bzzaf' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Edit bzzaf' })).toHaveAttribute('aria-current', 'true');
  });

  it('asks before deleting', async () => {
    const { deleted } = render([CARD]);

    await userEvent.click(page.getByRole('button', { name: 'Delete bzzaf' }));
    const dialog = page.getByRole('dialog', { name: 'Delete "bzzaf"?' });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByRole('button', { name: 'Keep it' })).toHaveFocus();
    await userEvent.click(dialog.getByRole('button', { name: 'Keep it' }));
    expect(deleted).toEqual([]);

    await userEvent.click(page.getByRole('button', { name: 'Delete bzzaf' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    expect(deleted).toEqual([{ id: 'a' }]);
  });

  it('says what to do when there are no cards', async () => {
    render([]);

    await expect.element(page.getByText('No cards yet. Mark a word above and save it.')).toBeVisible();
  });
});
