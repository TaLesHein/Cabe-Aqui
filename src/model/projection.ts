import { solveLinear } from './linear'
import type { Point } from './schema'

/**
 * Leva pontos da planta, em mm, para a foto. Quatro pares de pontos bastam para descrever
 * a perspectiva de uma folha plana fotografada de lado (homografia).
 * Devolve null se três dos pontos estiverem alinhados.
 */
export function projection(from: Point[], to: Point[]): ((point: Point) => Point) | null {
  // Em mm os números são grandes demais para a conta ficar estável; em escala de metros, não.
  const scale = 1 / 1000
  const matrix: number[][] = []
  const values: number[] = []
  from.forEach(([px, py], i) => {
    const [x, y] = [px * scale, py * scale]
    const [u, v] = to[i]
    matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y])
    values.push(u, v)
  })
  const h = solveLinear(matrix, values)
  if (!h) return null
  return ([px, py]) => {
    const [x, y] = [px * scale, py * scale]
    const w = h[6] * x + h[7] * y + 1
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]
  }
}

/** Quatro cantos em volta de um retângulo, em ordem: sem isso, a foto dobraria sobre si mesma. */
export function isConvex(corners: Point[]): boolean {
  const turns = corners.map((p, i) => {
    const [q, r] = [corners[(i + 1) % corners.length], corners[(i + 2) % corners.length]]
    return Math.sign((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]))
  })
  return turns[0] !== 0 && turns.every((t) => t === turns[0])
}

/** O caminho de volta: de um ponto da foto, em fração da largura e da altura, para mm na planta. */
export function unprojection(plan: Point[], image: Point[]): ((point: Point) => Point) | null {
  const enlarge = ([u, v]: Point): Point => [u * 1000, v * 1000]
  const back = projection(image.map(enlarge), plan)
  return back && ((p) => back(enlarge(p)))
}
