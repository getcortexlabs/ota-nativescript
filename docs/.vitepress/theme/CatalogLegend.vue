<script setup lang="ts">
import { computed } from 'vue';
import { useData } from 'vitepress';
import { DOCS_VERSION } from '../navigation-status';

const { lang } = useData();
const pt = computed(() => lang.value === 'pt-BR');
</script>

<template>
  <div class="catalog-legend">
    <p class="catalog-legend-copy">
      {{
        pt
          ? `Edição v${DOCS_VERSION} — validada nos 8 cenários em iOS 26.2 e Android 16 físico (R8). As tags marcam o status de cada guia:`
          : `Edition v${DOCS_VERSION} — proven across all 8 release scenarios on iOS 26.2 and physical Android 16 (R8). Tags mark capability status:`
      }}
    </p>
    <div class="catalog-legend-pills">
      <span class="ota-nav-status verified">{{ pt ? 'Validado' : 'Verified' }}</span>
      <span class="ota-nav-status new">{{ pt ? 'Novo' : 'New' }}</span>
      <span class="ota-nav-status updated">{{ pt ? 'Atualizado' : 'Updated' }}</span>
      <span class="ota-nav-status beta">Beta</span>
    </div>
  </div>
</template>

<style scoped>
.catalog-legend {
  margin: 18px 0 8px;
  padding-top: 16px;
  border-top: 1px solid var(--vp-c-divider);
}

.catalog-legend-copy {
  margin: 0 0 10px;
  color: var(--vp-c-text-2);
  font-size: 11.5px;
  line-height: 1.6;
}

.catalog-legend-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.catalog-legend-pills .ota-nav-status {
  margin-left: 0;
}
</style>
