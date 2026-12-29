import type { TestRequest } from '@angular/common/http/testing';
import type { EvaluationsRequest, EvaluationsResponse } from '@jost/models';

/** The questions an admin gets yes to, as `action type:id`, for tests that render the menu. */
export const ADMIN_ACCESS = [
  'can_view app:playground',
  'can_view app:admin',
  'can_view app:meals',
  'can_view set:darija',
  'can_capture set:darija',
  'can_wish set:darija',
  'can_record set:darija',
  'can_view set:german',
  'can_capture set:german',
  'can_wish set:german',
  'can_record set:german',
  'can_create_trip site:jost',
];

/**
 * Answers the access batches a test made, like the API's PDP would for an
 * account with these permissions (`action type:id`). Gives how many it
 * answered, so a test can wait until there was one.
 */
export function answerAccess(http: { match(url: string): TestRequest[] }, allowed: readonly string[]): number {
  const requests = http.match('/api/access/v1/evaluations').filter(request => !request.cancelled);
  for (const request of requests) {
    const { evaluations } = request.request.body as EvaluationsRequest;
    request.flush({
      evaluations: evaluations.map(({ action, resource }) => ({ decision: allowed.includes(`${action?.name} ${resource?.type}:${resource?.id}`) })),
    } satisfies EvaluationsResponse);
  }
  return requests.length;
}
