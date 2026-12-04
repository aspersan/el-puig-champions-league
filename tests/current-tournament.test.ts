import { describe, expect, it } from 'vitest'
import {
  pickCurrentTournament,
  type TournamentDto,
} from '../server/services/tournaments'

type TournamentCandidate = Pick<TournamentDto, 'id' | 'status' | 'date'>

function candidate(
  id: number,
  status: TournamentCandidate['status'],
  date: string | null,
): TournamentCandidate {
  return { id, status, date }
}

describe('pickCurrentTournament', () => {
  it('picks the most recent in-progress tournament', () => {
    const tournaments = [
      candidate(1, 'in_progress', '2026-01-01'),
      candidate(2, 'in_progress', '2026-03-01'),
      candidate(3, 'in_progress', '2026-02-01'),
    ]

    expect(pickCurrentTournament(tournaments)?.id).toBe(2)
  })

  it('breaks a date tie between in-progress tournaments with the highest id', () => {
    const tournaments = [
      candidate(1, 'in_progress', '2026-03-01'),
      candidate(2, 'in_progress', '2026-03-01'),
      candidate(3, 'in_progress', '2026-02-01'),
    ]

    expect(pickCurrentTournament(tournaments)?.id).toBe(2)
  })

  it('prefers a dated in-progress tournament over an undated one', () => {
    const tournaments = [
      candidate(1, 'in_progress', null),
      candidate(2, 'in_progress', '2026-03-01'),
    ]

    expect(pickCurrentTournament(tournaments)?.id).toBe(2)
  })

  it('breaks a tie between undated in-progress tournaments with the highest id', () => {
    const tournaments = [
      candidate(1, 'in_progress', null),
      candidate(2, 'in_progress', null),
      candidate(3, 'in_progress', null),
    ]

    expect(pickCurrentTournament(tournaments)?.id).toBe(3)
  })

  it('falls back to the most recent finished tournament when nothing is in progress', () => {
    const tournaments = [
      candidate(1, 'finished', '2025-12-01'),
      candidate(2, 'finished', '2026-02-01'),
      candidate(3, 'finished', null),
    ]

    expect(pickCurrentTournament(tournaments)?.id).toBe(2)
  })

  it('breaks a date tie between finished tournaments with the highest id', () => {
    const tournaments = [
      candidate(1, 'finished', '2026-02-01'),
      candidate(2, 'finished', '2026-02-01'),
    ]

    expect(pickCurrentTournament(tournaments)?.id).toBe(2)
  })

  it('returns null when there are only drafts', () => {
    const tournaments = [
      candidate(1, 'draft', '2026-03-01'),
      candidate(2, 'draft', null),
    ]

    expect(pickCurrentTournament(tournaments)).toBeNull()
  })

  it('returns null for an empty list', () => {
    expect(pickCurrentTournament([])).toBeNull()
  })

  it('ignores drafts and prefers any in-progress tournament over finished ones', () => {
    const tournaments = [
      candidate(1, 'draft', '2026-04-01'),
      candidate(2, 'finished', '2026-03-01'),
      candidate(3, 'in_progress', '2026-01-01'),
    ]

    expect(pickCurrentTournament(tournaments)?.id).toBe(3)
  })
})
