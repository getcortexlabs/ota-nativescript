<script setup lang="ts">
import { computed, ref } from 'vue';
import { withBase, useData } from 'vitepress';
import { useMotion } from '../useMotion';
import OttoPipelineLab from './OttoPipelineLab.vue';
import OttoSecurityLab from './OttoSecurityLab.vue';
import OttoRecoveryLab from './OttoRecoveryLab.vue';

const { lang } = useData();
const pt = computed(() => lang.value === 'pt-BR');
const prefix = computed(() => (pt.value ? '/pt-BR' : ''));

const root = ref<HTMLElement>();
const headlineAccent = ref<HTMLElement>();
const primaryCtaRegion = ref<HTMLElement>();
const primaryCtaBtn = ref<HTMLElement>();
const heroStage = ref<HTMLElement>();
const heroMascot = ref<HTMLElement>();
const mScenarios = ref<HTMLElement>();
const mPlatforms = ref<HTMLElement>();
const mTests = ref<HTMLElement>();
const mForks = ref<HTMLElement>();

const pillars = computed(() =>
  pt.value
    ? [
        {
          num: '01 / PRE-BOOT NATIVO',
          title: 'Recuperação antes do V8 existir',
          body: 'Se um bundle novo quebrar na primeira linha, nenhum código JS roda para salvá-lo. A seleção do bundle e o contador de falhas rodam em Objective-C (NS_SWIFTUI_BOOT) e Java (com.tns.internal.Plugin) antes de inicializar o V8.',
          href: '/pt-BR/guide/architecture',
          cta: 'Ver arquitetura nativa',
        },
        {
          num: '02 / 3 PORTÕES CRIPTOGRÁFICOS',
          title: 'Integridade, autenticidade e contrato separados',
          body: 'Cada release verifica assinatura Ed25519 (Apple CryptoKit / Google Tink), SHA-256 em streaming de todos os arquivos e compatibilidade por targetBuild + runtimeContract + directiveSeq monotônico.',
          href: '/pt-BR/guide/security',
          cta: 'Modelo de segurança',
        },
        {
          num: '03 / COMPATIBILIDADE NATIVESCRIPT',
          title: 'Drift nativo barrado antes de publicar',
          body: 'otto fingerprint gera um hash por plataforma cobrindo runtime, plugins nativos, App_Resources, metadata-*.bin / *.dat e sbg-bindings.txt normalizado — barrando atualizações incompatíveis na CI.',
          href: '/pt-BR/guide/fingerprinting',
          cta: 'Como o fingerprint funciona',
        },
      ]
    : [
        {
          num: '01 / NATIVE PRE-BOOT',
          title: 'Recovery before V8 even boots',
          body: 'If a new bundle throws on its first import, JavaScript recovery code never runs. Bundle selection and launch-attempt accounting execute in Objective-C (NS_SWIFTUI_BOOT) and Java (com.tns.internal.Plugin) before V8 initializes.',
          href: '/guide/architecture',
          cta: 'Explore native pre-boot',
        },
        {
          num: '02 / THREE-PART SECURITY',
          title: 'Integrity, authenticity & compatibility separated',
          body: 'Every staged release checks Ed25519 signatures (Apple CryptoKit / Google Tink), streaming SHA-256 over the exact manifest inventory, and compatibility via targetBuild + runtimeContract + monotonic directiveSeq.',
          href: '/guide/security',
          cta: 'Read security model',
        },
        {
          num: '03 / NATIVESCRIPT CONTRACT',
          title: 'Native drift blocked before publishing',
          body: 'otto fingerprint hashes five per-platform sections — runtime, native plugins, App_Resources, generated metadata-*.bin / *.dat and normalized sbg-bindings.txt — refusing incompatible packs in CI.',
          href: '/guide/fingerprinting',
          cta: 'Inspect fingerprinting',
        },
      ],
);

const catalogGroups = computed(() =>
  pt.value
    ? [
        {
          title: 'Comece aqui',
          count: 3,
          items: [
            { name: 'Visão geral', href: '/pt-BR/guide/', status: 'new', badge: 'Novo' },
            {
              name: 'Guia de integração',
              href: '/pt-BR/guide/integration-guide',
              status: 'updated',
              badge: 'Atualizado',
            },
            {
              name: 'Teste local ponta a ponta',
              href: '/pt-BR/guide/local-testing',
              status: 'new',
              badge: 'Novo',
            },
          ],
        },
        {
          title: 'Arquitetura & Segurança',
          count: 4,
          items: [
            {
              name: 'Inicialização nativa',
              href: '/pt-BR/guide/architecture',
              status: 'verified',
              badge: 'Validado',
            },
            {
              name: 'Protocolo assinado',
              href: '/pt-BR/guide/protocol',
              status: 'new',
              badge: 'Novo',
            },
            {
              name: 'Modelo de segurança',
              href: '/pt-BR/guide/security',
              status: 'updated',
              badge: 'Atualizado',
            },
            {
              name: 'Rollback e dados locais',
              href: '/pt-BR/guide/rollback',
              status: 'verified',
              badge: 'Validado',
            },
          ],
        },
        {
          title: 'CLI & Operação',
          count: 5,
          items: [
            {
              name: 'Fingerprint de runtime',
              href: '/pt-BR/guide/fingerprinting',
              status: 'new',
              badge: 'Novo',
            },
            { name: 'CLI (otto)', href: '/pt-BR/guide/cli', status: 'new', badge: 'Novo' },
            {
              name: 'Servidor de falhas',
              href: '/pt-BR/guide/fixture-server',
              status: 'new',
              badge: 'Novo',
            },
            {
              name: 'Validação 8/8 em devices',
              href: '/pt-BR/guide/validation',
              status: 'verified',
              badge: 'Validado',
            },
            {
              name: 'Roadmap & futuro',
              href: '/pt-BR/guide/roadmap',
              status: 'beta',
              badge: 'Beta',
            },
          ],
        },
      ]
    : [
        {
          title: 'Start here',
          count: 3,
          items: [
            { name: 'Overview', href: '/guide/', status: 'new', badge: 'New' },
            {
              name: 'Integration guide',
              href: '/guide/integration-guide',
              status: 'updated',
              badge: 'Updated',
            },
            {
              name: 'Local testing workflow',
              href: '/guide/local-testing',
              status: 'new',
              badge: 'New',
            },
          ],
        },
        {
          title: 'Architecture & Security',
          count: 4,
          items: [
            {
              name: 'Native pre-boot',
              href: '/guide/architecture',
              status: 'verified',
              badge: 'Verified',
            },
            { name: 'Signed wire protocol', href: '/guide/protocol', status: 'new', badge: 'New' },
            {
              name: 'Security model',
              href: '/guide/security',
              status: 'updated',
              badge: 'Updated',
            },
            {
              name: 'Rollback & data limits',
              href: '/guide/rollback',
              status: 'verified',
              badge: 'Verified',
            },
          ],
        },
        {
          title: 'CLI & Operations',
          count: 5,
          items: [
            {
              name: 'Runtime fingerprinting',
              href: '/guide/fingerprinting',
              status: 'new',
              badge: 'New',
            },
            { name: 'CLI reference (otto)', href: '/guide/cli', status: 'new', badge: 'New' },
            {
              name: 'Fault-injection server',
              href: '/guide/fixture-server',
              status: 'new',
              badge: 'New',
            },
            {
              name: 'Device validation (8/8)',
              href: '/guide/validation',
              status: 'verified',
              badge: 'Verified',
            },
            { name: 'Roadmap & deferred', href: '/guide/roadmap', status: 'beta', badge: 'Beta' },
          ],
        },
      ],
);

const proofItems = computed(() =>
  pt.value
    ? [
        [
          '01',
          'Cold boot offline no bundle embarcado',
          'source: embedded · v1-embedded · assets/font/chunk/worker',
        ],
        [
          '02',
          'Download e staging assinado (ota-vue-v2)',
          '11 arquivos · CryptoKit & Google Tink Ed25519 + SHA-256',
        ],
        [
          '03',
          'Ativação offline no próximo cold restart',
          'Config.BaseDir (iOS) · symlink POSIX files/app (Android)',
        ],
        [
          '04',
          'Imagem, fonte, lazy chunk, worker e lógica',
          '~/assets/badge.png · lucide.ttf · lazy:ota-v2 · worker:ota-v2',
        ],
        [
          '05',
          'Rejeição das 5 falhas de segurança e contrato',
          'SIGNATURE_INVALID · HASH_MISMATCH · CONTRACT · TARGET_BUILD',
        ],
        [
          '06',
          'Crash antes de markReady() + rollback offline',
          'failedReleaseIds: [ota-vue-crash] · recuperado p/ ota-vue-v2',
        ],
        [
          '07',
          'Queda no meio do download + retry limpo',
          'DOWNLOAD_FAILED mantendo bundle ativo · retry staged OK',
        ],
        [
          '08',
          'Upgrade in-place de binário da loja (Build 2)',
          'Embedded Build 2 assume imediatamente e limpa releases/',
        ],
      ]
    : [
        [
          '01',
          'Offline cold boot on embedded bundle',
          'source: embedded · v1-embedded · assets/font/chunk/worker',
        ],
        [
          '02',
          'Signed download & staging (ota-vue-v2)',
          '11 files · CryptoKit & Google Tink Ed25519 + SHA-256',
        ],
        [
          '03',
          'Offline activation on next cold restart',
          'Config.BaseDir (iOS) · POSIX symlink files/app (Android)',
        ],
        [
          '04',
          'Image, font, lazy chunk, worker & logic',
          '~/assets/badge.png · lucide.ttf · lazy:ota-v2 · worker:ota-v2',
        ],
        [
          '05',
          'All 5 fault modes rejected cleanly',
          'SIGNATURE_INVALID · HASH_MISMATCH · CONTRACT · TARGET_BUILD',
        ],
        [
          '06',
          'Pre-markReady() crash + offline rollback',
          'failedReleaseIds: [ota-vue-crash] · recovered to ota-vue-v2',
        ],
        [
          '07',
          'Mid-download socket drop + clean retry',
          'DOWNLOAD_FAILED keeping active bundle · retry staged OK',
        ],
        [
          '08',
          'In-place store binary upgrade (Build 2)',
          'Embedded Build 2 takes over immediately and cleans releases/',
        ],
      ],
);

const { ready } = useMotion((motion) => {
  if (!root.value) return;
  const disposables: Array<() => void> = [];

  // 1. Bold Jolt headline line sweep (matches jolt.rafaelaugusto.dev)
  const headlineLines = Array.from(root.value.querySelectorAll<HTMLElement>('.hero-line'));
  if (headlineLines.length > 0) {
    motion.animate(
      headlineLines,
      { y: [56, 0], opacity: [0, 1] },
      { duration: 860, ease: 'easeOut', stagger: 120 },
    );
    headlineLines.forEach((line) => {
      const obs = motion.observeGeometry(line);
      disposables.push(() => obs.dispose());
    });
  }

  // 2. Staggered hero eyebrow, lead, CTAs, metrics
  const heroStagger = Array.from(root.value.querySelectorAll<HTMLElement>('.hero-enter'));
  if (heroStagger.length > 0) {
    motion.animate(
      heroStagger,
      { opacity: [0, 1], y: [28, 0] },
      { duration: 720, ease: 'easeOut', stagger: 80, delay: 120 },
    );
  }

  // 3. Luminous gradient sweep on accent phrase via Jolt gradientText
  if (headlineAccent.value) {
    const gt = motion.gradientText(headlineAccent.value, {
      colors: ['#34e3a0', '#54d2f6', '#7ef7c9'],
      angle: 100,
      sheen: { color: '#ffffff', width: 0.34, direction: 'right' },
    });
    gt.play({ duration: 2400, ease: 'easeInOut', repeat: Infinity, repeatDelay: 1200 });
    disposables.push(() => gt.dispose());
  }

  // 4. Magnetic primary CTA button (pointerFollow + bind + press, like Jolt's button-acid)
  if (primaryCtaRegion.value && primaryCtaBtn.value) {
    const magnet = motion.pointerFollow(primaryCtaRegion.value, {
      range: { x: [-8, 8], y: [-5, 5] },
      spring: { stiffness: 180, damping: 16 },
    });
    const bindMagnet = motion.bind(primaryCtaBtn.value, { x: magnet.x, y: magnet.y });
    const obsBtn = motion.observeGeometry(primaryCtaBtn.value);
    disposables.push(() => {
      obsBtn.dispose();
      bindMagnet.dispose();
      magnet.dispose();
    });
  }

  // 5. Tactile spring press on all CTA buttons
  const ctaButtons = Array.from(
    root.value.querySelectorAll<HTMLElement>('.ota-btn-primary, .ota-btn-secondary'),
  );
  ctaButtons.forEach((btn) => {
    const p = motion.press(btn, { scale: 0.94 }, { transition: 'snappy' });
    disposables.push(() => p.dispose());
  });

  // 6. Hero Telemetry Stage: dramatic entrance + 3D tilt via pointerFollow + pulsing live dot
  if (heroStage.value) {
    motion.animate(
      heroStage.value,
      { opacity: [0, 1], y: [36, 0], scale: [0.94, 1] },
      { type: 'spring', stiffness: 220, damping: 22, delay: 180 },
    );
    const follow = motion.pointerFollow(heroStage.value, {
      coordinates: 'normalized',
      range: { x: [-6, 6], y: [-5, 5] },
      spring: { stiffness: 160, damping: 18 },
    });
    const binding = motion.bind(heroStage.value, {
      rotateY: follow.x,
      rotateX: follow.y,
    });
    disposables.push(() => {
      binding.dispose();
      follow.dispose();
    });
  }

  // 6b. Playful Jolt spring float + bouncy press on the armadillo mascot
  if (heroMascot.value) {
    motion.animate(
      heroMascot.value,
      { y: [0, -7, 0], rotate: [-1.5, 1.5, -1.5] },
      { duration: 3600, ease: 'easeInOut', repeat: Infinity },
    );
    const mascotPress = motion.press(
      heroMascot.value,
      { scale: 0.9, rotate: -6 },
      { transition: 'bouncy' },
    );
    disposables.push(() => mascotPress.dispose());
  }

  // 7. Continuous pulsing live telemetry dots
  const liveDots = Array.from(root.value.querySelectorAll<HTMLElement>('.ota-live-dot'));
  if (liveDots.length > 0) {
    motion.animate(
      liveDots,
      { scale: [1, 1.7, 1], opacity: [1, 0.4, 1] },
      { duration: 1900, ease: 'easeInOut', repeat: Infinity },
    );
  }

  // 8. Continuous animated SVG signal wires inside Hero Stage via Jolt drawPath
  const heroWires = Array.from(root.value.querySelectorAll<SVGPathElement>('.hero-wire'));
  const wireDrawers = heroWires.map((wire) => motion.drawPath(wire, { progress: 0 }));
  const runWireWave = () => {
    wireDrawers.forEach((drawer, i) => {
      drawer.set(0);
      drawer.animate(1, {
        duration: 720,
        ease: 'easeInOut',
        delay: i * 260,
      });
    });
  };
  runWireWave();
  const wireInterval = setInterval(runWireWave, 4200);
  disposables.push(() => {
    clearInterval(wireInterval);
    wireDrawers.forEach((d) => d.dispose());
  });

  // 9. Animated rolling metrics via Jolt rollTo (starting from 0 -> target)
  if (mScenarios.value) {
    motion.rollTo(mScenarios.value, 8, { duration: 920, bounce: 0.25, delay: 200, tabular: true });
  }
  if (mPlatforms.value) {
    motion.rollTo(mPlatforms.value, 2, { duration: 760, bounce: 0.25, delay: 300, tabular: true });
  }
  if (mTests.value) {
    motion.rollTo(mTests.value, 46, { duration: 1050, bounce: 0.2, delay: 380, tabular: true });
  }
  if (mForks.value) {
    motion.rollTo(mForks.value, 0, { duration: 640, bounce: 0.2, delay: 460, tabular: true });
  }

  // 10. Scroll-triggered staggered reveals via Jolt viewportEnter
  const revealGroups = ['.ota-pillar-card', '.ota-catalog-card', '.ota-proof-row'];
  for (const selector of revealGroups) {
    const targets = Array.from(root.value.querySelectorAll<HTMLElement>(selector));
    if (targets.length > 0) {
      motion.set(targets, { y: 0 });
      targets.forEach((el) => {
        const obs = motion.observeGeometry(el);
        disposables.push(() => obs.dispose());
      });
      const vp = motion.viewportEnter(targets, {
        keyframes: { opacity: [0, 1], y: [38, 0], scale: [0.97, 1] },
        transition: { duration: 680, ease: 'easeOut', stagger: 70 },
        once: true,
        threshold: 0.08,
      });
      disposables.push(() => vp.dispose());
    }
  }

  return () => disposables.forEach((fn) => fn());
});
</script>

<template>
  <div ref="root" :data-jolt-ready="ready">
    <!-- Hero -->
    <section class="ota-hero">
      <div class="ota-shell">
        <div class="ota-hero-grid">
          <div>
            <span class="ota-eyebrow hero-enter">
              <span class="ota-live-dot"></span>
              {{
                pt
                  ? 'Validado 8/8 · iOS 26.2 & Android 16 Físico (R8)'
                  : 'Proven 8/8 · iOS 26.2 & Physical Android 16 (R8)'
              }}
            </span>

            <h1>
              <span class="hero-line" style="display: block">
                {{ pt ? 'OTA assinado para NativeScript' : 'Signed OTA updates for NativeScript' }}
              </span>
              <span class="hero-line" style="display: block">
                <span ref="headlineAccent" class="ota-hero-accent">
                  {{ pt ? 'sem fork de runtime.' : 'without forking the runtime.' }}
                </span>
              </span>
            </h1>

            <p class="ota-hero-lead hero-enter">
              {{
                pt
                  ? 'Seleção nativa de bundle antes do V8 iniciar, verificação Ed25519 + SHA-256 em CryptoKit e Tink, fingerprint de compatibilidade nativa e rollback offline automático.'
                  : 'Native pre-boot bundle selection before V8 starts, Ed25519 + streaming SHA-256 in CryptoKit and Tink, per-platform native drift checks, and offline crash rollback.'
              }}
            </p>

            <div ref="primaryCtaRegion" class="ota-cta-row hero-enter">
              <a
                ref="primaryCtaBtn"
                class="ota-btn-primary"
                :href="withBase(`${prefix}/guide/integration-guide`)"
              >
                {{ pt ? 'Começar integração →' : 'Start integrating →' }}
              </a>
              <a class="ota-btn-secondary" :href="withBase(`${prefix}/guide/validation`)">
                {{ pt ? 'Ver relatório 8/8' : 'View 8/8 validation' }}
              </a>
              <a class="ota-btn-secondary" href="#labs">
                {{ pt ? 'Testar labs interativos' : 'Try interactive labs' }}
              </a>
            </div>

            <div class="ota-metrics-strip hero-enter">
              <div class="ota-metric-card">
                <div class="ota-metric-value">
                  <span ref="mScenarios" class="ota-roll-num">0</span>/8
                </div>
                <div class="ota-metric-label">
                  {{ pt ? 'Cenários release' : 'Release scenarios' }}
                </div>
              </div>
              <div class="ota-metric-card">
                <div class="ota-metric-value">
                  <span ref="mPlatforms" class="ota-roll-num">0</span>
                </div>
                <div class="ota-metric-label">iOS 9.1 · Android 9.1 R8</div>
              </div>
              <div class="ota-metric-card">
                <div class="ota-metric-value"><span ref="mTests" class="ota-roll-num">0</span></div>
                <div class="ota-metric-label">
                  {{ pt ? 'Testes unitários & CLI' : 'Unit & CLI tests' }}
                </div>
              </div>
              <div class="ota-metric-card">
                <div class="ota-metric-value"><span ref="mForks" class="ota-roll-num">0</span></div>
                <div class="ota-metric-label">{{ pt ? 'Forks de runtime' : 'Runtime forks' }}</div>
              </div>
            </div>
          </div>

          <div ref="heroStage" class="ota-hero-stage">
            <div class="ota-stage-header">
              <div class="ota-stage-identity">
                <div ref="heroMascot" class="ota-hero-mascot" title="Otto">
                  <picture>
                    <source :srcset="withBase('/logo.webp')" type="image/webp" />
                    <img :src="withBase('/logo.png')" alt="Otto" width="56" height="56" />
                  </picture>
                </div>
                <div>
                  <div class="ota-stage-title">CortexOtaBootstrapper · pre-V8</div>
                  <div class="ota-stage-sub">iOS CryptoKit · Android Tink R8</div>
                </div>
              </div>
              <span class="ota-nav-status verified" style="margin-left: 0">Ed25519 + SHA-256</span>
            </div>

            <svg class="ota-stage-svg" viewBox="0 0 460 118" fill="none" aria-hidden="true">
              <rect
                x="8"
                y="14"
                width="114"
                height="44"
                rx="10"
                fill="#0d1412"
                stroke="#34e3a0"
                stroke-opacity="0.32"
              />
              <text
                x="65"
                y="34"
                text-anchor="middle"
                fill="#eaf0ec"
                font-size="11"
                font-family="monospace"
              >
                otto pack
              </text>
              <text
                x="65"
                y="48"
                text-anchor="middle"
                fill="#8ea39a"
                font-size="9"
                font-family="monospace"
              >
                Ed25519 sign
              </text>

              <rect
                x="172"
                y="14"
                width="116"
                height="44"
                rx="10"
                fill="#0d1412"
                stroke="#54d2f6"
                stroke-opacity="0.38"
              />
              <text
                x="230"
                y="34"
                text-anchor="middle"
                fill="#eaf0ec"
                font-size="11"
                font-family="monospace"
              >
                staging/
              </text>
              <text
                x="230"
                y="48"
                text-anchor="middle"
                fill="#8ea39a"
                font-size="9"
                font-family="monospace"
              >
                3-gate verify
              </text>

              <rect
                x="336"
                y="14"
                width="116"
                height="44"
                rx="10"
                fill="#0d1412"
                stroke="#34e3a0"
                stroke-opacity="0.55"
              />
              <text
                x="394"
                y="34"
                text-anchor="middle"
                fill="#34e3a0"
                font-size="11"
                font-family="monospace"
              >
                cold boot
              </text>
              <text
                x="394"
                y="48"
                text-anchor="middle"
                fill="#8ea39a"
                font-size="9"
                font-family="monospace"
              >
                BaseDir / symlink
              </text>

              <path
                class="hero-wire"
                d="M124 36 H170"
                stroke="#34e3a0"
                stroke-width="3"
                stroke-linecap="round"
              />
              <path
                class="hero-wire"
                d="M290 36 H334"
                stroke="#54d2f6"
                stroke-width="3"
                stroke-linecap="round"
              />
              <path
                class="hero-wire"
                d="M394 60 C394 98, 65 98, 65 62"
                stroke="#f5b841"
                stroke-opacity="0.82"
                stroke-width="2.5"
                stroke-linecap="round"
              />
              <text
                x="230"
                y="108"
                text-anchor="middle"
                fill="#f5b841"
                font-size="9.5"
                font-family="monospace"
              >
                crash before markReady() → offline rollback to lastConfirmed / embedded
              </text>
            </svg>

            <pre
              class="ota-stage-code"
            ><code>import { updates } from <span class="hl">'@getcortexlabs/otto-nativescript'</span>;

export function onFirstUsableScreen() {
  <span class="hl">updates.markReady()</span>;           // offline confirmation
  void updates.checkAndStage();  // background verify + stage
}</code></pre>
          </div>
        </div>
      </div>
    </section>

    <!-- 3 Architectural Pillars -->
    <section class="ota-section">
      <div class="ota-shell">
        <div class="ota-section-head">
          <div>
            <div class="ota-section-kicker">
              {{ pt ? 'POR QUE FUNCIONA EM PRODUÇÃO' : 'ENGINEERED FOR RELEASE BUILDS' }}
            </div>
            <h2>
              {{
                pt
                  ? 'Três problemas reais resolvidos na raiz'
                  : 'Three NativeScript failure modes solved at the root'
              }}
            </h2>
          </div>
          <p class="ota-section-desc">
            {{
              pt
                ? 'Sem substituir o runtime oficial e sem depender de JS rodando para recuperar um bundle quebrado.'
                : 'Built on official NativeScript 9.1 hooks — never relying on broken JavaScript to recover itself.'
            }}
          </p>
        </div>

        <div class="ota-pillar-grid">
          <article v-for="p in pillars" :key="p.num" class="ota-pillar-card">
            <div class="ota-pillar-num">{{ p.num }}</div>
            <h3>{{ p.title }}</h3>
            <p>{{ p.body }}</p>
            <a class="ota-pillar-link" :href="withBase(p.href)">{{ p.cta }} ↗</a>
          </article>
        </div>
      </div>
    </section>

    <!-- Interactive Jolt Labs -->
    <section id="labs" class="ota-section">
      <div class="ota-shell">
        <div class="ota-section-head">
          <div>
            <div class="ota-section-kicker">
              {{ pt ? 'SIMULADORES INTERATIVOS COM JOLT WEB' : 'INTERACTIVE JOLT WEB LABS' }}
            </div>
            <h2>
              {{
                pt
                  ? 'Veja o ciclo OTA, os 3 portões e o rollback ao vivo'
                  : 'Inspect the OTA lifecycle, verification gates & rollback live'
              }}
            </h2>
          </div>
          <p class="ota-section-desc">
            {{
              pt
                ? 'Cada transição abaixo reflete exatamente a máquina de estados e os códigos OttoError validados no iOS 26.2 e no Android 16.'
                : 'Every transition below mirrors the exact state machine and OttoError codes proven on iOS 26.2 and physical Android 16.'
            }}
          </p>
        </div>

        <OttoPipelineLab />
        <OttoSecurityLab />
        <OttoRecoveryLab />
      </div>
    </section>

    <!-- Organized Docs Catalog -->
    <section class="ota-section">
      <div class="ota-shell">
        <div class="ota-section-head">
          <div>
            <div class="ota-section-kicker">
              {{ pt ? 'ÍNDICE DA DOCUMENTAÇÃO' : 'DOCUMENTATION CATALOG' }}
            </div>
            <h2>
              {{
                pt
                  ? 'Organizado por tópico e status de maturidade'
                  : 'Organized by topic and maturity status'
              }}
            </h2>
          </div>
          <p class="ota-section-desc">
            {{
              pt
                ? 'Navegação com contadores, conectores em árvore e badges Validado, Novo, Atualizado e Beta.'
                : 'Catalog navigation with section counts, tree connectors and Verified, New, Updated and Beta tags.'
            }}
          </p>
        </div>

        <div class="ota-catalog-grid">
          <div v-for="group in catalogGroups" :key="group.title" class="ota-catalog-card">
            <div class="ota-catalog-card-head">
              <span>{{ group.title }}</span>
              <span>{{ group.count }}</span>
            </div>
            <ul class="ota-catalog-list">
              <li v-for="item in group.items" :key="item.href">
                <a :href="withBase(item.href)">
                  <span>{{ item.name }}</span>
                  <span class="ota-nav-status" :class="item.status" style="margin-left: 0">
                    {{ item.badge }}
                  </span>
                </a>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <!-- 8/8 Validation Proof Board -->
    <section class="ota-section">
      <div class="ota-shell">
        <div class="ota-section-head">
          <div>
            <div class="ota-section-kicker">
              {{ pt ? 'PROVA EM RELEASE REAL (#13)' : 'REAL RELEASE PROOF (#13)' }}
            </div>
            <h2>
              {{
                pt
                  ? '8/8 cenários aprovados no iOS e no Android físico'
                  : '8/8 release scenarios proven on iOS & physical Android'
              }}
            </h2>
          </div>
          <a class="ota-btn-secondary" :href="withBase(`${prefix}/guide/validation`)">
            {{ pt ? 'Abrir evidências completas →' : 'Open full evidence →' }}
          </a>
        </div>

        <div class="ota-proof-grid">
          <div v-for="[idx, title, detail] in proofItems" :key="idx" class="ota-proof-row">
            <span class="ota-proof-idx">{{ idx }}</span>
            <div class="ota-proof-body">
              <strong>{{ title }}</strong>
              <span>{{ detail }}</span>
            </div>
            <div class="ota-proof-badges">
              <span class="ota-nav-status verified" style="margin-left: 0">iOS ✓</span>
              <span class="ota-nav-status verified" style="margin-left: 0">Android ✓</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
