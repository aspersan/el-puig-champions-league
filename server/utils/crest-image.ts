import { createHash } from 'node:crypto'
import {
  CREST_HASH_LENGTH,
  CREST_MAX_INPUT_BYTES,
  CREST_MAX_INPUT_DIMENSION,
  CREST_MAX_OUTPUT_DIMENSION,
  CREST_WEBP_QUALITY,
  detectCrestImageType,
} from './team-crest'

type SharpFactory = (typeof import('sharp'))['default']

export type ProcessCrestImageResult =
  | { status: 'processed'; webp: Buffer; hash: string }
  | { status: 'image_too_large' }
  | { status: 'unsupported_image_type' }
  | { status: 'invalid_image' }
  | { status: 'processing_unavailable' }

let sharpLoader: Promise<SharpFactory> | null = null

async function loadSharp(): Promise<SharpFactory> {
  if (sharpLoader === null) {
    sharpLoader = import('sharp')
      .then((module) => module.default)
      .catch((error: unknown) => {
        sharpLoader = null
        throw error
      })
  }

  return sharpLoader
}

function normalizeContentType(value: string): string {
  const [type] = value.split(';', 1)

  return (type ?? '').trim().toLowerCase()
}

export async function processCrestImage(
  bytes: Uint8Array,
  declaredContentType: string,
): Promise<ProcessCrestImageResult> {
  if (bytes.byteLength > CREST_MAX_INPUT_BYTES) {
    return { status: 'image_too_large' }
  }

  const detectedType = detectCrestImageType(bytes)

  if (
    detectedType === null ||
    detectedType !== normalizeContentType(declaredContentType)
  ) {
    return { status: 'unsupported_image_type' }
  }

  let sharp: SharpFactory

  try {
    sharp = await loadSharp()
  } catch {
    console.error('[team-crests] Image processing is unavailable')
    return { status: 'processing_unavailable' }
  }

  try {
    const image = sharp(bytes, {
      limitInputPixels: CREST_MAX_INPUT_DIMENSION * CREST_MAX_INPUT_DIMENSION,
      failOn: 'error',
      animated: false,
    })

    const metadata = await image.metadata()

    if ((metadata.pages ?? 1) > 1) {
      return { status: 'invalid_image' }
    }

    if (
      metadata.width === undefined ||
      metadata.height === undefined ||
      metadata.width <= 0 ||
      metadata.height <= 0 ||
      metadata.width > CREST_MAX_INPUT_DIMENSION ||
      metadata.height > CREST_MAX_INPUT_DIMENSION
    ) {
      return { status: 'invalid_image' }
    }

    const { data } = await image
      .rotate()
      .resize({
        width: CREST_MAX_OUTPUT_DIMENSION,
        height: CREST_MAX_OUTPUT_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: CREST_WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true })

    const hash = createHash('sha256')
      .update(data)
      .digest('hex')
      .slice(0, CREST_HASH_LENGTH)

    return { status: 'processed', webp: data, hash }
  } catch {
    return { status: 'invalid_image' }
  }
}
