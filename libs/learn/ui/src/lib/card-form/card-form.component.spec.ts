import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto, LearnLanguage } from '@jost/models';
import { type CardText, CardFormComponent } from './card-form.component';

const EMPTY: CardText = { front: '', back: '', usage: null, example: null, labelIds: [] };
const LABELS: LearnLabelDto[] = [
  { id: 2, name: 'Food', color: 'mint' },
  { id: 5, name: 'Market', color: 'amber' },
];

describe('CardFormComponent', () => {
  function render(initial: CardText = EMPTY, cancellable = false, language: LearnLanguage = 'darija') {
    const fixture = TestBed.createComponent(CardFormComponent);
    fixture.componentRef.setInput('language', language);
    fixture.componentRef.setInput('initial', initial);
    fixture.componentRef.setInput('submitLabel', 'Save & next');
    fixture.componentRef.setInput('cancellable', cancellable);
    fixture.componentRef.setInput('labels', LABELS);
    const submitted: CardText[] = [];
    let cancelled = 0;
    fixture.componentInstance.submitted.subscribe(text => submitted.push(text));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    fixture.detectChanges();
    return { fixture, submitted, cancelled: () => cancelled };
  }

  it('names the word field after the language of the set, with its spelling where it has one', async () => {
    render(EMPTY, false, 'german');

    await expect.element(page.getByLabelText('German', { exact: true })).toBeVisible();
    expect(page.getByLabelText(/Arabizi/).elements()).toHaveLength(0);
  });

  it('sends the card trimmed, with empty extras as null', async () => {
    const { submitted } = render();

    await userEvent.fill(page.getByLabelText('Darija (Arabizi)'), '  salam  ');
    await userEvent.fill(page.getByLabelText('English'), 'hello');
    await userEvent.fill(page.getByLabelText('Example (optional)'), 'salam, labas?');
    await userEvent.click(page.getByRole('button', { name: 'Save & next' }));

    expect(submitted).toEqual([{ front: 'salam', back: 'hello', usage: null, example: 'salam, labas?', labelIds: [] }]);
  });

  it('says what is missing instead of sending', async () => {
    const { submitted } = render();

    await userEvent.click(page.getByRole('button', { name: 'Save & next' }));

    expect(submitted).toEqual([]);
    await expect.element(page.getByLabelText('Darija (Arabizi)')).toHaveAttribute('aria-invalid', 'true');
    await expect.element(page.getByText('Write the word as you hear it.')).toBeVisible();
    await expect.element(page.getByText('Write what it means.')).toBeVisible();
  });

  it('starts again from each new initial text, and keeps what was typed otherwise', async () => {
    const { fixture } = render();
    await userEvent.fill(page.getByLabelText('Darija (Arabizi)'), 'bzzaf');
    fixture.detectChanges();
    await expect.element(page.getByLabelText('Darija (Arabizi)')).toHaveValue('bzzaf');

    fixture.componentRef.setInput('initial', { ...EMPTY });
    fixture.detectChanges();
    await expect.element(page.getByLabelText('Darija (Arabizi)')).toHaveValue('');

    fixture.componentRef.setInput('initial', { front: 'wakha', back: 'okay', usage: 'agreeing', example: null, labelIds: [5] });
    fixture.detectChanges();
    await expect.element(page.getByLabelText('How it is used (optional)')).toHaveValue('agreeing');
    await expect.element(page.getByRole('checkbox', { name: 'Market' })).toBeChecked();
  });

  it('sends the labels ticked, starting from those it was given', async () => {
    const { submitted } = render({ front: 'khobz', back: 'bread', usage: null, example: null, labelIds: [5] });

    await expect.element(page.getByRole('group', { name: 'Labels' })).toBeVisible();
    await userEvent.click(page.getByRole('checkbox', { name: 'Food' }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Market' }));
    await userEvent.click(page.getByRole('button', { name: 'Save & next' }));

    expect(submitted).toEqual([{ front: 'khobz', back: 'bread', usage: null, example: null, labelIds: [2] }]);
  });

  it('can be cancelled when changing a card that exists', async () => {
    const { cancelled } = render({ front: 'wakha', back: 'okay', usage: null, example: null, labelIds: [] }, true);

    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));

    expect(cancelled()).toBe(1);
  });
});
