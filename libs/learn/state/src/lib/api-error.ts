import { HttpErrorResponse } from '@angular/common/http';

/** A failure the app has put into words for the user already. */
export class LearnError extends Error {}

/** A message for the user. The API answers errors with { message } (@fastify/sensible). */
export function apiErrorMessage(error: unknown): string {
  if (error instanceof LearnError) return error.message;
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'No connection to the server';
    const message = (body(error.error) as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message) return message;
    return `The server answered ${error.status}`;
  }
  return 'Something went wrong';
}

/** The error body as JSON; with responseType 'arraybuffer' it comes as bytes. */
function body(content: unknown): unknown {
  if (!(content instanceof ArrayBuffer)) return content;
  try {
    return JSON.parse(new TextDecoder().decode(content));
  } catch {
    return null;
  }
}
