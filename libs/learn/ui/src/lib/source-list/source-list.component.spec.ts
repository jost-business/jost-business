import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto } from '@jost/models';
import type { SourceDetails } from '../source-details-form/source-details-form.component';
import { type CardLabelsChange, type SourceListItem, SourceListComponent } from './source-list.component';

const SOURCE: SourceListItem = {
  id: 's1',
  language: 'darija',
  title: 'Excuse me',
  reelUrl: 'https://www.instagram.com/reel/abc',
  creator: 'darija.daily',
  createdAt: new Date('2026-12-13T10:00:00Z'),
  durationMs: 83_000,
  cardCount: 3,
  doneAt: null,
  labelIds: [3],
  sharedLabelIds: [3],
};

const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
];

describe('SourceListComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  function render(sources: SourceListItem[]) {
    const fixture = TestBed.createComponent(SourceListComponent);
    fixture.componentRef.setInput('sources', sources);
    fixture.componentRef.setInput('labels', LABELS);
    const labelsChanged: CardLabelsChange[] = [];
    fixture.componentInstance.cardLabelsChanged.subscribe(change => labelsChanged.push(change));
    const edited: { id: string; changes: SourceDetails }[] = [];
    const deleted: { id: string }[] = [];
    fixture.componentInstance.edited.subscribe(change => edited.push(change));
    fixture.componentInstance.deleted.subscribe(change => deleted.push(change));
    fixture.detectChanges();
    return { fixture, edited, deleted, labelsChanged };
  }

  it('shows each recording with what it is and how far it got', async () => {
    render([SOURCE]);

    await expect.element(page.getByRole('heading', { name: 'Excuse me' })).toBeVisible();
    await expect.element(page.getByText('13 Dec 2026 · 1:23 · 3 cards · darija.daily')).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Open the reel' })).toHaveAttribute('href', SOURCE.reelUrl);
    await expect.element(page.getByRole('link', { name: 'Mark words in Excuse me' })).toHaveAttribute('href', '/darija/s1');
  });

  it('offers the cards of a done recording instead of marking', async () => {
    render([{ ...SOURCE, doneAt: new Date('2026-12-13T12:00:00Z') }]);

    await expect.element(page.getByText('13 Dec 2026 · 1:23 · 3 cards · darija.daily · done')).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Cards of Excuse me' })).toHaveAttribute('href', '/darija/s1');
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

  it("shows a recording's labels", async () => {
    render([{ ...SOURCE, labelIds: [2, 3, 99] }]);

    const labels = page.getByRole('list', { name: 'Labels' });
    // In the label list's order; a label deleted meanwhile is left out
    await expect.element(labels.getByRole('listitem').nth(0)).toHaveTextContent('Food & drink');
    await expect.element(labels.getByRole('listitem').nth(1)).toHaveTextContent('Shopping & souk');
    expect(labels.getByRole('listitem').all()).toHaveLength(2);
  });

  it('changes the labels of all cards of a recording in a dialog, sending only what changed', async () => {
    const { labelsChanged } = render([SOURCE]);

    await userEvent.click(page.getByRole('button', { name: 'Labels of the cards of Excuse me' }));
    const dialog = page.getByRole('dialog', { name: 'Labels of the cards of "Excuse me"' });
    await expect.element(dialog.getByRole('checkbox', { name: 'Food & drink' })).toHaveFocus();
    await expect.element(dialog.getByRole('checkbox', { name: 'Food & drink' })).toBeChecked();
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Food & drink' }));
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Shopping & souk' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(labelsChanged).toEqual([{ id: 's1', add: [2], remove: [3] }]);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  it('leaves a label some cards have on them, unless it is changed', async () => {
    // Food on every card, Shopping on some
    const { labelsChanged } = render([{ ...SOURCE, labelIds: [2, 3], sharedLabelIds: [3] }]);

    await userEvent.click(page.getByRole('button', { name: 'Labels of the cards of Excuse me' }));
    const dialog = page.getByRole('dialog', { name: 'Labels of the cards of "Excuse me"' });
    await expect.element(dialog.getByRole('checkbox', { name: 'Shopping & souk' })).toBePartiallyChecked();
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Food & drink' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(labelsChanged).toEqual([{ id: 's1', add: [], remove: [3] }]);

    // Clicked twice: off every card
    await userEvent.click(page.getByRole('button', { name: 'Labels of the cards of Excuse me' }));
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Shopping & souk' }));
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Shopping & souk' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(labelsChanged.at(-1)).toEqual({ id: 's1', add: [], remove: [2] });
  });

  it('sends nothing when nothing changed, and has no labels to give without cards', async () => {
    const { labelsChanged } = render([SOURCE, { ...SOURCE, id: 's2', title: 'Empty', cardCount: 0, labelIds: [], sharedLabelIds: [] }]);

    await userEvent.click(page.getByRole('button', { name: 'Labels of the cards of Excuse me' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));

    expect(labelsChanged).toEqual([]);
    await expect.element(page.getByRole('button', { name: 'Labels of the cards of Excuse me' })).toHaveFocus();
    expect(page.getByRole('button', { name: 'Labels of the cards of Empty' }).elements()).toHaveLength(0);
  });

  it('changes nothing when the label dialog is cancelled', async () => {
    const { labelsChanged } = render([SOURCE]);

    await userEvent.click(page.getByRole('button', { name: 'Labels of the cards of Excuse me' }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Shopping & souk' }));
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));

    expect(labelsChanged).toEqual([]);
    await expect.element(page.getByRole('button', { name: 'Labels of the cards of Excuse me' })).toHaveFocus();
  });

  /** The parent saves: busy, then done. */
  async function saved(fixture: ReturnType<typeof render>['fixture'], sources?: SourceListItem[]) {
    fixture.componentRef.setInput('busy', true);
    await fixture.whenStable();
    if (sources) fixture.componentRef.setInput('sources', sources);
    fixture.componentRef.setInput('busy', false);
    await fixture.whenStable();
  }

  it('gives the keyboard back to Labels once the labels are saved', async () => {
    const { fixture } = render([SOURCE]);

    await userEvent.click(page.getByRole('button', { name: 'Labels of the cards of Excuse me' }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Shopping & souk' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    await saved(fixture);

    await expect.element(page.getByRole('button', { name: 'Labels of the cards of Excuse me' })).toHaveFocus();
  });

  it('keeps the keyboard at the list when a filter took the recording away', async () => {
    const { fixture } = render([SOURCE, { ...SOURCE, id: 's2', title: 'Smahli' }]);

    await userEvent.click(page.getByRole('button', { name: 'Labels of the cards of Excuse me' }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Food & drink' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    await saved(fixture, [{ ...SOURCE, id: 's2', title: 'Smahli' }]);

    expect(document.activeElement).toBe(fixture.nativeElement);
  });

  it('says what the parent tells when there is nothing to show', async () => {
    const { fixture } = render([]);
    fixture.componentRef.setInput('emptyText', 'No recordings have these labels.');
    await fixture.whenStable();

    await expect.element(page.getByText('No recordings have these labels.')).toBeVisible();
  });
});
