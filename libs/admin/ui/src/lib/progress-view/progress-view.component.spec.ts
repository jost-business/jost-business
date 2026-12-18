import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import type { LearnerProgressDto } from '@jost/models';
import { ProgressViewComponent } from './progress-view.component';

describe('ProgressViewComponent', () => {
  it('shows each set with its counts, activity and hard words', async () => {
    const fixture = TestBed.createComponent(ProgressViewComponent);
    const progress: LearnerProgressDto = {
      accountId: 'f1',
      lastLoginAt: null,
      sets: [
        {
          language: 'german',
          cards: 40,
          new: 30,
          learning: 6,
          learned: 4,
          dueToday: 5,
          reviewsLast7Days: 52,
          hardWords: [{ cardId: 'c1', front: 'Eichhörnchen', back: 'squirrel', lapses: 3 }],
          lastReviewAt: null,
          streakDays: 1,
          timeSpentMs: 65 * 60_000,
        },
      ],
    };
    fixture.componentRef.setInput('progress', progress);
    fixture.detectChanges();

    const german = page.getByRole('region', { name: 'German' });
    await expect.element(german).toBeVisible();
    const terms = german
      .getByRole('term')
      .elements()
      .map(term => `${term.textContent?.trim()}: ${term.nextElementSibling?.textContent?.trim()}`);
    expect(terms).toEqual([
      'Cards: 40',
      'New: 30',
      'Learning: 6',
      'Learned: 4',
      'Due today: 5',
      'Reviews in the last 7 days: 52',
      'Streak: 1 day',
      'Time spent learning: 1 h 5 min',
      'Last learned: –',
    ]);
    await expect.element(german.getByRole('listitem')).toHaveTextContent('Eichhörnchen – squirrel forgotten 3 times');
    expect(german.getByText('Eichhörnchen').element().getAttribute('lang')).toBe('de');
    // The bar shows the same split: 30 new, 6 learning, 4 learned of 40
    const bar = fixture.nativeElement.querySelector('.bar') as HTMLElement;
    expect([...bar.children].map(part => (part as HTMLElement).style.width)).toEqual(['75%', '15%', '10%']);
  });
});
