import type { Point } from '../model/schema'
import type { PlanImage } from './image'
import type { Reading } from './reading'

/** Tamanho provisório do cômodo de referência, até a pessoa digitar o verdadeiro. */
export const REFERENCE_SIZE = 3000

/** Os quatro cantos do cômodo de referência na planta, no sentido horário a partir do de cima à esquerda. */
export const referenceCorners = (width: number, depth: number): Point[] => [[0, 0], [width, 0], [width, depth], [0, depth]]

/** Planta ainda vazia sobre a foto, para a pessoa desenhar por cima. Tem o mesmo formato de uma leitura. */
export function blankReading({ width, height }: Pick<PlanImage, 'width' | 'height'>): Reading {
  // Começa como um quadrado no meio da foto.
  const side = Math.min(width, height) * 0.35
  const [u, v] = [side / width / 2, side / height / 2]
  const image: Point[] = [[0.5 - u, 0.5 - v], [0.5 + u, 0.5 - v], [0.5 + u, 0.5 + v], [0.5 - u, 0.5 + v]]
  return {
    project: {
      version: 1, name: 'Meu apartamento', ceilingHeight: 2600,
      walls: [], dividers: [], openings: [], rooms: [], dimensions: [], furniture: [],
    },
    anchors: referenceCorners(REFERENCE_SIZE, REFERENCE_SIZE).map((plan, i) => ({ plan, image: image[i] })),
  }
}
