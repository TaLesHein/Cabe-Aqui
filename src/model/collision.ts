import { furnitureFootprint, openLeaf } from './furniture'
import { add, contains, direction, freeArea, type Bounds } from './geometry'
import { isDoor, isDoorOpen, openingFootprint, wallPieces, type DoorStates } from './openings'
import type { Point, Project, Room } from './schema'

/** Raio do corpo de quem caminha, igual ao dos simuladores originais. */
export const BODY_RADIUS = 180
/** Só bloqueia o que está na altura do corpo: a verga da porta não conta. */
const BODY_HEIGHT = 1800

/** Dá para pisar em cima, como num tapete. */
const STEP_OVER = 50

/** Contornos que impedem a passagem: paredes, peitoris, portas fechadas e móveis. */
export function obstacles(project: Project, doors: DoorStates): Point[][] {
  const solid = project.walls
    .flatMap((w) => wallPieces(w, project))
    .filter((p) => p.bottom < BODY_HEIGHT)
    .map((p) => p.footprint)

  for (const door of project.openings.filter(isDoor)) {
    const wall = project.walls.find((w) => w.id === door.wall)!
    const open = isDoorOpen(door, doors)
    // Na porta de correr, a segunda metade é fixa: aberta, só a primeira metade passa.
    if (!open) solid.push(openingFootprint(door, wall))
    else if (door.type === 'sliding-door') solid.push(openingFootprint(door, wall, door.width / 2))
  }

  for (const item of project.furniture) {
    const inTheWay = item.elevation < BODY_HEIGHT && item.height > STEP_OVER
    if (inTheWay) solid.push(furnitureFootprint(item, project.walls.find((w) => w.id === item.wall)!))
  }
  return solid
}

/** Distância até a borda do contorno mais próximo; negativa quando o ponto está dentro dele. */
export function clearance([x, y]: Point, polygons: Point[][]): number {
  let nearest = Infinity
  for (const polygon of polygons) {
    let inside = false
    let distance = Infinity
    polygon.forEach(([px, py], i) => {
      const [qx, qy] = polygon[(i + 1) % polygon.length]
      const [ex, ey] = [qx - px, qy - py]
      const k = Math.max(0, Math.min(1, ((x - px) * ex + (y - py) * ey) / (ex * ex + ey * ey)))
      distance = Math.min(distance, Math.hypot(x - px - ex * k, y - py - ey * k))
      if (py > y !== qy > y && x < px + (ex * (y - py)) / ey) inside = !inside
    })
    nearest = Math.min(nearest, inside ? -distance : distance)
  }
  return nearest
}

/**
 * Anda um passo e desliza na parede: tenta cada eixo separado, então encostar de lado não trava.
 * Se uma porta fechar sobre a pessoa, ela ainda pode se mover para onde houver mais espaço.
 */
export function step(from: Point, move: Point, polygons: Point[][]): Point {
  let position = from
  for (const next of [[move[0], 0], [0, move[1]]]) {
    const candidate: Point = [position[0] + next[0], position[1] + next[1]]
    const space = clearance(candidate, polygons)
    if (space >= BODY_RADIUS || space > clearance(position, polygons)) position = candidate
  }
  return position
}

export type RoomArea = { room: Room; area: Bounds[] }

export function roomAreas(project: Project): RoomArea[] {
  return project.rooms.map((room) => ({ room, area: freeArea(project, room.point) ?? [] }))
}

/** Cômodo em que o ponto está. Entre cômodos integrados, vale o de centro mais próximo. */
export function roomAt(areas: RoomArea[], point: Point): Room | null {
  const distance = (r: Room) => Math.hypot(r.point[0] - point[0], r.point[1] - point[1])
  return areas
    .filter(({ area }) => area.some((b) => contains(b, point)))
    .map(({ room }) => room)
    .reduce<Room | null>((best, r) => (best && distance(best) <= distance(r) ? best : r), null)
}

/** Porta de entrada: o meio do vão e a direção que aponta para dentro do apartamento. */
export function entranceOf(project: Project): { center: Point; inward: Point } | null {
  const door = project.openings.find((o) => o.type === 'door' && o.entrance)
  const wall = project.walls.find((w) => w.id === door?.wall)
  if (!door || !wall) return null
  const dir = direction(wall.a, wall.b)
  const center = add(wall.a, dir, door.offset + door.width / 2)
  const left: Point = [dir[1], -dir[0]]
  // Dentro é o lado que tem um cômodo logo depois da parede.
  const isInside = roomAt(roomAreas(project), add(center, left, wall.thickness / 2 + BODY_RADIUS)) !== null
  return { center, inward: isInside ? left : [-left[0], -left[1]] }
}

const DISTANCE_FROM_DOOR = 500

/** Início do caminhar: logo depois da porta de entrada, olhando para a sala. */
export function entranceViewpoint(project: Project): { position: Point; look: Point } {
  const living = project.rooms.find((r) => r.type === 'living') ?? project.rooms[0]
  const entrance = entranceOf(project)
  if (!entrance) return viewpoint(project, living, obstacles(project, {}))
  const position = add(entrance.center, entrance.inward, DISTANCE_FROM_DOOR)
  return { position, look: direction(position, living.point) }
}

const GRID = 100
/** Passo da busca pelo ponto de vista: fino, para achar lugar em banheiro estreito. */
const SEARCH = 50
const COMFORT = 80

/**
 * Onde a pessoa aparece ao escolher um cômodo: no canto livre mais afastado do meio dele,
 * olhando para o meio, que está a `distance` dali. `polygons` são os obstáculos, então ela nunca nasce dentro de um móvel.
 */
export function viewpoint(
  project: Project,
  room: Room,
  polygons: Point[][],
): { position: Point; look: Point; distance: number } {
  const areas = roomAreas(project)
  const [x0, y0, x1, y1] = boundsOfRoom(areas, room)
  const center: Point = [(x0 + x1) / 2, (y0 + y1) / 2]
  // Porta aberta não barra o caminho, mas nascer dentro da folha estragaria a vista.
  const leaves = project.openings.flatMap((o) =>
    o.type === 'door' ? [openLeaf(o, project.walls.find((w) => w.id === o.wall)!)] : [],
  )
  const solid = [...polygons, ...leaves]

  let position = room.point
  let farthest = -1
  for (let x = x0 + SEARCH / 2; x < x1; x += SEARCH) {
    for (let y = y0 + SEARCH / 2; y < y1; y += SEARCH) {
      const distance = Math.hypot(x - center[0], y - center[1])
      if (distance <= farthest || clearance([x, y], solid) < BODY_RADIUS + COMFORT) continue
      if (roomAt(areas, [x, y])?.id !== room.id) continue
      position = [x, y]
      farthest = distance
    }
  }
  return { position, look: farthest > 0 ? direction(position, center) : [0, 1], distance: Math.max(0, farthest) }
}

/** Limites do cômodo. Num ambiente integrado, só a parte que pertence a ele. */
function boundsOfRoom(areas: RoomArea[], room: Room): [number, number, number, number] {
  const clear = areas.find((a) => a.room.id === room.id)!.area
  const [minX, maxX] = [Math.min(...clear.map((b) => b.minX)), Math.max(...clear.map((b) => b.maxX))]
  const [minY, maxY] = [Math.min(...clear.map((b) => b.minY)), Math.max(...clear.map((b) => b.maxY))]
  const xs: number[] = []
  const ys: number[] = []
  for (let x = minX + GRID / 2; x < maxX; x += GRID) {
    for (let y = minY + GRID / 2; y < maxY; y += GRID) {
      if (roomAt(areas, [x, y])?.id !== room.id) continue
      xs.push(x)
      ys.push(y)
    }
  }
  const half = GRID / 2
  return [Math.min(...xs) - half, Math.min(...ys) - half, Math.max(...xs) + half, Math.max(...ys) + half]
}
