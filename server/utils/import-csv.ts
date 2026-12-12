interface CsvRow {
  line: number
  cells: string[]
}

export class CsvSyntaxError extends Error {
  constructor(readonly line: number, readonly column: number) {
    super(`CSV incorrecto: fila ${line}, columna ${column}; revisa las comillas.`)
  }
}

export class CsvRecordLimitError extends Error {
  constructor(readonly line: number) {
    super('CSV record limit exceeded')
  }
}

export function parseImportCsv(text: string, maxRecords = Infinity): CsvRow[] {
  const rows: CsvRow[] = []
  let line = 1
  let rowLine = 1
  let cells: string[] = []
  let cell = ''
  let state: 'unquoted' | 'quoted' | 'closed' = 'unquoted'

  function finishCell() {
    cells.push(cell)
    cell = ''
    state = 'unquoted'
  }

  function finishRow() {
    finishCell()
    if (cells.length > 1 || cells[0]?.trim()) {
      if (rows.length >= maxRecords) throw new CsvRecordLimitError(rowLine)
      rows.push({ line: rowLine, cells })
    }
    cells = []
  }

  for (let index = text.startsWith('\uFEFF') ? 1 : 0; index < text.length; index++) {
    const character = text.charAt(index)
    const isNewline = character === '\r' || character === '\n'

    if (state === 'quoted') {
      if (character === '"') {
        if (text.charAt(index + 1) === '"') {
          cell += '"'
          index++
        } else {
          state = 'closed'
        }
      } else {
        cell += character
        if (isNewline) {
          if (character === '\r' && text.charAt(index + 1) === '\n') {
            cell += '\n'
            index++
          }
          line++
        }
      }
    } else if (isNewline) {
      finishRow()
      if (character === '\r' && text.charAt(index + 1) === '\n') index++
      line++
      rowLine = line
    } else if (character === ',') {
      finishCell()
    } else if (state === 'closed') {
      if (character !== ' ' && character !== '\t') {
        throw new CsvSyntaxError(line, cells.length + 1)
      }
    } else if (character === '"') {
      if (cell !== '') throw new CsvSyntaxError(line, cells.length + 1)
      state = 'quoted'
    } else {
      cell += character
    }
  }

  if (state === 'quoted') throw new CsvSyntaxError(rowLine, cells.length + 1)
  finishRow()
  return rows
}
