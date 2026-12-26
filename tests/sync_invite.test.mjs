import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSyncInviteUrl, parseSyncInvite } from '../src/services/sync/syncInvite.ts';

test('buildSyncInviteUrl creates canonical v1 worldwide and lan links', () => {
  assert.equal(
    buildSyncInviteUrl('vra8jq', 'worldwide'),
    'eclune://sync/join?code=VRA8JQ&mode=worldwide&v=1'
  );
  assert.equal(
    buildSyncInviteUrl('BBKCE2', 'lan'),
    'eclune://sync/join?code=BBKCE2&mode=lan&v=1'
  );
});

test('parseSyncInvite accepts valid worldwide and lan invitations', () => {
  const w = parseSyncInvite('eclune://sync/join?code=vra8jq&mode=worldwide&v=1');
  assert.equal(w.ok, true);
  if (w.ok) {
    assert.equal(w.code, 'VRA8JQ');
    assert.equal(w.mode, 'worldwide');
    assert.equal(w.version, 1);
  }

  const l = parseSyncInvite('ECLUNE://sync/join?code=K9P4M2&mode=lan&v=1');
  assert.equal(l.ok, true);
  if (l.ok) {
    assert.equal(l.code, 'K9P4M2');
    assert.equal(l.mode, 'lan');
  }
});

test('parseSyncInvite rejects non-Eclune, wrong path, bad version, bad code, and untrusted params', () => {
  assert.equal(parseSyncInvite('').ok, false);
  assert.equal(parseSyncInvite('https://example.com/room/VRA8JQ').ok, false);
  assert.equal(parseSyncInvite('eclune://other/join?code=VRA8JQ&mode=worldwide&v=1').ok, false);
  assert.equal(parseSyncInvite('eclune://sync/join?code=VRA8JQ&mode=worldwide&v=2').ok, false);
  assert.equal(parseSyncInvite('eclune://sync/join?code=BAD1O0&mode=worldwide&v=1').ok, false);
  assert.equal(parseSyncInvite('eclune://sync/join?code=VRA8JQ&mode=bluetooth&v=1').ok, false);
  assert.equal(
    parseSyncInvite('eclune://sync/join?code=VRA8JQ&mode=worldwide&v=1&server=https://evil.example').ok,
    false
  );
  assert.equal(
    parseSyncInvite('eclune://sync/join?code=VRA8JQ&mode=worldwide&v=1&token=secret').ok,
    false
  );
  assert.equal(
    parseSyncInvite('eclune://sync/join?code=VRA8JQ&code=K9P4M2&mode=worldwide&v=1').ok,
    false
  );
});
