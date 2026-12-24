import type { Furniture } from '../model/schema'
import { toMeters } from './units'

export type Finish =
  | 'wood' | 'lacquer' | 'metal' | 'screen' | 'sofa' | 'sheet' | 'blanket' | 'pillow' | 'rug' | 'seat'
  | 'stone' | 'steel' | 'ceramic' | 'glass' | 'mirror'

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
  return BUILDERS[item.type](toMeters(item.width), toMeters(item.depth), toMeters(item.height), item)
}

type Builder = (w: number, d: number, h: number, item: Furniture) => Part[]

/** Portas ou gavetas iguais, lado a lado, com a folga entre elas. */
function fronts(finish: Finish, count: number, w: number, y: Range, z: Range): Part[] {
  const width = w / count
  return Array.from({ length: count }, (_, i) =>
    part(finish, [i * width + GAP / 2, (i + 1) * width - GAP / 2], [y[0] + GAP / 2, y[1] - GAP / 2], z),
  )
}

/** Bancada com uma cuba funda de verdade: a pedra contorna o buraco e a cuba desce por ele. */
function counterWithBasin(
  counter: Finish, basin: Finish, size: { w: number; d: number }, top: Range, x: Range, z: Range, deep: number,
): Part[] {
  const { w, d } = size
  const wall = 0.01
  const [low, high] = [top[1] - deep, top[1] - 0.004]
  return [
    part(counter, [0, x[0]], top, [0, d]),
    part(counter, [x[1], w], top, [0, d]),
    part(counter, x, top, [0, z[0]]),
    part(counter, x, top, [z[1], d]),
    part(basin, x, [low, low + wall], z),
    part(basin, [x[0], x[0] + wall], [low + wall, high], z),
    part(basin, [x[1] - wall, x[1]], [low + wall, high], z),
    part(basin, [x[0] + wall, x[1] - wall], [low + wall, high], [z[0], z[0] + wall]),
    part(basin, [x[0] + wall, x[1] - wall], [low + wall, high], [z[1] - wall, z[1]]),
    // Ralo
    part('metal', [(x[0] + x[1]) / 2 - 0.025, (x[0] + x[1]) / 2 + 0.025], [low + wall, low + wall + 0.004],
      [(z[0] + z[1]) / 2 - 0.025, (z[0] + z[1]) / 2 + 0.025]),
  ]
}

const decor = (p: Part): Part => ({ ...p, decor: true })

/** Torneira de bancada: haste no fundo e bica para a frente. */
const faucet = (x: number, y: number, z: number, height: number, reach: number): Part[] => [
  decor(part('steel', [x - 0.012, x + 0.012], [y, y + height], [z, z + 0.024])),
  decor(part('steel', [x - 0.01, x + 0.01], [y + height - 0.02, y + height], [z, z + reach])),
]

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

  'sink-cabinet'(w, d, h) {
    const top = h - 0.03
    const bowl: Range = [w / 2 - 0.25, w / 2 + 0.25]
    return [
      part('metal', [0, w], [0, 0.1], [0, d - 0.08]),
      // O corpo para embaixo da cuba; as laterais e a frente fecham o resto
      part('lacquer', [0, w], [0.1, h - 0.2], [0, d - 0.04]),
      part('lacquer', [0, BOARD], [h - 0.2, top], [0, d - 0.04]),
      part('lacquer', [w - BOARD, w], [h - 0.2, top], [0, d - 0.04]),
      part('lacquer', [BOARD, w - BOARD], [h - 0.2, top], [d - 0.058, d - 0.04]),
      ...fronts('lacquer', Math.round(w / 0.4), w, [0.1, top - 0.03], [d - 0.04, d - 0.02]),
      ...counterWithBasin('stone', 'steel', { w, d }, [top, h], bowl, [d * 0.24, d * 0.84], 0.18),
      // Frontão de pedra na parede, acima da bancada
      decor(part('stone', [0, w], [h, h + 0.1], [0, 0.02])),
      ...faucet(w / 2, h, d * 0.1, 0.28, 0.2),
    ]
  },

  counter: (w, d, h) => [
    part('metal', [0, w], [0, 0.1], [0, d - 0.08]),
    part('lacquer', [0, w], [0.1, h - 0.03], [0, d - 0.04]),
    ...fronts('lacquer', Math.max(1, Math.round(w / 0.45)), w, [0.1, h - 0.06], [d - 0.04, d - 0.02]),
    part('stone', [0, w], [h - 0.03, h], [0, d]),
  ],

  'wall-cabinet'(w, d, h) {
    return [
      part('wood', [0, w], [0, h], [0, d - 0.02]),
      ...fronts('wood', Math.max(1, Math.round(w / 0.4)), w, [0, h], [d - 0.018, d]),
    ]
  },

  stove(w, d, h) {
    const burners = [0.27, 0.73].flatMap((x) => [0.27, 0.7].map((z) => [w * x, d * z]))
    const knobs = [0.14, 0.32, 0.5, 0.68, 0.86].map((x) => w * x)
    return [
      part('metal', [0.02, w - 0.02], [0, 0.06], [0.02, d - 0.05]),
      part('steel', [0, w], [0.06, h - 0.02], [0, d - 0.03]),
      part('screen', [0, w], [h - 0.02, h - 0.012], [0, d - 0.03]),
      ...burners.flatMap(([x, z]) => [
        part('metal', [x - 0.09, x + 0.09], [h - 0.012, h], [z - 0.008, z + 0.008]),
        part('metal', [x - 0.008, x + 0.008], [h - 0.012, h], [z - 0.09, z + 0.09]),
        part('steel', [x - 0.035, x + 0.035], [h - 0.012, h - 0.004], [z - 0.035, z + 0.035]),
      ]),
      // Forno: porta de vidro e puxador
      part('screen', [0.03, w - 0.03], [0.24, h - 0.16], [d - 0.03, d - 0.022]),
      part('metal', [0.05, w - 0.05], [h - 0.145, h - 0.125], [d - 0.03, d]),
      ...knobs.map((x) => part('metal', [x - 0.018, x + 0.018], [h - 0.085, h - 0.049], [d - 0.03, d - 0.005])),
    ]
  },

  hood: (w, d, h) => [
    part('steel', [0, w], [0.02, h], [0, d]),
    part('metal', [0.03, w - 0.03], [0, 0.02], [0.03, d - 0.03]),
  ],

  fridge(w, d, h) {
    // Duplex: congelador em cima
    const split = h * 0.7
    const door: Range = [d - 0.09, d - 0.03]
    return [
      part('metal', [0.02, w - 0.02], [0, 0.05], [0.03, d - 0.1]),
      part('steel', [0, w], [0.05, h], [0, d - 0.095]),
      part('steel', [0, w], [0.06, split - 0.005], door, 0.012),
      part('steel', [0, w], [split + 0.005, h], door, 0.012),
      part('metal', [0.04, 0.065], [split - 0.5, split - 0.06], [d - 0.03, d]),
      part('metal', [0.04, 0.065], [split + 0.06, split + 0.34], [d - 0.03, d]),
    ]
  },

  washer(w, d, h) {
    // Abre por cima; o painel fica no fundo
    const lid = h - 0.12
    return [
      part('metal', [0.03, w - 0.03], [0, 0.04], [0.03, d - 0.04]),
      part('ceramic', [0, w], [0.04, lid - 0.02], [0, d], 0.03),
      part('ceramic', [0, w], [lid - 0.06, h], [0, 0.14], 0.02),
      part('screen', [0.05, w - 0.05], [lid - 0.021, lid], [0.17, d - 0.05], 0.01),
      part('metal', [w * 0.3, w * 0.7], [h - 0.09, h - 0.03], [0.139, 0.145]),
    ]
  },

  'laundry-sink'(w, d, h) {
    const wall = 0.04
    const bottom = h - 0.32
    return [
      part('ceramic', [w * 0.32, w * 0.68], [0, bottom + 0.02], [0.02, 0.2], 0.02),
      part('ceramic', [0, w], [bottom, bottom + 0.05], [0, d]),
      part('ceramic', [0, wall], [bottom + 0.05, h], [0, d]),
      part('ceramic', [w - wall, w], [bottom + 0.05, h], [0, d]),
      part('ceramic', [wall, w - wall], [bottom + 0.05, h], [0, 0.1]),
      part('ceramic', [wall, w - wall], [bottom + 0.05, h], [d - wall, d]),
      ...faucet(w / 2, h + 0.12, 0, 0.03, 0.16),
    ]
  },

  toilet(w, d, h) {
    const seat = 0.42
    return [
      part('ceramic', [w * 0.22, w * 0.78], [0, 0.3], [0.08, d - 0.14], 0.05),
      part('ceramic', [0.01, w - 0.01], [0.22, seat - 0.02], [0.1, d - 0.01], 0.09),
      part('ceramic', [0, w], [seat - 0.02, seat + 0.02], [0.18, d], 0.02),
      // Caixa acoplada
      part('ceramic', [0.005, w - 0.005], [0.36, h - 0.03], [0, 0.18], 0.025),
      part('ceramic', [0, w], [h - 0.035, h - 0.005], [0, 0.19], 0.012),
      part('steel', [w / 2 - 0.025, w / 2 + 0.025], [h - 0.006, h], [0.07, 0.12]),
    ]
  },

  vanity(w, d, h) {
    // Gabinete suspenso, com cuba embutida na bancada
    const top = h - 0.04
    const bowl = Math.min(w - 0.1, 0.44)
    const x: Range = [(w - bowl) / 2, (w + bowl) / 2]
    return [
      part('wood', [0, w], [0.35, h - 0.15], [0, d - 0.03]),
      part('wood', [0, BOARD], [h - 0.15, top], [0, d - 0.03]),
      part('wood', [w - BOARD, w], [h - 0.15, top], [0, d - 0.03]),
      ...fronts('wood', 2, w, [0.35, top], [d - 0.03, d - 0.012]),
      ...counterWithBasin('ceramic', 'ceramic', { w, d }, [top, h], x, [0.1, d - 0.05], 0.13),
      ...faucet(w / 2, h, 0.04, 0.16, 0.13),
    ]
  },

  mirror: (w, d, h) => [
    part('metal', [0, w], [0, h], [0, d - 0.004]),
    part('mirror', [0.008, w - 0.008], [0.008, h - 0.008], [d - 0.004, d]),
  ],

  shower(w, d, h, { glassSide }) {
    const sheet = 0.008
    const bar = 0.03
    // Frente com uma folha fixa e outra de correr, uma atrás da outra
    const half = w / 2
    const parts = [
      part('stone', [0, w], [0, 0.03], [d - 0.05, d]),
      part('metal', [0, w], [h - bar, h], [d - 0.04, d]),
      part('glass', [0, half + 0.03], [0.03, h - bar], [d - 0.018, d - 0.018 + sheet]),
      part('glass', [half - 0.03, w], [0.03, h - bar], [d - 0.036, d - 0.036 + sheet]),
      part('metal', [half + 0.02, half + 0.035], [0.95, 1.15], [d - 0.02, d]),
      // Ralo e fundo, que dão ao box a sua medida inteira
      part('steel', [w / 2 - 0.05, w / 2 + 0.05], [0, 0.006], [d / 2 - 0.05, d / 2 + 0.05]),
      part('steel', [w / 2 - 0.04, w / 2 + 0.04], [1.0, 1.05], [0, 0.05]),
      // Chuveiro na parede do fundo, acima do vidro
      decor(part('steel', [w / 2 - 0.01, w / 2 + 0.01], [2.08, 2.1], [0, 0.3])),
      decor(part('steel', [w / 2 - 0.09, w / 2 + 0.09], [2.05, 2.08], [0.21, 0.39])),
    ]
    if (glassSide) {
      const at = (inset: number, size: number): Range =>
        glassSide === 'left' ? [inset, inset + size] : [w - inset - size, w - inset]
      parts.push(
        part('stone', at(0, 0.05), [0, 0.03], [0, d - 0.05]),
        part('glass', at(0.01, sheet), [0.03, h - bar], [0, d - 0.04]),
        part('metal', at(0, 0.04), [h - bar, h], [0, d - 0.04]),
      )
    }
    return parts
  },
}
