const meters = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const formatNumber = (mm: number) => meters.format(mm / 1000)
export const formatMeters = (mm: number) => `${formatNumber(mm)} m`
