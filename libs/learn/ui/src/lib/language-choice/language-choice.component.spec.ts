import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnLanguage } from '@jost/models';
import { LanguageChoiceComponent } from './language-choice.component';

describe('LanguageChoiceComponent', () => {
  function render(inputs: Partial<{ learns: LearnLanguage[]; changing: LearnLanguage | null; error: string | null }> = {}) {
    const fixture = TestBed.createComponent(LanguageChoiceComponent);
    fixture.componentRef.setInput('learns', inputs.learns ?? ['darija']);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    const joined: LearnLanguage[] = [];
    const left: LearnLanguage[] = [];
    fixture.componentInstance.joined.subscribe(language => joined.push(language));
    fixture.componentInstance.left.subscribe(language => left.push(language));
    fixture.detectChanges();
    return { fixture, joined, left };
  }

  it('ticks the languages learned and joins another', async () => {
    const { joined } = render();

    const group = page.getByRole('group', { name: 'Languages you learn' });
    await expect.element(group.getByRole('checkbox', { name: 'Darija' })).toBeChecked();
    await userEvent.click(group.getByRole('checkbox', { name: 'German' }));

    expect(joined).toEqual(['german']);
    // Ticked once it is saved, not before
    await expect.element(group.getByRole('checkbox', { name: 'German' })).not.toBeChecked();
  });

  it('shows a change once it is saved', async () => {
    const { fixture } = render();

    fixture.componentRef.setInput('learns', ['darija', 'german']);
    fixture.detectChanges();

    await expect.element(page.getByRole('checkbox', { name: 'German' })).toBeChecked();
  });

  it('leaves a language while another stays', async () => {
    const { left } = render({ learns: ['darija', 'german'] });

    await userEvent.click(page.getByRole('checkbox', { name: 'German' }));

    expect(left).toEqual(['german']);
  });

  it('keeps the last language and says why', async () => {
    render();

    const darija = page.getByRole('checkbox', { name: 'Darija' });
    await expect.element(darija).toBeDisabled();
    await expect.element(darija).toHaveAccessibleDescription('You learn at least one language.');
    await expect.element(page.getByRole('checkbox', { name: 'German' })).toBeEnabled();
  });

  it('lets every box wait while a change is saved, keeping the focus where it is', async () => {
    const { fixture, joined, left } = render({ learns: ['darija'] });
    const german = page.getByRole('checkbox', { name: 'German' });
    await userEvent.click(german);
    fixture.componentRef.setInput('changing', 'german');
    fixture.detectChanges();

    await expect.element(german).toHaveAttribute('aria-disabled', 'true');
    await expect.element(german).toHaveFocus();
    // Pressed again while it waits: nothing more is sent
    await userEvent.keyboard(' ');
    await expect.element(german).not.toBeChecked();
    expect(joined).toEqual(['german']);
    expect(left).toEqual([]);

    fixture.componentRef.setInput('changing', null);
    fixture.componentRef.setInput('learns', ['darija', 'german']);
    fixture.detectChanges();
    await expect.element(german).toBeChecked();
    await expect.element(german).toHaveFocus();
  });

  it('says why a change failed', async () => {
    render({ error: 'Keep at least one language' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('Not changed: Keep at least one language');
  });
});
