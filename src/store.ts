import { create } from 'zustand'

export type Settings = { night: boolean; ceiling: boolean; dimensions: boolean; shadows: boolean }

type ViewerState = Settings & {
  /** Muda a cada pedido de "Visão geral"; a câmera reage à mudança. */
  overviewRequest: number
  set: (settings: Partial<Settings>) => void
  goToOverview: () => void
}

export const useViewer = create<ViewerState>((set) => ({
  night: false,
  ceiling: false,
  dimensions: true,
  shadows: true,
  overviewRequest: 0,
  set: (settings) => set(settings),
  goToOverview: () => set((s) => ({ overviewRequest: s.overviewRequest + 1 })),
}))
