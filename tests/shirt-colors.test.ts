import { describe, expect, it } from 'vitest'
import {
  SHIRT_COLORS,
  normalizeShirtColor,
  shirtColorHexFromName,
} from '../server/validation/shirt-colors'

const EXPECTED_COLORS = [
  { name: 'Rojo', hex: '#DC2626' },
  { name: 'Granate', hex: '#7F1D1D' },
  { name: 'Naranja', hex: '#F97316' },
  { name: 'Amarillo', hex: '#FACC15' },
  { name: 'Verde', hex: '#16A34A' },
  { name: 'Turquesa', hex: '#14B8A6' },
  { name: 'Celeste', hex: '#38BDF8' },
  { name: 'Azul', hex: '#2563EB' },
  { name: 'Azul marino', hex: '#1E3A8A' },
  { name: 'Morado', hex: '#7C3AED' },
  { name: 'Rosa', hex: '#EC4899' },
  { name: 'Blanco', hex: '#FFFFFF' },
  { name: 'Gris', hex: '#6B7280' },
  { name: 'Negro', hex: '#111827' },
] as const

describe('SHIRT_COLORS', () => {
  it('contains the 14 exact color pairs from the database documentation', () => {
    expect(SHIRT_COLORS).toEqual(EXPECTED_COLORS)
    expect(new Set(SHIRT_COLORS.map(({ name }) => name)).size).toBe(14)
    expect(new Set(SHIRT_COLORS.map(({ hex }) => hex)).size).toBe(14)
  })
})

describe('normalizeShirtColor', () => {
  it('accepts every canonical hex value', () => {
    for (const { hex } of SHIRT_COLORS) {
      expect(normalizeShirtColor(hex)).toBe(hex)
    }
  })

  it('normalizes lowercase and padded hex values to the canonical uppercase form', () => {
    for (const { hex } of SHIRT_COLORS) {
      expect(normalizeShirtColor(hex.toLowerCase())).toBe(hex)
      expect(normalizeShirtColor(`  ${hex.toLowerCase()}  `)).toBe(hex)
    }
  })

  it('rejects values that are not one of the 14 canonical hex colors', () => {
    for (const value of [
      '#123456',
      '#FFF',
      'DC2626',
      '#DC2626FF',
      '',
      '   ',
      'Rojo',
    ]) {
      expect(normalizeShirtColor(value)).toBeNull()
    }
  })
})

describe('shirtColorHexFromName', () => {
  it('translates every color name to its hex value, ignoring case and padding', () => {
    for (const { name, hex } of SHIRT_COLORS) {
      expect(shirtColorHexFromName(name)).toBe(hex)
      expect(shirtColorHexFromName(name.toLowerCase())).toBe(hex)
      expect(shirtColorHexFromName(`  ${name.toUpperCase()}  `)).toBe(hex)
    }
  })

  it('translates names with spaces and padding', () => {
    expect(shirtColorHexFromName(' Rojo ')).toBe('#DC2626')
    expect(shirtColorHexFromName('rojo')).toBe('#DC2626')
    expect(shirtColorHexFromName(' Azul marino ')).toBe('#1E3A8A')
    expect(shirtColorHexFromName('azul MARINO')).toBe('#1E3A8A')
  })

  it('returns null for unknown names', () => {
    expect(shirtColorHexFromName('Verde lima')).toBeNull()
    expect(shirtColorHexFromName('#DC2626')).toBeNull()
    expect(shirtColorHexFromName('')).toBeNull()
  })
})
