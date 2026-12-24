import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { correctDimensions } from './correction'
import {
  addOpening, addRoom, addRoomDimensions, addWall, attachedTo, moveOpening, moveWall, moveWallEnd,
  pick, planIssues, planWarnings, remove, setOpening, setRoom, setWall, type Edit,
} from './editing'
import { furnitureProblems } from './furniture'
import { add, direction, freeArea, measureDimension } from './geometry'
import { projection, unprojection } from './projection'
import { projectSchema, type Point, type Project } from './schema'

const project32 = projectSchema.parse(apartamento32)
const project38 = projectSchema.parse(apartamento38)
const both: [string, Project][] = [['32,62 m²', project32], ['38,95 m²', project38]]

const ok = (edit: Edit) => {
  if (!edit.ok) throw new Error(edit.message)
  return edit
}
const wallOf = (p: Project, id: string) => p.walls.find((w) => w.id === id)!
const openingOf = (p: Project, id: string) => p.openings.find((o) => o.id === id)!
const centerOf = (p: Project, id: string): Point => {
  const o = openingOf(p, id)
  const w = wallOf(p, o.wall)
  return add(w.a, direction(w.a, w.b), o.offset + o.width / 2)
}
const closed = (p: Project) => p.rooms.every((r) => freeArea(p, r.point) !== null)
const distance = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1])

describe.each(both)('editar o %s', (_, project) => {
  it('a leitura certa não tem pendência', () => {
    expect(planIssues(project)).toEqual([])
    expect(planWarnings(project)).toEqual([])
  })

  it('mover uma parede mantém os cômodos fechados e as portas paradas na foto', () => {
    for (const w of project.walls) {
      for (const delta of [-60, 60]) {
        const edit = moveWall(project, w.id, delta)
        if (!edit.ok) continue
        expect(closed(edit.project), `${w.id} ${delta}`).toBe(true)
        for (const o of project.openings) {
          const [before, after] = [centerOf(project, o.id), centerOf(edit.project, o.id)]
          // Só anda o vão da própria parede movida, e só o quanto ela andou.
          expect(distance(before, after), `${w.id} → ${o.id}`).toBeLessThanOrEqual(61)
          if (o.wall !== w.id && distance(before, after) > 1) {
            expect(wallOf(edit.project, o.wall), o.id).not.toEqual(wallOf(project, o.wall))
          }
        }
      }
    }
  })

  it('mover e voltar devolve as mesmas paredes, portas e janelas', () => {
    // Os móveis ficam de fora: eles seguem a parede mais próxima, que pode mudar no caminho.
    const shell = ({ walls, dividers, openings }: Project) => ({ walls, dividers, openings })
    for (const w of project.walls) {
      const away = moveWall(project, w.id, 60)
      if (away.ok) expect(shell(ok(moveWall(away.project, w.id, -60)).project), w.id).toEqual(shell(project))
    }
  })

  it('a cota vale mais que a parede arrastada', () => {
    const wall = project === project32 ? 'dorm02-sala' : 'as-dorm02'
    const result = correctDimensions(ok(moveWall(project, wall, 90)).project, {})
    if (!result.ok) throw new Error(result.message)
    for (const d of result.project.dimensions) {
      expect(Math.abs(measureDimension(result.project, d)! - d.value), d.name).toBeLessThanOrEqual(10)
    }
  })

  it('apagar e refazer cada porta e janela deixa o vão no mesmo lugar', () => {
    for (const o of project.openings) {
      const without = ok(remove(project, { kind: 'opening', id: o.id })).project
      const center = centerOf(project, o.id)
      let edit = ok(addOpening(without, o.type, center, 100))
      edit = ok(setOpening(edit.project, edit.id, { width: o.width }))
      edit = ok(moveOpening(edit.project, edit.id, center))
      const again = openingOf(edit.project, edit.id)
      expect(again.wall, o.id).toBe(o.wall)
      expect(distance(centerOf(edit.project, edit.id), center), o.id).toBeLessThanOrEqual(5)
      if (o.type === 'door' && again.type === 'door') {
        expect(again.opensTo, o.id).toBe(o.opensTo)
        expect(again.hinge, o.id).toBe(o.hinge)
        expect(!!again.entrance, o.id).toBe(!!o.entrance)
      }
    }
  })

  it('conserta uma leitura estragada e volta às medidas certas', () => {
    // Leitura ruim: parede fora do lugar, porta e janela faltando, porta inventada e cômodo sem nome.
    let p = ok(moveWall(project, 'dorm02-sala', 130)).project
    p = ok(remove(p, { kind: 'opening', id: 'porta-dorm02' })).project
    p = ok(remove(p, { kind: 'opening', id: 'janela-dorm01' })).project
    p = ok(remove(p, { kind: 'opening', id: 'entrada' })).project
    p = ok(remove(p, { kind: 'room', id: 'dorm02' })).project
    const invented = ok(addOpening(p, 'door', [-75, 3000], 100))
    p = invented.project
    p = ok(setOpening(p, invented.id, { entrance: false })).project
    expect(planIssues(p)).toEqual(['Marque qual porta é a entrada'])

    // Conserto, com a imprecisão de quem usa o dedo.
    p = ok(remove(p, { kind: 'opening', id: invented.id })).project
    p = ok(moveWall(p, 'dorm02-sala', -118)).project
    for (const id of ['porta-dorm02', 'janela-dorm01', 'entrada']) {
      const { type, width } = openingOf(project, id)
      const [x, y] = centerOf(project, id)
      const edit = ok(addOpening(p, type, [x + 12, y + 12], 100))
      p = ok(setOpening(edit.project, edit.id, { width })).project
    }
    p = ok(addRoom(p, [1000, 3000])).project
    expect(planIssues(p)).toEqual([])

    const result = correctDimensions(p, {})
    if (!result.ok) throw new Error(result.message)
    for (const d of project.dimensions) {
      expect(Math.abs(measureDimension(result.project, d)! - d.value), d.name).toBeLessThanOrEqual(10)
    }
    expect(furnitureProblems(result.project).filter((x) => x.level === 'blocks')).toEqual([])
  })

  it('toque em cima do vão, da parede e do nome escolhe o que se vê', () => {
    for (const o of project.openings) expect(pick(project, centerOf(project, o.id), 60)).toEqual({ kind: 'opening', id: o.id })
    for (const r of project.rooms) expect(pick(project, r.point, 60)).toEqual({ kind: 'room', id: r.id })
    expect(pick(project, [-75, 2500], 60)).toEqual({ kind: 'wall', id: 'oeste' })
    expect(pick(project, [20000, 20000], 60)).toBeNull()
  })
})

describe('paredes', () => {
  it('apagar leva junto o que está preso, e desenhar de novo fecha o cômodo', () => {
    const attached = attachedTo(project32, 'dorm02-sala')
    expect(attached.openings.map((o) => o.id)).toEqual(['porta-dorm02'])
    const open = ok(remove(project32, { kind: 'wall', id: 'dorm02-sala' })).project
    expect(open.furniture.length).toBe(project32.furniture.length - attached.furniture.length)
    expect(open.dimensions.length).toBe(project32.dimensions.length - attached.dimensions.length)

    const { a, b } = wallOf(project32, 'dorm02-sala')
    const drawn = ok(addWall(open, [a[0] + 20, a[1] + 60], [b[0] + 40, b[1] - 70], 100))
    const wall = wallOf(drawn.project, drawn.id)
    // As pontas grudam no eixo das paredes de cima e de baixo.
    expect([wall.a[1], wall.b[1]]).toEqual([a[1], b[1]])
    expect(closed(drawn.project)).toBe(true)
  })

  it('parede redesenhada gruda no canto em que as outras terminam', () => {
    const open = ok(remove(project32, { kind: 'wall', id: 'sala-dorm01' })).project
    const { a, b } = wallOf(project32, 'sala-dorm01')
    const drawn = ok(addWall(open, [a[0] + 45, a[1] - 30], [b[0] + 60, b[1] - 50], 80))
    expect(wallOf(drawn.project, drawn.id)).toMatchObject({ a, b })
    expect(planIssues(drawn.project)).toEqual([])
  })

  it('sem a parede entre o banheiro e o quarto, avisa sem impedir', () => {
    const open = ok(remove(project32, { kind: 'wall', id: 'banho-dorm01' })).project
    expect(planIssues(open)).toEqual([])
    expect(planWarnings(open)).toEqual([
      'Sala, Cozinha, Banho 01 e Dormitório 01 estão no mesmo espaço. Falta uma parede?',
    ])
  })

  it('sem uma parede externa, avisa quais cômodos ficaram abertos', () => {
    const open = ok(remove(project32, { kind: 'wall', id: 'dorm01-sul' })).project
    expect(planIssues(open)).toEqual(['Dormitório 01: falta parede em volta, ou o nome está fora do cômodo'])
  })

  it('não desenha parede repetida, curta demais nem por cima de porta', () => {
    expect(addWall(project32, [2050, 2000], [2060, 3500], 50).ok).toBe(false)
    expect(addWall(project32, [3000, 2000], [3100, 2050]).ok).toBe(false)
    const [, y] = centerOf(project32, 'porta-dorm02')
    expect(addWall(project32, [2050, y], [4575, y], 50)).toMatchObject({ ok: false, message: expect.stringContaining('porta') })
  })

  it('não deixa uma parede atravessar a outra', () => {
    expect(moveWall(project32, 'dorm02-sala', -4000).ok).toBe(false)
  })

  it('estica pela ponta e gruda na parede próxima', () => {
    const short = ok(moveWallEnd(project32, 'dorm02-sala', 'b', [2050, 3900])).project
    expect(wallOf(short, 'dorm02-sala').b).toEqual([2050, 3900])
    expect(ok(moveWallEnd(short, 'dorm02-sala', 'b', [2090, 4180], 100)).project).toEqual(project32)
  })

  it('mureta não aceita porta', () => {
    expect(setWall(project32, 'sul', { low: true }).ok).toBe(false)
    expect(addOpening(project38, 'window', [2000, 5685], 100).ok).toBe(false)
    expect(wallOf(ok(setWall(project32, 'leste', { low: true })).project, 'leste').height).toBe(1100)
  })
})

describe('portas e janelas', () => {
  it('o vão nunca passa da ponta nem invade outro', () => {
    for (let x = -500; x <= 5500; x += 130) {
      // Perto da ponta, a janela pode cair numa parede em que não cabe; aí o arraste é recusado.
      const edit = moveOpening(project32, 'janela-dorm02', [x, 4225], 200)
      if (!edit.ok) continue
      const { project } = edit
      const [moved, fixed] = ['janela-dorm02', 'janela-sala'].map((id) => openingOf(project, id))
      if (moved.wall !== fixed.wall) continue
      expect(moved.offset + moved.width <= fixed.offset || moved.offset >= fixed.offset + fixed.width).toBe(true)
    }
  })

  it('afastar da parede leva o vão para a parede mais próxima', () => {
    const { project } = ok(moveOpening(project32, 'janela-dorm02', [-75, 2900], 200))
    expect(openingOf(project, 'janela-dorm02').wall).toBe('oeste')
  })

  it('porta de um cômodo ainda sem nome não vira a entrada', () => {
    let p = ok(remove(project32, { kind: 'room', id: 'dorm02' })).project
    p = ok(remove(p, { kind: 'opening', id: 'entrada' })).project
    p = ok(remove(p, { kind: 'opening', id: 'porta-dorm02' })).project
    const door = ok(addOpening(p, 'door', centerOf(project32, 'porta-dorm02'), 100))
    expect(planIssues(door.project)).toEqual(['Marque qual porta é a entrada'])
  })

  it('recusa largura que não cabe', () => {
    expect(setOpening(project32, 'porta-banho', { width: 1600 }).ok).toBe(false)
    expect(setOpening(project32, 'janela-sala', { sill: 1800 }).ok).toBe(false)
  })

  it('só existe uma entrada', () => {
    const { project } = ok(setOpening(project32, 'porta-dorm01', { entrance: true }))
    expect(project.openings.filter((o) => o.type === 'door' && o.entrance).map((o) => o.id)).toEqual(['porta-dorm01'])
  })
})

describe('cômodos', () => {
  it('trocar o tipo troca o nome padrão, mas respeita um nome próprio', () => {
    const type = (p: Project) => p.rooms.find((r) => r.id === 'dorm02')!
    expect(type(ok(setRoom(project32, 'dorm02', { type: 'office' })).project).name).toBe('Escritório')
    const named = ok(setRoom(project32, 'dorm02', { name: 'Quarto da Lia' })).project
    expect(type(ok(setRoom(named, 'dorm02', { type: 'office' })).project).name).toBe('Quarto da Lia')
    expect(setRoom(project32, 'dorm02', { name: '' }).ok).toBe(false)
  })

  it('não marca cômodo fora do apartamento', () => expect(addRoom(project32, [-900, 900]).ok).toBe(false))

  it('cria só as medidas que faltam, com o valor do desenho', () => {
    expect(addRoomDimensions(project32, 'dorm02').ok).toBe(false)
    const without = { ...project32, dimensions: project32.dimensions.filter((d) => d.name !== 'Dormitório 02, largura') }
    const { project } = ok(addRoomDimensions(without, 'dorm02'))
    const created = project.dimensions.at(-1)!
    expect(created.name).toBe('Dormitório 02, largura')
    expect(Math.abs(created.value - 2000)).toBeLessThanOrEqual(10)
  })
})

it('do milímetro para a foto e de volta', () => {
  const plan: Point[] = [[660, -150], [7200, -150], [7200, 4790], [-150, 4300]]
  const image: Point[] = [[0.186, 0.097], [0.905, 0.121], [0.938, 0.864], [0.049, 0.784]]
  const [there, back] = [projection(plan, image)!, unprojection(plan, image)!]
  for (const p of [[0, 0], [3300, 3000], [7125, 4715]] as Point[]) expect(distance(back(there(p)), p)).toBeLessThan(0.01)
})
