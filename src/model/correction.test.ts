import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { correctDimensions } from './correction'
import { furnitureProblems } from './furniture'
import { dimensionLine, freeArea, measureDimension } from './geometry'
import { projectSchema, type Project } from './schema'

const project32 = projectSchema.parse(apartamento32)
const project38 = projectSchema.parse(apartamento38)

const correct = (project: Project, values: Record<string, number>): Project => {
  const result = correctDimensions(project, values)
  if (!result.ok) throw new Error(`${result.message}: ${result.dimensions.join('; ')}`)
  return result.project
}
const measure = (project: Project, name: string) =>
  measureDimension(project, project.dimensions.find((d) => d.name === name)!)!
const blocked = (project: Project) => furnitureProblems(project).filter((p) => p.level === 'blocks')

describe.each([['32,62 m²', project32], ['38,95 m²', project38]])('corrigir cotas do %s', (_, project) => {
  it('não mexe em nada quando a pessoa só confirma', () => {
    expect(correct(project, {})).toEqual(project)
  })

  it('leva cada cota ao valor novo sem mudar as outras, ou diz quais não fecham', () => {
    for (const d of project.dimensions) {
      const result = correctDimensions(project, { [d.name]: d.value + 100 })
      if (!result.ok) {
        // A cota corrigida faz parte da conta que não fecha, junto com pelo menos mais uma.
        expect(result.dimensions, d.name).toContain(d.name)
        expect(result.dimensions.length, d.name).toBeGreaterThan(1)
        continue
      }
      for (const other of project.dimensions) {
        const wanted = other === d ? d.value + 100 : measure(project, other.name)
        expect(Math.abs(measure(result.project, other.name) - wanted), `${d.name} → ${other.name}`).toBeLessThanOrEqual(10)
      }
    }
  })

  it('mostra cada cota dentro do cômodo que ela mede', () => {
    for (const d of project.dimensions) {
      const [p, q] = dimensionLine(project, d)!
      expect(Math.hypot(q[0] - p[0], q[1] - p[1]), d.name).toBeCloseTo(measure(project, d.name))
      const middle: [number, number] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      const room = project.rooms.find((r) => r.id === d.room)!
      expect(freeArea(project, middle), d.name).toEqual(freeArea(project, room.point))
    }
  })
})

describe('efeito da correção', () => {
  it('um quarto maior continua fechado, com porta, janela e móveis no lugar', () => {
    const bigger = correct(project32, { 'Dormitório 01, largura': 2700 })
    expect(measure(bigger, 'Dormitório 01, largura')).toBeCloseTo(2700, -1)
    for (const room of bigger.rooms) expect(freeArea(bigger, room.point), room.name).not.toBeNull()
    expect(blocked(bigger)).toEqual([])
    // Com 30 cm a mais, a cama deixa de ficar apertada.
    expect(furnitureProblems(bigger).some((p) => p.message.startsWith('Cama de casal'))).toBe(false)
  })

  it('um quarto menor faz o conferidor avisar que o guarda-roupa não cabe', () => {
    const values = { 'Dormitório 02, largura': 1800 }
    expect(blocked(correct(project32, values)).map((p) => p.message)).toContain(
      'Guarda-roupa do dormitório 02 invade uma parede',
    )
  })

  it('a porta mantém a distância até o canto', () => {
    const door = (p: Project) => p.openings.find((o) => o.id === 'porta-dorm01')!
    const longer = correct(project32, { 'Dormitório 01, profundidade': 3300 })
    expect(door(longer).offset).toBe(door(project32).offset)
  })

  it('percebe quando as cotas não fecham entre si', () => {
    // A.S. (1,45) + parede (0,15) + dormitório 02 (2,55) = 4,15 da cozinha + sala.
    const result = correctDimensions(project32, { 'Dormitório 02, profundidade': 2850 })
    expect(result).toMatchObject({
      ok: false,
      dimensions: ['Cozinha + sala, profundidade', 'A.S., profundidade', 'Dormitório 02, profundidade'],
    })
    const both = { 'Dormitório 02, profundidade': 2850, 'Cozinha + sala, profundidade': 4450 }
    expect(correctDimensions(project32, both).ok).toBe(true)
  })
})
