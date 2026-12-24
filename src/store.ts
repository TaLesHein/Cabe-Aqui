import { create } from 'zustand'
import type { DoorStates } from './model/openings'

export type Settings = { night: boolean; ceiling: boolean; dimensions: boolean; shadows: boolean }

type ViewerState = Settings & {
  /** Muda a cada pedido de "Visão geral"; a câmera reage à mudança. */
  overviewRequest: number
  doors: DoorStates
  set: (settings: Partial<Settings>) => void
  goToOverview: () => void
  setDoor: (id: string, open: boolean) => void
  /** Volta ao estado inicial ao trocar de apartamento. */
  resetView: () => void
}

export const useViewer = create<ViewerState>((set) => ({
  night: false,
  ceiling: false,
  dimensions: true,
  shadows: true,
  overviewRequest: 0,
  doors: {},
  set: (settings) => set(settings),
  goToOverview: () => set((s) => ({ overviewRequest: s.overviewRequest + 1 })),
  setDoor: (id, open) => set((s) => ({ doors: { ...s.doors, [id]: open } })),
  resetView: () => set({ doors: {} }),
}))
