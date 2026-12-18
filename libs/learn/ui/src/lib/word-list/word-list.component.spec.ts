import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto } from '@jost/models';
import { type WordLabelsChange, WordListComponent, type WordListItem } from './word-list.component';

const LABELS: LearnLabelDto[] = [
  { id: 2, name: 'Shopping & souk', color: 'coral' },
  { id: 3, name: 'Time', color: 'mint' },
];

const WORDS: WordListItem[] = [
  {
    id: 'a',
    language: 'darija',
    front: 'bshhal',
    back: 'how much',
    usage: 'asking a price',
    example: 'bshhal hada?',
    sourceId: 'souk',
    labelIds: [2, 99],
    clipUrl: '/api/learn/clips/a.m4a',
  },
  {
    id: 'b',
    language: 'german',
    front: 'jetzt',
    back: 'now',
    usage: null,
    example: null,
    sourceId: null,
    labelIds: [],
    clipUrl: '/api/learn/clips/b.m4a',
  },
];

describe('WordListComponent', () => {
  function render(editable = true) {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(WordListComponent);
    fixture.componentRef.setInput('words', WORDS);
    fixture.componentRef.setInput('labels', LABELS);
    fixture.componentRef.setInput('editable', editable);
    const played: string[] = [];
    fixture.componentInstance.played.subscribe(({ url }) => played.push(url));
    const labelled: WordLabelsChange[] = [];
    fixture.componentInstance.labelsChanged.subscribe(change => labelled.push(change));
    fixture.detectChanges();
    return { fixture, played, labelled };
  }

  it('shows each word with its meaning, notes, recording and labels', async () => {
    render();

    const first = page.getByRole('listitem').nth(0);
    for (const text of ['bshhal', 'how much', 'asking a price', 'bshhal hada?']) {
      await expect.element(first.getByText(text, { exact: true })).toBeVisible();
    }
    // To cut its clip again where it was cut
    await expect.element(page.getByRole('link', { name: 'Recording of bshhal' })).toHaveAttribute('href', '/capture/darija/souk');
    // Each word in its own language, for screen readers (ADR 0013)
    await expect.element(page.getByText('bshhal', { exact: true })).toHaveAttribute('lang', 'ary-Latn');
    await expect.element(page.getByText('jetzt', { exact: true })).toHaveAttribute('lang', 'de');
    await expect.element(first.getByText('Shopping & souk')).toBeVisible();
    // Label 99 is gone: no empty chip for it
    expect(first.element().querySelectorAll('jost-label-chip')).toHaveLength(1);
    // Recorded as a wish, or its recording deleted: nothing to link to
    expect(page.getByRole('link', { name: 'Recording of jetzt' }).elements()).toHaveLength(0);
  });

  it('offers no labelling where the words may not change', async () => {
    render(false);

    await expect.element(page.getByRole('button', { name: 'Play jetzt' })).toBeVisible();
    expect(page.getByRole('button', { name: /^Labels of/ }).elements()).toHaveLength(0);
    // Its recording is the editors' too
    expect(page.getByRole('link', { name: /^Recording of/ }).elements()).toHaveLength(0);
  });

  it('plays a word', async () => {
    const { played } = render();

    await userEvent.click(page.getByRole('button', { name: 'Play jetzt' }));

    expect(played).toEqual(['/api/learn/clips/b.m4a']);
  });

  it('labels one word, and gives the keyboard back to its Labels button', async () => {
    const { labelled } = render();

    await userEvent.click(page.getByRole('button', { name: 'Labels of jetzt' }));
    const dialog = page.getByRole('dialog', { name: 'Labels of "jetzt"' });
    await expect.element(dialog).toBeVisible();
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Time' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(labelled).toEqual([{ id: 'b', labelIds: [3] }]);
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Labels of jetzt' })).toHaveFocus();
  });

  it('sends nothing when the labels stay as they were', async () => {
    const { labelled } = render();

    await userEvent.click(page.getByRole('button', { name: 'Labels of bshhal' }));
    await expect.element(page.getByRole('checkbox', { name: 'Shopping & souk' })).toBeChecked();
    await userEvent.click(page.getByRole('checkbox', { name: 'Time' }));
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(page.getByRole('button', { name: 'Labels of bshhal' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));

    expect(labelled).toEqual([]);
  });

  it('leaves out labels deleted meanwhile', async () => {
    const { fixture, labelled } = render();

    await userEvent.click(page.getByRole('button', { name: 'Labels of bshhal' }));
    // Label 2 is deleted while the dialog is open; 99 was gone before
    fixture.componentRef.setInput('labels', [LABELS[1]]);
    fixture.detectChanges();
    await userEvent.click(page.getByRole('checkbox', { name: 'Time' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));

    expect(labelled).toEqual([{ id: 'a', labelIds: [3] }]);
  });

  it('gives the keyboard to the list when the labelled word leaves it', async () => {
    const { fixture } = render();
    await userEvent.click(page.getByRole('button', { name: 'Labels of jetzt' }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Time' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    await expect.element(page.getByRole('button', { name: 'Labels of jetzt' })).toHaveFocus();

    // Saved, and a filter for other labels takes it out
    fixture.componentRef.setInput('words', [WORDS[0]]);
    fixture.detectChanges();

    await vi.waitFor(() => expect(document.activeElement).toBe(fixture.nativeElement));
  });

  it('leaves the keyboard alone when the word goes after it moved on', async () => {
    const { fixture } = render();
    await userEvent.click(page.getByRole('button', { name: 'Labels of jetzt' }));
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));
    await expect.element(page.getByRole('button', { name: 'Labels of jetzt' })).toHaveFocus();
    await userEvent.click(page.getByRole('button', { name: 'Play bshhal' }));

    fixture.componentRef.setInput('words', [WORDS[0]]);
    fixture.detectChanges();

    await expect.element(page.getByRole('button', { name: 'Play bshhal' })).toHaveFocus();
  });
});
