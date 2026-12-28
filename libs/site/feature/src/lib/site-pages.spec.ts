import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PRODUCTS, PROFILE, type Profile } from '@jost/site/content';
import { page } from 'vitest/browser';
import { AboutPageComponent } from './about-page.component';
import { SITE_ROUTES } from './site.routes';

describe('the public pages', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter(SITE_ROUTES, withComponentInputBinding())] });
  });

  async function open(address: string): Promise<void> {
    const harness = await RouterTestingHarness.create();
    document.body.appendChild(harness.fixture.nativeElement);
    await harness.navigateByUrl(address);
  }

  it('leads from the start page to every product', async () => {
    await open('/');

    await expect.element(page.getByRole('heading', { level: 1, name: PROFILE.role })).toBeVisible();
    for (const product of PRODUCTS) {
      await expect.element(page.getByRole('link', { name: product.name, exact: true })).toHaveAttribute('href', `/products/${product.id}`);
    }
  });

  for (const product of PRODUCTS) {
    it(`explains ${product.name}: pictures, decisions, and what can be opened without an account`, async () => {
      await open(`/products/${product.id}`);

      await expect.element(page.getByRole('heading', { level: 1, name: product.name })).toBeVisible();
      for (const shot of product.screenshots) await expect.element(page.getByRole('img', { name: shot.alt })).toBeInTheDocument();
      for (const decision of product.decisions) await expect.element(page.getByRole('heading', { name: decision.title })).toBeVisible();
      for (const link of product.liveLinks) await expect.element(page.getByRole('link', { name: link.label })).toHaveAttribute('href', link.href);
    });
  }

  it('says so when a product does not exist', async () => {
    await open('/products/nothing-here');

    await expect.element(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  });
});

describe('AboutPageComponent', () => {
  async function render(profile: Profile): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AboutPageComponent);
    fixture.componentRef.setInput('profile', profile);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
  }

  it('leaves out what is not filled in, so no placeholder goes live', async () => {
    await render({ ...PROFILE, career: [], cv: undefined, linkedIn: undefined, email: undefined, portrait: undefined });

    await expect.element(page.getByRole('heading', { name: 'How I work' })).toBeVisible();
    expect(page.getByRole('heading', { name: 'Career' }).elements()).toHaveLength(0);
    expect(page.getByRole('link', { name: /CV|LinkedIn|Write to me/ }).elements()).toHaveLength(0);
    expect(page.getByRole('img').elements()).toHaveLength(0);
  });

  it('shows portrait, CV, career and contact once they are there', async () => {
    await render({
      ...PROFILE,
      portrait: { src: '/images/portrait.webp', alt: 'Portrait of Jost', width: 280, height: 350 },
      cv: '/cv.pdf',
      linkedIn: 'https://www.linkedin.com/in/example',
      email: 'hello@example.com',
      career: [{ period: '2020 – today', role: 'Architect', company: 'Example AG', text: 'Cut the build time in half.' }],
    });

    await expect.element(page.getByRole('img', { name: 'Portrait of Jost' })).toBeInTheDocument();
    await expect.element(page.getByRole('link', { name: 'Download CV (PDF)' })).toHaveAttribute('href', '/cv.pdf');
    await expect.element(page.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', 'https://www.linkedin.com/in/example');
    await expect.element(page.getByRole('link', { name: 'Write to me' })).toHaveAttribute('href', 'mailto:hello@example.com');
    await expect.element(page.getByRole('heading', { name: 'Architect, Example AG' })).toBeVisible();
  });
});
