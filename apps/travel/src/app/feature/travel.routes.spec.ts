import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { TripDto } from '@jost/models';
import { LEAVE_APP } from '@jost/shared';
import { answerAccess } from '@jost/shared/testing';
import { TRAVEL_ROUTES } from './travel.routes';

const trip = (id: string, destination: string, photos: string[] = []): TripDto => ({
  id,
  destination,
  startsAt: '2025-10-01T08:00:00.000Z',
  endsAt: '2025-10-10T18:00:00.000Z',
  photos,
  photoLabels: {},
  labelOrder: [],
  routeMap: null,
});

const TRIPS: TripDto[] = [
  trip('2025-10-turkey', 'Istanbul, Turkey', ['1.jpg', '2.jpg']),
  trip('2024-05-morocco', 'Casablanca, Morocco'),
  trip('2023-08-peru', 'Lima, Peru'),
];

describe('travel routes', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(TRAVEL_ROUTES, withComponentInputBinding()), provideHttpClient(), provideHttpClientTesting()],
    });
    harness = await RouterTestingHarness.create();
    http = TestBed.inject(HttpTestingController);
  });

  /**
   * Navigates, answers the trips and session requests once they are made, and
   * waits for the page to settle. Open requests count as pending work, so
   * whenStable() would wait for them forever.
   */
  async function open(url: string): Promise<HTMLElement> {
    await harness.navigateByUrl(url);
    for (const request of http.match('/api/trips')) request.flush(TRIPS);
    for (const request of http.match('/api/auth/session')) request.flush({ user: null });
    await harness.fixture.whenStable();
    return harness.routeNativeElement as HTMLElement;
  }

  it('sends old links to a trip page to its photos in the gallery', async () => {
    await open('/trip/2024-05-morocco');

    expect(TestBed.inject(Router).url).toBe('/gallery?trip=2024-05-morocco');
  });
});

describe('editing trips', () => {
  const USER = { id: 'u1', email: 'me@example.com', name: 'Me' };
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let leaveApp: ReturnType<typeof vi.fn<(href: string) => void>>;

  beforeEach(async () => {
    leaveApp = vi.fn<(href: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(TRAVEL_ROUTES, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LEAVE_APP, useValue: leaveApp },
      ],
    });
    harness = await RouterTestingHarness.create();
    http = TestBed.inject(HttpTestingController);
  });

  /** Answers a request once the app has made it. match() takes the request off the queue, so it is kept. */
  async function answer(method: string, url: string, body: object): Promise<void> {
    const request = await vi.waitFor(() => {
      const [found] = http.match(r => r.method === method && r.url === url);
      if (!found) throw new Error(`No ${method} ${url} yet`);
      return found;
    });
    request.flush(body);
  }

  /**
   * Starts a navigation, answers what the guard and the page ask for, and
   * waits for it to finish. The account may do everything, as an admin.
   */
  async function open(url: string, user: typeof USER | null): Promise<HTMLElement> {
    const navigation = harness.navigateByUrl(url);
    await answer('GET', '/api/auth/session', { user });
    await vi.waitFor(() => expect(answerAccess(http, ['can_edit trip:2024-05-morocco', 'can_create_trip site:jost'])).toBeGreaterThan(0));
    await navigation;
    for (const request of http.match('/api/trips')) request.flush(TRIPS);
    await harness.fixture.whenStable();
    return harness.fixture.nativeElement as HTMLElement;
  }

  it("sends visitors to the site's login page and remembers where they wanted to go", async () => {
    // The navigation stays open while the page is left, so it is not awaited
    void harness.navigateByUrl('/trips/new');
    await answer('GET', '/api/auth/session', { user: null });

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/login?returnUrl=%2Ftrips%2Fnew'));
  });

  it('sends an account that may not edit the trip to the start page', async () => {
    void harness.navigateByUrl('/trip/2024-05-morocco/edit');
    await answer('GET', '/api/auth/session', { user: USER });
    await vi.waitFor(() => expect(answerAccess(http, [])).toBe(1));

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/'));
  });

  it('opens the editor with the trip for an account that may edit it', async () => {
    const page = await open('/trip/2024-05-morocco/edit', USER);

    expect(page.querySelector('h2')?.textContent).toContain('Edit trip');
    expect((page.querySelector('#trip-destination') as HTMLInputElement).value).toBe('Casablanca, Morocco');
  });
});
