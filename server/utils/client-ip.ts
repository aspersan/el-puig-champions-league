import { getRequestIP, type H3Event } from 'h3'

export function getClientIp(event: H3Event, trustProxy: boolean): string {
  try {
    return getRequestIP(event, { xForwardedFor: trustProxy }) ?? 'unknown'
  } catch {
    return 'unknown'
  }
}
