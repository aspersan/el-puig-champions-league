import { describe, expect, it } from 'vitest'
import {
  CREST_HASH_LENGTH,
  CREST_MAX_INPUT_BYTES,
  CREST_MAX_INPUT_DIMENSION,
  CREST_MAX_OUTPUT_DIMENSION,
  CREST_WEBP_QUALITY,
  detectCrestImageType,
  parseCrestFileName,
} from '../../server/utils/team-crest'

const HASH = '0123456789abcdef'

function bytesFrom(values: readonly number[]): Uint8Array {
  return Uint8Array.from(values)
}

describe('crest limits', () => {
  it('keeps the approved input, output and encoding limits', () => {
    expect(CREST_MAX_INPUT_BYTES).toBe(2_097_152)
    expect(CREST_MAX_INPUT_DIMENSION).toBe(4096)
    expect(CREST_MAX_OUTPUT_DIMENSION).toBe(768)
    expect(CREST_WEBP_QUALITY).toBe(85)
    expect(CREST_HASH_LENGTH).toBe(16)
  })
})

describe('detectCrestImageType', () => {
  it.each([
    [
      'PNG',
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01],
      'image/png',
    ],
    ['JPEG', [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 'image/jpeg'],
    [
      'WebP',
      [
        0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42,
        0x50, 0x56, 0x50, 0x38, 0x20,
      ],
      'image/webp',
    ],
  ] as const)('detects %s by magic bytes', (_name, bytes, expected) => {
    expect(detectCrestImageType(bytesFrom(bytes))).toBe(expected)
  })

  it('rejects SVG, GIF, garbage, empty and short input', () => {
    const encoder = new TextEncoder()

    expect(
      detectCrestImageType(
        encoder.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      ),
    ).toBeNull()
    expect(detectCrestImageType(encoder.encode('GIF89a'))).toBeNull()
    expect(detectCrestImageType(encoder.encode('not an image'))).toBeNull()
    expect(detectCrestImageType(new Uint8Array())).toBeNull()
    expect(detectCrestImageType(bytesFrom([0x89, 0x50]))).toBeNull()
    expect(
      detectCrestImageType(
        bytesFrom([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00]),
      ),
    ).toBeNull()
    expect(
      detectCrestImageType(
        bytesFrom([
          0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56,
          0x45,
        ]),
      ),
    ).toBeNull()
  })
})

describe('parseCrestFileName', () => {
  it('parses valid uploaded crest names', () => {
    expect(parseCrestFileName(`12-${HASH}.webp`)).toEqual({
      teamId: 12,
      hash: HASH,
    })
    expect(parseCrestFileName(`1-${HASH}.webp`)).toEqual({
      teamId: 1,
      hash: HASH,
    })
  })

  it.each([
    '',
    `0-${HASH}.webp`,
    `012-${HASH}.webp`,
    `12-${HASH.toUpperCase()}.webp`,
    `12-0123456789abcde.webp`,
    `12-0123456789abcdef0.webp`,
    `12-0123456789abcdeg.webp`,
    `12-${HASH}.jpg`,
    `12-${HASH}.webp.png`,
    `12-${HASH}.webp\n`,
    `../12-${HASH}.webp`,
    `../12-${HASH}.webp/..`,
    `dir/12-${HASH}.webp`,
    `12-${HASH}.webp/`,
    `12-${HASH}.webp%00`,
    `999999999999999999999999999999-${HASH}.webp`,
  ])('rejects %j', (name) => {
    expect(parseCrestFileName(name)).toBeNull()
  })
})
