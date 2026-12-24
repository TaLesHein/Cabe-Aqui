import type { Tool } from './PlanOverlay'

export type Step = 'scale' | 'walls' | 'doors' | 'windows' | 'rooms' | 'dimensions'

/** A ordem em que se desenha uma planta e as ferramentas de cada passo; a primeira já vem escolhida. */
export const STEPS: { step: Step; name: string; tools: Tool[] }[] = [
  { step: 'scale', name: 'Escala', tools: ['fit'] },
  { step: 'walls', name: 'Paredes', tools: ['wall', 'select', 'erase'] },
  { step: 'doors', name: 'Portas', tools: ['door', 'sliding-door', 'select', 'erase'] },
  { step: 'windows', name: 'Janelas', tools: ['window', 'select', 'erase'] },
  { step: 'rooms', name: 'Cômodos', tools: ['room', 'select', 'erase'] },
  { step: 'dimensions', name: 'Medidas', tools: [] },
]
