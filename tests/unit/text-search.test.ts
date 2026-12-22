import { describe, expect, it } from 'vitest'
import { normalizeSearchText } from '../../app/utils/text-search'

describe('normalizeSearchText', () => {
  it('removes accents, lowercases, collapses whitespace and trims', () => {
    expect(normalizeSearchText('  ÓPALO   Atlético  ')).toBe('opalo atletico')
    expect(normalizeSearchText('Cometas   de Ópalo')).toBe('cometas de opalo')
    expect(normalizeSearchText(' ñandú ')).toBe('nandu')
    expect(normalizeSearchText('\tDAW\n 2 ')).toBe('daw 2')
  })

  it('returns an empty string for blank input', () => {
    expect(normalizeSearchText('')).toBe('')
    expect(normalizeSearchText('   ')).toBe('')
  })
})
