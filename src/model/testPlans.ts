import { blankReading } from '../reader/manual'
import { projectSchema, type Project, type Room } from './schema'

/** Plantas mínimas, usadas só pelos testes. */

export const blank = blankReading({ width: 100, height: 100 }).project

/** Um cômodo só, com uma porta na parede de baixo. Medidas livres, em mm. */
export function singleRoom(width: number, depth: number, type: Room['type'], doorAt = 100): Project {
  const [w, d] = [width + 150, depth + 150]
  return projectSchema.parse({
    ...blank,
    walls: [
      { id: 'cima', a: [0, 0], b: [w, 0], thickness: 150 }, { id: 'direita', a: [w, 0], b: [w, d], thickness: 150 },
      { id: 'baixo', a: [0, d], b: [w, d], thickness: 150 }, { id: 'esquerda', a: [0, 0], b: [0, d], thickness: 150 },
    ],
    openings: [{
      id: 'porta', type: 'door', wall: 'baixo', offset: doorAt, width: 800, height: 2100, sill: 0, hinge: 'start', opensTo: 'left', entrance: true,
    }],
    rooms: [{ id: 'comodo', type, name: 'Cômodo', point: [w / 2, d / 2] }],
  })
}
