import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ARCHITECTURE_TOPICS, PRODUCTS, PROFILE, type Profile, topicsOf } from '@jost/site/content';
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

  it('leads from the start page to the architecture and every product', async () => {
    await open('/');

    await expect.element(page.getByRole('heading', { level: 1, name: PROFILE.role })).toBeVisible();
    for (const product of PRODUCTS) {
      await expect.element(page.getByRole('link', { name: product.name, exact: true })).toHaveAttribute('href', `/products/${product.id}`);
    }
    for (const topic of ARCHITECTURE_TOPICS) {
      await expect.element(page.getByRole('link', { name: topic.name, exact: true })).toHaveAttribute('href', `/architecture/${topic.id}`);
    }
    for (const { title } of PROFILE.aiAtWork) await expect.element(page.getByRole('heading', { level: 3, name: title, exact: true })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'How the models run and compare' })).toHaveAttribute('href', '/architecture/ai-models');
    const headings = page.getByRole('heading', { level: 2 }).elements();
    expect(headings.map(heading => heading.textContent)).toEqual(['AI at work here', 'Architecture', 'Products', 'What I bring']);
  });

  it('shows the architecture before the products that stand on it', async () => {
    await open('/products');

    for (const topic of ARCHITECTURE_TOPICS) {
      await expect.element(page.getByRole('link', { name: topic.name, exact: true })).toHaveAttribute('href', `/architecture/${topic.id}`);
    }
    const headings = page.getByRole('heading', { level: 2 }).elements();
    expect(headings.map(heading => heading.textContent)).toEqual(['The architecture', 'Built on it']);
  });

  for (const topic of ARCHITECTURE_TOPICS) {
    it(`explains ${topic.name}: a picture, how it works, the alternatives and the price`, async () => {
      await open(`/architecture/${topic.id}`);

      await expect.element(page.getByRole('heading', { level: 1, name: topic.name })).toBeVisible();
      await expect.element(page.getByRole('img', { name: topic.diagram.alt })).toBeInTheDocument();
      for (const { title } of [...topic.points, ...topic.rejected]) await expect.element(page.getByRole('heading', { name: title })).toBeVisible();
      await expect.element(page.getByText(topic.price)).toBeVisible();
      // No topic without a product: it would describe something that is not in use
      const products = PRODUCTS.filter(product => product.topics.includes(topic.id));
      expect(products.length).toBeGreaterThan(0);
      for (const product of products) {
        await expect.element(page.getByRole('link', { name: product.name, exact: true })).toHaveAttribute('href', `/products/${product.id}`);
      }
    });
  }

  for (const product of PRODUCTS) {
    it(`explains ${product.name}: pictures, decisions, and what can be opened without an account`, async () => {
      await open(`/products/${product.id}`);

      await expect.element(page.getByRole('heading', { level: 1, name: product.name })).toBeVisible();
      for (const shot of product.screenshots) await expect.element(page.getByRole('img', { name: shot.alt })).toBeInTheDocument();
      for (const decision of product.decisions) await expect.element(page.getByRole('heading', { name: decision.title })).toBeVisible();
      for (const topic of topicsOf(product)) await expect.element(page.getByRole('link', { name: topic.name, exact: true })).toBeVisible();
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

  it('shows the work with AI and leads to what stands behind it', async () => {
    await render(PROFILE);

    await expect.element(page.getByRole('heading', { name: 'Working with AI' })).toBeVisible();
    await expect.element(page.getByText(PROFILE.ai)).toBeVisible();
    for (const { title } of PROFILE.aiAtWork) await expect.element(page.getByRole('heading', { name: title })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'AI models on my own server' })).toHaveAttribute('href', '/architecture/ai-models');
    await expect.element(page.getByRole('link', { name: 'Developing with AI agents' })).toHaveAttribute('href', '/architecture/ai-coding');
  });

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
