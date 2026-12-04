import { describe, expect, it } from 'vitest';
import {
  OTTO_ERROR_CODES,
  OttoError,
  applyMarkReady,
  computeRetainedReleaseIds,
  createDefaultBootState,
  resolveBootDecision,
  stageReleaseCandidate,
  stageRollbackToEmbedded,
  validateEmbeddedOttoConfig,
  type BinaryIdentity,
} from '../src/index.js';
import vectors from './vectors.json' with { type: 'json' };

const BINARY_V1: BinaryIdentity = {
  binaryVersion: '1.0.0',
  targetBuild: '42',
  runtimeContract: 'ios-rc-1',
};

const NOW = '2026-12-03T00:00:00Z';

describe('boot state machine', () => {
  it('initializes embedded state when no state exists on disk', () => {
    const res = resolveBootDecision(null, BINARY_V1, () => false, NOW);
    expect(res.decision.source).toBe('embedded');
    expect(res.decision.releaseId).toBeNull();
    expect(res.stateChanged).toBe(true);
    expect(res.binaryUpgraded).toBe(false);
    expect(res.nextState.confirmedReleaseId).toBeNull();
  });

  it('stages a candidate, boots it as pending, and promotes on markReady()', () => {
    const initial = createDefaultBootState(BINARY_V1, 1);
    const staged = stageReleaseCandidate(initial, 'ota-101', 1);
    const valid = new Set(['ota-101']);

    const boot = resolveBootDecision(staged, BINARY_V1, (id) => valid.has(id), NOW);
    expect(boot.decision.source).toBe('ota');
    expect(boot.decision.releaseId).toBe('ota-101');
    expect(boot.decision.pendingConfirmation).toBe(true);
    expect(boot.decision.launchAttempts).toBe(1);
    expect(boot.nextState.pendingLaunch?.releaseId).toBe('ota-101');

    const ready = applyMarkReady(boot.nextState, 'ota', 'ota-101');
    expect(ready.stateChanged).toBe(true);
    expect(ready.nextState.confirmedReleaseId).toBe('ota-101');
    expect(ready.nextState.stagedReleaseId).toBeNull();
    expect(ready.nextState.pendingLaunch).toBeNull();

    // Subsequent boot launches confirmed release directly with pendingConfirmation=false.
    const nextBoot = resolveBootDecision(ready.nextState, BINARY_V1, (id) => valid.has(id), NOW);
    expect(nextBoot.decision.source).toBe('ota');
    expect(nextBoot.decision.releaseId).toBe('ota-101');
    expect(nextBoot.decision.pendingConfirmation).toBe(false);
    expect(nextBoot.stateChanged).toBe(false);
  });

  it('supports bounded retries (maxLaunchAttempts=2) before rolling back offline to confirmed release', () => {
    const valid = new Set(['ota-101', 'ota-102']);
    let state = createDefaultBootState(BINARY_V1, 2);
    state.confirmedReleaseId = 'ota-101';
    state = stageReleaseCandidate(state, 'ota-102', 2);

    // Attempt 1 crashes before markReady().
    const boot1 = resolveBootDecision(state, BINARY_V1, (id) => valid.has(id), NOW);
    expect(boot1.decision.releaseId).toBe('ota-102');
    expect(boot1.decision.launchAttempts).toBe(1);

    // Attempt 2 retries because 1 < 2, crashes again before markReady().
    const boot2 = resolveBootDecision(boot1.nextState, BINARY_V1, (id) => valid.has(id), NOW);
    expect(boot2.decision.releaseId).toBe('ota-102');
    expect(boot2.decision.launchAttempts).toBe(2);

    // Launch 3 sees attempts (2) >= maxLaunchAttempts (2) -> rolls back to confirmed ota-101.
    const boot3 = resolveBootDecision(boot2.nextState, BINARY_V1, (id) => valid.has(id), NOW);
    expect(boot3.decision.source).toBe('ota');
    expect(boot3.decision.releaseId).toBe('ota-101');
    expect(boot3.decision.pendingConfirmation).toBe(false);
    expect(boot3.decision.lastRecovery).toEqual({
      failedReleaseId: 'ota-102',
      recoveredTo: 'ota',
      recoveredReleaseId: 'ota-101',
      attempts: 2,
      recoveredAt: NOW,
    });
    expect(boot3.nextState.failedReleaseIds).toContain('ota-102');
    expect(boot3.nextState.stagedReleaseId).toBeNull();
    expect(boot3.nextState.pendingLaunch).toBeNull();

    // Failed release cannot be re-staged on this binary.
    expect(() => stageReleaseCandidate(boot3.nextState, 'ota-102', 3)).toThrowError(OttoError);
    try {
      stageReleaseCandidate(boot3.nextState, 'ota-102', 3);
    } catch (err) {
      expect((err as OttoError).code).toBe(OTTO_ERROR_CODES.RELEASE_BLOCKLISTED);
    }
  });

  it('falls back all the way to embedded when both candidate fails and confirmed folder is missing', () => {
    let state = createDefaultBootState(BINARY_V1, 1);
    state.confirmedReleaseId = 'ota-missing';
    state = stageReleaseCandidate(state, 'ota-crash', 2);

    const boot1 = resolveBootDecision(state, BINARY_V1, (id) => id === 'ota-crash', NOW);
    expect(boot1.decision.releaseId).toBe('ota-crash');

    const boot2 = resolveBootDecision(boot1.nextState, BINARY_V1, (id) => id === 'ota-crash', NOW);
    expect(boot2.decision.source).toBe('embedded');
    expect(boot2.decision.releaseId).toBeNull();
    expect(boot2.decision.lastRecovery?.recoveredTo).toBe('embedded');
    expect(boot2.decision.lastRecovery?.recoveredReleaseId).toBeNull();
    expect(boot2.nextState.confirmedReleaseId).toBeNull();
  });

  it('applies server-directed rollback_to_embedded on next cold start', () => {
    const valid = new Set(['ota-105']);
    let state = createDefaultBootState(BINARY_V1, 1);
    state.confirmedReleaseId = 'ota-105';
    state.lastDirectiveSeq = 12;

    const stagedRollback = stageRollbackToEmbedded(state, 13);
    expect(stagedRollback.stagedRollbackToEmbedded).toBe(true);
    expect(stagedRollback.lastDirectiveSeq).toBe(13);

    const boot = resolveBootDecision(stagedRollback, BINARY_V1, (id) => valid.has(id), NOW);
    expect(boot.decision.source).toBe('embedded');
    expect(boot.decision.releaseId).toBeNull();
    expect(boot.nextState.confirmedReleaseId).toBeNull();
    expect(boot.nextState.stagedRollbackToEmbedded).toBe(false);
    expect(boot.nextState.lastDirectiveSeq).toBe(13);
  });

  it('resets OTA pointers and requests cleanup on store binary upgrade (same or changed runtime contract)', () => {
    const valid = new Set(['ota-105']);
    let state = createDefaultBootState(BINARY_V1, 2);
    state.confirmedReleaseId = 'ota-105';
    state.failedReleaseIds = ['ota-104'];

    // Same runtime contract, higher build number (42 -> 43): store binary MUST win.
    const sameContractHigherBuild: BinaryIdentity = {
      binaryVersion: '1.0.1',
      targetBuild: '43',
      runtimeContract: 'ios-rc-1',
    };
    const res1 = resolveBootDecision(state, sameContractHigherBuild, (id) => valid.has(id), NOW);
    expect(res1.binaryUpgraded).toBe(true);
    expect(res1.cleanupPriorReleases).toBe(true);
    expect(res1.decision.source).toBe('embedded');
    expect(res1.nextState.confirmedReleaseId).toBeNull();
    expect(res1.nextState.failedReleaseIds).toEqual([]);
    expect(res1.nextState.binary.targetBuild).toBe('43');

    // Changed runtime contract, same build number: store binary MUST win.
    const changedContract: BinaryIdentity = {
      binaryVersion: '1.0.0',
      targetBuild: '42',
      runtimeContract: 'ios-rc-2',
    };
    const res2 = resolveBootDecision(state, changedContract, (id) => valid.has(id), NOW);
    expect(res2.binaryUpgraded).toBe(true);
    expect(res2.cleanupPriorReleases).toBe(true);
    expect(res2.decision.source).toBe('embedded');
  });

  it('computes GC retention set across active, confirmed, staged and pending releases', () => {
    const state = createDefaultBootState(BINARY_V1, 1);
    state.confirmedReleaseId = 'ota-103';
    state.stagedReleaseId = 'ota-105';
    state.pendingLaunch = { releaseId: 'ota-104', attempts: 1, startedAt: NOW };

    const retained = computeRetainedReleaseIds(state, 'ota-102');
    expect([...retained].sort()).toEqual(['ota-102', 'ota-103', 'ota-104', 'ota-105']);
  });
});

describe('embedded OTA config validation', () => {
  const validConfig = {
    appId: 'com.getcortexlabs.example',
    endpoint: 'https://updates.example.com/v1/check',
    channel: 'production',
    runtimeContract: 'ios-rc-1',
    publicKeys: {
      [vectors.testKey.keyId]: vectors.testKey.publicKeyRawBase64,
    },
  };

  it('accepts valid HTTPS config and rejects plain HTTP unless explicitly opted in', () => {
    expect(validateEmbeddedOttoConfig(validConfig).allowInsecureHttp).toBe(false);

    expect(() =>
      validateEmbeddedOttoConfig({ ...validConfig, endpoint: 'http://127.0.0.1:8787/check' }),
    ).toThrowError(OttoError);

    const local = validateEmbeddedOttoConfig({
      ...validConfig,
      endpoint: 'http://127.0.0.1:8787/check',
      allowInsecureHttp: true,
    });
    expect(local.allowInsecureHttp).toBe(true);
  });

  it('rejects embedded secrets and invalid public key lengths', () => {
    for (const secretField of ['privateKey', 'signingKey', 'publishToken', 'secret']) {
      expect(() =>
        validateEmbeddedOttoConfig({ ...validConfig, [secretField]: 'super-secret' }),
      ).toThrowError(OttoError);
    }

    expect(() =>
      validateEmbeddedOttoConfig({
        ...validConfig,
        publicKeys: { bad: Buffer.from('not-32-bytes').toString('base64') },
      }),
    ).toThrowError(OttoError);
  });
});
