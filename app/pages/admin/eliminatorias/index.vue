<script setup lang="ts">
import AdminTournamentPicker from '../../../components/admin/AdminTournamentPicker.vue'
import AppButton from '../../../components/ui/AppButton.vue'
import SectionHeader from '../../../components/ui/SectionHeader.vue'
import { useAdminTeams } from '../../../composables/useAdminTeams'

definePageMeta({ layout: false })
useHead({ title: 'Eliminatorias · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const { tournaments, loading, loadError, load, saveState } = useAdminTeams()
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState">
    <div class="space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <SectionHeader title="Eliminatorias" subtitle="Selecciona el torneo que quieres gestionar." />
        <AppButton v-if="tournaments" variant="secondary" :disabled="loading" @click="load">
          {{ loading ? 'Actualizando…' : 'Actualizar' }}
        </AppButton>
      </div>
      <AdminTournamentPicker
        :tournaments="tournaments" :loading="loading" :error="loadError" action="Ver eliminatorias"
        @retry="load" @select="id => navigateTo(`/admin/eliminatorias/${id}`)"
      />
    </div>
  </NuxtLayout>
</template>
