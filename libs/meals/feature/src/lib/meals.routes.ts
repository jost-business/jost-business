import type { Route, UrlSegment } from '@angular/router';

const MEAL_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The pages of the Meals app; the app puts them behind its guard. */
export const MEALS_ROUTES: Route[] = [
  {
    // ?date=YYYY-MM-DD for another day than today
    path: '',
    pathMatch: 'full',
    title: 'Meals',
    loadComponent: () => import('./day-page/day-page.component').then(m => m.DayPageComponent),
  },
  {
    path: 'add',
    title: 'Add a meal · Meals',
    loadComponent: () => import('./add-page/add-page.component').then(m => m.AddPageComponent),
  },
  {
    path: 'settings',
    title: 'Settings · Meals',
    loadComponent: () => import('./settings-page/settings-page.component').then(m => m.SettingsPageComponent),
  },
  {
    // ?view=month and ?date=YYYY-MM-DD for another month or week than this one
    path: 'history',
    title: 'History · Meals',
    loadComponent: () => import('./history-page/history-page.component').then(m => m.HistoryPageComponent),
  },
  {
    path: 'models',
    title: 'Models · Meals',
    loadComponent: () => import('./models-page/models-page.component').then(m => m.ModelsPageComponent),
  },
  {
    path: ':id',
    canMatch: [(_route: Route, [id]: UrlSegment[]) => MEAL_ID.test(id?.path ?? '')],
    title: 'Meal · Meals',
    loadComponent: () => import('./meal-page/meal-page.component').then(m => m.MealPageComponent),
  },
];
