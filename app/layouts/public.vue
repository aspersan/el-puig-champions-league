<script setup lang="ts">
import AppIcon from '../components/ui/AppIcon.vue'
import AppLogo from '../components/ui/AppLogo.vue'
import { usePublicTournament } from '../composables/usePublicTournament'
import type { AppIconName } from '../utils/app-icons'
import { publicTournamentLink } from '../utils/public-tournament-selection'

defineProps<{ year?: number; fullBleed?: boolean; stickyHeader?: boolean }>()

const links = [
  { to: '/', label: 'Inicio', icon: 'house' },
  { to: '/equipos', label: 'Equipos', icon: 'shield' },
  { to: '/jugadores', label: 'Jugadores', icon: 'users' },
  { to: '/grupos', label: 'Grupos', icon: 'layers' },
  { to: '/jornadas', label: 'Jornadas', icon: 'calendar' },
  { to: '/clasificacion', label: 'Clasificación', icon: 'list-ordered' },
  { to: '/directo', label: 'En directo', icon: 'radio' },
] satisfies { to: string; label: string; icon: AppIconName }[]

const { usePublicTournamentQuery } = usePublicTournament()
const selectionQuery = usePublicTournamentQuery()
const menuLinks = computed(() => links.map(link => ({
  ...link,
  path: link.to,
  to: publicTournamentLink(link.to, selectionQuery.value),
})))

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
    <!-- The header must stay above in-page positioned/sticky content (e.g. standings sticky columns, z-10). -->
    <header class="z-30 border-b border-border bg-surface" :class="stickyHeader ? 'sticky top-0' : 'relative'" @keydown.esc="dismissMenu">
      <div class="mx-auto flex min-h-20 max-w-shell items-center gap-4 px-gutter lg:px-gutter-wide">
        <NuxtLink to="/" class="shrink-0 rounded-panel" @click="menuOpen = false">
          <AppLogo />
        </NuxtLink>
        <nav aria-label="Navegación principal" class="ml-auto hidden items-center gap-1 xl:flex">
          <NuxtLink
            v-for="link in menuLinks"
            :key="link.path"
            :to="link.to"
            exact-active-class="nav-current"
            class="nav-link flex min-h-11 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold whitespace-nowrap"
            :class="{ 'text-success': link.path === '/directo' }"
          >
            <AppIcon :name="link.icon" :size="16" /> {{ link.label }}
          </NuxtLink>
        </nav>
        <button
          ref="menuButton"
          type="button"
          class="ml-auto flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-panel border border-border hover:bg-card xl:hidden"
          :aria-label="menuOpen ? 'Cerrar menú' : 'Abrir menú'"
          :title="menuOpen ? 'Cerrar menú' : 'Abrir menú'"
          :aria-expanded="menuOpen"
          :aria-controls="menuId"
          @click="menuOpen = !menuOpen"
        >
          <AppIcon :name="menuOpen ? 'x' : 'menu'" :size="20" />
        </button>
      </div>
      <nav
        v-show="menuOpen"
        :id="menuId"
        aria-label="Menú principal"
        class="absolute inset-x-0 top-full max-h-[calc(100dvh-5rem)] overflow-y-auto border-y border-border bg-surface xl:hidden"
      >
        <div class="mx-auto grid max-w-shell gap-1 px-gutter py-4 lg:px-gutter-wide">
          <NuxtLink
            v-for="link in menuLinks"
            :key="link.path"
            :to="link.to"
            exact-active-class="nav-current"
            class="nav-link flex min-h-11 items-center gap-2 border-l-2 px-3 font-semibold"
            :class="{ 'text-success': link.path === '/directo' }"
            @click="menuOpen = false"
          >
            <AppIcon :name="link.icon" :size="18" /> {{ link.label }}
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

<style scoped>
.nav-link {
  border-color: transparent;
}
.nav-link:not(.nav-current):hover {
  background-color: var(--color-card);
}
.nav-current {
  border-color: var(--color-institute-accent);
}
</style>
