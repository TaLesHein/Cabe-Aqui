import { add, contains, direction, freeArea } from './geometry'
import { isDoor, openingFootprint, wallPieces } from './openings'
import type { Door, Furniture, Opening, Point, Project, Wall } from './schema'

const JAMB = 30
/** Faixa livre que cada porta precisa dos dois lados para se passar por ela. */
const DOORWAY_SPACE = 200
/** Móvel mais alto que o peitoril não pode ficar a menos disto da janela. */
const WINDOW_SPACE = 200
/** Folga de cálculo: encostar na parede ou em outro móvel é permitido. */
const TOUCHING = 2

const wallOf = (project: Project, id: string) => project.walls.find((w) => w.id === id)!
const leftOf = (dir: Point): Point => [dir[1], -dir[0]]
const flip = (v: Point): Point => [-v[0], -v[1]]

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
      const normal = leftOf(direction(p, polygon[(i + 1) % polygon.length]))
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
const canTuck = (p: Furniture, q: Furniture) =>
  (p.type === 'chair' && isTable(q)) || (q.type === 'chair' && isTable(p))

/** Tudo que não cabe ou atrapalha, em frases para mostrar à pessoa. Lista vazia: está tudo certo. */
export function furnitureProblems(project: Project): string[] {
  const problems: string[] = []
  const areas = project.rooms.flatMap((r) => freeArea(project, r.point) ?? [])
  const pieces = project.walls.flatMap((w) => wallPieces(w, project))
  const items = project.furniture.map((item) => ({
    item,
    footprint: furnitureFootprint(item, wallOf(project, item.wall)),
    bottom: item.elevation,
    top: item.elevation + item.height,
  }))
  const collide = (a: Point[], b: Point[]) => overlapDepth(a, b) > TOUCHING

  items.forEach(({ item, footprint, bottom, top }, i) => {
    if (!areas.some((b) => contains(b, centerOf(footprint)))) problems.push(`${item.name} está fora dos cômodos`)
    if (top > project.ceilingHeight) problems.push(`${item.name} passa do teto`)
    if (pieces.some((p) => p.bottom < top && p.top > bottom && collide(p.footprint, footprint))) {
      problems.push(`${item.name} invade uma parede`)
    }
    if (isRug(item)) return

    for (const opening of project.openings) {
      const wall = wallOf(project, opening.wall)
      if (isDoor(opening)) {
        if (bottom >= opening.height) continue
        const inSwing = opening.type === 'door' && collide(swingArea(opening, wall), footprint)
        if (inSwing) problems.push(`${item.name} impede a porta ${opening.id} de abrir`)
        else if (collide(openingZone(opening, wall, DOORWAY_SPACE), footprint)) {
          problems.push(`${item.name} atrapalha a passagem em ${opening.id}`)
        }
      } else if (top > opening.sill && collide(openingZone(opening, wall, WINDOW_SPACE), footprint)) {
        problems.push(`${item.name} cobre a ${opening.id}`)
      }
    }
    for (const other of items.slice(i + 1)) {
      if (isRug(other.item) || canTuck(item, other.item)) continue
      if (other.bottom < top && other.top > bottom && collide(other.footprint, footprint)) {
        problems.push(`${item.name} e ${other.item.name} ocupam o mesmo lugar`)
      }
    }
  })
  return problems
}
