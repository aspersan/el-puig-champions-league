export const CREST_MAX_INPUT_BYTES = 2 * 1024 * 1024
export const CREST_MAX_INPUT_DIMENSION = 4096
export const CREST_MAX_OUTPUT_DIMENSION = 768
export const CREST_WEBP_QUALITY = 85
export const CREST_HASH_LENGTH = 16

export type CrestImageType = 'image/png' | 'image/jpeg' | 'image/webp'

export interface ParsedCrestFileName {
  teamId: number
  hash: string
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const
const RIFF_SIGNATURE = [0x52, 0x49, 0x46, 0x46] as const
const WEBP_SIGNATURE = [0x57, 0x45, 0x42, 0x50] as const
const CREST_FILE_NAME_PATTERN = /^([1-9]\d*)-([0-9a-f]{16})\.webp/

function matchesSignature(
  bytes: Uint8Array,
  signature: readonly number[],
  offset = 0,
): boolean {
  if (bytes.length < offset + signature.length) {
    return false
  }

  return signature.every((value, index) => bytes[offset + index] === value)
}

export function detectCrestImageType(bytes: Uint8Array): CrestImageType | null {
  if (matchesSignature(bytes, PNG_SIGNATURE)) {
    return 'image/png'
  }

  if (matchesSignature(bytes, JPEG_SIGNATURE)) {
    return 'image/jpeg'
  }

  if (
    matchesSignature(bytes, RIFF_SIGNATURE) &&
    matchesSignature(bytes, WEBP_SIGNATURE, 8)
  ) {
    return 'image/webp'
  }

  return null
}

export function parseCrestFileName(name: string): ParsedCrestFileName | null {
  const match = CREST_FILE_NAME_PATTERN.exec(name)

  if (match === null || match[0] !== name) {
    return null
  }

  const rawTeamId = match[1]
  const hash = match[2]

  if (rawTeamId === undefined || hash === undefined) {
    return null
  }

  const teamId = Number(rawTeamId)

  if (!Number.isSafeInteger(teamId)) {
    return null
  }

  return { teamId, hash }
}
