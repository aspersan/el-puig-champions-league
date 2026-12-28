<script setup lang="ts">
import type { TvDisplayState } from '../../../server/validation/tv-display'
import { useApi } from '../../composables/useApi'
import AppButton from '../ui/AppButton.vue'

const props = defineProps<{
  tournamentId: number
  revision: number
  display: TvDisplayState
  championAvailable: boolean
}>()

type SavedDisplay = { display: TvDisplayState; revision: number }
const api = useApi()
const request = new AbortController()
const authorized = ref(false)
const awake = ref(false)
const saving = ref(false)
const failed = ref(false)
const saved = shallowRef<SavedDisplay>()
let idleTimer: ReturnType<typeof setTimeout> | undefined

const displayedControls = computed(() => saved.value && saved.value.revision > props.revision
  ? saved.value.display
  : props.display)

function wake(event: PointerEvent) {
  if (!authorized.value || event.pointerType !== 'mouse') return

  awake.value = true
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => { awake.value = false }, 3000)
}

function keepAwake() {
  clearTimeout(idleTimer)
  awake.value = true
}

function sleep() {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => { awake.value = false }, 3000)
}

async function save(change: Partial<TvDisplayState>) {
  if (!authorized.value || saving.value) return

  saving.value = true
  failed.value = false
  const result = await api<SavedDisplay>(`/api/admin/tournaments/${props.tournamentId}/display`, {
    method: 'PUT',
    body: { ...displayedControls.value, ...change },
    signal: request.signal,
    retry: 0,
    timeout: 10000,
  })
  if (request.signal.aborted) return

  saving.value = false
  if (result.ok) {
    saved.value = result.data
  } else if (result.status === 401 || result.status === 403) {
    authorized.value = false
  } else {
    failed.value = true
  }
}

onMounted(async () => {
  window.addEventListener('pointermove', wake, { passive: true })
  const result = await api<{ authenticated: boolean }>('/api/admin/session', {
    signal: request.signal,
    retry: 0,
    timeout: 10000,
  })
  if (!request.signal.aborted && result.ok) authorized.value = result.data.authenticated
})

onUnmounted(() => {
  request.abort()
  clearTimeout(idleTimer)
  window.removeEventListener('pointermove', wake)
})
</script>

<template>
  <aside
    v-if="authorized"
    aria-label="Controles de la pantalla en directo"
    class="mb-3 max-w-full shrink-0 self-end rounded-panel border border-border bg-surface p-2 focus-within:pointer-events-auto focus-within:opacity-100"
    :class="awake ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'"
    @mouseenter="keepAwake"
    @mouseleave="sleep"
  >
    <div class="flex flex-wrap items-center justify-end gap-3 [&_button]:size-12 [&_button>svg]:size-6 lg:[&_button]:size-13 lg:[&_button>svg]:size-7">
      <div role="group" aria-label="Modo de pantalla" class="flex flex-wrap gap-1">
        <AppButton
          icon-only icon="maximize" aria-label="Pantalla completa" title="Pantalla completa"
          :variant="displayedControls.mode === 'full' ? 'primary' : 'secondary'"
          :aria-pressed="displayedControls.mode === 'full'"
          :aria-disabled="saving || undefined"
          @click="save({ mode: 'full' })"
        />
        <AppButton
          icon-only icon="columns-2" aria-label="Pantalla dividida" title="Pantalla dividida"
          :variant="displayedControls.mode === 'split' ? 'primary' : 'secondary'"
          :aria-pressed="displayedControls.mode === 'split'"
          :aria-disabled="saving || undefined"
          @click="save({ mode: 'split' })"
        />
        <AppButton
          v-if="championAvailable || displayedControls.mode === 'champion'"
          icon-only icon="trophy" aria-label="Mostrar el campeón" title="Mostrar el campeón"
          :variant="displayedControls.mode === 'champion' ? 'primary' : 'secondary'"
          :aria-pressed="displayedControls.mode === 'champion'"
          :aria-disabled="saving || undefined"
          @click="save({ mode: 'champion' })"
        />
      </div>
      <div role="group" aria-label="Panel de pantalla" class="flex flex-wrap gap-1">
        <AppButton
          icon-only icon="list-ordered" aria-label="Clasificación" title="Clasificación"
          :variant="displayedControls.panel === 'standings' && displayedControls.mode !== 'champion' ? 'primary' : 'secondary'"
          :aria-pressed="displayedControls.panel === 'standings' && displayedControls.mode !== 'champion'"
          :aria-disabled="saving || undefined"
          @click="save({ panel: 'standings' })"
        />
        <AppButton
          icon-only icon="calendar-clock" aria-label="Próximos partidos" title="Próximos partidos"
          :variant="displayedControls.panel === 'upcoming' && displayedControls.mode !== 'champion' ? 'primary' : 'secondary'"
          :aria-pressed="displayedControls.panel === 'upcoming' && displayedControls.mode !== 'champion'"
          :aria-disabled="saving || undefined"
          @click="save({ panel: 'upcoming' })"
        />
      </div>
    </div>
    <p v-if="saving" role="status" class="mt-2 text-center text-xs text-muted">Guardando…</p>
    <p v-if="failed" role="alert" class="mt-2 text-center text-xs text-danger">No se han podido guardar los cambios.</p>
  </aside>
</template>
