<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { withBase, useData, useRoute } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import CatalogLegend from './CatalogLegend.vue';
import DevelopmentBadge from './DevelopmentBadge.vue';
import OrbitSignature from './OrbitSignature.vue';
import { DOCS_VERSION } from '../navigation-status';

const DocsExperience = defineAsyncComponent(() => import('./DocsExperience.vue'));

const { frontmatter, lang } = useData();
const route = useRoute();
const pt = computed(() => lang.value === 'pt-BR');
const prefix = computed(() => (pt.value ? '/pt-BR' : ''));
const menuOpen = ref(false);

watch(
  () => route.path,
  () => {
    menuOpen.value = false;
  },
);

function switchLocale(event: Event) {
  const next = (event.target as HTMLSelectElement).value;
  const cleanPath =
    route.path.slice(withBase('/').length - 1).replace(/^\/pt-BR(?=\/|$)/, '') || '/';
  const target = next === 'pt-BR' ? `/pt-BR${cleanPath === '/' ? '/' : cleanPath}` : cleanPath;
  window.location.assign(`${withBase(target)}${window.location.search}${window.location.hash}`);
}
</script>

<template>
  <div v-if="frontmatter.motionSite" class="ota-motion-site">
    <a class="ota-skip-link" href="#main-content">
      {{ pt ? 'Ir para o conteúdo' : 'Skip to content' }}
    </a>

    <header class="ota-site-nav">
      <a href="/" target="_self" class="ota-site-brand" aria-label="Otto Docs">
        <picture>
          <source :srcset="withBase('/logo.webp')" type="image/webp" />
          <img
            class="ota-brand-logo"
            :src="withBase('/logo.png')"
            alt="Otto"
            width="34"
            height="34"
          />
        </picture>
        <span>Otto</span>
        <span class="ota-brand-tag">v{{ DOCS_VERSION }}</span>
      </a>

      <nav class="ota-site-links" :class="{ open: menuOpen }" aria-label="Primary">
        <a href="/dashboard" target="_self">Console</a>
        <a :href="withBase(`${prefix}/guide/`)">{{ pt ? 'Documentação' : 'Guide' }}</a>
        <a :href="withBase(`${prefix}/#labs`)">{{ pt ? 'Labs Jolt' : 'Interactive Labs' }}</a>
        <a :href="withBase(`${prefix}/guide/cli`)"
          >CLI <span class="ota-nav-status new">New</span></a
        >
        <a :href="withBase(`${prefix}/guide/validation`)">
          {{ pt ? 'Validação' : 'Validation' }}
          <span class="ota-nav-status verified">8/8</span>
        </a>
      </nav>

      <div class="ota-site-tools">
        <label class="ota-language">
          <svg
            class="ota-lang-globe"
            viewBox="0 0 24 24"
            width="15"
            height="15"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M2 12h20" />
            <path
              d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"
            />
          </svg>
          <span class="sr-only">{{ pt ? 'Idioma' : 'Language' }}</span>
          <select :value="pt ? 'pt-BR' : 'en'" @change="switchLocale">
            <option value="en">EN</option>
            <option value="pt-BR">PT</option>
          </select>
        </label>

        <a
          class="ota-nav-github"
          href="https://github.com/getcortexlabs/otto-sdk"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Otto SDK on GitHub"
        >
          <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
            <path
              d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.87c-2.78.6-3.37-1.18-3.37-1.18-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.64-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.99 1.03-2.69-.11-.26-.45-1.28.1-2.66 0 0 .84-.27 2.75 1.03A9.6 9.6 0 0 1 12 6.84c.85 0 1.71.11 2.51.34 1.91-1.3 2.75-1.03 2.75-1.03.55 1.38.21 2.4.1 2.66.64.7 1.03 1.6 1.03 2.69 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2Z"
            />
          </svg>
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
            <picture>
              <source :srcset="withBase('/logo.webp')" type="image/webp" />
              <img
                class="ota-brand-logo"
                :src="withBase('/logo.png')"
                alt=""
                width="28"
                height="28"
              />
            </picture>
            <strong>Otto Docs</strong>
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
          <a :href="withBase(`${prefix}/guide/`)">{{ pt ? 'Visão geral' : 'Overview' }}</a>
          <a :href="withBase(`${prefix}/guide/integration-guide`)">{{
            pt ? 'Guia de integração' : 'Integration guide'
          }}</a>
          <a :href="withBase(`${prefix}/guide/security`)">{{
            pt ? 'Modelo de segurança' : 'Security model'
          }}</a>
          <a :href="withBase(`${prefix}/guide/rollback`)">{{
            pt ? 'Rollback e dados locais' : 'Rollback & data limits'
          }}</a>
        </div>

        <div class="ota-footer-col">
          <h4>{{ pt ? 'FERRAMENTAS' : 'TOOLING' }}</h4>
          <a :href="withBase(`${prefix}/guide/fingerprinting`)">{{
            pt ? 'Fingerprint de runtime' : 'Runtime fingerprinting'
          }}</a>
          <a :href="withBase(`${prefix}/guide/cli`)">CLI (`otto`)</a>
          <a :href="withBase(`${prefix}/guide/fixture-server`)">{{
            pt ? 'Servidor de falhas' : 'Fixture server'
          }}</a>
          <a :href="withBase(`${prefix}/guide/support-matrix`)">{{
            pt ? 'Matriz de suporte' : 'Support matrix'
          }}</a>
        </div>
      </div>

      <div class="ota-footer-bottom">
        <span>© {{ new Date().getFullYear() }} Cortex Labs · MIT Open Source</span>
        <a :href="withBase(`${prefix}/guide/store-policy`)">{{
          pt ? 'Regras das lojas' : 'Store policies'
        }}</a>
        <a href="https://github.com/getcortexlabs/otto-sdk/issues/1">Roadmap (#1) ↗</a>
      </div>

      <OrbitSignature />
    </footer>
  </div>

  <DefaultTheme.Layout v-else>
    <template #nav-bar-content-after
      ><a class="otto-console-link" href="/dashboard" target="_self">Otto Console</a></template
    >
    <template #nav-bar-title-after><DevelopmentBadge /></template>
    <template #sidebar-nav-after><CatalogLegend /></template>
    <template #doc-before><DocsExperience :key="route.path" /></template>
    <template #layout-bottom><OrbitSignature /></template>
  </DefaultTheme.Layout>
</template>
