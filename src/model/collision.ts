import { add, clearDistance, contains, direction, freeArea, wallFootprint, type Bounds } from './geometry'
import { isDoor, isDoorOpen, openingFootprint, wallPieces, type DoorStates } from './openings'
import type { Point, Project, Room } from './schema'

/** Raio do corpo de quem caminha, igual ao dos simuladores originais. */
export const BODY_RADIUS = 180
/** Só bloqueia o que está na altura do corpo: a verga da porta não conta. */
const BODY_HEIGHT = 1800

/** Contornos que impedem a passagem: paredes, peitoris e folhas de porta fechadas. */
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
  if (!entrance) return viewpoint(project, living)
  const position = add(entrance.center, entrance.inward, DISTANCE_FROM_DOOR)
  return { position, look: direction(position, living.point) }
}

const DISTANCE_FROM_WALL = 350

/** Onde a pessoa aparece ao entrar num cômodo: de costas para a parede, olhando o lado mais comprido. */
export function viewpoint(project: Project, room: Room): { position: Point; look: Point } {
  const footprints = [...project.walls, ...project.dividers].map((w) => wallFootprint(w, project.walls))
  const directions: Point[] = [[0, -1], [0, 1], [-1, 0], [1, 0]]
  const space = (dir: Point) => clearDistance(room.point, dir, footprints)
  const look = directions.reduce((best, dir) => (space(dir) > space(best) ? dir : best))
  const behind = space([-look[0], -look[1]])
  return { position: add(room.point, look, -Math.max(0, behind - DISTANCE_FROM_WALL)), look }
}
