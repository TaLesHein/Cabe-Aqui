import type { Furniture } from '../model/schema'
import { toMeters } from './units'

export type Finish =
  | 'wood' | 'lacquer' | 'metal' | 'screen' | 'sofa' | 'sheet' | 'blanket' | 'pillow' | 'rug' | 'seat'

/**
 * Uma peça do móvel, em metros. x vai da esquerda para a direita, y sobe do piso e
 * z vai do fundo (encostado na parede) até a frente. `round` arredonda estofados.
 */
export type Part = {
  finish: Finish
  size: [number, number, number]
  center: [number, number, number]
  round?: number
  /** Enfeite sobre o móvel, fora da medida dele. */
  decor?: boolean
}

/** Peça por limites: é mais fácil conferir as medidas assim do que por centro e tamanho. */
type Range = [number, number]
const part = (finish: Finish, x: Range, y: Range, z: Range, round?: number): Part => ({
  finish,
  size: [x[1] - x[0], y[1] - y[0], z[1] - z[0]],
  center: [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2],
  round,
})

const BOARD = 0.018
const PLINTH = 0.08
const GAP = 0.004

/** Todo móvel é montado dentro de largura × profundidade × altura do JSON, sem escala. */
export function furnitureParts(item: Furniture): Part[] {
  return BUILDERS[item.type](toMeters(item.width), toMeters(item.depth), toMeters(item.height))
}

type Builder = (w: number, d: number, h: number) => Part[]

const BUILDERS: Record<Furniture['type'], Builder> = {
  wardrobe(w, d, h) {
    // Portas de correr: não precisam de espaço na frente para abrir.
    const doors = w > 1.8 ? 3 : 2
    const door = w / doors
    const inner = d - 0.05
    const parts = [
      part('lacquer', [BOARD, w - BOARD], [PLINTH, h - BOARD], [0, inner]),
      part('metal', [0.02, w - 0.02], [0, PLINTH], [0, inner - 0.03]),
      part('wood', [0, w], [h - BOARD, h], [0, d]),
      part('wood', [0, BOARD], [0, h - BOARD], [0, d]),
      part('wood', [w - BOARD, w], [0, h - BOARD], [0, d]),
    ]
    for (let i = 0; i < doors; i++) {
      const x: Range = [Math.max(BOARD, i * door), Math.min(w - BOARD, (i + 1) * door)]
      const front = i % 2 ? d - 0.027 : d - 0.004
      parts.push(part(i % 2 ? 'wood' : 'lacquer', [x[0] + GAP, x[1] - 0.03], [PLINTH, h - BOARD - GAP], [front - 0.018, front]))
      parts.push(part('metal', [x[1] - 0.03, x[1] - GAP], [PLINTH, h - BOARD - GAP], [front - 0.018, front + 0.003]))
    }
    return parts
  },

  bed(w, d, h) {
    const back = 0.06
    const pillows = w > 1.2 ? 2 : 1
    const pillow = (w - 0.12) / pillows
    const parts = [
      part('wood', [0, w], [0.05, h], [0, back]),
      part('wood', [0, w], [0.06, 0.3], [back, d]),
      part('sheet', [0.02, w - 0.02], [0.3, 0.54], [back, d - 0.02], 0.05),
      part('blanket', [0.005, w - 0.005], [0.4, 0.57], [back + 0.75, d - 0.005], 0.04),
    ]
    for (let i = 0; i < pillows; i++) {
      const x = 0.06 + i * pillow
      parts.push(part('pillow', [x + 0.03, x + pillow - 0.03], [0.53, 0.66], [back + 0.05, back + 0.48], 0.055))
    }
    return parts
  },

  nightstand(w, d, h) {
    const middle = (0.12 + h - BOARD) / 2
    return [
      part('wood', [0, w], [0.12, h], [0, d - 0.02]),
      part('lacquer', [GAP, w - GAP], [0.12 + GAP, middle - GAP], [d - 0.02, d]),
      part('lacquer', [GAP, w - GAP], [middle + GAP, h - BOARD - GAP], [d - 0.02, d]),
      part('metal', [0.03, w - 0.03], [0, 0.12], [0.03, d - 0.05]),
    ]
  },

  desk(w, d, h) {
    const drawers = 0.36
    return [
      part('wood', [0, w], [h - 0.03, h], [0, d]),
      part('wood', [0, 0.03], [0, h - 0.03], [0, d]),
      part('lacquer', [w - drawers, w], [0.06, h - 0.03], [0, d - 0.04]),
      ...[0, 1, 2].map((i) => {
        const step = (h - 0.09) / 3
        return part('lacquer', [w - drawers + GAP, w - GAP], [0.06 + i * step + GAP, 0.06 + (i + 1) * step - GAP], [d - 0.04, d - 0.02])
      }),
      // Notebook
      { ...part('metal', [w * 0.18, w * 0.18 + 0.32], [h, h + 0.015], [d * 0.4, d * 0.4 + 0.22]), decor: true },
      { ...part('screen', [w * 0.18, w * 0.18 + 0.32], [h + 0.015, h + 0.22], [d * 0.4 - 0.012, d * 0.4]), decor: true },
    ]
  },

  chair(w, d, h) {
    const leg = 0.03
    const legs = [[0, 0], [w - leg, 0], [0, d - leg], [w - leg, d - leg]].map(([x, z]) =>
      part('wood', [x, x + leg], [0, 0.43], [z, z + leg]),
    )
    return [
      ...legs,
      part('seat', [0, w], [0.42, 0.47], [0, d], 0.02),
      part('wood', [0, leg], [0.43, h], [0, leg]),
      part('wood', [w - leg, w], [0.43, h], [0, leg]),
      part('seat', [0.01, w - 0.01], [h - 0.28, h], [0.005, 0.045], 0.018),
    ]
  },

  sofa(w, d, h) {
    const arm = 0.14
    const seat = (w - arm * 2) / 2
    return [
      part('metal', [0.06, w - 0.06], [0, 0.1], [0.06, d - 0.08]),
      part('sofa', [0, w], [0.1, 0.28], [0, d], 0.03),
      part('sofa', [0, w], [0.2, h - 0.08], [0, 0.2], 0.05),
      part('sofa', [0, arm], [0.1, 0.58], [0, d], 0.05),
      part('sofa', [w - arm, w], [0.1, 0.58], [0, d], 0.05),
      ...[0, 1].flatMap((i) => {
        const x: Range = [arm + i * seat + GAP, arm + (i + 1) * seat - GAP]
        return [part('sofa', x, [0.27, 0.44], [0.18, d - 0.01], 0.05), part('sofa', x, [0.42, h], [0.16, 0.34], 0.06)]
      }),
    ]
  },

  tv(w, d, h) {
    return [
      part('metal', [0, w], [0, h], [0, d - 0.004]),
      part('screen', [0.008, w - 0.008], [0.012, h - 0.008], [d - 0.004, d]),
    ]
  },

  'tv-panel'(w, d, h) {
    const tvWidth = Math.min(w - 0.08, 1.1)
    const tvHeight = tvWidth * 0.575
    const x = (w - tvWidth) / 2
    const slats = Math.floor(w / 0.06)
    return [
      part('wood', [0, w], [0.25, h], [0, 0.02]),
      ...Array.from({ length: slats }, (_, i) => {
        const at = (i + 0.5) * (w / slats)
        return part('wood', [at - 0.018, at + 0.018], [0.6, h], [0.02, 0.035])
      }),
      part('metal', [x, x + tvWidth], [0.95, 0.95 + tvHeight], [0.035, 0.08]),
      part('screen', [x + 0.008, x + tvWidth - 0.008], [0.962, 0.942 + tvHeight], [0.08, 0.084]),
      // Rack suspenso
      part('wood', [0, w], [0.25, 0.6], [0.02, d - 0.02]),
      part('lacquer', [GAP, w / 2 - GAP], [0.255, 0.58], [d - 0.02, d]),
      part('lacquer', [w / 2 + GAP, w - GAP], [0.255, 0.58], [d - 0.02, d]),
    ]
  },

  'dining-table'(w, d, h) {
    const leg = 0.05
    return [
      part('wood', [0, w], [h - 0.035, h], [0, d]),
      ...[[0.04, 0.04], [w - 0.04 - leg, 0.04], [0.04, d - 0.04 - leg], [w - 0.04 - leg, d - 0.04 - leg]].map(([x, z]) =>
        part('metal', [x, x + leg], [0, h - 0.035], [z, z + leg]),
      ),
    ]
  },

  rug: (w, d, h) => [part('rug', [0, w], [0.004, h], [0, d])],
}
