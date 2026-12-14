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
  <div class="tv-layout flex h-dvh flex-col overflow-hidden border-t-[0.25rem] border-primary bg-linear-to-b from-bg to-surface font-sans text-fg">
    <header class="border-b border-border">
      <div class="mx-auto flex max-w-tv-shell flex-col items-start gap-x-4 gap-y-1 px-gutter py-2.5 md:flex-row md:items-center md:justify-between md:py-4 lg:px-gutter-wide">
        <AppLogo class="max-w-full lg:h-12" />
        <div v-if="title || date" class="flex min-w-0 flex-col text-left md:text-right">
          <h1 v-if="title" class="font-display text-xl leading-tight font-bold wrap-anywhere uppercase lg:text-2xl">{{ title }}</h1>
          <time v-if="date" :datetime="date" class="text-sm font-semibold text-muted uppercase lg:text-base">{{ dateLabel }}</time>
        </div>
      </div>
    </header>
    <main class="mx-auto flex min-h-0 w-full max-w-tv-shell flex-1 flex-col px-gutter pt-3 pb-4 max-[899px]:overflow-y-auto md:pt-4 md:pb-5 lg:px-gutter-wide">
      <slot />
    </main>
    <footer class="border-t border-border text-xs text-muted uppercase">
      <div class="mx-auto flex max-w-tv-shell flex-wrap justify-between gap-2 px-gutter py-3 lg:px-gutter-wide lg:text-sm">
        <span>Institut Puig Castellar</span>
        <span>Fútbol sala · Santa Coloma de Gramenet</span>
      </div>
    </footer>
  </div>
</template>
