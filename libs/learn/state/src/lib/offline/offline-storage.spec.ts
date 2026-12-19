import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { deviceMemory, LEARN_OFFLINE_DATABASE } from '@jost/shared';
import { OfflineStorage } from './offline-storage';
import { offlineTestBed, savedSet } from './offline-testing';

describe('OfflineStorage', () => {
  let http: HttpTestingController;
  let storage: OfflineStorage;

  beforeEach(async () => {
    http = await offlineTestBed();
    storage = TestBed.inject(OfflineStorage);
  });

  afterEach(() => http.verify());

  it('leaves no connection open when a read is dropped while the database opens, so logout can delete it', async () => {
    await firstValueFrom(storage.put(savedSet()));

    storage.sets().subscribe().unsubscribe();
    await new Promise(resolve => setTimeout(resolve, 50));
    await firstValueFrom(deviceMemory.forget());

    await vi.waitFor(async () => expect((await indexedDB.databases()).map(database => database.name)).not.toContain(LEARN_OFFLINE_DATABASE));
  });
});
