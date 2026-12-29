import type { EstimateStatus, EstimatorName, FoodDto, MealDto, MealEstimateDto, SuggestedFoodDto } from '@jost/models';

// Round numbers, so the sums in the tests can be checked in the head
export const RICE: FoodDto = { id: 1, name: 'Rice, cooked', values: { kcal: 130, sugar: 0, protein: 3 } };
export const SALMON: FoodDto = { id: 2, name: 'Salmon, steamed', values: { kcal: 200, protein: 20 } };
export const BUTTER: FoodDto = { id: 3, name: 'Butter', values: { kcal: 750, sugar: 1, protein: 1 } };

export function estimate(estimator: EstimatorName, foods: SuggestedFoodDto[], status: EstimateStatus = 'done'): MealEstimateDto {
  return { estimator, model: `${estimator}-model`, status, foods, durationMs: status === 'done' ? 4000 : null, costUsd: null };
}

export function meal(changes: Partial<MealDto> = {}): MealDto {
  return {
    id: 'm1',
    eatenAt: '2026-12-29T11:30:00.000Z',
    eatenOn: '2026-12-29',
    hint: null,
    status: 'suggested',
    weighed: false,
    items: [],
    estimates: [],
    version: 0,
    canEdit: true,
    ...changes,
  };
}
