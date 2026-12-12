import type { SaveState } from '../utils/admin-live'
import { useCurrentTournament } from './useCurrentTournament'

export function useAdminPanel() {
  return { ...useCurrentTournament(), ...useAdminSaveState() }
}

export function useAdminSaveState() {
  const route = useRoute()
  const saveState = ref<SaveState>('saved')
  const saving = computed(() => saveState.value === 'saving')

  async function runSave(save: () => Promise<boolean>) {
    if (saving.value) return

    saveState.value = 'saving'
    let saved = false
    try {
      saved = await save()
    } finally {
      saveState.value = saved ? 'saved' : 'error'
    }
  }

  function redirectToLogin() {
    return navigateTo({ path: '/admin/login', query: { redirect: route.fullPath } }, { replace: true })
  }

  return { saveState, saving, runSave, redirectToLogin }
}
