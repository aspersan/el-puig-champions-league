<script setup lang="ts">
import PublicGroupCard from '../components/public/PublicGroupCard.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import ErrorState from '../components/ui/ErrorState.vue'
import LoadingState from '../components/ui/LoadingState.vue'
import SectionHeader from '../components/ui/SectionHeader.vue'
import { usePublicDirectory } from '../composables/usePublicDirectory'
import { groupFixtureCounts, groupStageSubtitle } from '../utils/public-tournament'

definePageMeta({ layout: false })
useHead({ title: 'Grupos · El Puig Champions League' })
const { tournament, data, related, loading, failed, retry } = usePublicDirectory('groups')
const subtitle = computed(() => groupStageSubtitle(data.value?.groups, tournament.value))
const fixtureCounts = computed(() => related.value && groupFixtureCounts(related.value.matches))
</script>

<template>
  <NuxtLayout name="public" :year="tournament?.year ?? undefined">
    <div class="space-y-6">
      <SectionHeader eyebrow="La competición" title="Fase de grupos" :subtitle="subtitle" />
      <LoadingState v-if="loading" message="Cargando los grupos…" />
      <ErrorState v-else-if="failed" message="No se han podido cargar los grupos." retryable @retry="retry" />
      <EmptyState v-else-if="!tournament" message="No hay ningún torneo publicado." />
      <EmptyState v-else-if="!data?.groups.length" message="Todavía no hay grupos publicados." />
      <div v-else class="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <PublicGroupCard
          v-for="group in data.groups"
          :key="group.id"
          :group="group"
          :fixture-count="fixtureCounts && (fixtureCounts.get(group.id) ?? 0)"
        />
      </div>
    </div>
  </NuxtLayout>
</template>
