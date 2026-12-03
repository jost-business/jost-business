import { computed, effect, inject, type WritableResource } from '@angular/core';
import { HttpClient, httpResource } from '@angular/common/http';
import { defer, map, type Observable, tap } from 'rxjs';
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';
import type { NewTripRequest, PhotoLabelChange, Trip, TripDto, TripInput } from '@jost/models';
import { API_BASE_URL } from '../services/api';
import { Clock } from '../services/clock';
import {
  daysBetweenTrips,
  isTripCompleted,
  isTripInProgress,
  startOfNextDay,
  tripDuration,
  tripStatus,
} from '../utils/trip';

const DAY = 24 * 60 * 60 * 1000;

export type TripFilter = 'all' | 'upcoming' | 'completed';

/** One line of the trip overview, with everything the table shows already worked out. */
export interface TripRow {
  trip: Trip;
  completed: boolean;
  status: string;
  duration: string;
  /** Days since the previous trip ended, or null for the first trip. */
  daysBetween: number | null;
}

export interface TripYear {
  year: number;
  rows: TripRow[];
}

/**
 * All trip state in one place: the trips from the API, what is current at
 * the clock's time, and the overview filter.
 *
 * Members starting with _ are private to the store; components only see the
 * state, computeds and methods without the prefix.
 */
export const TripsStore = signalStore(
  { providedIn: 'root' },

  // The only state the store owns itself; everything else is derived
  withState({ filter: 'all' as TripFilter }),

  withProps(() => {
    const apiBaseUrl = inject(API_BASE_URL);
    return {
      _apiBaseUrl: apiBaseUrl,
      _http: inject(HttpClient),
      _clock: inject(Clock),
      // Fetched once when something first reads it; the request runs again only on reload()
      _tripsResource: httpResource(() => `${apiBaseUrl}/trips`, { parse: raw => toTrips(raw, apiBaseUrl) }),
    };
  }),

  withComputed(({ _tripsResource, _clock }) => ({
    /**
     * All trips, newest first. Empty while loading or after an error: value()
     * throws while the resource is in its error state, so it is only read once
     * hasValue() confirms there is one.
     */
    trips: computed(() => (_tripsResource.hasValue() ? _tripsResource.value() : [])),
    isLoading: _tripsResource.isLoading,
    error: _tripsResource.error,
    now: _clock.now,
  })),

  withComputed(({ trips, now }) => ({
    /** The nearest trip that has not started yet. */
    nextTrip: computed<Trip | undefined>(() =>
      trips()
        .filter(trip => trip.from.getTime() > now())
        .sort((a, b) => a.from.getTime() - b.from.getTime())[0],
    ),
    currentTrip: computed(() => trips().find(trip => isTripInProgress(trip, now()))),
  })),

  withComputed(({ trips, now, filter, nextTrip, currentTrip }) => ({
    /** The trip that is in progress, otherwise the next upcoming one. */
    currentOrNextTrip: computed(() => currentTrip() ?? nextTrip()),

    /** The overview rows matching the filter, grouped by the year a trip starts in, newest first. */
    years: computed<TripYear[]>(() => {
      const at = now();
      const all = trips();
      const years = new Map<number, TripRow[]>();
      all.forEach((trip, index) => {
        const completed = isTripCompleted(trip, at);
        if (filter() === 'upcoming' && completed) return;
        if (filter() === 'completed' && !completed) return;
        // Newest first, so the previous trip is the next one in the list
        const previous = all[index + 1];
        const row: TripRow = {
          trip,
          completed,
          status: tripStatus(trip, at),
          duration: tripDuration(trip),
          daysBetween: previous ? daysBetweenTrips(previous, trip) : null,
        };
        const year = trip.from.getFullYear();
        years.set(year, [...(years.get(year) ?? []), row]);
      });
      return [...years].map(([year, rows]) => ({ year, rows })).sort((a, b) => b.year - a.year);
    }),

    /**
     * The next instant at which anything derived from the time changes: a trip
     * starts or ends, "in N days" counts down, or a new calendar day begins.
     */
    _nextChangeAt: computed(() => {
      const at = now();
      const candidates = [startOfNextDay(at)];
      for (const trip of trips()) {
        const start = trip.from.getTime();
        const end = trip.to.getTime();
        if (start > at) candidates.push(start, at + ((start - at) % DAY || DAY));
        if (end > at) candidates.push(end);
      }
      return Math.min(...candidates);
    }),
  })),

  withMethods(store => ({
    setFilter(filter: TripFilter): void {
      patchState(store, { filter });
    },

    /** Loads the trips again, for example after a failed request. */
    reload(): void {
      store._tripsResource.reload();
    },

    /** Reads the trips signal, so calling it inside a computed or template stays reactive. */
    tripById(id: string): Trip | undefined {
      return store.trips().find(trip => trip.id === id);
    },

    /**
     * Saves a new trip (needs a login) once subscribed to, and adds it to the
     * list without loading everything again.
     */
    createTrip(request: NewTripRequest): Observable<Trip> {
      return store._http
        .post<TripDto>(`${store._apiBaseUrl}/trips`, request)
        .pipe(map(dto => upsert(store._tripsResource, dto, store._apiBaseUrl)));
    },

    /** Saves changes to a trip (needs a login) once subscribed to, and updates it in the list. */
    updateTrip(id: string, input: TripInput): Observable<Trip> {
      return store._http
        .put<TripDto>(`${store._apiBaseUrl}/trips/${id}`, input)
        .pipe(map(dto => upsert(store._tripsResource, dto, store._apiBaseUrl)));
    },

    /**
     * Uploads one photo to a trip (needs a login) once subscribed to. The API
     * shrinks it and answers with the trip, which replaces the one in the list.
     */
    uploadPhoto(tripId: string, file: File): Observable<Trip> {
      const body = new FormData();
      body.append('photo', file);
      return store._http
        .post<TripDto>(`${store._apiBaseUrl}/trips/${tripId}/photos`, body)
        .pipe(map(dto => upsert(store._tripsResource, dto, store._apiBaseUrl)));
    },

    /**
     * Saves a new order of a trip's photos (needs a login) once subscribed to.
     * The list shows the new order right away; if saving fails, the trip goes
     * back to how it was before.
     */
    reorderPhotos(tripId: string, photoNames: string[]): Observable<Trip> {
      return defer(() => {
        const before = store.trips().find(trip => trip.id === tripId);
        if (before) {
          const byName = new Map(before.photos.map(photo => [photo.name, photo]));
          const photos = photoNames.flatMap(name => byName.get(name) ?? []);
          replace(store._tripsResource, { ...before, photos });
        }
        return store._http.put<TripDto>(`${store._apiBaseUrl}/trips/${tripId}/photos`, { photos: photoNames }).pipe(
          map(dto => upsert(store._tripsResource, dto, store._apiBaseUrl)),
          tap({ error: () => before && replace(store._tripsResource, before) }),
        );
      });
    },

    /**
     * Gives a label to photos and/or takes it off others (needs a login) once
     * subscribed to. The API answers with the trip and its labels.
     */
    labelPhotos(tripId: string, change: PhotoLabelChange): Observable<Trip> {
      return store._http
        .patch<TripDto>(`${store._apiBaseUrl}/trips/${tripId}/photo-labels`, change)
        .pipe(map(dto => upsert(store._tripsResource, dto, store._apiBaseUrl)));
    },

    /**
     * Saves the order of a trip's labels (needs a login) once subscribed to.
     * Shown right away; if saving fails, the old order comes back.
     */
    orderLabels(tripId: string, labels: string[]): Observable<Trip> {
      return defer(() => {
        const before = store.trips().find(trip => trip.id === tripId);
        if (before) replace(store._tripsResource, { ...before, labelOrder: labels });
        return store._http.put<TripDto>(`${store._apiBaseUrl}/trips/${tripId}/label-order`, { labels }).pipe(
          map(dto => upsert(store._tripsResource, dto, store._apiBaseUrl)),
          tap({ error: () => before && replace(store._tripsResource, before) }),
        );
      });
    },

    /**
     * Sets the route map of a trip (needs a login) once subscribed to, which
     * makes it a road trip; an earlier map is replaced.
     */
    uploadRouteMap(tripId: string, file: File): Observable<Trip> {
      const body = new FormData();
      body.append('map', file);
      return store._http
        .put<TripDto>(`${store._apiBaseUrl}/trips/${tripId}/route-map`, body)
        .pipe(map(dto => upsert(store._tripsResource, dto, store._apiBaseUrl)));
    },

    /** Takes the route map off a trip (needs a login) once subscribed to. */
    deleteRouteMap(tripId: string): Observable<Trip> {
      return store._http
        .delete<TripDto>(`${store._apiBaseUrl}/trips/${tripId}/route-map`)
        .pipe(map(dto => upsert(store._tripsResource, dto, store._apiBaseUrl)));
    },

    /** Deletes a photo of a trip (needs a login) once subscribed to. */
    deletePhoto(tripId: string, photoName: string): Observable<Trip> {
      return store._http
        .delete<TripDto>(`${store._apiBaseUrl}/trips/${tripId}/photos/${encodeURIComponent(photoName)}`)
        .pipe(map(dto => upsert(store._tripsResource, dto, store._apiBaseUrl)));
    },
  })),

  withHooks({
    onInit(store) {
      // One timer to exactly the next change instead of polling; when it fires
      // the clock moves on, _nextChangeAt is recomputed and this schedules again
      effect(() => store._clock.refreshAt(store._nextChangeAt()));
    },
  }),
);

/** Turns the API's JSON into trips, newest first, with real Date objects. */
function toTrips(raw: unknown, apiBaseUrl: string): Trip[] {
  if (!Array.isArray(raw)) throw new Error('Expected a list of trips from the API');
  return sortNewestFirst((raw as TripDto[]).map(dto => toTrip(dto, apiBaseUrl)));
}

/** The API sends photo names; the photos themselves are at /photos/<trip>/<name>. */
function toTrip(dto: TripDto, apiBaseUrl: string): Trip {
  const url = (name: string) => `${apiBaseUrl}/photos/${encodeURIComponent(dto.id)}/${encodeURIComponent(name)}`;
  return {
    id: dto.id,
    destination: dto.destination,
    from: new Date(dto.startsAt),
    to: new Date(dto.endsAt),
    labelOrder: dto.labelOrder,
    routeMap: dto.routeMap ? { name: dto.routeMap, url: url(dto.routeMap) } : null,
    photos: dto.photos.map(name => ({
      name,
      url: url(name),
      labels: dto.photoLabels[name] ?? [],
    })),
  };
}

function sortNewestFirst(trips: Trip[]): Trip[] {
  return trips.sort((a, b) => b.from.getTime() - a.from.getTime());
}

/** Puts a saved trip into the loaded list, replacing its old version if there is one. */
function upsert(resource: WritableResource<Trip[] | undefined>, dto: TripDto, apiBaseUrl: string): Trip {
  return replace(resource, toTrip(dto, apiBaseUrl));
}

function replace(resource: WritableResource<Trip[] | undefined>, trip: Trip): Trip {
  const others = resource.hasValue() ? (resource.value() ?? []).filter(t => t.id !== trip.id) : [];
  resource.set(sortNewestFirst([...others, trip]));
  return trip;
}
