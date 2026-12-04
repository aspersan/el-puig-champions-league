import { emitKeypressEvents } from 'node:readline'
import { hashPassword } from '../server/utils/password.ts'

const MIN_PASSWORD_LENGTH = 12
const stdin = process.stdin
const stdout = process.stdout
const stderr = process.stderr

let rawModeActive = false

function restoreTerminal() {
  if (rawModeActive) {
    rawModeActive = false

    try {
      if (stdin.isTTY) {
        stdin.setRawMode(false)
      }
    } catch {
      // The terminal may already be gone; there is nothing else to restore.
    }
  }

  try {
    if (stdin.isTTY) {
      stdin.pause()
    }
  } catch {
    // Ignore cleanup errors so the process can still exit.
  }
}

process.on('exit', restoreTerminal)

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    restoreTerminal()
    stderr.write('\nOperación cancelada.\n')
    process.exit(130)
  })
}

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    let value = ''
    let settled = false

    const cleanup = () => {
      stdin.off('keypress', onKeypress)
      stdin.off('error', onError)
      restoreTerminal()
    }

    const settle = (error, result) => {
      if (settled) {
        return
      }

      settled = true
      cleanup()
      stdout.write('\n')

      if (error) {
        reject(error)
        return
      }

      resolve(result)
    }

    const onError = (error) => {
      settle(error, '')
    }

    const onKeypress = (sequence, key) => {
      if (!key) {
        return
      }

      if (sequence === '\u0003' || (key.ctrl && key.name === 'c')) {
        if (settled) {
          return
        }

        settled = true
        cleanup()
        stdout.write('\n')
        process.exit(130)
      }

      if (key.name === 'return' || key.name === 'enter') {
        settle(null, value)
        return
      }

      if (key.name === 'backspace' || sequence === '\b' || sequence === '\u007f') {
        value = value.slice(0, -1)
        return
      }

      if (
        key.name === 'escape'
        || key.name === 'tab'
        || key.name === 'delete'
        || key.name === 'insert'
        || key.name === 'home'
        || key.name === 'end'
        || key.name === 'pageup'
        || key.name === 'pagedown'
        || key.name === 'up'
        || key.name === 'down'
        || key.name === 'left'
        || key.name === 'right'
      ) {
        return
      }

      if (key.ctrl || key.meta) {
        return
      }

      if (typeof sequence === 'string' && sequence >= ' ') {
        value += sequence
      }
    }

    stdout.write(prompt)

    try {
      stdin.setRawMode(true)
      rawModeActive = true
    } catch (error) {
      reject(error)
      return
    }

    stdin.on('keypress', onKeypress)
    stdin.on('error', onError)
    stdin.resume()
  })
}

async function main() {
  if (process.argv.length > 2) {
    stderr.write('Este comando no acepta la contraseña como argumento. Ejecuta "npm run auth:hash" y escríbela cuando se pida.\n')
    process.exitCode = 1
    return
  }

  if (!stdin.isTTY) {
    stderr.write('Este comando necesita una terminal interactiva (TTY).\n')
    process.exitCode = 1
    return
  }

  emitKeypressEvents(stdin)

  const password = await readHidden('Contraseña de administración: ')

  if (password.length < MIN_PASSWORD_LENGTH) {
    stderr.write(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres. Se recomienda una frase larga.\n`)
    process.exitCode = 1
    return
  }

  const confirmation = await readHidden('Repite la contraseña: ')

  if (password !== confirmation) {
    stderr.write('Las contraseñas no coinciden.\n')
    process.exitCode = 1
    return
  }

  const hash = await hashPassword(password)
  stdout.write(`ADMIN_PASSWORD_HASH=${hash}\n`)
}

try {
  await main()
} catch {
  stderr.write('No se pudo generar el hash.\n')
  process.exitCode = 1
} finally {
  restoreTerminal()
}
