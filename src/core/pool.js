// Generic fixed-capacity object pool.
// All objects are created up front (during loading) so gameplay never allocates.
// When the pool is empty, `acquire` recycles the oldest live object (if allowed),
// which is exactly the behaviour we want for debris, particles and damage numbers.

export class Pool {
  /**
   * @param {() => object} factory creates one pooled object
   * @param {number} capacity
   * @param {object} [opts]
   * @param {boolean} [opts.recycleOldest=true] reuse the oldest live object when full
   * @param {(obj:object)=>void} [opts.onRelease] reset hook
   */
  constructor(factory, capacity, opts = {}) {
    this.capacity = capacity;
    this.recycleOldest = opts.recycleOldest !== false;
    this.onRelease = opts.onRelease || null;
    this.items = new Array(capacity);
    this.free = new Array(capacity);
    this.live = new Array(capacity); // ordered oldest -> newest
    this.freeCount = capacity;
    this.liveCount = 0;
    for (let i = 0; i < capacity; i++) {
      const obj = factory(i);
      obj._poolIndex = i;
      obj._live = false;
      this.items[i] = obj;
      this.free[i] = obj;
    }
  }

  acquire() {
    let obj;
    if (this.freeCount > 0) {
      obj = this.free[--this.freeCount];
    } else if (this.recycleOldest && this.liveCount > 0) {
      obj = this.live[0];
      this._removeLive(obj);
      if (this.onRelease) this.onRelease(obj);
    } else {
      return null;
    }
    obj._live = true;
    this.live[this.liveCount++] = obj;
    return obj;
  }

  release(obj) {
    if (!obj._live) return;
    obj._live = false;
    this._removeLive(obj);
    if (this.onRelease) this.onRelease(obj);
    this.free[this.freeCount++] = obj;
  }

  _removeLive(obj) {
    const live = this.live;
    const n = this.liveCount;
    for (let i = 0; i < n; i++) {
      if (live[i] === obj) {
        // Shift to keep age order (pools are small; this avoids a linked list).
        for (let j = i; j < n - 1; j++) live[j] = live[j + 1];
        live[n - 1] = undefined;
        this.liveCount--;
        return;
      }
    }
  }

  /** Iterate live objects without allocating. Callback may release the object. */
  forEachLive(fn) {
    for (let i = this.liveCount - 1; i >= 0; i--) fn(this.live[i]);
  }

  releaseAll() {
    for (let i = this.liveCount - 1; i >= 0; i--) this.release(this.live[i]);
  }
}
