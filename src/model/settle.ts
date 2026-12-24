import { arrange, type Layout, type RoomLayouts } from './arrange'
import { canTuck, centerOf, collide, furnitureFootprint, hitsWall, openingConflict } from './furniture'
import { covers, freeArea } from './geometry'
import { wallPieces } from './openings'
import type { Furniture, Point, Project, Room } from './schema'

/**
 * Acomoda os móveis lidos da planta. O desenho nunca é exato, e uma peça a 5 cm do lugar certo já entra na
 * vizinha: cada uma pode andar um pouco ou encolher até caber. A que não couber nem assim fica de fora.
 */

/** Quem é posto primeiro fica onde está; os outros é que cedem. */
const ORDER: Furniture['type'][] = [
  'shower', 'bed', 'stove', 'sink-cabinet', 'vanity', 'toilet', 'fridge', 'laundry-sink', 'washer', 'wardrobe', 'counter',
  'sofa', 'tv-panel', 'tv', 'dining-table', 'desk', 'nightstand', 'chair', 'rug',
]
/** Só com estas não há cômodo mobiliado: melhor começar pela arrumação do site. */
const EXTRAS: Furniture['type'][] = ['chair', 'rug', 'nightstand', 'mirror', 'tv']
/** O que não pode faltar em cada cômodo. Sem isso, a leitura não o viu direito, e vale começar por um completo. */
const ESSENTIAL: Partial<Record<Room['type'], Furniture['type'][]>> = { bathroom: ['toilet'], bedroom: ['bed', 'desk', 'sofa'] }
const SHIFTS = [0, 40, 80, 120, 170, 220, 280, 340]
const SHRINKS = [1, 0.94, 0.88, 0.8]

type Placed = { item: Furniture; footprint: Point[] }

const topOf = (f: Furniture) => f.elevation + f.height
const clash = (p: Placed, q: Placed) => p.item.type !== 'rug' && q.item.type !== 'rug' && !canTuck(p.item, q.item) &&
  p.item.elevation < topOf(q.item) && q.item.elevation < topOf(p.item) && collide(p.footprint, q.footprint)

/** Mudanças possíveis, da menor para a maior. */
const CHANGES = SHRINKS.flatMap((shrink) => SHIFTS.flatMap((along) => SHIFTS.slice(0, 5).flatMap((away) =>
  (along ? [along, -along] : [0]).map((move) => ({ shrink, move, away, cost: along + away * 1.5 + (1 - shrink) * 900 })))))
  .sort((p, q) => p.cost - q.cost)

function settle(project: Project, wanted: Furniture[]): Layout {
  const wallOf = new Map(project.walls.map((w) => [w.id, w]))
  const pieces = project.walls.flatMap((w) => wallPieces(w, project))
  const placed: Placed[] = []
  const leftOut: string[] = []
  const turn = (f: Furniture) => (ORDER.indexOf(f.type) + 1 || ORDER.length + 1)
  for (const item of [...wanted].sort((p, q) => turn(p) - turn(q))) {
    const wall = wallOf.get(item.wall)!
    const spot = CHANGES.map(({ shrink, move, away }): Placed => {
      const width = Math.round(item.width * shrink)
      const next = {
        ...item, width, depth: Math.round(item.depth * (shrink + 1) / 2),
        offset: Math.round(item.offset + (item.width - width) / 2 + move), distance: item.distance + away,
      }
      return { item: next, footprint: furnitureFootprint(next, wall) }
    }).find((p) => !hitsWall(p.item, p.footprint, pieces) && !placed.some((q) => clash(p, q)) &&
      // Janela atrás do móvel fica: se está assim na planta, é assim no apartamento.
      (item.type === 'rug' || project.openings.every((o) => [null, 'window'].includes(openingConflict(p.item, p.footprint, o, wallOf.get(o.wall)!)))))
    if (spot) placed.push(spot)
    // Uma cadeira a menos não vale um aviso.
    else if (!EXTRAS.includes(item.type)) leftOut.push(item.name)
  }
  return { furniture: placed.map((p) => p.item), leftOut }
}

/** As arrumações de cada cômodo: primeiro a da planta, quando a IA achou móveis nele, e depois as do site. */
export function layoutsOf(project: Project): RoomLayouts[] {
  const read = project.furniture
  const bare = { ...project, furniture: [] }
  const arranged = arrange(bare)
  if (read.length === 0) return arranged

  const areas = project.rooms.map((room) => ({ room, area: freeArea(project, room.point) ?? [] }))
  const roomOf = (at: Point): Room | undefined => areas.filter(({ area }) => covers(area, at)).map(({ room }) => room)
    .sort((p, q) => Math.hypot(p.point[0] - at[0], p.point[1] - at[1]) - Math.hypot(q.point[0] - at[0], q.point[1] - at[1]))[0]
  const settled = settle(bare, read)
  const footprintOf = (item: Furniture) => furnitureFootprint(item, project.walls.find((w) => w.id === item.wall)!)
  const all = settled.furniture.map((item): Placed => ({ item, footprint: footprintOf(item) }))
  const owner = new Map(read.map((f) => [f.name, roomOf(centerOf(footprintOf(f)))]))

  return project.rooms.flatMap((room) => {
    const mine = all.filter((p) => roomOf(centerOf(p.footprint)) === room)
    const others = all.filter((p) => !mine.includes(p))
    const fromSite = arranged.find((r) => r.room === room.id)?.layouts ?? []
    const isMain = mine.some((p) => ESSENTIAL[room.type]?.includes(p.item.type) ?? !EXTRAS.includes(p.item.type))
    const fromPlan: Layout = {
      furniture: mine.map((p) => p.item), leftOut: settled.leftOut.filter((name) => owner.get(name) === room),
    }
    if (isMain) return [{ room: room.id, layouts: [fromPlan, ...fromSite] }]
    // Cômodo aberto para outro que veio da planta: a arrumação do site não pode entrar nos móveis de lá.
    const free = fromSite.filter((l) => !l.furniture.some((item) => {
      const placed = { item, footprint: footprintOf(item) }
      return others.some((q) => clash(placed, q))
    }))
    return free.length > 0 ? [{ room: room.id, layouts: free }] : []
  })
}
