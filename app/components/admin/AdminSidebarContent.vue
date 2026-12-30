<script setup lang="ts">
import AppButton from '../ui/AppButton.vue'
import AppIcon from '../ui/AppIcon.vue'
import AppLogo from '../ui/AppLogo.vue'
import type { AppIconName } from '../../utils/app-icons'
import type { SaveState } from '../../utils/admin-live'

defineProps<{
  tournamentSummary?: string
  saveState: SaveState
  loggingOut: boolean
  logoutError: string
}>()
const emit = defineEmits<{ logout: []; navigate: [] }>()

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
</script>

<template>
  <div class="flex flex-1 flex-col gap-6">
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
              @click="emit('navigate')"
            >
              <AppIcon :name="link.icon" :size="18" />
              {{ link.label }}
            </NuxtLink>
          </li>
        </ul>
      </nav>
    </div>

    <footer class="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-4 xl:block xl:space-y-3">
      <p v-if="tournamentSummary" class="w-full text-xs font-semibold text-muted wrap-anywhere">{{ tournamentSummary }}</p>
      <NuxtLink
        to="/"
        class="action-surface flex min-h-11 items-center justify-center gap-2 rounded-panel border border-border bg-card px-3 py-2 text-sm font-semibold hover:border-accent"
        @click="emit('navigate')"
      >Volver al torneo <AppIcon name="arrow-right" /></NuxtLink>
      <AppButton variant="ghost" icon="log-out" class="xl:w-full" :disabled="loggingOut || saveState === 'saving'" @click="emit('logout')">
        {{ loggingOut ? 'Cerrando sesión…' : 'Cerrar sesión' }}
      </AppButton>
      <p v-if="logoutError" role="alert" class="text-sm text-danger">{{ logoutError }}</p>
    </footer>
  </div>
</template>
