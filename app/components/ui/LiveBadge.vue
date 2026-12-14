<script setup lang="ts">
defineProps<{ pulse?: boolean }>()
</script>

<template>
  <span class="inline-flex items-center gap-2 rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-success uppercase">
    <span class="size-2 rounded-full bg-success" :class="{ 'live-pulse': pulse }" aria-hidden="true" />
    <slot>En directo</slot>
  </span>
</template>
