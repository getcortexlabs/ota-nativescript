<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useData } from 'vitepress';
import { useMotion } from '../useMotion';
import type { WebPathDrawing } from '@rafaelaugusto/jolt/web';

const { lang } = useData();
const pt = computed(() => lang.value === 'pt-BR');

const root = ref<HTMLElement>();
const attemptsEl = ref<HTMLElement>();
const stateCard = ref<HTMLElement>();
const statusPill = ref<HTMLElement>();
const phase = ref(0);
let rollbackDrawer: WebPathDrawing | undefined;

const phases = computed(() =>
  pt.value
    ? [
        {
          label: '1. Candidato Staged',
          badge: 'STAGED',
          tone: 'info',
          attempts: 0,
          activeBundle: 'ota-vue-v2 (confirmed)',
          headline: 'ota-vue-crash foi assinado e preparado para a próxima abertura',
          detail:
            'A assinatura Ed25519 e os hashes SHA-256 passaram — porém o bundle contém um erro de importação que quebra antes de markReady().',
          json: {
            confirmedReleaseId: 'ota-vue-v2',
            stagedReleaseId: 'ota-vue-crash',
            pendingLaunch: null,
            failedReleaseIds: [],
          },
        },
        {
          label: '2. Crash no Boot',
          badge: 'CRASH BEFORE V8 READY',
          tone: 'danger',
          attempts: 1,
          activeBundle: 'ota-vue-crash (throwing)',
          headline: 'Native pre-boot grava attempts = 1 e inicia ota-vue-crash — app fecha',
          detail:
            'Como o erro acontece no top-level do módulo, nenhum código JS de recuperação roda. Mas o bootstrapper nativo já persistiu pendingLaunch antes do V8.',
          json: {
            confirmedReleaseId: 'ota-vue-v2',
            stagedReleaseId: null,
            pendingLaunch: { releaseId: 'ota-vue-crash', attempts: 1 },
            failedReleaseIds: [],
          },
        },
        {
          label: '3. Rollback Offline',
          badge: 'RECOVERED OFFLINE',
          tone: 'verified',
          attempts: 1,
          activeBundle: 'ota-vue-v2 (recovered)',
          headline: 'Próxima abertura detecta attempts >= maxLaunchAttempts e restaura ota-vue-v2',
          detail:
            'Mesmo em modo avião, a camada nativa bloqueia ota-vue-crash em failedReleaseIds, registra lastRecovery e retorna para o último bundle confirmado.',
          json: {
            confirmedReleaseId: 'ota-vue-v2',
            stagedReleaseId: null,
            pendingLaunch: null,
            failedReleaseIds: ['ota-vue-crash'],
            lastRecovery: {
              failedReleaseId: 'ota-vue-crash',
              recoveredTo: 'ota',
              recoveredReleaseId: 'ota-vue-v2',
              attempts: 1,
            },
          },
        },
        {
          label: '4. Upgrade da Loja',
          badge: 'STORE BUILD 2',
          tone: 'verified',
          attempts: 0,
          activeBundle: 'embedded (Build 2)',
          headline: 'Instalar Build 2 pela App Store / Play Store assume imediatamente',
          detail:
            'O bootstrapper compara targetBuild ("2" != "1"), limpa os ponteiros OTA antigos e apaga releases/ obsoletas sem jamais reaplicar OTA do Build 1.',
          json: {
            binary: { targetBuild: '2', runtimeContract: 'ios-vue-mavis-v1' },
            confirmedReleaseId: null,
            stagedReleaseId: null,
            failedReleaseIds: [],
            releasesDirCount: 0,
          },
        },
      ]
    : [
        {
          label: '1. Staged Candidate',
          badge: 'STAGED',
          tone: 'info',
          attempts: 0,
          activeBundle: 'ota-vue-v2 (confirmed)',
          headline: 'ota-vue-crash is validly signed and staged for next cold launch',
          detail:
            'Ed25519 and SHA-256 passed — yet the bundle throws on top-level import before updates.markReady() can ever run.',
          json: {
            confirmedReleaseId: 'ota-vue-v2',
            stagedReleaseId: 'ota-vue-crash',
            pendingLaunch: null,
            failedReleaseIds: [],
          },
        },
        {
          label: '2. Crash on Launch',
          badge: 'THROW BEFORE MARKREADY',
          tone: 'danger',
          attempts: 1,
          activeBundle: 'ota-vue-crash (throwing)',
          headline: 'Native pre-boot persists attempts = 1 before V8 — app crashes',
          detail:
            'JavaScript recovery code never executes. Because native code already wrote pendingLaunch atomically, recovery does not depend on broken JS.',
          json: {
            confirmedReleaseId: 'ota-vue-v2',
            stagedReleaseId: null,
            pendingLaunch: { releaseId: 'ota-vue-crash', attempts: 1 },
            failedReleaseIds: [],
          },
        },
        {
          label: '3. Offline Rollback',
          badge: 'RECOVERED OFFLINE',
          tone: 'verified',
          attempts: 1,
          activeBundle: 'ota-vue-v2 (recovered)',
          headline: 'Next cold launch sees attempts >= maxLaunchAttempts and restores ota-vue-v2',
          detail:
            'Even in airplane mode, native pre-boot blocklists ota-vue-crash in failedReleaseIds, records lastRecovery, and boots the last confirmed OTA release.',
          json: {
            confirmedReleaseId: 'ota-vue-v2',
            stagedReleaseId: null,
            pendingLaunch: null,
            failedReleaseIds: ['ota-vue-crash'],
            lastRecovery: {
              failedReleaseId: 'ota-vue-crash',
              recoveredTo: 'ota',
              recoveredReleaseId: 'ota-vue-v2',
              attempts: 1,
            },
          },
        },
        {
          label: '4. Store Binary Upgrade',
          badge: 'STORE BUILD 2',
          tone: 'verified',
          attempts: 0,
          activeBundle: 'embedded (Build 2)',
          headline: 'Installing Build 2 from App Store / Google Play wins immediately',
          detail:
            'Native pre-boot sees targetBuild ("2" != "1"), resets OTA pointers, cleans obsolete releases/, and boots the new embedded Build 2 bundle.',
          json: {
            binary: { targetBuild: '2', runtimeContract: 'ios-vue-mavis-v1' },
            confirmedReleaseId: null,
            stagedReleaseId: null,
            failedReleaseIds: [],
            releasesDirCount: 0,
          },
        },
      ],
);

const current = computed(() => phases.value[phase.value]!);

const { ready, getRuntime } = useMotion((motion) => {
  if (!root.value) return;
  const buttons = Array.from(root.value.querySelectorAll<HTMLElement>('.ota-pill-btn'));
  const handles = buttons.map((btn) =>
    motion.press(btn, { scale: 0.94 }, { transition: 'snappy' }),
  );
  const path = root.value.querySelector<SVGPathElement>('.recovery-arc');
  if (path) {
    rollbackDrawer = motion.drawPath(path, { progress: 0 });
  }
  animatePhase();
  return () => {
    handles.forEach((h) => h.dispose());
    rollbackDrawer?.dispose();
  };
});

function animatePhase() {
  const motion = getRuntime();
  if (!motion) return;

  if (attemptsEl.value) {
    motion.rollTo(attemptsEl.value, current.value.attempts, {
      duration: 460,
      bounce: 0.2,
      tabular: true,
    });
  }
  if (stateCard.value) {
    motion.animate(
      stateCard.value,
      phase.value === 1
        ? { x: [0, -12, 10, -7, 4, 0] }
        : { opacity: [0.45, 1], y: [12, 0], scale: [0.98, 1] },
      phase.value === 1
        ? { duration: 460, ease: 'easeOut' }
        : { type: 'spring', stiffness: 320, damping: 24 },
    );
  }
  if (statusPill.value) {
    motion.symbolEffect(statusPill.value, 'bounce', { speed: 1.05 });
  }
  rollbackDrawer?.animate(phase.value === 2 ? 1 : 0, 'snappy');
}

watch(phase, async () => {
  await nextTick();
  animatePhase();
});
</script>

<template>
  <div ref="root" class="ota-lab" :data-jolt-ready="ready">
    <div class="ota-lab-head">
      <div class="ota-lab-title">
        <span class="ota-lab-kicker">Jolt Recovery Lab</span>
        <h3>
          {{
            pt
              ? 'Recuperação Nativa Offline & Upgrade de Binário'
              : 'Offline Crash Rollback & Store Upgrade'
          }}
        </h3>
      </div>
      <span ref="statusPill" class="rec-status-pill" :class="current.tone">{{
        current.badge
      }}</span>
    </div>

    <div class="ota-lab-controls" style="margin-bottom: 18px">
      <button
        v-for="(item, idx) in phases"
        :key="item.label"
        type="button"
        class="ota-pill-btn"
        :class="{ active: phase === idx, danger: idx === 1 }"
        @click="phase = idx"
      >
        {{ item.label }}
      </button>
    </div>

    <svg class="rec-svg" viewBox="0 0 600 84" fill="none" aria-hidden="true">
      <rect
        x="20"
        y="28"
        width="146"
        height="36"
        rx="8"
        stroke="currentColor"
        stroke-opacity="0.24"
      />
      <text
        x="93"
        y="50"
        text-anchor="middle"
        fill="currentColor"
        font-size="11"
        font-family="monospace"
      >
        ota-vue-v2 (ok)
      </text>

      <rect
        x="228"
        y="28"
        width="150"
        height="36"
        rx="8"
        :stroke="phase === 1 ? '#ff6b6b' : 'currentColor'"
        :stroke-opacity="phase === 1 ? 0.9 : 0.24"
      />
      <text
        x="303"
        y="50"
        text-anchor="middle"
        fill="currentColor"
        font-size="11"
        font-family="monospace"
      >
        ota-vue-crash
      </text>

      <rect
        x="436"
        y="28"
        width="144"
        height="36"
        rx="8"
        :stroke="phase === 3 ? '#34e3a0' : 'currentColor'"
        :stroke-opacity="phase === 3 ? 0.9 : 0.24"
      />
      <text
        x="508"
        y="50"
        text-anchor="middle"
        fill="currentColor"
        font-size="11"
        font-family="monospace"
      >
        embedded (B2)
      </text>

      <path
        class="recovery-arc"
        d="M303 26 C303 4, 93 4, 93 26"
        stroke="#34e3a0"
        stroke-width="3.5"
        stroke-linecap="round"
        fill="none"
      />
    </svg>

    <div class="rec-grid">
      <div>
        <div class="rec-meta-row">
          <span
            >{{ pt ? 'Bundle ativo' : 'Active bundle' }}:
            <code>{{ current.activeBundle }}</code></span
          >
          <span> attempts: <strong ref="attemptsEl" class="rec-num">0</strong> / 1 </span>
        </div>
        <h4 class="rec-headline">{{ current.headline }}</h4>
        <p class="rec-detail">{{ current.detail }}</p>
      </div>

      <pre ref="stateCard" class="rec-json"><code>// state.json
{{ JSON.stringify(current.json, null, 2) }}</code></pre>
    </div>
  </div>
</template>

<style scoped>
.rec-status-pill {
  font-family: var(--vp-font-family-mono);
  font-size: 10.5px;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 999px;
}

.rec-status-pill.info {
  background: rgba(84, 210, 246, 0.14);
  color: #2187a8;
}

.dark .rec-status-pill.info,
.ota-motion-site .rec-status-pill.info {
  color: #54d2f6;
}

.rec-status-pill.danger {
  background: rgba(255, 107, 107, 0.16);
  color: #ff6b6b;
}

.rec-status-pill.verified {
  background: rgba(52, 227, 160, 0.14);
  color: #0d694f;
}

.dark .rec-status-pill.verified,
.ota-motion-site .rec-status-pill.verified {
  color: #34e3a0;
}

.rec-svg {
  width: 100%;
  height: auto;
  margin-bottom: 12px;
}

.rec-grid {
  display: grid;
  grid-template-columns: 1.15fr 0.85fr;
  gap: 16px;
  align-items: start;
}

.rec-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 12px;
  opacity: 0.8;
  margin-bottom: 8px;
}

.rec-num {
  display: inline-block;
  font-family: var(--vp-font-family-mono);
  font-variant-numeric: tabular-nums;
}

.rec-headline {
  margin: 0 0 8px;
  font-size: 15.5px;
}

.rec-detail {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.62;
  opacity: 0.82;
}

.rec-json {
  margin: 0;
  padding: 12px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.28);
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-x: auto;
}

@media (max-width: 760px) {
  .rec-grid {
    grid-template-columns: 1fr;
  }
}
</style>
