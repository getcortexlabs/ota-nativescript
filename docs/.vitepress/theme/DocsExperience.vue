<script setup lang="ts">
import { computed, ref } from 'vue';
import { withBase, useData, useRoute } from 'vitepress';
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
    .slice(withBase('/').length - 1)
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
      { opacity: [0, 1], y: [26, 0] },
      { type: 'spring', stiffness: 260, damping: 24 },
    );
  }

  const lead = docPage.querySelector<HTMLElement>('.vp-doc h1 + p');
  if (lead) {
    motion.animate(
      lead,
      { opacity: [0, 1], y: [14, 0] },
      { duration: 520, ease: 'easeOut', delay: 90 },
    );
  }

  if (badgeEl.value) {
    motion.symbolEffect(badgeEl.value, 'bounce', { speed: 1.0 });
  }

  const headings = Array.from(docPage.querySelectorAll<HTMLElement>('.vp-doc h2'));
  let vpHandle: { dispose(): void } | undefined;
  if (headings.length > 0) {
    vpHandle = motion.viewportEnter(headings, {
      keyframes: { opacity: [0, 1], y: [20, 0] },
      transition: { duration: 480, ease: 'easeOut' },
      threshold: 0.1,
      once: true,
    });
  }

  const progressBar = root.value?.querySelector<HTMLElement>('.doc-reading-progress');
  let scrollHandle: { dispose(): void } | undefined;
  if (progressBar) {
    scrollHandle = motion.scrollLinked(
      document,
      progressBar,
      { scaleX: [0.001, 1] },
      { range: { element: docPage, start: 'start end', end: 'end end' } },
    );
  }

  return () => {
    vpHandle?.dispose();
    scrollHandle?.dispose();
  };
});
</script>

<template>
  <div ref="root" class="doc-experience" :data-jolt-ready="ready">
    <div class="doc-context">
      <div class="doc-crumbs">
        <a :href="withBase(`${prefix}/guide/`)">{{ pt ? 'MANUAL OTA' : 'THE OTA MANUAL' }}</a>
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
        <a class="doc-version-pill" :href="withBase(`${prefix}/guide/validation`)"
          >v{{ DOCS_VERSION }} ↗</a
        >
      </div>
    </div>
    <div class="doc-reading-track" aria-hidden="true">
      <div class="doc-reading-progress"></div>
    </div>
  </div>
</template>
