import { computed, onMounted, shallowRef, watch } from 'vue'
import type { StorageLike } from '../utils/public-tournament-selection'
import {
  clearStoredPublicTournamentId,
  parsePublicTournamentId,
  planPublicTournamentSelection,
  publicTournamentQuery,
  readStoredPublicTournamentId,
  resolvePublicTournamentSelection,
  writeStoredPublicTournamentId,
  type PublicTournamentQuery,
} from '../utils/public-tournament-selection'
import { useCurrentTournament } from './useCurrentTournament'

// Shared so the page, layout and team links stay in sync when one of them selects an edition.
const storedId = shallowRef<number | null>(null)
const requestedId = shallowRef<number | null>(null)
const selectionQuery = shallowRef<PublicTournamentQuery>({})

const fallbackValues = new Map<string, string>()
const fallbackStorage: StorageLike = {
  getItem: key => fallbackValues.get(key) ?? null,
  setItem: (key, value) => { fallbackValues.set(key, value) },
  removeItem: key => { fallbackValues.delete(key) },
}

function resolveStorage(): StorageLike {
  try {
    return window.localStorage ?? fallbackStorage
  } catch {
    return fallbackStorage
  }
}

// Lightweight reader for team links: it reads the shared selection without creating another list instance.
export function useSharedPublicTournamentQuery() {
  return selectionQuery
}

export function usePublicTournament() {
  const current = useCurrentTournament()
  const route = useRoute()
  const router = useRouter()

  requestedId.value = parsePublicTournamentId(route.query.torneo)
  let storage: StorageLike = fallbackStorage
  let pendingNavigations = 0

  const selection = computed(() => resolvePublicTournamentSelection(
    { current: current.currentId.value, tournaments: current.tournaments.value },
    { requestedId: requestedId.value, storedId: storedId.value },
  ))
  const tournament = computed(() => selection.value.tournament ?? undefined)
  const selectedId = computed(() => tournament.value?.id)
  const loading = computed(() => current.loading.value)
  const tournaments = current.tournaments
  const failed = current.failed
  const query = computed<PublicTournamentQuery>(() => {
    const id = selectedId.value
    if (id === undefined || id === current.currentId.value) return {}
    return publicTournamentQuery(id)
  })

  // Only publish the shared query once this instance has its tournament list, so a
  // fresh page does not momentarily clear the selection for links already on screen.
  watch([query, current.loading], ([value, loading]) => {
    if (!loading) selectionQuery.value = value
  }, { immediate: true, flush: 'sync' })

  onMounted(() => {
    storage = resolveStorage()
    storedId.value = readStoredPublicTournamentId(storage)
  })

  watch(() => route.query.torneo, (value) => {
    if (pendingNavigations > 0) return
    requestedId.value = parsePublicTournamentId(value)
  })

  async function select(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) return
    if (!current.tournaments.value.some(item => item.id === id)) return

    const choice = planPublicTournamentSelection(id, current.currentId.value)
    if (choice.storedId === null) clearStoredPublicTournamentId(storage)
    else writeStoredPublicTournamentId(storage, choice.storedId)
    storedId.value = choice.storedId
    requestedId.value = choice.storedId

    const nextQuery = { ...route.query }
    if (choice.query.torneo === undefined) delete nextQuery.torneo
    else nextQuery.torneo = choice.query.torneo

    pendingNavigations += 1
    try {
      await router.replace({ query: nextQuery })
    } catch {
      // Keep the local selection even if the navigation is interrupted.
    } finally {
      pendingNavigations -= 1
    }
  }

  return {
    tournament,
    tournaments,
    selectedId,
    select,
    loading,
    failed,
    loadTournament: current.loadTournament,
    usePublicTournamentQuery: () => query,
  }
}
