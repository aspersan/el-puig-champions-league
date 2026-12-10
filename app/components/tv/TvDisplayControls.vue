<script setup lang="ts">
import type { TvDisplayState } from '../../../server/validation/tv-display'
import { useApi } from '../../composables/useApi'
import AppButton from '../ui/AppButton.vue'

const props = defineProps<{ tournamentId: number; revision: number; display: TvDisplayState }>()
const emit = defineEmits<{ preview: [visible: boolean] }>()

type SavedDisplay = { display: TvDisplayState; revision: number }
const api = useApi()
const request = new AbortController()
const authorized = ref(false)
const awake = ref(false)
const pointerPreview = ref(false)
const focusPreview = ref(false)
const saving = ref(false)
const failed = ref(false)
const saved = shallowRef<SavedDisplay>()
let idleTimer: ReturnType<typeof setTimeout> | undefined

const displayedControls = computed(() => saved.value && saved.value.revision > props.revision
  ? saved.value.display
  : props.display)
const preview = computed(() => authorized.value && (pointerPreview.value || focusPreview.value))
watch(preview, visible => emit('preview', visible))

function wake(event: PointerEvent) {
  if (!authorized.value || event.pointerType !== 'mouse') return

  awake.value = true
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
  if (preview.value) emit('preview', false)
})
</script>

<template>
  <aside
    v-if="authorized"
    aria-label="Controles de la pantalla en directo"
    class="fixed inset-x-gutter bottom-gutter z-30 mx-auto w-fit max-w-[calc(100%-2rem)] rounded-panel border border-border bg-surface p-2 focus-within:pointer-events-auto focus-within:opacity-100"
    :class="awake || pointerPreview ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'"
  >
    <div class="flex flex-wrap items-center justify-center gap-2">
      <div role="group" aria-label="Modo de pantalla" class="flex flex-wrap gap-1">
        <AppButton
          :variant="displayedControls.mode === 'full' ? 'primary' : 'secondary'"
          :aria-pressed="displayedControls.mode === 'full'"
          :aria-disabled="saving || undefined"
          @click="save({ mode: 'full' })"
        >Completa</AppButton>
        <AppButton
          :variant="displayedControls.mode === 'split' ? 'primary' : 'secondary'"
          :aria-pressed="displayedControls.mode === 'split'"
          :aria-disabled="saving || undefined"
          @click="save({ mode: 'split' })"
        >Dividida</AppButton>
      </div>
      <div role="group" aria-label="Panel de pantalla" class="flex flex-wrap gap-1">
        <AppButton
          :variant="displayedControls.panel === 'standings' ? 'primary' : 'secondary'"
          :aria-pressed="displayedControls.panel === 'standings'"
          :aria-disabled="saving || undefined"
          @click="save({ panel: 'standings' })"
        >Clasificación</AppButton>
        <AppButton
          :variant="displayedControls.panel === 'upcoming' ? 'primary' : 'secondary'"
          :aria-pressed="displayedControls.panel === 'upcoming'"
          :aria-disabled="saving || undefined"
          @click="save({ panel: 'upcoming' })"
        >Próximos</AppButton>
      </div>
      <AppButton
        :variant="displayedControls.showNextMatchPopup ? 'primary' : 'secondary'"
        :aria-pressed="displayedControls.showNextMatchPopup"
        :aria-disabled="saving || undefined"
        @mouseenter="pointerPreview = true"
        @mouseleave="pointerPreview = false"
        @focus="focusPreview = true"
        @blur="focusPreview = false"
        @click="save({ showNextMatchPopup: !displayedControls.showNextMatchPopup })"
      >Siguiente partido</AppButton>
    </div>
    <p v-if="saving" role="status" class="mt-2 text-center text-xs text-muted">Guardando…</p>
    <p v-if="failed" role="alert" class="mt-2 text-center text-xs text-danger">No se han podido guardar los cambios.</p>
  </aside>
</template>
