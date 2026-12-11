'use strict';
const { randomUUID } = require('node:crypto');

// Local test double. Keep snapshots immutable, retry concurrent commits, and
// reject reads after writes. No credentials, network or production fallback.
class Reference {
  constructor(path, predicate = () => true, limit = Infinity) {
    this.path = path;
    this.id = path.split('/').at(-1);
    this.filter = predicate;
    this.max = limit;
  }
  collection(key) {
    return new Reference(this.path + '/' + key);
  }
  doc(id = randomUUID()) {
    return new Reference(this.path + '/' + id);
  }
  where(key, op, value) {
    if (op !== '==') throw new Error('Unknown predicate');
    return new Reference(this.path, (row) => row[key] === value);
  }
  limit(max) {
    return new Reference(this.path, this.filter, max);
  }
}

class MemoryDb {
  constructor(seed = {}) {
    this.rows = new Map(Object.entries(seed));
    this.retries = 0;
  }
  collection(name) {
    return new Reference(name);
  }
  doc(name) {
    return new Reference(name);
  }
  async runTransaction(fn) {
    for (let tries = 0; tries < 10; tries++) {
      const snapshot = this.rows;
      const next = new Map(snapshot);
      let writing = false;
      function write(ref, value, action) {
        writing = true;
        if (action === 'delete') return next.delete(ref.path);
        if (action === 'create' && next.has(ref.path)) throw Error('Already exists');
        if (action === 'update' && !next.has(ref.path)) throw Error('Missing document');
        JSON.stringify(value, (_, x) => {
          if (x === undefined) throw Error('Undefined field on ' + ref.path);
          return x;
        });
        const original = ['update', 'merge'].includes(action) ? next.get(ref.path) : {};
        next.set(ref.path, { ...original, ...value });
      }
      const result = await fn({
        async get(ref) {
          if (writing) throw Error('Firestore transactions require reads before writes.');
          const doc = (path) => ({
            id: path.split('/').at(-1),
            data: () => (snapshot.has(path) ? { ...snapshot.get(path) } : undefined),
          });
          if (ref.path.split('/').length % 2 === 0) return doc(ref.path);
          const docs = Array.from(snapshot.keys())
            .filter(
              (path) =>
                path.slice(0, path.lastIndexOf('/')) === ref.path && ref.filter(snapshot.get(path)),
            )
            .slice(0, ref.max)
            .map(doc);
          return { docs, empty: docs.length === 0 };
        },
        create: (ref, value) => write(ref, value, 'create'),
        set: (ref, value, options) => write(ref, value, options?.merge ? 'merge' : 'set'),
        update: (ref, value) => write(ref, value, 'update'),
        delete: (ref) => write(ref, null, 'delete'),
      });
      if (this.rows !== snapshot) {
        this.retries++;
        continue;
      }
      if (writing) this.rows = next;
      return result;
    }
    throw Error('Too much contention');
  }
}
module.exports = { MemoryDb };
