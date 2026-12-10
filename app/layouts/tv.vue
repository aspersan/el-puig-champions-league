<script setup lang="ts">
import AppLogo from '../components/ui/AppLogo.vue'

const props = defineProps<{ date?: string; title?: string }>()

const dateFormatter = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

const dateLabel = computed(() => {
  if (!props.date) return ''

  return dateFormatter.formatToParts(new Date(props.date))
    .filter(({ type }) => type !== 'literal')
    .map(({ value }) => value)
    .join(' ')
})
</script>

<template>
  <div class="flex min-h-screen flex-col border-t-4 border-primary bg-linear-to-b from-bg to-surface font-sans text-fg">
    <header class="border-b border-border">
      <div class="mx-auto flex max-w-shell flex-wrap items-center justify-between gap-x-4 gap-y-2 px-gutter py-4 lg:px-gutter-wide">
        <AppLogo class="max-w-full" />
        <div v-if="title || date" class="min-w-0 text-right">
          <h1 v-if="title" class="font-display text-xl leading-tight font-bold wrap-anywhere uppercase">{{ title }}</h1>
          <time v-if="date" :datetime="date" class="text-sm font-semibold text-muted uppercase">{{ dateLabel }}</time>
        </div>
      </div>
    </header>
    <main class="mx-auto w-full max-w-shell flex-1 px-gutter py-8 lg:px-gutter-wide lg:py-12">
      <slot />
    </main>
    <footer class="border-t border-border text-xs text-muted uppercase">
      <div class="mx-auto flex max-w-shell flex-wrap justify-between gap-2 px-gutter py-4 lg:px-gutter-wide">
        <span>Institut Puig Castellar</span>
        <span>Fútbol sala · Santa Coloma de Gramenet</span>
      </div>
    </footer>
  </div>
</template>
