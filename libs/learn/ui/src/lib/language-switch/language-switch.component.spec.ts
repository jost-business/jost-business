import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnLanguage } from '@jost/models';
import { LanguageSwitchComponent } from './language-switch.component';

describe('LanguageSwitchComponent', () => {
  function render(chosen: LearnLanguage | null = 'darija', saving = false) {
    const fixture = TestBed.createComponent(LanguageSwitchComponent);
    fixture.componentRef.setInput('languages', ['darija', 'german']);
    fixture.componentRef.setInput('chosen', chosen);
    fixture.componentRef.setInput('saving', saving);
    const chosenLanguages: LearnLanguage[] = [];
    fixture.componentInstance.languageChosen.subscribe(language => chosenLanguages.push(language));
    fixture.detectChanges();
    return { fixture, chosenLanguages };
  }

  it('shows each language by name, the chosen one pressed', async () => {
    render();

    await expect.element(page.getByRole('group', { name: 'Language' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Darija' })).toHaveAttribute('aria-pressed', 'true');
    await expect.element(page.getByRole('button', { name: 'German' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('asks for another language, not for the one already chosen', async () => {
    const { chosenLanguages } = render();

    await userEvent.click(page.getByRole('button', { name: 'Darija' }));
    await userEvent.click(page.getByRole('button', { name: 'German' }));

    expect(chosenLanguages).toEqual(['german']);
    // Shown as chosen only once the page says so
    await expect.element(page.getByRole('button', { name: 'German' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('takes no other choice while one is being saved', async () => {
    const { chosenLanguages } = render('darija', true);

    // Playwright waits for an aria-disabled button to be enabled: a plain click, as a quick tap would be
    (page.getByRole('button', { name: 'German' }).element() as HTMLButtonElement).click();

    expect(chosenLanguages).toEqual([]);
    await expect.element(page.getByRole('group', { name: 'Language' })).toHaveAttribute('aria-busy', 'true');
  });
});
