import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { OfflinePanelComponent } from './offline-panel.component';

describe('OfflinePanelComponent', () => {
  function render(
    inputs: Partial<{
      saved: { savedAt: Date; cards: number };
      saving: { done: number; total: number } | null;
      error: string;
      online: boolean;
      busy: boolean;
    }> = {},
  ) {
    const fixture = TestBed.createComponent(OfflinePanelComponent);
    fixture.componentRef.setInput('language', 'darija');
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    let saves = 0;
    fixture.componentInstance.saveChosen.subscribe(() => saves++);
    fixture.detectChanges();
    return { fixture, saves: () => saves };
  }

  it('offers to save the cards of the language when nothing is saved', async () => {
    const { saves } = render();

    await expect.element(page.getByText('Save the Darija cards with their sound, to learn without a connection.')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Save for offline' }));

    expect(saves()).toBe(1);
  });

  it('says what is saved and offers to update it', async () => {
    render({ saved: { savedAt: new Date(2026, 11, 21), cards: 184 } });

    await expect.element(page.getByText('Saved for offline use 21 Dec: 184 cards')).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Update' })).toBeEnabled();
  });

  it('tells how far saving has come, and waits with the button', async () => {
    render({ saving: { done: 120, total: 184 } });

    await expect.element(page.getByRole('status')).toHaveTextContent('Saving clips: 120 of 184');
    await expect.element(page.getByRole('progressbar', { name: 'Saved for offline use' })).toHaveAttribute('value', '120');
    await expect.element(page.getByRole('button', { name: 'Save for offline' })).toBeDisabled();
  });

  it('waits for a connection to save', async () => {
    render({ online: false });

    await expect.element(page.getByRole('button', { name: 'Save for offline' })).toBeDisabled();
    await expect.element(page.getByText('Saving needs a connection.')).toBeVisible();
  });

  it('waits while another language is saved', async () => {
    render({ busy: true });

    await expect.element(page.getByRole('button', { name: 'Save for offline' })).toBeDisabled();
  });

  it('is named after its language, one of several on a page', async () => {
    render();

    await expect.element(page.getByRole('region', { name: 'Darija' }).getByRole('heading', { name: 'Darija' })).toBeVisible();
  });

  it('says why saving failed', async () => {
    render({ error: 'The device has no room left for the clips' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('Not saved: The device has no room left for the clips');
  });
});
