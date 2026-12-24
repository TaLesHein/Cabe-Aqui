const meters = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const formatMeters = (mm: number) => `${meters.format(mm / 1000)} m`
