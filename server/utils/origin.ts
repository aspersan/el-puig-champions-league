const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function requiresOriginCheck(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase())
}

export function isAllowedOrigin(
  originHeader: string | null | undefined,
  hostHeader: string | null | undefined,
): boolean {
  if (typeof originHeader !== 'string' || typeof hostHeader !== 'string') {
    return false
  }

  const originValue = originHeader.trim()
  const hostValue = hostHeader.trim()

  if (originValue.length === 0 || hostValue.length === 0) {
    return false
  }

  try {
    const origin = new URL(originValue)

    return origin.host.toLowerCase() === hostValue.toLowerCase()
  } catch {
    return false
  }
}
