<script setup lang="ts">
import AdminTournamentPicker from '../../../components/admin/AdminTournamentPicker.vue'
import SectionHeader from '../../../components/ui/SectionHeader.vue'
import { useAdminTeams } from '../../../composables/useAdminTeams'

definePageMeta({ layout: false })
useHead({ title: 'Calendario · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const { tournaments, loading, loadError, load, saveState } = useAdminTeams()
</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState">
    <div class="space-y-5">
      <SectionHeader title="Calendario" subtitle="Selecciona el torneo que quieres gestionar." />
      <AdminTournamentPicker
        :tournaments="tournaments" :loading="loading" :error="loadError" action="Ver calendario"
        @retry="load" @select="id => navigateTo(`/admin/calendario/${id}`)"
      />
    </div>
  </NuxtLayout>
</template>
