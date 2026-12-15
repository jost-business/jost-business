import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto } from '@jost/models';
import { WordListComponent, type WordListItem } from './word-list.component';

const LABELS: LearnLabelDto[] = [{ id: 2, name: 'Shopping & souk', color: 'coral' }];

const WORDS: WordListItem[] = [
  {
    id: 'a',
    front: 'bshhal',
    back: 'how much',
    usage: 'asking a price',
    example: 'bshhal hada?',
    sourceId: 'souk',
    sourceTitle: 'At the souk',
    labelIds: [2, 99],
    clipUrl: '/api/learn/clips/a.m4a',
  },
  { id: 'b', front: 'daba', back: 'now', usage: null, example: null, sourceId: null, sourceTitle: null, labelIds: [], clipUrl: '/api/learn/clips/b.m4a' },
];

describe('WordListComponent', () => {
  function render() {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(WordListComponent);
    fixture.componentRef.setInput('words', WORDS);
    fixture.componentRef.setInput('labels', LABELS);
    const played: string[] = [];
    fixture.componentInstance.played.subscribe(({ url }) => played.push(url));
    fixture.detectChanges();
    return played;
  }

  it('shows each word with its meaning, notes, recording and labels', async () => {
    render();

    const first = page.getByRole('listitem').nth(0);
    for (const text of ['bshhal', 'how much', 'asking a price', 'bshhal hada?']) {
      await expect.element(first.getByText(text, { exact: true })).toBeVisible();
    }
    await expect.element(page.getByRole('link', { name: 'At the souk' })).toHaveAttribute('href', '/capture/souk');
    await expect.element(first.getByText('Shopping & souk')).toBeVisible();
    // Label 99 is gone: no empty chip for it
    expect(first.element().querySelectorAll('jost-label-chip')).toHaveLength(1);
    await expect.element(page.getByRole('listitem').nth(1).getByText('Recording deleted')).toBeVisible();
  });

  it('plays a word', async () => {
    const played = render();

    await userEvent.click(page.getByRole('button', { name: 'Play daba' }));

    expect(played).toEqual(['/api/learn/clips/b.m4a']);
  });
});
