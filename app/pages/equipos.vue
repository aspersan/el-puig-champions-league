<script setup lang="ts">
import EmptyState from '../components/ui/EmptyState.vue'
import SectionHeader from '../components/ui/SectionHeader.vue'

definePageMeta({ layout: 'public' })
useHead({ title: 'Equipos · El Puig Champions League' })
</script>

<template>
  <div class="space-y-5">
    <SectionHeader title="Equipos" />
    <EmptyState message="La sección de equipos estará disponible próximamente." />
  </div>
</template>
