import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LruStore } from './lru.js';

test('evicts least recently used', () => {
  const lru = new LruStore(2);
  lru.set('a', 1, 60);
  lru.set('b', 2, 60);
  lru.get('a');
  lru.set('c', 3, 60);
  assert.equal(lru.get('b'), undefined);
  assert.equal(lru.get('a'), 1);
  assert.equal(lru.get('c'), 3);
});

test('invalidates by tag', () => {
  const lru = new LruStore(10);
  lru.set('x', 1, 60, ['patient:1']);
  lru.set('y', 2, 60, ['patient:2']);
  lru.invalidateTag('patient:1');
  assert.equal(lru.get('x'), undefined);
  assert.equal(lru.get('y'), 2);
});

test('expires entries', () => {
  const lru = new LruStore(10);
  lru.set('x', 1, -1);
  assert.equal(lru.get('x'), undefined);
});
