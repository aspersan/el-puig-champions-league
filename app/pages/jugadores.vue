<script setup lang="ts">
import EmptyState from '../components/ui/EmptyState.vue'
import SectionHeader from '../components/ui/SectionHeader.vue'

definePageMeta({ layout: 'public' })
useHead({ title: 'Jugadores · El Puig Champions League' })
</script>

<template>
  <div class="space-y-5">
    <SectionHeader title="Jugadores" />
    <EmptyState message="La sección de jugadores estará disponible próximamente." />
  </div>
</template>
