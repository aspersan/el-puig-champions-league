<script setup lang="ts">
import {
  adminTournamentPath, recoveredTournamentId, type AdminTournamentSection,
} from '../../utils/admin-tournaments'
import { useAdminTournaments } from '../../composables/useAdminTournaments'
import AppButton from '../ui/AppButton.vue'
import AdminDialog from './AdminDialog.vue'
import AdminTournamentCard from './AdminTournamentCard.vue'
import AdminTournamentGrid from './AdminTournamentGrid.vue'

const props = defineProps<{
  section: AdminTournamentSection
  tournamentId: string
  name?: string
  unavailable: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{ sessionExpired: [] }>()
const router = useRouter()
const defaultNavigation = router.options.history.state.tournamentDefault
const { tournaments, defaultTournamentId, publicCurrentId, loading, loadError, load } = useAdminTournaments(undefined, {
  immediate: false,
  onSessionExpired: () => emit('sessionExpired'),
})
const open = ref(false)
const replacementId = computed(() => recoveredTournamentId(defaultTournamentId.value, props.tournamentId))
let checkedDefault = defaultNavigation === 'recovered'

watch(() => props.unavailable, async (unavailable) => {
  if (!unavailable || checkedDefault) return
  checkedDefault = true
  await load()
  if (defaultNavigation === 'initial' && replacementId.value !== null) {
    await router.replace({
      path: adminTournamentPath(props.section, replacementId.value),
      state: { tournamentDefault: 'recovered' },
    })
  }
}, { immediate: true })

function showPicker() {
  open.value = true
  void load()
}

function cardDestination(id: number) {
  return String(id) === props.tournamentId && !props.unavailable
    ? undefined
    : adminTournamentPath(props.section, id)
}
</script>

<template>
  <div class="space-y-2">
    <p v-if="unavailable" role="alert" class="text-sm text-danger">
      El torneo solicitado ya no está disponible.
    </p>
    <p v-else-if="defaultNavigation === 'recovered' && name" role="status" class="text-sm text-muted">
      El torneo anterior ya no está disponible. Se ha abierto el nuevo torneo predeterminado.
    </p>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
      <p v-if="name && !unavailable" class="min-w-0 wrap-anywhere">
        Torneo: <strong class="text-fg">{{ name }}</strong>
      </p>
      <NuxtLink
        v-if="unavailable && !loadError && replacementId !== null"
        :to="adminTournamentPath(section, replacementId)"
        class="inline-flex min-h-11 items-center font-semibold text-accent hover:underline"
      >Abrir el torneo predeterminado</NuxtLink>
      <AppButton
        v-if="name || unavailable" variant="secondary" icon="chevron-down" :disabled="disabled"
        aria-label="Cambiar torneo" aria-haspopup="dialog" @click="showPicker"
      >Cambiar</AppButton>
    </div>
  </div>

  <AdminDialog v-if="open" title="Cambiar torneo" wide @cancel="open = false">
    <div class="space-y-4">
      <p class="text-sm text-muted">Elige la edición que quieres consultar. El torneo activo no cambia.</p>
      <AdminTournamentGrid
        :tournaments="loading ? undefined : tournaments" :error="loadError"
        empty-message="Todavía no hay torneos disponibles." @retry="load"
      >
        <template #default="{ edition }">
          <AdminTournamentCard
            :edition="edition" :default-tournament-id="defaultTournamentId" :public-current-id="publicCurrentId"
            :to="loadError ? undefined : cardDestination(edition.id)"
            :viewing="String(edition.id) === tournamentId && !unavailable"
          />
        </template>
      </AdminTournamentGrid>
      <div class="sticky -bottom-5 -mx-5 flex justify-end border-t border-border bg-surface px-5 py-3 sm:-bottom-7 sm:-mx-7 sm:px-7">
        <AppButton variant="secondary" icon="x" @click="open = false">Cerrar</AppButton>
      </div>
    </div>
  </AdminDialog>
</template>
