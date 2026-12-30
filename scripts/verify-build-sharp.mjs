import { createRequire } from 'node:module'
import { rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const projectRoot = process.cwd()
const outputServerDir = resolve(projectRoot, '.output/server')
const failureMessage =
  'Error: sharp no se carga o no codifica WebP desde la salida compilada; las subidas de escudos fallarán.'

function isWebp(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  )
}

async function verifyFactory(label, sharp) {
  if (typeof sharp !== 'function') {
    throw new Error(`${label}: sharp no exporta una función`)
  }

  const webp = await sharp({
    create: {
      width: 8,
      height: 8,
      channels: 4,
      background: { r: 255, g: 0, b: 0, alpha: 1 },
    },
  })
    .webp({ quality: 80 })
    .toBuffer()

  if (!isWebp(webp)) {
    throw new Error(`${label}: el resultado no es un WebP válido`)
  }
}

async function loadWithDynamicImport() {
  const importerPath = join(
    outputServerDir,
    `.verify-sharp-import-${process.pid}.mjs`,
  )

  await writeFile(
    importerPath,
    "const sharp = await import('sharp')\nexport default sharp.default\n",
    'utf8',
  )

  try {
    const { default: sharp } = await import(
      `${pathToFileURL(importerPath).href}?t=${Date.now()}`
    )

    return sharp
  } finally {
    await rm(importerPath, { force: true })
  }
}

function loadWithRequire() {
  const requireFromOutput = createRequire(
    join(outputServerDir, 'package.json'),
  )

  return requireFromOutput('sharp')
}

try {
  const importedSharp = await loadWithDynamicImport()
  await verifyFactory('import()', importedSharp)

  const requiredSharp = loadWithRequire()
  await verifyFactory('require()', requiredSharp)

  console.log(
    'sharp verificado desde .output: import() y require() codifican WebP.',
  )
} catch (error) {
  const detail = error instanceof Error ? error.message : String(error)
  console.error(failureMessage)
  console.error(`Detalle: ${detail}`)
  process.exitCode = 1
}
