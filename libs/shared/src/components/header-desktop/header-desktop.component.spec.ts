import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { page, userEvent } from 'vitest/browser';
import type { SessionDto } from '@jost/models';
import { ADMIN_ACCESS, answerAccess } from '../../testing/access';
import { HeaderDesktopComponent } from './header-desktop.component';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

describe('HeaderDesktopComponent', () => {
  beforeEach(async () => {
    // Below 900 px the desktop header hides itself for the mobile one
    await page.viewport(1280, 800);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  });

  /** Renders for a session; a logged-in account gets the access given (an admin's by default). */
  async function render(session: SessionDto, access: readonly string[] = ADMIN_ACCESS): Promise<void> {
    const fixture = TestBed.createComponent(HeaderDesktopComponent);
    document.body.appendChild(fixture.nativeElement);
    const http = TestBed.inject(HttpTestingController);
    // httpResource asks once the component has rendered, not when it is created
    const request = await vi.waitFor(() => http.expectOne('/api/auth/session'));
    request.flush(session);
    if (session.user) await vi.waitFor(() => expect(answerAccess(http, access)).toBeGreaterThan(0));
    await fixture.whenStable();
  }

  it('links home with the logo, which has a name without its text', async () => {
    await render(LOGGED_IN);

    const home = page.getByRole('link', { name: 'Jost home' });
    await expect.element(home).toHaveAttribute('href', '/');
    expect(home.element().querySelector('img')?.getAttribute('src')).toBe('/components/header/jost-logo.webp');
  });

  it('links to the learn app, for an admin the admin app, and the settings right before Logout', async () => {
    await render(LOGGED_IN);

    await expect.element(page.getByRole('link', { name: 'Learn' })).toHaveAttribute('href', '/learn/');
    await expect.element(page.getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin/');
    const items = page.getByRole('navigation').getByRole('link').or(page.getByRole('navigation').getByRole('button')).elements();
    const names = items.map(item => item.textContent?.trim());
    expect(names.slice(-4)).toEqual(['07Meals', '08Admin', 'Settings', 'Logout']);
    await expect.element(page.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/learn/settings');
  });

  for (const width of [900, 1024, 1200, 1280]) {
    it(`fits an admin's whole menu into ${width} px`, async () => {
      await page.viewport(width, 800);
      await render(LOGGED_IN);

      const bar = page.getByRole('banner').element();
      await expect.element(page.getByRole('button', { name: /Logout/ })).toBeInViewport({ ratio: 1 });
      expect(bar.scrollWidth).toBeLessThanOrEqual(width);
    });
  }

  it('opens the pages of the learn app from its menu', async () => {
    await render(LOGGED_IN, [...ADMIN_ACCESS, 'can_learn set:darija']);

    await userEvent.hover(page.getByRole('link', { name: 'Learn' }));

    await expect.element(page.getByRole('link', { name: 'Cards' })).toHaveAttribute('href', '/learn/');
    await expect.element(page.getByRole('link', { name: 'Learn SRS' })).toHaveAttribute('href', '/learn/srs');
    await expect.element(page.getByRole('link', { name: 'Capture' })).toHaveAttribute('href', '/learn/capture');
    await expect.element(page.getByRole('link', { name: 'Words' })).toHaveAttribute('href', '/learn/words');
    await expect.element(page.getByRole('link', { name: 'Wishes' })).toHaveAttribute('href', '/learn/wishes');
    await expect.element(page.getByRole('link', { name: 'Record' })).toHaveAttribute('href', '/learn/record');
  });

  it('lists neither the playground nor capture for an account without those permissions', async () => {
    await render(LOGGED_IN, ['can_view set:darija', 'can_wish set:darija']);

    expect(page.getByRole('link', { name: 'Playground' }).elements()).toHaveLength(0);
    expect(page.getByRole('link', { name: 'Admin' }).elements()).toHaveLength(0);
    const items = page.getByRole('navigation').getByRole('link').or(page.getByRole('navigation').getByRole('button')).elements();
    expect(items.map(item => item.textContent?.trim()).slice(-3)).toEqual(['05Learn', 'Settings', 'Logout']);
    await userEvent.hover(page.getByRole('link', { name: 'Learn' }));
    // Without Learn SRS, Words comes second
    await expect.element(page.getByRole('link', { name: 'Words' })).toHaveTextContent('02Words');
    expect(page.getByRole('link', { name: 'Capture' }).elements()).toHaveLength(0);
  });

  it('shows no Learn link while the answer is on its way, so none flashes up and changes', async () => {
    const fixture = TestBed.createComponent(HeaderDesktopComponent);
    document.body.appendChild(fixture.nativeElement);
    const http = TestBed.inject(HttpTestingController);
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    await fixture.whenStable();

    expect(page.getByRole('link', { name: /Learn$/ }).elements()).toHaveLength(0);
    await vi.waitFor(() => expect(answerAccess(http, ADMIN_ACCESS)).toBe(1));
    await expect.element(page.getByRole('link', { name: 'Learn' })).toBeVisible();
  });

  it('lists Learn for a learner of any language set, without capture', async () => {
    await render(LOGGED_IN, ['can_view set:german', 'can_wish set:german']);

    await userEvent.hover(page.getByRole('link', { name: 'Learn' }));
    await expect.element(page.getByRole('link', { name: 'Words' })).toBeVisible();
    expect(page.getByRole('link', { name: 'Capture' }).elements()).toHaveLength(0);
    // Recording is for the speakers of a set (ADR 0014)
    expect(page.getByRole('link', { name: 'Record' }).elements()).toHaveLength(0);
    // Learn SRS only where the admin granted it (ADR 0017)
    expect(page.getByRole('link', { name: 'Learn SRS' }).elements()).toHaveLength(0);
  });

  it('lists Learn SRS for a learner who has it in any of their sets', async () => {
    await render(LOGGED_IN, ['can_view set:darija', 'can_view set:german', 'can_learn set:german']);

    await userEvent.hover(page.getByRole('link', { name: 'Learn' }));
    await expect.element(page.getByRole('link', { name: 'Learn SRS' })).toHaveAttribute('href', '/learn/srs');
  });

  it('lists only Record under Learn for an account that speaks a set without learning one', async () => {
    await render(LOGGED_IN, ['can_record set:darija']);

    await expect.element(page.getByRole('link', { name: 'Learn' })).toHaveAttribute('href', '/learn/record');
    await userEvent.hover(page.getByRole('link', { name: 'Learn' }));
    await expect.element(page.getByRole('link', { name: 'Record' })).toHaveTextContent('01Record');
    expect(page.getByRole('link', { name: 'Wishes' }).elements()).toHaveLength(0);
    expect(page.getByRole('link', { name: 'Cards' }).elements()).toHaveLength(0);
    expect(page.getByRole('link', { name: 'Words' }).elements()).toHaveLength(0);
  });

  it('lists no Learn for an account that is in no language set, but its settings to choose one', async () => {
    await render(LOGGED_IN, []);

    await expect.element(page.getByRole('button', { name: /Logout/ })).toBeVisible();
    expect(page.getByRole('link', { name: /Learn$/ }).elements()).toHaveLength(0);
    await expect.element(page.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/learn/settings');
  });

  it('lists Meals for an account that has the app (ADR 0021)', async () => {
    await render(LOGGED_IN, ['can_view app:meals']);

    await expect.element(page.getByRole('link', { name: 'Meals' })).toHaveAttribute('href', '/meals/');
    expect(page.getByRole('link', { name: 'Admin' }).elements()).toHaveLength(0);
  });

  it('shows visitors the public pages and the login, nothing they could not open (ADR 0020)', async () => {
    await render({ user: null });

    await expect.element(page.getByRole('link', { name: 'Login' })).toBeVisible();
    const links = page.getByRole('navigation').getByRole('link').elements();
    expect(links.map(link => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['01Home', '/'],
      ['02Products', '/products'],
      ['03About', '/about'],
      ['Login', '/login'],
    ]);
  });

  it('shows the public pages before the session is known, and neither Login nor Logout', async () => {
    const fixture = TestBed.createComponent(HeaderDesktopComponent);
    document.body.appendChild(fixture.nativeElement);
    await vi.waitFor(() => TestBed.inject(HttpTestingController).expectOne('/api/auth/session'));

    const links = page.getByRole('navigation').getByRole('link').elements();
    expect(links.map(link => link.textContent?.trim())).toEqual(['01Home', '02Products', '03About']);
    expect(page.getByRole('button', { name: /Logout/ }).elements()).toHaveLength(0);
  });
});
