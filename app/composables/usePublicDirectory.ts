import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
import type { TeamSummaryDto } from '../../server/services/teams'
import { useApi } from './useApi'
import { useCurrentTournament } from './useCurrentTournament'

interface DirectoryResponses {
  groups: GroupListDto
  teams: { teams: TeamSummaryDto[] }
}

interface RelatedResponses {
  groups: { matches: MatchDto[] }
  teams: GroupListDto
}

const relatedEndpoints = { groups: 'matches', teams: 'groups' } as const

export function usePublicDirectory<Section extends keyof DirectoryResponses>(section: Section) {
  const api = useApi()
  const current = useCurrentTournament()
  const tournamentId = computed(() => current.tournament.value?.id)
  const data = shallowRef<DirectoryResponses[Section]>()
  const related = shallowRef<RelatedResponses[Section]>()
  const loadingData = ref(false)
  const failedData = ref(false)
  let request: AbortController | undefined

  async function loadRelated(id: number, signal: AbortSignal) {
    const result = await api<RelatedResponses[Section]>(`/api/tournaments/${id}/${relatedEndpoints[section]}`, {
      signal,
      timeout: 10000,
    })
    if (!signal.aborted && result.ok) related.value = result.data
  }

  async function load(id: number | undefined) {
    request?.abort()
    data.value = undefined
    related.value = undefined
    loadingData.value = id !== undefined
    failedData.value = false
    if (id === undefined) return

    const controller = new AbortController()
    request = controller
    void loadRelated(id, controller.signal)
    const result = await api<DirectoryResponses[Section]>(`/api/tournaments/${id}/${section}`, {
      signal: controller.signal,
      timeout: 10000,
    })
    if (controller.signal.aborted) return

    if (result.ok) data.value = result.data
    else failedData.value = true
    loadingData.value = false
  }

  watch(tournamentId, load, { flush: 'sync' })
  onScopeDispose(() => request?.abort())

  async function retry() {
    if (current.loading.value || loadingData.value) return
    const previousId = tournamentId.value
    await current.loadTournament()
    if (!current.loading.value && !current.failed.value && tournamentId.value === previousId) {
      await load(previousId)
    }
  }

  return {
    tournament: current.tournament,
    tournamentId,
    data,
    related,
    loading: computed(() => current.loading.value || loadingData.value),
    failed: computed(() => current.failed.value || failedData.value),
    retry,
  }
}
