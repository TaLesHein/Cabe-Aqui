import type { Dimension, Point, Project, Wall } from './schema'

/**
 * Contas de geometria em milímetros. Este arquivo não conhece React nem Three.js:
 * o mesmo resultado serve para o 3D, para a tela de conferência e para os testes.
 */

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number }

const EPSILON = 1e-6

const add = (p: Point, d: Point, k: number): Point => [p[0] + d[0] * k, p[1] + d[1] * k]
const cross = (u: Point, v: Point) => u[0] * v[1] - u[1] * v[0]
const samePoint = (p: Point, q: Point) => p[0] === q[0] && p[1] === q[1]

function direction(from: Point, to: Point): Point {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])
  return [(to[0] - from[0]) / length, (to[1] - from[1]) / length]
}

/** Ponto em que duas retas (ponto + direção) se cruzam, ou null se forem paralelas. */
function intersect(p: Point, u: Point, q: Point, v: Point): Point | null {
  const d = cross(u, v)
  if (Math.abs(d) < EPSILON) return null
  return add(p, u, cross([q[0] - p[0], q[1] - p[1]], v) / d)
}

/**
 * Os dois cantos da parede numa ponta, vistos de quem sai dessa ponta: [esquerda, direita].
 * Se exatamente outra parede chega ali, o corte segue o encontro das faces (meia-esquadria),
 * para o canto fechar sem buraco nem sobreposição.
 */
function endCorners(wall: Wall, end: 'a' | 'b', walls: Wall[]): [Point, Point] {
  const origin = wall[end]
  const dir = direction(origin, wall[end === 'a' ? 'b' : 'a'])
  const left: Point = [dir[1], -dir[0]]
  const half = wall.thickness / 2
  const square: [Point, Point] = [add(origin, left, half), add(origin, left, -half)]

  const neighbours = walls.filter(
    (w) => w.id !== wall.id && (samePoint(w.a, origin) || samePoint(w.b, origin)),
  )
  if (neighbours.length !== 1) return square

  const other = neighbours[0]
  const otherDir = direction(origin, samePoint(other.a, origin) ? other.b : other.a)
  const otherLeft: Point = [otherDir[1], -otherDir[0]]
  const otherHalf = other.thickness / 2

  // A face esquerda de uma parede encontra a face direita da outra, e vice-versa.
  const l = intersect(square[0], dir, add(origin, otherLeft, -otherHalf), otherDir)
  const r = intersect(square[1], dir, add(origin, otherLeft, otherHalf), otherDir)
  return l && r ? [l, r] : square
}

/** Contorno da parede no chão, com 4 pontos. */
export function wallFootprint(wall: Wall, walls: Wall[]): Point[] {
  const [aLeft, aRight] = endCorners(wall, 'a', walls)
  const [bLeft, bRight] = endCorners(wall, 'b', walls)
  return [aLeft, bRight, bLeft, aRight]
}

export function projectBounds(project: Project): Bounds {
  const points = project.walls.flatMap((w) => wallFootprint(w, project.walls))
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
}

/** Distância livre de `from`, na direção `dir`, até a primeira face de parede. */
function clearDistance(from: Point, dir: Point, footprints: Point[][]): number {
  let nearest = Infinity
  for (const polygon of footprints) {
    polygon.forEach((p, i) => {
      const q = polygon[(i + 1) % polygon.length]
      const edge: Point = [q[0] - p[0], q[1] - p[1]]
      const d = cross(dir, edge)
      if (Math.abs(d) < EPSILON) return
      const toEdge: Point = [p[0] - from[0], p[1] - from[1]]
      const distance = cross(toEdge, edge) / d
      const along = cross(toEdge, dir) / d
      if (distance >= 0 && along >= 0 && along <= 1) nearest = Math.min(nearest, distance)
    })
  }
  return nearest
}

/**
 * Espaço livre ao redor de um ponto, medido nas mesmas faces que o 3D desenha.
 * Vale para cômodos retangulares; o contorno de cômodos em L entra na etapa 3.
 */
export function clearBounds(project: Project, point: Point): Bounds {
  const footprints = project.walls.map((w) => wallFootprint(w, project.walls))
  const [x, y] = point
  return {
    minX: x - clearDistance(point, [-1, 0], footprints),
    maxX: x + clearDistance(point, [1, 0], footprints),
    minY: y - clearDistance(point, [0, -1], footprints),
    maxY: y + clearDistance(point, [0, 1], footprints),
  }
}

/** Distância de face a face entre as duas paredes de uma cota, ou null se não forem paralelas. */
export function measureDimension(project: Project, dimension: Dimension): number | null {
  const [first, second] = dimension.between.map((id) => project.walls.find((w) => w.id === id))
  if (!first || !second) return null
  const dir = direction(first.a, first.b)
  if (Math.abs(cross(dir, direction(second.a, second.b))) > EPSILON) return null
  const between = Math.abs(cross(dir, [second.a[0] - first.a[0], second.a[1] - first.a[1]]))
  return between - first.thickness / 2 - second.thickness / 2
}
