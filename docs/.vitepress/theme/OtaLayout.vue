<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, provide, ref, watch } from 'vue';
import { useData, useRoute } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import CatalogLegend from './CatalogLegend.vue';
import DevelopmentBadge from './DevelopmentBadge.vue';
import OrbitSignature from './OrbitSignature.vue';
import { DOCS_VERSION } from '../navigation-status';
import { reduceMotionKey } from './preferences';

const DocsExperience = defineAsyncComponent(() => import('./DocsExperience.vue'));

const { frontmatter, lang } = useData();
const route = useRoute();
const pt = computed(() => lang.value === 'pt-BR');
const prefix = computed(() => (pt.value ? '/pt-BR' : ''));
const menuOpen = ref(false);
const reduced = ref(false);

provide(reduceMotionKey, reduced);

watch(
  () => route.path,
  () => {
    menuOpen.value = false;
  },
);

onMounted(() => {
  try {
    reduced.value = localStorage.getItem('ota-docs-reduce-motion') === 'true';
  } catch {
    // ignore private browsing
  }
});

watch(reduced, (value) => {
  try {
    localStorage.setItem('ota-docs-reduce-motion', String(value));
  } catch {
    // ignore private browsing
  }
});

function switchLocale(event: Event) {
  const next = (event.target as HTMLSelectElement).value;
  const cleanPath = route.path.replace(/^\/pt-BR(?=\/|$)/, '') || '/';
  const target = next === 'pt-BR' ? `/pt-BR${cleanPath === '/' ? '/' : cleanPath}` : cleanPath;
  window.location.assign(`${target}${window.location.search}${window.location.hash}`);
}
</script>

<template>
  <div v-if="frontmatter.motionSite" class="ota-motion-site" :class="{ 'motion-reduced': reduced }">
    <a class="ota-skip-link" href="#main-content">
      {{ pt ? 'Ir para o conteúdo' : 'Skip to content' }}
    </a>

    <header class="ota-site-nav">
      <a :href="`${prefix}/`" class="ota-site-brand" aria-label="ota-nativescript">
        <img src="/mark-dark.svg" alt="" width="28" height="28" />
        <span>ota-nativescript</span>
        <span class="ota-brand-tag">v{{ DOCS_VERSION }}</span>
      </a>

      <nav class="ota-site-links" :class="{ open: menuOpen }" aria-label="Primary">
        <a :href="`${prefix}/guide/`">{{ pt ? 'Documentação' : 'Guide' }}</a>
        <a :href="`${prefix}/#labs`">{{ pt ? 'Labs Jolt' : 'Interactive Labs' }}</a>
        <a :href="`${prefix}/guide/cli`">CLI <span class="ota-nav-status new">New</span></a>
        <a :href="`${prefix}/guide/validation`">
          {{ pt ? 'Validação' : 'Validation' }}
          <span class="ota-nav-status verified">8/8</span>
        </a>
      </nav>

      <div class="ota-site-tools">
        <label class="ota-lang-select">
          <span class="sr-only">Language</span>
          <select :value="pt ? 'pt-BR' : 'en'" @change="switchLocale">
            <option value="en">EN</option>
            <option value="pt-BR">PT-BR</option>
          </select>
        </label>
        <button
          type="button"
          class="ota-reduce-btn"
          :aria-pressed="reduced"
          @click="reduced = !reduced"
        >
          <span class="ota-reduce-dot" :class="{ active: reduced }"></span>
          {{ pt ? 'Reduzir motion' : 'Reduce motion' }}
        </button>
        <a
          class="ota-gh-link"
          href="https://github.com/getcortexlabs/ota-nativescript"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="GitHub"
        >
          GitHub ↗
        </a>
        <button
          type="button"
          class="ota-menu-toggle"
          :aria-expanded="menuOpen"
          aria-label="Toggle menu"
          @click="menuOpen = !menuOpen"
        >
          {{ menuOpen ? '✕' : '☰' }}
        </button>
      </div>
    </header>

    <main id="main-content">
      <Content />
    </main>

    <footer class="ota-site-footer">
      <div class="ota-footer-grid">
        <div>
          <div class="ota-footer-brand">
            <img src="/mark-dark.svg" alt="" width="24" height="24" />
            <strong>ota-nativescript</strong>
          </div>
          <p class="ota-footer-sub">
            {{
              pt
                ? 'Atualizações OTA assinadas para NativeScript 9.1+. Seleção nativa antes do V8, Ed25519 e rollback offline.'
                : 'Signed over-the-air updates for NativeScript 9.1+. Native pre-boot selection, Ed25519 and offline rollback.'
            }}
          </p>
          <span class="ota-jolt-credit">
            <span class="ota-live-dot"></span>
            {{ pt ? 'Animações deste site com Jolt Web.' : 'Animated with Jolt Web.' }}
          </span>
        </div>

        <div class="ota-footer-col">
          <h4>{{ pt ? 'GUIA' : 'GUIDE' }}</h4>
          <a :href="`${prefix}/guide/`">{{ pt ? 'Visão geral' : 'Overview' }}</a>
          <a :href="`${prefix}/guide/integration-guide`">{{
            pt ? 'Guia de integração' : 'Integration guide'
          }}</a>
          <a :href="`${prefix}/guide/security`">{{
            pt ? 'Modelo de segurança' : 'Security model'
          }}</a>
          <a :href="`${prefix}/guide/rollback`">{{
            pt ? 'Rollback e dados locais' : 'Rollback & data limits'
          }}</a>
        </div>

        <div class="ota-footer-col">
          <h4>{{ pt ? 'FERRAMENTAS' : 'TOOLING' }}</h4>
          <a :href="`${prefix}/guide/fingerprinting`">{{
            pt ? 'Fingerprint de runtime' : 'Runtime fingerprinting'
          }}</a>
          <a :href="`${prefix}/guide/cli`">CLI (`ota-ns`)</a>
          <a :href="`${prefix}/guide/fixture-server`">{{
            pt ? 'Servidor de falhas' : 'Fixture server'
          }}</a>
          <a :href="`${prefix}/guide/support-matrix`">{{
            pt ? 'Matriz de suporte' : 'Support matrix'
          }}</a>
        </div>
      </div>

      <div class="ota-footer-bottom">
        <span>© {{ new Date().getFullYear() }} Cortex Labs · MIT Open Source</span>
        <a :href="`${prefix}/guide/store-policy`">{{
          pt ? 'Regras das lojas' : 'Store policies'
        }}</a>
        <a href="https://github.com/getcortexlabs/ota-nativescript/issues/1">Roadmap (#1) ↗</a>
      </div>

      <OrbitSignature />
    </footer>
  </div>

  <DefaultTheme.Layout v-else>
    <template #nav-bar-title-after><DevelopmentBadge /></template>
    <template #sidebar-nav-after><CatalogLegend /></template>
    <template #doc-before><DocsExperience :key="route.path" /></template>
    <template #layout-bottom><OrbitSignature /></template>
  </DefaultTheme.Layout>
</template>
