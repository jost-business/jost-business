import { type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import { type FoodDto, type MealDto, sumNutrients } from '@jost/models';
import { formatAmount } from './amount';
import { DayGoalComponent } from './day-goal/day-goal.component';
import { EstimateComparisonComponent } from './estimate-comparison/estimate-comparison.component';
import { FoodPickerComponent } from './food-picker/food-picker.component';
import { FoodRowComponent } from './food-row/food-row.component';
import { MealCardComponent } from './meal-card/meal-card.component';
import { NutrientListComponent } from './nutrient-list/nutrient-list.component';

const RICE: FoodDto = { id: 1, name: 'Rice, cooked', values: { kcal: 130, sugar: 0.1 } };
const SALMON: FoodDto = { id: 2, name: 'Salmon, steamed', values: { kcal: 200 } };

function render<T>(component: Type<T>, inputs: Record<string, unknown>): ComponentFixture<T> {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(component);
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  fixture.detectChanges();
  return fixture;
}

describe('formatAmount', () => {
  it('rounds calories, keeps a decimal for little, and has a dash for unknown', () => {
    expect([formatAmount(612.4, 'kcal'), formatAmount(3.26, 'g'), formatAmount(26.4, 'g'), formatAmount(null, 'g')]).toEqual([
      '612 kcal',
      '3.3 g',
      '26 g',
      '–',
    ]);
  });
});

describe('DayGoalComponent', () => {
  it('says how much is left, and how much it is over', async () => {
    const fixture = render(DayGoalComponent, { eatenKcal: 1500.4, goalKcal: 1900 });
    await expect.element(page.getByText('400 kcal left')).toBeVisible();

    fixture.componentRef.setInput('eatenKcal', 2020);
    await expect.element(page.getByText('120 kcal over the goal')).toBeVisible();
  });

  it('shows only what was eaten without a goal', async () => {
    render(DayGoalComponent, { eatenKcal: 500, goalKcal: null });

    await expect.element(page.getByText('500 kcal')).toBeVisible();
    expect(page.getByText(/left|over|of/).elements()).toHaveLength(0);
  });
});

describe('NutrientListComponent', () => {
  it('marks sums that lack a value, and has the rest one tap away', async () => {
    const totals = sumNutrients([
      { grams: 200, values: { ...RICE.values, sugar: 10, zinc: 1 } },
      { grams: 100, values: SALMON.values },
    ]);
    render(NutrientListComponent, { totals });

    await expect.element(page.getByText('460 kcal')).toBeVisible();
    await expect.element(page.getByText('at least 20 g')).toBeVisible();
    await expect.element(page.getByText('Zinc')).not.toBeVisible();
    await userEvent.click(page.getByText('All values'));
    await expect.element(page.getByText('Zinc')).toBeVisible();
    await expect.element(page.getByText('at least 2 mg')).toBeVisible();
  });
});

describe('FoodRowComponent, remembered', () => {
  it('says where the food comes from when it is not what the model said', async () => {
    render(FoodRowComponent, { food: SALMON, grams: 100, suggestedName: 'trout', remembered: true });

    await expect.element(page.getByText('As you chose last time for “trout”')).toBeVisible();
  });
});

describe('MealCardComponent', () => {
  const MEAL: MealDto = {
    id: 'm1',
    eatenAt: new Date(2026, 11, 29, 12, 30).toISOString(),
    eatenOn: '2026-12-29',
    hint: null,
    status: 'confirmed',
    weighed: false,
    items: [{ foodId: 1, name: RICE.name, grams: 200, values: RICE.values, suggestedName: null, suggestedGrams: null }],
    estimates: [],
    version: 1,
    canEdit: true,
  };

  it('opens the meal and says what it holds, or what is still to do', async () => {
    const fixture = render(MealCardComponent, { meal: MEAL, photoUrl: 'data:,' });

    const link = page.getByRole('link', { name: /12:30.*260 kcal.*0.2 g sugar.*Rice, cooked/ });
    await expect.element(link).toHaveAttribute('href', '/m1');

    fixture.componentRef.setInput('meal', { ...MEAL, status: 'suggested', items: [] });
    await expect.element(page.getByRole('link', { name: /Ready to check/ })).toBeVisible();
  });
});

describe('FoodRowComponent', () => {
  function row(inputs: Record<string, unknown>) {
    const fixture = render(FoodRowComponent, { grams: 125, food: RICE, ...inputs });
    const grams: number[] = [];
    fixture.componentInstance.gramsChanged.subscribe(value => grams.push(value));
    return { fixture, grams };
  }

  it('changes the weight in steps of ten or as typed', async () => {
    const { grams } = row({});
    await expect.element(page.getByText('163 kcal · 0.1 g sugar')).toBeVisible();

    await userEvent.click(page.getByRole('button', { name: '10 g more' }));
    await userEvent.click(page.getByRole('button', { name: '10 g less' }));
    await userEvent.fill(page.getByRole('spinbutton', { name: 'Grams' }), '80');
    await userEvent.fill(page.getByRole('spinbutton', { name: 'Grams' }), '');

    // From 125, which rounds to 130
    expect(grams).toEqual([140, 120, 80, 0]);
  });

  it('asks for a food where none was clear', async () => {
    row({ food: null, suggestedName: 'pink fish' });

    await expect.element(page.getByText('Not clear which food this is')).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Choose food for pink fish' })).toBeVisible();
  });

  it("only shows another account's meal", async () => {
    row({ readOnly: true });

    await expect.element(page.getByText('125 g')).toBeVisible();
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });
});

describe('FoodPickerComponent', () => {
  it('offers what it may be, searches, and closes with Escape', async () => {
    const fixture = render(FoodPickerComponent, { heading: 'Which food is it?', alternatives: [SALMON] });
    const chosen: FoodDto[] = [];
    const typed: string[] = [];
    const closed = vi.fn();
    fixture.componentInstance.chosen.subscribe(food => chosen.push(food));
    fixture.componentInstance.typed.subscribe(text => typed.push(text));
    fixture.componentInstance.closed.subscribe(closed);

    await expect.element(page.getByRole('dialog', { name: 'Which food is it?' })).toBeVisible();
    // On the first food the ring would look like a choice already made
    await expect.element(page.getByRole('heading', { name: 'Which food is it?' })).toHaveFocus();
    await userEvent.click(page.getByRole('button', { name: /Salmon, steamed/ }));
    await userEvent.fill(page.getByRole('searchbox', { name: 'Search the food table' }), 'rice');
    expect(typed).toEqual(['rice']);

    fixture.componentRef.setInput('foods', [RICE]);
    await userEvent.click(page.getByRole('button', { name: /Rice, cooked/ }));
    expect(chosen).toEqual([SALMON, RICE]);

    fixture.componentRef.setInput('foods', []);
    await expect.element(page.getByRole('status')).toMatchTextContent(/Nothing found/);
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  });
});

describe('EstimateComparisonComponent', () => {
  it('puts the models beside what was on the plate', async () => {
    render(EstimateComparisonComponent, {
      kcal: 600,
      sugar: 5,
      estimates: [
        { estimator: 'hosted', model: 'big', status: 'done', kcal: 650, sugar: 4, unmatched: 1, durationMs: 6200, costUsd: 0.021 },
        { estimator: 'ollama', model: 'small', status: 'running', kcal: null, sugar: null, unmatched: 0, durationMs: null, costUsd: null },
      ],
    });

    const [plate, hosted, local] = page.getByRole('listitem').all();
    await expect.element(plate).toMatchTextContent(/600 kcal/);
    await expect.element(hosted).toMatchTextContent(/650 kcal.*big · 6 s · 2.1 US cents · without 1 unclear food/);
    await expect.element(local).toMatchTextContent(/Local model.*Still looking/);
  });
});
