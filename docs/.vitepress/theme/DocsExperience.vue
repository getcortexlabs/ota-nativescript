<script setup lang="ts">
import { computed, ref } from 'vue';
import { useData, useRoute } from 'vitepress';
import { DOCS_VERSION, getStatusInfo } from '../navigation-status';
import { findGroupForSlug } from '../sidebar';
import { useMotion } from './useMotion';

const root = ref<HTMLElement>();
const badgeEl = ref<HTMLElement>();
const { lang } = useData();
const route = useRoute();

const pt = computed(() => lang.value === 'pt-BR');
const prefix = computed<'' | '/pt-BR'>(() => (pt.value ? '/pt-BR' : ''));
const slug = computed(() =>
  route.path
    .replace(/^\/pt-BR/, '')
    .replace(/^\/guide\/?/, '')
    .replace(/\.html$/, '')
    .replace(/\/$/, ''),
);
const groupTitle = computed(() => findGroupForSlug(slug.value, pt.value));
const statusInfo = computed(() => getStatusInfo(slug.value, prefix.value));

const { ready } = useMotion((motion) => {
  const docPage = root.value?.closest('.VPDoc') as HTMLElement | null;
  if (!docPage) return;

  const title = docPage.querySelector<HTMLElement>('.vp-doc h1');
  if (title) {
    motion.animate(
      title,
      { opacity: [0, 1], y: [16, 0] },
      { type: 'spring', stiffness: 320, damping: 28 },
    );
  }

  const lead = docPage.querySelector<HTMLElement>('.vp-doc h1 + p');
  if (lead) {
    motion.animate(
      lead,
      { opacity: [0, 1], y: [10, 0] },
      { duration: 420, ease: 'easeOut', delay: 75 },
    );
  }

  if (badgeEl.value) {
    motion.symbolEffect(badgeEl.value, 'bounce', { speed: 1.1 });
  }

  const progressBar = root.value?.querySelector<HTMLElement>('.doc-reading-progress');
  if (progressBar) {
    motion.scrollLinked(
      document,
      progressBar,
      { scaleX: [0.001, 1] },
      { range: { element: docPage, start: 'start end', end: 'end end' } },
    );
  }
});
</script>

<template>
  <div ref="root" class="doc-experience" :data-jolt-doc-ready="ready">
    <div class="doc-context">
      <div class="doc-crumbs">
        <a :href="`${prefix}/guide/`">{{ pt ? 'MANUAL OTA' : 'THE OTA MANUAL' }}</a>
        <template v-if="groupTitle">
          <span aria-hidden="true">/</span>
          <span>{{ groupTitle }}</span>
        </template>
      </div>
      <div class="doc-meta-right">
        <span
          v-if="statusInfo"
          ref="badgeEl"
          class="ota-nav-status"
          :class="statusInfo.status"
          :title="statusInfo.description"
          style="margin-left: 0"
        >
          {{ statusInfo.label }}
        </span>
        <a class="doc-version-pill" :href="`${prefix}/guide/validation`">v{{ DOCS_VERSION }} ↗</a>
      </div>
    </div>
    <div class="doc-reading-track" aria-hidden="true">
      <div class="doc-reading-progress"></div>
    </div>
  </div>
</template>
