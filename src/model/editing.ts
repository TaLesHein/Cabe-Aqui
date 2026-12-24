import { roomAreas, roomAt } from './collision'
import { axisOf, limitsOf, moveAlongWalls, placedFurniture, type Axis, type Limit } from './correction'
import { add, contains, direction, freeArea, type Bounds } from './geometry'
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
const MIN_WALL = 300
const MIN_OPENING = 500
const LOW_WALL = 1100
/** As posições desenhadas à mão são arredondadas: a mão não tem precisão de milímetro. */
const STEP = 5

const NEW_OPENING = {
  door: { width: 800, height: 2100, sill: 0 },
  'sliding-door': { width: 1400, height: 2100, sill: 0 },
  window: { width: 1200, height: 1200, sill: 1000 },
} as const

export const ROOM_LABELS: Record<Room['type'], string> = {
  bedroom: 'Dormitório', living: 'Sala', kitchen: 'Cozinha', bathroom: 'Banheiro',
  laundry: 'Área de serviço', balcony: 'Terraço', office: 'Escritório',
}

const list = new Intl.ListFormat('pt-BR')
const fail = (message: string): Edit => ({ ok: false, message })
const other = (axis: Axis): Axis => (axis === 0 ? 1 : 0)
const lengthOf = (w: Limit) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])
const round = (v: number) => Math.round(v / STEP) * STEP
const span = (w: Limit, axis: Axis): [number, number] => [Math.min(w.a[axis], w.b[axis]), Math.max(w.a[axis], w.b[axis])]

function done(project: Project, id: string, message = 'Assim, uma porta ou janela não cabe mais na parede'): Edit {
  const result = projectSchema.safeParse(project)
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
function locate(wall: Limit, point: Point): { along: number; distance: number } {
  const dir = direction(wall.a, wall.b)
  const along = (point[0] - wall.a[0]) * dir[0] + (point[1] - wall.a[1]) * dir[1]
  const foot = add(wall.a, dir, Math.max(0, Math.min(lengthOf(wall), along)))
  return { along, distance: Math.max(0, Math.hypot(point[0] - foot[0], point[1] - foot[1]) - wall.thickness / 2) }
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
function gaps(project: Project, wall: Wall, except?: string): Range[] {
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
function fit(free: Range[], center: number, width: number): number | null {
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

/** Troca paredes e divisas de lugar mantendo portas e janelas paradas na foto, e os móveis junto da parede deles. */
function withLimits(before: Project, moved: Map<string, Pick<Limit, 'a' | 'b'>>, id: string): Edit {
  const apply = <T extends Limit>(w: T): T => ({ ...w, ...moved.get(w.id) })
  const inverted = limitsOf(before).some((w) => {
    const next = apply(w)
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
    if (old.a === next.a) return o
    const start = add(old.a, direction(old.a, old.b), o.offset)
    return { ...o, offset: Math.round(locate(next, start).along) }
  })
  const offsets = moveAlongWalls(before, shell, placedFurniture(before))
  const after: Project = {
    ...shell,
    openings,
    furniture: before.furniture.map((f) => ({ ...f, offset: offsets.get(f.id)! })),
  }
  const already = crossed(before)
  if ([...crossed(after)].some((o) => !already.has(o))) return fail('A parede ficaria em cima de uma porta ou janela')
  return done(after, id)
}

/**
 * Move a parede para o lado. As que encostam nela esticam ou encolhem junto, para o cômodo continuar
 * fechado; as que são continuação dela na mesma linha andam junto.
 */
export function moveWall(project: Project, id: string, delta: number, snap = 0): Edit {
  const wall = project.walls.find((w) => w.id === id)
  const axis = wall && axisOf(wall)
  if (!wall || axis === null || axis === undefined) return fail('Parede inclinada não se move; dá para apagar')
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
  const moved = new Map<string, Pick<Limit, 'a' | 'b'>>(chain.map((c) => [c.id, { a: push(c.a), b: push(c.b) }]))
  for (const w of rest) {
    if (axisOf(w) === axis) continue
    const [a, b] = [attached(w.a), attached(w.b)]
    if (a || b) moved.set(w.id, { a: a ? push(w.a) : w.a, b: b ? push(w.b) : w.b })
  }
  return withLimits(project, moved, id)
}

/** Lugares em que a ponta de uma parede pode grudar: o eixo das paredes que passam pela linha dela. */
const crossings = (project: Project, axis: Axis, line: number, except?: string) =>
  project.walls
    .filter((w) => {
      const [low, high] = span(w, axis)
      const reach = w.thickness / 2 + TOUCH
      return w.id !== except && axisOf(w) === other(axis) && line >= low - reach && line <= high + reach
    })
    .map((w) => w.a[other(axis)])

/** Estica ou encolhe a parede por uma das pontas, sem sair da linha dela. */
export function moveWallEnd(project: Project, id: string, end: 'a' | 'b', to: Point, snap = 0): Edit {
  const wall = project.walls.find((w) => w.id === id)
  const axis = wall && axisOf(wall)
  if (!wall || axis === null || axis === undefined) return fail('Parede inclinada não se move; dá para apagar')
  const at = snapTo(to[other(axis)], crossings(project, axis, wall.a[axis], id), snap)
  const point: Point = axis === 0 ? [wall.a[0], at] : [at, wall.a[1]]
  return withLimits(project, new Map([[id, { a: wall.a, b: wall.b, [end]: point }]]), id)
}

/** Parede nova, sempre reta: a direção é a do maior movimento, e as pontas grudam nas paredes próximas. */
export function addWall(project: Project, from: Point, to: Point, snap = 0): Edit {
  const axis: Axis = Math.abs(to[0] - from[0]) > Math.abs(to[1] - from[1]) ? 1 : 0
  const along = other(axis)
  const line = snapTo(from[axis], alignments(project.walls, axis), snap)
  const stops = crossings(project, axis, line)
  const ends = [from[along], to[along]].map((v) => snapTo(v, stops, snap))
  if (Math.abs(ends[0] - ends[1]) < MIN_WALL) return fail('Arraste de uma ponta à outra da parede')

  const thickness = commonThickness(project)
  const place = (v: number): Point => (axis === 0 ? [line, v] : [v, line])
  const wall: Wall = { id: newId(project, 'parede'), a: place(ends[0]), b: place(ends[1]), thickness }
  const [low, high] = span(wall, along)
  const repeated = project.walls.some((w) => {
    if (axisOf(w) !== axis || Math.abs(w.a[axis] - line) >= (w.thickness + thickness) / 2) return false
    const [start, end] = span(w, along)
    return Math.min(end, high) - Math.max(start, low) > TOUCH
  })
  if (repeated) return fail('Já existe uma parede nesse lugar')
  const next: Project = { ...project, walls: [...project.walls, wall] }
  const already = crossed(project)
  if ([...crossed(next)].some((o) => !already.has(o))) return fail('A parede ficaria em cima de uma porta ou janela')
  return done(next, wall.id)
}

function commonThickness(project: Project): number {
  const count = new Map<number, number>()
  for (const w of project.walls) count.set(w.thickness, (count.get(w.thickness) ?? 0) + 1)
  return [...count].reduce((best, c) => (c[1] > best[1] ? c : best))[0]
}

export function setWall(project: Project, id: string, change: { thickness?: number; low?: boolean }): Edit {
  const walls = project.walls.map((w) => {
    if (w.id !== id) return w
    const next = { ...w, thickness: change.thickness ?? w.thickness }
    if (change.low === true) next.height = LOW_WALL
    if (change.low === false) delete next.height
    return next
  })
  return done({ ...project, walls }, id, 'Mureta não pode ter porta nem janela')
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
    'A planta precisa de pelo menos uma parede',
  )
}

const nearestWall = (project: Project, point: Point) =>
  project.walls
    .map((wall) => ({ wall, ...locate(wall, point) }))
    .reduce((best, w) => (w.distance < best.distance ? w : best))

type Side = { inside: boolean; room: Room | null }

/** O que há de cada lado do vão: [esquerda, direita] de quem anda de `a` para `b`. */
function sidesOf(project: Project, wall: Wall, along: number): [Side, Side] {
  const dir = direction(wall.a, wall.b)
  const middle = add(wall.a, dir, along)
  const areas = roomAreas(project)
  const beside = (k: number): Side => {
    const point = add(middle, [dir[1], -dir[0]], k * (wall.thickness / 2 + 150))
    return { inside: freeArea(project, point) !== null, room: roomAt(areas, point) }
  }
  return [beside(1), beside(-1)]
}

/** Põe uma porta ou janela na parede mais próxima do toque, no trecho livre em que ela couber. */
export function addOpening(project: Project, type: Opening['type'], point: Point, reach: number): Edit {
  const { wall, along, distance } = nearestWall(project, point)
  if (distance > reach) return fail('Toque em cima de uma parede')
  const size = { ...NEW_OPENING[type] }
  if (wall.height && wall.height < size.sill + size.height) return fail('Mureta não pode ter porta nem janela')

  const free = gaps(project, wall)
  let offset = fit(free, along, size.width)
  if (offset === null) {
    // Não cabe no tamanho padrão: usa o maior trecho livre, se ainda servir.
    const [start, end] = free.reduce<Range>((best, g) => (g[1] - g[0] > best[1] - best[0] ? g : best), [0, 0])
    if (end - start < MIN_OPENING) return fail('Não há espaço livre nessa parede')
    ;[offset, size.width] = [start, end - start] as [number, typeof size.width]
  }

  const base = { id: newId(project, type === 'window' ? 'janela' : 'porta'), wall: wall.id, offset, ...size }
  let opening: Opening
  if (type === 'door') {
    const [left, right] = sidesOf(project, wall, offset + size.width / 2)
    // Porta que dá para fora é a entrada; entre dois cômodos, ela abre para dentro do quarto ou do banheiro.
    const isPrivate = ({ room }: Side) => room !== null && room.type !== 'living' && room.type !== 'kitchen'
    const opensTo = left.inside && (!right.inside || (isPrivate(left) && !isPrivate(right))) ? 'left' : 'right'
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
  const near = here.distance <= reach ? here : nearestWall(project, center)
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
  if (freeArea(project, at) === null) return fail('Toque dentro de um espaço fechado por paredes')
  const room: Room = { id: newId(project, 'comodo'), type, name: freeName(project, ROOM_LABELS[type]), point: at }
  return done({ ...project, rooms: [...project.rooms, room] }, room.id)
}

export function setRoom(project: Project, id: string, change: { name?: string; type?: Room['type']; point?: Point }): Edit {
  const rooms = project.rooms.map((r): Room => {
    if (r.id !== id) return r
    const next = { ...r, ...change }
    // Trocar o tipo troca o nome, a não ser que a pessoa já tenha dado um nome próprio.
    if (change.type && r.name.startsWith(ROOM_LABELS[r.type])) next.name = freeName(project, ROOM_LABELS[change.type], id)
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

/** O que impede de gerar o 3D. */
export function planIssues(project: Project): string[] {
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
  const groups: { area: Bounds[]; rooms: Room[] }[] = []
  for (const { room, area } of roomAreas(project)) {
    const group = groups.find((g) => g.area.some((b) => contains(b, room.point)))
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

  const { wall, distance } = nearestWall(project, point)
  const rooms = project.rooms
    .map((r) => ({ id: r.id, distance: Math.hypot(r.point[0] - point[0], r.point[1] - point[1]) }))
    .sort((p, q) => p.distance - q.distance)
  if (rooms[0]?.distance <= Math.max(reach, 250) && rooms[0].distance < distance + 250) return { kind: 'room', id: rooms[0].id }
  return distance <= reach ? { kind: 'wall', id: wall.id } : null
}
