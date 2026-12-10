export function initialsForTeam(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2)
    .map(word => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase('es-ES')
}
