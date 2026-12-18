import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnWishDto } from '@jost/models';
import { type RecordedWord, WishRecorderComponent } from './wish-recorder.component';

const WISH: LearnWishDto = {
  id: 'w1',
  language: 'german',
  meaning: 'thank you',
  front: null,
  usage: null,
  example: null,
  labelIds: [],
  wishedBy: 'Mina',
  createdAt: '2026-12-18T10:00:00.000Z',
  canWithdraw: false,
};

describe('WishRecorderComponent', () => {
  function render(inputs: Partial<Record<'active' | 'otherBusy' | 'microphone' | 'take' | 'saving' | 'error', unknown>> = {}, wish = WISH) {
    const fixture = TestBed.createComponent(WishRecorderComponent);
    fixture.componentRef.setInput('wish', wish);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    const events: string[] = [];
    const saved: RecordedWord[] = [];
    fixture.componentInstance.started.subscribe(({ wishId }) => events.push(`started ${wishId}`));
    fixture.componentInstance.discarded.subscribe(() => events.push('discarded'));
    fixture.componentInstance.saved.subscribe(word => saved.push(word));
    fixture.detectChanges();
    return { fixture, events, saved };
  }

  it('names the word field by the language and waits while another wish records', async () => {
    render({ otherBusy: true });
    await expect.element(page.getByRole('textbox', { name: 'German' })).toHaveAttribute('lang', 'de');
    await expect.element(page.getByRole('button', { name: 'Record' })).toBeDisabled();
  });

  it("shows another wish's take as none of its own", async () => {
    render({ active: false, take: new Blob(['x']), microphone: 'recording' });
    await expect.element(page.getByRole('button', { name: 'Record' })).toBeEnabled();
    expect(page.getByRole('button', { name: 'Stop' }).elements()).toHaveLength(0);
  });

  it('saves the take with the word, or throws it away, or records again', async () => {
    const { events, saved } = render({ active: true, take: new Blob(['x'], { type: 'audio/webm' }) });

    await userEvent.fill(page.getByRole('textbox', { name: 'German' }), ' danke ');
    // The summary; its label inside is hidden until it opens
    await userEvent.click(page.getByText('(optional)'));
    await userEvent.fill(page.getByRole('textbox', { name: 'Example' }), 'Danke schön!');
    await userEvent.click(page.getByRole('button', { name: 'Save card' }));
    expect(saved).toEqual([{ wishId: 'w1', front: 'danke', usage: null, example: 'Danke schön!' }]);

    await userEvent.click(page.getByRole('button', { name: 'Record again' }));
    await userEvent.click(page.getByRole('button', { name: 'Discard' }));
    expect(events).toEqual(['started w1', 'discarded']);
  });

  it('starts from the word written ahead and keeps what the speaker types when the list reloads', async () => {
    const ahead = { ...WISH, front: 'danke', example: 'Danke schön!' };
    const { fixture, saved } = render({ active: true, take: new Blob(['x'], { type: 'audio/webm' }) }, ahead);
    await expect.element(page.getByRole('textbox', { name: 'German' })).toHaveValue('danke');
    // Open, so the speaker sees the notes the card will get
    await expect.element(page.getByRole('textbox', { name: 'Example' })).toHaveValue('Danke schön!');

    await userEvent.fill(page.getByRole('textbox', { name: 'German' }), 'dankeschön');
    // Someone else changed a wish: the list comes again with a new object for this one
    fixture.componentRef.setInput('wish', { ...ahead });
    await expect.element(page.getByRole('textbox', { name: 'German' })).toHaveValue('dankeschön');

    await userEvent.click(page.getByRole('button', { name: 'Save card' }));
    expect(saved).toEqual([{ wishId: 'w1', front: 'dankeschön', usage: null, example: 'Danke schön!' }]);
  });

  it('moves the focus to the button that takes over from the one pressed', async () => {
    const { fixture } = render({ active: true });
    await userEvent.click(page.getByRole('button', { name: 'Record' }));

    fixture.componentRef.setInput('microphone', 'recording');
    await expect.element(page.getByRole('button', { name: 'Stop' })).toHaveFocus();

    await userEvent.click(page.getByRole('button', { name: 'Stop' }));
    fixture.componentRef.setInput('microphone', 'idle');
    fixture.componentRef.setInput('take', new Blob(['x'], { type: 'audio/webm' }));
    await expect.element(page.getByRole('button', { name: 'Save card' })).toHaveFocus();
  });
});
