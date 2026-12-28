import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page } from 'vitest/browser';
import { App } from './app';
import { appConfig } from './app.config';

describe('public site', () => {
  let header: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: appConfig.providers });
    // The site header lies outside the app and brings plain links
    header = document.createElement('jost-header');
    header.innerHTML = '<a href="/about">About me, from the header</a>';
    const fixture = TestBed.createComponent(App);
    document.body.append(header, fixture.nativeElement);
    await TestBed.inject(Router).navigateByUrl('/');
    await fixture.whenStable();
  });

  afterEach(() => header.remove());

  it('opens its own pages from the header in place', async () => {
    await page.getByRole('link', { name: 'About me, from the header' }).click();

    await expect.element(page.getByRole('heading', { name: 'Beyond code' })).toBeVisible();
    await vi.waitFor(() => expect(document.title).toBe('About – Jost'));
  });

  it('leaves a click with Ctrl to the browser, which opens a new tab', () => {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    // Look last, then keep the test browser from really opening one
    let taken = true;
    window.addEventListener(
      'click',
      event => {
        taken = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );

    header.querySelector('a')?.dispatchEvent(click);

    expect(taken).toBe(false);
  });
});
