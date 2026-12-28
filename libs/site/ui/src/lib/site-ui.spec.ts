import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PRODUCTS, topicsOf } from '@jost/site/content';
import { page } from 'vitest/browser';
import { ProductCardComponent } from './product-card/product-card.component';
import { ScreenshotsComponent } from './screenshots/screenshots.component';

describe('site ui', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  it('makes the whole product card lead to its page, but its topics to theirs', async () => {
    const fixture = TestBed.createComponent(ProductCardComponent);
    fixture.componentRef.setInput('product', PRODUCTS[0]);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();

    const link = page.getByRole('link', { name: PRODUCTS[0].name, exact: true }).element();
    const card = page.getByRole('article').element().getBoundingClientRect();
    // A click in the picture, far from the link's text
    expect(document.elementFromPoint(card.x + 20, card.y + 20)).toBe(link);

    // The card's link lies over everything but these
    for (const topic of topicsOf(PRODUCTS[0])) {
      const own = page.getByRole('link', { name: topic.short, exact: true }).element();
      expect(own.getAttribute('href')).toBe(`/architecture/${topic.id}`);
      own.scrollIntoView();
      const { x, y, width, height } = own.getBoundingClientRect();
      expect(document.elementFromPoint(x + width / 2, y + height / 2)).toBe(own);
    }
  });

  it('puts phone screenshots side by side and wide ones below each other', async () => {
    await page.viewport(1200, 900);
    const shot = (name: string, width: number, height: number) => ({ src: `/images/${name}.webp`, alt: name, caption: name, width, height });
    const fixture = TestBed.createComponent(ScreenshotsComponent);
    fixture.componentRef.setInput('screenshots', [shot('one', 390, 780), shot('two', 390, 780)]);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
    const top = (name: string) => page.getByRole('img', { name }).element().getBoundingClientRect().top;
    expect(top('one')).toBe(top('two'));

    fixture.componentRef.setInput('screenshots', [shot('three', 1600, 1000), shot('four', 1600, 1000)]);
    await fixture.whenStable();
    expect(top('four')).toBeGreaterThan(top('three'));
  });
});
