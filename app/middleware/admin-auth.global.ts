import { useApi } from '../composables/useApi'
import { isAdminLogin, isAdminRoute } from '../utils/admin-auth'

export default defineNuxtRouteMiddleware(async (to) => {
  if (!isAdminRoute(to.path) || isAdminLogin(to.path)) return

  const session = await useApi()<{ authenticated: boolean }>('/api/admin/session', {
    retry: 0,
    timeout: 10000,
  })
  if (session.ok && session.data.authenticated) return
  if (session.ok || session.status === 401) {
    return navigateTo({ path: '/admin/login', query: { redirect: to.fullPath } }, { replace: true })
  }

  return abortNavigation(createError({
    statusCode: 503,
    message: 'No se pudo comprobar la sesión. Recarga la página para reintentar.',
    fatal: true,
  }))
})
