<script setup lang="ts">
import type { CrestAction } from '../../utils/admin-team-crest'
import { hasUploadedCrest } from '../../utils/admin-team-crest'
import AppButton from '../ui/AppButton.vue'
import TeamBadge from '../ui/TeamBadge.vue'

const props = defineProps<{
  name: string
  badgePath?: string | null
  shirtColor?: string | null
  busy?: CrestAction
  disabled?: boolean
  error?: string
  notice?: string
}>()
const emit = defineEmits<{
  upload: [file: File]
  remove: []
}>()
const inputId = useId()
const input = useTemplateRef<HTMLInputElement>('input')
const dragActive = ref(false)
const uploaded = computed(() => hasUploadedCrest(props.badgePath))
const uploadLabel = computed(() => uploaded.value ? 'Cambiar escudo' : 'Subir escudo')
const locked = computed(() => !!props.disabled || props.busy !== undefined)

function openPicker() {
  if (locked.value) return
  input.value?.click()
}

function chooseFile(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  const file = target.files?.[0]
  target.value = ''
  if (!file || locked.value) return
  emit('upload', file)
}

function hasFiles(event: DragEvent) {
  return event.dataTransfer?.types.includes('Files') ?? false
}

function onDragEnter(event: DragEvent) {
  if (!hasFiles(event)) return
  event.preventDefault()
  if (!locked.value) dragActive.value = true
}

function onDragOver(event: DragEvent) {
  if (!hasFiles(event)) return
  event.preventDefault()
  if (locked.value) {
    dragActive.value = false
    return
  }
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  dragActive.value = true
}

function onDragLeave(event: DragEvent) {
  if (!dragActive.value) return
  const zone = event.currentTarget
  if (zone instanceof HTMLElement) {
    if (event.relatedTarget instanceof Node && zone.contains(event.relatedTarget)) return
    // Some dragleave events omit relatedTarget even when crossing descendants.
    if (event.relatedTarget === null && zone.contains(document.elementFromPoint(event.clientX, event.clientY))) return
  }
  dragActive.value = false
}

function onDrop(event: DragEvent) {
  dragActive.value = false
  if (!hasFiles(event)) return
  event.preventDefault()
  if (locked.value) return
  const file = event.dataTransfer?.files?.[0]
  if (file) emit('upload', file)
}
</script>

<template>
  <section
    :aria-labelledby="`${inputId}-title`"
    :aria-busy="!!busy"
    class="space-y-2.5 rounded-panel border bg-surface p-3 sm:p-4"
    :class="dragActive ? 'border-accent ring-2 ring-accent' : 'border-border'"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <h2 :id="`${inputId}-title`" class="font-display text-xl font-bold">Escudo</h2>
    <div class="flex flex-wrap items-center gap-3">
      <TeamBadge :name="name" :src="badgePath" :shirt-color="shirtColor" decorative />
      <div class="min-w-0 flex-1 space-y-1">
        <p class="text-sm font-semibold">{{ uploaded ? 'Escudo propio' : 'Sin escudo propio' }}</p>
        <p v-if="busy" role="status" class="text-sm text-muted">
          {{ busy === 'upload' ? 'Subiendo escudo…' : 'Quitando escudo…' }}
        </p>
        <p v-else-if="notice" role="status" class="text-sm text-success">{{ notice }}</p>
        <p v-if="error" role="alert" class="text-sm text-danger">{{ error }}</p>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <AppButton
          variant="secondary"
          icon="upload"
          icon-only
          :disabled="locked"
          :title="uploadLabel"
          :aria-label="uploadLabel"
          @click="openPicker"
        />
        <AppButton
          v-if="uploaded"
          variant="danger"
          icon="trash"
          icon-only
          :disabled="locked"
          title="Quitar escudo"
          aria-label="Quitar escudo"
          @click="emit('remove')"
        />
      </div>
      <input
        ref="input"
        type="file"
        class="sr-only"
        tabindex="-1"
        aria-hidden="true"
        accept="image/png,image/jpeg,image/webp"
        :disabled="locked"
        @change="chooseFile"
      >
    </div>
  </section>
</template>
