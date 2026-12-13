import { HttpErrorResponse } from '@angular/common/http';

/** A message for the user. The API answers errors with { message } (@fastify/sensible). */
export function apiErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'No connection to the server';
    const message = (error.error as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message) return message;
    return `The server answered ${error.status}`;
  }
  return 'Something went wrong';
}
