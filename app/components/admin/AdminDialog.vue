<script setup lang="ts">
const props = withDefaults(defineProps<{ title: string; busy?: boolean; wide?: boolean }>(), { busy: false })
const emit = defineEmits<{ cancel: [] }>()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const titleId = useId()
let opener: HTMLElement | null = null

function requestCancel() {
  if (!props.busy) emit('cancel')
}

function onBackdrop(event: MouseEvent) {
  if (event.target === event.currentTarget) requestCancel()
}

function onCancel(event: Event) {
  event.preventDefault()
  requestCancel()
}

onMounted(() => {
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  dialog.value?.showModal()
})
onBeforeUnmount(() => {
  dialog.value?.close()
  if (opener?.isConnected) opener.focus()
  opener = null
})
</script>

<template>
  <dialog
    ref="dialog"
    :aria-labelledby="titleId"
    class="m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] overflow-y-auto rounded-panel border border-border bg-surface p-5 text-fg shadow-xl backdrop:bg-bg/80 sm:p-7"
    :class="wide ? 'max-w-6xl' : 'max-w-2xl'"
    @click="onBackdrop"
    @cancel="onCancel"
  >
    <h2 :id="titleId" tabindex="-1" autofocus class="mb-4 font-display text-4xl font-bold uppercase">{{ title }}</h2>
    <slot />
  </dialog>
</template>
