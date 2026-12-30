import type postgres from 'postgres';
import { type DaySummaryDto, type NutrientValues, sumNutrients } from '@jost/models';

/** What an account ate on each day from the first to the last. Its own meals only, for an admin too. */
export async function loadDaySummaries(sql: postgres.Sql, ownerId: string, from: string, to: string): Promise<DaySummaryDto[]> {
  const [days, items] = await Promise.all([
    sql<Omit<DaySummaryDto, 'totals'>[]>`
      SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
        (SELECT kcal FROM meal_goals g WHERE g.user_id = ${ownerId} AND g.starts_on <= d.day ORDER BY g.starts_on DESC LIMIT 1) AS "goalKcal",
        count(m.confirmed_at)::int AS checked, (count(m.id) - count(m.confirmed_at))::int AS open
      FROM generate_series(${from}::date::timestamp, ${to}::date::timestamp, '1 day') AS s(at)
        CROSS JOIN LATERAL (SELECT s.at::date AS day) d
        LEFT JOIN meals m ON m.owner_id = ${ownerId} AND m.eaten_on = d.day
      GROUP BY d.day ORDER BY d.day
    `,
    sql<{ date: string; grams: number; values: NutrientValues }[]>`
      SELECT to_char(m.eaten_on, 'YYYY-MM-DD') AS date, i.grams, i.nutrients AS values
      FROM meals m JOIN meal_items i ON i.meal_id = m.id
      WHERE m.owner_id = ${ownerId} AND m.eaten_on BETWEEN ${from}::date AND ${to}::date AND m.confirmed_at IS NOT NULL
    `,
  ]);
  const itemsOf = Map.groupBy(items, ({ date }) => date);
  return days.map(day => ({ ...day, totals: sumNutrients(itemsOf.get(day.date) ?? []) }));
}
