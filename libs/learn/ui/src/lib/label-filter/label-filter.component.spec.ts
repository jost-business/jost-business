import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto } from '@jost/models';
import { LabelFilterComponent } from './label-filter.component';

const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
];

describe('LabelFilterComponent', () => {
  function render(selected: number[]) {
    const fixture = TestBed.createComponent(LabelFilterComponent);
    fixture.componentRef.setInput('labels', LABELS);
    fixture.componentRef.setInput('selected', selected);
    const changed: number[][] = [];
    fixture.componentInstance.changed.subscribe(ids => changed.push(ids));
    fixture.detectChanges();
    return changed;
  }

  it('shows all when nothing is chosen', async () => {
    render([]);

    const group = page.getByRole('group', { name: 'Show labels' });
    await expect.element(group.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await expect.element(group.getByRole('button', { name: 'Food & drink' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('adds and takes away labels, in id order', async () => {
    const changed = render([3]);
    await expect.element(page.getByRole('button', { name: 'Food & drink' })).toHaveAttribute('aria-pressed', 'true');
    await expect.element(page.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(page.getByRole('button', { name: 'Shopping & souk' }));
    await userEvent.click(page.getByRole('button', { name: 'Food & drink' }));

    expect(changed).toEqual([[2, 3], []]);
  });

  it('clears the choice with All', async () => {
    const changed = render([2, 3]);

    await userEvent.click(page.getByRole('button', { name: 'All' }));

    expect(changed).toEqual([[]]);
  });
});
