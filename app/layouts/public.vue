<script setup lang="ts">
import AppLogo from '../components/ui/AppLogo.vue'

defineProps<{ year?: number; fullBleed?: boolean }>()

const links = [
  { to: '/', label: 'Inicio' },
  { to: '/equipos', label: 'Equipos' },
  { to: '/jugadores', label: 'Jugadores' },
  { to: '/grupos', label: 'Grupos' },
  { to: '/jornadas', label: 'Jornadas' },
  { to: '/clasificacion', label: 'Clasificación' },
  { to: '/directo', label: 'En directo' },
]

const menuOpen = ref(false)
const menuButton = ref<HTMLButtonElement>()
const route = useRoute()
const menuId = useId()

watch(() => route.fullPath, () => { menuOpen.value = false })

function dismissMenu() {
  if (!menuOpen.value) return

  menuOpen.value = false
  menuButton.value?.focus()
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-bg font-sans text-fg">
    <header class="relative z-10 border-b border-border bg-surface" @keydown.esc="dismissMenu">
      <div class="mx-auto flex min-h-20 max-w-shell items-center gap-4 px-gutter lg:px-gutter-wide">
        <button
          ref="menuButton"
          type="button"
          class="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-panel border border-border hover:bg-card"
          :aria-label="menuOpen ? 'Cerrar menú' : 'Abrir menú'"
          :aria-expanded="menuOpen"
          :aria-controls="menuId"
          @click="menuOpen = !menuOpen"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="size-5">
            <path v-if="menuOpen" d="m6 6 12 12M18 6 6 18" />
            <path v-else d="M3 6h18M3 12h18M3 18h18" />
          </svg>
        </button>
        <NuxtLink to="/" class="shrink-0 rounded-panel" @click="menuOpen = false">
          <AppLogo />
        </NuxtLink>
        <nav aria-label="Navegación principal" class="ml-auto hidden items-center gap-1 xl:flex">
          <NuxtLink
            v-for="link in links"
            :key="link.to"
            :to="link.to"
            :exact-active-class="link.to === '/directo' ? 'bg-card' : 'bg-primary text-on-primary'"
            class="rounded-panel px-3 py-2 text-sm font-semibold hover:bg-card"
            :class="{ 'text-success': link.to === '/directo' }"
          >
            {{ link.label }}
          </NuxtLink>
        </nav>
      </div>
      <nav
        v-show="menuOpen"
        :id="menuId"
        aria-label="Menú principal"
        class="absolute inset-x-0 top-full max-h-[calc(100dvh-5rem)] overflow-y-auto border-y border-border bg-surface"
      >
        <div class="mx-auto grid max-w-shell gap-1 px-gutter py-4 lg:px-gutter-wide">
          <NuxtLink
            v-for="link in links"
            :key="link.to"
            :to="link.to"
            :exact-active-class="link.to === '/directo' ? 'bg-card' : 'bg-primary text-on-primary'"
            class="flex min-h-11 items-center rounded-panel px-3 font-semibold hover:bg-card"
            :class="{ 'text-success': link.to === '/directo' }"
            @click="menuOpen = false"
          >
            {{ link.label }}
          </NuxtLink>
        </div>
      </nav>
    </header>

    <main class="w-full flex-1" :class="{ 'mx-auto max-w-shell px-gutter py-8 lg:px-gutter-wide lg:py-12': !fullBleed }">
      <slot />
    </main>

    <footer class="border-t border-border text-sm text-muted">
      <div class="mx-auto flex max-w-shell flex-col gap-2 px-gutter py-5 sm:flex-row sm:justify-between lg:px-gutter-wide">
        <span class="font-semibold uppercase">{{ year ? `El Puig Champions League ${year}` : 'El Puig Champions League' }}</span>
        <span>Institut Puig Castellar · Santa Coloma de Gramenet</span>
      </div>
    </footer>
  </div>
</template>
