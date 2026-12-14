<script setup lang="ts">
import { useAdminTournaments } from '../../composables/useAdminTournaments'
import { adminTournamentPath, type AdminTournamentSection } from '../../utils/admin-tournaments'
import EmptyState from '../ui/EmptyState.vue'
import ErrorState from '../ui/ErrorState.vue'
import LoadingState from '../ui/LoadingState.vue'
import SectionHeader from '../ui/SectionHeader.vue'

const props = defineProps<{ section: AdminTournamentSection; title: string }>()
const router = useRouter()
const { tournaments, defaultTournamentId, loadError, load, saveState } = useAdminTournaments()

watch(defaultTournamentId, (id) => {
  if (id === null) return
  void router.replace({ path: adminTournamentPath(props.section, id), state: { tournamentDefault: 'initial' } })
})
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState">
    <div class="space-y-4">
      <SectionHeader :title="title" />
      <ErrorState v-if="loadError" :message="loadError" retryable @retry="load" />
      <LoadingState v-else-if="!tournaments || defaultTournamentId !== null" message="Abriendo el torneo predeterminado…" />
      <EmptyState v-else message="Todavía no hay torneos. Crea uno para empezar.">
        <NuxtLink to="/admin/torneos" class="inline-flex min-h-11 items-center font-semibold text-accent">Ir a Torneos</NuxtLink>
      </EmptyState>
    </div>
  </NuxtLayout>
</template>
