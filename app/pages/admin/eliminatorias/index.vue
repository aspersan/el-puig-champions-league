<script setup lang="ts">
import AdminTournamentDefault from '../../../components/admin/AdminTournamentDefault.vue'

definePageMeta({ layout: false })
useHead({ title: 'Eliminatorias · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })
</script>

<template>
  <AdminTournamentDefault section="eliminatorias" title="Eliminatorias" />
</template>
