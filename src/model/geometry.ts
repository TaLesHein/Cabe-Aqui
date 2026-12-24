import type { Dimension, Point, Project, Wall } from './schema'

/**
 * Contas de geometria em milímetros. Este arquivo não conhece React nem Three.js:
 * o mesmo resultado serve para o 3D, para a tela de conferência e para os testes.
 */

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number }

const EPSILON = 1e-6

export const add = (p: Point, d: Point, k: number): Point => [p[0] + d[0] * k, p[1] + d[1] * k]
const cross = (u: Point, v: Point) => u[0] * v[1] - u[1] * v[0]
const samePoint = (p: Point, q: Point) => p[0] === q[0] && p[1] === q[1]

export function direction(from: Point, to: Point): Point {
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
  return boundsOf(project.walls.flatMap((w) => wallFootprint(w, project.walls)))
}

/** Distância livre de `from`, na direção `dir`, até a primeira face de parede. */
export function clearDistance(from: Point, dir: Point, footprints: Point[][]): number {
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
 * É o retângulo visto a partir do ponto; o piso de cômodos em L vem de `freeArea`.
 */
export function clearBounds(project: Project, point: Point): Bounds {
  const footprints = [...project.walls, ...project.dividers].map((w) => wallFootprint(w, project.walls))
  const [x, y] = point
  return {
    minX: x - clearDistance(point, [-1, 0], footprints),
    maxX: x + clearDistance(point, [1, 0], footprints),
    minY: y - clearDistance(point, [0, -1], footprints),
    maxY: y + clearDistance(point, [0, 1], footprints),
  }
}

type Grid = { xs: number[]; ys: number[]; blocked: boolean[][] }

export const boundsOf = (points: Point[]): Bounds => {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
}

export const contains = (b: Bounds, [x, y]: Point) => x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY

/**
 * Divide a planta numa grade cujas linhas passam pelas faces das paredes, então cada célula
 * é toda parede ou toda livre. Paredes inclinadas não bloqueiam: o piso passa por baixo delas.
 */
function buildGrid(project: Project, withDividers: boolean): Grid {
  const solids = [...project.walls, ...(withDividers ? project.dividers : [])]
    .filter((w) => w.a[0] === w.b[0] || w.a[1] === w.b[1])
    .map((w) => boundsOf(wallFootprint(w, project.walls)))
  const all = projectBounds(project)
  const lines = (values: number[]) =>
    [...new Set(values.map((v) => Math.round(v)))].sort((p, q) => p - q)
  // A margem de 1 mm cria um anel de células externas em volta do apartamento.
  const xs = lines([all.minX - 1, all.maxX + 1, ...solids.flatMap((s) => [s.minX, s.maxX])])
  const ys = lines([all.minY - 1, all.maxY + 1, ...solids.flatMap((s) => [s.minY, s.maxY])])
  const blocked = ys.slice(1).map((y1, r) =>
    xs.slice(1).map((x1, c) => {
      const center: Point = [(xs[c] + x1) / 2, (ys[r] + y1) / 2]
      return solids.some((s) => contains(s, center))
    }),
  )
  return { xs, ys, blocked }
}

/** Espalha a partir de uma célula, como o balde de tinta, até encontrar parede. */
function flood({ blocked }: Grid, row: number, column: number): boolean[][] {
  const reached = blocked.map((cells) => cells.map(() => false))
  const pending = [[row, column]]
  while (pending.length) {
    const [r, c] = pending.pop()!
    if (blocked[r]?.[c] !== false || reached[r][c]) continue
    reached[r][c] = true
    pending.push([r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1])
  }
  return reached
}

/** Junta as células vizinhas de cada linha em retângulos. */
function toRectangles({ xs, ys }: Grid, included: (row: number, column: number) => boolean): Bounds[] {
  const rectangles: Bounds[] = []
  for (let r = 0; r < ys.length - 1; r++) {
    let current: Bounds | null = null
    for (let c = 0; c < xs.length - 1; c++) {
      if (!included(r, c)) current = null
      else if (current) current.maxX = xs[c + 1]
      else rectangles.push((current = { minX: xs[c], minY: ys[r], maxX: xs[c + 1], maxY: ys[r + 1] }))
    }
  }
  return rectangles
}

/**
 * Piso livre do cômodo em que o ponto está, em retângulos que não se sobrepõem.
 * Devolve null se o ponto cai numa parede ou se falta parede e o cômodo vaza para fora.
 */
export function freeArea(project: Project, point: Point): Bounds[] | null {
  const grid = buildGrid(project, true)
  const column = grid.xs.findIndex((x, i) => point[0] >= x && point[0] < grid.xs[i + 1])
  const row = grid.ys.findIndex((y, i) => point[1] >= y && point[1] < grid.ys[i + 1])
  if (grid.blocked[row]?.[column] !== false) return null
  const reached = flood(grid, row, column)
  return reached[0][0] ? null : toRectangles(grid, (r, c) => reached[r][c])
}

/** Tudo que está dentro do contorno externo, com paredes e shafts. */
export function builtArea(project: Project): Bounds[] {
  const grid = buildGrid(project, false)
  const outside = flood(grid, 0, 0)
  return toRectangles(grid, (r, c) => !outside[r][c])
}

/** Distância de face a face entre as duas paredes de uma cota, ou null se não forem paralelas. */
export function measureDimension(project: Project, dimension: Dimension): number | null {
  const limits = [...project.walls, ...project.dividers]
  const [first, second] = dimension.between.map((id) => limits.find((w) => w.id === id))
  if (!first || !second) return null
  const dir = direction(first.a, first.b)
  if (Math.abs(cross(dir, direction(second.a, second.b))) > EPSILON) return null
  const between = Math.abs(cross(dir, [second.a[0] - first.a[0], second.a[1] - first.a[1]]))
  return between - first.thickness / 2 - second.thickness / 2
}

/** Onde desenhar a cota na planta: de face a face, passando pelo cômodo que ela mede. */
export function dimensionLine(project: Project, dimension: Dimension): [Point, Point] | null {
  const limits = [...project.walls, ...project.dividers]
  const [first, second] = dimension.between.map((id) => limits.find((w) => w.id === id))
  if (!first || !second || measureDimension(project, dimension) === null) return null
  const vertical = first.a[0] === first.b[0]
  if (!vertical && first.a[1] !== first.b[1]) return null

  const [across, along] = vertical ? [0, 1] : [1, 0]
  const low = Math.max(Math.min(first.a[along], first.b[along]), Math.min(second.a[along], second.b[along]))
  const high = Math.min(Math.max(first.a[along], first.b[along]), Math.max(second.a[along], second.b[along]))
  const wanted = project.rooms.find((r) => r.id === dimension.room)?.point[along] ?? (low + high) / 2
  const at = Math.max(low, Math.min(high, wanted))
  const [near, far] = [first, second].sort((p, q) => p.a[across] - q.a[across])
  const start = near.a[across] + near.thickness / 2
  const end = far.a[across] - far.thickness / 2
  return vertical ? [[start, at], [end, at]] : [[at, start], [at, end]]
}
