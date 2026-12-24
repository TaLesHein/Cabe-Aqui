import { furnitureFootprint, openLeaf } from './furniture'
import { add, boundsOf, covers, direction, freeArea, inside, type Area } from './geometry'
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

/**
 * Distância até a borda do contorno mais próximo; negativa quando o ponto está dentro dele.
 * O `|| 1` cuida do lado de comprimento zero, que sobra na parede quando a porta encosta na quina:
 * sem ele a conta daria 0/0 e nenhum passo seria aceito no apartamento inteiro.
 */
export function clearance([x, y]: Point, polygons: Point[][]): number {
  let nearest = Infinity
  for (const polygon of polygons) {
    let distance = Infinity
    for (let i = 0; i < polygon.length; i++) {
      const [px, py] = polygon[i]
      const [qx, qy] = polygon[(i + 1) % polygon.length]
      const ex = qx - px
      const ey = qy - py
      const k = Math.max(0, Math.min(1, ((x - px) * ex + (y - py) * ey) / (ex * ex + ey * ey || 1)))
      const dx = x - px - ex * k
      const dy = y - py - ey * k
      distance = Math.min(distance, Math.sqrt(dx * dx + dy * dy))
    }
    nearest = Math.min(nearest, inside(polygon, [x, y]) ? -distance : distance)
  }
  return nearest
}

/** Direção da face mais próxima do ponto, se ela for inclinada. */
function slantAt([x, y]: Point, polygons: Point[][]): Point | null {
  let nearest = Infinity
  let along: Point | null = null
  for (const polygon of polygons) {
    polygon.forEach((p, i) => {
      const q = polygon[(i + 1) % polygon.length]
      const [ex, ey] = [q[0] - p[0], q[1] - p[1]]
      const k = Math.max(0, Math.min(1, ((x - p[0]) * ex + (y - p[1]) * ey) / (ex * ex + ey * ey || 1)))
      const distance = Math.hypot(x - p[0] - ex * k, y - p[1] - ey * k)
      if (distance >= nearest) return
      nearest = distance
      along = Math.abs(ex) > 1 && Math.abs(ey) > 1 ? direction(p, q) : null
    })
  }
  return along
}

/**
 * Anda um passo e desliza na parede: tenta cada eixo separado, então encostar de lado não trava.
 * Numa parede inclinada nenhum dos dois serve; aí o passo segue a face dela.
 * Se uma porta fechar sobre a pessoa, ela ainda pode se mover para onde houver mais espaço.
 */
export function step(from: Point, move: Point, polygons: Point[][]): Point {
  const go = (position: Point, dx: number, dy: number): Point => {
    const candidate: Point = [position[0] + dx, position[1] + dy]
    const space = clearance(candidate, polygons)
    return space >= BODY_RADIUS || space > clearance(position, polygons) ? candidate : position
  }
  const position = go(go(from, move[0], 0), 0, move[1])
  if (position[0] !== from[0] || position[1] !== from[1]) return position
  const along = slantAt(from, polygons)
  if (along) {
    const amount = move[0] * along[0] + move[1] * along[1]
    return go(from, along[0] * amount, along[1] * amount)
  }
  return from
}

const CELL = 100

/** Dá para ir em linha reta de um ponto ao outro sem encostar em nada. */
function isClear(from: Point, to: Point, polygons: Point[][]): boolean {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])
  const steps = Math.ceil(length / 50)
  for (let i = 1; i <= steps; i++) {
    const k = i / steps
    if (clearance([from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k], polygons) < BODY_RADIUS) return false
  }
  return true
}

/**
 * Caminho a pé até o ponto, contornando paredes e móveis; se não der para chegar lá, até o lugar
 * alcançável mais próximo. Espalha-se de quadrado em quadrado a partir da pessoa (busca em largura)
 * e depois corta as voltas que dá para fazer em linha reta.
 */
export function findPath(from: Point, to: Point, polygons: Point[][]): Point[] {
  if (isClear(from, to, polygons)) return [to]
  const { minX, maxX, minY, maxY } = boundsOf([...polygons.flat(), from])
  const at = ([i, j]: Point): Point => [from[0] + i * CELL, from[1] + j * CELL]
  const previous = new Map<string, Point | null>([['0,0', null]])
  const queue: Point[] = [[0, 0]]
  let best: Point = [0, 0]
  let nearest = Infinity
  for (const cell of queue) {
    const [x, y] = at(cell)
    const distance = Math.hypot(x - to[0], y - to[1])
    if (distance < nearest) [best, nearest] = [cell, distance]
    if (distance < CELL) break
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const next: Point = [cell[0] + di, cell[1] + dj]
      const key = next.join()
      const [nx, ny] = at(next)
      if (previous.has(key) || nx < minX || nx > maxX || ny < minY || ny > maxY) continue
      if (clearance([nx, ny], polygons) < BODY_RADIUS) continue
      previous.set(key, cell)
      queue.push(next)
    }
  }
  const cells: Point[] = []
  for (let cell: Point | null = best; cell; cell = previous.get(cell.join())!) cells.unshift(at(cell))
  if (isClear(cells.at(-1)!, to, polygons)) cells.push(to)

  const path: Point[] = []
  for (let i = 0; i < cells.length - 1; ) {
    let far = cells.length - 1
    while (far > i + 1 && !isClear(cells[i], cells[far], polygons)) far--
    path.push(cells[far])
    i = far
  }
  return path
}

export type RoomArea = { room: Room; area: Area }

export function roomAreas(project: Project): RoomArea[] {
  return project.rooms.map((room) => ({ room, area: freeArea(project, room.point) ?? [] }))
}

/** Cômodo em que o ponto está. Entre cômodos integrados, vale o de centro mais próximo. */
export function roomAt(areas: RoomArea[], point: Point): Room | null {
  const distance = (r: Room) => Math.hypot(r.point[0] - point[0], r.point[1] - point[1])
  return areas
    .filter(({ area }) => covers(area, point))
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
  const { minX, maxX, minY, maxY } = boundsOf(clear.flat())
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
