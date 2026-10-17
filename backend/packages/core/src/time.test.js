import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toUtcIso, utcToZonedNaive, tzOffsetMs } from './time.js';
import { coerceKey } from './keys.js';

test('naive local times are converted with the data source time zone', () => {
  assert.equal(toUtcIso('2026-07-01 08:00:00', 'Europe/Berlin'), '2026-07-01T06:00:00.000Z'); // CEST
  assert.equal(toUtcIso('2026-01-15T08:00', 'Europe/Berlin'), '2026-01-15T07:00:00.000Z'); // CET
  assert.equal(toUtcIso('2026-07-01 08:00:00', 'UTC'), '2026-07-01T08:00:00.000Z');
  assert.equal(toUtcIso('2026-07-01 08:00:00.5+02', 'UTC'), '2026-07-01T06:00:00.500Z');
  assert.equal(toUtcIso('2026-07-01T08:00:00Z', 'Europe/Berlin'), '2026-07-01T08:00:00.000Z');
  assert.equal(toUtcIso(new Date(0)), '1970-01-01T00:00:00.000Z');
  assert.equal(toUtcIso('not a date'), null);
});

test('DST edges and reverse conversion', () => {
  assert.equal(tzOffsetMs(Date.parse('2026-03-29T00:59:00Z'), 'Europe/Berlin'), 3600e3);
  assert.equal(tzOffsetMs(Date.parse('2026-03-29T01:00:00Z'), 'Europe/Berlin'), 7200e3);
  assert.equal(utcToZonedNaive('2026-07-01T06:00:00Z', 'Europe/Berlin'), '2026-07-01 08:00:00.000');
  // 02:30 on 2026-10-25 exists twice in Berlin; the earlier instant is used.
  assert.equal(toUtcIso('2026-10-25 02:30', 'Europe/Berlin'), '2026-10-25T00:30:00.000Z');
  // 02:30 on 2026-03-29 does not exist (spring gap); shifted by the old offset.
  assert.equal(toUtcIso('2026-03-29 02:30', 'Europe/Berlin'), '2026-03-29T01:30:00.000Z');
  assert.equal(toUtcIso(utcToZonedNaive('2026-07-01T06:00:00Z', 'Europe/Berlin'), 'Europe/Berlin'), '2026-07-01T06:00:00.000Z');
});

test('context keys are typed', () => {
  assert.equal(coerceKey('integer', '42'), 42);
  assert.equal(coerceKey('integer', '9007199254740993'), '9007199254740993');
  assert.throws(() => coerceKey('integer', '4a', 'patientid'), /patientid.*integer/);
  assert.equal(coerceKey('uid', '1.2.840.10008'), '1.2.840.10008');
  assert.throws(() => coerceKey('uid', '1.2.x'), /DICOM UID/);
  assert.equal(coerceKey('string', 7), '7');
  assert.throws(() => coerceKey('string', 'a\nb'), /string/);
});
