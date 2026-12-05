export const SHIRT_COLORS = [
  { name: 'Rojo', hex: '#DC2626' },
  { name: 'Granate', hex: '#7F1D1D' },
  { name: 'Naranja', hex: '#F97316' },
  { name: 'Amarillo', hex: '#FACC15' },
  { name: 'Verde', hex: '#16A34A' },
  { name: 'Turquesa', hex: '#14B8A6' },
  { name: 'Celeste', hex: '#38BDF8' },
  { name: 'Azul', hex: '#2563EB' },
  { name: 'Azul marino', hex: '#1E3A8A' },
  { name: 'Morado', hex: '#7C3AED' },
  { name: 'Rosa', hex: '#EC4899' },
  { name: 'Blanco', hex: '#FFFFFF' },
  { name: 'Gris', hex: '#6B7280' },
  { name: 'Negro', hex: '#111827' },
] as const satisfies readonly { name: string; hex: string }[]

export type ShirtColor = (typeof SHIRT_COLORS)[number]['hex']

export function normalizeShirtColor(value: string): ShirtColor | null {
  const normalized = value.trim().toUpperCase()
  const color = SHIRT_COLORS.find(({ hex }) => hex === normalized)

  return color?.hex ?? null
}

export function shirtColorHexFromName(name: string): ShirtColor | null {
  const normalized = name.trim().toLowerCase()
  const color = SHIRT_COLORS.find(
    ({ name: colorName }) => colorName.toLowerCase() === normalized,
  )

  return color?.hex ?? null
}
