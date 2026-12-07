// Small key-value store. Netlify Blobs in production, memory everywhere else.
// Counters are read-then-write, so two simultaneous requests can undercount by
// one. That is acceptable for rate limits and a daily spend cap.

class MemoryStore {
  #data = new Map();
  async get(key) {
    const entry = this.#data.get(key);
    if (!entry) return null;
    if (entry.expires && entry.expires < Date.now()) {
      this.#data.delete(key);
      return null;
    }
    return entry.value;
  }
  async set(key, value, ttlSeconds) {
    this.#data.set(key, { value, expires: ttlSeconds ? Date.now() + ttlSeconds * 1000 : 0 });
  }
}

class BlobStore {
  constructor(store) {
    this.store = store;
  }
  async get(key) {
    const entry = await this.store.get(key, { type: 'json' });
    if (!entry || (entry.expires && entry.expires < Date.now())) return null;
    return entry.value;
  }
  async set(key, value, ttlSeconds) {
    await this.store.setJSON(key, { value, expires: ttlSeconds ? Date.now() + ttlSeconds * 1000 : 0 });
  }
}

let store;

export async function getStore() {
  if (store) return store;
  if (process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT) {
    try {
      const blobs = await import('@netlify/blobs');
      store = new BlobStore(blobs.getStore('ninetofluent'));
      return store;
    } catch {
      // Fall through to memory: the app still works, it just forgets on restart.
    }
  }
  store = new MemoryStore();
  return store;
}

export function resetStoreForTests() {
  store = new MemoryStore();
}
