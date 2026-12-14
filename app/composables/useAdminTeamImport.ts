import type { TeamImportPreview, TeamImportResult } from '../../shared/team-import'
import { isTeamRouteId } from '../utils/admin-teams'
import {
  beginImportPreview, canApplyImport, describeImportError, finishImportPreview, readTeamImportFile,
  type ImportPreviewState,
} from '../utils/admin-team-import'
import { useAdminSaveState } from './useAdminPanel'
import { useApi } from './useApi'

const requestOptions = { retry: 0, timeout: 10000 }

export function useAdminTeamImport(tournamentId: string) {
  const api = useApi()
  const panel = useAdminSaveState()
  const tournamentUrl = `/api/admin/tournaments/${encodeURIComponent(tournamentId)}`
  const importUrl = `${tournamentUrl}/teams/import`
  const lifetime = new AbortController()
  let previewRequest: AbortController | undefined
  const tournament = shallowRef<{ name: string }>()
  const tournamentError = ref('')
  const tournamentLoading = ref(false)
  const tournamentMissing = ref(false)
  const sessionExpired = ref(false)
  const selection = shallowRef<File>()
  const firstWordOnly = ref(false)
  const state = shallowRef<ImportPreviewState>({ generation: 0, status: 'idle' })
  const completed = shallowRef<TeamImportResult>()
  let csv: string | undefined

  const busy = computed(() => state.value.status === 'reading' || state.value.status === 'previewing')
  const canApply = computed(() => !panel.saving.value && canApplyImport(state.value))

  function clearSelection() {
    previewRequest?.abort()
    selection.value = undefined
    csv = undefined
    state.value = { generation: state.value.generation + 1, status: 'idle' }
  }

  async function expireSession() {
    sessionExpired.value = true
    clearSelection()
    await panel.redirectToLogin()
  }

  async function loadTournament() {
    if (tournamentLoading.value) return
    tournamentError.value = ''
    if (!isTeamRouteId(tournamentId)) {
      tournamentMissing.value = true
      tournamentError.value = describeImportError('invalid_id', 400, 'preview')
      return
    }

    tournamentLoading.value = true
    try {
      const result = await api<{ name: string }>(tournamentUrl, { ...requestOptions, signal: lifetime.signal })
      if (lifetime.signal.aborted) return
      if (result.ok) tournament.value = result.data
      else if (result.status === 401) await expireSession()
      else {
        tournamentMissing.value = result.status === 404
        tournamentError.value = describeImportError(result.error.error, result.status, 'preview')
      }
    } finally {
      tournamentLoading.value = false
    }
  }

  async function refresh(preserveReport = true) {
    const file = selection.value
    if (!file || !tournament.value || panel.saving.value) return

    previewRequest?.abort()
    const request = new AbortController()
    previewRequest = request
    const option = firstWordOnly.value
    csv = undefined
    state.value = beginImportPreview(state.value, preserveReport)
    const { generation } = state.value
    const source = await readTeamImportFile(file)
    if (request.signal.aborted) return
    if ('error' in source) {
      state.value = finishImportPreview(state.value, generation, { error: source.error })
      return
    }

    state.value = { ...state.value, status: 'previewing' }
    const result = await api<TeamImportPreview>(`${importUrl}/preview`, {
      ...requestOptions, method: 'POST', signal: request.signal, body: { csv: source.text, firstWordOnly: option },
    })
    if (request.signal.aborted) return
    if (result.ok) {
      csv = source.text
      state.value = finishImportPreview(state.value, generation, { report: result.data })
    } else if (result.status === 401) {
      await expireSession()
    } else {
      const error = describeImportError(result.error.error, result.status, 'preview')
      state.value = finishImportPreview(state.value, generation, { error })
    }
  }

  function selectFile(file: File) {
    if (panel.saving.value) return
    completed.value = undefined
    selection.value = file
    return refresh(false)
  }

  function changeOption(value: boolean) {
    if (panel.saving.value) return
    firstWordOnly.value = value
    return refresh(false)
  }

  async function apply() {
    if (!canApply.value || csv === undefined) return
    const body = { csv, firstWordOnly: firstWordOnly.value }
    await panel.runSave(async () => {
      const result = await api<TeamImportResult>(importUrl, {
        ...requestOptions, method: 'POST', signal: lifetime.signal, body,
      })
      if (lifetime.signal.aborted) return false
      if (result.ok) {
        clearSelection()
        completed.value = result.data
        return true
      }
      if (result.status === 401) await expireSession()
      else {
        csv = undefined
        state.value = { ...state.value, status: 'error', error: describeImportError(result.error.error, result.status, 'apply') }
      }
      return false
    })
  }

  onMounted(loadTournament)
  onUnmounted(() => {
    lifetime.abort()
    clearSelection()
  })

  return {
    ...panel, tournament, tournamentError, tournamentMissing, loadTournament, sessionExpired,
    selection, firstWordOnly, state, completed, busy, canApply, refresh, selectFile, changeOption, apply, clearSelection,
  }
}
