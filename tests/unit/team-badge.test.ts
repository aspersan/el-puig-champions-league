import { describe, expect, it } from 'vitest'
import { initialsForTeam, teamCrestColors, teamCrestSource } from '../../app/utils/team-badge'

describe('team crest assets', () => {
  it('uses only a non-empty badge path as the image source', () => {
    expect(teamCrestSource('/api/tournaments/1/crests/2-0123456789abcdef.webp'))
      .toBe('/api/tournaments/1/crests/2-0123456789abcdef.webp')
    expect(teamCrestSource('/escudos/equipo.webp')).toBe('/escudos/equipo.webp')
    expect(teamCrestSource(null)).toBeUndefined()
    expect(teamCrestSource(undefined)).toBeUndefined()
    expect(teamCrestSource('')).toBeUndefined()
  })

  it('generates initials when there is no crest image', () => {
    expect(initialsForTeam('  Águilas Ópalo Test ')).toBe('ÁÓ')
    expect(initialsForTeam('Cometas')).toBe('C')
  })

  it.each([
    ['#FFFFFF', 'var(--color-bg)'],
    ['#FACC15', 'var(--color-bg)'],
    ['#111827', 'var(--color-fg)'],
  ])('selects readable ink on %s', (color, ink) => {
    expect(teamCrestColors(color)).toEqual({ '--crest-color': color, '--crest-ink': ink })
  })

  it('uses the default theme for missing or invalid colors', () => {
    expect(teamCrestColors(null)).toBeUndefined()
    expect(teamCrestColors('var(--color-danger)')).toBeUndefined()
  })
})
