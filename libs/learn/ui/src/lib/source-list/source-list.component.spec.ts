import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto } from '@jost/models';
import { type CardLabelsChange, type SourceListItem, SourceListComponent } from './source-list.component';

const SOURCE: SourceListItem = {
  id: 's1',
  language: 'darija',
  // In local time, as the list shows it
  createdAt: new Date(2026, 11, 13, 10, 0),
  durationMs: 83_000,
  cardCount: 3,
  doneAt: null,
  labelIds: [3],
  sharedLabelIds: [3],
};

/** What names a recording: when it was made. */
const NAME = 'the 1:23 recording of 13 Dec 2026, 10:00';
const LATER = { ...SOURCE, id: 's2', createdAt: new Date(2026, 11, 13, 11, 30) };
const LATER_NAME = 'the 1:23 recording of 13 Dec 2026, 11:30';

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
    const deleted: { id: string }[] = [];
    fixture.componentInstance.deleted.subscribe(change => deleted.push(change));
    fixture.detectChanges();
    return { fixture, deleted, labelsChanged };
  }

  it('shows each recording by when it was made, and how far it got', async () => {
    render([SOURCE]);

    await expect.element(page.getByRole('heading', { name: '13 Dec 2026, 10:00' })).toBeVisible();
    await expect.element(page.getByText('1:23 · 3 cards')).toBeVisible();
    await expect.element(page.getByRole('link', { name: `Mark words in ${NAME}` })).toHaveAttribute('href', '/darija/s1');
    // Nothing to name or change on a recording: only its cards matter
    expect(page.getByRole('button', { name: /^Edit/ }).elements()).toHaveLength(0);
  });

  it('offers the cards of a done recording instead of marking', async () => {
    render([{ ...SOURCE, doneAt: new Date('2026-12-13T12:00:00Z') }]);

    await expect.element(page.getByText('1:23 · 3 cards · done')).toBeVisible();
    await expect.element(page.getByRole('link', { name: `Cards of ${NAME}` })).toHaveAttribute('href', '/darija/s1');
    await expect.element(page.getByRole('link', { name: `Mark words in ${NAME}` })).not.toBeInTheDocument();
  });

  it('tells two recordings of the same minute apart by their length', async () => {
    render([SOURCE, { ...SOURCE, id: 's2', durationMs: 5_000 }]);

    await expect.element(page.getByRole('button', { name: `Delete ${NAME}` })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Delete the 0:05 recording of 13 Dec 2026, 10:00' })).toBeVisible();
  });

  it('says what to do when there is nothing yet', async () => {
    render([]);

    await expect.element(page.getByText('No recordings yet. Record or choose a file above.')).toBeVisible();
  });

  it('asks before deleting, and keeps the recording when told so', async () => {
    const { deleted } = render([SOURCE]);

    await userEvent.click(page.getByRole('button', { name: `Delete ${NAME}` }));
    const dialog = page.getByRole('dialog', { name: `Delete ${NAME}?` });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByRole('button', { name: 'Keep it' })).toHaveFocus();
    await userEvent.click(dialog.getByRole('button', { name: 'Keep it' }));
    await expect.element(dialog).not.toBeInTheDocument();
    expect(deleted).toEqual([]);

    await userEvent.click(page.getByRole('button', { name: `Delete ${NAME}` }));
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

    await userEvent.click(page.getByRole('button', { name: `Labels of the cards of ${NAME}` }));
    const dialog = page.getByRole('dialog', { name: `Labels of the cards of ${NAME}` });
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

    await userEvent.click(page.getByRole('button', { name: `Labels of the cards of ${NAME}` }));
    const dialog = page.getByRole('dialog', { name: `Labels of the cards of ${NAME}` });
    await expect.element(dialog.getByRole('checkbox', { name: 'Shopping & souk' })).toBePartiallyChecked();
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Food & drink' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(labelsChanged).toEqual([{ id: 's1', add: [], remove: [3] }]);

    // Clicked twice: off every card
    await userEvent.click(page.getByRole('button', { name: `Labels of the cards of ${NAME}` }));
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Shopping & souk' }));
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Shopping & souk' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(labelsChanged.at(-1)).toEqual({ id: 's1', add: [], remove: [2] });
  });

  it('sends nothing when nothing changed, and has no labels to give without cards', async () => {
    const { labelsChanged } = render([SOURCE, { ...LATER, cardCount: 0, labelIds: [], sharedLabelIds: [] }]);

    await userEvent.click(page.getByRole('button', { name: `Labels of the cards of ${NAME}` }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));

    expect(labelsChanged).toEqual([]);
    await expect.element(page.getByRole('button', { name: `Labels of the cards of ${NAME}` })).toHaveFocus();
    expect(page.getByRole('button', { name: `Labels of the cards of ${LATER_NAME}` }).elements()).toHaveLength(0);
  });

  it('changes nothing when the label dialog is cancelled', async () => {
    const { labelsChanged } = render([SOURCE]);

    await userEvent.click(page.getByRole('button', { name: `Labels of the cards of ${NAME}` }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Shopping & souk' }));
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));

    expect(labelsChanged).toEqual([]);
    await expect.element(page.getByRole('button', { name: `Labels of the cards of ${NAME}` })).toHaveFocus();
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

    await userEvent.click(page.getByRole('button', { name: `Labels of the cards of ${NAME}` }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Shopping & souk' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    await saved(fixture);

    await expect.element(page.getByRole('button', { name: `Labels of the cards of ${NAME}` })).toHaveFocus();
  });

  it('keeps the keyboard at the list when a filter took the recording away', async () => {
    const { fixture } = render([SOURCE, LATER]);

    await userEvent.click(page.getByRole('button', { name: `Labels of the cards of ${NAME}` }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Food & drink' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    await saved(fixture, [LATER]);

    expect(document.activeElement).toBe(fixture.nativeElement);
  });

  it('says what the parent tells when there is nothing to show', async () => {
    const { fixture } = render([]);
    fixture.componentRef.setInput('emptyText', 'No recordings have these labels.');
    await fixture.whenStable();

    await expect.element(page.getByText('No recordings have these labels.')).toBeVisible();
  });
});
