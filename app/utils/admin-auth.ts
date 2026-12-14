export function isAdminRoute(path: string): boolean {
  const lowerPath = path.toLowerCase()
  return lowerPath === '/admin' || lowerPath.startsWith('/admin/')
}

export function isAdminLogin(path: string): boolean {
  return path.replace(/\/+$/, '').toLowerCase() === '/admin/login'
}

export function adminReturnPath(value: unknown): string {
  if (typeof value !== 'string' || /[\\\s]/.test(value)) return '/admin'

  const path = value.split(/[?#]/, 1)[0] ?? ''
  if (!/^\/admin(?:\/[\w-]+)*\/?$/i.test(path) || isAdminLogin(path)) return '/admin'

  return value
}

export function describeLoginError(cause: unknown): string {
  const status = cause instanceof Error && 'statusCode' in cause ? cause.statusCode : undefined

  if (status === 401) return 'Contraseña incorrecta.'
  if (status === 429) {
    const response = cause instanceof Error && 'response' in cause ? cause.response : undefined
    const seconds = response instanceof Response ? Number(response.headers.get('retry-after')) : 0

    if (Number.isFinite(seconds) && seconds > 0) {
      const minutes = Math.ceil(seconds / 60)
      const unit = minutes === 1 ? 'minuto' : 'minutos'
      return `Demasiados intentos. Inténtalo de nuevo en ${minutes} ${unit}.`
    }

    return 'Demasiados intentos. Inténtalo de nuevo más tarde.'
  }
  if (status === undefined) return 'No se pudo conectar con el servidor.'
  return 'No se pudo iniciar sesión.'
}
