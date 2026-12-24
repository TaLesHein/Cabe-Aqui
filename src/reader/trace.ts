import type { Axis } from '../model/correction'
import { addRoom, drawOpening } from '../model/editing'
import { covers, freeArea, polygonArea, projectBounds, type Area } from '../model/geometry'
import { unprojection } from '../model/projection'
import type { Opening, Point, Project, Room, Wall } from '../model/schema'
import { straighten } from '../model/straighten'
import { flatten, warp } from './flatten'
import { blankReading } from './manual'
import { DOOR, mainBlob, strokes, transpose, wallThickness, WINDOW, type Mask, type Stroke } from './mask'
import type { Reading } from './reading'

/**
 * Transforma o que a IA pintou em paredes, portas, janelas e cômodos, no mesmo formato do desenho à mão:
 * a pessoa corrige com as mesmas ferramentas. Aqui não há IA, só geometria.
 */

/** Largura comum de uma porta e espessura comum de uma parede: dão uma escala provisória, até a pessoa riscar a dela. */
const USUAL_DOOR = 800
const USUAL_WALL = 140
/** Quanto a escala das portas pode discordar da escala das paredes antes de ser descartada. */
const MAX_DISAGREEMENT = 1.8
/** Até onde uma ponta procura a parede em que deveria encostar, em espessuras. */
const REACH = 1.6
/** Uma ponta que não encosta em nada procura mais longe: por um espaço desses ninguém passa. */
const LOOSE_REACH = 3.5
/** Maior buraco na parede de fora, em espessuras, que se fecha sem porta nem janela pintada nele. */
const OUTER_HOLE = 10
/** Menor vão, em mm. Mais curto que isso é falha da pintura. */
const MIN_OPENING = 450
const MIN_ROOM_AREA = 1.1e6
const MIN_ROOM_WIDTH = 750
/** Distância entre os pontos em que se procura um cômodo. */
const PROBE = 250
/** Até este tamanho, um cômodo separado costuma ser banheiro ou área de serviço. */
const SMALL_ROOM = 5e6
const BALCONY_DOOR = 1000

/** Parede ainda em pontos da imagem endireitada: posição da linha e de onde a onde ela vai. */
type Line = { axis: Axis; line: number; from: number; to: number; thickness: number }
type Space = { point: Point; area: Area; size: number }
type Gap = { kind: 'door' | 'window'; axis: Axis; line: number; from: number; to: number }

const toLine = (axis: Axis) => (s: Stroke): Line => ({
  axis, line: (s.from[1] + s.to[1]) / 2, from: s.from[0], to: s.to[0], thickness: s.thickness,
})

/** Emenda os pedaços da mesma parede separados por uma falha pequena. */
function join(lines: Line[], thickness: number): Line[] {
  const result: Line[] = []
  for (const next of [...lines].sort((p, q) => p.axis - q.axis || p.from - q.from)) {
    const same = result.find((l) => l.axis === next.axis && Math.abs(l.line - next.line) <= thickness * 0.8 &&
      next.from - l.to <= thickness * REACH && next.from >= l.from)
    if (!same) result.push({ ...next })
    else {
      const [p, q] = [same.to - same.from, next.to - next.from]
      same.line = (same.line * p + next.line * q) / (p + q)
      if (q > p) same.thickness = next.thickness
      same.to = Math.max(same.to, next.to)
    }
  }
  return result
}

const crossingOf = (lines: Line[], l: Line, reach: number) =>
  lines.filter((o) => o.axis !== l.axis && l.line >= o.from - reach && l.line <= o.to + reach)

/** Leva cada ponta até o meio da parede que vem de lado: fecha a quina e corta a sobra. */
function closeCorners(lines: Line[], thickness: number): Line[] {
  const reach = thickness * REACH
  return lines.map((l) => {
    const crossing = crossingOf(lines, l, reach)
    const end = (value: number, outward: 1 | -1) => crossing
      .filter((o) => {
        const distance = Math.abs(o.line - value)
        // Passar do meio de uma parede pode ser de propósito; passar de uma quina, não.
        const isCorner = Math.min(Math.abs(o.from - l.line), Math.abs(o.to - l.line)) <= reach
        return distance <= reach || (distance <= thickness * LOOSE_REACH && ((o.line - value) * outward > 0 || isCorner))
      })
      .map((o) => o.line)
      .sort((p, q) => Math.abs(p - value) - Math.abs(q - value))[0] ?? value
    return { ...l, from: end(l.from, -1), to: end(l.to, 1) }
  })
}

/** Se de um dos lados do ponto não há mais nada pintado, ele está no contorno do apartamento. */
function isOuter({ width, height, data }: Mask, x: number, y: number, thickness: number): boolean {
  return [-1, 1].some((way) => {
    for (let v = Math.round(y + way * thickness * 2); v >= 0 && v < height; v += way) if (data[v * width + Math.round(x)]) return false
    return true
  })
}

/** Fecha os buracos da parede de fora: ali sempre há parede, então foi a pintura que falhou. */
function closeOutline(lines: Line[], sides: Mask[], thickness: number): Line[] {
  const result = lines.map((l) => ({ ...l }))
  for (const l of result) {
    if (crossingOf(result, l, thickness * REACH).some((o) => Math.abs(o.line - l.to) <= thickness * REACH)) continue
    const next = result
      .filter((o) => o !== l && o.axis === l.axis && Math.abs(o.line - l.line) <= thickness * REACH &&
        o.from > l.to - thickness && o.from - l.to <= thickness * OUTER_HOLE)
      .sort((p, q) => p.from - q.from)[0]
    if (!next || !isOuter(sides[l.axis], (l.to + next.from) / 2, l.line, thickness)) continue
    const [p, q] = [l.to - l.from, next.to - next.from]
    Object.assign(next, { line: (l.line * p + next.line * q) / (p + q), from: l.from })
    l.to = l.from
  }
  return result.filter((l) => l.to > l.from)
}

/** Portas e janelas ao longo de uma parede deitada: em cada coluna, vale o que mais aparece na espessura dela. */
function gapsAlong(mask: Mask, l: Line, thickness: number): Omit<Gap, 'axis' | 'line'>[] {
  const half = Math.max(1, l.thickness / 2)
  const [top, bottom] = [Math.max(0, Math.floor(l.line - half)), Math.min(mask.height - 1, Math.floor(l.line + half))]
  const found: { from: number; to: number; doors: number; windows: number }[] = []
  for (let x = Math.max(0, Math.floor(l.from)); x < Math.min(mask.width, l.to); x++) {
    let [doors, windows, all] = [0, 0, 0]
    for (let y = top; y <= bottom; y++) {
      const v = mask.data[y * mask.width + x]
      if (v) all++
      if (v === DOOR) doors++
      if (v === WINDOW) windows++
    }
    if (all === 0 || (doors + windows) * 2 < all) continue
    const last = found[found.length - 1]
    if (last && x - last.to <= thickness * 0.8) {
      last.to = x + 1
      last.doors += doors
      last.windows += windows
    } else found.push({ from: x, to: x + 1, doors, windows })
  }
  // Metade porta e metade janela é um vão só: decide a maioria.
  return found.map(({ from, to, doors, windows }) => ({ from, to, kind: doors >= windows ? 'door' : 'window' }))
}

/** Milímetros por ponto da imagem, pelo tamanho comum das portas. Sem portas, pela espessura das paredes. */
function guessScale(gaps: Gap[], thickness: number): number {
  const byWall = USUAL_WALL / thickness
  const doors = gaps.filter((g) => g.kind === 'door' && g.to - g.from > thickness * ELONGATED_DOOR).map((g) => g.to - g.from).sort((a, b) => a - b)
  if (doors.length < 2) return byWall
  const byDoor = USUAL_DOOR / doors[doors.length >> 1]
  return Math.max(byDoor / byWall, byWall / byDoor) <= MAX_DISAGREEMENT ? byDoor : byWall
}
/** Uma porta é pelo menos este tanto de vezes mais larga que a parede é grossa. */
const ELONGATED_DOOR = 2.5

const at = (axis: Axis, line: number, along: number): Point => (axis === 0 ? [line, along] : [along, line])

/** Tira o que não fecha nada: pedaço curto com as duas pontas soltas. */
const isUseful = (lines: Line[], thickness: number) => (l: Line) =>
  l.to - l.from > thickness * 6 ||
  (l.to - l.from > thickness && lines.some((o) => o.axis !== l.axis && l.line >= o.from - 1 && l.line <= o.to + 1 && o.line >= l.from - 1 && o.line <= l.to + 1))

/** Um ponto dentro de cada espaço fechado, o mais longe possível das paredes. */
function enclosed(project: Project): Space[] {
  const { minX, minY, maxX, maxY } = projectBounds(project)
  const rooms: Space[] = []
  for (let y = minY + PROBE; y < maxY; y += PROBE) {
    for (let x = minX + PROBE; x < maxX; x += PROBE) {
      if (rooms.some((r) => covers(r.area, [x, y]))) continue
      const area = freeArea(project, [x, y])
      if (area) rooms.push({ point: [x, y], area, size: area.reduce((sum, p) => sum + polygonArea(p), 0) })
    }
  }
  return rooms.flatMap((r) => {
    let [best, room]: [Point | null, number] = [null, 0]
    for (let y = minY; y < maxY; y += PROBE / 2) {
      for (let x = minX; x < maxX; x += PROBE / 2) {
        if (!covers(r.area, [x, y])) continue
        const free = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => {
          let d = 0
          while (d < 3000 && covers(r.area, [x + dx * (d + PROBE / 2), y + dy * (d + PROBE / 2)])) d += PROBE / 2
          return d
        })
        const width = Math.min(free[0] + free[1], free[2] + free[3])
        const score = Math.min(...free) + width / 100
        if (width >= MIN_ROOM_WIDTH - PROBE && score > room) [best, room] = [[x, y], score]
      }
    }
    return best && r.size >= MIN_ROOM_AREA ? [{ ...r, point: best }] : []
  })
}

/** Portas e janelas que dão para o espaço em volta do ponto. */
function openingsOf(project: Project, area: Area) {
  return project.openings.filter((o) => {
    const wall = project.walls.find((w) => w.id === o.wall)!
    return sidesOf(wall, o.offset + o.width / 2).some((p) => covers(area, p))
  })
}

function sidesOf(wall: Wall, along: number): [Point, Point] {
  const length = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1])
  const [dx, dy] = [(wall.b[0] - wall.a[0]) / length, (wall.b[1] - wall.a[1]) / length]
  const [x, y] = [wall.a[0] + dx * along, wall.a[1] + dy * along]
  const away = wall.thickness / 2 + 100
  return [[x + dy * away, y - dx * away], [x - dy * away, y + dx * away]]
}

/**
 * Varandas, e a janela por onde se passa para cada uma: um espaço menor ligado a outro por uma janela larga.
 * Na planta, a porta de vidro da varanda é desenhada como as janelas.
 */
function balconies(project: Project, spaces: Space[]): { space: Space; window: string }[] {
  const windows = project.openings.filter((o) => o.type === 'window' && o.width >= BALCONY_DOOR).sort((p, q) => q.width - p.width)
  return windows.reduce<{ space: Space; window: string }[]>((found, o) => {
    const wall = project.walls.find((w) => w.id === o.wall)!
    const [p, q] = sidesOf(wall, o.offset + o.width / 2).map((at) => spaces.find((s) => covers(s.area, at)))
    if (!p || !q || p === q) return found
    const space = p.size < q.size ? p : q
    return found.some((f) => f.space === space) ? found : [...found, { space, window: o.id }]
  }, [])
}

/**
 * A IA não lê os nomes escritos na planta: o tipo é só um palpite pelo tamanho, para a pessoa conferir.
 * O maior espaço é a sala, os pequenos são banheiros e o resto são quartos.
 */
function nameRooms(project: Project, spaces: Space[]): Project {
  const outside = balconies(project, spaces)
  const opened: Project = {
    ...project,
    openings: project.openings.map(({ id, wall, offset, width, ...rest }) =>
      outside.some((b) => b.window === id)
        ? { id, wall, offset, width, type: 'sliding-door', height: 2100, sill: 0 }
        : ({ id, wall, offset, width, ...rest } as Opening)),
  }
  // Poço de ventilação não tem porta nem janela.
  const rooms = spaces.filter((s) => openingsOf(project, s.area).length > 0).sort((p, q) => q.size - p.size)
  return rooms.reduce((current, space, i) => {
    const type: Room['type'] = outside.some((b) => b.space === space) ? 'balcony'
      : i === 0 ? 'living' : space.size < SMALL_ROOM ? 'bathroom' : 'bedroom'
    const edit = addRoom(current, space.point, type)
    return edit.ok ? edit.project : current
  }, opened)
}

/** A leitura pronta para a pessoa conferir, ou null se não deu para achar paredes. */
export function trace(painted: Mask): Reading | null {
  const mask = mainBlob(painted)
  if (wallThickness(mask) < 2) return null

  // 1. A planta vista de frente.
  const toPhoto = flatten(mask)
  const half = Math.min(mask.width, mask.height) / 4
  const sheet: Point[] = [[-half, -half], [half, -half], [half, half], [-half, half]]
  const toSheet = unprojection(sheet, sheet.map(toPhoto).map(([u, v]): Point => [u / mask.width, v / mask.height]))
  if (!toSheet) return null
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  mask.data.forEach((v, i) => {
    if (!v) return
    const [x, y] = toSheet([(i % mask.width) / mask.width, Math.floor(i / mask.width) / mask.height])
    ;[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)]
  })
  const margin = 4
  ;[left, top] = [left - margin, top - margin]
  const [width, height] = [Math.ceil(right - left) + margin, Math.ceil(bottom - top) + margin]
  if (!(width * height < mask.data.length * 9)) return null
  const flat = warp(mask, width, height, (x, y) => toPhoto([x + left, y + top]))

  // 2. Traços retos, com portas e janelas ainda dentro da parede.
  const thickness = wallThickness(flat)
  const sides = [transpose(flat), flat]
  const raw = join(([0, 1] as const).flatMap((axis) => strokes(sides[axis], thickness, false).map(toLine(axis))), thickness)
  const closed = closeCorners(closeOutline(raw, sides, thickness), thickness)
  const lines = closed.filter(isUseful(closed, thickness))
  if (lines.length < 3) return null
  const gaps = lines.flatMap((l) => gapsAlong(sides[l.axis], l, thickness).map((g): Gap => ({ ...g, axis: l.axis, line: l.line })))

  // 3. Em milímetros, com as mesmas funções que a pessoa usa ao desenhar.
  const scale = guessScale(gaps, thickness)
  const mm = (v: number) => Math.round(v * scale)
  const blank = blankReading(mask).project
  const walls = lines.map((l, i): Wall => ({
    id: `parede-${i + 1}`,
    a: at(l.axis, mm(l.line), mm(l.from)),
    b: at(l.axis, mm(l.line), mm(l.to)),
    thickness: Math.max(80, Math.min(300, Math.round((l.thickness * scale) / 10) * 10)),
  }))
  let project = straighten({ ...blank, walls })
  // Primeiro as portas: a de entrada é a primeira que dá para fora, e a maior delas é a mais provável.
  const order = gaps.filter((g) => mm(g.to - g.from) >= MIN_OPENING)
    .sort((p, q) => (p.kind === q.kind ? q.to - q.from - (p.to - p.from) : p.kind === 'door' ? -1 : 1))
  for (const g of order) {
    const edit = drawOpening(project, g.kind, at(g.axis, mm(g.line), mm(g.from)), at(g.axis, mm(g.line), mm(g.to)), mm(thickness))
    if (edit.ok) project = edit.project
  }
  project = nameRooms(project, enclosed(project))

  const corners: Point[] = [[0, 0], [width, 0], [width, height], [0, height]]
  return {
    project,
    anchors: corners.map(([x, y]) => {
      const [u, v] = toPhoto([x + left, y + top])
      return { plan: [mm(x), mm(y)] as Point, image: [u / mask.width, v / mask.height] as Point }
    }),
  }
}
