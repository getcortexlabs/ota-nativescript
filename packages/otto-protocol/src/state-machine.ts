import { OTTO_ERROR_CODES, OttoError } from './errors.js';
import {
  BOOT_STATE_SCHEMA_VERSION,
  type BinaryIdentity,
  type BootSource,
  type BootState,
  type RecoveryInfo,
} from './types.js';

export interface BootDecision {
  source: BootSource;
  releaseId: string | null;
  pendingConfirmation: boolean;
  launchAttempts: number;
  lastRecovery: RecoveryInfo | null;
}

export interface BootResolutionResult {
  nextState: BootState;
  decision: BootDecision;
  stateChanged: boolean;
  binaryUpgraded: boolean;
  cleanupPriorReleases: boolean;
}

export function createDefaultBootState(binary: BinaryIdentity, maxLaunchAttempts = 1): BootState {
  return {
    schemaVersion: BOOT_STATE_SCHEMA_VERSION,
    binary: { ...binary },
    confirmedReleaseId: null,
    stagedReleaseId: null,
    stagedRollbackToEmbedded: false,
    pendingLaunch: null,
    maxLaunchAttempts: Math.max(1, maxLaunchAttempts),
    lastDirectiveSeq: 0,
    failedReleaseIds: [],
    lastRecovery: null,
  };
}

function cloneState(state: BootState): BootState {
  return {
    schemaVersion: BOOT_STATE_SCHEMA_VERSION,
    binary: { ...state.binary },
    confirmedReleaseId: state.confirmedReleaseId,
    stagedReleaseId: state.stagedReleaseId,
    stagedRollbackToEmbedded: Boolean(state.stagedRollbackToEmbedded),
    pendingLaunch: state.pendingLaunch ? { ...state.pendingLaunch } : null,
    maxLaunchAttempts: Math.max(1, state.maxLaunchAttempts),
    lastDirectiveSeq: state.lastDirectiveSeq,
    failedReleaseIds: [...state.failedReleaseIds],
    lastRecovery: state.lastRecovery ? { ...state.lastRecovery } : null,
  };
}

/**
 * Pure deterministic boot selector shared across the TypeScript test harness
 * and mirrored identically in the iOS (Obj-C) and Android (Java) native bootstrappers.
 */
export function resolveBootDecision(
  storedState: BootState | null,
  currentBinary: BinaryIdentity,
  isValidReleaseOnDisk: (releaseId: string) => boolean,
  nowIso: string,
  defaultMaxLaunchAttempts = 1,
): BootResolutionResult {
  if (storedState === null) {
    const nextState = createDefaultBootState(currentBinary, defaultMaxLaunchAttempts);
    return {
      nextState,
      decision: {
        source: 'embedded',
        releaseId: null,
        pendingConfirmation: false,
        launchAttempts: 0,
        lastRecovery: null,
      },
      stateChanged: true,
      binaryUpgraded: false,
      cleanupPriorReleases: false,
    };
  }

  const binaryChanged =
    storedState.binary.targetBuild !== currentBinary.targetBuild ||
    storedState.binary.runtimeContract !== currentBinary.runtimeContract;

  if (binaryChanged) {
    const nextState = createDefaultBootState(currentBinary, storedState.maxLaunchAttempts);
    return {
      nextState,
      decision: {
        source: 'embedded',
        releaseId: null,
        pendingConfirmation: false,
        launchAttempts: 0,
        lastRecovery: null,
      },
      stateChanged: true,
      binaryUpgraded: true,
      cleanupPriorReleases: true,
    };
  }

  const state = cloneState(storedState);
  let stateChanged = false;
  const maxAttempts = Math.max(1, state.maxLaunchAttempts);

  // Explicit server-directed rollback to embedded takes precedence over prior OTA pointers.
  if (state.stagedRollbackToEmbedded) {
    state.stagedRollbackToEmbedded = false;
    state.confirmedReleaseId = null;
    state.stagedReleaseId = null;
    state.pendingLaunch = null;
    stateChanged = true;
    return {
      nextState: state,
      decision: {
        source: 'embedded',
        releaseId: null,
        pendingConfirmation: false,
        launchAttempts: 0,
        lastRecovery: state.lastRecovery,
      },
      stateChanged,
      binaryUpgraded: false,
      cleanupPriorReleases: false,
    };
  }

  if (state.pendingLaunch !== null) {
    const pendingId = state.pendingLaunch.releaseId;
    const attempts = state.pendingLaunch.attempts;
    const pendingValid = isValidReleaseOnDisk(pendingId);

    if (!pendingValid || attempts >= maxAttempts) {
      if (!state.failedReleaseIds.includes(pendingId)) {
        state.failedReleaseIds.push(pendingId);
      }
      if (state.stagedReleaseId === pendingId) {
        state.stagedReleaseId = null;
      }
      state.pendingLaunch = null;

      let recoveredTo: BootSource = 'embedded';
      let recoveredReleaseId: string | null = null;
      if (state.confirmedReleaseId !== null && isValidReleaseOnDisk(state.confirmedReleaseId)) {
        recoveredTo = 'ota';
        recoveredReleaseId = state.confirmedReleaseId;
      } else {
        state.confirmedReleaseId = null;
      }

      const recovery: RecoveryInfo = {
        failedReleaseId: pendingId,
        recoveredTo,
        recoveredReleaseId,
        attempts: Math.max(1, attempts),
        recoveredAt: nowIso,
      };
      state.lastRecovery = recovery;
      stateChanged = true;

      return {
        nextState: state,
        decision: {
          source: recoveredTo,
          releaseId: recoveredReleaseId,
          pendingConfirmation: false,
          launchAttempts: 0,
          lastRecovery: recovery,
        },
        stateChanged,
        binaryUpgraded: false,
        cleanupPriorReleases: false,
      };
    }

    const nextAttempt = attempts + 1;
    state.pendingLaunch = {
      releaseId: pendingId,
      attempts: nextAttempt,
      startedAt: nowIso,
    };
    stateChanged = true;
    return {
      nextState: state,
      decision: {
        source: 'ota',
        releaseId: pendingId,
        pendingConfirmation: true,
        launchAttempts: nextAttempt,
        lastRecovery: state.lastRecovery,
      },
      stateChanged,
      binaryUpgraded: false,
      cleanupPriorReleases: false,
    };
  }

  if (
    state.stagedReleaseId !== null &&
    !state.failedReleaseIds.includes(state.stagedReleaseId) &&
    isValidReleaseOnDisk(state.stagedReleaseId)
  ) {
    const candidateId = state.stagedReleaseId;
    state.pendingLaunch = {
      releaseId: candidateId,
      attempts: 1,
      startedAt: nowIso,
    };
    stateChanged = true;
    return {
      nextState: state,
      decision: {
        source: 'ota',
        releaseId: candidateId,
        pendingConfirmation: true,
        launchAttempts: 1,
        lastRecovery: state.lastRecovery,
      },
      stateChanged,
      binaryUpgraded: false,
      cleanupPriorReleases: false,
    };
  }

  if (state.stagedReleaseId !== null) {
    state.stagedReleaseId = null;
    stateChanged = true;
  }

  if (state.confirmedReleaseId !== null && isValidReleaseOnDisk(state.confirmedReleaseId)) {
    return {
      nextState: state,
      decision: {
        source: 'ota',
        releaseId: state.confirmedReleaseId,
        pendingConfirmation: false,
        launchAttempts: 0,
        lastRecovery: state.lastRecovery,
      },
      stateChanged,
      binaryUpgraded: false,
      cleanupPriorReleases: false,
    };
  }

  if (state.confirmedReleaseId !== null) {
    state.confirmedReleaseId = null;
    stateChanged = true;
  }

  return {
    nextState: state,
    decision: {
      source: 'embedded',
      releaseId: null,
      pendingConfirmation: false,
      launchAttempts: 0,
      lastRecovery: state.lastRecovery,
    },
    stateChanged,
    binaryUpgraded: false,
    cleanupPriorReleases: false,
  };
}

export function applyMarkReady(
  storedState: BootState,
  activeSource: BootSource,
  activeReleaseId: string | null,
): { nextState: BootState; stateChanged: boolean } {
  const state = cloneState(storedState);
  if (
    activeSource === 'ota' &&
    activeReleaseId !== null &&
    state.pendingLaunch !== null &&
    state.pendingLaunch.releaseId === activeReleaseId
  ) {
    state.confirmedReleaseId = activeReleaseId;
    if (state.stagedReleaseId === activeReleaseId) {
      state.stagedReleaseId = null;
    }
    state.pendingLaunch = null;
    return { nextState: state, stateChanged: true };
  }
  return { nextState: state, stateChanged: false };
}

export function stageReleaseCandidate(
  storedState: BootState,
  releaseId: string,
  directiveSeq?: number,
): BootState {
  const state = cloneState(storedState);
  if (state.failedReleaseIds.includes(releaseId)) {
    throw new OttoError(
      OTTO_ERROR_CODES.RELEASE_BLOCKLISTED,
      `Release "${releaseId}" previously failed startup on this binary and is blocklisted`,
      { releaseId },
    );
  }
  if (directiveSeq !== undefined) {
    if (directiveSeq <= state.lastDirectiveSeq) {
      throw new OttoError(
        OTTO_ERROR_CODES.DIRECTIVE_REPLAY,
        `Directive sequence ${directiveSeq} is not newer than ${state.lastDirectiveSeq}`,
        { directiveSeq, lastDirectiveSeq: state.lastDirectiveSeq },
      );
    }
    state.lastDirectiveSeq = directiveSeq;
  }
  state.stagedReleaseId = releaseId;
  state.stagedRollbackToEmbedded = false;
  return state;
}

export function stageRollbackToEmbedded(storedState: BootState, directiveSeq?: number): BootState {
  const state = cloneState(storedState);
  if (directiveSeq !== undefined) {
    if (directiveSeq <= state.lastDirectiveSeq) {
      throw new OttoError(
        OTTO_ERROR_CODES.DIRECTIVE_REPLAY,
        `Directive sequence ${directiveSeq} is not newer than ${state.lastDirectiveSeq}`,
        { directiveSeq, lastDirectiveSeq: state.lastDirectiveSeq },
      );
    }
    state.lastDirectiveSeq = directiveSeq;
  }
  state.stagedReleaseId = null;
  state.stagedRollbackToEmbedded = true;
  return state;
}

export function computeRetainedReleaseIds(
  state: BootState,
  activeReleaseId: string | null,
): Set<string> {
  const retained = new Set<string>();
  if (activeReleaseId) retained.add(activeReleaseId);
  if (state.confirmedReleaseId) retained.add(state.confirmedReleaseId);
  if (state.stagedReleaseId) retained.add(state.stagedReleaseId);
  if (state.pendingLaunch?.releaseId) retained.add(state.pendingLaunch.releaseId);
  return retained;
}
