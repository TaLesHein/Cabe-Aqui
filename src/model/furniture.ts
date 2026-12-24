import { add, covers, direction, freeArea } from './geometry'
import { isDoor, openingFootprint, wallPieces, type WallPiece } from './openings'
import type { Door, Furniture, Opening, Point, Project, Wall } from './schema'

const JAMB = 30
/** Faixa livre que cada porta precisa dos dois lados para se passar por ela. */
const DOORWAY_SPACE = 200
/** Móvel mais alto que o peitoril não pode ficar a menos disto da janela. */
const WINDOW_SPACE = 200
/** Folga de cálculo: encostar na parede ou em outro móvel é permitido. */
const TOUCHING = 2

const wallOf = (project: Project, id: string) => project.walls.find((w) => w.id === id)!
export const leftOf = (dir: Point): Point => [dir[1], -dir[0]]
export const flip = (v: Point): Point => [-v[0], -v[1]]

/** Direção da parede e a que sai dela para o lado em que o móvel está. */
function axes(item: Furniture, wall: Wall) {
  const along = direction(wall.a, wall.b)
  const out = item.side === 'left' ? leftOf(along) : flip(leftOf(along))
  return { along, out }
}

/** Para onde a frente do móvel aponta. */
export function frontOf(item: Furniture, wall: Wall): Point {
  const { along, out } = axes(item, wall)
  return { away: out, wall: flip(out), start: flip(along), end: along }[item.facing]
}

/** Contorno do móvel no chão, em tamanho real. */
export function furnitureFootprint(item: Furniture, wall: Wall): Point[] {
  const { along, out } = axes(item, wall)
  // De lado para a parede, a profundidade do móvel é que corre ao longo dela.
  const sideways = item.facing === 'start' || item.facing === 'end'
  const length = sideways ? item.depth : item.width
  const reach = sideways ? item.width : item.depth
  const near = add(add(wall.a, along, item.offset), out, wall.thickness / 2 + item.distance)
  const far = add(near, out, reach)
  return [near, add(near, along, length), add(far, along, length), far]
}

export const centerOf = (polygon: Point[]): Point => [
  polygon.reduce((s, p) => s + p[0], 0) / polygon.length,
  polygon.reduce((s, p) => s + p[1], 0) / polygon.length,
]

/** Quanto dois contornos convexos se invadem; zero ou menos quando só encostam ou estão separados. */
export function overlapDepth(first: Point[], second: Point[]): number {
  let depth = Infinity
  for (const polygon of [first, second]) {
    polygon.forEach((p, i) => {
      const q = polygon[(i + 1) % polygon.length]
      // Na parede com porta encostada na quina sobra um lado de comprimento zero, que não tem direção.
      if (p[0] === q[0] && p[1] === q[1]) return
      const normal = leftOf(direction(p, q))
      const range = (points: Point[]) => {
        const values = points.map((q) => q[0] * normal[0] + q[1] * normal[1])
        return [Math.min(...values), Math.max(...values)]
      }
      const [a0, a1] = range(first)
      const [b0, b1] = range(second)
      depth = Math.min(depth, Math.min(a1, b1) - Math.max(a0, b0))
    })
  }
  return depth
}

/** Eixos de uma porta de abrir: a dobradiça, a direção da folha fechada e a da folha aberta. */
function hinge(door: Door, wall: Wall) {
  const along = direction(wall.a, wall.b)
  const open = door.opensTo === 'left' ? leftOf(along) : flip(leftOf(along))
  const atStart = door.hinge === 'start'
  const corner = add(wall.a, along, door.offset + (atStart ? JAMB : door.width - JAMB))
  return {
    pivot: add(corner, open, wall.thickness / 2),
    closed: atStart ? along : flip(along),
    open,
    length: door.width - JAMB * 2,
  }
}

/** Área que a folha varre ao abrir, um quarto de círculo. */
export function swingArea(door: Door, wall: Wall): Point[] {
  const { pivot, closed, open, length } = hinge(door, wall)
  const arc = Array.from({ length: 9 }, (_, i) => {
    const angle = (i / 8) * (Math.PI / 2)
    return add(add(pivot, closed, Math.cos(angle) * length), open, Math.sin(angle) * length)
  })
  return [pivot, ...arc]
}

const LEAF_THICKNESS = 100

/** Espaço que a folha aberta ocupa. */
export function openLeaf(door: Door, wall: Wall): Point[] {
  const { pivot, closed, open, length } = hinge(door, wall)
  const tip = add(pivot, open, length)
  return [pivot, tip, add(tip, closed, LEAF_THICKNESS), add(pivot, closed, LEAF_THICKNESS)]
}

/** O vão esticado para os dois lados da parede. */
function openingZone(opening: Opening, wall: Wall, space: number): Point[] {
  const passage = opening.type === 'sliding-door' ? opening.width / 2 : opening.width
  return openingFootprint(opening, { ...wall, thickness: wall.thickness + space * 2 }, 0, passage)
}

const isRug = (item: Furniture) => item.type === 'rug'
const isTable = (item: Furniture) => item.type === 'desk' || item.type === 'dining-table'
/** A cadeira entra embaixo da mesa. */
export const canTuck = (p: Furniture, q: Furniture) =>
  (p.type === 'chair' && isTable(q)) || (q.type === 'chair' && isTable(p))

/**
 * Espaço livre, em mm, que cada peça precisa na frente para ser usada com conforto.
 * Os valores são os sugeridos no anexo informativo da NBR 15575-1 (Tabela 2, mobiliário e circulação).
 */
const FRONT_SPACE: Partial<Record<Furniture['type'], number>> = {
  'sink-cabinet': 850,
  stove: 850,
  fridge: 850,
  toilet: 400,
  vanity: 400,
  washer: 500,
  'laundry-sink': 500,
  wardrobe: 500,
  sofa: 500,
  bed: 500,
}
/** A cama de solteiro se usa pelo lado, então o pé pode encostar na parede. */
const DOUBLE_BED = 1200
export const frontSpace = (item: Furniture) =>
  item.type === 'bed' && item.width < DOUBLE_BED ? 0 : (FRONT_SPACE[item.type] ?? 0)

/** O que está mais baixo que isto se pisa em cima; o que está mais alto que a pessoa não atrapalha. */
const STEP_OVER = 50
const PERSON = 1800

/** `blocks`: não cabe ou impede o uso. `tight`: cabe, mas com menos espaço que o recomendado. */
export type Problem = { level: 'blocks' | 'tight'; message: string }

type Solid = { name: string; footprint: Point[]; bottom: number; top: number }

/** Faixa que começa na frente do móvel e avança `depth`: é onde a pessoa fica para usá-lo. */
export function frontZone(item: Furniture, wall: Wall, depth: number): Point[] {
  const front = frontOf(item, wall)
  const along = (p: Point) => p[0] * front[0] + p[1] * front[1]
  const footprint = furnitureFootprint(item, wall)
  const face = Math.max(...footprint.map(along))
  return footprint.map((p) => {
    const toFace = face - along(p)
    return add(p, front, toFace > 1 ? toFace : depth)
  })
}

/** Se dois contornos se invadem. A caixa em volta de cada um descarta quase todos os pares sem a conta completa. */
export function collide(a: Point[], b: Point[]): boolean {
  for (let k = 0; k < 2; k++) {
    let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity
    for (const p of a) {
      if (p[k] < minA) minA = p[k]
      if (p[k] > maxA) maxA = p[k]
    }
    for (const p of b) {
      if (p[k] < minB) minB = p[k]
      if (p[k] > maxB) maxB = p[k]
    }
    if (Math.min(maxA, maxB) - Math.max(minA, minB) <= TOUCHING) return false
  }
  return overlapDepth(a, b) > TOUCHING
}

export const hitsWall = (item: Furniture, footprint: Point[], pieces: WallPiece[]) =>
  pieces.some((p) => p.bottom < item.elevation + item.height && p.top > item.elevation && collide(p.footprint, footprint))

/** O que o móvel atrapalha numa porta ou janela: a folha abrir, a pessoa passar ou a luz entrar. */
export function openingConflict(item: Furniture, footprint: Point[], opening: Opening, wall: Wall): 'swing' | 'passage' | 'window' | null {
  if (!isDoor(opening)) {
    // O vidro do box fica em volta da janela do banheiro, não na frente dela.
    if (item.type === 'shower') return null
    const covers = item.elevation + item.height > opening.sill && collide(openingZone(opening, wall, WINDOW_SPACE), footprint)
    return covers ? 'window' : null
  }
  if (item.elevation >= opening.height) return null
  if (opening.type === 'door' && collide(swingArea(opening, wall), footprint)) return 'swing'
  return collide(openingZone(opening, wall, DOORWAY_SPACE), footprint) ? 'passage' : null
}

/** O obstáculo mais próximo dentro do espaço de que o móvel precisa na frente. */
function nearestInFront(item: Furniture, wall: Wall, solids: Solid[]): { name: string; distance: number } | null {
  const front = frontOf(item, wall)
  const along = (p: Point) => p[0] * front[0] + p[1] * front[1]
  const footprint = furnitureFootprint(item, wall)
  const face = Math.max(...footprint.map(along))
  const zone = frontZone(item, wall, frontSpace(item))

  return solids
    .filter((s) => s.bottom < PERSON && s.top > STEP_OVER && overlapDepth(s.footprint, zone) > TOUCHING)
    .map((s) => ({ name: s.name, distance: Math.max(0, Math.min(...s.footprint.map(along)) - face) }))
    .reduce<{ name: string; distance: number } | null>((a, b) => (a && a.distance <= b.distance ? a : b), null)
}

/** Nome do vão para mostrar à pessoa, pelo cômodo a que ele serve: "a porta (Dormitório 01)". */
function openingName(project: Project, opening: Opening, wall: Wall): string {
  if (opening.type === 'door' && opening.entrance) return 'a porta de entrada'
  const dir = direction(wall.a, wall.b)
  const middle = add(wall.a, dir, opening.offset + opening.width / 2)
  const sides = [leftOf(dir), flip(leftOf(dir))].map((out) => add(middle, out, wall.thickness / 2 + DOORWAY_SPACE))
  const distance = (r: Project['rooms'][number], p: Point) => Math.hypot(r.point[0] - p[0], r.point[1] - p[1])
  const rooms = sides.flatMap((side) =>
    project.rooms
      .filter((r) => covers(freeArea(project, r.point) ?? [], side))
      .sort((a, b) => distance(a, side) - distance(b, side))
      .slice(0, 1),
  )
  // Uma porta entre a sala e o quarto é "a do quarto".
  const room = rooms.find((r) => r.type !== 'living' && r.type !== 'kitchen') ?? rooms[0]
  return `a ${isDoor(opening) ? 'porta' : 'janela'} (${room?.name ?? opening.id})`
}

const inCentimeters = (mm: number) => `${Math.round(mm / 10)} cm`

/** Tudo que não cabe ou fica apertado, para mostrar à pessoa. Lista vazia: está tudo certo. */
export function furnitureProblems(project: Project): Problem[] {
  const blocks: string[] = []
  const tight: string[] = []
  const areas = project.rooms.flatMap((r) => freeArea(project, r.point) ?? [])
  const pieces = project.walls.flatMap((w) => wallPieces(w, project))
  const openings = project.openings.map((opening) => {
    const wall = wallOf(project, opening.wall)
    return { opening, wall, label: openingName(project, opening, wall) }
  })
  const items = project.furniture.map((item) => ({
    item,
    name: item.name,
    footprint: furnitureFootprint(item, wallOf(project, item.wall)),
    bottom: item.elevation,
    top: item.elevation + item.height,
  }))

  items.forEach(({ item, footprint, bottom, top }, i) => {
    if (!covers(areas, centerOf(footprint))) blocks.push(`${item.name} está fora dos cômodos`)
    if (top > project.ceilingHeight) blocks.push(`${item.name} passa do teto`)
    if (hitsWall(item, footprint, pieces)) blocks.push(`${item.name} invade uma parede`)
    if (isRug(item)) return

    for (const { opening, wall, label } of openings) {
      const conflict = openingConflict(item, footprint, opening, wall)
      if (conflict === 'swing') blocks.push(`${item.name} impede ${label} de abrir`)
      if (conflict === 'passage') blocks.push(`${item.name} atrapalha a passagem: ${label}`)
      if (conflict === 'window') blocks.push(`${item.name} cobre ${label}`)
    }
    for (const other of items.slice(i + 1)) {
      if (isRug(other.item) || canTuck(item, other.item)) continue
      if (other.bottom < top && other.top > bottom && collide(other.footprint, footprint)) {
        blocks.push(`${item.name} e ${other.item.name} ocupam o mesmo lugar`)
      }
    }

    const needed = frontSpace(item)
    if (needed === 0) return
    const solids: Solid[] = [
      ...pieces.map((p) => ({ ...p, name: 'parede' })),
      // Cadeira se afasta na hora de usar.
      ...items.filter((o) => o.item !== item && o.item.type !== 'chair'),
    ]
    const nearest = nearestInFront(item, wallOf(project, item.wall), solids)
    if (nearest && nearest.distance < needed - TOUCHING) {
      tight.push(
        `${item.name}: ${inCentimeters(nearest.distance)} livres na frente, até: ${nearest.name}. ` +
          `O recomendado é ${inCentimeters(needed)}`,
      )
    }
  })
  return [
    ...blocks.map((message) => ({ level: 'blocks' as const, message })),
    ...tight.map((message) => ({ level: 'tight' as const, message })),
  ]
}
