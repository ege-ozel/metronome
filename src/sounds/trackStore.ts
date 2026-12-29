import { createStore, del, get, set, type UseStore } from 'idb-keyval';

/** The audio of drum songs' tracks. Its own database: a second store in an existing one would
 *  need a version upgrade idb-keyval does not do. */
export class TrackStore {
  private store: UseStore | undefined;

  private db(): UseStore {
    this.store ??= createStore('metronome-tracks', 'tracks');
    return this.store;
  }

  async put(id: string, bytes: ArrayBuffer): Promise<void> {
    await set(id, bytes, this.db());
  }

  async get(id: string): Promise<ArrayBuffer | undefined> {
    return get<ArrayBuffer>(id, this.db());
  }

  async remove(id: string): Promise<void> {
    await del(id, this.db());
  }
}
