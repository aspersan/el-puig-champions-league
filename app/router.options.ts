import type { RouterConfig } from '@nuxt/schema'
import { START_LOCATION, type RouteLocationNormalized, type RouteLocationNormalizedLoaded } from 'vue-router'
import { useNuxtApp, useRouter } from '#imports'
import { isPublicTeamLinkRoute } from './utils/team-links'

function routeKey(route: RouteLocationNormalized | RouteLocationNormalizedLoaded): string | false {
  const key = route.meta.key ?? route.path
  return typeof key === 'function' ? key(route as RouteLocationNormalizedLoaded) : key
}

function isChangingPage(to: RouteLocationNormalized, from: RouteLocationNormalizedLoaded): boolean {
  if (to === from || from === START_LOCATION) return false
  if (routeKey(to) !== routeKey(from)) return true
  return !to.matched.every((record, index) => record.components && record.components.default === from.matched[index]?.components?.default)
}

function hashElementScrollMarginTop(hash: string): number {
  const element = document.getElementById(hash.slice(1))
  if (!element) return 0
  return (Number.parseFloat(getComputedStyle(element).scrollMarginTop) || 0)
    + (Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0)
}

type SavedScrollPosition = Parameters<NonNullable<RouterConfig['scrollBehavior']>>[2]

function calculatePosition(
  to: RouteLocationNormalized,
  from: RouteLocationNormalizedLoaded,
  savedPosition: SavedScrollPosition,
  defaultHashScrollBehavior: ScrollBehavior,
) {
  if (savedPosition) return savedPosition
  if (to.hash) {
    return {
      el: to.hash,
      top: hashElementScrollMarginTop(to.hash),
      behavior: isChangingPage(to, from) ? defaultHashScrollBehavior : 'instant',
    }
  }
  return { left: 0, top: 0 }
}

// Mirrors Nuxt 4.7.1's built-in scrollBehavior, except for public team hashes:
// the roster page scrolls, focuses and highlights its cards after the data
// loads. Re-check this file whenever Nuxt is upgraded.
const routerOptions: RouterConfig = {
  scrollBehavior(to, from, savedPosition) {
    if (isPublicTeamLinkRoute(to)) return false

    const nuxtApp = useNuxtApp()
    const router = useRouter()
    const hashScrollBehavior: ScrollBehavior =
      'scrollBehaviorType' in router.options && router.options.scrollBehaviorType === 'smooth'
        ? 'smooth'
        : 'auto'
    if (from === START_LOCATION && !savedPosition && !to.hash) return false
    if (to.path.replace(/\/$/, '') === from.path.replace(/\/$/, '')) {
      if (from.hash && !to.hash) return savedPosition ?? { left: 0, top: 0 }
      if (to.hash) {
        return {
          el: to.hash,
          top: hashElementScrollMarginTop(to.hash),
          behavior: hashScrollBehavior,
        }
      }
      return false
    }
    if ((typeof to.meta.scrollToTop === 'function' ? to.meta.scrollToTop(to, from) : to.meta.scrollToTop) === false) return false
    if (from === START_LOCATION) return calculatePosition(to, from, savedPosition, hashScrollBehavior)
    return new Promise((resolve) => {
      const doScroll = () => {
        requestAnimationFrame(() => {
          if (router.currentRoute.value.fullPath !== to.fullPath) {
            resolve(false)
            return
          }
          resolve(calculatePosition(to, from, savedPosition, hashScrollBehavior))
        })
      }
      nuxtApp.hooks.hookOnce('page:loading:end', () => {
        const transitionPromise = nuxtApp['~transitionPromise']
        if (transitionPromise) transitionPromise.then(doScroll)
        else doScroll()
      })
    })
  },
}

export default routerOptions
