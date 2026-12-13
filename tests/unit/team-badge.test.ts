import { describe, expect, it } from 'vitest'
import { initialsForTeam, teamCrestColors, teamCrestSlug, teamCrestSource } from '../../app/utils/team-badge'

describe('team crest assets', () => {
  it.each([
    ['Los quesitos', 'los-quesitos'],
    ['The Last Dance 🕺', 'the-last-dance'],
    ['  Águilas / de  Ópalo! 24 ', 'aguilas-de-opalo-24'],
    ['Ñandú\u0301 ___ 🏆', 'nandu'],
    ['🏆 / !!!', ''],
  ])('normalizes %s to %s', (name, slug) => {
    expect(teamCrestSlug(name)).toBe(slug)
  })

  it('prefers an explicit source and skips empty slugs', () => {
    expect(teamCrestSource('Equipo A', '/uploads/otro.webp')).toBe('/uploads/otro.webp')
    expect(teamCrestSource('Equipo A', null)).toBe('/escudos/equipo-a.webp')
    expect(teamCrestSource('🏆')).toBeUndefined()
    expect(initialsForTeam('  Águilas Ópalo Test ')).toBe('ÁÓ')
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
