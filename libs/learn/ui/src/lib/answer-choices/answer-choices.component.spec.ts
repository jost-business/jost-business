import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { AnswerChoicesComponent } from './answer-choices.component';

const CHOICES = ['a lot', 'thank you', 'hello', 'bread'];

describe('AnswerChoicesComponent', () => {
  function render(chosen: string | null = null, revealed = false) {
    const fixture = TestBed.createComponent(AnswerChoicesComponent);
    fixture.componentRef.setInput('choices', CHOICES);
    fixture.componentRef.setInput('answer', 'thank you');
    fixture.componentRef.setInput('chosen', chosen);
    fixture.componentRef.setInput('revealed', revealed);
    const picked: string[] = [];
    fixture.componentInstance.picked.subscribe(meaning => picked.push(meaning));
    fixture.detectChanges();
    return picked;
  }

  it('offers each meaning in order, with its key, and tells which was picked', async () => {
    const picked = render();

    const list = page.getByRole('list', { name: 'What does it mean?' });
    for (const [index, meaning] of CHOICES.entries()) {
      await expect.element(list.getByRole('button', { name: meaning, exact: true })).toHaveAttribute('aria-keyshortcuts', String(index + 1));
    }
    await userEvent.click(page.getByRole('button', { name: 'hello' }));

    expect(picked).toEqual(['hello']);
  });

  it('shows a wrong answer and the right one in words, and takes no second answer', async () => {
    render('hello');

    await expect.element(page.getByRole('button', { name: 'hello, your answer' })).toHaveClass('wrong');
    await expect.element(page.getByRole('button', { name: 'thank you, the right meaning' })).toHaveClass('right');
    await expect.element(page.getByRole('button', { name: 'bread', exact: true })).toBeDisabled();
  });

  it('shows the right meaning without a pick when revealed, and takes none', async () => {
    const picked = render(null, true);

    await expect.element(page.getByRole('button', { name: 'thank you, the right meaning' })).toHaveClass('right');
    await expect.element(page.getByRole('button', { name: 'hello', exact: true })).toBeDisabled();
    expect(picked).toEqual([]);
  });

  it('shows a right answer once', async () => {
    render('thank you');

    await expect.element(page.getByRole('button', { name: 'thank you, the right meaning' })).toHaveClass('right');
    await expect.element(page.getByText(', your answer')).not.toBeInTheDocument();
  });
});
