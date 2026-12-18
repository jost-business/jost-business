import type postgres from 'postgres';
import { type HardWordDto, LEARN_LANGUAGE_CODES, type LearnerProgressDto, type LearnLanguage, type SetProgressDto } from '@jost/models';

/**
 * Days (due today, streaks) are counted in the site's time zone. The site has
 * one; a learner elsewhere would need theirs stored with the account.
 */
export const PROGRESS_TIME_ZONE = 'Europe/Zurich';

/** Ratings closer together than this belong to one study session. */
export const SESSION_GAP_MS = 5 * 60 * 1000;

/** How many of a learner's hardest words the overview lists per set. */
export const HARD_WORDS = 5;

/**
 * How a learner is doing in each set they learn (ADR 0013), from their
 * progress rows and review log only: nothing is tracked in the browser.
 * Answers null when there is no such account.
 */
export async function learnerProgress(sql: postgres.Sql, userId: string): Promise<LearnerProgressDto | null> {
  const tz = PROGRESS_TIME_ZONE;
  const [account] = await sql<{ lastLoginAt: Date | null; today: string }[]>`
    SELECT last_login_at AS "lastLoginAt", (now() AT TIME ZONE ${tz})::date::text AS today FROM users WHERE id = ${userId}
  `;
  if (!account) return null;

  // A card without a progress row has never been rated: it is new for this learner
  const counts = await sql<{ language: LearnLanguage; cards: number; new: number; learning: number; learned: number; dueToday: number }[]>`
    SELECT m.language,
      count(c.id)::int AS cards,
      count(c.id) FILTER (WHERE p.card_id IS NULL OR p.fsrs_state = 0)::int AS new,
      count(p.card_id) FILTER (WHERE p.fsrs_state IN (1, 3))::int AS learning,
      count(p.card_id) FILTER (WHERE p.fsrs_state = 2)::int AS learned,
      count(p.card_id) FILTER (
        WHERE p.fsrs_state <> 0 AND p.due < ((now() AT TIME ZONE ${tz})::date + 1)::timestamp AT TIME ZONE ${tz}
      )::int AS "dueToday"
    FROM learn_set_members m
    LEFT JOIN learn_cards c ON c.language = m.language
    LEFT JOIN learn_progress p ON p.card_id = c.id AND p.user_id = m.user_id
    WHERE m.user_id = ${userId}
    GROUP BY m.language
  `;

  // Gaps to the rating before, per set; one session's gaps add up to its span
  const reviews = await sql<{ language: LearnLanguage; reviewsLast7Days: number; lastReviewAt: Date | null; timeSpentMs: number }[]>`
    SELECT language,
      count(*) FILTER (WHERE reviewed_at > now() - interval '7 days')::int AS "reviewsLast7Days",
      max(reviewed_at) AS "lastReviewAt",
      coalesce(sum(gap_ms) FILTER (WHERE gap_ms < ${SESSION_GAP_MS}), 0)::float8 AS "timeSpentMs"
    FROM (
      SELECT c.language, r.reviewed_at,
        extract(epoch FROM r.reviewed_at - lag(r.reviewed_at) OVER (PARTITION BY c.language ORDER BY r.reviewed_at)) * 1000 AS gap_ms
      FROM learn_reviews r JOIN learn_cards c ON c.id = r.card_id
      WHERE r.user_id = ${userId}
    ) g
    GROUP BY language
  `;

  const days = await sql<{ language: LearnLanguage; day: string }[]>`
    SELECT DISTINCT c.language, (r.reviewed_at AT TIME ZONE ${tz})::date::text AS day
    FROM learn_reviews r JOIN learn_cards c ON c.id = r.card_id
    WHERE r.user_id = ${userId} AND r.reviewed_at > now() - interval '400 days'
  `;

  const hard = await sql<(HardWordDto & { language: LearnLanguage })[]>`
    SELECT language, "cardId", front, back, lapses FROM (
      SELECT c.language, c.id AS "cardId", c.front, c.back, p.lapses,
        row_number() OVER (PARTITION BY c.language ORDER BY p.lapses DESC, c.front) AS rank
      FROM learn_progress p JOIN learn_cards c ON c.id = p.card_id
      WHERE p.user_id = ${userId} AND p.lapses > 0
    ) h
    WHERE rank <= ${HARD_WORDS}
    ORDER BY lapses DESC, front
  `;

  const sets = counts
    .sort((a, b) => LEARN_LANGUAGE_CODES.indexOf(a.language) - LEARN_LANGUAGE_CODES.indexOf(b.language))
    .map(({ language, ...count }): SetProgressDto => {
      const log = reviews.find(row => row.language === language);
      return {
        language,
        ...count,
        reviewsLast7Days: log?.reviewsLast7Days ?? 0,
        lastReviewAt: log?.lastReviewAt?.toISOString() ?? null,
        timeSpentMs: Math.round(log?.timeSpentMs ?? 0),
        streakDays: streak(
          days.filter(row => row.language === language).map(row => row.day),
          account.today,
        ),
        hardWords: hard.filter(row => row.language === language).map(({ cardId, front, back, lapses }) => ({ cardId, front, back, lapses })),
      };
    });
  return { accountId: userId, lastLoginAt: account.lastLoginAt?.toISOString() ?? null, sets };
}

/**
 * Days in a row with a review, counted back from today. A streak that ended
 * yesterday still counts: today may still come.
 *
 * @param days the days with a review, as YYYY-MM-DD, in any order
 * @param today YYYY-MM-DD in the same time zone
 */
export function streak(days: readonly string[], today: string): number {
  const reviewed = new Set(days);
  let day = reviewed.has(today) ? today : previousDay(today);
  let count = 0;
  while (reviewed.has(day)) {
    count++;
    day = previousDay(day);
  }
  return count;
}

function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
