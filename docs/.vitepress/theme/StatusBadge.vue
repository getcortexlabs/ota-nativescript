<script setup lang="ts">
import type { NavStatus } from '../navigation-status';

defineProps<{
  status: NavStatus;
  label?: string;
}>();

const defaultLabels: Record<NavStatus, string> = {
  new: 'New',
  updated: 'Updated',
  beta: 'Beta',
  verified: 'Verified',
};
</script>

<template>
  <span class="ota-nav-status" :class="status" style="margin-left: 0">
    {{ label ?? defaultLabels[status] }}
  </span>
</template>
