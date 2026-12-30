<script setup lang="ts">
import AdminSidebarContent from '../components/admin/AdminSidebarContent.vue'
import AppIcon from '../components/ui/AppIcon.vue'
import { useApi } from '../composables/useApi'
import type { SaveState } from '../utils/admin-live'

const props = defineProps<{
  tournamentSummary?: string
  saveState: SaveState
  beforeLogout?: () => boolean
}>()
const route = useRoute()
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
const menuOpen = ref(false)
const menuButton = ref<HTMLButtonElement>()
const menuId = useId()

watch(() => route.fullPath, () => { menuOpen.value = false })

function dismissMenu() {
  if (!menuOpen.value) return

  menuOpen.value = false
  menuButton.value?.focus()
}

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
  <div class="min-h-dvh bg-bg font-sans text-fg xl:grid xl:grid-cols-[14.8125rem_minmax(0,1fr)]">
    <aside class="hidden border-border bg-surface px-4 py-7 xl:sticky xl:top-0 xl:flex xl:h-dvh xl:flex-col xl:self-start xl:overflow-y-auto xl:border-r">
      <AdminSidebarContent
        :tournament-summary="tournamentSummary"
        :save-state="saveState"
        :logging-out="loggingOut"
        :logout-error="logoutError"
        @logout="logout"
        @navigate="menuOpen = false"
      />
    </aside>

    <div class="min-w-0">
      <header class="relative z-30 border-b border-border bg-surface" @keydown.esc="dismissMenu">
        <div class="mx-auto flex max-w-shell flex-wrap items-center justify-between gap-3 px-gutter py-4 lg:px-8">
          <p class="text-xs font-semibold tracking-widest text-accent">PANEL DE ORGANIZACIÓN</p>
          <div class="flex items-center gap-3">
            <p role="status" class="text-sm font-semibold" :class="saveColors[saveState]">{{ saveLabels[saveState] }}</p>
            <button
              ref="menuButton"
              type="button"
              class="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-panel border border-border hover:bg-card xl:hidden"
              :aria-label="menuOpen ? 'Cerrar menú' : 'Abrir menú'"
              :title="menuOpen ? 'Cerrar menú' : 'Abrir menú'"
              :aria-expanded="menuOpen"
              :aria-controls="menuId"
              @click="menuOpen = !menuOpen"
            >
              <AppIcon :name="menuOpen ? 'x' : 'menu'" :size="20" />
            </button>
          </div>
        </div>
        <div
          v-show="menuOpen"
          :id="menuId"
          class="absolute inset-x-0 top-full max-h-[calc(100dvh-5rem)] overflow-y-auto border-y border-border bg-surface px-4 py-5 xl:hidden"
        >
          <AdminSidebarContent
            :tournament-summary="tournamentSummary"
            :save-state="saveState"
            :logging-out="loggingOut"
            :logout-error="logoutError"
            @logout="logout"
            @navigate="menuOpen = false"
          />
        </div>
      </header>
      <main class="mx-auto max-w-shell px-gutter py-7 lg:px-8 lg:py-10">
        <slot />
      </main>
    </div>
  </div>
</template>
