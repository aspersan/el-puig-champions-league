<script setup lang="ts">
import AppButton from '../ui/AppButton.vue'
import AdminDialog from './AdminDialog.vue'

defineProps<{ name: string; busy: boolean; disabled: boolean; error: string }>()
const emit = defineEmits<{ cancel: []; confirm: [name: string]; edit: [] }>()
const confirmName = ref('')
const confirmId = useId()
watch(confirmName, () => emit('edit'))
</script>

<template>
  <AdminDialog title="Eliminar torneo" :busy="busy" @cancel="emit('cancel')">
    <form class="space-y-4" @submit.prevent="!disabled && confirmName.trim() && emit('confirm', confirmName)">
      <p>Se eliminarán esta edición, sus grupos, equipos, plantillas y todos sus partidos, incluidos los resultados. Esta acción no se puede deshacer.</p>
      <label :for="confirmId" class="block text-sm font-semibold wrap-anywhere">
        Escribe <strong>{{ name }}</strong> para confirmar.
      </label>
      <input
        :id="confirmId" v-model="confirmName" type="text" required :disabled="busy" autocomplete="off"
        :aria-invalid="!!error" :aria-describedby="error ? `${confirmId}-error` : undefined"
        class="min-h-11 w-full min-w-0 rounded-panel border border-border bg-bg px-3 py-2 aria-invalid:border-danger"
      >
      <p v-if="error" :id="`${confirmId}-error`" role="alert" class="text-sm text-danger">{{ error }}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <AppButton variant="secondary" icon="x" :disabled="busy" @click="emit('cancel')">Cancelar</AppButton>
        <AppButton type="submit" variant="danger" icon="trash" :disabled="disabled || !confirmName.trim()">
          {{ busy ? 'Eliminando…' : 'Eliminar torneo' }}
        </AppButton>
      </div>
    </form>
  </AdminDialog>
</template>
