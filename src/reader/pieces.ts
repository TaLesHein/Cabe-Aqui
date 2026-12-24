import { z } from 'zod'
import { blobs, type Mask } from './mask'

/**
 * Transforma o que a IA dos móveis pintou em peças: uma caixa em volta de cada mancha. A cor e o modelo do
 * desenho não importam, só o que é, onde está e que tamanho tem.
 */

export const KINDS = [
  'bed', 'nightstand', 'wardrobe', 'table', 'chair', 'sofa', 'tv', 'rug', 'counter', 'stove', 'fridge', 'washer', 'toilet', 'shower',
] as const
export type Kind = (typeof KINDS)[number]

/** Lados de uma caixa vista de cima: 0 em cima, 1 à direita, 2 embaixo, 3 à esquerda. */
export type Side = 0 | 1 | 2 | 3
export type Box = { x0: number; y0: number; x1: number; y1: number }
export type Found = {
  kind: Kind
  box: Box
  /** Para onde a frente aponta, quando o desenho mostra: a cama tem o travesseiro na cabeceira. */
  front?: Side
  /** Só na bancada: meio da cuba. */
  basin?: [number, number]
}

/** Uma peça lida, com os cantos em fração da foto: continua no lugar se a escala ou as paredes mudarem. */
export const pieceSchema = z.object({
  kind: z.enum(KINDS),
  corners: z.array(z.tuple([z.number(), z.number()])).length(4),
  front: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  basin: z.tuple([z.number(), z.number()]).optional(),
})
export type Piece = z.infer<typeof pieceSchema>

/** Números que a IA pinta, na ordem de `ia/moveis.py`. O travesseiro faz parte da cama, e a cuba, da bancada. */
const [PILLOW, BASIN] = [2, 11]
const PAINTED: Record<Kind, number[]> = {
  bed: [1, PILLOW], nightstand: [3], wardrobe: [4], table: [5], chair: [6], sofa: [7], tv: [8], rug: [9],
  counter: [10, BASIN], stove: [12], fridge: [13], washer: [14], toilet: [15], shower: [16],
}
/** Menor área de cada peça, em m². Mancha menor que isso é engano da pintura. */
const LEAST: Record<Kind, number> = {
  bed: 0.8, nightstand: 0.05, wardrobe: 0.25, table: 0.12, chair: 0.05, sofa: 0.25, tv: 0.04, rug: 0.6,
  counter: 0.1, stove: 0.1, fridge: 0.18, washer: 0.15, toilet: 0.1, shower: 0.35,
}
/** Quanto da caixa precisa estar pintado para ela ser uma peça só. Armário em L vira dois. */
const FILLED = 0.78
/** Linha da beira com menos que esta parte da linha mais cheia é rebarba. */
const FRINGE = 0.3
/** Antes de separar as partes, só um fio solto é rebarba: o braço de um armário em L também é estreito. */
const THREAD = 0.08
/** Estas nunca são separadas: mesa coberta por cadeiras e tapete embaixo do sofá têm falhas normais. */
const ONE_PIECE: Kind[] = ['table', 'rug', 'shower', 'chair', 'toilet']
/** Quanto de uma peça precisa estar dentro de outra para ser só um detalhe dela, como a cuba tomada por mesa. */
const INSIDE = 0.7
/** Banco comprido: uma cadeira para cada pessoa. */
const LONG_SEAT = 1.7

type Dots = [number, number][]

/** Caixa em volta dos pontos, sem as rebarbas. */
function boxOf(dots: Dots, fringe = FRINGE): Box {
  const span = (axis: 0 | 1) => {
    const count = new Map<number, number>()
    for (const p of dots) count.set(p[axis], (count.get(p[axis]) ?? 0) + 1)
    const most = Math.max(...count.values())
    const full = [...count].filter(([, n]) => n >= most * fringe).map(([at]) => at)
    return [Math.min(...full), Math.max(...full) + 1]
  }
  const [[x0, x1], [y0, y1]] = [span(0), span(1)]
  return { x0, y0, x1, y1 }
}

const sizeOf = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0)
const within = (b: Box, [x, y]: [number, number]) => x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1

/** Parte em dois, no corte que deixa menos vazio, enquanto a caixa tiver um pedaço grande sem nada. */
function boxes(dots: Dots, least: number, depth = 0): Box[] {
  if (dots.length < least) return []
  const whole = boxOf(dots, THREAD)
  if (depth === 2 || dots.length >= sizeOf(whole) * FILLED) return [boxOf(dots)]
  let [best, cut]: [number, [Dots, Dots] | null] = [sizeOf(whole) * 0.85, null]
  for (const axis of [0, 1] as const) {
    const [from, to] = axis === 0 ? [whole.x0, whole.x1] : [whole.y0, whole.y1]
    const step = Math.max(1, Math.round((to - from) / 24))
    for (let at = from + step; at < to; at += step) {
      const parts: [Dots, Dots] = [dots.filter((p) => p[axis] < at), dots.filter((p) => p[axis] >= at)]
      if (parts.some((p) => p.length < least)) continue
      const size = sizeOf(boxOf(parts[0], THREAD)) + sizeOf(boxOf(parts[1], THREAD))
      if (size < best) [best, cut] = [size, parts]
    }
  }
  return cut ? cut.flatMap((part) => boxes(part, least, depth + 1)) : [boxOf(dots)]
}

const middleOf = (dots: Dots): [number, number] =>
  [0, 1].map((k) => dots.reduce((sum, p) => sum + p[k] + 0.5, 0) / dots.length) as [number, number]

/** A cabeceira é o lado curto mais perto dos travesseiros; a frente é o outro. */
function bedFront(box: Box, pillows: Dots): Side | undefined {
  if (pillows.length < sizeOf(box) * 0.03) return undefined
  const [x, y] = middleOf(pillows)
  const [dx, dy] = [(x - box.x0) / (box.x1 - box.x0) - 0.5, (y - box.y0) / (box.y1 - box.y0) - 0.5]
  return Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? 2 : 0) : dx < 0 ? 1 : 3
}

const shared = (p: Box, q: Box) =>
  Math.max(0, Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0)) * Math.max(0, Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0))

/** Peças que é normal ver dentro de outra: tapete, cadeira embaixo da mesa e fogão embutido na bancada. */
const NESTED: Kind[] = ['rug', 'chair', 'stove']
const withoutDetails = (all: Found[]) => all.filter((p) => NESTED.includes(p.kind) ||
  !all.some((q) => q.kind !== 'rug' && sizeOf(q.box) > sizeOf(p.box) && shared(p.box, q.box) > sizeOf(p.box) * INSIDE))

function seats({ kind, box }: Found): Found[] {
  const [w, h] = [box.x1 - box.x0, box.y1 - box.y0]
  const n = Math.max(1, Math.round(Math.max(w, h) / Math.min(w, h) / 1.2))
  if (Math.max(w, h) < Math.min(w, h) * LONG_SEAT) return [{ kind, box }]
  return Array.from({ length: n }, (_, i) => ({ kind, box: w > h
    ? { ...box, x0: box.x0 + (w * i) / n, x1: box.x0 + (w * (i + 1)) / n }
    : { ...box, y0: box.y0 + (h * i) / n, y1: box.y0 + (h * (i + 1)) / n } }))
}

/** As peças de uma pintura feita com a planta de frente. `scale` são os mm de cada ponto. */
export function findPieces(mask: Mask, scale: number): Found[] {
  const all = KINDS.flatMap((kind) => {
    const { label, sizes } = blobs({ ...mask, data: mask.data.map((v) => (PAINTED[kind].includes(v) ? 1 : 0)) })
    const least = (LEAST[kind] * 1e6) / scale ** 2
    const groups = sizes.map((): Dots => [])
    label.forEach((id, i) => {
      if (id && sizes[id] >= least) groups[id].push([i % mask.width, Math.floor(i / mask.width)])
    })
    const isPainted = (value: number) => ([x, y]: [number, number]) => mask.data[y * mask.width + x] === value
    return groups.flatMap((dots) => {
      const found = ONE_PIECE.includes(kind) ? (dots.length > 0 ? [boxOf(dots)] : []) : boxes(dots, least)
      return found.map((box): Found => {
        const inBox = dots.filter((p) => within(box, p))
        if (kind === 'bed') return { kind, box, front: bedFront(box, inBox.filter(isPainted(PILLOW))) }
        const basin = kind === 'counter' ? inBox.filter(isPainted(BASIN)) : []
        return { kind, box, ...(basin.length > sizeOf(box) * 0.03 && { basin: middleOf(basin) }) }
      })
    })
  })
  return withoutDetails(all).flatMap((p) => (p.kind === 'chair' ? seats(p) : [p]))
}
