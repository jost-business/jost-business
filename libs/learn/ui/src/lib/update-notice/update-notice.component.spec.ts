import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { UpdateNoticeComponent } from './update-notice.component';

describe('UpdateNoticeComponent', () => {
  function render(kind: 'ready' | 'broken') {
    const fixture = TestBed.createComponent(UpdateNoticeComponent);
    fixture.componentRef.setInput('kind', kind);
    const chosen: string[] = [];
    fixture.componentInstance.reloaded.subscribe(() => chosen.push('reload'));
    fixture.componentInstance.dismissed.subscribe(() => chosen.push('later'));
    fixture.detectChanges();
    return chosen;
  }

  it('offers to reload into a new version now or later', async () => {
    const chosen = render('ready');

    await expect.element(page.getByText('A new version is ready.')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Later' }));
    await userEvent.click(page.getByRole('button', { name: 'Reload' }));

    expect(chosen).toEqual(['later', 'reload']);
  });

  it('only offers to reload when this version stopped working', async () => {
    render('broken');

    await expect.element(page.getByText('This version of the app stopped working.', { exact: false })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Reload' })).toBeVisible();
    expect(page.getByRole('button', { name: 'Later' }).elements()).toHaveLength(0);
  });
});
