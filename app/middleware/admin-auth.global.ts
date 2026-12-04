// This middleware is a UI convenience only: the real protection lives in the
// server API guard. It keeps current and future admin pages from rendering
// without a session.
export default defineNuxtRouteMiddleware(async (to) => {
  const isAdminPage = to.path === '/admin' || to.path.startsWith('/admin/')

  if (!isAdminPage || to.path === '/admin/login') {
    return
  }

  try {
    await $fetch('/api/admin/session')
  } catch {
    return navigateTo('/admin/login')
  }
})
