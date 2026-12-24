import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { arrange, furnish } from './arrange'
import { entranceViewpoint, findPath, obstacles, viewpoint } from './collision'
import { addOpening, addRoom, addWall, drawOpening, type Edit } from './editing'
import { frontOf, furnitureProblems, overlapDepth } from './furniture'
import { projectSchema, type Furniture, type Point, type Project } from './schema'
import { blank, singleRoom } from './testPlans'

const ok = (edit: Edit) => {
  if (!edit.ok) throw new Error(edit.message)
  return edit.project
}
const empty = (data: unknown): Project => ({ ...projectSchema.parse(data), furniture: [] })

/** A planta do vídeo de teste, refeita com as mesmas ferramentas da tela. */
function videoPlan(): Project {
  const px = (x: number, y: number): Point => [(x - 60) * 10.3, (y - 72) * 10.3]
  let p = blank
  for (const [a, b, c, d] of [
    [60, 72, 60, 647], [60, 647, 363, 647], [363, 647, 363, 790], [363, 647, 363, 490], [363, 790, 677, 790], [677, 790, 677, 72],
    [677, 72, 60, 72], [337, 72, 337, 310], [470, 72, 470, 398], [470, 300, 415, 300], [470, 398, 530, 398], [677, 398, 600, 398],
    [60, 398, 363, 398],
  ]) p = ok(addWall(p, px(a, b), px(c, d), 80))
  for (const [x, y] of [[337, 355], [376, 300], [363, 445], [565, 398]]) p = ok(addOpening(p, 'door', px(x, y), 100))
  p = ok(drawOpening(p, 'door', px(378, 790), px(460, 790), 100))
  for (const [a, b, c, d] of [[141, 72, 257, 72], [345, 72, 403, 72], [513, 72, 630, 72], [153, 647, 270, 647], [363, 655, 363, 775]]) {
    p = ok(drawOpening(p, 'window', px(a, b), px(c, d), 100))
  }
  for (const [x, y, type] of [
    [180, 230, 'bedroom'], [180, 520, 'bedroom'], [400, 200, 'bathroom'], [570, 220, 'kitchen'], [520, 600, 'living'],
  ] as const) p = ok(addRoom(p, px(x, y), type))
  return p
}

const types = (furniture: Furniture[]) => furniture.map((f) => f.type)
const apartments: [string, () => Project][] = [
  ['32,62 m²', () => empty(apartamento32)], ['38,95 m²', () => empty(apartamento38)], ['a planta do vídeo', videoPlan],
]

describe.each(apartments)('mobiliar %s', (_, plan) => {
  const project = plan()
  const rooms = arrange(project)
  const most = Math.max(...rooms.map((r) => r.layouts.length))
  const versions = Array.from({ length: most }, (_, k) => furnish(project, rooms, Object.fromEntries(rooms.map((r) => [r.room, k]))))

  it('põe cama e guarda-roupa em todo quarto, e sofá, TV e mesa na sala', () => {
    const { furniture } = versions[0].project
    const bedrooms = project.rooms.filter((r) => r.type === 'bedroom').length
    const count = (type: Furniture['type']) => types(furniture).filter((t) => t === type).length
    expect([count('bed'), count('wardrobe')]).toEqual([bedrooms, bedrooms])
    expect(furniture.filter((f) => f.name.startsWith('Cama de casal'))).toHaveLength(1)
    expect(types(furniture)).toEqual(expect.arrayContaining(['sofa', 'tv-panel', 'dining-table']))
    expect(versions[0].leftOut).toEqual([])
  })

  it('em nenhuma arrumação um móvel atrapalha porta, janela, parede ou outro móvel', () => {
    for (const v of versions) {
      expect(projectSchema.safeParse(v.project).success).toBe(true)
      expect(furnitureProblems(v.project).filter((p) => p.level === 'blocks')).toEqual([])
    }
  })

  it('em toda arrumação dá para andar da entrada a cada cômodo', () => {
    for (const { project: furnished } of versions) {
      const solid = obstacles(furnished, {})
      const { position } = entranceViewpoint(furnished)
      for (const room of furnished.rooms) {
        const goal = viewpoint(furnished, room, solid).position
        expect(findPath(position, goal, solid).at(-1) ?? position, room.name).toEqual(goal)
      }
    }
  })

  it('a TV fica de frente para o sofá e para a cama', () => {
    for (const { project: { furniture, walls } } of versions) {
      const front = (f: Furniture) => frontOf(f, walls.find((w) => w.id === f.wall)!)
      for (const [seat, tv] of [['sofa', 'tv-panel'], ['bed', 'tv']]) {
        const screen = furniture.find((f) => f.type === tv)
        const from = screen && furniture.find((f) => f.type === seat && f.id.startsWith(screen.id.slice(0, -tv.length)))
        if (!screen || !from) continue
        expect(front(from)[0] * front(screen)[0] + front(from)[1] * front(screen)[1]).toBeCloseTo(-1, 2)
      }
    }
  })

  it('as alternativas são diferentes, e a mesma planta dá sempre o mesmo resultado', () => {
    for (const { layouts } of rooms) {
      for (const l of layouts) expect(l.leftOut.length).toBeLessThanOrEqual(layouts[0].leftOut.length)
      expect(new Set(layouts.map((l) => JSON.stringify(l.furniture))).size).toBe(layouts.length)
    }
    expect(arrange(plan())).toEqual(rooms)
  })
})

describe('cômodo pequeno', () => {
  const best = (project: Project) => furnish(project, arrange(project))

  it('avisa o que ficou de fora em vez de forçar', () => {
    const { project, leftOut } = best(singleRoom(2100, 2300, 'bedroom'))
    expect(leftOut.length).toBeGreaterThan(0)
    expect(furnitureProblems(project).filter((p) => p.level === 'blocks')).toEqual([])
  })

  it('onde não cabe nada, não põe nada', () => {
    const { project, leftOut } = best(singleRoom(1100, 1300, 'bedroom'))
    expect(project.furniture).toEqual([])
    expect(leftOut).toContain('Cama de casal (Cômodo)')
  })

  it('escritório recebe escrivaninha e cadeira; terraço continua vazio', () => {
    expect(types(best(singleRoom(2000, 2200, 'office')).project.furniture)).toEqual(['desk', 'chair'])
    expect(arrange(singleRoom(2000, 2200, 'balcony'))).toEqual([])
  })
})

it('pedaço de parede com lado de comprimento zero também conta como batida', () => {
  const sliver: Point[] = [[0, 0], [0, 0], [150, 150], [0, 150]]
  expect(overlapDepth(sliver, [[-100, 50], [100, 50], [100, 300], [-100, 300]])).toBeGreaterThan(2)
})
