import { create } from 'zustand'
import type { DoorStates } from './model/openings'

export type Settings = { night: boolean; ceiling: boolean; dimensions: boolean; shadows: boolean; furniture: boolean; surroundings: boolean; passThrough: boolean }

type ViewerState = Settings & {
  /** Andar do apartamento; zero é o térreo. */
  floor: number
  mode: 'orbit' | 'walk'
  /** Cômodo em que o caminhar começa; null começa na porta de entrada. */
  startRoom: string | null
  /** Muda a cada pedido de câmera; pedir a mesma vista duas vezes também conta. */
  cameraRequest: number
  /** Nome do cômodo em que a pessoa está, para a barra inferior. */
  roomName: string | null
  doors: DoorStates
  /** A pessoa já andou alguma vez: a explicação de como caminhar não precisa mais aparecer. */
  hasWalked: boolean
  set: (settings: Partial<Settings>) => void
  setFloor: (floor: number) => void
  goToOverview: () => void
  walkTo: (room: string | null) => void
  setRoomName: (name: string | null) => void
  setDoor: (id: string, open: boolean) => void
  setHasWalked: () => void
  /** Volta ao estado inicial ao trocar de apartamento. */
  resetView: () => void
}

export const useViewer = create<ViewerState>((set) => ({
  night: false,
  ceiling: false,
  dimensions: true,
  shadows: true,
  furniture: true,
  surroundings: true,
  passThrough: false,
  floor: 0,
  mode: 'orbit',
  startRoom: null,
  cameraRequest: 0,
  roomName: null,
  doors: {},
  hasWalked: false,
  set: (settings) => set(settings),
  setFloor: (floor) => set({ floor }),
  // O teto sai antes de a câmera atravessá-lo; ao chegar no cômodo, ele volta.
  goToOverview: () => set((s) => ({ mode: 'orbit', ceiling: false, roomName: null, cameraRequest: s.cameraRequest + 1 })),
  walkTo: (startRoom) => set((s) => ({ mode: 'walk', startRoom, ceiling: false, cameraRequest: s.cameraRequest + 1 })),
  setRoomName: (roomName) => set({ roomName }),
  setDoor: (id, open) => set((s) => ({ doors: { ...s.doors, [id]: open } })),
  setHasWalked: () => set({ hasWalked: true }),
  resetView: () => set({ mode: 'orbit', ceiling: false, roomName: null, doors: {} }),
}))

/** O andar que a cena mostra: sem o entorno, o apartamento volta para o chão. */
export const useFloor = () => useViewer((s) => (s.surroundings ? s.floor : 0))
