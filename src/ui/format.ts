const meters = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const formatNumber = (mm: number) => meters.format(mm / 1000)
/** "3,56", "3.56" ou "3,56 m" viram 3560 mm. Null quando não é uma medida possível; o mínimo padrão é o de um cômodo. */
export function parseMeters(text: string, min = 300): number | null {
  const match = /^\s*(\d{1,2})(?:[.,](\d{1,3}))?\s*m?\s*$/i.exec(text)
  if (!match) return null
  const mm = Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'))
  return mm >= min && mm <= 30000 ? mm : null
}

export const formatMeters = (mm: number) => `${formatNumber(mm)} m`
