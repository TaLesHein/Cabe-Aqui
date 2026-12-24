import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { BODY_RADIUS, clearance, entranceOf, entranceViewpoint, findPath, obstacles, roomAreas, roomAt, step, viewpoint } from './collision'
import { wallPieces, type DoorStates } from './openings'
import { projectSchema, type Point, type Project } from './schema'

const CELL = 50

/** Anda de verdade, em passos de 5 cm, e devolve os cômodos alcançados sem sair do apartamento. */
function reachableRooms(project: Project, start: Point, doors: DoorStates) {
  const walls = obstacles(project, doors)
  const areas = roomAreas(project)
  const seen = new Set<string>()
  const rooms = new Set<string>()
  const pending: Point[] = [start]
  while (pending.length) {
    const p = pending.pop()!
    // Ao deslizar numa parede inclinada, a posição sai da grade; por célula, a busca termina.
    const cell = p.map((v) => Math.round(v / CELL)).join()
    if (seen.has(cell)) continue
    seen.add(cell)
    const room = roomAt(areas, p)
    if (room) rooms.add(room.id)
    for (const move of [[CELL, 0], [-CELL, 0], [0, CELL], [0, -CELL]] as Point[]) {
      const next = step(p, move, walls)
      if (next[0] !== p[0] || next[1] !== p[1]) pending.push(next)
    }
  }
  return [...rooms].sort()
}

describe.each([
  ['32,62 m²', apartamento32],
  ['38,95 m²', apartamento38],
])('caminhar no apartamento %s', (_, data) => {
  const project = projectSchema.parse(data)
  const { position: entry } = entranceViewpoint(project)
  const all = project.rooms.map((r) => r.id).sort()

  it('começa logo depois da porta de entrada, com espaço para o corpo', () => {
    const { center, inward } = entranceOf(project)!
    // Nas duas plantas a entrada fica na parede de cima, então entrar é ir para baixo.
    expect(inward[0]).toBeCloseTo(0)
    expect(inward[1]).toBeCloseTo(1)
    expect(Math.hypot(entry[0] - center[0], entry[1] - center[1])).toBeLessThan(1000)
    expect(roomAt(roomAreas(project), entry)?.id).toBe('cozinha')
    expect(clearance(entry, obstacles(project, {}))).toBeGreaterThanOrEqual(BODY_RADIUS)
  })

  it('chega da entrada a todos os cômodos com as portas abertas', () => {
    expect(reachableRooms(project, entry, {})).toEqual(all)
  })

  it('acha o caminho da entrada até cada cômodo sem encostar em nada', () => {
    const solid = obstacles(project, {})
    for (const room of project.rooms) {
      const { position } = viewpoint(project, room, solid)
      const path = findPath(entry, position, solid)
      expect(path.at(-1), room.id).toEqual(position)
      let from = entry
      for (const to of path) {
        for (let k = 0; k <= 1; k += 0.05) {
          const p: Point = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k]
          expect(clearance(p, solid), room.id).toBeGreaterThan(BODY_RADIUS - 10)
        }
        from = to
      }
    }
  })

  it('com a porta fechada, vai até o mais perto que der', () => {
    const closed = obstacles(project, Object.fromEntries(project.openings.map((o) => [o.id, false])))
    const bedroom = project.rooms.find((r) => r.type === 'bedroom')!
    const end = findPath(entry, bedroom.point, closed).at(-1) ?? entry
    expect(roomAt(roomAreas(project), end)?.id).not.toBe(bedroom.id)
  })

  it.each(project.openings.filter((o) => o.type !== 'window' && o.id !== 'entrada').map((o) => o.id))(
    '%s fechada isola um cômodo',
    (id) => {
      expect(reachableRooms(project, entry, { [id]: false })).toHaveLength(all.length - 1)
    },
  )

  it('começa em cada cômodo sem encostar em nada', () => {
    const areas = roomAreas(project)
    for (const room of project.rooms) {
      const { position } = viewpoint(project, room, obstacles(project, {}))
      expect(clearance(position, obstacles(project, {})), room.name).toBeGreaterThanOrEqual(BODY_RADIUS)
      expect(roomAt(areas, position)?.id).toBe(room.id)
    }
  })

  it('corta as paredes exatamente nos vãos', () => {
    const area = (polygon: Point[]) =>
      Math.abs(polygon.reduce((sum, p, i) => {
        const q = polygon[(i + 1) % polygon.length]
        return sum + p[0] * q[1] - q[0] * p[1]
      }, 0) / 2)
    for (const wall of project.walls) {
      const volume = (p: Project) => wallPieces(wall, p).reduce((s, w) => s + area(w.footprint) * (w.top - w.bottom), 0)
      const holes = project.openings
        .filter((o) => o.wall === wall.id)
        .reduce((s, o) => s + o.width * o.height * wall.thickness, 0)
      expect((volume({ ...project, openings: [] }) - volume(project) - holes) / 1e9, wall.id).toBeCloseTo(0, 6)
    }
  })
})

it('deixa sair quando a porta fecha sobre a pessoa', () => {
  const door: Point[] = [[0, 0], [800, 0], [800, 150], [0, 150]]
  expect(step([400, 100], [0, 50], [door])).toEqual([400, 150])
  expect(step([400, 100], [0, -50], [door])).toEqual([400, 100])
})

it('porta encostada na quina, que deixa um pedaço de parede de largura zero, não prende a pessoa', () => {
  const sliver: Point[] = [[1000, 0], [1000, 0], [1000, 150], [1000, 150]]
  expect(clearance([0, 0], [sliver])).toBe(1000)
  expect(step([0, 0], [25, 0], [sliver])).toEqual([25, 0])
  // Encostada nele, continua sem atravessar.
  expect(step([1000 - BODY_RADIUS, 0], [25, 0], [sliver])).toEqual([1000 - BODY_RADIUS, 0])
})
