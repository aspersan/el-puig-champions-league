<script setup lang="ts">
import AdminTournamentDefault from '../../../components/admin/AdminTournamentDefault.vue'

definePageMeta({ layout: false })
useHead({ title: 'Grupos · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })
</script>

<template>
  <AdminTournamentDefault section="grupos" title="Grupos" />
</template>
