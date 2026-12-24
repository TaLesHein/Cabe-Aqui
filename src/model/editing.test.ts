import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { entranceViewpoint, findPath, obstacles, viewpoint } from './collision'
import { correctDimensions } from './correction'
import {
  addAllDimensions, addOpening, addRoom, addRoomDimensions, addWall, attachedTo, clearPlan, dragWall, looseEnds, moveOpening,
  moveWall, moveWallEnd, pick, planIssues, planWarnings, redraw, remove, setOpening, setRoom, setWall, setWallLength,
  drawOpening, moveOpeningEnd, straightenWall, type Edit,
} from './editing'
import { furnitureProblems } from './furniture'
import { step } from './collision'
import { add, builtArea, direction, freeArea, measureDimension, polygonArea, wallFootprint } from './geometry'
import { projection, unprojection } from './projection'
import { blankReading } from '../reader/manual'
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

  it('sem nenhum cômodo marcado, a porta abre para o espaço menor', () => {
    const bare = { ...project32, rooms: [], dimensions: [] }
    for (const id of ['porta-dorm01', 'porta-dorm02', 'porta-banho']) {
      const without = ok(remove(bare, { kind: 'opening', id })).project
      const door = ok(addOpening(without, 'door', centerOf(project32, id), 100))
      expect(openingOf(door.project, door.id), id).toMatchObject({ opensTo: (openingOf(project32, id) as { opensTo: string }).opensTo })
    }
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

const area = (p: Project, point: Point) => (freeArea(p, point) ?? []).reduce((sum, polygon) => sum + polygonArea(polygon), 0) / 1e6
const blank = blankReading({ width: 1600, height: 1200 }).project
/** Desenha paredes em sequência, com o tremor de quem usa o dedo. */
const draw = (project: Project, lines: [Point, Point][], shake = 40, snap = 150) =>
  lines.reduce((p, [from, to], i) => {
    const k = i % 2 ? shake : -shake
    return ok(addWall(p, [from[0] + k, from[1] - k], [to[0] - k, to[1] - k / 2], snap)).project
  }, project)
const square: [Point, Point][] = [
  [[0, 0], [4000, 0]], [[4000, 0], [4000, 3000]], [[4000, 3000], [0, 3000]], [[0, 3000], [0, 0]],
]

describe('paredes em qualquer ângulo', () => {
  const room = draw(blank, square, 0)

  it('arrastar um canto leva as duas paredes e mantém o cômodo fechado', () => {
    const { project } = ok(moveWallEnd(room, 'parede-1', 'b', [5000, 800]))
    expect(wallOf(project, 'parede-1').b).toEqual([5000, 800])
    expect(wallOf(project, 'parede-2').a).toEqual([5000, 800])
    // Trapézio entre os eixos menos a faixa de meia parede: só confere a ordem de grandeza e o fechamento.
    expect(area(project, [2000, 1500])).toBeGreaterThan(9)
    expect(looseEnds(project)).toEqual([])
  })

  it('o piso de um triângulo é medido pelas faces inclinadas', () => {
    const triangle = draw(blank, [[[0, 0], [4000, 0]], [[4000, 0], [0, 3000]], [[0, 3000], [0, 0]]], 0)
    // Encolher um triângulo 3-4-5 em 75 mm por lado: o raio inscrito passa de 1000 para 925.
    expect(area(triangle, [900, 900])).toBeCloseTo(6 * 0.925 ** 2, 1)
    const built = builtArea(triangle).reduce((sum, p) => sum + polygonArea(p), 0) / 1e6
    expect(built).toBeGreaterThan(6)
  })

  it('quase reta, a parede se endireita; bem inclinada, fica como está', () => {
    expect(ok(moveWallEnd(room, 'parede-1', 'b', [4300, 90])).project.walls[0].b).toEqual([4300, 0])
    const tilted = ok(moveWallEnd(room, 'parede-1', 'b', [4000, 900])).project
    expect(tilted.walls[0].b).toEqual([4000, 900])
    expect(ok(straightenWall(tilted, 'parede-1')).project.walls[0].b).toEqual([4000, 0])
  })

  it('mover uma parede inclinada mantém o ângulo dela e o cômodo fechado', () => {
    const tilted = ok(moveWallEnd(room, 'parede-1', 'b', [4000, 900])).project
    const [before, { project }] = [wallOf(tilted, 'parede-1'), ok(dragWall(tilted, 'parede-1', [0, -300]))]
    const after = wallOf(project, 'parede-1')
    const angle = (w: { a: Point; b: Point }) => Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0])
    expect(angle(after)).toBeCloseTo(angle(before), 2)
    expect([after.a[0], after.b[0]]).toEqual([0, 4000])
    expect(after.a[1]).toBeLessThan(before.a[1])
    expect(closed({ ...project, rooms: [{ id: 'r', type: 'bedroom', name: 'Q', point: [2000, 1800] }] })).toBe(true)
  })

  it('a porta gira com a parede e continua inteira nela', () => {
    const door = ok(addOpening(room, 'door', [3300, 0], 100))
    const { project } = ok(moveWallEnd(door.project, 'parede-1', 'b', [4000, 1500]))
    const wall = wallOf(project, 'parede-1')
    const { offset, width } = openingOf(project, door.id)
    expect(offset + width).toBeLessThanOrEqual(Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]))
    expect(offset).toBeGreaterThan(2000)
  })

  it('parede solta vai para qualquer lado', () => {
    const { project, id } = ok(addWall(room, [1500, 1000], [1500, 2000]))
    expect(looseEnds(project)).toHaveLength(2)
    const moved = wallOf(ok(dragWall(project, id, [400, -300])).project, id)
    expect([moved.a, moved.b]).toEqual([[1900, 700], [1900, 1700]])
  })

  it('muda o comprimento e a altura', () => {
    const { project, id } = ok(addWall(room, [2000, 0], [2000, 1200]))
    expect(wallOf(ok(setWallLength(project, id, 900)).project, id).b).toEqual([2000, 900])
    expect(wallOf(ok(setWall(project, id, { height: 1800 })).project, id).height).toBe(1800)
    expect(wallOf(ok(setWall(project, id, { height: 2600 })).project, id).height).toBeUndefined()
  })

  it('canto muito fechado não vira lança', () => {
    const sharp = draw(blank, [[[0, 0], [4000, 0]], [[4000, 0], [0, 800]]], 0)
    for (const w of sharp.walls) {
      for (const [x] of wallFootprint(w, sharp.walls)) expect(x).toBeLessThan(4400)
    }
  })

  it('quem caminha de frente para uma parede inclinada desliza nela', () => {
    const wall = [[0, 0], [3000, 3000], [2900, 3100], [-100, 100]] as Point[]
    let position: Point = [1500, 1000]
    for (let i = 0; i < 40; i++) position = step(position, [0, 50], [wall])
    expect(position[0]).toBeGreaterThan(1800)
  })
})

describe('planta desenhada do zero', () => {
  it('sem nada desenhado, nenhuma ação quebra', () => {
    expect(planIssues(blank)).toEqual(['Desenhe as paredes sobre a foto'])
    expect(pick(blank, [0, 0], 100)).toBeNull()
    expect(addOpening(blank, 'door', [0, 0], 100).ok).toBe(false)
    expect(addRoom(blank, [0, 0]).ok).toBe(false)
    expect(ok(clearPlan(project32)).project.walls).toEqual([])
  })

  it('traços tremidos fecham os cantos exatamente', () => {
    const room = draw(blank, square)
    expect(looseEnds(room)).toEqual([])
    for (const w of room.walls) expect(w.a[0] === w.b[0] || w.a[1] === w.b[1]).toBe(true)
    expect(area(room, [2000, 1500])).toBeGreaterThan(10)
  })

  it('fecha o canto quando a mão parou a 11 cm dele', () => {
    const { project } = ok(addWall(draw(blank, [[[4000, 110], [4000, 3000]]], 0), [0, 0], [3980, 0], 60))
    expect(wallOf(project, 'parede-1').a).toEqual([4000, 0])
    expect(wallOf(project, 'parede-2').b).toEqual([4000, 0])
  })

  // Planta do vídeo de teste: as paredes param onde a planta mostra o vão das portas. Em mm, já na escala certa.
  const px = (x: number, y: number): Point => [(x - 60) * 10.3, (y - 72) * 10.3]
  const video = (jitter = 0) => draw(blank, ([
    [60, 72, 60, 647], [60, 647, 363, 647], [363, 647, 363, 790], [363, 647, 363, 490], [363, 790, 677, 790], [677, 790, 677, 72],
    [677, 72, 60, 72], [337, 72, 337, 310], [470, 72, 470, 398], [470, 300, 415, 300], [470, 398, 530, 398], [677, 398, 600, 398],
    [60, 398, 363, 398],
  ] as const).map(([a, b, c, d]): [Point, Point] => [px(a, b), px(c, d)]), jitter, 80)
  const DOORS: [string, Point, number][] = [
    ['quarto de casal', px(337, 355), 830], ['banheiro', px(376, 300), 730], ['quarto de solteiro', px(363, 445), 870], ['cozinha', px(565, 398), 720],
  ]

  it.each([['tocando', false], ['riscando', true]])('%s no vão, a porta fecha a parede e separa os cômodos', (_, isDrawn) => {
    let p = video(15)
    const walls = p.walls.length
    expect(looseEnds(p).length).toBeGreaterThan(0)
    for (const [name, at, width] of DOORS) {
      const isUpright = name.startsWith('quarto')
      const [from, to] = [-350, 350].map((d): Point => (isUpright ? [at[0] + 30, at[1] + d] : [at[0] + d, at[1] - 30]))
      const edit = isDrawn ? drawOpening(p, 'door', from, to, 100) : addOpening(p, 'door', [at[0] + 60, at[1] + 40], 100)
      p = ok(edit).project
      expect(Math.abs(openingOf(p, ok(edit).id).width - width), name).toBeLessThan(120)
      expect(distance(centerOf(p, ok(edit).id), at), name).toBeLessThan(120)
    }
    p = ok(drawOpening(p, 'door', px(378, 790), px(460, 790), 100)).project
    expect(p.walls.length).toBe(walls)
    expect(looseEnds(p)).toEqual([])
    for (const [x, y, type] of [[180, 230, 'bedroom'], [180, 520, 'bedroom'], [400, 200, 'bathroom'], [570, 220, 'kitchen'], [520, 600, 'living']] as const) {
      p = ok(addRoom(p, px(x, y), type)).project
    }
    expect(planWarnings(p)).toEqual([])
    expect(planIssues(p)).toEqual([])
    expect(p.openings.filter((o) => o.type === 'door' && o.entrance).map((o) => o.id)).toEqual(['porta-5'])
    const solid = obstacles(p, {})
    const { position } = entranceViewpoint(p)
    for (const room of p.rooms) expect(findPath(position, viewpoint(p, room, solid).position, solid).at(-1), room.name).toEqual(viewpoint(p, room, solid).position)
  })

  it('dois vãos na mesma quina: a segunda porta entra, e a primeira cede só o batente', () => {
    const walls = [[0, 0, 0, 4000], [0, 4000, 5000, 4000], [5000, 4000, 5000, 0], [5000, 0, 0, 0], [2000, 0, 2000, 2000], [5000, 2000, 2800, 2000]]
    let p = draw(blank, walls.map(([a, b, c, d]): [Point, Point] => [[a, b], [c, d]]), 0)
    p = ok(drawOpening(p, 'door', [2000, 2000], [2000, 2900], 100)).project
    const first = p.openings[0]
    p = ok(addOpening(p, 'door', [2400, 2000], 100)).project
    expect(p.openings).toHaveLength(2)
    expect(first.width - p.openings[0].width).toBeLessThanOrEqual(80)
    expect(p.openings[1].width).toBeGreaterThan(650)
  })

  it('a beira da parede ao lado do vão também conta como o vão', () => {
    const edit = ok(addOpening(video(), 'door', px(339, 312), 100))
    expect(distance(centerOf(edit.project, edit.id), px(337, 355))).toBeLessThan(120)
  })

  it('a janela fica do tamanho do risco, sem invadir a vizinha', () => {
    const p = video()
    const first = ok(drawOpening(p, 'window', px(141, 70), px(257, 75), 100))
    expect(openingOf(first.project, first.id).width).toBeCloseTo(1195, -1)
    expect(distance(centerOf(first.project, first.id), px(199, 72))).toBeLessThan(10)
    const second = ok(drawOpening(first.project, 'window', px(240, 72), px(325, 72), 100))
    expect(openingOf(second.project, second.id).width).toBeLessThan(750)
    expect(drawOpening(first.project, 'window', px(150, 72), px(250, 72), 100).ok).toBe(false)
  })

  it('estica a janela pela ponta até onde a parede deixa', () => {
    const { project, id } = ok(drawOpening(video(), 'window', px(141, 72), px(257, 72), 100))
    const wall = wallOf(project, openingOf(project, id).wall)
    const before = openingOf(project, id)
    const left = wall.a[0] < wall.b[0] ? 'a' : 'b'
    const wide = openingOf(ok(moveOpeningEnd(project, id, left, px(-500, 72))).project, id)
    expect(wide.width).toBeGreaterThan(before.width + 600)
    expect(openingOf(ok(moveOpeningEnd(project, id, left, px(600, 72))).project, id).width).toBe(400)
  })

  it('risco no meio do cômodo não vira porta', () => {
    expect(drawOpening(video(), 'door', px(520, 600), px(600, 600), 100).ok).toBe(false)
    expect(addOpening(video(), 'door', px(520, 600), 100).ok).toBe(false)
  })

  it('avisa onde o cômodo está aberto', () => {
    const open = draw(blank, square.slice(0, 3), 0)
    expect(looseEnds(open)).toEqual([[0, 0], [0, 3000]])
    expect(addRoom(open, [2000, 1500]).ok).toBe(false)
  })

  it.each(both)('refaz o %s inteiro à mão, com as medidas certas', (_, project) => {
    // Só as paredes copiadas com tremor; portas, janelas e cômodos por toque; e as cotas digitadas.
    let p = draw(blank, project.walls.map((w): [Point, Point] => [w.a, w.b]), 15, 60)
    for (const o of project.openings) {
      const edit = ok(addOpening(p, o.type, centerOf(project, o.id), 200))
      p = ok(setOpening(edit.project, edit.id, { width: o.width })).project
    }
    for (const r of project.rooms) {
      const edit = ok(addRoom(p, r.point, r.type))
      p = ok(setRoom(edit.project, edit.id, { name: r.name })).project
    }
    expect(planIssues(p)).toEqual([])
    p = ok(addAllDimensions(p)).project

    const values: Record<string, number> = {}
    for (const d of p.dimensions) {
      const [x, y] = project.rooms.find((r) => r.name === p.rooms.find((q) => q.id === d.room)!.name)!.point
      const real = project.dimensions.find((o) => o.name === d.name && project.rooms.find((r) => r.id === o.room)?.point.join() === [x, y].join())
      // A cota da cozinha para na soleira da área de serviço, que não se desenha: essa mede outra coisa.
      if (real && Math.abs(real.value - d.value) < 150) values[d.name] = real.value
    }
    expect(Object.keys(values).length).toBeGreaterThan(5)
    const result = correctDimensions(p, values)
    if (!result.ok) throw new Error(`${result.message}: ${result.dimensions.join()}`)
    for (const d of result.project.dimensions) {
      if (d.name in values) expect(Math.abs(measureDimension(result.project, d)! - values[d.name]), d.name).toBeLessThanOrEqual(10)
    }
  })

  it('medida tirada do desenho acompanha a parede; a digitada prende', () => {
    let p = ok(addRoom(draw(blank, square, 0), [2000, 1500])).project
    p = ok(addAllDimensions(p)).project
    expect(p.dimensions.map((d) => d.value)).toEqual([3850, 2850])
    p = ok(moveWall(p, 'parede-2', 500)).project
    expect(p.dimensions.map((d) => d.value)).toEqual([4350, 2850])
    const result = correctDimensions(p, { [p.dimensions[0].name]: 4000 })
    if (!result.ok) throw new Error(result.message)
    expect(measureDimension(result.project, result.project.dimensions[0])).toBe(4000)
  })

  it('mudar a escala leva portas e cômodos junto', () => {
    let p = ok(addRoom(draw(blank, square, 0), [2000, 1500])).project
    const door = ok(addOpening(p, 'door', [1000, 3000], 100))
    p = redraw(door.project, ([x, y]) => [x * 1.5, y * 2])!
    expect(wallOf(p, 'parede-1').b).toEqual([6000, 0])
    expect(p.rooms[0].point).toEqual([3000, 3000])
    expect(distance(centerOf(p, door.id), [1500, 6000])).toBeLessThan(5)
    expect(openingOf(p, door.id).width).toBe(800)
  })

  it('janela riscada na foto acompanha a escala nova', () => {
    const p = draw(blank, square, 0)
    const window = ok(drawOpening(p, 'window', [1000, 0], [3000, 0], 100))
    const small = redraw(window.project, ([x, y]) => [x / 2, y / 2])!
    expect(openingOf(small, window.id)).toMatchObject({ offset: 500, width: 1000 })
  })
})
