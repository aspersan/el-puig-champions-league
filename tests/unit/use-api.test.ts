import { afterEach, describe, expect, it, vi } from 'vitest'
import { useApi } from '../../app/composables/useApi'

afterEach(() => vi.unstubAllGlobals())

describe('useApi', () => {
  it('passes through request options and returns the successful body', async () => {
    const fetch = vi.fn().mockResolvedValue({ revision: 1 })
    vi.stubGlobal('$fetch', fetch)
    const options = { query: { since: 0 } }

    await expect(useApi()<{ revision: number }>('/api/tournaments/7/live', options))
      .resolves.toEqual({ ok: true, data: { revision: 1 } })
    expect(fetch).toHaveBeenCalledWith('/api/tournaments/7/live', options)
  })

  it('preserves the error code and validation issues without extra fields', async () => {
    const issue = { path: 'since', code: 'invalid_type', message: 'Expected a string' }
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue({
      statusCode: 400,
      data: { error: 'invalid_request', issues: [{ ...issue, input: 'unexpected' }, null] },
    }))

    await expect(useApi()('/api/tournaments/7/live')).resolves.toEqual({
      ok: false,
      status: 400,
      error: { error: 'invalid_request', issues: [issue] },
    })
  })

  it('preserves an API error without validation issues', async () => {
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue({ statusCode: 404, data: { error: 'not_found' } }))

    await expect(useApi()('/api/tournaments/7/live')).resolves.toEqual({
      ok: false, status: 404, error: { error: 'not_found' },
    })
  })

  it.each([
    [new Error('Network failed'), null],
    [{ statusCode: 500, data: '<html>Service failed</html>' }, 500],
  ])('returns a fallback for an unstructured failure (%j)', async (cause, status) => {
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue(cause))

    await expect(useApi()('/api/tournaments/7/live')).resolves.toEqual({
      ok: false, status, error: { error: 'request_failed' },
    })
  })
})
