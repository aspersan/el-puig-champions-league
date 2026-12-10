<script setup lang="ts">
defineProps<{ title: string }>()
const emit = defineEmits<{ cancel: [] }>()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const titleId = useId()

onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <dialog
    ref="dialog"
    :aria-labelledby="titleId"
    class="m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-panel border border-border bg-surface p-5 text-fg shadow-xl backdrop:bg-bg/80 sm:p-7"
    @cancel.prevent="emit('cancel')"
  >
    <h2 :id="titleId" tabindex="-1" autofocus class="mb-4 font-display text-4xl font-bold uppercase">{{ title }}</h2>
    <slot />
  </dialog>
</template>
