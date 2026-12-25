/**
 * EventBus: `ctx.events`. Handlers run synchronously in subscription order. A handler that
 * throws is reported through `onError` and does not stop the others.
 */
export class EventBus {
  /** @param {(error: Error, type: string, owner: string|null) => void} [onError] default: rethrow */
  constructor(onError = null) {
    this.onError = onError;
    /** Owner recorded on new subscriptions; see `forOwner`. */
    this.owner = null;
    this._handlers = new Map();
  }

  /**
   * The same bus for one system: whatever subscribes through it, at any time, belongs to `owner`.
   * @param {string} owner system id
   * @returns {EventBus}
   */
  forOwner(owner) {
    return Object.assign(Object.create(this), { owner });
  }

  /**
   * Subscribe.
   * @param {string} type
   * @param {(payload: any) => void} fn
   * @returns {() => void} unsubscribe; may be called more than once
   */
  on(type, fn) {
    if (typeof fn !== 'function') throw new TypeError('events.on needs a function');
    const entry = { fn, owner: this.owner };
    // Lists are replaced, never mutated, so emit() can walk one while handlers change it.
    this._handlers.set(type, [...(this._handlers.get(type) || []), entry]);
    return () => this._remove(type, entry);
  }

  /** Subscribe for one event only. @returns {() => void} unsubscribe */
  once(type, fn) {
    const off = this.on(type, (payload) => {
      off();
      fn(payload);
    });
    return off;
  }

  /** Call every handler of `type` with `payload`. */
  emit(type, payload) {
    const list = this._handlers.get(type);
    if (!list) return;
    for (let i = 0; i < list.length; i++) this._call(list[i], type, payload);
  }

  /**
   * The same event in pieces, for work that would be too long in one frame: a function for every handler there is now, in their order, to be
   * called one after the other. A handler that is gone by then is not called.
   * @param {string} type @param {any} payload
   * @param {(owner: string|null) => boolean} [accept] whose handlers are among them; default all
   * @returns {(() => void)[]}
   */
  turns(type, payload, accept = () => true) {
    return (this._handlers.get(type) || []).filter((entry) => accept(entry.owner)).map((entry) => () => this._call(entry, type, payload));
  }

  _call(entry, type, payload) {
    if (entry.removed) return;
    try {
      entry.fn(payload);
    } catch (error) {
      if (!this.onError) throw error;
      this.onError(error, type, entry.owner);
    }
  }

  /** Remove every subscription of an owner. */
  removeOwner(owner) {
    for (const [type, list] of this._handlers) {
      for (const entry of list) if (entry.owner === owner) this._remove(type, entry);
    }
  }

  /** Number of live handlers of a type. */
  count(type) {
    return (this._handlers.get(type) || []).length;
  }

  _remove(type, entry) {
    if (entry.removed) return;
    entry.removed = true;
    this._handlers.set(type, this._handlers.get(type).filter((e) => e !== entry));
  }
}
