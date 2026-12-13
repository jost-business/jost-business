import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { type SourceDetails, SourceDetailsFormComponent } from './source-details-form.component';

describe('SourceDetailsFormComponent', () => {
  function render(initial: SourceDetails = { title: 'tab-recording-2026-12-13-1750', reelUrl: null, creator: null }) {
    const fixture = TestBed.createComponent(SourceDetailsFormComponent);
    fixture.componentRef.setInput('initial', initial);
    fixture.componentRef.setInput('submitLabel', 'Upload');
    const submitted: SourceDetails[] = [];
    let cancelled = 0;
    fixture.componentInstance.submitted.subscribe(details => submitted.push(details));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    fixture.detectChanges();
    return { submitted, cancelled: () => cancelled };
  }

  it('sends the details with empty optional fields as null and spaces trimmed', async () => {
    const { submitted } = render();

    await userEvent.fill(page.getByRole('textbox', { name: 'Title' }), '  Excuse me  ');
    await userEvent.fill(page.getByRole('textbox', { name: 'Reel link (optional)' }), 'https://www.instagram.com/reel/abc');
    await userEvent.click(page.getByRole('button', { name: 'Upload' }));

    expect(submitted).toEqual([{ title: 'Excuse me', reelUrl: 'https://www.instagram.com/reel/abc', creator: null }]);
  });

  it('does not send what the API would refuse, and says why', async () => {
    const { submitted } = render();

    await userEvent.clear(page.getByRole('textbox', { name: 'Title' }));
    await userEvent.fill(page.getByRole('textbox', { name: 'Reel link (optional)' }), 'instagram.com/reel/abc');
    await userEvent.click(page.getByRole('button', { name: 'Upload' }));

    expect(submitted).toEqual([]);
    await expect.element(page.getByText('Give the recording a title.')).toBeVisible();
    await expect.element(page.getByText('A link starting with https://')).toBeVisible();
    await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveAttribute('aria-invalid', 'true');
  });

  it('starts with the details it is given, for editing', async () => {
    render({ title: 'Excuse me', reelUrl: 'https://www.instagram.com/reel/abc', creator: 'darija.daily' });

    await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Excuse me');
    await expect.element(page.getByRole('textbox', { name: 'Creator (optional)' })).toHaveValue('darija.daily');
  });

  it('can be cancelled', async () => {
    const { cancelled } = render();

    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));

    expect(cancelled()).toBe(1);
  });

  it('cannot be cancelled while it is being saved', async () => {
    const fixture = TestBed.createComponent(SourceDetailsFormComponent);
    fixture.componentRef.setInput('initial', { title: 'Excuse me', reelUrl: null, creator: null });
    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();

    await expect.element(page.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
