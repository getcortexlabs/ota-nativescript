<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useData } from 'vitepress';
import { useMotion } from '../useMotion';
import type { WebLoadingEffect, WebPathDrawing } from '@rafaelaugusto/jolt/web';

const { lang } = useData();
const pt = computed(() => lang.value === 'pt-BR');

const root = ref<HTMLElement>();
const filesCounter = ref<HTMLElement>();
const bytesCounter = ref<HTMLElement>();
const shimmerTrack = ref<HTMLElement>();
const checkIcon = ref<HTMLElement>();
const stageCard = ref<HTMLElement>();

const step = ref(0);
const playing = ref(false);
let autoTimer: ReturnType<typeof setInterval> | undefined;
let shimmerHandle: WebLoadingEffect | undefined;
let pathDrawers: WebPathDrawing[] = [];
let hasStartedIntro = false;

const steps = computed(() =>
  pt.value
    ? [
        {
          id: 'embedded',
          label: '1. Boot Embedded',
          title: 'Inicialização nativa seleciona o bundle embarcado imutável',
          detail:
            'Antes do V8 subir, CortexOtaBootstrapper (iOS) / OtaAndroidPlugin (Android) leem state.json e iniciam o bundle original da loja.',
          pointer: 'embedded/app',
          files: 0,
          kb: 0,
          state: { confirmedReleaseId: null, stagedReleaseId: null, pendingLaunch: null },
        },
        {
          id: 'directive',
          label: '2. Directive Assinada',
          title: 'POST /check recebe diretiva Ed25519 com directiveSeq monotônico',
          detail:
            'O SDK verifica assinatura Ed25519 (CryptoKit / Tink), appId, platform, targetBuild, runtimeContract e previne replay via directiveSeq.',
          pointer: 'embedded/app',
          files: 1,
          kb: 4,
          state: { confirmedReleaseId: null, stagedReleaseId: null, pendingLaunch: null },
        },
        {
          id: 'download',
          label: '3. Download Isolado',
          title: 'Download em streaming direto para staging/<releaseId> em disco',
          detail:
            'URLSessionDownloadTask (iOS) e HttpURLConnection (Android) baixam todos os 11 arquivos (chunks, worker, fonte, imagem) sem tocar no bundle ativo.',
          pointer: 'embedded/app',
          files: 11,
          kb: 3893,
          state: { confirmedReleaseId: null, stagedReleaseId: null, pendingLaunch: null },
        },
        {
          id: 'verify',
          label: '4. 3 Portões',
          title: 'Integridade SHA-256 + Ed25519 + compatibilidade validados',
          detail:
            'Todo arquivo do manifesto é conferido por tamanho exato e SHA-256 em streaming; nenhum symlink ou arquivo extra passa.',
          pointer: 'embedded/app',
          files: 11,
          kb: 3893,
          state: { confirmedReleaseId: null, stagedReleaseId: 'ota-vue-v2', pendingLaunch: null },
        },
        {
          id: 'switch',
          label: '5. Troca Atômica',
          title: 'Próximo cold boot aponta BaseDir / symlink POSIX para ota-vue-v2',
          detail:
            'Na próxima abertura completa, o bootstrapper nativo registra pendingLaunch (attempts = 1) e troca o ponteiro de forma atômica antes do V8.',
          pointer: 'releases/ota-vue-v2/app',
          files: 11,
          kb: 3893,
          state: {
            confirmedReleaseId: null,
            stagedReleaseId: null,
            pendingLaunch: { releaseId: 'ota-vue-v2', attempts: 1 },
          },
        },
        {
          id: 'confirmed',
          label: '6. markReady()',
          title: 'Primeira tela útil chama updates.markReady() offline',
          detail:
            'O candidato é promovido a confirmedReleaseId em state.json sem precisar de rede; o bundle embarcado segue preservado como fallback.',
          pointer: 'releases/ota-vue-v2/app',
          files: 11,
          kb: 3893,
          state: {
            confirmedReleaseId: 'ota-vue-v2',
            stagedReleaseId: null,
            pendingLaunch: null,
          },
        },
      ]
    : [
        {
          id: 'embedded',
          label: '1. Embedded Boot',
          title: 'Native pre-boot selects the immutable store-shipped bundle',
          detail:
            'Before V8 starts, CortexOtaBootstrapper (iOS) / OtaAndroidPlugin (Android) read state.json and boot the untouched embedded bundle.',
          pointer: 'embedded/app',
          files: 0,
          kb: 0,
          state: { confirmedReleaseId: null, stagedReleaseId: null, pendingLaunch: null },
        },
        {
          id: 'directive',
          label: '2. Signed Directive',
          title: 'POST /check returns an Ed25519-signed directive with monotonic seq',
          detail:
            'The SDK verifies the Ed25519 signature via CryptoKit / Tink, validates appId, platform, targetBuild and runtimeContract, and enforces directiveSeq freshness.',
          pointer: 'embedded/app',
          files: 1,
          kb: 4,
          state: { confirmedReleaseId: null, stagedReleaseId: null, pendingLaunch: null },
        },
        {
          id: 'download',
          label: '3. Isolated Download',
          title: 'Streaming disk download writes to staging/<releaseId>',
          detail:
            'URLSessionDownloadTask (iOS) and HttpURLConnection (Android) stream all 11 bundle files (chunks, worker, font, image) without touching the active release.',
          pointer: 'embedded/app',
          files: 11,
          kb: 3893,
          state: { confirmedReleaseId: null, stagedReleaseId: null, pendingLaunch: null },
        },
        {
          id: 'verify',
          label: '4. Three Gates',
          title: 'SHA-256 inventory + Ed25519 signature + contract verified',
          detail:
            'Every manifest file matches exact size and streaming SHA-256; symlinks and stray files are rejected before atomic move into releases/ota-vue-v2.',
          pointer: 'embedded/app',
          files: 11,
          kb: 3893,
          state: { confirmedReleaseId: null, stagedReleaseId: 'ota-vue-v2', pendingLaunch: null },
        },
        {
          id: 'switch',
          label: '5. Atomic Switch',
          title: 'Next cold launch flips Config.BaseDir / POSIX symlink to ota-vue-v2',
          detail:
            'On the next full process boot, native code persists pendingLaunch (attempts = 1) and points runtime + knownFolders.currentApp() at ota-vue-v2.',
          pointer: 'releases/ota-vue-v2/app',
          files: 11,
          kb: 3893,
          state: {
            confirmedReleaseId: null,
            stagedReleaseId: null,
            pendingLaunch: { releaseId: 'ota-vue-v2', attempts: 1 },
          },
        },
        {
          id: 'confirmed',
          label: '6. markReady()',
          title: 'First usable screen calls updates.markReady() offline',
          detail:
            'Promotes ota-vue-v2 to confirmedReleaseId atomically with zero network dependency while keeping the embedded bundle intact for recovery.',
          pointer: 'releases/ota-vue-v2/app',
          files: 11,
          kb: 3893,
          state: {
            confirmedReleaseId: 'ota-vue-v2',
            stagedReleaseId: null,
            pendingLaunch: null,
          },
        },
      ],
);

const activeStep = computed(() => steps.value[step.value]!);

const { ready, getRuntime } = useMotion((motion) => {
  if (!root.value) return;

  const buttons = Array.from(root.value.querySelectorAll<HTMLElement>('.ota-pill-btn'));
  const pressHandles = buttons.map((btn) =>
    motion.press(btn, { scale: 0.94 }, { transition: 'snappy' }),
  );

  const svgPaths = Array.from(root.value.querySelectorAll<SVGPathElement>('.pipe-wire'));
  pathDrawers = svgPaths.map((p) => motion.drawPath(p, { progress: 0 }));

  animateForStep(step.value);

  // Start one live cycle automatically when scrolled into view so visitors immediately see Jolt in motion.
  let io: IntersectionObserver | undefined;
  if (typeof IntersectionObserver !== 'undefined' && !motion.reducedMotion()) {
    io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !hasStartedIntro) {
          hasStartedIntro = true;
          io?.disconnect();
          startAuto();
        }
      },
      { threshold: 0.35 },
    );
    io.observe(root.value);
  }

  return () => {
    io?.disconnect();
    stopAuto();
    shimmerHandle?.();
    pressHandles.forEach((h) => h.dispose());
    pathDrawers.forEach((d) => d.dispose());
  };
});

function animateForStep(idx: number) {
  const motion = getRuntime();
  if (!motion || !root.value) return;

  const current = steps.value[idx]!;
  if (filesCounter.value) {
    motion.rollTo(filesCounter.value, current.files, {
      duration: 540,
      bounce: 0.2,
      tabular: true,
    });
  }
  if (bytesCounter.value) {
    motion.rollTo(bytesCounter.value, current.kb, {
      duration: 620,
      bounce: 0.15,
      tabular: true,
    });
  }

  pathDrawers.forEach((drawer, i) => {
    const target = idx > i ? 1 : idx === i && i === 0 ? 0.3 : 0;
    drawer.animate(target, 'snappy');
  });

  shimmerHandle?.();
  shimmerHandle = undefined;
  if (idx === 2 && shimmerTrack.value) {
    shimmerHandle = motion.shimmer(shimmerTrack.value, { duration: 950 });
  }

  const slots = Array.from(root.value.querySelectorAll<HTMLElement>('.pipe-slot'));
  slots.forEach((slot) => {
    const isHighlighted = slot.dataset.active === 'true';
    motion.animate(
      slot,
      { scale: isHighlighted ? 1.03 : 0.985, y: isHighlighted ? -4 : 0 },
      { type: 'spring', stiffness: 360, damping: 22 },
    );
  });

  const explainBox = root.value.querySelector<HTMLElement>('.pipe-explain');
  if (explainBox) {
    motion.animate(
      explainBox,
      { opacity: [0.55, 1], y: [8, 0] },
      { duration: 320, ease: 'easeOut' },
    );
  }

  if (idx === 5) {
    if (checkIcon.value) {
      motion.symbolEffect(checkIcon.value, 'bounce', { speed: 1.0 });
    }
    if (stageCard.value && !motion.reducedMotion()) {
      motion.confetti(stageCard.value, {
        count: 28,
        colors: ['#34e3a0', '#54d2f6', '#f5b841', '#eaf0ec'],
      });
    }
  }
}

watch(step, async (next) => {
  await nextTick();
  animateForStep(next);
});

function selectStep(index: number) {
  stopAuto();
  step.value = index;
}

function startAuto() {
  stopAuto();
  playing.value = true;
  if (step.value >= steps.value.length - 1) step.value = 0;
  autoTimer = setInterval(() => {
    if (step.value < steps.value.length - 1) {
      step.value += 1;
    } else {
      stopAuto();
    }
  }, 1550);
}

function toggleAuto() {
  if (playing.value) {
    stopAuto();
    return;
  }
  startAuto();
}

function stopAuto() {
  playing.value = false;
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = undefined;
  }
}
</script>

<template>
  <div ref="root" class="ota-lab" :data-jolt-ready="ready">
    <div class="ota-lab-head">
      <div class="ota-lab-title">
        <span class="ota-lab-kicker">Jolt Interactive Lab</span>
        <h3>{{ pt ? 'Ciclo de Entrega e Troca Atômica' : 'OTA Delivery & Atomic Switch' }}</h3>
      </div>
      <button type="button" class="ota-pill-btn active" @click="toggleAuto">
        {{ playing ? (pt ? '⏸ Pausar' : '⏸ Pause') : pt ? '▶ Rodar ciclo' : '▶ Auto play' }}
      </button>
    </div>

    <div class="ota-lab-controls" style="margin-bottom: 18px">
      <button
        v-for="(item, idx) in steps"
        :key="item.id"
        type="button"
        class="ota-pill-btn"
        :class="{ active: step === idx }"
        @click="selectStep(idx)"
      >
        {{ item.label }}
      </button>
    </div>

    <div ref="stageCard" class="pipe-stage">
      <svg class="pipe-svg" viewBox="0 0 640 72" fill="none" aria-hidden="true">
        <line
          x1="88"
          y1="36"
          x2="235"
          y2="36"
          stroke="currentColor"
          stroke-opacity="0.16"
          stroke-width="2"
        />
        <line
          x1="255"
          y1="36"
          x2="405"
          y2="36"
          stroke="currentColor"
          stroke-opacity="0.16"
          stroke-width="2"
        />
        <line
          x1="425"
          y1="36"
          x2="560"
          y2="36"
          stroke="currentColor"
          stroke-opacity="0.16"
          stroke-width="2"
        />
        <path
          class="pipe-wire"
          d="M88 36 H235"
          stroke="#34e3a0"
          stroke-width="3.5"
          stroke-linecap="round"
        />
        <path
          class="pipe-wire"
          d="M255 36 H405"
          stroke="#54d2f6"
          stroke-width="3.5"
          stroke-linecap="round"
        />
        <path
          class="pipe-wire"
          d="M425 36 H560"
          stroke="#34e3a0"
          stroke-width="3.5"
          stroke-linecap="round"
        />
        <circle cx="80" cy="36" r="10" :fill="step >= 1 ? '#34e3a0' : '#33443d'" />
        <circle cx="245" cy="36" r="10" :fill="step >= 2 ? '#54d2f6' : '#33443d'" />
        <circle cx="415" cy="36" r="10" :fill="step >= 4 ? '#34e3a0' : '#33443d'" />
        <circle cx="568" cy="36" r="10" :fill="step >= 5 ? '#34e3a0' : '#33443d'" />
        <text
          x="80"
          y="64"
          text-anchor="middle"
          fill="currentColor"
          fill-opacity="0.68"
          font-size="10"
          font-family="monospace"
        >
          DIRECTIVE
        </text>
        <text
          x="245"
          y="64"
          text-anchor="middle"
          fill="currentColor"
          fill-opacity="0.68"
          font-size="10"
          font-family="monospace"
        >
          STAGING
        </text>
        <text
          x="415"
          y="64"
          text-anchor="middle"
          fill="currentColor"
          fill-opacity="0.68"
          font-size="10"
          font-family="monospace"
        >
          SYMLINK / BASEDIR
        </text>
        <text
          x="568"
          y="64"
          text-anchor="middle"
          fill="currentColor"
          fill-opacity="0.68"
          font-size="10"
          font-family="monospace"
        >
          MARK READY
        </text>
      </svg>

      <div class="pipe-slots">
        <div
          class="pipe-slot"
          :data-active="step <= 3 ? 'true' : 'false'"
          :class="{ active: step <= 3 }"
        >
          <span class="slot-tag">IMMUTABLE</span>
          <strong>embedded/app</strong>
          <small>{{
            step <= 3
              ? pt
                ? 'Ativo no boot'
                : 'Active on boot'
              : pt
                ? 'Fallback preservado'
                : 'Fallback preserved'
          }}</small>
        </div>

        <div
          class="pipe-slot"
          :data-active="step === 2 ? 'true' : 'false'"
          :class="{ active: step === 2, warn: step === 2 }"
        >
          <span class="slot-tag">SANDBOX</span>
          <strong>staging/ota-vue-v2</strong>
          <div ref="shimmerTrack" class="pipe-shimmer-bar" :class="{ filled: step >= 2 }"></div>
          <small>
            <span ref="filesCounter" class="mono-num">0</span> files ·
            <span ref="bytesCounter" class="mono-num">0</span> KB
          </small>
        </div>

        <div
          class="pipe-slot"
          :data-active="step >= 4 ? 'true' : 'false'"
          :class="{ active: step >= 4, verified: step === 5 }"
        >
          <span class="slot-tag">RELEASE</span>
          <strong>
            <span v-if="step === 5" ref="checkIcon" class="slot-check">✓</span>
            releases/ota-vue-v2/app
          </strong>
          <small>
            {{
              step < 3
                ? pt
                  ? 'Aguardando staging'
                  : 'Waiting for staging'
                : step === 3
                  ? pt
                    ? 'Verificado & pronto'
                    : 'Verified & staged'
                  : step === 4
                    ? pt
                      ? 'Boot pendente (attempts: 1)'
                      : 'Pending boot (attempts: 1)'
                    : pt
                      ? 'Confirmado (confirmedReleaseId)'
                      : 'Confirmed (confirmedReleaseId)'
            }}
          </small>
        </div>
      </div>

      <div class="pipe-explain">
        <div>
          <h4>{{ activeStep.title }}</h4>
          <p>{{ activeStep.detail }}</p>
        </div>
        <pre class="pipe-state"><code>// active pointer: {{ activeStep.pointer }}
{{ JSON.stringify(activeStep.state, null, 2) }}</code></pre>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pipe-stage {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.pipe-svg {
  width: 100%;
  height: auto;
}

.pipe-slots {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.pipe-slot {
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ota-motion-site .pipe-slot {
  background: #101815;
  border-color: rgba(164, 224, 198, 0.14);
}

.pipe-slot.active {
  border-color: #34e3a0;
  box-shadow: 0 0 0 1px rgba(52, 227, 160, 0.28);
}

.pipe-slot.warn {
  border-color: #54d2f6;
}

.pipe-slot.verified {
  border-color: #34e3a0;
  background: rgba(52, 227, 160, 0.08);
}

.slot-tag {
  font-family: var(--vp-font-family-mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  opacity: 0.7;
}

.slot-check {
  display: inline-block;
  color: #34e3a0;
  margin-right: 4px;
}

.pipe-slot strong {
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
}

.pipe-slot small {
  font-size: 12px;
  opacity: 0.78;
}

.mono-num {
  display: inline-block;
  font-family: var(--vp-font-family-mono);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.pipe-shimmer-bar {
  height: 7px;
  border-radius: 999px;
  background: rgba(84, 210, 246, 0.18);
  overflow: hidden;
}

.pipe-shimmer-bar.filled {
  background: linear-gradient(90deg, rgba(84, 210, 246, 0.52), rgba(52, 227, 160, 0.72));
}

.pipe-explain {
  display: grid;
  grid-template-columns: 1.2fr 0.8fr;
  gap: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--vp-c-divider);
  align-items: start;
}

.pipe-explain h4 {
  margin: 0 0 6px;
  font-size: 15px;
}

.pipe-explain p {
  margin: 0;
  font-size: 13.5px;
  opacity: 0.82;
  line-height: 1.6;
}

.pipe-state {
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
  .pipe-slots,
  .pipe-explain {
    grid-template-columns: 1fr;
  }
}
</style>
