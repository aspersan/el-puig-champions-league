<script setup lang="ts">
withDefaults(defineProps<{
  message?: string
  retryable?: boolean
}>(), { message: 'No se han podido cargar los datos.' })
const emit = defineEmits<{ retry: [] }>()
import AppButton from './AppButton.vue'
</script>

<template>
  <div class="rounded-panel border border-border bg-card p-5 text-sm">
    <p role="alert" class="text-danger">{{ message }}</p>
    <AppButton v-if="retryable" variant="secondary" class="mt-3" @click="emit('retry')">
      Reintentar
    </AppButton>
  </div>
</template>
