<script setup lang="ts">
import type { PublicTournamentDto } from '../../../server/services/tournaments'
import { useLivePolling } from '../../composables/useLivePolling'
import { useRevisionStandings } from '../../composables/useRevisionStandings'
import { formatGroupLabel, standingsSubtitle } from '../../utils/public-tournament'
import EmptyState from '../ui/EmptyState.vue'
import LiveBadge from '../ui/LiveBadge.vue'
import LoadingState from '../ui/LoadingState.vue'
import SectionHeader from '../ui/SectionHeader.vue'
import StandingsTable from '../ui/StandingsTable.vue'

const props = defineProps<{ tournament: PublicTournamentDto }>()
const { data: live, offline } = useLivePolling(props.tournament.id, 12000)
const { standings, offline: standingsOffline } = useRevisionStandings(props.tournament.id, live)
const groups = computed(() => standings.value?.data.groups)
const liveGroupId = computed(() => live.value?.liveMatch?.stage === 'group' ? live.value.liveMatch.groupId : null)
const provisional = computed(() => !!live.value?.liveMatch && standings.value?.provisionalMatchId === live.value.liveMatch.id)
const subtitle = computed(() => standingsSubtitle(
  props.tournament,
  provisional.value ? groups.value?.find(group => group.id === liveGroupId.value)?.name : undefined,
))

const activeHash = ref('')
const highlightedGroupId = ref<number>()
let highlightTimer: ReturnType<typeof setTimeout> | undefined

function groupTargetId(groupId: number) {
  return `grupo-${groupId}`
}

function syncActiveHash() {
  activeHash.value = window.location.hash
}

function highlightGroup(event: MouseEvent, groupId: number) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return

  const target = document.getElementById(groupTargetId(groupId))
  target?.focus({ preventScroll: true })
  activeHash.value = `#${groupTargetId(groupId)}`
  highlightedGroupId.value = groupId
  clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => { highlightedGroupId.value = undefined }, 1600)
}

onMounted(() => {
  syncActiveHash()
  window.addEventListener('hashchange', syncActiveHash)
})

// A direct link can be opened before the asynchronous standings have rendered.
watch(() => groups.value !== undefined, () => {
  const hash = window.location.hash
  if (groups.value?.some(group => hash === `#${groupTargetId(group.id)}`)) {
    document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'instant' })
  }
}, { once: true, flush: 'post' })

onUnmounted(() => {
  window.removeEventListener('hashchange', syncActiveHash)
  clearTimeout(highlightTimer)
})
</script>

<template>
  <div class="public-standings space-y-6">
    <div class="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <SectionHeader eyebrow="La competición" title="Clasificación" :subtitle="subtitle" />
      <nav v-if="groups?.length" aria-label="Ir a un grupo" class="flex gap-2 overflow-x-auto py-1.5">
        <a
          v-for="group in groups"
          :key="group.id"
          :href="`#${groupTargetId(group.id)}`"
          :aria-current="activeHash === `#${groupTargetId(group.id)}` ? 'location' : undefined"
          class="flex min-h-11 shrink-0 items-center rounded-panel border px-3 text-sm font-semibold focus-visible:-outline-offset-2"
          :class="activeHash === `#${groupTargetId(group.id)}`
            ? 'border-primary bg-primary text-on-primary'
            : 'border-border bg-surface text-fg hover:border-accent'"
          @click="highlightGroup($event, group.id)"
        >
          {{ formatGroupLabel(group.name) }}
        </a>
      </nav>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <LiveBadge v-if="provisional">En directo · provisional</LiveBadge>
      <p class="ml-auto text-sm text-muted">PJ jugados · PG ganados · PE empatados · PP perdidos · GF / GC goles · F faltas</p>
    </div>
    <p v-if="offline || standingsOffline" role="status" class="text-sm text-muted">Sin conexión · reintentando</p>

    <LoadingState v-if="!groups" message="Cargando la clasificación…" />
    <EmptyState v-else-if="!groups.length" message="No hay clasificación disponible." />
    <div v-else class="grid gap-5 min-[900px]:grid-cols-2">
      <section
        v-for="group in groups"
        :id="groupTargetId(group.id)"
        :key="group.id"
        :aria-labelledby="`${groupTargetId(group.id)}-title`"
        tabindex="-1"
        class="min-w-0 scroll-mt-24 space-y-3 rounded-panel border bg-surface p-3 sm:p-4"
        :class="highlightedGroupId === group.id ? 'border-accent' : 'border-border'"
      >
        <header class="flex flex-wrap items-center justify-between gap-2">
          <h2 :id="`${groupTargetId(group.id)}-title`" class="font-display text-3xl leading-none font-bold uppercase">{{ formatGroupLabel(group.name) }}</h2>
          <LiveBadge v-if="group.id === liveGroupId" />
        </header>
        <StandingsTable :rows="group.rows" :caption="`Clasificación: ${formatGroupLabel(group.name)}`" />
      </section>
    </div>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  :global(html:has(.public-standings)) {
    scroll-behavior: smooth;
  }
}
</style>
