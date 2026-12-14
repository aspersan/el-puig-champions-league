export function initialsForTeam(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2)
    .map(word => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase('es-ES')
}

export function teamCrestSlug(name: string): string {
  return name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

export function teamCrestSource(name: string, badgePath?: string | null): string | undefined {
  if (badgePath) return badgePath
  const slug = teamCrestSlug(name)
  return slug ? `/escudos/${slug}.webp` : undefined
}

function linearChannel(hex: string, offset: number): number {
  const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  return 0.2126 * linearChannel(hex, 1) + 0.7152 * linearChannel(hex, 3) + 0.0722 * linearChannel(hex, 5)
}

export function teamCrestColors(shirtColor?: string | null) {
  if (!shirtColor || !/^#[\da-f]{6}$/i.test(shirtColor)) return undefined

  const background = luminance(shirtColor)
  const darkContrast = (background + 0.05) / (luminance('#030b24') + 0.05)
  const lightContrast = (luminance('#f3f7ff') + 0.05) / (background + 0.05)
  return {
    '--crest-color': shirtColor,
    '--crest-ink': lightContrast >= darkContrast ? 'var(--color-fg)' : 'var(--color-bg)',
  }
}
