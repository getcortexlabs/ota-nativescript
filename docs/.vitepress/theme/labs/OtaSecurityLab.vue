<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useData } from 'vitepress';
import { useMotion } from '../useMotion';

type FaultScenarioId = 'valid' | 'bad-sig' | 'tampered' | 'drift' | 'replay';

const { lang } = useData();
const pt = computed(() => lang.value === 'pt-BR');

const root = ref<HTMLElement>();
const outcomeEl = ref<HTMLElement>();
const selected = ref<FaultScenarioId>('valid');

interface GateEval {
  id: 'auth' | 'integrity' | 'compat';
  title: string;
  engine: string;
  status: 'pass' | 'fail' | 'skipped';
  note: string;
}

const scenarios = computed<
  Record<
    FaultScenarioId,
    {
      label: string;
      cliMode: string;
      errorCode: string | null;
      summary: string;
      gates: GateEval[];
    }
  >
>(() => ({
  valid: {
    label: pt.value ? 'Release Assinada Válida' : 'Valid Signed Release',
    cliMode: '--mode update',
    errorCode: null,
    summary: pt.value
      ? 'Todos os 3 portões passaram: diretório staging/ movido atomicamente para releases/ota-vue-v2.'
      : 'All three gates passed: staging/ moved atomically into releases/ota-vue-v2.',
    gates: [
      {
        id: 'auth',
        title: pt.value ? '1. Autenticidade (Ed25519)' : '1. Authenticity (Ed25519)',
        engine: 'CryptoKit / Google Tink',
        status: 'pass',
        note: 'keyId="prod-2026" verified on canonical JCS payload',
      },
      {
        id: 'compat',
        title: pt.value ? '2. Compatibilidade & Sequência' : '2. Compatibility & Seq',
        engine: 'runtimeContract + targetBuild',
        status: 'pass',
        note: 'ios-rc-16579a18 · build 1 · directiveSeq 8 > 7',
      },
      {
        id: 'integrity',
        title: pt.value ? '3. Integridade (SHA-256)' : '3. Integrity (SHA-256)',
        engine: 'Streaming 11/11 files',
        status: 'pass',
        note: 'Exact byte lengths, zero symlinks, zero extra files',
      },
    ],
  },
  'bad-sig': {
    label: pt.value ? 'Assinatura Inválida' : 'Bad Ed25519 Signature',
    cliMode: '--mode bad-directive-sig',
    errorCode: 'SIGNATURE_INVALID',
    summary: pt.value
      ? 'Rejeitado antes de baixar qualquer arquivo. O bundle ativo (ota-vue-v2) segue intocado.'
      : 'Rejected before downloading a single byte. Active release (ota-vue-v2) stays untouched.',
    gates: [
      {
        id: 'auth',
        title: pt.value ? '1. Autenticidade (Ed25519)' : '1. Authenticity (Ed25519)',
        engine: 'CryptoKit / Google Tink',
        status: 'fail',
        note: 'Ed25519 verification failed against embedded publicKeys',
      },
      {
        id: 'compat',
        title: pt.value ? '2. Compatibilidade & Sequência' : '2. Compatibility & Seq',
        engine: 'runtimeContract + targetBuild',
        status: 'skipped',
        note: 'Aborted on gate 1',
      },
      {
        id: 'integrity',
        title: pt.value ? '3. Integridade (SHA-256)' : '3. Integrity (SHA-256)',
        engine: 'Streaming file audit',
        status: 'skipped',
        note: 'No files downloaded',
      },
    ],
  },
  drift: {
    label: pt.value ? 'Drift de Runtime Nativo' : 'Native Runtime Drift',
    cliMode: '--mode wrong-contract',
    errorCode: 'RUNTIME_CONTRACT_MISMATCH',
    summary: pt.value
      ? 'A release exige metadados/plugins que não existem no binário instalado. Staging abortado.'
      : 'Release targets native metadata/plugins absent from this installed binary. Staging aborted.',
    gates: [
      {
        id: 'auth',
        title: pt.value ? '1. Autenticidade (Ed25519)' : '1. Authenticity (Ed25519)',
        engine: 'CryptoKit / Google Tink',
        status: 'pass',
        note: 'Signed by publisher key',
      },
      {
        id: 'compat',
        title: pt.value ? '2. Compatibilidade & Sequência' : '2. Compatibility & Seq',
        engine: 'runtimeContract + targetBuild',
        status: 'fail',
        note: 'Expected ios-vue-mavis-v1, got ios-vue-mavis-v1-mismatch',
      },
      {
        id: 'integrity',
        title: pt.value ? '3. Integridade (SHA-256)' : '3. Integrity (SHA-256)',
        engine: 'Streaming file audit',
        status: 'skipped',
        note: 'Download never started',
      },
    ],
  },
  tampered: {
    label: pt.value ? 'Arquivo Corrompido' : 'Tampered bundle.mjs',
    cliMode: '--mode tampered-file',
    errorCode: 'HASH_MISMATCH',
    summary: pt.value
      ? 'Byte alterado detectado no hash SHA-256 em streaming. staging/ apagado; bundle ativo intocado.'
      : 'Mutated byte caught by streaming SHA-256. staging/ wiped; active bundle untouched.',
    gates: [
      {
        id: 'auth',
        title: pt.value ? '1. Autenticidade (Ed25519)' : '1. Authenticity (Ed25519)',
        engine: 'CryptoKit / Google Tink',
        status: 'pass',
        note: 'Directive & manifest signatures valid',
      },
      {
        id: 'compat',
        title: pt.value ? '2. Compatibilidade & Sequência' : '2. Compatibility & Seq',
        engine: 'runtimeContract + targetBuild',
        status: 'pass',
        note: 'appId, platform, build and contract match',
      },
      {
        id: 'integrity',
        title: pt.value ? '3. Integridade (SHA-256)' : '3. Integrity (SHA-256)',
        engine: 'Streaming 11/11 files',
        status: 'fail',
        note: 'bundle.mjs SHA-256 digest mismatch — staging deleted',
      },
    ],
  },
  replay: {
    label: pt.value ? 'Build Errado / Replay' : 'Wrong Target Build',
    cliMode: '--mode wrong-build',
    errorCode: 'TARGET_BUILD_MISMATCH',
    summary: pt.value
      ? 'Release compilada para outro build da loja é recusada mesmo se assinada pela chave válida.'
      : 'Release built for a different store build number is refused even with a valid signature.',
    gates: [
      {
        id: 'auth',
        title: pt.value ? '1. Autenticidade (Ed25519)' : '1. Authenticity (Ed25519)',
        engine: 'CryptoKit / Google Tink',
        status: 'pass',
        note: 'Signed by publisher key',
      },
      {
        id: 'compat',
        title: pt.value ? '2. Compatibilidade & Sequência' : '2. Compatibility & Seq',
        engine: 'runtimeContract + targetBuild',
        status: 'fail',
        note: 'Installed build "1" != directive targetBuild "1-mismatch"',
      },
      {
        id: 'integrity',
        title: pt.value ? '3. Integridade (SHA-256)' : '3. Integrity (SHA-256)',
        engine: 'Streaming file audit',
        status: 'skipped',
        note: 'Download never started',
      },
    ],
  },
}));

const active = computed(() => scenarios.value[selected.value]);

const { ready, getRuntime } = useMotion((motion) => {
  if (!root.value) return;
  const buttons = Array.from(root.value.querySelectorAll<HTMLElement>('.ota-pill-btn'));
  const handles = buttons.map((btn) =>
    motion.press(btn, { scale: 0.94 }, { transition: 'snappy' }),
  );
  animateScenario(false);
  return () => handles.forEach((h) => h.dispose());
});

function animateScenario(celebrate = true) {
  const motion = getRuntime();
  if (!motion || !root.value) return;

  const gateCards = Array.from(root.value.querySelectorAll<HTMLElement>('.sec-gate'));
  motion.animate(
    gateCards,
    { opacity: [0.25, 1], y: [18, 0], scale: [0.96, 1] },
    { type: 'spring', stiffness: 320, damping: 24, stagger: { each: 75 } },
  );

  const failedCard = root.value.querySelector<HTMLElement>('.sec-gate.fail');
  if (failedCard) {
    motion.animate(
      failedCard,
      { x: [0, -14, 12, -9, 6, -3, 0] },
      { duration: 480, ease: 'easeOut', delay: 160 },
    );
  }

  if (outcomeEl.value) {
    motion.reveal(outcomeEl.value, { from: { x: 0, y: 10 }, duration: 320 });
    if (celebrate && !active.value.errorCode && !motion.reducedMotion()) {
      motion.confetti(outcomeEl.value, {
        count: 22,
        colors: ['#34e3a0', '#54d2f6', '#eaf0ec'],
      });
    }
  }
}

watch(selected, async () => {
  await nextTick();
  animateScenario(true);
});
</script>

<template>
  <div ref="root" class="ota-lab" :data-jolt-ready="ready">
    <div class="ota-lab-head">
      <div class="ota-lab-title">
        <span class="ota-lab-kicker">Jolt Fault Lab</span>
        <h3>
          {{ pt ? 'Simulador dos 3 Portões de Verificação' : 'Three-Part Verification Gate Lab' }}
        </h3>
      </div>
      <code class="sec-cli-chip">ota-ns serve {{ active.cliMode }}</code>
    </div>

    <div class="ota-lab-controls" style="margin-bottom: 18px">
      <button
        v-for="(item, id) in scenarios"
        :key="id"
        type="button"
        class="ota-pill-btn"
        :class="{ active: selected === id, danger: id !== 'valid' }"
        @click="selected = id as FaultScenarioId"
      >
        {{ item.label }}
      </button>
    </div>

    <div class="sec-gates">
      <div v-for="gate in active.gates" :key="gate.id" class="sec-gate" :class="gate.status">
        <div class="sec-gate-top">
          <strong>{{ gate.title }}</strong>
          <span class="sec-badge" :class="gate.status">
            {{ gate.status === 'pass' ? 'PASS' : gate.status === 'fail' ? 'REJECT' : 'SKIPPED' }}
          </span>
        </div>
        <div class="sec-engine">{{ gate.engine }}</div>
        <p class="sec-note">{{ gate.note }}</p>
      </div>
    </div>

    <div ref="outcomeEl" class="sec-outcome" :class="active.errorCode ? 'rejected' : 'accepted'">
      <div class="sec-outcome-code">
        {{ active.errorCode ? `OtaError(${active.errorCode})` : 'STAGE_COMMITTED (ota-vue-v2)' }}
      </div>
      <p>{{ active.summary }}</p>
    </div>
  </div>
</template>

<style scoped>
.sec-cli-chip {
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  padding: 4px 10px;
  border-radius: 6px;
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
}

.ota-motion-site .sec-cli-chip {
  background: #0d1412;
  border-color: rgba(164, 224, 198, 0.14);
}

.sec-gates {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}

.sec-gate {
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
}

.ota-motion-site .sec-gate {
  background: #101815;
  border-color: rgba(164, 224, 198, 0.14);
}

.sec-gate.pass {
  border-color: rgba(52, 227, 160, 0.48);
}

.sec-gate.fail {
  border-color: #ff6b6b;
  background: rgba(255, 107, 107, 0.08);
}

.sec-gate.skipped {
  opacity: 0.56;
}

.sec-gate-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.sec-gate-top strong {
  font-size: 13px;
}

.sec-badge {
  font-family: var(--vp-font-family-mono);
  font-size: 10px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
}

.sec-badge.pass {
  color: #0d694f;
  background: #d5f4eb;
}

.dark .sec-badge.pass,
.ota-motion-site .sec-badge.pass {
  color: #34e3a0;
  background: rgba(52, 227, 160, 0.14);
}

.sec-badge.fail {
  color: #a62626;
  background: #fde4e4;
}

.dark .sec-badge.fail,
.ota-motion-site .sec-badge.fail {
  color: #ff8080;
  background: rgba(255, 107, 107, 0.16);
}

.sec-badge.skipped {
  color: var(--vp-c-text-3);
  background: rgba(140, 160, 150, 0.15);
}

.sec-engine {
  font-family: var(--vp-font-family-mono);
  font-size: 11px;
  opacity: 0.72;
  margin-bottom: 6px;
}

.sec-note {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  opacity: 0.86;
}

.sec-outcome {
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
}

.sec-outcome.accepted {
  border-color: rgba(52, 227, 160, 0.45);
  background: rgba(52, 227, 160, 0.08);
}

.sec-outcome.rejected {
  border-color: rgba(255, 107, 107, 0.48);
  background: rgba(255, 107, 107, 0.08);
}

.sec-outcome-code {
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
  font-weight: 700;
  margin-bottom: 4px;
}

.sec-outcome p {
  margin: 0;
  font-size: 13px;
  opacity: 0.88;
}

@media (max-width: 760px) {
  .sec-gates {
    grid-template-columns: 1fr;
  }
}
</style>
