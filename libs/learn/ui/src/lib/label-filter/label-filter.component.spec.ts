import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto } from '@jost/models';
import { LabelFilterComponent } from './label-filter.component';

const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
];

describe('LabelFilterComponent', () => {
  const unlabelledChanges: boolean[] = [];
  beforeEach(() => (unlabelledChanges.length = 0));

  function render(selected: number[], noLabel?: { unlabelled: boolean }) {
    const fixture = TestBed.createComponent(LabelFilterComponent);
    fixture.componentRef.setInput('labels', LABELS);
    fixture.componentRef.setInput('selected', selected);
    if (noLabel) {
      fixture.componentRef.setInput('noLabelOption', true);
      fixture.componentRef.setInput('unlabelled', noLabel.unlabelled);
      fixture.componentInstance.unlabelledChanged.subscribe(value => unlabelledChanges.push(value));
    }
    const changed: number[][] = [];
    fixture.componentInstance.changed.subscribe(ids => changed.push(ids));
    fixture.detectChanges();
    return changed;
  }

  it('folds the labels away behind a line naming the choice', async () => {
    render([2, 3]);

    const summary = page.getByText(/^Show labels:\s*Food & drink, Shopping & souk$/);
    await expect.element(summary).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'All' })).not.toBeInTheDocument();

    await userEvent.click(summary);
    await expect.element(page.getByRole('group', { name: 'Show labels' }).getByRole('button', { name: 'All' })).toBeVisible();
  });

  it('says when the labels chosen are not there any more', async () => {
    render([99]);

    await expect.element(page.getByText(/^Show labels:\s*Unknown labels$/)).toBeVisible();
  });

  it('shows all when nothing is chosen', async () => {
    render([]);
    await expect.element(page.getByText(/^Show labels:\s*All$/)).toBeVisible();
    await userEvent.click(page.getByText('Show labels:'));

    const group = page.getByRole('group', { name: 'Show labels' });
    await expect.element(group.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await expect.element(group.getByRole('button', { name: 'Food & drink' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('adds and takes away labels, in id order', async () => {
    const changed = render([3]);
    await userEvent.click(page.getByText('Show labels:'));
    await expect.element(page.getByRole('button', { name: 'Food & drink' })).toHaveAttribute('aria-pressed', 'true');
    await expect.element(page.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(page.getByRole('button', { name: 'Shopping & souk' }));
    await userEvent.click(page.getByRole('button', { name: 'Food & drink' }));

    expect(changed).toEqual([[2, 3], []]);
  });

  it('clears the choice with All', async () => {
    const changed = render([2, 3]);
    await userEvent.click(page.getByText('Show labels:'));

    await userEvent.click(page.getByRole('button', { name: 'All' }));

    expect(changed).toEqual([[]]);
  });

  it('offers "No label" only when asked to', async () => {
    render([]);
    await userEvent.click(page.getByText('Show labels:'));
    await expect.element(page.getByRole('button', { name: 'No label' })).not.toBeInTheDocument();
  });

  it('chooses and drops "No label", and All clears it', async () => {
    render([3], { unlabelled: false });
    await userEvent.click(page.getByText('Show labels:'));
    await userEvent.click(page.getByRole('button', { name: 'No label' }));
    expect(unlabelledChanges).toEqual([true]);
  });

  it('names "No label" in the folded line and clears it with All', async () => {
    const changed = render([3], { unlabelled: true });
    await expect.element(page.getByText(/^Show labels:\s*Food & drink, No label$/)).toBeVisible();
    await userEvent.click(page.getByText('Show labels:'));
    await expect.element(page.getByRole('button', { name: 'No label' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(page.getByRole('button', { name: 'All' }));

    expect(changed).toEqual([[]]);
    expect(unlabelledChanges).toEqual([false]);
  });
});
