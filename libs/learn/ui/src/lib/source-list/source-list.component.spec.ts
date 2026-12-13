import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { SourceDetails } from '../source-details-form/source-details-form.component';
import { type SourceListItem, SourceListComponent } from './source-list.component';

const SOURCE: SourceListItem = {
  id: 's1',
  title: 'Excuse me',
  reelUrl: 'https://www.instagram.com/reel/abc',
  creator: 'darija.daily',
  createdAt: new Date('2026-12-13T10:00:00Z'),
  durationMs: 83_000,
  cardCount: 3,
  doneAt: null,
};

describe('SourceListComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  function render(sources: SourceListItem[]) {
    const fixture = TestBed.createComponent(SourceListComponent);
    fixture.componentRef.setInput('sources', sources);
    const edited: { id: string; changes: SourceDetails }[] = [];
    const deleted: { id: string }[] = [];
    fixture.componentInstance.edited.subscribe(change => edited.push(change));
    fixture.componentInstance.deleted.subscribe(change => deleted.push(change));
    fixture.detectChanges();
    return { fixture, edited, deleted };
  }

  it('shows each recording with what it is and how far it got', async () => {
    render([SOURCE]);

    await expect.element(page.getByRole('heading', { name: 'Excuse me' })).toBeVisible();
    await expect.element(page.getByText('13 Dec 2026 · 1:23 · 3 cards · darija.daily')).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Open the reel' })).toHaveAttribute('href', SOURCE.reelUrl);
    await expect.element(page.getByRole('link', { name: 'Mark words in Excuse me' })).toHaveAttribute('href', '/s1');
  });

  it('offers the cards of a done recording instead of marking', async () => {
    render([{ ...SOURCE, doneAt: new Date('2026-12-13T12:00:00Z') }]);

    await expect.element(page.getByText('13 Dec 2026 · 1:23 · 3 cards · darija.daily · done')).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Cards of Excuse me' })).toHaveAttribute('href', '/s1');
    await expect.element(page.getByRole('link', { name: 'Mark words in Excuse me' })).not.toBeInTheDocument();
  });

  it('says what to do when there is nothing yet', async () => {
    render([]);

    await expect.element(page.getByText('No recordings yet. Record a tab or choose a file above.')).toBeVisible();
  });

  it('edits a recording in place, and closes once the parent has saved it', async () => {
    const { fixture, edited } = render([SOURCE]);

    await userEvent.click(page.getByRole('button', { name: 'Edit Excuse me' }));
    await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveFocus();
    await userEvent.fill(page.getByRole('textbox', { name: 'Title' }), 'Smahli');
    await userEvent.click(page.getByRole('button', { name: 'Save' }));

    expect(edited).toEqual([{ id: 's1', changes: { title: 'Smahli', reelUrl: SOURCE.reelUrl, creator: 'darija.daily' } }]);
    // The parent saves: busy, then done
    fixture.componentRef.setInput('busy', true);
    await fixture.whenStable();
    await expect.element(page.getByRole('textbox', { name: 'Title' })).toBeVisible();
    fixture.componentRef.setInput('busy', false);
    await fixture.whenStable();

    await expect.element(page.getByRole('button', { name: 'Edit Excuse me' })).toHaveFocus();
  });

  it('keeps an edit open with what was typed when saving failed', async () => {
    const { fixture } = render([SOURCE]);

    await userEvent.click(page.getByRole('button', { name: 'Edit Excuse me' }));
    await userEvent.fill(page.getByRole('textbox', { name: 'Title' }), 'Smahli');
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    fixture.componentRef.setInput('busy', true);
    await fixture.whenStable();
    fixture.componentRef.setInput('error', 'No connection to the server');
    fixture.componentRef.setInput('busy', false);
    await fixture.whenStable();

    await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Smahli');
  });

  it('gives the keyboard back to Edit when an edit is cancelled', async () => {
    render([SOURCE]);

    await userEvent.click(page.getByRole('button', { name: 'Edit Excuse me' }));
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));

    await expect.element(page.getByRole('button', { name: 'Edit Excuse me' })).toHaveFocus();
  });

  it('asks before deleting, and keeps the recording when told so', async () => {
    const { deleted } = render([SOURCE]);

    await userEvent.click(page.getByRole('button', { name: 'Delete Excuse me' }));
    const dialog = page.getByRole('dialog', { name: 'Delete "Excuse me"?' });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByRole('button', { name: 'Keep it' })).toHaveFocus();
    await userEvent.click(dialog.getByRole('button', { name: 'Keep it' }));
    await expect.element(dialog).not.toBeInTheDocument();
    expect(deleted).toEqual([]);

    await userEvent.click(page.getByRole('button', { name: 'Delete Excuse me' }));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Delete' }));
    expect(deleted).toEqual([{ id: 's1' }]);
  });
});
