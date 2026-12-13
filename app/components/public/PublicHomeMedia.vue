<script setup lang="ts">
import { inicio } from '../../content/inicio'

const props = defineProps<{ enabled: boolean }>()
const wide = ref(false)
const reduced = ref(true)
const posterReady = ref(false)
const posterFailed = ref(false)
const videoReady = ref(false)
const videoFailed = ref(false)
const playing = ref(false)
const video = useTemplateRef<HTMLVideoElement>('video')
const showVideo = computed(() => props.enabled && wide.value && !reduced.value && !videoFailed.value)
const showFrame = computed(() => props.enabled && wide.value && (posterReady.value || (showVideo.value && videoReady.value)))

watch(showVideo, (show) => {
  if (!show) {
    videoReady.value = false
    playing.value = false
  }
})

let removeListeners: (() => void) | undefined

onMounted(() => {
  const width = matchMedia('(min-width: 768px)')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  function update() {
    wide.value = width.matches
    reduced.value = motion.matches
  }
  update()
  width.addEventListener('change', update)
  motion.addEventListener('change', update)
  removeListeners = () => {
    width.removeEventListener('change', update)
    motion.removeEventListener('change', update)
  }
})

onUnmounted(() => removeListeners?.())

async function togglePlayback() {
  if (!video.value) return
  if (playing.value) {
    video.value.pause()
  } else {
    try {
      await video.value.play()
    } catch {
      // The poster or first frame remains visible if playback is unavailable.
    }
  }
}
</script>

<template>
  <div
    v-if="enabled && wide"
    v-show="showFrame"
    class="home-media relative mx-auto aspect-[9/16] w-full max-w-[clamp(10rem,19vw,14.875rem)] overflow-hidden rounded-xl border border-accent/65 bg-surface"
  >
    <img
      v-if="!posterFailed"
      v-show="posterReady"
      :src="inicio.poster"
      alt=""
      class="absolute inset-0 size-full object-contain"
      @load="posterReady = true"
      @error="posterFailed = true; posterReady = false"
    >
    <video
      v-if="showVideo"
      v-show="videoReady"
      ref="video"
      :src="inicio.video"
      aria-hidden="true"
      class="absolute inset-0 size-full object-contain"
      muted loop autoplay playsinline preload="metadata"
      @loadeddata="videoReady = true"
      @playing="playing = true"
      @pause="playing = false"
      @error="videoFailed = true"
    />
    <button
      v-if="showVideo && videoReady"
      type="button"
      class="absolute bottom-3 left-3 inline-flex min-h-11 items-center gap-2 rounded-panel border border-accent/50 bg-bg/90 px-3 text-xs font-semibold text-fg hover:border-accent"
      @click="togglePlayback"
    >
      <span aria-hidden="true">{{ playing ? 'Ⅱ' : '▶' }}</span>
      {{ playing ? 'Pausar vídeo' : 'Reproducir vídeo' }}
    </button>
  </div>
</template>

<style scoped>
.home-media {
  box-shadow: 0 0 2.5rem color-mix(in srgb, var(--color-accent) 25%, transparent);
}
</style>
