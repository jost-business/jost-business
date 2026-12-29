import type { MeasuredEstimateDto, MeasuredMealDto } from '@jost/models';
import { compareModels } from './compare-models';

const said = (estimator: 'hosted' | 'ollama', kcal: number | null, more: Partial<MeasuredEstimateDto> = {}): MeasuredEstimateDto => ({
  estimator,
  model: estimator,
  promptVersion: '1',
  photoEdge: 640,
  status: 'done',
  kcal,
  sugar: null,
  durationMs: 1000,
  costUsd: null,
  ...more,
});
const weighed = (kcal: number | null, estimates: MeasuredEstimateDto[], sugar: number | null = null): MeasuredMealDto => ({
  id: 'm',
  eatenOn: '2026-12-29',
  kcal,
  sugar,
  estimates,
});

describe('compareModels', () => {
  it('keeps how far a model is off apart from the direction, the most accurate model first', () => {
    const [first, second] = compareModels([
      weighed(500, [said('ollama', 600, { sugar: 12 }), said('hosted', 520)], 10),
      weighed(400, [said('ollama', 300, { sugar: 2 }), said('hosted', 360)], 10),
    ]);

    expect(first).toMatchObject({ estimator: 'hosted', kcalOff: 30, kcalBias: -10, closest: 2, shared: 2, sugarOff: null });
    // Too much once, too little once: the days would come out right, the meals not
    expect(second).toMatchObject({ estimator: 'ollama', kcalOff: 100, kcalBias: 0, closest: 0, shared: 2, sugarOff: 5 });
  });

  it('counts what cannot be compared instead of mixing it in', () => {
    const [hosted, local] = compareModels([
      weighed(500, [said('hosted', 510, { costUsd: 0.02 }), said('ollama', null, { status: 'failed', durationMs: 900_000 })]),
      weighed(500, [said('hosted', null, { costUsd: 0.04 }), said('ollama', 700)]),
      // Something on the scales has no value in the table
      weighed(null, [said('hosted', 300, { durationMs: 9000 }), said('ollama', 300, { durationMs: 3000 })]),
    ]);

    expect(hosted).toMatchObject({ meals: 3, compared: 1, unclear: 1, failed: 0, incomplete: 1, kcalOff: 10, shared: 0, durationMs: 1000, costUsd: 0.03 });
    expect(local).toMatchObject({ meals: 3, compared: 1, unclear: 0, failed: 1, incomplete: 1, kcalOff: 200, durationMs: 2000, costUsd: null });
  });

  it('measures another photo size or prompt by itself', () => {
    const results = compareModels([
      weighed(500, [said('ollama', 600)]),
      weighed(500, [said('ollama', 550, { photoEdge: 320 })]),
      weighed(500, [said('ollama', 520, { promptVersion: '2' })]),
    ]);

    expect(results.map(({ photoEdge, promptVersion, kcalOff }) => [photoEdge, promptVersion, kcalOff])).toEqual([
      [640, '2', 20],
      [320, '1', 50],
      [640, '1', 100],
    ]);
  });

  it('does not put a lucky first meal before a model known from many', () => {
    const many = Array.from({ length: 30 }, () => weighed(500, [said('ollama', 600)]));
    const results = compareModels([weighed(500, [said('ollama', 505, { photoEdge: 320 })]), ...many]);

    expect(results.map(({ photoEdge, compared, early }) => [photoEdge, compared, early])).toEqual([
      [640, 30, false],
      [320, 1, true],
    ]);
  });

  it('has nothing to say without weighed meals', () => {
    expect(compareModels([])).toEqual([]);
  });
});
