import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { processCrestImage } from '../server/utils/crest-image'
import {
  CREST_MAX_INPUT_BYTES,
  CREST_MAX_OUTPUT_DIMENSION,
} from '../server/utils/team-crest'

function createImage(width: number, height: number, alpha = 1) {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 20, g: 120, b: 200, alpha },
    },
  })
}

async function createPng(width: number, height: number): Promise<Buffer> {
  return createImage(width, height).png().toBuffer()
}

async function createJpeg(width: number, height: number): Promise<Buffer> {
  return createImage(width, height).jpeg().toBuffer()
}

async function createWebp(width: number, height: number): Promise<Buffer> {
  return createImage(width, height).webp().toBuffer()
}

describe('processCrestImage', () => {
  it.each([
    ['PNG', createPng, 'image/png'],
    ['JPEG', createJpeg, 'image/jpeg'],
    ['WebP', createWebp, 'image/webp'],
  ] as const)(
    'accepts %s input and encodes it as WebP with a 16-char hash',
    async (_name, create, contentType) => {
      const input = await create(60, 40)
      const result = await processCrestImage(input, contentType)

      if (result.status !== 'processed') {
        throw new Error(`Expected processed, got ${result.status}`)
      }

      const metadata = await sharp(result.webp).metadata()
      const expectedHash = createHash('sha256')
        .update(result.webp)
        .digest('hex')
        .slice(0, 16)

      expect(metadata.format).toBe('webp')
      expect(metadata.width).toBe(60)
      expect(metadata.height).toBe(40)
      expect(result.hash).toBe(expectedHash)
      expect(result.hash).toMatch(/^[0-9a-f]{16}$/)
      expect(result.webp.subarray(8, 12).toString('ascii')).toBe('WEBP')
    },
  )

  it('downscales large images to fit inside 768x768 without cropping', async () => {
    const wide = await processCrestImage(await createPng(1600, 800), 'image/png')
    const tall = await processCrestImage(await createPng(800, 1600), 'image/png')

    if (wide.status !== 'processed' || tall.status !== 'processed') {
      throw new Error('Expected both images to be processed')
    }

    const wideMetadata = await sharp(wide.webp).metadata()
    const tallMetadata = await sharp(tall.webp).metadata()

    expect(wideMetadata.width).toBe(CREST_MAX_OUTPUT_DIMENSION)
    expect(wideMetadata.height).toBe(384)
    expect(tallMetadata.width).toBe(384)
    expect(tallMetadata.height).toBe(CREST_MAX_OUTPUT_DIMENSION)
  })

  it('does not enlarge images smaller than 768x768', async () => {
    const result = await processCrestImage(await createPng(120, 60), 'image/png')

    if (result.status !== 'processed') {
      throw new Error('Expected the image to be processed')
    }

    const metadata = await sharp(result.webp).metadata()
    expect(metadata.width).toBe(120)
    expect(metadata.height).toBe(60)
  })

  it('preserves alpha in the WebP output', async () => {
    const transparent = await createImage(64, 64, 0.25).png().toBuffer()
    const result = await processCrestImage(transparent, 'image/png')

    if (result.status !== 'processed') {
      throw new Error('Expected the image to be processed')
    }

    const metadata = await sharp(result.webp).metadata()
    const { data, info } = await sharp(result.webp)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })

    expect(metadata.hasAlpha).toBe(true)
    expect(info.channels).toBe(4)
    expect(data[3]).toBeGreaterThan(0)
    expect(data[3]).toBeLessThan(255)
  })

  it('rejects a declared Content-Type that does not match the magic bytes', async () => {
    const png = await createPng(40, 40)

    expect(await processCrestImage(png, 'image/jpeg')).toEqual({
      status: 'unsupported_image_type',
    })
    expect(await processCrestImage(png, 'image/gif')).toEqual({
      status: 'unsupported_image_type',
    })
  })

  it('rejects SVG and GIF input', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>',
    )
    const gif = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary')

    expect(await processCrestImage(svg, 'image/svg+xml')).toEqual({
      status: 'unsupported_image_type',
    })
    expect(await processCrestImage(svg, 'image/png')).toEqual({
      status: 'unsupported_image_type',
    })
    expect(await processCrestImage(gif, 'image/gif')).toEqual({
      status: 'unsupported_image_type',
    })
  })

  it('rejects input over 2 MiB before decoding', async () => {
    const oversized = Buffer.alloc(CREST_MAX_INPUT_BYTES + 1, 0x41)
    oversized.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)

    expect(await processCrestImage(oversized, 'image/png')).toEqual({
      status: 'image_too_large',
    })
  })

  it('rejects corrupt PNG data as invalid_image', async () => {
    const corrupt = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('not a png body'),
    ])
    const valid = await createPng(40, 40)
    const truncated = valid.subarray(0, 24)

    expect(await processCrestImage(corrupt, 'image/png')).toEqual({
      status: 'invalid_image',
    })
    expect(await processCrestImage(truncated, 'image/png')).toEqual({
      status: 'invalid_image',
    })
  })

  it('rejects animated WebP images as invalid_image', async () => {
    const frameA = await createPng(20, 10)
    const frameB = await sharp({
      create: {
        width: 20,
        height: 10,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer()
    const animated = await sharp([frameA, frameB], {
      join: { animated: true },
    })
      .webp()
      .toBuffer()

    expect(await sharp(animated).metadata().then((meta) => meta.pages)).toBe(2)
    expect(await processCrestImage(animated, 'image/webp')).toEqual({
      status: 'invalid_image',
    })
  })

  it('rejects dimensions above 4096 px', async () => {
    const wide = await createPng(4097, 8)
    const tall = await createPng(8, 4097)

    expect(await processCrestImage(wide, 'image/png')).toEqual({
      status: 'invalid_image',
    })
    expect(await processCrestImage(tall, 'image/png')).toEqual({
      status: 'invalid_image',
    })
  })

  it('applies EXIF orientation and strips metadata', async () => {
    const withExif = await createImage(80, 40)
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer()
    const inputMetadata = await sharp(withExif).metadata()

    expect(inputMetadata.orientation).toBe(6)
    expect(inputMetadata.exif).toBeDefined()

    const result = await processCrestImage(withExif, 'image/jpeg')

    if (result.status !== 'processed') {
      throw new Error('Expected the image to be processed')
    }

    const outputMetadata = await sharp(result.webp).metadata()
    expect(outputMetadata.width).toBe(40)
    expect(outputMetadata.height).toBe(80)
    expect(outputMetadata.exif).toBeUndefined()
    expect(outputMetadata.orientation).toBeUndefined()
  })
})
