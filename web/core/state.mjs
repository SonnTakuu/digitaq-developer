import { formatNumberId } from './dom.mjs';

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

export class Store {
  constructor(seed) {
    this.state = clone(seed);
    this.listeners = new Set();
  }

  get() { return this.state; }

  set(partial) {
    this.state = { ...this.state, ...partial };
    this.emit();
  }

  update(fn) {
    this.state = fn(this.state) || this.state;
    this.emit();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) listener(this.state);
  }
}

export function makeClientId(prefix = 'dq') {
  const random = typeof crypto?.randomUUID === 'function'
    ? crypto.randomUUID().replaceAll('-', '').slice(0, 24)
    : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${random}`;
}

export function findById(state, value) {
  const id = formatNumberId(value);
  if (!id) return null;
  const collections = [state.ideas, state.tickets, state.cards, state.messages];
  for (const collection of collections) {
    const item = collection?.find((entry) => formatNumberId(entry.id) === id);
    if (item) return item;
  }
  return null;
}

