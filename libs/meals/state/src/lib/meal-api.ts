import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import type { Observable } from 'rxjs';
import type {
  DaySummaryDto,
  FoodDto,
  MealConfirm,
  MealCopy,
  MealCreate,
  MealDayDto,
  MealDto,
  MealGoalChange,
  MealGoalDto,
  MeasuredMealDto,
} from '@jost/models';
import { API_BASE_URL, BYPASS_SERVICE_WORKER } from '@jost/shared';

/** Past the service worker, whose own 504 would hide that there is no connection. */
const headers = BYPASS_SERVICE_WORKER;

/** The addresses of the Meals API in one place; what to do with the answers is the stores'. */
@Injectable({ providedIn: 'root' })
export class MealApi {
  private readonly http = inject(HttpClient);
  private readonly url = `${inject(API_BASE_URL)}/meals`;

  day(date: string): Observable<MealDayDto> {
    return this.http.get<MealDayDto>(this.url, { params: { date }, headers });
  }

  add(meal: MealCreate, photo: File): Observable<MealDto> {
    const form = new FormData();
    form.append('id', meal.id);
    form.append('eatenAt', meal.eatenAt);
    form.append('eatenOn', meal.eatenOn);
    if (meal.hint) form.append('hint', meal.hint);
    // Last: the API reads the fields before it takes the file
    form.append('photo', photo);
    return this.http.post<MealDto>(this.url, form, { headers });
  }

  meal(id: string): Observable<MealDto> {
    return this.http.get<MealDto>(this.of(id), { headers });
  }

  confirm(id: string, meal: MealConfirm): Observable<MealDto> {
    return this.http.put<MealDto>(this.of(id), meal, { headers });
  }

  delete(id: string): Observable<unknown> {
    return this.http.delete(this.of(id), { headers });
  }

  estimateAgain(id: string): Observable<MealDto> {
    return this.http.post<MealDto>(`${this.of(id)}/estimates`, null, { headers });
  }

  eatAgain(id: string, copy: MealCopy): Observable<MealDto> {
    return this.http.post<MealDto>(`${this.of(id)}/copies`, copy, { headers });
  }

  /** For an <img>: the session cookie goes along by itself. */
  photoUrl(id: string): string {
    return `${this.of(id)}/photo`;
  }

  foods(q: string): Observable<FoodDto[]> {
    return this.http.get<FoodDto[]>(`${this.url}/foods`, { params: { q }, headers });
  }

  goal(date: string): Observable<MealGoalDto> {
    return this.http.get<MealGoalDto>(`${this.url}/goal`, { params: { date }, headers });
  }

  setGoal(goal: MealGoalChange): Observable<MealGoalDto> {
    return this.http.put<MealGoalDto>(`${this.url}/goal`, goal, { headers });
  }

  days(from: string, to: string): Observable<DaySummaryDto[]> {
    return this.http.get<DaySummaryDto[]>(`${this.url}/days`, { params: { from, to }, headers });
  }

  measurements(): Observable<MeasuredMealDto[]> {
    return this.http.get<MeasuredMealDto[]>(`${this.url}/measurements`, { headers });
  }

  private of(id: string): string {
    return `${this.url}/${encodeURIComponent(id)}`;
  }
}

/** A message for the user. The API answers errors with { message } (@fastify/sensible). */
export function apiErrorMessage(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) return 'Something went wrong';
  if (error.status === 0) return 'No connection to the server';
  if (error.status === 413) return 'This photo is too large (25 MB at most)';
  const message = (error.error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : `The server answered ${error.status}`;
}
