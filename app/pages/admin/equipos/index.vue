<script setup lang="ts">
import AdminTournamentDefault from '../../../components/admin/AdminTournamentDefault.vue'

definePageMeta({ layout: false })
useHead({ title: 'Equipos · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })
</script>

<template>
  <AdminTournamentDefault section="equipos" title="Equipos" />
</template>
