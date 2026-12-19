import type { TestRequest } from '@angular/common/http/testing';
import type { LearnLanguagesDto } from '@jost/models';

/** An account learning Darija only: no switch. The labels: those tests filter by. */
export function darijaOnly(labelIds: number[] = []): LearnLanguagesDto {
  return { chosen: 'darija', languages: ['darija'], learns: ['darija'], labelIds };
}

/**
 * Answers the LanguageStore's GET /learn/languages, which every learn page
 * makes when the first one opens. Gives how many it answered.
 */
export function answerLanguages(http: { match(url: string): TestRequest[] }, dto: LearnLanguagesDto = darijaOnly()): number {
  const requests = http.match('/api/learn/languages').filter(request => !request.cancelled);
  for (const request of requests) request.flush(dto);
  return requests.length;
}
