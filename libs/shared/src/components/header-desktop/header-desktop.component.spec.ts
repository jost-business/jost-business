import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { page, userEvent } from 'vitest/browser';
import type { SessionDto } from '@jost/models';
import { HeaderDesktopComponent } from './header-desktop.component';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

describe('HeaderDesktopComponent', () => {
  beforeEach(async () => {
    // Below 800 px the desktop header hides itself for the mobile one
    await page.viewport(1280, 800);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  });

  async function render(session: SessionDto): Promise<void> {
    const fixture = TestBed.createComponent(HeaderDesktopComponent);
    document.body.appendChild(fixture.nativeElement);
    const http = TestBed.inject(HttpTestingController);
    // httpResource asks once the component has rendered, not when it is created
    const request = await vi.waitFor(() => http.expectOne('/api/auth/session'));
    request.flush(session);
    await fixture.whenStable();
  }

  it('links home with the logo, which has a name without its text', async () => {
    await render(LOGGED_IN);

    const home = page.getByRole('link', { name: 'Jost home' });
    await expect.element(home).toHaveAttribute('href', '/about-me/');
    expect(home.element().querySelector('img')?.getAttribute('src')).toBe('/components/header/jost-logo.webp');
  });

  it('links to the learn app right before Logout when logged in', async () => {
    await render(LOGGED_IN);

    await expect.element(page.getByRole('link', { name: 'Learn' })).toHaveAttribute('href', '/learn/');
    const items = page.getByRole('navigation').getByRole('link').or(page.getByRole('navigation').getByRole('button')).elements();
    const names = items.map(item => item.textContent?.trim());
    expect(names.slice(-2)).toEqual(['04Learn', 'Logout']);
  });

  it('opens the pages of the learn app from its menu', async () => {
    await render(LOGGED_IN);

    await userEvent.hover(page.getByRole('link', { name: 'Learn' }));

    await expect.element(page.getByRole('link', { name: 'Cards' })).toHaveAttribute('href', '/learn/');
    await expect.element(page.getByRole('link', { name: 'Learn SRS' })).toHaveAttribute('href', '/learn/srs');
    await expect.element(page.getByRole('link', { name: 'Capture' })).toHaveAttribute('href', '/learn/capture');
    await expect.element(page.getByRole('link', { name: 'Words' })).toHaveAttribute('href', '/learn/words');
  });

  it('links visitors to the cards of the learn app, without its menu or the playground', async () => {
    await render({ user: null });

    await expect.element(page.getByRole('link', { name: 'Learn' })).toHaveAttribute('href', '/learn/');
    await userEvent.hover(page.getByRole('link', { name: 'Learn' }));
    expect(page.getByRole('link', { name: 'Learn SRS' }).elements()).toHaveLength(0);
    expect(page.getByRole('link', { name: 'Playground' }).elements()).toHaveLength(0);
    await expect.element(page.getByRole('link', { name: 'Login' })).toBeVisible();
  });
});
