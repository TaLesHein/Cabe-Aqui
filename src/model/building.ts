import { roomAreas, roomAt, type RoomArea } from './collision'
import { add, clearDistance, direction, projectBounds, wallFootprint, type Bounds } from './geometry'
import { isDoor, openingFootprint } from './openings'
import type { Point, Project, Wall } from './schema'

/** O apartamento dentro do prédio: a que altura ele fica e o que há do lado de fora das paredes. */

export const MAX_FLOOR = 60
/** Laje e contrapiso entre um andar e outro. */
const SLAB = 200
/** Quanto a laje passa da parede, nos lados em que não há vizinho. */
const LEDGE = 450
const NEIGHBOUR = 7000
/** Distância da parede em que se confere se ainda há um cômodo. */
const PROBE = 180

export const storeyHeight = (project: Project) => project.ceilingHeight + SLAB

/** Do piso do apartamento até a rua. No Brasil o térreo não conta: o 1º andar já é um acima dele. */
export const heightAboveStreet = (project: Project, floor: number) => floor * storeyHeight(project)

/** Direção que sai do apartamento, se só um dos lados da parede for cômodo naquele ponto. */
function outwardAt(point: Point, wall: Wall, areas: RoomArea[]): Point | null {
  const dir = direction(wall.a, wall.b)
  const left: Point = [dir[1], -dir[0]]
  const right: Point = [-left[0], -left[1]]
  const reach = wall.thickness / 2 + PROBE
  const [hasLeft, hasRight] = [left, right].map((side) => roomAt(areas, add(point, side, reach)) !== null)
  if (hasLeft === hasRight) return null
  return hasLeft ? right : left
}

/** Vãos com o lado de fora do apartamento atrás deles. */
function outerOpenings(project: Project) {
  const areas = roomAreas(project)
  return project.openings.flatMap((opening) => {
    const wall = project.walls.find((w) => w.id === opening.wall)!
    const center = add(wall.a, direction(wall.a, wall.b), opening.offset + opening.width / 2)
    const outward = outwardAt(center, wall, areas)
    return outward ? [{ opening, wall, center, outward }] : []
  })
}

/** Portas que dão para fora: num andar alto, ninguém passa por elas. */
export const outerDoors = (project: Project): Point[][] =>
  outerOpenings(project).filter((o) => isDoor(o.opening)).map((o) => openingFootprint(o.opening, o.wall))

/**
 * Contorno do prédio sob o apartamento. Ele cresce só para os lados sem janela nem sacada:
 * ali ficam os vizinhos, e nenhuma vista é tapada.
 */
export function buildingBounds(project: Project): Bounds {
  const areas = roomAreas(project)
  const views = outerOpenings(project).filter((o) => o.opening.type !== 'door').map((o) => o.outward)
  // A mureta da sacada também é um lado aberto.
  for (const wall of project.walls.filter((w) => w.height !== undefined)) {
    const middle: Point = [(wall.a[0] + wall.b[0]) / 2, (wall.a[1] + wall.b[1]) / 2]
    const outward = outwardAt(middle, wall, areas)
    if (outward) views.push(outward)
  }
  const reach = (x: number, y: number) => (views.some((v) => v[0] * x + v[1] * y > 0.5) ? LEDGE : NEIGHBOUR)
  const { minX, minY, maxX, maxY } = projectBounds(project)
  return { minX: minX - reach(-1, 0), maxX: maxX + reach(1, 0), minY: minY - reach(0, -1), maxY: maxY + reach(0, 1) }
}

/** Hall do andar, atrás da porta de entrada: começa em `center`, na face de fora da parede. */
export type Hall = { center: Point; outward: Point; along: Point; depth: number; before: number; after: number }

const HALL_DEPTH = 1600
const HALL_SIDE = 1500

export function hallOf(project: Project): Hall | null {
  const entrance = outerOpenings(project).find((o) => o.opening.type === 'door' && o.opening.entrance)
  if (!entrance) return null
  const { wall, outward } = entrance
  const center = add(entrance.center, outward, wall.thickness / 2)
  const along = direction(wall.a, wall.b)
  // Numa entrada recuada, o hall para na parede do próprio apartamento em vez de invadi-lo.
  const walls = project.walls.map((w) => wallFootprint(w, project.walls))
  const free = (from: Point, dir: Point, most: number) => Math.min(most, clearDistance(from, dir, walls))
  const depth = free(add(center, outward, 1), outward, HALL_DEPTH)
  const middle = add(center, outward, depth / 2)
  return {
    center, outward, along, depth,
    before: free(middle, [-along[0], -along[1]], HALL_SIDE),
    after: free(middle, along, HALL_SIDE),
  }
}
