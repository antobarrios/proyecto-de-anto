import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDatum, slotFloor, slotCeil, availability } from './lib.js';

const hex28 = (c) => c.repeat(28);
const be = (n, bytes) => n.toString(16).padStart(bytes * 2, '0');

test('parseDatum lee un datum de 5 campos', () => {
  const client = hex28('aa');
  const team = hex28('bb');
  const cbor = 'd8799f' + '581c' + client + '581c' + team + '1a' + be(500000000, 4) + '1b' + be(1800000000000, 8) + '1b' + be(1800000600000, 8) + 'ff';
  const d = parseDatum(cbor);
  assert.equal(d.client, client);
  assert.equal(d.team, team);
  assert.equal(d.amount, 500000000);
  assert.equal(d.reviewDeadline, 1800000000000);
  assert.equal(d.finalDeadline, 1800000600000);
});

test('parseDatum devuelve null con basura', () => {
  assert.equal(parseDatum('zz'), null);
  assert.equal(parseDatum('00'), null);
});

test('slots: ceil nunca queda antes y floor nunca queda después', () => {
  const t = 1800000000500;
  assert.ok(slotCeil(t) >= slotFloor(t));
  assert.equal(slotCeil(1800000000000), slotFloor(1800000000000));
  assert.equal(slotCeil(t) - slotFloor(t), 1);
});

test('availability respeta rol y plazos', () => {
  const datum = { reviewDeadline: 1000, finalDeadline: 2000 };
  assert.equal(availability('approve', { role: 'cliente', now: 5000, datum }).ok, true);
  assert.equal(availability('approve', { role: 'equipo', now: 5, datum }).ok, false);
  assert.equal(availability('object', { role: 'cliente', now: 999, datum }).ok, true);
  assert.equal(availability('object', { role: 'cliente', now: 1001, datum }).ok, false);
  assert.equal(availability('claim', { role: 'equipo', now: 1500, datum }).ok, true);
  assert.equal(availability('claim', { role: 'equipo', now: 500, datum }).ok, false);
  assert.equal(availability('claim', { role: 'equipo', now: 2500, datum }).ok, false);
  assert.equal(availability('recover', { role: 'cliente', now: 2500, datum }).ok, true);
  assert.equal(availability('recover', { role: 'cliente', now: 1500, datum }).ok, false);
  assert.equal(availability('recover', { role: 'cliente', now: 2500, datum, settled: true }).ok, false);
});
