import { describe, expect, it } from 'vitest'
import { appIcons } from '../app/utils/app-icons'

describe('app icon map', () => {
  it('includes the common interface icons', () => {
    expect(Object.keys(appIcons)).toEqual(expect.arrayContaining([
      'refresh', 'trash', 'settings', 'plus', 'copy', 'pencil', 'check', 'x', 'chevrons', 'search',
      'calendar', 'clock', 'play', 'pause', 'volume-on', 'volume-off', 'star', 'upload',
      'users', 'shield', 'shirt', 'external-link', 'arrow-right', 'menu', 'lock', 'alert', 'info',
    ]))
  })

  it('uses nonempty SVG paths with unique Vue keys inside each icon', () => {
    for (const [name, paths] of Object.entries(appIcons)) {
      expect(paths.length, name).toBeGreaterThan(0)
      expect(new Set(paths).size, name).toBe(paths.length)
      for (const path of paths) {
        expect(path, name).toMatch(/^[Mm]\s*-?\d[\d\s.,+\-eEaAcChHlLmMqQsStTvVzZ]*$/)
      }
    }
  })
})
