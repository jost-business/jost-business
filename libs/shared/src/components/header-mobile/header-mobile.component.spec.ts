import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { page, userEvent } from 'vitest/browser';
import type { SessionDto } from '@jost/models';
import { ADMIN_ACCESS, answerAccess } from '../../testing/access';
import { HeaderMobileComponent } from './header-mobile.component';

// Browsers leave the decorative arrow (CSS `content: '->' / ''`) out of a
// link's name; the locators of Vitest do not know that syntax yet and read it
// as part of the name, so the names are matched at their end
const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

describe('HeaderMobileComponent', () => {
  beforeEach(async () => {
    await page.viewport(414, 896);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  });

  /** Opens the menu for a session; a logged-in account gets the access given (an admin's by default). */
  async function openMenu(session: SessionDto, access: readonly string[] = ADMIN_ACCESS): Promise<void> {
    const fixture = TestBed.createComponent(HeaderMobileComponent);
    document.body.appendChild(fixture.nativeElement);
    const http = TestBed.inject(HttpTestingController);
    // httpResource asks once the component has rendered, not when it is created
    const request = await vi.waitFor(() => http.expectOne('/api/auth/session'));
    request.flush(session);
    if (session.user) await vi.waitFor(() => expect(answerAccess(http, access)).toBeGreaterThan(0));
    await fixture.whenStable();
    await userEvent.click(page.getByRole('button', { name: 'Toggle navigation' }));
    // Hidden while closed, and with it all its links
    await expect.element(page.getByRole('navigation')).toBeVisible();
  }

  it('links home with the logo, which has a name without its text', async () => {
    await openMenu(LOGGED_IN);

    const home = page.getByRole('link', { name: 'Jost home' });
    await expect.element(home).toHaveAttribute('href', '/');
    expect(home.element().querySelector('img')?.getAttribute('src')).toBe('/components/header/jost-logo.webp');
  });

  it('lists the learn app and its pages, and the admin app for an admin, and the settings right before Logout', async () => {
    await openMenu(LOGGED_IN, [...ADMIN_ACCESS, 'can_learn set:darija']);

    await expect.element(page.getByRole('link', { name: /Learn$/ })).toHaveAttribute('href', '/learn/');
    await expect.element(page.getByRole('link', { name: /Admin$/ })).toHaveAttribute('href', '/admin/');
    const items = page.getByRole('navigation').getByRole('link').or(page.getByRole('navigation').getByRole('button')).elements();
    expect(items.slice(-11).map(item => item.textContent?.trim())).toEqual([
      'Learn',
      'Cards',
      'Learn SRS',
      'Capture',
      'Words',
      'Wishes',
      'Record',
      'Meals',
      'Admin',
      'Settings',
      'Logout Me',
    ]);
    await expect.element(page.getByRole('link', { name: /Cards$/ })).toHaveAttribute('href', '/learn/');
    await expect.element(page.getByRole('link', { name: /Learn SRS$/ })).toHaveAttribute('href', '/learn/srs');
    await expect.element(page.getByRole('link', { name: /Capture$/ })).toHaveAttribute('href', '/learn/capture');
    await expect.element(page.getByRole('link', { name: /Words$/ })).toHaveAttribute('href', '/learn/words');
    await expect.element(page.getByRole('link', { name: /Record$/ })).toHaveAttribute('href', '/learn/record');
    await expect.element(page.getByRole('link', { name: /Settings$/ })).toHaveAttribute('href', '/learn/settings');
  });

  it('lists neither the playground nor capture for an account without those permissions', async () => {
    await openMenu(LOGGED_IN, ['can_view set:darija', 'can_wish set:darija']);

    const items = page.getByRole('navigation').getByRole('link').or(page.getByRole('navigation').getByRole('button')).elements();
    // Nor Learn SRS, which the admin grants per set (ADR 0017)
    expect(items.slice(-6).map(item => item.textContent?.trim())).toEqual(['Learn', 'Cards', 'Words', 'Wishes', 'Settings', 'Logout Me']);
    expect(page.getByRole('link', { name: /Playground$/ }).elements()).toHaveLength(0);
    expect(page.getByRole('link', { name: /Meals$/ }).elements()).toHaveLength(0);
    expect(page.getByRole('link', { name: /Admin$/ }).elements()).toHaveLength(0);
  });

  it('lists no Learn for an account that is in no language set', async () => {
    await openMenu(LOGGED_IN, []);

    await expect.element(page.getByRole('button', { name: /Logout/ })).toBeVisible();
    expect(page.getByRole('link', { name: /Learn$/ }).elements()).toHaveLength(0);
  });

  it('lists Meals for an account that has the app, and only then (ADR 0021)', async () => {
    await openMenu(LOGGED_IN, ['can_view app:meals']);

    await expect.element(page.getByRole('link', { name: /Meals$/ })).toHaveAttribute('href', '/meals/');
    expect(page.getByRole('link', { name: /Admin$/ }).elements()).toHaveLength(0);
  });

  it('shows visitors the public pages and the login, nothing they could not open (ADR 0020)', async () => {
    await openMenu({ user: null });

    await expect.element(page.getByRole('link', { name: /Login$/ })).toBeVisible();
    const links = page.getByRole('navigation').getByRole('link').elements();
    expect(links.map(link => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['Home', '/'],
      ['Products', '/products'],
      ['About', '/about'],
      ['Login', '/login'],
    ]);
  });

  it('scrolls to Logout on a small phone, where an admin has more links than fit', async () => {
    await page.viewport(375, 560);
    await openMenu(LOGGED_IN, [...ADMIN_ACCESS, 'can_learn set:darija']);
    const logout = page.getByRole('button', { name: /Logout/ });
    await vi.waitFor(() => expect(getComputedStyle(page.getByRole('navigation').element()).transform).toBe('matrix(1, 0, 0, 1, 0, 0)'));

    logout.element().scrollIntoView({ block: 'end' });

    await expect.element(logout).toBeInViewport();
    // What was scrolled away does not show behind the logo
    const logo = page.getByRole('link', { name: 'Jost home' }).element();
    const box = logo.getBoundingClientRect();
    const below = document.elementsFromPoint(box.x + 20, box.y + box.height / 2);
    expect(below.filter(element => element.matches('.nav-link'))).toEqual([]);
  });

  it('takes the links of the closed menu out of reach of the Tab key', async () => {
    await openMenu({ user: null });
    const login = page.getByRole('link', { name: /Login$/ });
    await expect.element(login).toBeVisible();

    await userEvent.click(page.getByRole('button', { name: 'Toggle navigation' }));

    // By role, hidden elements are not found
    await expect.poll(() => login.elements()).toHaveLength(0);
  });

  it('keeps the button that opened the menu on top of it, to close it again', async () => {
    await openMenu(LOGGED_IN);
    const toggle = page.getByRole('button', { name: 'Toggle navigation' }).element();
    await expect.element(toggle).toHaveAttribute('aria-expanded', 'true');
    // Wait until the menu has slid in
    await vi.waitFor(() => expect(getComputedStyle(page.getByRole('navigation').element()).transform).toBe('matrix(1, 0, 0, 1, 0, 0)'));

    const box = toggle.getBoundingClientRect();
    const onTop = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    expect(toggle.contains(onTop)).toBe(true);

    await userEvent.click(toggle);
    await expect.element(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});
