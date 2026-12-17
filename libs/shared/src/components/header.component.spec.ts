import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { page } from 'vitest/browser';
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
});
