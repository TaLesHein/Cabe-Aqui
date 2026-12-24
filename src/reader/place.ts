import { clearDistance, covers, freeArea, wallFootprint } from '../model/geometry'
import { projection, unprojection } from '../model/projection'
import type { Furniture, Point, Project, Room, Wall } from '../model/schema'
import type { Box, Kind, Piece, Side } from './pieces'
import type { Reading } from './reading'

/**
 * Prende cada peça lida à parede atrás dela, no formato dos móveis prontos do site. O tamanho é o do desenho,
 * mas dentro do que existe de verdade: um folheto pode desenhar uma cama de 1,60 m de comprimento.
 */

type Range = [least: number, most: number]
type Shape = { type: Furniture['type']; name: string; width: Range; depth: Range; height: number; elevation?: number }

/** Distância em que a peça já conta como encostada: o desenho sempre deixa uma folga. */
const TOUCHING = 180
/** Lados quase iguais não dizem para onde a peça está virada. */
const SQUARE = 1.25
const DOUBLE_BED = 1150
/** Peças a menos disto uma da outra estão em fila, lado a lado. */
const IN_A_ROW = 250
const OUTWARD: Record<Side, Point> = { 0: [0, -1], 1: [1, 0], 2: [0, 1], 3: [-1, 0] }
const SIDES: Side[] = [0, 1, 2, 3]
const opposite = (s: Side) => ((s + 2) % 4) as Side
const clamp = (v: number, [least, most]: Range) => Math.round(Math.max(least, Math.min(most, v)))

const centerOf = (b: Box): Point => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]
/** Largura e profundidade da caixa para quem está com as costas no lado `back`. */
const sizeFrom = (b: Box, back: Side) => (back % 2 === 0 ? [b.x1 - b.x0, b.y1 - b.y0] : [b.y1 - b.y0, b.x1 - b.x0])
const gapBetween = (p: Box, q: Box) =>
  Math.hypot(Math.max(0, q.x0 - p.x1, p.x0 - q.x1), Math.max(0, q.y0 - p.y1, p.y0 - q.y1))
/** De que lado de `b` o ponto está. */
function sideToward(b: Box, [x, y]: Point): Side {
  const [cx, cy] = centerOf(b)
  const [dx, dy] = [(x - cx) / (b.x1 - b.x0), (y - cy) / (b.y1 - b.y0)]
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0
}

type Seen = { kind: Kind; box: Box; front?: Side; basin?: Point }

/** As peças em mm na planta, pela escala de agora. */
export function piecesOnPlan({ anchors, pieces = [] }: Reading): Seen[] {
  const toPlan = unprojection(anchors.map((a) => a.plan), anchors.map((a) => a.image))
  if (!toPlan) return []
  return pieces.map(({ kind, corners, front, basin }) => {
    const points = corners.map((c) => toPlan(c as Point))
    // Cada lado é a média das duas pontas: a foto pode ter ficado um pouco torta.
    const box = {
      x0: (points[0][0] + points[3][0]) / 2, y0: (points[0][1] + points[1][1]) / 2,
      x1: (points[1][0] + points[2][0]) / 2, y1: (points[2][1] + points[3][1]) / 2,
    }
    return { kind, box, front, basin: basin && toPlan(basin as Point) }
  })
}

/** O caminho contrário: das peças achadas na planta para a foto. */
export function toPhoto(seen: Seen[], anchors: Reading['anchors']): Piece[] {
  const project = projection(anchors.map((a) => a.plan), anchors.map((a) => a.image))
  if (!project) return []
  return seen.map(({ kind, box: { x0, y0, x1, y1 }, front, basin }) => ({
    kind,
    corners: ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Point[]).map(project),
    ...(front !== undefined && { front }),
    ...(basin && { basin: project(basin) }),
  }))
}

/** Paredes deitadas ou em pé, com a direção em que cada uma corre. */
type Straight = { wall: Wall; axis: 0 | 1; line: number; from: number; to: number }
const straightWalls = (project: Project): Straight[] => project.walls.flatMap((wall) => {
  const axis = wall.a[1] === wall.b[1] ? 0 : wall.a[0] === wall.b[0] ? 1 : null
  if (axis === null) return []
  const ends = [wall.a[axis], wall.b[axis]]
  return [{ wall, axis, line: wall.a[1 - axis], from: Math.min(...ends), to: Math.max(...ends) }]
})

type Backed = { wall: Wall; axis: 0 | 1; gap: number }

/** A primeira parede de um lado da caixa, e a que distância está. Negativa se o desenho invade a parede. */
function wallBehind(walls: Straight[], b: Box, side: Side): Backed | null {
  const axis = side % 2 === 0 ? 0 : 1
  const at = centerOf(b)
  const edge = { 0: b.y0, 1: b.x1, 2: b.y1, 3: b.x0 }[side]
  const way = side === 1 || side === 2 ? 1 : -1
  return walls
    .filter((w) => w.axis === axis && at[axis] > w.from - w.wall.thickness && at[axis] < w.to + w.wall.thickness &&
      (w.line - at[1 - axis]) * way > 0)
    .map((w): Backed => ({ wall: w.wall, axis, gap: (w.line - edge) * way - w.wall.thickness / 2 }))
    .sort((p, q) => p.gap - q.gap)[0] ?? null
}

/** O lado das costas: o que encosta na parede, com a peça virada para onde há mais espaço. */
function backOf(seen: Seen, all: Seen[], walls: Straight[], footprints: Point[][]): Side {
  const { kind, box, front } = seen
  if (front !== undefined) return opposite(front)
  const nearest = (kinds: Kind[], reach: number) => all
    .filter((s) => s !== seen && kinds.includes(s.kind) && gapBetween(s.box, box) <= reach)
    .sort((p, q) => gapBetween(p.box, box) - gapBetween(q.box, box))[0]
  if (kind === 'chair') {
    const table = nearest(['table', 'counter'], 500)
    if (table) return opposite(sideToward(box, nearestPoint(table.box, centerOf(box))))
  }
  const tv = kind === 'sofa' ? nearest(['tv'], 5000) : undefined
  // Fogão e geladeira ficam em fila com a bancada: ninguém os usa de frente para o vizinho.
  const isBlocked = (side: Side) => all.some((s) => s !== seen && s.kind !== 'rug' && s.kind !== 'chair' &&
    gapBetween(s.box, box) < IN_A_ROW && sideToward(box, nearestPoint(s.box, centerOf(box))) === side)
  const isDeep = kind === 'bed' || kind === 'toilet'
  const score = (side: Side) => {
    const [width, depth] = sizeFrom(box, side)
    const gap = wallBehind(walls, box, side)?.gap ?? 5000
    const ratio = isDeep ? width / depth : depth / width
    const free = clearDistance(centerOf(box), OUTWARD[opposite(side)], footprints)
    const facesTv = tv ? (sideToward(box, centerOf(tv.box)) === opposite(side) ? -1500 : 0) : 0
    return Math.max(0, gap - TOUCHING) + (ratio > SQUARE ? 600 * ratio : 0) + (isBlocked(opposite(side)) ? 1500 : 0) - Math.min(free, 2000) / 10 + facesTv
  }
  return SIDES.map((side) => ({ side, cost: score(side) })).sort((p, q) => p.cost - q.cost)[0].side
}

const nearestPoint = (b: Box, [x, y]: Point): Point => [Math.max(b.x0, Math.min(b.x1, x)), Math.max(b.y0, Math.min(b.y1, y))]

/** Que móvel do site mostra a peça, pelo tamanho dela e pelo cômodo. */
function shapeOf(seen: Seen, back: Side, all: Seen[], room: Room): Shape {
  const [width, depth] = sizeFrom(seen.box, back)
  const count = (kind: Kind, reach: number) => all.filter((s) => s.kind === kind && gapBetween(s.box, seen.box) <= reach).length
  switch (seen.kind) {
    case 'bed':
      return { type: 'bed', name: width > DOUBLE_BED ? 'Cama de casal' : 'Cama de solteiro',
        width: width > DOUBLE_BED ? [1380, 1930] : [780, 1100], depth: [1880, 2080], height: 1000 }
    case 'nightstand': return { type: 'nightstand', name: 'Criado-mudo', width: [350, 700], depth: [300, 500], height: 500 }
    case 'wardrobe': return { type: 'wardrobe', name: 'Guarda-roupa', width: [500, 4500], depth: [400, 650], height: 2400 }
    case 'chair': return { type: 'chair', name: 'Cadeira', width: [400, 520], depth: [400, 520], height: 850 }
    case 'sofa': return { type: 'sofa', name: width < 1150 ? 'Poltrona' : 'Sofá', width: [650, 3400], depth: [700, 1000], height: 800 }
    case 'tv': return depth < 200
      ? { type: 'tv', name: 'TV', width: [700, 1500], depth: [50, 80], height: 560, elevation: 1100 }
      : { type: 'tv-panel', name: 'Painel de TV com rack', width: [900, 3000], depth: [300, 450], height: 2100 }
    case 'rug': return { type: 'rug', name: 'Tapete', width: [600, 4000], depth: [500, 4000], height: 10 }
    case 'stove': return { type: 'stove', name: 'Fogão', width: [480, 800], depth: [500, 650], height: 900 }
    case 'fridge': return { type: 'fridge', name: 'Geladeira', width: [550, 900], depth: [600, 750], height: 1740 }
    case 'washer': return { type: 'washer', name: 'Máquina de lavar', width: [560, 700], depth: [560, 700], height: 1050 }
    case 'toilet': return { type: 'toilet', name: 'Vaso sanitário', width: [360, 420], depth: [580, 700], height: 780 }
    case 'shower': return { type: 'shower', name: 'Box', width: [700, 2200], depth: [700, 1300], height: 1900 }
    case 'table': {
      const chairs = count('chair', 250)
      if (chairs === 0 && count('sofa', 1500) > 0 && Math.max(width, depth) < 1100) {
        return { type: 'dining-table', name: 'Mesa de centro', width: [400, 1100], depth: [350, 900], height: 380 }
      }
      return chairs < 2 && Math.min(width, depth) < 700
        ? { type: 'desk', name: 'Escrivaninha', width: [700, 2400], depth: [400, 700], height: 750 }
        : { type: 'dining-table', name: 'Mesa', width: [600, 2800], depth: [600, 2800], height: 750 }
    }
    case 'counter': {
      if (!seen.basin) return { type: 'counter', name: 'Bancada', width: [200, 4500], depth: [300, 750], height: 900 }
      if (room.type === 'bathroom') return { type: 'vanity', name: 'Bancada com cuba', width: [400, 2400], depth: [320, 600], height: 850 }
      return width < 720 && (room.type === 'laundry' || count('washer', 900) > 0)
        ? { type: 'laundry-sink', name: 'Tanque', width: [450, 700], depth: [430, 600], height: 850 }
        : { type: 'sink-cabinet', name: 'Gabinete da pia', width: [600, 2400], depth: [450, 700], height: 900 }
    }
  }
}

/** O que cada cômodo não tem. Uma mancha dessas nele é engano da pintura. */
const OUT_OF_PLACE: Partial<Record<Room['type'], Kind[]>> = {
  bathroom: ['bed', 'nightstand', 'table', 'chair', 'sofa', 'tv', 'stove', 'fridge'],
  bedroom: ['stove', 'fridge', 'washer', 'toilet', 'shower'],
  living: ['toilet', 'shower'],
  kitchen: ['bed', 'nightstand', 'toilet', 'shower', 'tv'],
  laundry: ['bed', 'nightstand', 'toilet', 'shower', 'sofa', 'tv'],
  balcony: ['bed', 'nightstand', 'wardrobe', 'toilet', 'shower', 'tv'],
}

/** Largura do gabinete em volta da cuba; o resto de uma bancada comprida é só bancada. */
const SINK = 1000
const LEAST_COUNTER = 200

/** Separa a bancada comprida em volta da cuba e do fogão embutido nela. */
function splitCounters(all: Seen[]): Seen[] {
  return all.flatMap((c) => {
    if (c.kind !== 'counter') return [c]
    const { box, basin } = c
    const [low, high, axis] = box.x1 - box.x0 >= box.y1 - box.y0 ? ['x0', 'x1', 0] as const : ['y0', 'y1', 1] as const
    // Trechos ao longo da bancada que são de outra peça.
    const taken = all.filter((s) => s.kind === 'stove' && gapBetween(s.box, box) === 0).map((s): Range => [s.box[low], s.box[high]])
    if (basin && box[high] - box[low] > SINK * 1.3) taken.push([basin[axis] - SINK / 2, basin[axis] + SINK / 2])
    const free = taken.reduce<Range[]>((parts, [from, to]) =>
      parts.flatMap(([p, q]): Range[] => (to <= p || from >= q ? [[p, q]] : [[p, from], [to, q]])), [[box[low], box[high]]])
    const parts = free.filter(([p, q]) => q - p >= LEAST_COUNTER)
      .map(([p, q]): Seen => ({ kind: 'counter', box: { ...box, [low]: p, [high]: q } }))
    if (!basin) return parts
    const at = basin[axis]
    const own = parts.find(({ box: b }) => at >= b[low] && at <= b[high])
    if (own) return parts.map((p) => (p === own ? { ...p, basin } : p))
    // O gabinete não passa da ponta da bancada nem entra no fogão.
    const stoves = taken.slice(0, -1).filter(([p, q]) => q <= at || p >= at)
    const from = Math.max(box[low], at - SINK / 2, ...stoves.filter(([, q]) => q <= at).map(([, q]) => q))
    const to = Math.min(box[high], at + SINK / 2, ...stoves.filter(([p]) => p >= at).map(([p]) => p))
    return [...parts, { kind: 'counter' as const, box: { ...box, [low]: from, [high]: to }, basin }]
  })
}

/** Nem o folheto mais apertado desenha uma cama mais curta que isto. */
const SHORTEST_BED = 1450
/** Abaixo disto, o que parecia um box na sala nem mesa é. */
const LEAST_TABLE = 600

/** Trocas que o cômodo denuncia: visto de cima, o vaso parece uma cadeira, e um tampo de vidro, um box. */
function rename(seen: Seen, room: Room | undefined): Seen[] {
  const [short, long] = [seen.box.x1 - seen.box.x0, seen.box.y1 - seen.box.y0].sort((p, q) => p - q)
  if (seen.kind === 'bed' && long < SHORTEST_BED) return []
  if (seen.kind === 'chair' && room?.type === 'bathroom') return [{ ...seen, kind: 'toilet' }]
  if (seen.kind === 'shower' && (room?.type === 'living' || room?.type === 'kitchen') && short >= LEAST_TABLE) return [{ ...seen, kind: 'table' }]
  return [seen]
}

/** Uma tira fina em cima da janela é o trilho ou a cortina dela, e não uma TV. */
const isRail = (project: Project, { type, wall, offset, width }: Furniture) => type === 'tv' &&
  project.openings.some((o) => o.type === 'window' && o.wall === wall && o.offset < offset + width && offset < o.offset + o.width)

/** Os móveis lidos, cada um preso à parede de trás. Ainda sem conferir se um esbarra no outro. */
export function placePieces(reading: Reading): Furniture[] {
  const { project } = reading
  const areas = project.rooms.map((room) => ({ room, area: freeArea(project, room.point) ?? [] }))
  const roomAt = (at: Point): Room | undefined => {
    const distance = ({ point }: Room) => Math.hypot(point[0] - at[0], point[1] - at[1])
    return areas.filter(({ area }) => covers(area, at)).map((a) => a.room).sort((p, q) => distance(p) - distance(q))[0]
  }
  const all = splitCounters(piecesOnPlan(reading).flatMap((s) => rename(s, roomAt(centerOf(s.box)))))
  const walls = straightWalls(project)
  const footprints = [...project.walls, ...project.dividers].map((w) => wallFootprint(w, project.walls))
  const sizeOf = ({ box: b }: Seen) => (b.x1 - b.x0) * (b.y1 - b.y0)
  // De cima, geladeira e lavadora são dois quadrados claros. A maior é a geladeira.
  const fridge = all.filter((s) => s.kind === 'fridge').sort((p, q) => sizeOf(q) - sizeOf(p))[0]
  const names = new Map<string, number>()

  return all.flatMap((seen, i): Furniture[] => {
    const at = centerOf(seen.box)
    const room = roomAt(at)
    if (!room || OUT_OF_PLACE[room.type]?.includes(seen.kind) || (seen.kind === 'fridge' && seen !== fridge)) return []
    const back = backOf(seen, all, walls, footprints)
    const behind = wallBehind(walls, seen.box, back)
    if (!behind) return []
    const { type, name, height, elevation = 0, ...limits } = shapeOf(seen, back, all, room)
    const [drawnWidth, drawnDepth] = sizeFrom(seen.box, back)
    const [width, depth] = [clamp(drawnWidth, limits.width), clamp(drawnDepth, limits.depth)]
    const { wall, axis, gap } = behind

    // Ao longo da parede, o meio da peça fica onde estava, ou ela encosta na parede do lado se já quase encostava.
    let middle = at[axis]
    for (const side of [axis === 0 ? 3 : 0, axis === 0 ? 1 : 2] as Side[]) {
      const beside = wallBehind(walls, seen.box, side)
      if (beside && Math.abs(beside.gap) < TOUCHING / 2 && type !== 'chair') {
        const way = side === 1 || side === 2 ? 1 : -1
        middle = centerOf(seen.box)[axis] + way * ((drawnWidth - width) / 2 + beside.gap)
      }
    }
    const forward = wall.b[axis] > wall.a[axis]
    const offset = (forward ? middle - wall.a[axis] : wall.a[axis] - middle) - width / 2
    const [ox, oy] = OUTWARD[opposite(back)]
    const [ax, ay] = [Math.sign(wall.b[0] - wall.a[0]), Math.sign(wall.b[1] - wall.a[1])]
    const item: Furniture = {
      id: `lido-${i + 1}`, type, name, wall: wall.id,
      side: ox === ay && oy === -ax ? 'left' : 'right',
      offset: Math.round(offset),
      distance: gap < TOUCHING && type !== 'chair' && type !== 'rug' ? 0 : Math.max(0, Math.round(gap)),
      elevation, facing: 'away', width, depth, height,
      ...(type === 'shower' && glassSide(walls, seen.box, back)),
    }
    if (isRail(project, item)) return []
    const number = (names.get(name) ?? 0) + 1
    names.set(name, number)
    return [number > 1 ? { ...item, name: `${name} ${number}` } : item]
  })
}

/** Box de canto: o lado sem parede também é de vidro. */
function glassSide(walls: Straight[], box: Box, back: Side): Pick<Furniture, 'glassSide'> {
  // Para quem olha o box de frente, a esquerda é o lado seguinte ao das costas, no sentido contrário ao relógio.
  const isOpen = (side: Side) => (wallBehind(walls, box, side)?.gap ?? Infinity) > TOUCHING * 1.5
  const [left, right] = [((back + 3) % 4) as Side, ((back + 1) % 4) as Side]
  return isOpen(left) ? { glassSide: 'left' } : isOpen(right) ? { glassSide: 'right' } : {}
}
