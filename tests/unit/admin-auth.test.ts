import { describe, expect, it } from 'vitest'
import { adminReturnPath, describeLoginError, isAdminLogin, isAdminRoute } from '../../app/utils/admin-auth'

describe('admin route handling', () => {
  it('recognizes admin pages and exempts login with a trailing slash', () => {
    expect(isAdminRoute('/admin')).toBe(true)
    expect(isAdminRoute('/admin/directo')).toBe(true)
    expect(isAdminRoute('/administracion')).toBe(false)
    expect(isAdminLogin('/admin/login/')).toBe(true)
    expect(isAdminLogin('/admin/directo')).toBe(false)
  })

  it('preserves the requested admin path, query and fragment', () => {
    expect(adminReturnPath('/admin/directo?partido=12#estado')).toBe('/admin/directo?partido=12#estado')
  })

  it.each([
    undefined, ['/admin/directo'], '/directo', 'https://example.com/admin/directo', '//example.com/admin',
    '/admin\\directo', '/admin/../directo', '/admin/%2E%2E/directo', '/admin/login?redirect=/admin/directo',
  ])('falls back to the panel for %j', (target) => {
    expect(adminReturnPath(target)).toBe('/admin')
  })
})

describe('login error messages', () => {
  it('distinguishes an incorrect password, an offline request and another API failure', () => {
    expect(describeLoginError(Object.assign(new Error(), { statusCode: 401 }))).toBe('Contraseña incorrecta.')
    expect(describeLoginError(new TypeError('Failed to fetch'))).toBe('No se pudo conectar con el servidor.')
    expect(describeLoginError(Object.assign(new Error(), { statusCode: 500 }))).toBe('No se pudo iniciar sesión.')
  })

  it.each([
    ['60', 'Demasiados intentos. Inténtalo de nuevo en 1 minuto.'],
    ['61', 'Demasiados intentos. Inténtalo de nuevo en 2 minutos.'],
    ['invalid', 'Demasiados intentos. Inténtalo de nuevo más tarde.'],
  ])('uses Retry-After: %s when rate limited', (retryAfter, message) => {
    const response = new Response(null, { status: 429, headers: { 'Retry-After': retryAfter } })
    expect(describeLoginError(Object.assign(new Error(), { statusCode: 429, response }))).toBe(message)
  })
})
