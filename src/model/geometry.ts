import type { Dimension, Point, Project, Wall } from './schema'

/**
 * Contas de geometria em milímetros. Este arquivo não conhece React nem Three.js:
 * o mesmo resultado serve para o 3D, para a tela de conferência e para os testes.
 */

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number }

const EPSILON = 1e-6

export const add = (p: Point, d: Point, k: number): Point => [p[0] + d[0] * k, p[1] + d[1] * k]
const cross = (u: Point, v: Point) => u[0] * v[1] - u[1] * v[0]
/** Num canto muito fechado, a meia-esquadria viraria uma lança; daí em diante, o corte é reto. */
const MAX_MITRE = 4
const samePoint = (p: Point, q: Point) => p[0] === q[0] && p[1] === q[1]

export function direction(from: Point, to: Point): Point {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])
  return [(to[0] - from[0]) / length, (to[1] - from[1]) / length]
}

/** Ponto em que duas retas (ponto + direção) se cruzam, ou null se forem paralelas. */
export function intersect(p: Point, u: Point, q: Point, v: Point): Point | null {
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
  if (!l || !r) return square
  const reach = MAX_MITRE * Math.max(half, otherHalf)
  const isSpike = [l, r].some((p) => Math.hypot(p[0] - origin[0], p[1] - origin[1]) > reach)
  return isSpike ? square : [l, r]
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

export const boundsOf = (points: Point[]): Bounds => {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
}

/** Se o ponto está dentro do polígono. */
export function inside(polygon: Point[], [x, y]: Point): boolean {
  let result = false
  polygon.forEach(([px, py], i) => {
    const [qx, qy] = polygon[(i + 1) % polygon.length]
    if (py > y !== qy > y && x < px + ((qx - px) * (y - py)) / (qy - py)) result = !result
  })
  return result
}

export const polygonArea = (polygon: Point[]) =>
  Math.abs(polygon.reduce((sum, p, i) => sum + cross(p, polygon[(i + 1) % polygon.length]), 0) / 2)

/** Superfície do chão, em polígonos convexos que não se sobrepõem. */
export type Area = Point[][]

export const covers = (area: Area, point: Point) => area.some((p) => inside(p, point))

type Edge = { from: Point; to: Point }
/** Trapézio entre `top` e `bottom`; `left` e `right` trazem o x em cima e embaixo. */
type Cell = { band: number; top: number; bottom: number; left: Point; right: Point; solid: boolean }

const xAt = ({ from, to }: Edge, y: number) => from[0] + ((to[0] - from[0]) * (y - from[1])) / (to[1] - from[1])
/** Fresta menor que isto, em mm, é arredondamento e não passagem. */
const CRACK = 0.5
const MARGIN = 100

/**
 * Corta a planta em faixas horizontais, uma a cada canto ou cruzamento de paredes. Dentro da faixa
 * nenhuma face se cruza, então cada pedaço entre duas faces é um trapézio, todo parede ou todo livre.
 * Funciona igual para parede reta e inclinada.
 */
function split(footprints: Point[][]): Cell[] {
  if (footprints.length === 0) return []
  const solids = footprints.map((polygon) => polygon.map(([x, y]): Point => [Math.round(x), Math.round(y)]))
  const all = boundsOf(solids.flat())
  const [minX, maxX, minY, maxY] = [all.minX - MARGIN, all.maxX + MARGIN, all.minY - MARGIN, all.maxY + MARGIN]

  const edges = solids.flatMap((polygon) =>
    polygon.flatMap((p, i): Edge[] => {
      const q = polygon[(i + 1) % polygon.length]
      return p[1] === q[1] ? [] : [p[1] < q[1] ? { from: p, to: q } : { from: q, to: p }]
    }),
  )
  const heights = new Set([minY, maxY, ...solids.flat().map((p) => p[1])])
  edges.forEach((e, i) => {
    for (const f of edges.slice(i + 1)) {
      if (e.from[0] === e.to[0] && f.from[0] === f.to[0]) continue
      const p = intersect(e.from, direction(e.from, e.to), f.from, direction(f.from, f.to))
      if (p && p[1] > Math.max(e.from[1], f.from[1]) && p[1] < Math.min(e.to[1], f.to[1])) heights.add(Math.round(p[1]))
    }
  })

  const ys = [...heights].sort((p, q) => p - q)
  // As bordas da folha: o que sobra entre elas e as paredes é o lado de fora.
  const border = [minX, maxX].map((x): Edge => ({ from: [x, minY], to: [x, maxY] }))
  return ys.slice(1).flatMap((bottom, band) => {
    const top = ys[band]
    const middle = (top + bottom) / 2
    const crossing = [...border, ...edges]
      .filter((e) => e.from[1] <= top && e.to[1] >= bottom)
      .sort((e, f) => xAt(e, middle) - xAt(f, middle))
    return crossing.slice(1).flatMap((right, i): Cell[] => {
      const left = crossing[i]
      const [x0, x1] = [xAt(left, middle), xAt(right, middle)]
      if (x1 - x0 < 1e-3) return []
      const solid = solids.some((polygon) => inside(polygon, [(x0 + x1) / 2, middle]))
      return [{
        band, top, bottom, solid,
        left: [xAt(left, top), xAt(left, bottom)],
        right: [xAt(right, top), xAt(right, bottom)],
      }]
    })
  })
}

/** Espalha a partir de um pedaço, como o balde de tinta, até encontrar parede. */
function flood(cells: Cell[], start: Cell): Set<Cell> {
  const bands: Cell[][] = []
  for (const c of cells) (bands[c.band] ??= []).push(c)
  const reached = new Set([start])
  for (const c of reached) {
    for (const [step, mine, theirs] of [[-1, 0, 1], [1, 1, 0]]) {
      for (const n of bands[c.band + step] ?? []) {
        const shared = Math.min(c.right[mine], n.right[theirs]) - Math.max(c.left[mine], n.left[theirs])
        if (!n.solid && shared > CRACK) reached.add(n)
      }
    }
  }
  return reached
}

const toPolygon = ({ top, bottom, left, right }: Cell): Point[] =>
  [[left[0], top], [right[0], top], [right[1], bottom], [left[1], bottom]]

/** O projeto nunca é alterado no lugar, então o corte dele pode ser guardado e reaproveitado. */
const splits = new WeakMap<Project, Cell[]>()
function cellsOf(project: Project): Cell[] {
  let cells = splits.get(project)
  if (!cells) {
    cells = split([...project.walls, ...project.dividers].map((w) => wallFootprint(w, project.walls)))
    splits.set(project, cells)
  }
  return cells
}

/**
 * Piso livre do cômodo em que o ponto está. Devolve null se o ponto cai numa parede ou se falta
 * parede e o cômodo vaza para fora.
 */
export function freeArea(project: Project, point: Point): Area | null {
  const cells = cellsOf(project)
  const start = cells.find((c) => !c.solid && inside(toPolygon(c), point))
  if (!start) return null
  const reached = flood(cells, start)
  return reached.has(cells[0]) ? null : cells.filter((c) => reached.has(c)).map(toPolygon)
}

/** Tudo que está dentro do contorno externo, com paredes e shafts. */
export function builtArea(project: Project): Area {
  const cells = split(project.walls.map((w) => wallFootprint(w, project.walls)))
  if (cells.length === 0) return []
  const outside = flood(cells, cells[0])
  return cells.filter((c) => !outside.has(c)).map(toPolygon)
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
