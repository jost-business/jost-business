import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto } from '@jost/models';
import { type LabelChoice, LabelPickerComponent } from './label-picker.component';

const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
  { id: 5, name: 'Questions', color: 'slate' },
];

describe('LabelPickerComponent', () => {
  function render(inputs: { labels?: LearnLabelDto[]; selected?: number[]; partly?: number[] } = {}) {
    const fixture = TestBed.createComponent(LabelPickerComponent);
    fixture.componentRef.setInput('labels', inputs.labels ?? LABELS);
    if (inputs.selected) fixture.componentRef.setInput('selected', inputs.selected);
    if (inputs.partly) fixture.componentRef.setInput('partly', inputs.partly);
    const changes: LabelChoice[] = [];
    fixture.componentInstance.changed.subscribe(change => changes.push(change));
    fixture.detectChanges();
    return { fixture, changes };
  }

  const box = (name: string) => page.getByRole('group', { name: 'Labels' }).getByRole('checkbox', { name });

  it('ticks and unticks labels, sending them in order after each click', async () => {
    const { changes } = render({ selected: [3] });
    await expect.element(box('Food & drink')).toBeChecked();

    await userEvent.click(box('Questions'));
    await userEvent.click(box('Shopping & souk'));
    await userEvent.click(box('Food & drink'));

    expect(changes.map(change => change.selected)).toEqual([
      [3, 5],
      [2, 3, 5],
      [2, 5],
    ]);
  });

  it('shows a label some have as half ticked, and leaves it so until it is clicked', async () => {
    const { changes } = render({ selected: [3], partly: [2] });
    await expect.element(box('Shopping & souk')).toBePartiallyChecked();

    await userEvent.click(box('Questions'));
    expect(changes.at(-1)).toEqual({ selected: [3, 5], partly: [2] });
    await expect.element(box('Shopping & souk')).toBePartiallyChecked();

    // First for all, then for none
    await userEvent.click(box('Shopping & souk'));
    expect(changes.at(-1)).toEqual({ selected: [2, 3, 5], partly: [] });
    await userEvent.click(box('Shopping & souk'));
    expect(changes.at(-1)).toEqual({ selected: [3, 5], partly: [] });
    await expect.element(box('Shopping & souk')).not.toBeChecked();
  });

  it('starts again from what the parent gives', async () => {
    const { fixture } = render({ selected: [3] });
    await userEvent.click(box('Questions'));

    fixture.componentRef.setInput('selected', [2]);
    fixture.detectChanges();

    await expect.element(box('Shopping & souk')).toBeChecked();
    await expect.element(box('Questions')).not.toBeChecked();
  });

  it('says where labels are made when there are none', async () => {
    render({ labels: [] });

    await expect.element(page.getByText('No labels yet. Make them under "Manage labels" on the Capture page.')).toBeVisible();
  });
});
