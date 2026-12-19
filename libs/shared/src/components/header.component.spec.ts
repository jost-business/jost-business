import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { page, userEvent } from 'vitest/browser';
import { HeaderComponent } from './header.component';

describe('HeaderComponent', () => {
  let tallPage: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    // A page long enough to scroll, like a long word list
    tallPage = document.createElement('div');
    tallPage.style.height = '3000px';
  });

  afterEach(() => {
    tallPage.remove();
    window.scrollTo(0, 0);
  });

  for (const [name, width] of [
    ['a computer', 1280],
    ['a phone', 402],
  ] as const) {
    it(`stays at the top while the page scrolls, on ${name}`, async () => {
      await page.viewport(width, 800);
      const fixture = TestBed.createComponent(HeaderComponent);
      document.body.append(fixture.nativeElement, tallPage);
      (await vi.waitFor(() => TestBed.inject(HttpTestingController).expectOne('/api/auth/session'))).flush({ user: null });
      await fixture.whenStable();

      window.scrollTo(0, 1000);

      await vi.waitFor(() => expect(window.scrollY).toBe(1000));
      const header = fixture.nativeElement as HTMLElement;
      expect(header.getBoundingClientRect().top).toBe(0);
      await expect.element(page.getByRole('link', { name: 'Jost home' })).toBeInViewport();
    });
  }

  it('tells the page how high it is, so content can stay clear of it', async () => {
    await page.viewport(1280, 800);
    const fixture = TestBed.createComponent(HeaderComponent);
    document.body.append(fixture.nativeElement);
    (await vi.waitFor(() => TestBed.inject(HttpTestingController).expectOne('/api/auth/session'))).flush({ user: null });
    await fixture.whenStable();

    const header = fixture.nativeElement as HTMLElement;
    const published = () => document.documentElement.style.getPropertyValue('--jost-header-height');
    await vi.waitFor(() => expect(published()).toBe(`${header.getBoundingClientRect().height}px`));
    expect(header.getBoundingClientRect().height).toBeGreaterThan(0);

    fixture.destroy();
    expect(published()).toBe('');
  });

  it('says when logging out needed a connection: the device forgot, the session goes on', async () => {
    await page.viewport(1280, 800);
    const fixture = TestBed.createComponent(HeaderComponent);
    document.body.append(fixture.nativeElement);
    const http = TestBed.inject(HttpTestingController);
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush({ user: { id: 'u1', email: 'me@example.com', name: 'Me' } });
    await fixture.whenStable();

    await userEvent.click(page.getByRole('button', { name: 'Logout' }));
    http.expectOne('/api/auth/logout').error(new ProgressEvent('error'));

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent("Logging out needs a connection: this device's saved data is deleted, and you stay logged in until you log out online.");
    await expect.element(page.getByRole('button', { name: 'Logout' })).toBeVisible();
    http.match(() => true);
    fixture.destroy();
  });
});
