<script setup lang="ts">
import EmptyState from '../components/ui/EmptyState.vue'
import SectionHeader from '../components/ui/SectionHeader.vue'

definePageMeta({ layout: 'public' })
useHead({ title: 'Grupos · El Puig Champions League' })
</script>

<template>
  <div class="space-y-5">
    <SectionHeader title="Grupos" />
    <EmptyState message="La sección de grupos estará disponible próximamente." />
  </div>
</template>
