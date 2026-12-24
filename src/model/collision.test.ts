import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { BODY_RADIUS, clearance, obstacles, roomAreas, roomAt, step, viewpoint } from './collision'
import { wallPieces, type DoorStates } from './openings'
import { projectSchema, type Point, type Project } from './schema'

const CELL = 50

/** Anda de verdade, em passos de 5 cm, e devolve os cômodos alcançados sem sair do apartamento. */
function reachableRooms(project: Project, from: string, doors: DoorStates) {
  const walls = obstacles(project, doors)
  const areas = roomAreas(project)
  const start = viewpoint(project, project.rooms.find((r) => r.id === from)!).position
  const seen = new Set<string>()
  const rooms = new Set<string>()
  const pending: Point[] = [start]
  while (pending.length) {
    const p = pending.pop()!
    if (seen.has(p.join())) continue
    seen.add(p.join())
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
  const all = project.rooms.map((r) => r.id).sort()

  it('chega a todos os cômodos com as portas abertas', () => {
    expect(reachableRooms(project, 'sala', {})).toEqual(all)
  })

  it.each(project.openings.filter((o) => o.type !== 'window' && o.id !== 'entrada').map((o) => o.id))(
    '%s fechada isola um cômodo',
    (id) => {
      expect(reachableRooms(project, 'sala', { [id]: false })).toHaveLength(all.length - 1)
    },
  )

  it('começa em cada cômodo sem encostar em nada', () => {
    const areas = roomAreas(project)
    for (const room of project.rooms) {
      const { position } = viewpoint(project, room)
      expect(clearance(position, obstacles(project, {})), room.name).toBeGreaterThanOrEqual(BODY_RADIUS)
      expect(roomAt(areas, position)).not.toBeNull()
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
