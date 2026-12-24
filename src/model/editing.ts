import { roomAreas, roomAt } from './collision'
import { axisOf, limitsOf, moveAlongWalls, placedFurniture, type Axis, type Limit } from './correction'
import { add, covers, direction, freeArea, intersect, measureDimension, polygonArea, type Area } from './geometry'
import { projectSchema, type Dimension, type Opening, type Point, type Project, type Room, type Wall } from './schema'

/**
 * Consertos que a pessoa faz sobre a leitura: cada função recebe um projeto e devolve outro,
 * já validado, ou o motivo de não dar. Nenhuma altera o projeto recebido, e é isso que torna
 * o desfazer simples: basta guardar os projetos anteriores.
 */
export type Edit = { ok: true; project: Project; id: string } | { ok: false; message: string }
export type Selection = { kind: 'wall' | 'opening' | 'room'; id: string }

/** Folga para considerar que a ponta de uma parede encosta em outra. */
const TOUCH = 20
/** Duas pontas a esta distância são um canto que a mão não fechou: ninguém passa por ali. */
const CORNER = 200
const MIN_WALL = 300
const MIN_OPENING = 400
/** Maior distância entre duas paredes que ainda pode ser um vão de porta ou janela. */
const MAX_GAP = 3000
/** Vão mais largo que isto não é de uma folha só; a porta fica com a largura de uma entrada. */
const WIDEST_LEAF = 1200
const WIDE_LEAF = 900
const LOW_WALL = 1100
/** As posições desenhadas à mão são arredondadas: a mão não tem precisão de milímetro. */
const STEP = 5
const THICKNESS = 150
/** Inclinação, em graus, que ainda é tremor da mão: a parede fica reta. Ao desenhar, a folga é maior. */
const STRAIGHT = 6
const STRAIGHT_DRAWING = 10

const NEW_OPENING = {
  door: { width: 800, height: 2100, sill: 0 },
  'sliding-door': { width: 1400, height: 2100, sill: 0 },
  window: { width: 1200, height: 1200, sill: 1000 },
} as const

export const ROOM_LABELS: Record<Room['type'], string> = {
  bedroom: 'Quarto', living: 'Sala', kitchen: 'Cozinha', bathroom: 'Banheiro',
  laundry: 'Área de serviço', balcony: 'Terraço', office: 'Escritório',
}

const list = new Intl.ListFormat('pt-BR')
const fail = (message: string): Edit => ({ ok: false, message })
const other = (axis: Axis): Axis => (axis === 0 ? 1 : 0)
const lengthOf = (w: Limit) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])
const round = (v: number) => Math.round(v / STEP) * STEP
const span = (w: Limit, axis: Axis): [number, number] => [Math.min(w.a[axis], w.b[axis]), Math.max(w.a[axis], w.b[axis])]

/** Medida que veio do próprio desenho muda junto com ele; a que foi lida na planta, não. */
export const followDrawing = (project: Project): Dimension[] =>
  project.dimensions.flatMap((d) => {
    if (d.source !== 'user') return [d]
    const value = Math.round(measureDimension(project, d) ?? 0)
    return value > 0 ? [{ ...d, value }] : []
  })

function done(project: Project, id: string, message = 'Assim, uma porta ou janela não cabe mais na parede'): Edit {
  const result = projectSchema.safeParse({ ...project, dimensions: followDrawing(project) })
  return result.success ? { ok: true, project: result.data, id } : fail(message)
}

function newId(project: Project, prefix: string): string {
  const used = new Set([...limitsOf(project), ...project.openings, ...project.rooms].map((x) => x.id))
  let n = 1
  while (used.has(`${prefix}-${n}`)) n++
  return `${prefix}-${n}`
}

/** O valor mais próximo entre os candidatos, se estiver ao alcance; senão, o próprio valor arredondado. */
function snapTo(value: number, candidates: number[], reach: number): number {
  const nearest = candidates.reduce<number | null>(
    (best, c) => (Math.abs(c - value) <= Math.abs((best ?? Infinity) - value) ? c : best), null)
  return nearest !== null && Math.abs(nearest - value) <= reach ? nearest : round(value)
}

/** Alinhamentos em que uma parede pode grudar: o eixo das paralelas e as pontas das que vêm de lado. */
const alignments = (limits: Limit[], axis: Axis, ignore: (p: Point) => boolean = () => false) =>
  limits
    .filter((w) => axisOf(w) !== null)
    .flatMap((w) => [w.a, w.b].filter((p) => axisOf(w) === axis || !ignore(p)))
    .map((p) => p[axis])

/** Posição do ponto em relação à parede: quanto anda ao longo dela e a que distância fica do corpo dela. */
export function locate(wall: Limit, point: Point): { along: number; distance: number } {
  const dir = direction(wall.a, wall.b)
  const along = (point[0] - wall.a[0]) * dir[0] + (point[1] - wall.a[1]) * dir[1]
  const foot = add(wall.a, dir, Math.max(0, Math.min(lengthOf(wall), along)))
  return { along, distance: Math.max(0, Math.hypot(point[0] - foot[0], point[1] - foot[1]) - wall.thickness / 2) }
}

const isNear = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= TOUCH
const touches = (wall: Limit, point: Point) => locate(wall, point).distance <= TOUCH
const rounded = ([x, y]: Point): Point => [Math.round(x), Math.round(y)]
/** Onde as linhas de duas paredes se cruzam, mesmo fora delas; null se forem paralelas. */
const meet = (w: Limit, v: Pick<Limit, 'a' | 'b'>) => {
  const p = intersect(w.a, direction(w.a, w.b), v.a, direction(v.a, v.b))
  return p && rounded(p)
}

/** Para onde vai a ponta `p` de `w` quando a parede em que ela encosta sai de `old` para `next`: corre na própria linha. */
function follow(w: Limit, p: Point, old: Limit, next: Pick<Limit, 'a' | 'b'>): Point | null {
  const [before, after] = [old, next].map((v) => intersect(w.a, direction(w.a, w.b), v.a, direction(v.a, v.b)))
  return before && after && rounded([p[0] + after[0] - before[0], p[1] + after[1] - before[1]])
}

/** Eixo em que o traço de `from` a `to` está quase alinhado: 0 se está de pé, 1 se deitado, null se inclinado. */
function almostStraight(from: Point, to: Point, degrees: number): Axis | null {
  const [dx, dy] = [Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])]
  const limit = Math.tan((degrees * Math.PI) / 180)
  return dx <= dy * limit ? 0 : dy <= dx * limit ? 1 : null
}

type Range = [number, number]

/** Trechos da parede tomados pelas paredes que chegam nela ou a cruzam. */
function junctions(project: Project, wall: Wall): Range[] {
  const dir = direction(wall.a, wall.b)
  return project.walls.flatMap((w): Range[] => {
    if (w.id === wall.id) return []
    const d = direction(w.a, w.b)
    const sine = dir[0] * d[1] - dir[1] * d[0]
    if (Math.abs(sine) < 1e-6) return []
    const [dx, dy] = [w.a[0] - wall.a[0], w.a[1] - wall.a[1]]
    const along = (dx * d[1] - dy * d[0]) / sine
    const onOther = (dx * dir[1] - dy * dir[0]) / sine
    const reach = wall.thickness / 2 + TOUCH
    if (onOther < -reach || onOther > lengthOf(w) + reach) return []
    const half = w.thickness / 2 / Math.abs(sine)
    // Uma parede mais adiante na mesma linha não chega a encostar nesta.
    if (along + half < 0 || along - half > lengthOf(wall)) return []
    return [[along - half, along + half]]
  })
}

/** Trechos livres de uma parede, onde cabe porta ou janela. */
export function gaps(project: Project, wall: Wall, except?: string): Range[] {
  const taken = [
    ...junctions(project, wall),
    ...project.openings.filter((o) => o.wall === wall.id && o.id !== except).map((o): Range => [o.offset, o.offset + o.width]),
  ].sort((p, q) => p[0] - q[0])
  const free: Range[] = []
  let from = 0
  for (const [start, end] of taken) {
    if (start > from) free.push([Math.ceil(from), Math.floor(start)])
    from = Math.max(from, end)
  }
  if (lengthOf(wall) > from) free.push([Math.ceil(from), Math.floor(lengthOf(wall))])
  return free
}

/** Começo do vão no trecho livre mais próximo do centro pedido, ou null se não couber em nenhum. */
export function fit(free: Range[], center: number, width: number): number | null {
  return free
    .filter(([start, end]) => end - start >= width)
    .map(([start, end]) => Math.max(start, Math.min(end - width, round(center - width / 2))))
    .reduce<number | null>(
      (best, o) => (best === null || Math.abs(o + width / 2 - center) < Math.abs(best + width / 2 - center) ? o : best), null)
}

/** Portas e janelas atravessadas por alguma parede. */
function crossed(project: Project): Set<string> {
  const ids = project.openings.filter((o) => {
    const wall = project.walls.find((w) => w.id === o.wall)
    return wall && junctions(project, wall).some(([start, end]) => start < o.offset + o.width - 1 && end > o.offset + 1)
  })
  return new Set(ids.map((o) => o.id))
}

type Moved = Map<string, Pick<Limit, 'a' | 'b'>>

/** Troca paredes e divisas de lugar mantendo portas e janelas paradas na foto, e os móveis junto da parede deles. */
function withLimits(before: Project, moved: Moved, id: string, turned: string[] = []): Edit {
  const apply = <T extends Limit>(w: T): T => ({ ...w, ...moved.get(w.id) })
  const inverted = limitsOf(before).some((w) => {
    const next = apply(w)
    // Quem está sendo girada pode apontar para qualquer lado; só não pode sumir.
    if (turned.includes(w.id)) return lengthOf(next) < 100
    const dir = direction(w.a, w.b)
    return (next.b[0] - next.a[0]) * dir[0] + (next.b[1] - next.a[1]) * dir[1] < 50
  })
  if (inverted) return fail('A parede não pode passar por cima de outra')

  const shell: Project = {
    ...before,
    walls: before.walls.map(apply),
    dividers: before.dividers.map(apply),
  }
  const openings = before.openings.map((o) => {
    const [old, next] = [before, shell].map((p) => p.walls.find((w) => w.id === o.wall)!)
    if (old.a === next.a && old.b === next.b) return o
    const [u, v] = [direction(old.a, old.b), direction(next.a, next.b)]
    if (Math.hypot(u[0] - v[0], u[1] - v[1]) < 1e-3) {
      return { ...o, offset: Math.round(locate(next, add(old.a, u, o.offset)).along) }
    }
    // A parede girou: o vão gira com ela, na mesma posição em relação ao comprimento.
    const center = ((o.offset + o.width / 2) * lengthOf(next)) / lengthOf(old)
    const last = Math.floor(lengthOf(next)) - o.width
    return { ...o, offset: Math.round(Math.max(0, Math.min(last, center - o.width / 2))) }
  })
  const offsets = moveAlongWalls(before, shell, placedFurniture(before))
  const after: Project = {
    ...shell,
    openings,
    // Entre paredes que deixaram de ser paralelas não há mais uma medida única.
    dimensions: before.dimensions.filter((d) => measureDimension(before, d) === null || measureDimension(shell, d) !== null),
    furniture: before.furniture.map((f) => ({ ...f, offset: offsets.get(f.id)! })),
  }
  const already = crossed(before)
  if ([...crossed(after)].some((o) => !already.has(o))) return fail('A parede ficaria em cima de uma porta ou janela')
  return done(after, id)
}

/**
 * As paredes que encostavam nas que mudaram esticam ou encolhem até alcançá-las, sem mudar de ângulo,
 * para o cômodo continuar fechado.
 */
function reattach(project: Project, moved: Moved): Moved {
  const result: Moved = new Map(moved)
  for (const w of limitsOf(project)) {
    if (moved.has(w.id)) continue
    const ends = (['a', 'b'] as const).map((end): Point => {
      for (const [id, next] of moved) {
        const old = limitsOf(project).find((l) => l.id === id)!
        if (!touches(old, w[end])) continue
        const at = follow(w, w[end], old, next)
        if (!at || locate({ ...old, ...next }, at).distance > TOUCH) continue
        // No canto, o mesmo ponto nas duas: é o que fecha a quina.
        return [next.a, next.b].find((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) <= 3) ?? at
      }
      return w[end]
    })
    if (ends[0] !== w.a || ends[1] !== w.b) result.set(w.id, { a: ends[0], b: ends[1] })
  }
  return result
}

/** Completa a quina: a parede em cuja linha esta para estica até ela, se faltou pouco, ou perde a sobra, se passou. */
function closeCorners(project: Project, wall: Limit, moved: Moved, reach: number): Moved {
  const axis = axisOf(wall)
  if (axis === null) return moved
  const along = other(axis)
  const line = wall.a[axis]
  for (const original of project.walls) {
    const w = { ...original, ...moved.get(original.id) }
    if (w.id === wall.id || axisOf(w) !== along) continue
    if (w.a[along] !== wall.a[along] && w.a[along] !== wall.b[along]) continue
    const [low, high] = span(w, axis)
    const end = Math.abs(w.a[axis] - line) < Math.abs(w.b[axis] - line) ? 'a' : 'b'
    const gap = Math.abs(w[end][axis] - line)
    if (gap === 0) continue
    if (line < low || line > high) {
      if (gap > Math.max(reach, CORNER)) continue
    } else {
      // Só apara sobra pequena, em que não há outra parede, porta nem janela.
      const isUsed = limitsOf(project).some((l) => l.id !== w.id && l.id !== wall.id && (touches(l, w[end]) || isNear(l.a, w[end]) || isNear(l.b, w[end])))
      const [start, stop] = end === 'a' ? [0, gap] : [lengthOf(w) - gap, lengthOf(w)]
      const hasOpening = project.openings.some((o) => o.wall === w.id && o.offset < stop && o.offset + o.width > start)
      if (gap > reach || isUsed || hasOpening) continue
    }
    moved.set(w.id, { a: w.a, b: w.b, [end]: axis === 0 ? [line, w[end][1]] : [w[end][0], line] })
  }
  return moved
}

/** Gruda o ponto na ponta de parede mais próxima ou, se não houver, no meio da parede mais próxima. */
function stick(limits: Limit[], point: Point, reach: number): Point {
  const nearest = (points: Point[]) =>
    points
      .map((p) => ({ p, distance: Math.hypot(p[0] - point[0], p[1] - point[1]) }))
      .filter(({ distance }) => distance <= reach)
      .sort((p, q) => p.distance - q.distance)[0]?.p
  const feet = limits.map((w) =>
    add(w.a, direction(w.a, w.b), Math.max(0, Math.min(lengthOf(w), locate(w, point).along))))
  return rounded(nearest(limits.flatMap((w) => [w.a, w.b])) ?? nearest(feet) ?? [round(point[0]), round(point[1])])
}

/** Arrasta a parede pelo meio. Solta, ela vai para qualquer lado; presa a outras, anda de lado e as leva junto. */
export function dragWall(project: Project, id: string, [dx, dy]: Point, snap = 0): Edit {
  const wall = project.walls.find((w) => w.id === id)!
  const axis = axisOf(wall)
  const others = limitsOf(project).filter((w) => w.id !== id)
  const isLoose = !others.some((w) => [w.a, w.b].some((p) => touches(wall, p)) || [wall.a, wall.b].some((p) => touches(w, p)))
  if (isLoose) {
    const shift = [dx, dy].map((d, k) => {
      const targets = alignments(others, k as Axis)
      const ends = [wall.a[k], wall.b[k]].map((v) => snapTo(v + d, targets, snap) - v)
      return Math.abs(ends[0] - d) <= Math.abs(ends[1] - d) || !targets.includes(wall.b[k] + ends[1]) ? ends[0] : ends[1]
    })
    if (shift[0] === 0 && shift[1] === 0) return { ok: true, project, id }
    const place = (p: Point): Point => [p[0] + shift[0], p[1] + shift[1]]
    const next = { a: place(wall.a), b: place(wall.b) }
    return withLimits(project, closeCorners(project, { ...wall, ...next }, new Map([[id, next]]), snap), id)
  }
  if (axis !== null) return moveWall(project, id, axis === 0 ? dx : dy, snap)

  const dir = direction(wall.a, wall.b)
  const distance = round(dx * dir[1] - dy * dir[0])
  if (distance === 0) return { ok: true, project, id }
  const push = (p: Point) => add(p, [dir[1], -dir[0]], distance)
  const line = { a: push(wall.a), b: push(wall.b) }
  // Cada ponta corre pela parede em que está encostada; a ponta solta só anda de lado.
  const [a, b] = (['a', 'b'] as const).map((end): Point => {
    const neighbour = others.find((w) => touches(w, wall[end]) || [w.a, w.b].some((p) => isNear(p, wall[end])))
    const at = neighbour && meet(neighbour, line)
    return at && Math.hypot(at[0] - line[end][0], at[1] - line[end][1]) < Math.abs(distance) * 5 ? at : rounded(line[end])
  })
  return withLimits(project, reattach(project, new Map([[id, { a, b }]])), id, [id])
}

/**
 * Move a parede para o lado. As que encostam nela esticam ou encolhem junto, para o cômodo continuar
 * fechado; as que são continuação dela na mesma linha andam junto.
 */
export function moveWall(project: Project, id: string, delta: number, snap = 0): Edit {
  const wall = project.walls.find((w) => w.id === id)
  const axis = wall && axisOf(wall)
  if (!wall || axis === null || axis === undefined) return fail('Só uma parede reta anda assim')
  const along = other(axis)
  const line = wall.a[axis]

  const chain: Limit[] = [wall]
  for (const part of chain) {
    for (const w of project.walls) {
      if (chain.includes(w) || axisOf(w) !== axis || w.a[axis] !== line) continue
      const [low, high] = span(part, along)
      const [start, end] = span(w, along)
      if (start <= high + TOUCH && end >= low - TOUCH) chain.push(w)
    }
  }
  const rest = limitsOf(project).filter((w) => !chain.some((c) => c.id === w.id))
  const attached = (p: Point) =>
    chain.some((c) => {
      const [low, high] = span(c, along)
      const reach = c.thickness / 2 + TOUCH
      return Math.abs(p[axis] - line) <= reach && p[along] >= low - reach && p[along] <= high + reach
    })
  const shift = snapTo(line + delta, alignments(rest, axis, attached), snap) - line
  if (Math.abs(delta) < 1 || shift === 0) return { ok: true, project, id }

  const push = (p: Point): Point => (axis === 0 ? [p[0] + shift, p[1]] : [p[0], p[1] + shift])
  const moved: Moved = new Map(chain.map((c) => [c.id, { a: push(c.a), b: push(c.b) }]))
  const target = moved.get(id)!
  for (const w of rest) {
    if (axisOf(w) === axis) continue
    // A inclinada desliza na própria linha, para não mudar de ângulo.
    const pull = (p: Point) => (attached(p) ? ((axisOf(w) === null && follow(w, p, wall, target)) || push(p)) : p)
    const [a, b] = [pull(w.a), pull(w.b)]
    if (a !== w.a || b !== w.b) moved.set(w.id, { a, b })
  }
  return withLimits(project, moved, id)
}

/**
 * Onde para a ponta de uma parede reta: no eixo da parede mais próxima que a linha dela encontra.
 * Quem já encosta na face vai sempre até o eixo; de mais longe, só com o ímã.
 */
function endAt(value: number, walls: Wall[], axis: Axis, line: number, snap: number): number {
  const along = other(axis)
  let best = round(value)
  let nearest = Infinity
  for (const w of walls) {
    if (axisOf(w) === axis) continue
    const [low, high] = span(w, axis)
    const reach = Math.max(snap, w.thickness / 2 + TOUCH)
    if (line < low - Math.max(reach, CORNER) || line > high + Math.max(reach, CORNER)) continue
    const k = Math.max(0, Math.min(1, (line - w.a[axis]) / (w.b[axis] - w.a[axis] || 1)))
    const at = Math.round(w.a[along] + (w.b[along] - w.a[along]) * k)
    const distance = Math.abs(at - value)
    if (distance <= reach && distance < nearest) [best, nearest] = [at, distance]
  }
  return best
}

/**
 * Leva uma ponta da parede até `to`, girando a parede se for o caso. As que formam canto com ela
 * vão junto. Quase reta, a parede se endireita sozinha.
 */
export function moveWallEnd(project: Project, id: string, end: 'a' | 'b', to: Point, snap = 0): Edit {
  const wall = project.walls.find((w) => w.id === id)!
  const fixed = wall[end === 'a' ? 'b' : 'a']
  const corner = limitsOf(project).filter((w) => w.id !== id && (isNear(w.a, wall[end]) || isNear(w.b, wall[end])))
  const others = project.walls.filter((w) => w.id !== id && !corner.includes(w))

  const axis = almostStraight(fixed, to, STRAIGHT)
  let point: Point
  if (axis === null) point = stick(others, to, snap)
  else {
    const at = endAt(to[other(axis)], others, axis, fixed[axis], snap)
    point = axis === 0 ? [fixed[0], at] : [at, fixed[1]]
  }
  if (Math.hypot(point[0] - fixed[0], point[1] - fixed[1]) < 100) return fail('A parede ficaria curta demais')

  const moved: Moved = new Map([[id, { a: wall.a, b: wall.b, [end]: point }]])
  for (const w of corner) moved.set(w.id, { a: isNear(w.a, wall[end]) ? point : w.a, b: isNear(w.b, wall[end]) ? point : w.b })
  const turned = [...moved.keys()]
  return withLimits(project, closeCorners(project, { ...wall, ...moved.get(id)! }, reattach(project, moved), snap), id, turned)
}

/** Deixa a parede de pé ou deitada, o que estiver mais perto, girando em torno da ponta `a`. */
export function straightenWall(project: Project, id: string): Edit {
  const { a, b } = project.walls.find((w) => w.id === id)!
  const isUpright = Math.abs(b[0] - a[0]) < Math.abs(b[1] - a[1])
  return moveWallEnd(project, id, 'b', isUpright ? [a[0], b[1]] : [b[0], a[1]])
}

/** Muda o comprimento pela ponta solta ou, se as duas estiverem presas, pela `b`. As vizinhas ficam onde estão. */
export function setWallLength(project: Project, id: string, length: number): Edit {
  const wall = project.walls.find((w) => w.id === id)!
  const others = limitsOf(project).filter((w) => w.id !== id)
  const held = (p: Point) => others.some((w) => touches(w, p) || isNear(w.a, p) || isNear(w.b, p))
  const [fixed, end] = held(wall.b) && !held(wall.a) ? (['b', 'a'] as const) : (['a', 'b'] as const)
  const point = rounded(add(wall[fixed], direction(wall[fixed], wall[end]), length))
  return withLimits(project, new Map([[id, { a: wall.a, b: wall.b, [end]: point }]]), id)
}

/** Parede nova. Quase reta, ela se endireita; as pontas grudam nas paredes próximas. */
export function addWall(project: Project, from: Point, to: Point, snap = 0): Edit {
  if (Math.hypot(to[0] - from[0], to[1] - from[1]) < MIN_WALL) return fail('Arraste de uma ponta à outra da parede')
  const axis = almostStraight(from, to, STRAIGHT_DRAWING)
  let ends: Point[]
  if (axis === null) ends = [from, to].map((p) => stick(project.walls, p, snap))
  else {
    const line = snapTo(from[axis], alignments(project.walls, axis), snap)
    ends = [from, to].map((p): Point => {
      const at = endAt(p[other(axis)], project.walls, axis, line, snap)
      return axis === 0 ? [line, at] : [at, line]
    })
  }
  const thickness = commonThickness(project)
  const wall: Wall = { id: newId(project, 'parede'), a: ends[0], b: ends[1], thickness }
  if (lengthOf(wall) < MIN_WALL) return fail('Arraste de uma ponta à outra da parede')

  const dir = direction(wall.a, wall.b)
  const isRepeated = project.walls.some((w) => {
    const d = direction(w.a, w.b)
    if (Math.abs(dir[0] * d[1] - dir[1] * d[0]) > 0.05) return false
    const [start, end] = [w.a, w.b].map((p) => locate(wall, p).along).sort((p, q) => p - q)
    const middle = add(wall.a, dir, (Math.max(0, start) + Math.min(lengthOf(wall), end)) / 2)
    return Math.min(lengthOf(wall), end) - Math.max(0, start) > TOUCH && locate(w, middle).distance < thickness / 2
  })
  if (isRepeated) return fail('Já existe uma parede nesse lugar')
  const next: Project = { ...project, walls: [...project.walls, wall] }
  const already = crossed(project)
  if ([...crossed(next)].some((o) => !already.has(o))) return fail('A parede ficaria em cima de uma porta ou janela')
  return withLimits(next, closeCorners(next, wall, new Map(), snap), wall.id)
}

/** A ponta não encosta em nada. */
const isLoose = (limits: Limit[], wall: Wall, end: 'a' | 'b') =>
  !limits.some((w) => w.id !== wall.id && (locate(w, wall[end]).distance <= 1 || isNear(w.a, wall[end]) || isNear(w.b, wall[end])))

/** Pontas que não encostam em nada: é por onde um cômodo fica aberto. */
export function looseEnds(project: Project): Point[] {
  const limits = limitsOf(project)
  return project.walls.flatMap((wall) => (['a', 'b'] as const).filter((end) => isLoose(limits, wall, end)).map((end) => wall[end]))
}

function commonThickness(project: Project): number {
  if (project.walls.length === 0) return THICKNESS
  const count = new Map<number, number>()
  for (const w of project.walls) count.set(w.thickness, (count.get(w.thickness) ?? 0) + 1)
  return [...count].reduce((best, c) => (c[1] > best[1] ? c : best))[0]
}

export function setWall(project: Project, id: string, change: { thickness?: number; low?: boolean; height?: number }): Edit {
  const walls = project.walls.map((w) => {
    if (w.id !== id) return w
    const next = { ...w, thickness: change.thickness ?? w.thickness }
    if (change.low === true) next.height = LOW_WALL
    if (change.height !== undefined) next.height = change.height
    // Da altura do teto, ela é uma parede comum.
    if (change.low === false || (next.height ?? 0) >= project.ceilingHeight) delete next.height
    return next
  })
  return done({ ...project, walls }, id, 'A parede ficaria mais baixa que a porta ou janela dela')
}

/** O que está preso à parede e sai junto com ela. */
export const attachedTo = (project: Project, id: string) => ({
  openings: project.openings.filter((o) => o.wall === id),
  dimensions: project.dimensions.filter((d) => d.between.includes(id)),
  furniture: project.furniture.filter((f) => f.wall === id),
})

export function remove(project: Project, { kind, id }: Selection): Edit {
  if (kind === 'opening') return done({ ...project, openings: project.openings.filter((o) => o.id !== id) }, id)
  if (kind === 'room') {
    const dimensions = project.dimensions.map(({ room, ...d }): Dimension => (room === id || !room ? d : { ...d, room }))
    return done({ ...project, dimensions, rooms: project.rooms.filter((r) => r.id !== id) }, id)
  }
  return done(
    {
      ...project,
      walls: project.walls.filter((w) => w.id !== id),
      openings: project.openings.filter((o) => o.wall !== id),
      dimensions: project.dimensions.filter((d) => !d.between.includes(id)),
      furniture: project.furniture.filter((f) => f.wall !== id),
    },
    id,
  )
}

/** Apaga o desenho inteiro, para recomeçar sobre a mesma foto. */
export const clearPlan = (project: Project): Edit =>
  done({ ...project, walls: [], dividers: [], openings: [], rooms: [], dimensions: [], furniture: [] }, '')

/**
 * Leva o desenho inteiro para outra escala, ponto a ponto. Porta e janela com o tamanho padrão, posto por um toque,
 * continuam com ele; as riscadas sobre a foto acompanham a foto. Null se o desenho não couber na escala nova.
 */
export function redraw(project: Project, place: (point: Point) => Point): Project | null {
  const move = <T extends Limit>(w: T): T => ({ ...w, a: rounded(place(w.a)), b: rounded(place(w.b)) })
  const attempt = (keepsStandard: boolean) => done({
    ...project,
    walls: project.walls.map(move),
    dividers: project.dividers.map(move),
    rooms: project.rooms.map((r) => ({ ...r, point: rounded(place(r.point)) })),
    openings: project.openings.map((o) => {
      const wall = project.walls.find((w) => w.id === o.wall)!
      const moved = move(wall)
      const longest = Math.floor(lengthOf(moved))
      const dir = direction(wall.a, wall.b)
      const [start, end] = [o.offset, o.offset + o.width].map((along) =>
        Math.max(0, Math.min(longest, Math.round(locate(moved, place(add(wall.a, dir, along))).along))))
      if (!keepsStandard || o.width !== NEW_OPENING[o.type].width) return { ...o, offset: start, width: end - start }
      const width = Math.min(o.width, longest)
      return { ...o, width, offset: Math.round(Math.max(0, Math.min(longest - width, (start + end - width) / 2))) }
    }),
  }, '')
  // Num apartamento que encolheu, duas portas de tamanho padrão podem se encostar.
  const [first, second] = [attempt(true), attempt(false)]
  return first.ok ? first.project : second.ok ? second.project : null
}

const nearestWall = (project: Project, point: Point) =>
  project.walls
    .map((wall) => ({ wall, ...locate(wall, point) }))
    .reduce<{ wall: Wall; along: number; distance: number } | null>((best, w) => (best && best.distance <= w.distance ? best : w), null)

type Side = { inside: boolean; room: Room | null; size: number }

/** O que há de cada lado do vão: [esquerda, direita] de quem anda de `a` para `b`. */
function sidesOf(project: Project, wall: Wall, along: number): [Side, Side] {
  const dir = direction(wall.a, wall.b)
  const middle = add(wall.a, dir, along)
  const areas = roomAreas(project)
  const beside = (k: number): Side => {
    const point = add(middle, [dir[1], -dir[0]], k * (wall.thickness / 2 + 150))
    const free = freeArea(project, point)
    const size = (free ?? []).reduce((sum, p) => sum + polygonArea(p), 0)
    return { inside: free !== null, room: roomAt(areas, point), size }
  }
  return [beside(1), beside(-1)]
}

/** Espaço vazio entre a ponta solta de uma parede e o que há adiante na linha dela. É como a planta desenha uma porta. */
type Gap = { wall: Wall; end: 'a' | 'b'; from: Point; to: Point }

function openGaps(project: Project): Gap[] {
  const limits = limitsOf(project)
  return project.walls.flatMap((wall) =>
    (['a', 'b'] as const).flatMap((end): Gap[] => {
      if (!isLoose(limits, wall, end)) return []
      const from = wall[end]
      const dir = direction(wall[end === 'a' ? 'b' : 'a'], from)
      const ahead = (p: Point) => (p[0] - from[0]) * dir[0] + (p[1] - from[1]) * dir[1]
      const aside = (p: Point) => Math.abs((p[0] - from[0]) * dir[1] - (p[1] - from[1]) * dir[0])
      const reached = project.walls.flatMap((w): number[] => {
        if (w.id === wall.id) return []
        const d = direction(w.a, w.b)
        // Continuação da mesma parede, do outro lado do vão.
        if (Math.abs(dir[0] * d[1] - dir[1] * d[0]) < 0.1) return [w.a, w.b].filter((p) => aside(p) <= wall.thickness).map(ahead)
        const p = intersect(from, dir, w.a, d)!
        const { along } = locate(w, p)
        return along >= -CORNER && along <= lengthOf(w) + CORNER ? [ahead(p)] : []
      })
      const length = Math.min(...reached.filter((t) => t > 0))
      return length >= MIN_OPENING && length <= MAX_GAP ? [{ wall, end, from, to: add(from, dir, length) }] : []
    }))
}

/** O vão aberto em que o ponto está, e a distância até o meio da espessura que a parede teria ali. */
function gapAt(project: Project, point: Point, reach: number): { gap: Gap; distance: number } | null {
  return openGaps(project)
    .map((gap) => ({ gap, distance: locate({ id: '', a: gap.from, b: gap.to, thickness: 0 }, point).distance }))
    .filter(({ distance }) => distance <= reach)
    .sort((p, q) => p.distance - q.distance)[0] ?? null
}

const isParallel = (a: Point, b: Point, c: Point, d: Point) => {
  const [u, v] = [direction(a, b), direction(c, d)]
  return Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.35
}

/**
 * Encolhe um pouco a porta ou janela em que a parede nova encostaria, para sobrar o batente entre as duas.
 * Acontece quando dois vãos se encontram na mesma quina: o primeiro a ser fechado ocupa o canto inteiro.
 */
const leaveJamb = (project: Project, at: Point, thickness: number): Project => ({
  ...project,
  openings: project.openings.map((o) => {
    const { along, distance } = locate(project.walls.find((w) => w.id === o.wall)!, at)
    const [low, high] = [Math.floor(along - thickness / 2), Math.ceil(along + thickness / 2)]
    let [start, end] = [o.offset, o.offset + o.width]
    if (distance > TOUCH || high <= start || low >= end) return o
    if (high - start < end - low) start = high
    else end = low
    return o.width - (end - start) > CORNER || end - start < MIN_OPENING ? o : { ...o, offset: start, width: end - start }
  }),
})

/** Completa a parede até o outro lado do vão e põe a porta ou janela ali. `drawn` é o trecho riscado, se a pessoa riscou. */
function fillGap(before: Project, { wall, end, from, to }: Gap, type: Opening['type'], at: Point, drawn?: [Point, Point]): Edit {
  const project = leaveJamb(before, to, wall.thickness)
  const moved: Moved = new Map([[wall.id, { a: wall.a, b: wall.b, [end]: rounded(to) }]])
  const closed = withLimits(project, closeCorners(project, { ...wall, ...moved.get(wall.id)! }, moved, TOUCH), wall.id)
  if (!closed.ok) return closed
  const whole = closed.project.walls.find((w) => w.id === wall.id)!
  const place = (points: Point[]) => points.map((p) => locate(whole, p).along).sort((p, q) => p - q)
  const [first, last] = place([from, to])
  let [start, end_] = gaps(closed.project, whole)
    .map(([s, e]): Range => [Math.max(s, Math.ceil(first)), Math.min(e, Math.floor(last))])
    .reduce((best, g) => (g[1] - g[0] > best[1] - best[0] ? g : best))
  if (drawn) {
    // Quem riscou quase o vão todo quis o vão todo.
    const [s, e] = place(drawn)
    if (s - start > CORNER) start = round(s)
    if (end_ - e > CORNER) end_ = round(e)
  } else if (type === 'door' && end_ - start > WIDEST_LEAF) {
    start = Math.max(start, Math.min(end_ - WIDE_LEAF, round(locate(whole, at).along - WIDE_LEAF / 2)))
    end_ = start + WIDE_LEAF
  }
  return insertOpening(closed.project, type, whole, start, end_ - start)
}

/**
 * Põe uma porta ou janela onde a pessoa tocou: no vão aberto entre duas paredes, que se completa,
 * ou na parede mais próxima, no trecho livre em que ela couber.
 */
export function addOpening(project: Project, type: Opening['type'], point: Point, reach: number): Edit {
  const near = nearestWall(project, point)
  const open = gapAt(project, point, Math.max(reach, CORNER))
  // Encostado num vão, quem escolheu "Porta" quer fechá-lo, mesmo que o toque pegue a beira de uma parede.
  const wins = open && (type === 'window' ? open.distance < near!.distance : open.distance <= Math.max(near!.distance, open.gap.wall.thickness))
  if (wins) return fillGap(project, open.gap, type, point)
  if (!near || near.distance > reach) return fail('Toque em cima de uma parede ou no vão entre duas')
  const { wall, along } = near
  const size = { ...NEW_OPENING[type] }

  const free = gaps(project, wall)
  let offset = fit(free, along, size.width)
  if (offset === null) {
    // Não cabe no tamanho padrão: usa o maior trecho livre, se ainda servir.
    const [start, end] = free.reduce<Range>((best, g) => (g[1] - g[0] > best[1] - best[0] ? g : best), [0, 0])
    if (end - start < MIN_OPENING) return fail('Não há espaço livre nessa parede')
    ;[offset, size.width] = [start, end - start] as [number, typeof size.width]
  }

  return insertOpening(project, type, wall, offset, size.width)
}

/** Porta ou janela riscada de uma ponta à outra: na parede, no vão aberto ou onde ainda não há parede. */
export function drawOpening(project: Project, type: Opening['type'], from: Point, to: Point, reach: number): Edit {
  const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
  if (Math.hypot(to[0] - from[0], to[1] - from[1]) < MIN_WALL) return addOpening(project, type, middle, reach)
  const near = nearestWall(project, middle)
  const far = Math.max(reach, CORNER)
  const open = gapAt(project, middle, far)
  if (open && open.distance < near!.distance && isParallel(from, to, open.gap.from, open.gap.to)) {
    return fillGap(project, open.gap, type, middle, [from, to])
  }
  if (near && near.distance <= far && isParallel(from, to, near.wall.a, near.wall.b)) {
    const { wall, along } = near
    const free = gaps(project, wall).find(([start, end]) => along >= start && along <= end)
    if (!free) return fail('Já existe algo nesse trecho da parede')
    const [start, end] = [from, to].map((p) => round(locate(wall, p).along)).sort((p, q) => p - q)
    const range = [Math.max(free[0], start), Math.min(free[1], end)]
    if (range[1] - range[0] < MIN_OPENING) return fail('Não há espaço livre nesse trecho da parede')
    return insertOpening(project, type, wall, range[0], range[1] - range[0])
  }

  // Ali não há parede nem ponta solta: cria a parede do vão, desde que ela ligue duas outras.
  const built = addWall(project, from, to, Math.max(far, MIN_WALL))
  const wall = built.ok && built.project.walls.find((w) => w.id === built.id)!
  if (!built.ok || !wall || isLoose(limitsOf(built.project), wall, 'a') || isLoose(limitsOf(built.project), wall, 'b')) {
    return fail('Risque em cima de uma parede ou no vão entre duas')
  }
  const [start, end] = gaps(built.project, wall).reduce<Range>((best, g) => (g[1] - g[0] > best[1] - best[0] ? g : best), [0, 0])
  if (end - start < MIN_OPENING) return fail('Esse vão é estreito demais')
  return insertOpening(built.project, type, wall, start, end - start)
}

/** Estica ou encolhe a porta ou janela por uma das pontas; a outra fica parada. */
export function moveOpeningEnd(project: Project, id: string, end: 'a' | 'b', to: Point): Edit {
  const opening = project.openings.find((o) => o.id === id)!
  const wall = project.walls.find((w) => w.id === opening.wall)!
  const middle = opening.offset + opening.width / 2
  const [low, high] = gaps(project, wall, id).find(([start, stop]) => middle >= start && middle <= stop) ?? [opening.offset, opening.offset + opening.width]
  const stop = opening.offset + opening.width
  const at = round(locate(wall, to).along)
  const [start, finish] = end === 'a'
    ? [Math.max(low, Math.min(stop - MIN_OPENING, at)), stop]
    : [opening.offset, Math.min(high, Math.max(opening.offset + MIN_OPENING, at))]
  return done({ ...project, openings: project.openings.map((o) => (o.id === id ? { ...o, offset: start, width: finish - start } : o)) }, id)
}

function insertOpening(project: Project, type: Opening['type'], wall: Wall, offset: number, width: number): Edit {
  const size = { ...NEW_OPENING[type], width }
  if (wall.height && wall.height < size.sill + size.height) return fail('Mureta não pode ter porta nem janela')
  const base = { id: newId(project, type === 'window' ? 'janela' : 'porta'), wall: wall.id, offset, ...size }
  let opening: Opening
  if (type === 'door') {
    const [left, right] = sidesOf(project, wall, offset + size.width / 2)
    // Porta que dá para fora é a entrada; entre dois cômodos, ela abre para dentro do quarto ou do banheiro.
    const isPrivate = ({ room }: Side) => room !== null && room.type !== 'living' && room.type !== 'kitchen'
    // Antes de os cômodos terem nome, o quarto ou banheiro costuma ser o espaço menor.
    const isUnnamed = !left.room && !right.room
    const prefersLeft = isUnnamed ? left.size < right.size : isPrivate(left) && !isPrivate(right)
    const opensTo = left.inside && (!right.inside || prefersLeft) ? 'left' : 'right'
    const entrance = left.inside !== right.inside && !project.openings.some((o) => o.type === 'door' && o.entrance)
    // A dobradiça fica do lado da parede mais próxima, para a folha aberta encostar nela.
    const [start, end] = gaps(project, wall).find((g) => offset >= g[0] && offset + size.width <= g[1])!
    const hinge = offset - start <= end - offset - size.width ? 'start' : 'end'
    opening = { ...base, type, hinge, opensTo, ...(entrance && { entrance }) }
  } else opening = { ...base, type }
  return done({ ...project, openings: [...project.openings, opening] }, base.id)
}

/** Leva o vão até o ponto. Ele corre na própria parede e só troca de parede quando o ponto se afasta dela. */
export function moveOpening(project: Project, id: string, center: Point, reach = 0): Edit {
  const opening = project.openings.find((o) => o.id === id)!
  const current = project.walls.find((w) => w.id === opening.wall)!
  const here = { wall: current, ...locate(current, center) }
  const near = here.distance <= reach ? here : nearestWall(project, center)!
  const offset = fit(gaps(project, near.wall, id), near.along, opening.width)
  if (offset === null) return fail('Não há espaço livre nessa parede')
  const openings = project.openings.map((o) => (o.id === id ? { ...o, wall: near.wall.id, offset } : o))
  return done({ ...project, openings }, id, 'Mureta não pode ter porta nem janela')
}

type OpeningChange = {
  width?: number
  height?: number
  sill?: number
  hinge?: 'start' | 'end'
  opensTo?: 'left' | 'right'
  entrance?: boolean
}

export function setOpening(project: Project, id: string, change: OpeningChange): Edit {
  const opening = project.openings.find((o) => o.id === id)!
  let { offset } = opening
  if (change.width !== undefined && change.width !== opening.width) {
    const free = gaps(project, project.walls.find((w) => w.id === opening.wall)!, id)
    const place = fit(free, offset + opening.width / 2, change.width)
    if (place === null) return fail('Essa largura não cabe no espaço livre da parede')
    offset = place
  }
  const openings = project.openings.map((o): Opening => {
    if (o.id === id) return { ...o, ...change, offset } as Opening
    // Só existe uma entrada: marcar esta desmarca a outra.
    return change.entrance && o.type === 'door' && o.entrance ? { ...o, entrance: false } : o
  })
  return done({ ...project, openings }, id, 'Com essa altura, o vão passa do topo da parede')
}

const freeName = (project: Project, name: string, except?: string) => {
  const used = project.rooms.filter((r) => r.id !== except).map((r) => r.name)
  let n = 1
  let result = name
  while (used.includes(result)) result = `${name} ${++n}`
  return result
}

export function addRoom(project: Project, point: Point, type: Room['type'] = 'bedroom'): Edit {
  const at: Point = [round(point[0]), round(point[1])]
  if (freeArea(project, at) === null) return fail('Aqui as paredes ainda não fecham. Ligue as pontas marcadas em vermelho')
  const room: Room = { id: newId(project, 'comodo'), type, name: freeName(project, ROOM_LABELS[type]), point: at }
  return done({ ...project, rooms: [...project.rooms, room] }, room.id)
}

export function setRoom(project: Project, id: string, change: { name?: string; type?: Room['type']; point?: Point }): Edit {
  const rooms = project.rooms.map((r): Room => {
    if (r.id !== id) return r
    const next = { ...r, ...change }
    // Trocar o tipo troca o nome, a não ser que a pessoa já tenha dado um nome próprio.
    const isDefault = [ROOM_LABELS[r.type], r.type === 'bedroom' && 'Dormitório'].includes(r.name.replace(/ \d+$/, ''))
    if (change.type && isDefault) next.name = freeName(project, ROOM_LABELS[change.type], id)
    if (change.point) next.point = [round(change.point[0]), round(change.point[1])]
    return next
  })
  return done({ ...project, rooms }, id, 'Escreva um nome para o cômodo')
}

/**
 * Cria a cota de largura e a de profundidade que faltarem num cômodo, com o valor do desenho,
 * para a pessoa corrigir pelo que está escrito na planta.
 */
export function addRoomDimensions(project: Project, id: string): Edit {
  const room = project.rooms.find((r) => r.id === id)!
  const created = ([0, 1] as const).flatMap((axis): Dimension[] => {
    const at = room.point[axis]
    const facing = limitsOf(project).filter((w) => {
      const [low, high] = span(w, other(axis))
      return axisOf(w) === axis && room.point[other(axis)] >= low && room.point[other(axis)] <= high
    })
    const before = facing.filter((w) => w.a[axis] < at).sort((p, q) => q.a[axis] - p.a[axis])[0]
    const after = facing.filter((w) => w.a[axis] >= at).sort((p, q) => p.a[axis] - q.a[axis])[0]
    if (!before || !after) return []
    if (project.dimensions.some((d) => d.between.includes(before.id) && d.between.includes(after.id))) return []
    const value = Math.round(after.a[axis] - before.a[axis] - (before.thickness + after.thickness) / 2)
    const base = `${room.name}, ${axis === 0 ? 'largura' : 'profundidade'}`
    let name = base
    for (let n = 2; project.dimensions.some((d) => d.name === name); n++) name = `${base} ${n}`
    return value > 0 ? [{ name, between: [before.id, after.id], room: id, value, source: 'user', confirmed: false }] : []
  })
  if (created.length === 0) return fail('Este cômodo já tem as duas medidas')
  return done({ ...project, dimensions: [...project.dimensions, ...created] }, id)
}

/** Largura e profundidade de todos os cômodos que ainda não têm. */
export function addAllDimensions(project: Project): Edit {
  let current = project
  for (const room of project.rooms) {
    const edit = addRoomDimensions(current, room.id)
    if (edit.ok) current = edit.project
  }
  return current === project ? fail('Todos os cômodos já têm medidas') : { ok: true, project: current, id: '' }
}

/** O que impede de gerar o 3D. */
export function planIssues(project: Project): string[] {
  if (project.walls.length === 0) return ['Desenhe as paredes sobre a foto']
  const issues: string[] = []
  if (project.rooms.length === 0) issues.push('Marque pelo menos um cômodo')
  for (const r of project.rooms) {
    if (freeArea(project, r.point) === null) {
      issues.push(`${r.name}: falta parede em volta, ou o nome está fora do cômodo`)
    }
  }
  if (!project.openings.some((o) => o.type === 'door' && o.entrance)) issues.push('Marque qual porta é a entrada')
  return issues
}

/**
 * Quarto ou banheiro no mesmo espaço de outro cômodo: quase sempre é uma parede que a leitura perdeu.
 * Só avisa, porque existe planta assim de propósito, como a de um loft.
 */
export function planWarnings(project: Project): string[] {
  const groups: { area: Area; rooms: Room[] }[] = []
  for (const { room, area } of roomAreas(project)) {
    const group = groups.find((g) => covers(g.area, room.point))
    if (group) group.rooms.push(room)
    else groups.push({ area, rooms: [room] })
  }
  return groups
    .filter(({ rooms }) => rooms.length > 1 && rooms.some((r) => r.type === 'bedroom' || r.type === 'bathroom'))
    .map(({ rooms }) => `${list.format(rooms.map((r) => r.name))} estão no mesmo espaço. Falta uma parede?`)
}

/** O que está sob o dedo ou o cursor. O vão ganha da parede em que está; o cômodo, só longe das paredes. */
export function pick(project: Project, point: Point, reach: number): Selection | null {
  const openings = project.openings
    .map((o) => {
      const { along, distance } = locate(project.walls.find((w) => w.id === o.wall)!, point)
      const beyond = Math.max(0, o.offset - along, along - o.offset - o.width)
      return { id: o.id, distance: Math.hypot(distance, beyond) }
    })
    .sort((p, q) => p.distance - q.distance)
  if (openings[0]?.distance <= reach / 2) return { kind: 'opening', id: openings[0].id }

  const near = nearestWall(project, point)
  const distance = near?.distance ?? Infinity
  const rooms = project.rooms
    .map((r) => ({ id: r.id, distance: Math.hypot(r.point[0] - point[0], r.point[1] - point[1]) }))
    .sort((p, q) => p.distance - q.distance)
  if (rooms[0]?.distance <= Math.max(reach, 250) && rooms[0].distance < distance + 250) return { kind: 'room', id: rooms[0].id }
  return near && distance <= reach ? { kind: 'wall', id: near.wall.id } : null
}
