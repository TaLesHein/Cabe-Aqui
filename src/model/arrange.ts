import { BODY_RADIUS, clearance, obstacles } from './collision'
import {
  canTuck, centerOf, collide, flip, frontOf, frontSpace, frontZone, furnitureFootprint, hitsWall, leftOf, openingConflict,
} from './furniture'
import { add, boundsOf, clearDistance, covers, direction, freeArea, polygonArea, wallFootprint, type Area } from './geometry'
import { isDoor, wallPieces, type WallPiece } from './openings'
import type { Furniture, Point, Project, Room, Wall } from './schema'

/**
 * Mobilia uma planta sem ninguém arrastar nada. Cada cômodo tem uma lista de peças em ordem de
 * importância; para cada uma testam-se lugares ao longo das paredes, descarta-se o que atrapalha
 * porta, janela, parede ou outra peça, e o que sobra ganha uma nota.
 *
 * Pôr a cama no melhor lugar dela pode deixar o guarda-roupa sem nenhum. Por isso não se decide uma
 * peça por vez: as melhores combinações parciais seguem juntas até o fim (busca em feixe).
 */

/** Uma arrumação do cômodo; `leftOut` são as peças que não couberam nela. */
export type Layout = { furniture: Furniture[]; leftOut: string[] }
/** As arrumações possíveis de um cômodo, da melhor para a pior. */
export type RoomLayouts = { room: string; layouts: Layout[] }

/** De quanto em quanto se testa um lugar ao longo da parede, em mm. */
const STEP = 100
/** Quantas combinações seguem de uma peça para a outra, e quantas delas com a peça principal no mesmo lugar. */
const BEAM = 80
const BEAM_PER_PLACE = 4
/** Depois da primeira peça ainda não se sabe quais combinações prestam, então seguem mais. */
const FIRST_BEAM = 240
/** Peças a menos disto uma da outra contam como no mesmo lugar. */
const SAME_PLACE = 300
const MAX_LAYOUTS = 5
/** Uma alternativa com nota muito abaixo da melhor não é outra arrumação, é uma arrumação ruim. */
const WORST_LOSS = 450
/** Metade da passagem confortável, de 50 cm. Se nada servir, aceita o mínimo por onde o corpo passa. */
const COMFORT_RADIUS = 250
/** Um canto com este espaço em volta conta como lugar para ficar de pé. Tem folga para o que a grade não vê entre duas casas. */
const STANDING = 210
const CELL = 100
const BESIDE_BED = 500

/** Lado de uma parede que dá para o cômodo, e o trecho dele entre uma quina e outra. */
type Face = { wall: Wall; side: Furniture['side']; out: Point; from: number; to: number }
/** Espaço que uma peça pede livre, contado na direção `dir`. Encostar um obstáculo nela custa `cost` pontos; no fim da faixa, zero. */
type Zone = { shape: Point[]; dir: Point; depth: number; cost: number; allows?: Furniture['type'] }
type Placed = { item: Furniture; footprint: Point[] }
/** Um lugar possível para uma peça, com o que vem junto dela (a cadeira da mesa). `insteadOf` é a peça preferida, que não coube. */
type Spot = { placed: Placed[]; zones: Zone[]; score: number; insteadOf?: string }
/** `fixed` são os móveis dos cômodos abertos para este, que já estão no lugar. */
type State = { fixed: Placed[]; groups: Placed[][]; zones: Zone[]; score: number; leftOut: string[] }
/** Uma peça da lista: os lugares possíveis, que podem depender do que já foi posto. */
type Piece = {
  name: string
  /** Enfeite: se não couber, não vale avisar. */
  optional?: boolean
  spots: (state: State) => Spot[]
}

type Space = {
  project: Project
  room: Room
  area: Area
  /** O piso sem as divisas: por ele se anda da cozinha para a sala ou para a área de serviço. */
  floor: Area
  faces: Face[]
  pieces: WallPiece[]
  owns: (point: Point) => boolean
}

const distanceBetween = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1])
const dot = (u: Point, v: Point) => u[0] * v[0] + u[1] * v[1]
const areaOf = (area: Area) => area.reduce((sum, p) => sum + polygonArea(p), 0)
const topOf = (item: Furniture) => item.elevation + item.height

/** Se o contorno encosta na caixa em volta do cômodo: as paredes do resto da casa não importam para ele. */
function touchesArea(area: Area, footprint: Point[]): boolean {
  const [room, b] = [boundsOf(area.flat()), boundsOf(footprint)]
  return b.maxX > room.minX - 1 && b.minX < room.maxX + 1 && b.maxY > room.minY - 1 && b.minY < room.maxY + 1
}

function spaceOf(project: Project, room: Room): Space | null {
  const area = freeArea(project, room.point)
  if (!area) return null
  // Sala e cozinha sem parede entre elas: cada uma fica com o que está mais perto do seu ponto.
  const sharing = project.rooms.filter((r) => r.id !== room.id && covers(area, r.point))
  const owns = (p: Point) => {
    const mine = distanceBetween(p, room.point)
    return covers(area, p) && sharing.every((r) => distanceBetween(p, r.point) >= mine)
  }
  const pieces = project.walls.flatMap((w) => wallPieces(w, project)).filter((p) => touchesArea(area, p.footprint))
  const floor = freeArea({ ...project, dividers: [] }, room.point) ?? area
  return { project, room, area, floor, owns, pieces, faces: facesOf(project, owns) }
}

function facesOf(project: Project, owns: Space['owns']): Face[] {
  const OFF_WALL = 20
  const footprints = [...project.walls, ...project.dividers].map((w) => wallFootprint(w, project.walls))
  return project.walls.flatMap((wall) => {
    const along = direction(wall.a, wall.b)
    const length = distanceBetween(wall.a, wall.b)
    return (['left', 'right'] as const).flatMap((side): Face[] => {
      const out = side === 'left' ? leftOf(along) : flip(leftOf(along))
      const at = (t: number) => add(add(wall.a, along, t), out, wall.thickness / 2 + OFF_WALL)
      const faces: Face[] = []
      for (let t = STEP / 2; t < length; t += STEP / 2) {
        const last = faces.at(-1)
        if (!owns(at(t)) || (last && t <= last.to)) continue
        // A quina exata sai das faces das paredes vizinhas; o fim da própria parede também limita.
        const from = t - clearDistance(at(t), flip(along), footprints)
        let to = t
        while (to + STEP / 2 <= length && owns(at(to + STEP / 2))) to += STEP / 2
        const end = to + clearDistance(at(to), along, footprints)
        faces.push({ wall, side, out, from: Math.ceil(Math.max(0, from)), to: Math.floor(Math.min(length, end)) })
      }
      return faces
    })
  })
}

type Shape = Pick<Furniture, 'type' | 'name' | 'width' | 'depth' | 'height'> & Partial<Furniture>

function placeAt(space: Space, face: Pick<Face, 'wall' | 'side'>, offset: number, shape: Shape): Placed {
  const item: Furniture = {
    id: `${space.room.id}-${shape.type}`, wall: face.wall.id, side: face.side, distance: 0, elevation: 0, facing: 'away',
    ...shape, offset: Math.round(offset),
  }
  return { item, footprint: furnitureFootprint(item, face.wall) }
}

/** Se a peça cabe na casa vazia: dentro do cômodo, sem invadir parede nem atrapalhar porta ou janela. */
function fits({ project, owns, pieces }: Space, { item, footprint }: Placed): boolean {
  const wall = project.walls.find((w) => w.id === item.wall)!
  if (topOf(item) > (wall.height ?? project.ceilingHeight)) return false
  const center = centerOf(footprint)
  if (!footprint.every((p) => owns(add(p, direction(p, center), 5)))) return false
  if (hitsWall(item, footprint, pieces)) return false
  if (item.type === 'rug') return true
  return project.openings.every((o) => !openingConflict(item, footprint, o, project.walls.find((w) => w.id === o.wall)!))
}

const clash = (p: Placed, q: Placed) =>
  p.item.type !== 'rug' && q.item.type !== 'rug' && !canTuck(p.item, q.item) &&
  p.item.elevation < topOf(q.item) && q.item.elevation < topOf(p.item) && collide(p.footprint, q.footprint)

const intrusion = (zone: Zone, shape: Point[]) => {
  if (!collide(zone.shape, shape)) return 0
  const nearest = (points: Point[]) => Math.min(...points.map((p) => dot(p, zone.dir)))
  return zone.cost * (1 - Math.max(0, nearest(shape) - nearest(zone.shape)) / zone.depth)
}
const inTheWay = ({ item }: Placed) => item.type !== 'rug' && item.type !== 'chair'

/** Desconto pelas paredes que ficam dentro do espaço de uso. */
const wallCost = (space: Space, zones: Zone[]) =>
  zones.reduce((sum, z) => sum + Math.max(0, ...space.pieces.filter((p) => p.bottom < 1800).map((p) => intrusion(z, p.footprint))), 0)

const wallOf = (space: Space, item: Furniture) => space.project.walls.find((w) => w.id === item.wall)!

/** Os espaços aos dois lados de uma peça: antes do começo dela na parede e depois do fim. */
const beside = (space: Space, { item }: Placed, depth: number, cost: number): [Zone, Zone] => {
  const wall = wallOf(space, item)
  const dir = direction(wall.a, wall.b)
  const zone = (offset: number, dir: Point): Zone =>
    ({ shape: furnitureFootprint({ ...item, offset, width: depth }, wall), dir, depth, cost, allows: 'nightstand' })
  return [zone(item.offset - depth, flip(dir)), zone(item.offset + item.width, dir)]
}

const front = (space: Space, { item }: Placed, cost: number, depth = frontSpace(item)): Zone => ({
  shape: frontZone(item, wallOf(space, item), depth), dir: frontOf(item, wallOf(space, item)), depth, cost,
})

/** Lugares para uma peça de largura `width`: encostada em cada quina e, entre elas, de passo em passo. */
function offsets({ from, to }: Face, width: number, step: number): number[] {
  const last = to - width
  if (last < from) return []
  const steps = Array.from({ length: Math.ceil((last - from) / step) }, (_, i) => from + i * step)
  return [...steps, last]
}
const isCorner = ({ from, to }: Face, offset: number, width: number) => offset - from < 5 || to - offset - width < 5

const along = (space: Space, width: number, make: (face: Face, offset: number) => Spot | Spot[] | null, faces = space.faces, step = STEP): Spot[] =>
  faces.flatMap((face) => offsets(face, width, step).flatMap((offset) => make(face, offset) ?? []))

// ---------- As peças ----------

const suffix = (room: Room) => (room.type === 'living' ? '' : ` (${room.name})`)

function bedSpots(space: Space, name: string, width: number, depth: number): Spot[] {
  const isDouble = width > 1200
  const windows = space.project.openings.filter((o) => o.type !== 'door')
  return along(space, width, (face, offset) => {
    const placed = placeAt(space, face, offset, { type: 'bed', name: name + suffix(space.room), width, depth, height: 1000 })
    if (!fits(space, placed)) return null
    const sides = beside(space, placed, BESIDE_BED, 90)
    const costs = sides.map((z) => wallCost(space, [z]))
    // Deitar pelos dois lados é o ideal; por nenhum, não serve.
    if (Math.min(...costs) > 10) return null
    const zones = isDouble ? [...sides.filter((_, i) => costs[i] < 90), front(space, placed, 120)] : [sides[costs[0] <= costs[1] ? 0 : 1]]
    // Vão estreito ao lado da cama não serve para nada: ou encosta na parede, ou dá para passar.
    const gaps = [offset - face.from, face.to - offset - width].filter((g) => g > 20 && g < BESIDE_BED - 50).length
    const underWindow = windows.some((o) => o.wall === face.wall.id && o.offset < offset + width && o.offset + o.width > offset)
    const score = 1000 - gaps * 50 - (underWindow ? 60 : 0) - (isDouble ? costs[0] + costs[1] : 0) - wallCost(space, zones.slice(isDouble ? -1 : 0))
    return { placed: [placed], zones, score }
  })
}

function bed(space: Space, isMaster: boolean): Piece {
  const single = bedSpots(space, 'Cama de solteiro', 880, 1930)
  if (!isMaster) return { name: `Cama de solteiro${suffix(space.room)}`, spots: () => single }
  const name = `Cama de casal${suffix(space.room)}`
  // Sem lugar para a de casal, o quarto não fica sem cama: vai a de solteiro, e a pessoa é avisada.
  const all = [...bedSpots(space, 'Cama de casal', 1380, 1950), ...single.map((s) => ({ ...s, score: s.score - 400, insteadOf: name }))]
  return { name, spots: () => all }
}

function wardrobe(space: Space): Piece {
  const name = `Guarda-roupa${suffix(space.room)}`
  const height = Math.min(2500, space.project.ceilingHeight - 50)
  const all = [2000, 1800, 1600, 1400, 1200, 1000].flatMap((width) =>
    along(space, width, (face, offset) => {
      const placed = placeAt(space, face, offset, { type: 'wardrobe', name, width, depth: 600, height })
      if (!fits(space, placed)) return null
      const zones = [front(space, placed, 200)]
      return { placed: [placed], zones, score: 500 + width / 10 + (isCorner(face, offset, width) ? 60 : 0) - wallCost(space, zones) }
    }))
  return { name, spots: () => all }
}

const find = (state: State, type: Furniture['type']) => state.groups.flat().find((p) => p.item.type === type)

function nightstands(space: Space): Piece {
  const name = `Criado-mudo${suffix(space.room)}`
  const SIZE = 400
  return {
    name,
    spots: (state) => {
      const next = find(state, 'bed')
      if (!next) return []
      const { item } = next
      const wall = wallOf(space, item)
      const sides = [item.offset - SIZE - 10, item.offset + item.width + 10].flatMap((offset, i) => {
        const placed = placeAt(space, { wall, side: item.side }, offset, {
          type: 'nightstand', name, id: `${space.room.id}-nightstand-${i + 1}`, width: SIZE, depth: SIZE, height: 500,
        })
        return fits(space, placed) ? [placed] : []
      })
      const single = sides.map((placed): Spot => ({ placed: [placed], zones: [], score: 60 }))
      return sides.length === 2 ? [...single, { placed: sides, zones: [], score: 110 }] : single
    },
  }
}

/** Lugares na parede para onde a peça `from` olha, na altura do meio dela. */
function facing(space: Space, from: Placed, width: number, shape: Shape): { placed: Placed; aside: number; gap: number }[] {
  const front = frontOf(from.item, wallOf(space, from.item))
  const center = centerOf(from.footprint)
  const reach = Math.max(...from.footprint.map((p) => dot(p, front)))
  return space.faces.filter((f) => dot(f.out, front) < -0.98).flatMap((face) => {
    const dir = direction(face.wall.a, face.wall.b)
    const middle = dot([center[0] - face.wall.a[0], center[1] - face.wall.a[1]], dir)
    return [0, 100, -100, 200, -200, 300, -300, 400, -400].flatMap((aside) => {
      const offset = middle + aside - width / 2
      if (offset < face.from || offset + width > face.to) return []
      const placed = placeAt(space, face, offset, { ...shape, width })
      const gap = Math.min(...placed.footprint.map((p) => dot(p, front))) - reach
      return gap > 0 && fits(space, placed) ? [{ placed, aside: Math.abs(aside), gap }] : []
    })
  })
}

function bedroomTv(space: Space): Piece {
  const name = `TV${suffix(space.room)}`
  return {
    name,
    spots: (state) => {
      const seat = find(state, 'bed')
      if (!seat) return []
      return facing(space, seat, 970, { type: 'tv', name, width: 970, depth: 60, height: 560, elevation: 1100 })
        .map(({ placed, aside }) => ({ placed: [placed], zones: [], score: 120 - aside / 10 }))
    },
  }
}

function desk(space: Space): Piece {
  const name = `Escrivaninha${suffix(space.room)}`
  const CHAIR = 420
  const all = [1100, 950, 800].flatMap((width) =>
    along(space, width, (face, offset) => {
      const table = placeAt(space, face, offset, { type: 'desk', name, width, depth: 500, height: 750 })
      const chair = placeAt(space, face, offset + (width - CHAIR) / 2, {
        type: 'chair', name: `Cadeira da escrivaninha${suffix(space.room)}`, width: CHAIR, depth: 450, height: 850, distance: 350, facing: 'wall',
      })
      if (!fits(space, table) || !fits(space, chair)) return null
      const zones = [front(space, table, 120, 700)]
      return { placed: [table, chair], zones, score: 300 + width / 20 + (isCorner(face, offset, width) ? 20 : 0) - wallCost(space, zones) }
    }))
  return { name, spots: () => all }
}

function sofaAndTv(space: Space): Piece {
  /** Distância confortável entre o sofá e a TV, em mm. */
  const IDEAL = 2200
  const all = [1800, 1500].flatMap((width) =>
    along(space, width, (face, offset) => {
      const sofa = placeAt(space, face, offset, { type: 'sofa', name: 'Sofá', width, depth: 850, height: 800 })
      if (!fits(space, sofa)) return null
      const zones = [front(space, sofa, 120)]
      // A folha fixa da porta de vidro não atrapalha a passagem, mas o sofá taparia a vista.
      const onGlass = space.project.openings.some((o) =>
        o.type === 'sliding-door' && o.wall === face.wall.id && o.offset < offset + width && o.offset + o.width > offset)
      const alone: Spot = { placed: [sofa], zones, insteadOf: 'Painel de TV com rack', score: 600 + width / 15 - wallCost(space, zones) - (onGlass ? 150 : 0) }
      const best = [1600, 1400, 1250, 1050]
        .flatMap((w) => facing(space, sofa, w, { type: 'tv-panel', name: 'Painel de TV com rack', width: w, depth: 380, height: 2100 }))
        .filter(({ gap }) => gap >= 1000 && gap <= 4500)
        .map((tv) => ({ ...tv, score: 400 + tv.placed.item.width / 15 - tv.aside / 5 - Math.abs(tv.gap - IDEAL) / 12 }))
        .reduce<{ placed: Placed; gap: number; score: number } | null>((a, b) => (a && a.score >= b.score ? a : b), null)
      if (!best) return alone
      const view = front(space, sofa, 250, best.gap - 5)
      return { placed: [sofa, best.placed], zones: [...zones, view], score: alone.score + best.score }
    }))
  return { name: 'Sofá com TV', spots: () => all }
}

function rug(space: Space): Piece {
  return {
    name: 'Tapete',
    optional: true,
    spots: (state) => {
      const sofa = find(state, 'sofa')
      const tv = find(state, 'tv-panel')
      if (!sofa || !tv) return []
      const { item } = sofa
      const wall = wallOf(space, item)
      const forward = frontOf(item, wall)
      const gap = Math.min(...tv.footprint.map((p) => dot(p, forward))) - Math.max(...sofa.footprint.map((p) => dot(p, forward)))
      const depth = Math.round(Math.min(1250, gap - 200))
      const width = item.width - 300
      const placed = placeAt(space, { wall, side: item.side }, item.offset + 150, {
        type: 'rug', name: 'Tapete da sala', width, depth, height: 10, distance: item.depth + 100,
      })
      return depth >= 800 && fits(space, placed) ? [{ placed: [placed], zones: [], score: 20 }] : []
    },
  }
}

/** Mesa com a ponta na parede e cadeiras dos dois lados. */
function diningTable(space: Space): Piece {
  const WIDTH = 700
  const CHAIR = 420
  /** Quanto a cadeira sai para fora da mesa. */
  const PULLED = 250
  const kitchen = space.project.rooms.find((r) => r.type === 'kitchen')
  // A mesa costuma ficar na passagem da sala para a cozinha. Se as duas são abertas, vale o espaço delas inteiro:
  // a divisa entre elas é só o ponto que a pessoa tocou, e não pode decidir se a mesa cabe.
  const open = space.project.rooms.filter((r) => covers(space.area, r.point))
  const owns = (p: Point) => {
    if (!covers(space.area, p)) return false
    const nearest = open.reduce((a, b) => (distanceBetween(p, a.point) <= distanceBetween(p, b.point) ? a : b))
    return nearest.type === 'living' || nearest.type === 'kitchen'
  }
  const shared: Space = open.length > 1 ? { ...space, owns, faces: facesOf(space.project, owns) } : space
  // Onde a parede acaba, a mesa pode passar um pouco da ponta dela: a cadeira fica no espaço aberto.
  const faces = shared.faces.map((f) => ({ ...f, from: f.from - PULLED, to: f.to + PULLED }))
  const all = [{ depth: 1100, rows: [220, 660], score: 480 }, { depth: 700, rows: [220], score: 380 }].flatMap(({ depth, rows, score }) =>
    along(space, WIDTH, (face, offset) => {
      const table = placeAt(space, face, offset, { type: 'dining-table', name: 'Mesa de jantar', width: WIDTH, depth, height: 750 })
      const chairs = rows.flatMap((distance, row) => (['end', 'start'] as const).map((facing, i) =>
        placeAt(space, face, facing === 'end' ? offset - PULLED : offset + WIDTH + PULLED - 450, {
          type: 'chair', id: `${space.room.id}-cadeira-${row * 2 + i + 1}`, name: `Cadeira ${row * 2 + i + 1}`,
          width: CHAIR, depth: 450, height: 850, distance, facing,
        })))
      const placed = [table, ...chairs]
      if (!placed.every((p) => fits(shared, p))) return null
      const behind = beside(space, table, PULLED + 300, 100)
      const far = kitchen ? Math.min(100, distanceBetween(centerOf(table.footprint), kitchen.point) / 50) : 0
      // `faces` foi esticada: o que passa da ponta de verdade fica sem apoio.
      const loose = Math.max(0, face.from + PULLED - offset, offset + WIDTH - (face.to - PULLED))
      return { placed, zones: behind, score: score - far - loose / 5 - wallCost(space, behind) }
    }, faces, STEP / 2))
  return { name: 'Mesa de jantar', spots: () => all }
}

/** O que se tenta pôr no cômodo, do mais importante para o menos. */
function wishes(space: Space, isMaster: boolean): Piece[] {
  switch (space.room.type) {
    case 'bedroom':
      return isMaster
        ? [bed(space, true), wardrobe(space), nightstands(space), bedroomTv(space)]
        : [bed(space, false), wardrobe(space), desk(space)]
    case 'living':
      return [sofaAndTv(space), rug(space), diningTable(space)]
    case 'office':
      return [desk(space)]
    case 'kitchen': {
      // Sem área de serviço na planta, a lavadora tenta um lugar na cozinha.
      const hasLaundry = space.project.rooms.some((r) => r.type === 'laundry')
      return [counter(space), fridge(space), ...(hasLaundry ? [] : [washer(space)])]
    }
    case 'laundry':
      return [washer(space), laundrySink(space), laundryCabinet(space)]
    case 'bathroom':
      return [shower(space), toilet(space), vanity(space)]
    case 'balcony':
      return []
  }
}

/** Em casa com dois banheiros, o nome diz de qual deles é a peça. */
const ofRoom = ({ project, room }: Space) =>
  project.rooms.filter((r) => r.type === room.type).length > 1 ? ` (${room.name})` : ''

const wallCabinet = (space: Space, face: Pick<Face, 'wall' | 'side'>, over: string, offset: number, width: number, elevation: number, height: number) =>
  placeAt(space, face, offset, {
    type: 'wall-cabinet', id: `${space.room.id}-aereo-${over}`, name: `Armário sobre ${over}${ofRoom(space)}`, width, depth: 350, height, elevation,
  })

/** Fogão e bancada com pia lado a lado, com o que vai em cima deles. O que taparia uma janela não entra. */
function counter(space: Space): Piece {
  const [STOVE, GAP] = [510, 10]
  const name = `Bancada com pia${ofRoom(space)}`
  const all = [2000, 1800, 1600, 1400, 1200, 1000, 800].flatMap((width) =>
    along(space, STOVE + GAP + width, (face, start) => {
      return [true, false].flatMap((stoveFirst): Spot[] => {
        const stoveAt = stoveFirst ? start : start + width + GAP
        const sinkAt = stoveFirst ? start + STOVE + GAP : start
        const sink = placeAt(space, face, sinkAt, { type: 'sink-cabinet', name, width, depth: 600, height: 900 })
        const stove = placeAt(space, face, stoveAt, { type: 'stove', name: `Fogão 4 bocas${ofRoom(space)}`, width: STOVE, depth: 600, height: 900 })
        if (!fits(space, sink) || !fits(space, stove)) return []
        const above = [
          placeAt(space, face, stoveAt, { type: 'hood', name: `Depurador${ofRoom(space)}`, width: STOVE, depth: 480, height: 120, elevation: 1600 }),
          wallCabinet(space, face, 'o fogão', stoveFirst ? stoveAt : stoveAt - GAP, STOVE + GAP, 1720, 480),
          wallCabinet(space, face, 'a pia', sinkAt, width, 1500, 700),
        ].filter((p) => fits(space, p))
        const zones = [front(space, sink, 150), front(space, stove, 150)]
        const score = 900 + width / 10 + above.length * 25 + (isCorner(face, start, STOVE + GAP + width) ? 30 : 0)
        return [{ placed: [sink, stove, ...above], zones, score: score - wallCost(space, zones) }]
      })
    }))
  return { name, spots: () => all }
}

/** Distância livre entre duas peças da mesma parede; null se estão em paredes diferentes. */
const gapBetween = ({ item: a }: Placed, { item: b }: Placed) =>
  a.wall === b.wall && a.side === b.side ? Math.max(a.offset - b.offset - b.width, b.offset - a.offset - a.width) : null

function fridge(space: Space): Piece {
  /** Folga dos lados e atrás, para o calor sair. */
  const AIR = 30
  const WIDTH = 620
  const name = `Geladeira${ofRoom(space)}`
  const all = along(space, WIDTH + AIR * 2, (face, start) => {
    const placed = placeAt(space, face, start + AIR, { type: 'fridge', name, width: WIDTH, depth: 650, height: 1740, distance: AIR })
    if (!fits(space, placed)) return null
    const cabinet = wallCabinet(space, face, 'a geladeira', start, WIDTH + AIR * 2, 1850, 350)
    const zones = [front(space, placed, 150)]
    const score = 600 + (isCorner(face, start, WIDTH + AIR * 2) ? 30 : 0) - wallCost(space, zones)
    return { placed: fits(space, cabinet) ? [placed, cabinet] : [placed], zones, score }
  }, space.faces, STEP / 2)
  return {
    name,
    spots: (state) => {
      const sink = find(state, 'sink-cabinet')
      const stove = find(state, 'stove')
      if (!sink || !stove) return all
      const { item } = sink
      // Encostada na ponta da bancada, em vez de no múltiplo de 5 cm mais próximo.
      const face = { wall: wallOf(space, item), side: item.side }
      const snug = [item.offset + item.width + AIR, item.offset - AIR - WIDTH].flatMap((offset): Spot[] => {
        const placed = placeAt(space, face, offset, { type: 'fridge', name, width: WIDTH, depth: 650, height: 1740, distance: AIR })
        if (!fits(space, placed)) return []
        const cabinet = wallCabinet(space, face, 'a geladeira', offset - AIR, WIDTH + AIR * 2, 1850, 350)
        const zones = [front(space, placed, 150)]
        return [{ placed: fits(space, cabinet) ? [placed, cabinet] : [placed], zones, score: 600 - wallCost(space, zones) }]
      })
      return [...snug, ...all].map((spot) => {
        const [main] = spot.placed
        const far = Math.min(150, distanceBetween(centerOf(main.footprint), centerOf(sink.footprint)) / 20)
        const toSink = gapBetween(main, sink)
        const toStove = gapBetween(main, stove)
        const joined = toSink !== null && toSink >= 0 && toSink <= AIR + 5 ? 120 : 0
        const hot = toStove !== null && toStove < 200 ? 80 : 0
        return { ...spot, score: spot.score - far + joined - hot }
      })
    },
  }
}

function washer(space: Space): Piece {
  const name = `Lavadora${ofRoom(space)}`
  const all = along(space, 650, (face, offset) => {
    const placed = placeAt(space, face, offset, { type: 'washer', name, width: 650, depth: 680, height: 1050 })
    if (!fits(space, placed)) return null
    const zones = [front(space, placed, 120)]
    return { placed: [placed], zones, score: 500 + (isCorner(face, offset, 650) ? 50 : 0) - wallCost(space, zones) }
  }, space.faces, STEP / 2)
  return { name, spots: () => all }
}

function laundrySink(space: Space): Piece {
  const name = `Tanque${ofRoom(space)}`
  const all = along(space, 500, (face, offset) => {
    const placed = placeAt(space, face, offset, { type: 'laundry-sink', name, width: 500, depth: 500, height: 850 })
    if (!fits(space, placed)) return null
    const zones = [front(space, placed, 120)]
    return { placed: [placed], zones, score: 400 + (isCorner(face, offset, 500) ? 30 : 0) - wallCost(space, zones) }
  }, space.faces, STEP / 2)
  return { name, spots: () => all }
}

/** Armário em cima da lavadora, do tanque ou dos dois, se estiverem lado a lado. */
function laundryCabinet(space: Space): Piece {
  return {
    name: 'Armário',
    optional: true,
    spots: (state) => {
      const below = state.groups.map(([main]) => main).filter((p) => p.item.type === 'washer' || p.item.type === 'laundry-sink')
      const spans = below.map(({ item }) => ({ item, from: item.offset, to: item.offset + item.width }))
      const gap = below.length === 2 ? gapBetween(below[0], below[1]) : null
      if (gap !== null && gap < 200) {
        spans.push({ item: below[0].item, from: Math.min(...spans.map((s) => s.from)), to: Math.max(...spans.map((s) => s.to)) })
      }
      return spans.flatMap(({ item, from, to }): Spot[] => {
        const face = { wall: wallOf(space, item), side: item.side }
        const placed = wallCabinet(space, face, to - from > 700 ? 'a lavadora e o tanque' : item.type === 'washer' ? 'a lavadora' : 'o tanque', from, to - from, 1600, 600)
        return fits(space, placed) ? [{ placed: [placed], zones: [], score: (to - from) / 20 }] : []
      })
    },
  }
}

/** Box no canto. Onde a parede é curta, vai de uma ponta à outra dela, só com o vidro da frente. */
function shower(space: Space): Piece {
  const name = `Box${ofRoom(space)}`
  const door = space.project.openings.filter(isDoor).flatMap((o) => {
    const wall = space.project.walls.find((w) => w.id === o.wall)!
    const middle = add(wall.a, direction(wall.a, wall.b), o.offset + o.width / 2)
    return touchesArea(space.area, [middle]) ? [middle] : []
  })[0]
  const all = space.faces.flatMap((face) => {
    const whole = face.to - face.from
    const widths = whole >= 800 && whole <= 1400 ? [whole] : []
    return [...widths, 900, 800].filter((w) => w <= whole).flatMap((width) =>
      [900, 800].flatMap((depth) =>
        [face.from, face.to - width].flatMap((offset): Spot[] => {
          const isWhole = whole - width < 5
          const dir = direction(face.wall.a, face.wall.b)
          // Do ponto de vista de quem olha o box de frente.
          const open = offset === face.from ? dir : flip(dir)
          const glassSide = isWhole ? undefined : dot(open, leftOf(flip(face.out))) > 0 ? 'left' : 'right'
          const placed = placeAt(space, face, offset, { type: 'shower', name, width, depth, height: 1900, ...(glassSide && { glassSide }) })
          if (!fits(space, placed)) return []
          const zones = [front(space, placed, 120, 500)]
          const far = door ? Math.min(100, distanceBetween(centerOf(placed.footprint), door) / 25) : 0
          return [{ placed: [placed], zones, score: 700 + far + (isWhole ? 60 : 0) + depth / 20 - wallCost(space, zones) }]
        })))
  })
  return { name, spots: () => all }
}

function toilet(space: Space): Piece {
  const WIDTH = 370
  const name = `Vaso sanitário${ofRoom(space)}`
  const all = along(space, WIDTH, (face, offset) => {
    const placed = placeAt(space, face, offset, { type: 'toilet', name, width: WIDTH, depth: 650, height: 780 })
    if (!fits(space, placed)) return null
    const zones = [front(space, placed, 150), ...beside(space, placed, 150, 80)]
    return { placed: [placed], zones, score: 600 - wallCost(space, zones.slice(0, 1)) - wallCost(space, zones.slice(1, 2)) - wallCost(space, zones.slice(2)) }
  }, space.faces, STEP / 2)
  return { name, spots: () => all }
}

function vanity(space: Space): Piece {
  const name = `Gabinete do banheiro${ofRoom(space)}`
  const all = [[800, 400], [700, 400], [600, 400], [500, 380], [400, 350]].flatMap(([width, depth]) =>
    along(space, width, (face, offset) => {
      const placed = placeAt(space, face, offset, { type: 'vanity', name, width, depth, height: 850 })
      if (!fits(space, placed)) return null
      const mirror = placeAt(space, face, offset, { type: 'mirror', name: `Espelho${ofRoom(space)}`, width, depth: 20, height: 800, elevation: 1050 })
      const hasMirror = fits(space, mirror)
      const zones = [front(space, placed, 150)]
      return {
        placed: hasMirror ? [placed, mirror] : [placed], zones,
        score: 400 + width / 5 + (hasMirror ? 80 : 0) + (isCorner(face, offset, width) ? 20 : 0) - wallCost(space, zones),
      }
    }, space.faces, STEP / 2))
  return { name, spots: () => all }
}

// ---------- A busca ----------

function extend(state: State, spot: Spot): State | null {
  const before = [...state.fixed, ...state.groups.flat()]
  if (spot.placed.some((p) => before.some((q) => clash(p, q)))) return null
  let score = state.score + spot.score
  for (const p of spot.placed) {
    if (!inTheWay(p)) continue
    // O criado-mudo fica ao lado da cama de propósito.
    for (const z of state.zones) if (z.allows !== p.item.type) score -= intrusion(z, p.footprint)
  }
  for (const q of before) if (inTheWay(q)) for (const z of spot.zones) score -= intrusion(z, q.footprint)
  const leftOut = spot.insteadOf ? [...state.leftOut, spot.insteadOf] : state.leftOut
  return { ...state, leftOut, groups: [...state.groups, spot.placed], zones: [...state.zones, ...spot.zones], score }
}

/**
 * As continuações de uma combinação que ainda podem passar em `keepBest`. A nota do lugar só cai ao juntar
 * com o resto, então, em ordem de nota, dá para parar assim que nem o lugar vazio alcançaria as já achadas.
 * As que trancam a passagem saem já aqui: no fim, elas teriam tomado a vaga das que servem.
 */
function extensions(state: State, spots: Spot[], canPass: (state: State) => boolean): State[] {
  const best: State[] = []
  const isFirst = state.groups.length === 0
  for (const spot of [...spots].sort((p, q) => q.score - p.score)) {
    const isFull = !isFirst && best.length === BEAM_PER_PLACE
    if (isFull && state.score + spot.score <= best[BEAM_PER_PLACE - 1].score) break
    const next = extend(state, spot)
    if (!next || (isFull && next.score <= best[BEAM_PER_PLACE - 1].score) || !canPass(next)) continue
    best.push(next)
    if (isFirst) continue
    best.sort((p, q) => q.score - p.score)
    best.length = Math.min(best.length, BEAM_PER_PLACE)
  }
  return best
}

const mainPlace = (state: State) => {
  const [main, next] = state.groups.flat().map((p) => p.item)
  if (!main) return ''
  // A largura da bancada e o lado do fogão decidem onde a geladeira cabe: cada versão conta como outro lugar.
  const version = main.type === 'sink-cabinet' ? `${main.width} ${next.offset < main.offset}` : ''
  return `${main.wall} ${main.side} ${Math.round(main.offset / SAME_PLACE)} ${version}`
}

/**
 * As melhores, sem deixar que um lugar só tome todas as vagas. O melhor lugar do sofá pode ser
 * justamente o que não deixa espaço para a mesa, e isso só se descobre na peça seguinte.
 */
function keepBest(states: State[], size = BEAM): State[] {
  const count = new Map<string, number>()
  return states
    .sort((p, q) => q.score - p.score)
    .filter((s) => {
      const place = mainPlace(s)
      count.set(place, (count.get(place) ?? 0) + 1)
      return count.get(place)! <= BEAM_PER_PLACE
    })
    .slice(0, size)
}

/** Peças em que a pessoa precisa conseguir chegar à frente. */
const USED: Furniture['type'][] = [
  'bed', 'wardrobe', 'desk', 'sofa', 'sink-cabinet', 'stove', 'fridge', 'washer', 'laundry-sink', 'shower', 'toilet', 'vanity',
]

/**
 * Se dá para andar no cômodo mobiliado: de uma porta a todas as outras, e até a frente de cada peça,
 * sem sobrar um canto fechado atrás dos móveis em que alguém coubesse de pé.
 * O piso vira uma grade, e a pessoa se espalha por ela a partir da primeira porta.
 */
function walker(space: Space) {
  const area = space.floor
  const solid = obstacles({ ...space.project, furniture: [] }, {}).filter((p) => touchesArea(area, p))
  const { minX, maxX, minY, maxY } = boundsOf(area.flat())
  const columns = Math.ceil((maxX - minX) / CELL)
  const rows = Math.ceil((maxY - minY) / CELL)
  const cells = Array.from({ length: columns * rows }, (_, i): Point =>
    [minX + ((i % columns) + 0.5) * CELL, minY + (Math.floor(i / columns) + 0.5) * CELL])
  const room = Float64Array.from(cells, (p) => (covers(area, p) ? clearance(p, solid) : -1))
  const doors = space.project.openings.filter(isDoor).flatMap((o) => {
    const wall = space.project.walls.find((w) => w.id === o.wall)!
    const dir = direction(wall.a, wall.b)
    const middle = add(wall.a, dir, o.offset + (o.type === 'sliding-door' ? o.width / 4 : o.width / 2))
    return [leftOf(dir), flip(leftOf(dir))]
      .map((out) => add(middle, out, wall.thickness / 2 + COMFORT_RADIUS + CELL))
      .filter((p) => covers(area, p))
  })

  /** As casas da grade em que se cabe de pé, a até `margin` da caixa em volta dos pontos. */
  const cellsNear = (points: Point[], margin: number): number[] => {
    const box = boundsOf(points)
    const column = (x: number) => Math.max(0, Math.min(columns, Math.round((x - minX) / CELL)))
    const row = (y: number) => Math.max(0, Math.min(rows, Math.round((y - minY) / CELL)))
    const found: number[] = []
    for (let r = row(box.minY - margin); r < row(box.maxY + margin); r++) {
      for (let c = column(box.minX - margin); c < column(box.maxX + margin); c++) {
        if (room[r * columns + c] >= BODY_RADIUS) found.push(r * columns + c)
      }
    }
    return found
  }
  const atDoors = doors.map((door) => cellsNear([door], CELL * 2).filter((i) => distanceBetween(cells[i], door) < CELL * 1.5))

  /** Onde a pessoa fica para usar a peça; null para as que não se usam de perto. */
  const useOf = (p: Placed) => {
    const { item } = p
    if (!USED.includes(item.type)) return null
    const zones = item.type === 'bed'
      ? beside(space, p, BESIDE_BED, 0).map((z) => z.shape)
      : [frontZone(item, wallOf(space, item), item.type === 'desk' ? 1100 : 600)]
    return cellsNear(zones.flat(), 0).filter((i) => covers(zones, cells[i]))
  }
  // A mesma peça no mesmo lugar aparece em muitas combinações: o que depende só dela se calcula uma vez.
  const known = new Map<string, { near: [cell: number, distance: number][]; use: number[] | null }>()
  const about = (p: Placed) => {
    const { type, wall, side, offset, width, depth, distance, elevation } = p.item
    const place = [type, wall, side, offset, width, depth, distance, elevation].join()
    let facts = known.get(place)
    if (!facts) {
      const isBlocking = p.item.elevation < 1800 && p.item.height > 50
      // Mais longe que isto, a peça não muda nada para quem passa.
      const near = isBlocking ? cellsNear(p.footprint, STANDING + CELL) : []
      known.set(place, (facts = { near: near.map((i) => [i, clearance(cells[i], [p.footprint])]), use: useOf(p) }))
    }
    return facts
  }

  /** Com `isPartial`, ainda faltam peças: um canto fechado pode vir a ser ocupado por uma delas. */
  return (placed: Placed[], radius: number, isPartial = false): boolean => {
    const facts = placed.map(about)
    const around = room.slice()
    for (const { near } of facts) for (const [i, distance] of near) if (distance < around[i]) around[i] = distance
    const isFree = (i: number) => around[i] >= radius
    const targets = [...atDoors, ...facts.flatMap((f) => (f.use ? [f.use] : []))].map((t) => t.filter(isFree))
    if (targets.length === 0) return true
    if (targets.some((t) => t.length === 0)) return false
    const reached = new Uint8Array(cells.length)
    const queue = [targets[0][0]]
    reached[queue[0]] = 1
    const visit = (i: number) => {
      if (reached[i] || !(around[i] >= radius)) return
      reached[i] = 1
      queue.push(i)
    }
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k]
      const x = i % columns
      if (x > 0) visit(i - 1)
      if (x < columns - 1) visit(i + 1)
      visit(i - columns)
      visit(i + columns)
    }
    return targets.every((t) => t.some((i) => reached[i])) && (isPartial || around.every((s, i) => s < STANDING || reached[i] === 1))
  }
}

type Walker = ReturnType<typeof walker>
/** Uma arrumação antes de virar resultado, ainda com os contornos das peças. */
type Option = { placed: Placed[]; leftOut: string[] }

const TIGHT_PASSAGE = 200

function optionsOf(space: Space, isMaster: boolean, fixed: Placed[], canWalkWith: Walker): Option[] {
  const pieces = wishes(space, isMaster)
  if (pieces.length === 0) return []
  const canWalk = (placed: Placed[], radius: number) => canWalkWith([...fixed, ...placed], radius)
  const canPass = (state: State) => canWalkWith([...fixed, ...state.groups.flat()], BODY_RADIUS, true)
  let states: State[] = [{
    fixed, groups: [], score: 0, leftOut: [],
    // Quem chega depois respeita o espaço de uso de quem já está: a mesa não encosta na pia.
    zones: fixed.filter((p) => frontSpace(p.item) > 0).map((p) => front(space, p, 150)),
  }]
  for (const piece of pieces) {
    states = keepBest(states.flatMap((state) => [
      { ...state, leftOut: piece.optional ? state.leftOut : [...state.leftOut, piece.name] },
      ...extensions(state, piece.spots(state), canPass),
    ]), piece === pieces[0] ? FIRST_BEAM : BEAM)
  }

  const good = states.flatMap((state) => {
    const placed = state.groups.flat()
    if (!canWalk(placed, BODY_RADIUS)) return []
    return [canWalk(placed, COMFORT_RADIUS) ? state : { ...state, score: state.score - TIGHT_PASSAGE }]
  })
  if (good.length === 0) {
    // Nenhuma combinação deixa passar: tira a peça menos importante até deixar.
    const [groups, leftOut] = [[...states[0].groups], [...states[0].leftOut]]
    const names = new Map(groups.map((g) => [g, g[0].item.name]))
    while (groups.length && !canWalk(groups.flat(), BODY_RADIUS)) leftOut.push(names.get(groups.pop()!)!)
    good.push({ ...states[0], groups, leftOut })
  }
  good.sort((p, q) => q.score - p.score)

  // Mudar a cama 10 cm não é outra arrumação: a alternativa muda de parede a peça principal ou a segunda.
  const seen = new Set<string>()
  return good
    .filter((state) => {
      const main = state.groups.filter((g) => !['nightstand', 'tv', 'rug'].includes(g[0].item.type)).slice(0, 2)
      const key = main.map(([{ item }, next]) => {
        // Na mesma parede, trocar o fogão de lado com a pia também conta.
        const isMirrored = item.type === 'sink-cabinet' && next.item.offset < item.offset
        return `${item.type} ${item.wall} ${item.side} ${isMirrored}`
      }).join()
      const isWorse = state.leftOut.length > good[0].leftOut.length || state.score < good[0].score - WORST_LOSS
      if (seen.has(key) || isWorse) return false
      return seen.add(key)
    })
    .slice(0, MAX_LAYOUTS)
    .map(({ groups, leftOut }) => ({ placed: groups.flat(), leftOut }))
}

/** Primeiro o que depende de cano; a sala, que é a mais flexível, se ajeita no que sobrar. */
const ORDER: Room['type'][] = ['bathroom', 'kitchen', 'laundry', 'bedroom', 'office', 'living', 'balcony']

/**
 * Mobilia juntos os cômodos abertos entre si, como sala, cozinha e área de serviço. Cada um respeita a
 * melhor arrumação dos anteriores. As alternativas só entram se servirem com todas as dos outros:
 * assim a pessoa pode trocar qualquer cômodo sem estragar o vizinho.
 */
function arrangeTogether(spaces: Space[], master: Space | null): { space: Space; options: Option[] }[] {
  const canWalk = walker(spaces[0])
  const all: { space: Space; options: Option[] }[] = []
  for (const space of [...spaces].sort((p, q) => ORDER.indexOf(p.room.type) - ORDER.indexOf(q.room.type))) {
    const options = optionsOf(space, space === master, all.flatMap((r) => r.options[0].placed), canWalk)
    if (options.length > 0) all.push({ space, options })
  }
  if (all.length < 2) return all

  const kept = all.map(({ space, options }) => ({ space, options: options.slice(0, 1) }))
  all.forEach(({ options }, i) => {
    const others = kept.filter((_, k) => k !== i).reduce<Placed[][]>(
      (sets, { options }) => sets.flatMap((set) => options.map((o) => [...set, ...o.placed])), [[]])
    for (const option of options.slice(1)) {
      const isCompatible = others.every((set) =>
        !option.placed.some((p) => set.some((q) => clash(p, q))) && canWalk([...set, ...option.placed], BODY_RADIUS))
      if (isCompatible) kept[i].options.push(option)
    }
  })
  return kept
}

/** As arrumações possíveis de cada cômodo, na ordem dos cômodos da planta. */
export function arrange(project: Project): RoomLayouts[] {
  const spaces = project.rooms.flatMap((room) => spaceOf(project, room) ?? [])
  const master = spaces
    .filter((s) => s.room.type === 'bedroom')
    .reduce<Space | null>((best, s) => (best && areaOf(best.area) >= areaOf(s.area) ? best : s), null)
  const groups: Space[][] = []
  for (const space of spaces) {
    const group = groups.find(([first]) => covers(first.floor, space.room.point))
    if (group) group.push(space)
    else groups.push([space])
  }
  const done = groups.flatMap((group) => arrangeTogether(group, master))
  return spaces.flatMap((space) => {
    const options = done.find((d) => d.space === space)?.options ?? []
    const layouts = options.map(({ placed, leftOut }) => ({ furniture: placed.map((p) => p.item), leftOut }))
    return layouts.length > 0 ? [{ room: space.room.id, layouts }] : []
  })
}

/** O projeto com a arrumação escolhida em cada cômodo; sem escolha, a melhor. */
export function furnish(project: Project, rooms: RoomLayouts[], choices: Record<string, number> = {}) {
  const chosen = rooms.map(({ room, layouts }) => layouts[(choices[room] ?? 0) % layouts.length])
  return {
    project: { ...project, furniture: chosen.flatMap((l) => l.furniture) },
    leftOut: chosen.flatMap((l) => l.leftOut),
  }
}
