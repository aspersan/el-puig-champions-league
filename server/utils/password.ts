// This module must stay compatible with Node.js type stripping (used by the
// auth scripts): it only imports from 'node:crypto' and avoids enums,
// namespaces and parameter properties.
//
// Stored format: scrypt:N:r:p:<saltHex>:<hashHex> (no '$').

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const SCRYPT_PREFIX = 'scrypt'
const DEFAULT_N = 32768
const DEFAULT_R = 8
const DEFAULT_P = 1
const KEY_LENGTH = 64
const SALT_LENGTH = 16
const MAX_MEMORY = 128 * 1024 * 1024

const MIN_N = 16384
const MAX_N = 65536
const MIN_R = 1
const MAX_R = 8
const MIN_P = 1
const MAX_P = 4
const MIN_SALT_BYTES = 8
const MAX_SALT_BYTES = 64
const MIN_HASH_BYTES = 32
const MAX_HASH_BYTES = 128

interface ScryptParameters {
  N: number
  r: number
  p: number
}

interface ParsedPasswordHash {
  parameters: ScryptParameters
  salt: Buffer
  hash: Buffer
}

function isPowerOfTwo(value: number): boolean {
  return value > 0 && (value & (value - 1)) === 0
}

function parseHex(value: string, minBytes: number, maxBytes: number): Buffer | null {
  if (value.length === 0 || value.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(value)) {
    return null
  }

  const byteLength = value.length / 2

  if (byteLength < minBytes || byteLength > maxBytes) {
    return null
  }

  return Buffer.from(value, 'hex')
}

function parsePasswordHash(stored: string): ParsedPasswordHash | null {
  if (typeof stored !== 'string') {
    return null
  }

  const match = /^scrypt:(\d+):(\d+):(\d+):([0-9a-f]+):([0-9a-f]+)$/i.exec(stored)

  if (match === null) {
    return null
  }

  const nRaw = match[1]
  const rRaw = match[2]
  const pRaw = match[3]
  const saltRaw = match[4]
  const hashRaw = match[5]

  if (
    nRaw === undefined
    || rRaw === undefined
    || pRaw === undefined
    || saltRaw === undefined
    || hashRaw === undefined
  ) {
    return null
  }

  const N = Number(nRaw)
  const r = Number(rRaw)
  const p = Number(pRaw)

  if (!Number.isSafeInteger(N) || !isPowerOfTwo(N) || N < MIN_N || N > MAX_N) {
    return null
  }

  if (!Number.isSafeInteger(r) || r < MIN_R || r > MAX_R) {
    return null
  }

  if (!Number.isSafeInteger(p) || p < MIN_P || p > MAX_P) {
    return null
  }

  if (128 * N * r + 128 * r * p > MAX_MEMORY) {
    return null
  }

  const salt = parseHex(saltRaw, MIN_SALT_BYTES, MAX_SALT_BYTES)
  const hash = parseHex(hashRaw, MIN_HASH_BYTES, MAX_HASH_BYTES)

  if (salt === null || hash === null) {
    return null
  }

  return {
    parameters: { N, r, p },
    salt,
    hash,
  }
}

function deriveKey(
  password: string,
  salt: Buffer,
  keyLength: number,
  parameters: ScryptParameters,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      keyLength,
      {
        N: parameters.N,
        r: parameters.r,
        p: parameters.p,
        maxmem: MAX_MEMORY,
      },
      (error, derivedKey) => {
        if (error) {
          reject(error)
          return
        }

        resolve(derivedKey)
      },
    )
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH)
  const hash = await deriveKey(password, salt, KEY_LENGTH, {
    N: DEFAULT_N,
    r: DEFAULT_R,
    p: DEFAULT_P,
  })

  return `${SCRYPT_PREFIX}:${DEFAULT_N}:${DEFAULT_R}:${DEFAULT_P}:${salt.toString('hex')}:${hash.toString('hex')}`
}

export function isSupportedPasswordHash(stored: string): boolean {
  return parsePasswordHash(stored) !== null
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const parsed = parsePasswordHash(stored)

    if (parsed === null) {
      return false
    }

    const derivedKey = await deriveKey(password, parsed.salt, parsed.hash.length, parsed.parameters)

    if (derivedKey.length !== parsed.hash.length) {
      return false
    }

    return timingSafeEqual(derivedKey, parsed.hash)
  } catch {
    return false
  }
}
