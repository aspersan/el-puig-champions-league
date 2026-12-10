<script setup lang="ts">
import AppLogo from '../components/ui/AppLogo.vue'
</script>

<template>
  <div class="min-h-screen bg-bg font-sans text-fg">
    <header class="border-b border-border bg-surface">
      <div class="mx-auto flex max-w-shell flex-wrap items-center justify-between gap-4 px-gutter py-4 lg:px-gutter-wide">
        <AppLogo />
        <span class="text-sm font-semibold text-accent uppercase">Administración</span>
      </div>
    </header>
    <main class="mx-auto max-w-shell px-gutter py-8 lg:px-gutter-wide lg:py-12">
      <slot />
    </main>
  </div>
</template>
