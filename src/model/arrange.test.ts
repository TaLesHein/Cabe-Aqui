import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { arrange, furnish } from './arrange'
import { entranceViewpoint, findPath, obstacles, viewpoint } from './collision'
import { frontOf, furnitureProblems, overlapDepth } from './furniture'
import { projectSchema, type Furniture, type Point, type Project } from './schema'
import { drawnPlan, drawnSmallPlan, singleRoom, videoPlan } from './testPlans'

const empty = (data: unknown): Project => ({ ...projectSchema.parse(data), furniture: [] })

const types = (furniture: Furniture[]) => furniture.map((f) => f.type)
const apartments: [string, () => Project][] = [
  ['32,62 m²', () => empty(apartamento32)], ['38,95 m²', () => empty(apartamento38)], ['a planta do vídeo', videoPlan],
  ['a planta de 38,95 m² desenhada', drawnPlan], ['a planta de 32,62 m² desenhada', drawnSmallPlan],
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

  it('põe pia, fogão e geladeira na cozinha, e box, vaso e gabinete no banheiro', () => {
    expect(types(versions[0].project.furniture)).toEqual(expect.arrayContaining(
      ['sink-cabinet', 'stove', 'fridge', 'washer', 'shower', 'toilet', 'vanity', 'mirror']))
  })

  it('na primeira arrumação, o fogão não fica colado na geladeira', () => {
    const { furniture } = versions[0].project
    const [stove, fridge] = (['stove', 'fridge'] as const).map((type) => furniture.find((f) => f.type === type)!)
    const gap = Math.max(stove.offset - fridge.offset - fridge.width, fridge.offset - stove.offset - stove.width)
    expect(stove.wall !== fridge.wall || gap >= 200).toBe(true)
  })

  it('as arrumações de cômodos abertos entre si servem em qualquer combinação', () => {
    const open = rooms.filter((r) => ['sala', 'cozinha', 'as'].includes(r.room))
    const choices = open.reduce<Record<string, number>[]>(
      (sets, r) => sets.flatMap((set) => r.layouts.map((_, k) => ({ ...set, [r.room]: k }))), [{}])
    for (const chosen of choices) {
      const { project: furnished } = furnish(project, rooms, chosen)
      expect(furnitureProblems(furnished).filter((p) => p.level === 'blocks')).toEqual([])
      const solid = obstacles(furnished, {})
      const { position } = entranceViewpoint(furnished)
      for (const room of furnished.rooms) {
        const goal = viewpoint(furnished, room, solid).position
        expect(findPath(position, goal, solid).at(-1) ?? position, `${room.name} ${JSON.stringify(chosen)}`).toEqual(goal)
      }
    }
  }, 30_000)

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
