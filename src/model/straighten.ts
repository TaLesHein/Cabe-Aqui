import { axisOf, correctDimensions, limitsOf, moveAlongWalls, placedFurniture, type Axis, type Limit } from './correction'
import { fit, followDrawing, gaps, locate } from './editing'
import { add, covers, direction, freeArea, intersect, measureDimension } from './geometry'
import { projectSchema, type Opening, type Point, type Project, type Wall } from './schema'

/**
 * Último acerto antes do 3D: a mão deixa parede um pouco inclinada, degrau de poucos centímetros entre
 * dois pedaços da mesma parede e ponta que passa da quina ou não chega nela. Aqui a planta inteira é vista
 * de uma vez. O que está claramente inclinado, como um chanfro, foi de propósito e continua assim.
 */

/** Inclinação, em graus, que ainda é descuido da mão. Um chanfro costuma ter 30° ou mais. */
const TILT = 15
/** Numa parede curta, poucos centímetros já dão um ângulo grande: até este desvio, a tolerância é maior. */
const SHORT_DRIFT = 150
const SHORT_TILT = 30
/** Mesmo com pouca inclinação, uma parede comprida que se desvia mais que isto não é descuido. */
const MAX_DRIFT = 600
/** Degrau menor que a espessura de uma parede não existe em obra: os dois pedaços são a mesma linha. */
const SAME_LINE = 100
/** Pedaços da mesma parede ficam separados no máximo por uma porta, e podem se sobrepor um pouco. */
const DOOR_GAP = 1200
const OVERLAP = 300
/** Quanto a ponta pode passar da quina ou parar antes dela. */
const CORNER = 200
const MIN_WALL = 100
/** Quanto uma porta ou janela pode estreitar para caber entre as paredes ajustadas. */
const MAX_NARROWING = 100

type Ends = Pick<Limit, 'a' | 'b'>
/** Uma parede reta: o eixo em que ela tem posição única e essa posição. */
type Straight = { limit: Wall; axis: Axis; line: number }

const lengthOf = (w: Ends) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])
const other = (axis: Axis): Axis => (axis === 0 ? 1 : 0)
const at = (axis: Axis, line: number, along: number): Point => (axis === 0 ? [line, along] : [along, line])

function straightOf(limit: Wall): Straight | null {
  const exact = axisOf(limit)
  if (exact !== null) return { limit, axis: exact, line: limit.a[exact] }
  const drift = [0, 1].map((k) => Math.abs(limit.b[k] - limit.a[k]))
  const axis: Axis = drift[0] < drift[1] ? 0 : 1
  const limitAngle = drift[axis] <= SHORT_DRIFT ? SHORT_TILT : TILT
  const isTilted = drift[axis] > MAX_DRIFT || drift[axis] > drift[other(axis)] * Math.tan((limitAngle * Math.PI) / 180)
  return isTilted ? null : { limit, axis, line: Math.round((limit.a[axis] + limit.b[axis]) / 2) }
}

/** Espaço entre dois pedaços ao longo da linha; negativo quando se sobrepõem. */
function gapBetween(p: Straight, q: Straight): number {
  const along = other(p.axis)
  const [[a, b], [c, d]] = [p, q].map(({ limit }) => [limit.a[along], limit.b[along]].sort((x, y) => x - y))
  return Math.max(a, c) - Math.min(b, d)
}

/**
 * Junta na mesma linha os pedaços quase alinhados. Manda o mais comprido, o que menos muda a planta.
 * Mureta e parede inteira não se misturam: entre elas o degrau pode ser de verdade.
 */
function alignLines(walls: Straight[]): Straight[] {
  const groups: Straight[][] = []
  for (const wall of [...walls].sort((p, q) => lengthOf(q.limit) - lengthOf(p.limit))) {
    const group = groups.find((members) =>
      members[0].axis === wall.axis && members[0].limit.height === wall.limit.height && Math.abs(members[0].line - wall.line) <= SAME_LINE &&
      members.every((m) => gapBetween(m, wall) >= -OVERLAP) && members.some((m) => gapBetween(m, wall) <= DOOR_GAP))
    if (group) group.push(wall)
    else groups.push([wall])
  }
  return groups.flatMap((members) => members.map((m) => ({ ...m, line: members[0].line })))
}

/** As novas pontas de todas as paredes e divisas. */
function adjust(project: Project, aligns: boolean): Map<string, Ends> {
  const limits = limitsOf(project)
  const found = project.walls.flatMap((w) => straightOf(w) ?? [])
  const straight = aligns ? alignLines(found) : found
  const result = new Map<string, Ends>()

  // Primeiro as inclinadas e as divisas sem parede: a ponta só acompanha a parede em que encosta.
  for (const w of limits) {
    if (straight.some((s) => s.limit === w)) continue
    const own = axisOf(w)
    const ends = (['a', 'b'] as const).map((end): Point => {
      const p: Point = [...w[end]]
      let touches = false
      for (const s of straight) {
        if (s.axis === own) continue
        if (locate(s.limit, w[end]).distance > 20) continue
        const k = other(s.axis)
        const span = s.limit.b[k] - s.limit.a[k]
        const old = s.limit.a[s.axis] + ((s.limit.b[s.axis] - s.limit.a[s.axis]) * (w[end][k] - s.limit.a[k])) / span
        p[s.axis] = Math.round(w[end][s.axis] + s.line - old)
        // Encostada no meio da parede, não há o que fechar; na beirada, a ponta ainda precisa entrar nela.
        touches ||= Math.abs(p[s.axis] - s.line) <= 20
      }
      if (touches || !project.walls.some((x) => x === w)) return p
      // Não alcança a vizinha, ou passa dela: corre na própria direção até a linha dela.
      const reached = straight
        .filter((s) => locate(s.limit, w[end]).distance <= CORNER)
        .flatMap((s) => {
          const q = intersect(w.a, direction(w.a, w.b), at(s.axis, s.line, 0), at(s.axis, 0, 1))
          return q ? [q] : []
        })
        .filter((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) <= CORNER * 2)
        .sort((x, y) => Math.hypot(x[0] - p[0], x[1] - p[1]) - Math.hypot(y[0] - p[0], y[1] - p[1]))[0]
      return reached ? [Math.round(reached[0]), Math.round(reached[1])] : p
    })
    result.set(w.id, { a: ends[0], b: ends[1] })
  }

  for (const { limit, axis, line } of straight) {
    const along = other(axis)
    const openings = project.openings.filter((o) => o.wall === limit.id)
    const ends = (['a', 'b'] as const).map((end) => {
      const now = limit[end][along]
      const joined: number[] = []
      const crossing = project.walls.flatMap((w): number[] => {
        if (w === limit || locate(w, limit[end]).distance > CORNER) return []
        const s = straight.find((x) => x.limit === w)
        if (!s) {
          const next = result.get(w.id)!
          const cross = intersect(at(axis, line, 0), at(axis, 0, 1), next.a, direction(next.a, next.b))
          return cross ? [Math.round(cross[along])] : []
        }
        if (s.axis !== axis) return [s.line]
        // Dois pedaços da mesma linha quase encostados: encontram-se no meio do caminho.
        const near = [w.a, w.b].map((p) => p[along]).find((v) => Math.abs(v - now) <= CORNER)
        if (s.line === line && near !== undefined) joined.push(Math.round((near + now) / 2))
        return []
      })
      const reach = CORNER + limit.thickness
      const nearest = (values: number[]) =>
        values.filter((t) => Math.abs(t - now) <= reach).sort((p, q) => Math.abs(p - now) - Math.abs(q - now))[0]
      const target = nearest(crossing) ?? nearest(joined)
      if (target === undefined) return now
      // Não se corta o pedaço em que há uma porta ou janela.
      const sign = Math.sign(limit.b[along] - limit.a[along])
      const cuts = openings.some((o) => (end === 'a'
        ? (target - now) * sign > o.offset
        : (now - target) * sign > lengthOf(limit) - o.offset - o.width))
      return cuts ? now : target
    })
    const isGone = (ends[1] - ends[0]) * Math.sign(limit.b[along] - limit.a[along]) < MIN_WALL
    const [a, b] = isGone ? [limit.a[along], limit.b[along]] : ends
    result.set(limit.id, { a: at(axis, line, a), b: at(axis, line, b) })
  }
  return result
}

/** Portas e janelas no mesmo lugar da foto. Só anda, ou estreita um pouco, a que ficou em cima de uma parede. */
function placeOpenings(before: Project, shell: Project): Opening[] | null {
  let openings = before.openings.map((o) => {
    const [old, next] = [before, shell].map((p) => p.walls.find((w) => w.id === o.wall)!)
    const center = add(old.a, direction(old.a, old.b), o.offset + o.width / 2)
    return { ...o, offset: Math.max(0, Math.round(locate(next, center).along - o.width / 2)) }
  })
  for (const { id } of before.openings) {
    const o = openings.find((x) => x.id === id)!
    const wall = shell.walls.find((w) => w.id === o.wall)!
    const free = gaps({ ...shell, openings }, wall, id)
    if (free.some(([start, end]) => start <= o.offset + 1 && end >= o.offset + o.width - 1 && o.offset + o.width <= lengthOf(wall))) continue
    const center = o.offset + o.width / 2
    const widest = free
      .filter(([start, end]) => center > start && center < end)
      .reduce((most, [start, end]) => Math.max(most, end - start), 0)
    const width = widest >= o.width ? o.width : widest
    const offset = width >= o.width - MAX_NARROWING ? fit(free, center, width) : null
    if (offset === null) return null
    openings = openings.map((x) => (x.id === id ? { ...x, offset, width } : x))
  }
  return openings
}

function apply(before: Project, aligns: boolean): Project | null {
  const ends = adjust(before, aligns)
  const move = <T extends Limit>(w: T): T => ({ ...w, ...ends.get(w.id) })
  const shell: Project = { ...before, walls: before.walls.map(move), dividers: before.dividers.map(move) }
  if (limitsOf(shell).some((w) => lengthOf(w) < MIN_WALL && lengthOf(limitsOf(before).find((x) => x.id === w.id)!) >= MIN_WALL)) return null
  const openings = placeOpenings(before, shell)
  if (!openings) return null
  const offsets = moveAlongWalls(before, shell, placedFurniture(before))
  const after = projectSchema.safeParse({
    ...shell,
    openings,
    dimensions: followDrawing({
      ...shell,
      dimensions: before.dimensions.filter((d) => measureDimension(before, d) === null || measureDimension(shell, d) !== null),
    }),
    furniture: before.furniture.map((f) => ({ ...f, offset: offsets.get(f.id)! })),
  })
  if (!after.success) return null
  return keepsRooms(before, after.data) ? after.data : null
}

/** Se os cômodos continuam fechados, e os que eram separados continuam separados. */
function keepsRooms(before: Project, after: Project): boolean {
  return before.rooms.every((r) => {
    const [old, next] = [before, after].map((p) => freeArea(p, r.point))
    return !old || (next !== null && before.rooms.every((x) => covers(old, x.point) || !covers(next, x.point)))
  })
}

/** Uma quina fechada pode deixar outra ao alcance, então repete até nada mais mudar. */
const MAX_ROUNDS = 5

/** A planta com as paredes retas e as quinas fechadas. Se o ajuste estragar alguma coisa, vale o que foi desenhado. */
export function straighten(project: Project): Project {
  let current = project
  for (let i = 0; i < MAX_ROUNDS; i++) {
    const next = apply(current, true) ?? apply(current, false)
    if (!next || JSON.stringify(next) === JSON.stringify(current)) break
    current = next
  }
  return current
}

/**
 * A planta pronta para o 3D. Endireitar pode mudar um cômodo em poucos centímetros, então as medidas que a
 * pessoa digitou ou conferiu são aplicadas de novo por cima: elas valem mais que o traço.
 */
export function finishPlan(project: Project, values: Record<string, number>): Project {
  const correction = correctDimensions(straighten(project), values)
  return correction.ok ? correction.project : project
}
