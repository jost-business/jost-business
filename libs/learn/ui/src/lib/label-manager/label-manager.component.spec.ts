import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto, LearnLabelInput } from '@jost/models';
import { LabelManagerComponent } from './label-manager.component';

const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
];

describe('LabelManagerComponent', () => {
  function render() {
    const fixture = TestBed.createComponent(LabelManagerComponent);
    fixture.componentRef.setInput('labels', LABELS);
    const created: LearnLabelInput[] = [];
    const edited: { id: number; changes: LearnLabelInput }[] = [];
    const deleted: { id: number }[] = [];
    fixture.componentInstance.created.subscribe(label => created.push(label));
    fixture.componentInstance.edited.subscribe(change => edited.push(change));
    fixture.componentInstance.deleted.subscribe(change => deleted.push(change));
    fixture.detectChanges();
    return { fixture, created, edited, deleted };
  }

  /** The parent saves: busy, then done, maybe with an error. */
  async function answer(fixture: ReturnType<typeof render>['fixture'], error: string | null = null) {
    fixture.componentRef.setInput('busy', true);
    await fixture.whenStable();
    fixture.componentRef.setInput('error', error);
    fixture.componentRef.setInput('busy', false);
    await fixture.whenStable();
  }

  it('makes a new label with a name and a colour, and empties the form once saved', async () => {
    const { fixture, created } = render();

    await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), '  Animals ');
    await userEvent.click(page.getByRole('radio', { name: 'Olive' }));
    await userEvent.click(page.getByRole('button', { name: 'Add label' }));

    expect(created).toEqual([{ name: 'Animals', color: 'olive' }]);
    await answer(fixture);
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('');
    await expect.element(page.getByRole('textbox', { name: 'Name' })).not.toHaveAttribute('aria-invalid', 'true');
    await expect.element(page.getByText('Give the label a name.')).not.toBeInTheDocument();
    await expect.element(page.getByRole('radio', { name: 'Mint' })).toBeChecked();
  });

  it('keeps what was typed when the label could not be made', async () => {
    const { fixture } = render();

    await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), 'Food & Drink');
    await userEvent.click(page.getByRole('button', { name: 'Add label' }));
    await answer(fixture, 'A label with this name exists');

    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Food & Drink');
  });

  it('wants a name', async () => {
    const { created } = render();

    await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), '   ');
    await userEvent.click(page.getByRole('button', { name: 'Add label' }));

    expect(created).toEqual([]);
    await expect.element(page.getByText('Give the label a name.')).toBeVisible();
  });

  it('renames and recolours a label in place, then gives the keyboard back to Edit', async () => {
    const { fixture, edited } = render();

    await userEvent.click(page.getByRole('button', { name: 'Edit Shopping & souk' }));
    const name = page.getByRole('textbox', { name: 'Name' }).first();
    await expect.element(name).toHaveFocus();
    await expect.element(page.getByRole('radio', { name: 'Coral' }).first()).toBeChecked();
    await userEvent.fill(name, 'Bazaar');
    await userEvent.click(page.getByRole('radio', { name: 'Amber' }).first());
    await userEvent.click(page.getByRole('button', { name: 'Save' }));

    expect(edited).toEqual([{ id: 2, changes: { name: 'Bazaar', color: 'amber' } }]);
    await answer(fixture);
    await expect.element(page.getByRole('button', { name: 'Edit Shopping & souk' })).toHaveFocus();
  });

  it('asks before deleting and says the recordings stay', async () => {
    const { deleted } = render();

    await userEvent.click(page.getByRole('button', { name: 'Delete Food & drink' }));
    const dialog = page.getByRole('dialog', { name: 'Delete the label "Food & drink"?' });
    await expect.element(dialog.getByText('The recordings stay; they only lose this label.')).toBeVisible();
    await expect.element(dialog.getByRole('button', { name: 'Keep it' })).toHaveFocus();
    await userEvent.click(dialog.getByRole('button', { name: 'Keep it' }));
    expect(deleted).toEqual([]);

    await userEvent.click(page.getByRole('button', { name: 'Delete Food & drink' }));
    await userEvent.click(page.getByRole('button', { name: 'Delete', exact: true }));
    expect(deleted).toEqual([{ id: 3 }]);
    await expect.element(page.getByRole('heading', { name: 'New label' })).toHaveFocus();
  });
});
