import { freeArea, measureDimension } from './geometry'
import { solveLinear } from './linear'
import { projectSchema, type Dimension, type Point, type Project, type Wall } from './schema'

/** Diferença, em mm, que se aceita entre a cota e o modelo: é o arredondamento da própria planta. */
const TOLERANCE = 10
/** Peso de uma cota perto do peso do desenho. A cota manda; o desenho só decide o que ela não diz. */
const DIMENSION_WEIGHT = 1e5
/** Peças com até esta distância entre si andam juntas, como uma bancada encostada no fogão. */
const SAME_RUN = 40
/** Até onde uma parede pode parar antes de outra e ainda servir de referência para ela. */
const REACH = 200

export type Limit = Pick<Wall, 'id' | 'a' | 'b' | 'thickness'>
export type Axis = 0 | 1

/** Posição antiga → posição nova, para cada linha de parede de um eixo. */
type Shift = { from: number[]; to: number[] }

export type Correction =
  | { ok: true; project: Project }
  /** `dimensions` são as cotas que não fecham entre si. */
  | { ok: false; message: string; dimensions: string[] }

export const limitsOf = (project: Project): Limit[] => [...project.walls, ...project.dividers]

/** Eixo em que a parede tem uma posição única: 0 se é vertical, 1 se é horizontal, null se é inclinada. */
export const axisOf = (w: Limit): Axis | null => (w.a[0] === w.b[0] ? 0 : w.a[1] === w.b[1] ? 1 : null)

/**
 * Acha as novas posições das paredes de um eixo por mínimos quadrados: cada cota é uma equação
 * de peso alto, e cada espaço entre linhas vizinhas é uma mola que tenta ficar como estava.
 */
function solveAxis(project: Project, targets: Map<Dimension, number>, axis: Axis): Shift {
  const limits = limitsOf(project)
  const from = [...new Set(limits.flatMap((w) => [w.a[axis], w.b[axis]]))].sort((p, q) => p - q)
  const n = from.length
  const matrix = from.map(() => new Array<number>(n).fill(0))
  const values = new Array<number>(n).fill(0)
  const addEquation = (low: number, high: number, distance: number, weight: number) => {
    matrix[low][low] += weight
    matrix[high][high] += weight
    matrix[low][high] -= weight
    matrix[high][low] -= weight
    values[low] -= weight * distance
    values[high] += weight * distance
  }

  for (let i = 1; i < n; i++) {
    const gap = from[i] - from[i - 1]
    // Molas longas cedem mais que as curtas: uma parede de 7 cm não estica como uma sala.
    addEquation(i - 1, i, gap, 1 / gap)
  }
  for (const [d, target] of targets) {
    const [first, second] = d.between.map((id) => limits.find((w) => w.id === id)!)
    if (axisOf(first) !== axis || axisOf(second) !== axis) continue
    const [low, high] = [first, second].sort((p, q) => p.a[axis] - q.a[axis])
    const centers = target + (low.thickness + high.thickness) / 2
    addEquation(from.indexOf(low.a[axis]), from.indexOf(high.a[axis]), centers, DIMENSION_WEIGHT)
  }
  // A primeira linha fica parada: sem isso, a planta inteira poderia deslizar.
  matrix[0][0] += DIMENSION_WEIGHT
  values[0] += DIMENSION_WEIGHT * from[0]

  return { from, to: (solveLinear(matrix, values) ?? from).map(Math.round) }
}

/** Nova posição de um valor qualquer: entre duas linhas, ele mantém a proporção. */
function moved({ from, to }: Shift, value: number): number {
  if (value <= from[0]) return value + to[0] - from[0]
  const last = from.length - 1
  if (value >= from[last]) return value + to[last] - from[last]
  const i = from.findIndex((f) => f >= value)
  const k = (value - from[i - 1]) / (from[i] - from[i - 1])
  return to[i - 1] + (to[i] - to[i - 1]) * k
}

export type Placed = { id: string; wall: string; offset: number; length: number; side?: string }

/**
 * Novos `offset` do que está preso às paredes. Peças encostadas andam juntas e mantêm a distância
 * até a parede mais próxima: a porta continua a 5 cm do canto e o fogão, colado na bancada.
 */
export function moveAlongWalls(before: Project, after: Project, items: Placed[]): Map<string, number> {
  const offsets = new Map(items.map((i) => [i.id, i.offset]))
  const newPlace = new Map(limitsOf(after).map((w) => [w.id, w.a]))
  before.walls.forEach((wall, index) => {
    const next = after.walls[index]
    const across = axisOf(wall)
    if (across === null || axisOf(next) !== across) {
      // Parede inclinada, antes ou depois: cada peça guarda a posição relativa ao comprimento.
      const [old, now] = [wall, next].map((w) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]))
      for (const i of items) {
        if (i.wall !== wall.id) continue
        const half = i.length / 2
        const at = ((i.offset + half) * now) / old - half
        offsets.set(i.id, Math.round(now > i.length ? Math.max(0, Math.min(Math.floor(now) - i.length, at)) : at))
      }
      return
    }
    const axis: Axis = across === 0 ? 1 : 0
    const forward = wall.b[axis] > wall.a[axis]
    const newStart = next.a[axis]
    const line = wall.a[across]

    const references = limitsOf(before).filter(
      (w) =>
        axisOf(w) === axis &&
        Math.min(w.a[across], w.b[across]) <= line + REACH &&
        Math.max(w.a[across], w.b[across]) >= line - REACH,
    )
    const faces = references.flatMap((w) =>
      [-w.thickness / 2, w.thickness / 2].map((half) => ({
        at: w.a[axis] + half,
        shift: newPlace.get(w.id)![axis] - w.a[axis],
      })),
    )
    if (faces.length === 0) return

    const placed = items
      .filter((i) => i.wall === wall.id)
      .map((i) => {
        const low = forward ? wall.a[axis] + i.offset : wall.a[axis] - i.offset - i.length
        return { ...i, low, high: low + i.length }
      })
      .sort((p, q) => p.low - q.low)

    for (const side of new Set(placed.map((p) => p.side))) {
      const runs: { low: number; high: number; items: typeof placed }[] = []
      for (const p of placed.filter((q) => q.side === side)) {
        const run = runs.at(-1)
        if (run && p.low - run.high <= SAME_RUN) {
          run.items.push(p)
          run.high = Math.max(run.high, p.high)
        } else runs.push({ low: p.low, high: p.high, items: [p] })
      }
      for (const run of runs) {
        const distance = (face: number) => Math.min(Math.abs(face - run.low), Math.abs(face - run.high))
        const { shift } = faces.reduce((best, f) => (distance(f.at) < distance(best.at) ? f : best))
        for (const p of run.items) {
          offsets.set(p.id, Math.round(forward ? p.low + shift - newStart : newStart - p.high - shift))
        }
      }
    }
  })
  return offsets
}

/** Os móveis como peças presas às paredes, no formato de `moveAlongWalls`. */
export const placedFurniture = (project: Project): Placed[] =>
  project.furniture.map((f) => ({ ...f, length: f.facing === 'start' || f.facing === 'end' ? f.depth : f.width }))

/**
 * Aplica as medidas que a pessoa conferiu. `values` traz, em mm, o valor de cada cota pelo nome.
 * Mexem nas paredes as cotas que mudaram e as que não batem com o desenho, como depois de a pessoa
 * arrastar uma parede sobre a foto: a cota vale mais que o traço. As outras ficam como estão.
 * Medida tirada do próprio desenho e nunca conferida não prende nada: ela só acompanha.
 */
export function correctDimensions(project: Project, values: Record<string, number>): Correction {
  const valueOf = (d: Dimension) => values[d.name] ?? d.value
  const dimensions = project.dimensions.map((d) => {
    const value = valueOf(d)
    return { ...d, value, source: value === d.value ? d.source : ('user' as const) }
  })
  const targets = new Map<Dimension, number>()
  let changed = false
  for (const d of project.dimensions) {
    const measured = measureDimension(project, d)
    if (measured === null || (d.source === 'user' && !(d.name in values))) continue
    const keep = valueOf(d) === d.value && Math.abs(measured - d.value) <= TOLERANCE
    targets.set(d, keep ? measured : valueOf(d))
    changed ||= !keep
  }
  const loose = new Set(project.dimensions.filter((d) => !targets.has(d)).map((d) => d.name))
  if (!changed) return { ok: true, project: { ...project, dimensions } }

  const shifts: [Shift, Shift] = [solveAxis(project, targets, 0), solveAxis(project, targets, 1)]
  const move = (p: Point): Point => [Math.round(moved(shifts[0], p[0])), Math.round(moved(shifts[1], p[1]))]

  const shell: Project = {
    ...project,
    dimensions,
    walls: project.walls.map((w) => ({ ...w, a: move(w.a), b: move(w.b) })),
    dividers: project.dividers.map((d) => ({ ...d, a: move(d.a), b: move(d.b) })),
    rooms: project.rooms.map((r) => ({ ...r, point: move(r.point) })),
  }

  const open = [...targets].filter(([d, target]) => {
    const measured = measureDimension(shell, d)
    return measured === null || Math.abs(measured - target) > TOLERANCE
  })
  if (open.length > 0) {
    return { ok: false, message: 'Estas cotas não fecham entre si', dimensions: open.map(([d]) => d.name) }
  }
  const flipped = shell.walls.some((w, i) =>
    ([0, 1] as const).some((k) => Math.sign(w.b[k] - w.a[k]) !== Math.sign(project.walls[i].b[k] - project.walls[i].a[k])),
  )
  if (flipped || shell.rooms.some((r) => freeArea(shell, r.point) === null)) {
    return { ok: false, message: 'Com estas medidas, as paredes não fecham os cômodos', dimensions: [] }
  }

  const openings = moveAlongWalls(project, shell, project.openings.map((o) => ({ ...o, length: o.width })))
  const furniture = moveAlongWalls(project, shell, placedFurniture(project))
  const result = projectSchema.safeParse({
    ...shell,
    dimensions: dimensions.map((d) =>
      loose.has(d.name) ? { ...d, value: Math.max(1, Math.round(measureDimension(shell, d) ?? d.value)) } : d),
    openings: project.openings.map((o) => ({ ...o, offset: openings.get(o.id)! })),
    furniture: project.furniture.map((f) => ({ ...f, offset: furniture.get(f.id)! })),
  })
  return result.success
    ? { ok: true, project: result.data }
    : { ok: false, message: 'Com estas medidas, uma porta ou janela não cabe na parede', dimensions: [] }
}
