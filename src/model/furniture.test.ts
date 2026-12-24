import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { furnitureFootprint, furnitureProblems } from './furniture'
import { projectSchema, type Furniture, type Project } from './schema'

const change = (project: Project, id: string, values: Partial<Furniture>): Project => ({
  ...project,
  furniture: project.furniture.map((f) => (f.id === id ? { ...f, ...values } : f)),
})

describe.each([
  ['32,62 m²', apartamento32],
  ['38,95 m²', apartamento38],
])('móveis do apartamento %s', (_, data) => {
  const project = projectSchema.parse(data)

  it('cabem todos, sem atrapalhar portas, janelas ou outros móveis', () => {
    expect(furnitureProblems(project)).toEqual([])
  })

  it.each(project.furniture.map((f) => [f.name, f] as const))('%s ocupa no chão o seu tamanho real', (_, item) => {
    const [a, b, c] = furnitureFootprint(item, project.walls.find((w) => w.id === item.wall)!)
    const sides = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])].sort((p, q) => p - q)
    const real = [item.width, item.depth].sort((p, q) => p - q)
    sides.forEach((side, i) => expect(side).toBeCloseTo(real[i]))
  })

  it.each([
    ['guarda-roupa maior que o quarto', 'guarda-roupa-2', { width: 2100 }, 'invade uma parede'],
    ['guarda-roupa na frente da porta', 'guarda-roupa-1', { offset: 75 }, 'impede a porta porta-dorm01 de abrir'],
    ['cama queen no lugar da de casal', 'cama-casal', { width: 1580 }, 'ocupam o mesmo lugar'],
    ['móvel mais alto que a parede', 'guarda-roupa-1', { height: 2700 }, 'passa do teto'],
    ['cabeceira na frente da janela', 'cama-solteiro', { height: 1200 }, 'cobre a janela-dorm02'],
  ])('avisa sobre %s', (_, id, values, message) => {
    expect(furnitureProblems(change(project, id, values)).join('\n')).toContain(message)
  })
})
