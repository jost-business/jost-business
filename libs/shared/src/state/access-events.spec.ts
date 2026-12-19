import { TestBed } from '@angular/core/testing';
import { ACCESS_EVENTS } from './access-events';

/** Stands in for the browser's EventSource: the test opens, sends and closes. */
class FakeEventSource extends EventTarget {
  static readonly CLOSED = 2;
  static made: FakeEventSource[] = [];
  readyState = 0;
  closed = false;

  constructor(readonly url: string) {
    super();
    FakeEventSource.made.push(this);
  }

  close(): void {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }

  send(type: 'open' | 'access-changed' | 'wishes-changed' | 'error', readyState = this.readyState): void {
    this.readyState = readyState;
    this.dispatchEvent(new Event(type));
  }
}

describe('ACCESS_EVENTS', () => {
  beforeEach(() => {
    FakeEventSource.made = [];
    vi.stubGlobal('EventSource', FakeEventSource);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("passes on the API's events and closes the stream when unsubscribed", () => {
    const changes: string[] = [];
    const subscription = TestBed.inject(ACCESS_EVENTS)().subscribe(event => changes.push(event));
    const [source] = FakeEventSource.made;
    expect(source.url).toBe('/api/access/v1/events?ngsw-bypass=true');

    source.send('open', 1);
    expect(changes).toEqual([]);
    source.send('access-changed');
    source.send('wishes-changed');
    expect(changes).toEqual(['access-changed', 'wishes-changed']);

    subscription.unsubscribe();
    expect(source.closed).toBe(true);
  });

  it('counts the browser reconnecting after a dropped connection as a change', () => {
    const changes: string[] = [];
    TestBed.inject(ACCESS_EVENTS)().subscribe(event => changes.push(event));
    const [source] = FakeEventSource.made;
    source.send('open', 1);

    // Dropped: the browser tries again by itself
    source.send('error', 0);
    expect(changes).toEqual([]);
    source.send('open', 1);
    expect(changes).toEqual(['reconnected']);
  });

  it('fails when the stream is closed for good, and counts a new subscription as a change once connected', () => {
    const events = TestBed.inject(ACCESS_EVENTS)();
    const changes: string[] = [];
    const failed: unknown[] = [];
    events.subscribe({ next: event => changes.push(event), error: error => failed.push(error) });
    FakeEventSource.made[0].send('open', 1);

    // nginx answered 502 while the API restarted: the browser gives up
    FakeEventSource.made[0].send('error', FakeEventSource.CLOSED);
    expect(failed).toHaveLength(1);

    events.subscribe(event => changes.push(event));
    FakeEventSource.made[1].send('open', 1);
    expect(changes).toEqual(['reconnected']);
  });
});
