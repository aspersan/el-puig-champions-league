<script setup lang="ts">
import { inicio } from '../../content/inicio'
import AppButton from '../ui/AppButton.vue'
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{ enabled: boolean }>()
const wide = ref(false)
const reduced = ref(true)
const posterReady = ref(false)
const posterFailed = ref(false)
const videoReady = ref(false)
const videoFailed = ref(false)
const playing = ref(false)
const silent = ref(true)
const feedback = ref<'play' | 'pause'>()
const video = useTemplateRef<HTMLVideoElement>('video')
const showVideo = computed(() => props.enabled && wide.value && !reduced.value && !videoFailed.value)
const showFrame = computed(() => props.enabled && wide.value && (posterReady.value || (showVideo.value && videoReady.value)))
const playbackLabel = computed(() => playing.value ? 'Pausar vídeo' : 'Reproducir vídeo')
const volumeLabel = computed(() => silent.value ? 'Activar sonido' : 'Silenciar vídeo')
let feedbackTimer: ReturnType<typeof setTimeout> | undefined
let mediaInteracted = false

watch(showVideo, (show) => {
  if (!show) {
    videoReady.value = false
    playing.value = false
    silent.value = true
    clearTimeout(feedbackTimer)
    feedback.value = undefined
  }
})

function syncVolume() {
  const player = video.value
  silent.value = !player || player.muted || player.volume === 0
}

watch(video, async (player) => {
  if (!player) return
  mediaInteracted = false
  player.muted = !navigator.userActivation?.hasBeenActive
  syncVolume()
  try {
    await player.play()
  } catch {
    if (video.value !== player || mediaInteracted || player.muted) return
    player.muted = true
    syncVolume()
    // Keep the frame visible if the browser blocks muted playback as well.
    await player.play().catch(() => undefined)
  }
}, { flush: 'post' })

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

onUnmounted(() => {
  removeListeners?.()
  clearTimeout(feedbackTimer)
})

function showFeedback(icon: 'play' | 'pause') {
  clearTimeout(feedbackTimer)
  feedback.value = icon
  feedbackTimer = setTimeout(() => { feedback.value = undefined }, 650)
}

async function togglePlayback() {
  const player = video.value
  if (!player) return
  mediaInteracted = true
  if (!player.paused) {
    player.pause()
    showFeedback('pause')
    return
  }
  try {
    await player.play()
    if (video.value === player && !player.paused) showFeedback('play')
  } catch {
    // The poster or first frame remains visible if playback is unavailable.
  }
}

function toggleVolume() {
  const player = video.value
  if (!player) return
  mediaInteracted = true
  const wasSilent = player.muted || player.volume === 0
  if (player.volume === 0) player.volume = 1
  player.muted = !wasSilent
  syncVolume()
}
</script>

<template>
  <div
    v-if="enabled && wide"
    v-show="showFrame"
    class="home-media relative aspect-[9/16] w-full max-w-[clamp(10rem,19vw,14.875rem)] overflow-hidden rounded-xl border border-accent/65 bg-surface"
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
      class="absolute inset-0 size-full cursor-pointer object-contain"
      muted loop playsinline preload="auto"
      @loadeddata="videoReady = true"
      @play="playing = true"
      @pause="playing = false"
      @volumechange="syncVolume"
      @click="togglePlayback"
      @error="videoFailed = true"
    />
    <span
      v-if="feedback && showVideo && videoReady"
      aria-hidden="true"
      class="pointer-events-none absolute top-1/2 left-1/2 grid size-14 -translate-1/2 place-items-center rounded-full bg-bg/90 text-fg shadow-action"
    ><AppIcon :name="feedback" :size="28" /></span>
    <div
      v-if="showVideo && videoReady"
      class="absolute inset-x-3 bottom-3 flex justify-end gap-2"
    >
      <AppButton
        variant="secondary" icon-only :icon="playing ? 'pause' : 'play'"
        class="home-media-control" :aria-label="playbackLabel" :title="playbackLabel" @click="togglePlayback"
      />
      <AppButton
        variant="secondary" icon-only :icon="silent ? 'volume-off' : 'volume-on'"
        class="home-media-control" :aria-label="volumeLabel" :title="volumeLabel" @click="toggleVolume"
      />
    </div>
  </div>
</template>

<style scoped>
.home-media {
  box-shadow: 0 0 2.5rem color-mix(in srgb, var(--color-accent) 25%, transparent);
}
.home-media-control {
  background-color: color-mix(in srgb, var(--color-bg) 90%, transparent);
}
</style>
