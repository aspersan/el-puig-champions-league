import { describe, expect, it } from 'vitest'
import { adminTeamPath, isPublicTeamLinkRoute, parseTeamHash, publicTeamPath } from '../../app/utils/team-links'

describe('publicTeamPath', () => {
  it('builds the roster anchor without a query when none is given or it is empty', () => {
    expect(publicTeamPath(5)).toEqual({ path: '/jugadores', hash: '#equipo-5' })
    expect(publicTeamPath(5, {})).toEqual({ path: '/jugadores', hash: '#equipo-5' })
    expect(publicTeamPath(5, { torneo: '' })).toEqual({ path: '/jugadores', hash: '#equipo-5' })
  })

  it('keeps the selected tournament query on the roster anchor', () => {
    expect(publicTeamPath(5, { torneo: '2' })).toEqual({
      path: '/jugadores',
      query: { torneo: '2' },
      hash: '#equipo-5',
    })
  })
})

describe('adminTeamPath', () => {
  it('builds the encoded admin team path for numeric and string ids', () => {
    expect(adminTeamPath(3, 12)).toBe('/admin/equipos/3/12')
    expect(adminTeamPath('3', '12')).toBe('/admin/equipos/3/12')
    expect(adminTeamPath('a/b', 'team 7')).toBe('/admin/equipos/a%2Fb/team%207')
  })
})

describe('isPublicTeamLinkRoute', () => {
  it('matches public team card anchors on the roster page with or without a trailing slash', () => {
    expect(isPublicTeamLinkRoute({ path: '/jugadores', hash: '#equipo-8' })).toBe(true)
    expect(isPublicTeamLinkRoute({ path: '/jugadores/', hash: '#equipo-8' })).toBe(true)
  })

  it('ignores other pages, other hashes and malformed team hashes', () => {
    expect(isPublicTeamLinkRoute({ path: '/equipos', hash: '#equipo-8' })).toBe(false)
    expect(isPublicTeamLinkRoute({ path: '/jugadores', hash: '#otro' })).toBe(false)
    expect(isPublicTeamLinkRoute({ path: '/jugadores', hash: '#equipo-' })).toBe(false)
    expect(isPublicTeamLinkRoute({ path: '/jugadores', hash: '' })).toBe(false)
  })
})

describe('parseTeamHash', () => {
  it('accepts positive team anchors', () => {
    expect(parseTeamHash('#equipo-12')).toBe(12)
    expect(parseTeamHash('#equipo-1')).toBe(1)
    expect(parseTeamHash(`#equipo-${Number.MAX_SAFE_INTEGER}`)).toBe(Number.MAX_SAFE_INTEGER)
  })

  it.each([
    '', '#equipo-', '#equipo-abc', '#otros', '#equipo-0', '#equipo-01', '#equipo--2',
    '#equipo-1.5', '#equipo- 2', '#equipo-9007199254740993', 'equipo-12', '#equipo-12x',
    undefined, null,
  ])('rejects %j', value => {
    expect(parseTeamHash(value)).toBeNull()
  })
})
