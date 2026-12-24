const meters = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const formatNumber = (mm: number) => meters.format(mm / 1000)
const LONGEST = 30000
const UNITS = { m: 1000, cm: 10, mm: 1 }

/**
 * Lê uma medida como ela aparece numa planta e devolve mm: "3,56", "356" e "3560" são a mesma coisa.
 * Sem unidade, um número inteiro grande demais para metros só pode estar em centímetros ou milímetros.
 * Null quando não é uma medida possível; o mínimo padrão é o de um cômodo.
 */
export function parseMeters(text: string, min = 300, max = LONGEST): number | null {
  const match = /^\s*(\d{1,5}(?:[.,]\d{1,3})?)\s*(mm|cm|m)?\s*$/i.exec(text)
  if (!match) return null
  const value = Number(match[1].replace(',', '.'))
  const unit = match[2]?.toLowerCase() as keyof typeof UNITS | undefined
  const guesses = unit ? [UNITS[unit]] : /[.,]/.test(match[1]) ? [UNITS.m] : value >= 1000 ? [UNITS.mm] : [UNITS.m, UNITS.cm]
  return guesses.map((k) => Math.round(value * k)).find((mm) => mm >= min && mm <= Math.min(max, LONGEST)) ?? null
}

export const formatMeters = (mm: number) => `${formatNumber(mm)} m`
