<script setup lang="ts">
import AppButton from '../components/ui/AppButton.vue'
import AppIcon from '../components/ui/AppIcon.vue'
import AppLogo from '../components/ui/AppLogo.vue'
import type { AppIconName } from '../utils/app-icons'
import { useApi } from '../composables/useApi'
import type { SaveState } from '../utils/admin-live'

const props = defineProps<{
  tournamentSummary?: string
  saveState: SaveState
  beforeLogout?: () => boolean
}>()
const route = useRoute()
const links = [
  { to: '/admin/torneos', label: 'Torneos', icon: 'trophy' },
  { to: '/admin/equipos', label: 'Equipos', icon: 'shield' },
  { to: '/admin/grupos', label: 'Grupos', icon: 'layers' },
  { to: '/admin/calendario', label: 'Calendario', icon: 'calendar' },
  { to: '/admin/eliminatorias', label: 'Eliminatorias', icon: 'network' },
  { to: '/admin/directo', label: 'Control en directo', icon: 'radio' },
] satisfies { to: string; label: string; icon: AppIconName }[]

function isActive(path: string) {
  return route.path === path || route.path.startsWith(`${path}/`)
}
const saveLabels: Record<SaveState, string> = {
  saved: '● Guardado',
  saving: 'Guardando…',
  error: 'Error al guardar',
}
const saveColors: Record<SaveState, string> = {
  saved: 'text-success',
  saving: 'text-muted',
  error: 'text-danger',
}
const api = useApi()
const loggingOut = ref(false)
const logoutError = ref('')

async function logout() {
  if (loggingOut.value || props.saveState === 'saving') return
  if (props.beforeLogout?.() === false) return

  loggingOut.value = true
  logoutError.value = ''
  try {
    const result = await api('/api/admin/logout', { method: 'POST', retry: 0, timeout: 10000 })
    if (result.ok || result.status === 401) await navigateTo('/admin/login', { replace: true })
    else logoutError.value = 'No se pudo cerrar sesión. Inténtalo de nuevo.'
  } finally {
    loggingOut.value = false
  }
}
</script>

<template>
  <div class="min-h-dvh bg-bg font-sans text-fg md:grid md:grid-cols-[14.8125rem_minmax(0,1fr)]">
    <aside class="flex flex-col gap-6 border-b border-border bg-surface px-4 py-5 md:sticky md:top-0 md:h-dvh md:self-start md:overflow-y-auto md:border-r md:border-b-0 md:py-7">
      <div class="space-y-5">
        <AppLogo />
        <p class="text-xs font-semibold tracking-widest text-accent">ADMINISTRACIÓN</p>
        <nav aria-label="Administración">
          <ul class="space-y-1">
            <li v-for="link in links" :key="link.to">
              <NuxtLink
                :to="link.to"
                :class="{ 'bg-primary text-on-primary': isActive(link.to) }"
                class="flex items-center gap-2 rounded-panel px-3 py-3 text-sm font-semibold hover:bg-primary/85"
              >
                <AppIcon :name="link.icon" :size="18" />
                {{ link.label }}
              </NuxtLink>
            </li>
          </ul>
        </nav>
      </div>

      <footer class="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-4 md:block md:space-y-3">
        <p v-if="tournamentSummary" class="w-full text-xs font-semibold text-muted wrap-anywhere">{{ tournamentSummary }}</p>
        <NuxtLink
          to="/"
          class="action-surface flex min-h-11 items-center justify-center gap-2 rounded-panel border border-border bg-card px-3 py-2 text-sm font-semibold hover:border-accent"
        >Volver al torneo <AppIcon name="arrow-right" /></NuxtLink>
        <AppButton variant="ghost" icon="log-out" class="md:w-full" :disabled="loggingOut || saveState === 'saving'" @click="logout">
          {{ loggingOut ? 'Cerrando sesión…' : 'Cerrar sesión' }}
        </AppButton>
        <p v-if="logoutError" role="alert" class="text-sm text-danger">{{ logoutError }}</p>
      </footer>
    </aside>

    <div class="min-w-0">
      <header class="border-b border-border bg-surface">
        <div class="mx-auto flex max-w-shell flex-wrap items-center justify-between gap-3 px-gutter py-4 lg:px-8">
          <p class="text-xs font-semibold tracking-widest text-accent">PANEL DE ORGANIZACIÓN</p>
          <p role="status" class="text-sm font-semibold" :class="saveColors[saveState]">{{ saveLabels[saveState] }}</p>
        </div>
      </header>
      <main class="mx-auto max-w-shell px-gutter py-7 lg:px-8 lg:py-10">
        <slot />
      </main>
    </div>
  </div>
</template>
