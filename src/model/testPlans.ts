import { blankReading } from '../reader/manual'
import { addOpening, addRoom, addWall, drawOpening, type Edit } from './editing'
import { projectSchema, type Point, type Project, type Room } from './schema'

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

const ok = (edit: Edit) => {
  if (!edit.ok) throw new Error(edit.message)
  return edit.project
}

/** A planta do vídeo de teste, refeita com as mesmas ferramentas da tela. */
export function videoPlan(): Project {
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

/** A planta de 38,95 m² desenhada à mão sobre a foto torta, com os pontos dos cômodos onde o dedo tocou. */
export function drawnPlan(): Project {
  const wall = (n: number, a: Point, b: Point) => ({ id: `parede-${n}`, a, b, thickness: 150 })
  const door = { type: 'door', height: 2100, sill: 0 } as const
  const window = { type: 'window', height: 1200, sill: 1000 } as const
  return projectSchema.parse({
    ...blank,
    walls: [
      wall(1, [-90, -75], [-90, 5760]), wall(2, [-90, -75], [4580, -75]), wall(3, [4580, -75], [4580, 5760]),
      wall(4, [-90, 5760], [4580, 5760]), wall(5, [4580, 350], [7365, 350]), wall(6, [7365, 350], [7365, 4870]),
      wall(7, [4580, 4705], [7365, 4705]), wall(8, [-90, 4705], [4580, 4705]), wall(9, [-90, 1870], [2070, 1870]),
      wall(10, [2070, 1870], [2070, 4705]), wall(11, [4580, 1675], [7365, 1675]),
    ],
    openings: [
      { ...door, id: 'porta-1', wall: 'parede-2', offset: 3670, width: 865, hinge: 'end', opensTo: 'right', entrance: true },
      { ...door, id: 'porta-2', wall: 'parede-3', offset: 990, width: 680, hinge: 'end', opensTo: 'left' },
      { ...door, id: 'porta-3', wall: 'parede-3', offset: 1945, width: 780, hinge: 'start', opensTo: 'left' },
      { ...door, id: 'porta-4', wall: 'parede-10', offset: 645, width: 755, hinge: 'start', opensTo: 'right' },
      { id: 'porta-5', type: 'sliding-door', wall: 'parede-8', offset: 2740, width: 1400, height: 2100, sill: 0 },
      { ...window, id: 'janela-1', wall: 'parede-8', offset: 560, width: 1210 },
      { ...window, id: 'janela-2', wall: 'parede-7', offset: 710, width: 1305 },
    ],
    rooms: [
      { id: 'comodo-1', type: 'bedroom', name: 'Quarto', point: [695, 3445] }, { id: 'comodo-2', type: 'bedroom', name: 'Quarto 2', point: [6035, 3610] },
      { id: 'comodo-3', type: 'bathroom', name: 'Banheiro', point: [5695, 1300] }, { id: 'comodo-4', type: 'balcony', name: 'Terraço', point: [2285, 5225] },
      { id: 'sala', type: 'living', name: 'Sala', point: [3120, 3650] }, { id: 'cozinha', type: 'kitchen', name: 'Cozinha', point: [2460, 985] },
      { id: 'as', type: 'laundry', name: 'Área de serviço', point: [325, 1170] },
    ],
  })
}

/** A de 32,62 m², também desenhada sobre a foto, com os shafts. */
export function drawnSmallPlan(): Project {
  const wall = (n: number, a: Point, b: Point) => ({ id: `parede-${n}`, a, b, thickness: 150 })
  const door = { type: 'door', height: 2100, sill: 0 } as const
  const window = { type: 'window', height: 1200, sill: 1000 } as const
  return projectSchema.parse({
    ...blank,
    walls: [
      wall(1, [-20, 505], [-20, 4240]), wall(2, [-20, 505], [855, 505]), wall(3, [855, 505], [855, -135]),
      wall(4, [855, -135], [6910, -135]), wall(5, [6910, -135], [6910, 4780]), wall(6, [-20, 4240], [4585, 4240]),
      wall(7, [4585, 1600], [4585, 4780]), wall(8, [4585, 4780], [7100, 4780]), wall(9, [4585, 1600], [6910, 1600]),
      wall(10, [5105, -135], [5105, 1600]), wall(11, [-20, 1390], [2115, 1390]), wall(12, [2115, 1390], [2115, 4240]),
      wall(13, [260, 505], [260, 1390]),
    ],
    openings: [
      { ...door, id: 'porta-1', wall: 'parede-4', offset: 3300, width: 810, hinge: 'end', opensTo: 'right', entrance: true },
      { ...door, id: 'porta-2', wall: 'parede-10', offset: 920, width: 635, hinge: 'end', opensTo: 'left' },
      { ...door, id: 'porta-3', wall: 'parede-7', offset: 120, width: 775, hinge: 'start', opensTo: 'left' },
      { ...door, id: 'porta-4', wall: 'parede-12', offset: 775, width: 805, hinge: 'start', opensTo: 'right' },
      { ...window, id: 'janela-1', wall: 'parede-6', offset: 460, width: 1245 },
      { ...window, id: 'janela-2', wall: 'parede-6', offset: 2705, width: 1390 },
      { ...window, id: 'janela-3', wall: 'parede-8', offset: 685, width: 1185 },
    ],
    rooms: [
      { id: 'comodo-1', type: 'bedroom', name: 'Quarto', point: [5780, 3030] }, { id: 'comodo-2', type: 'bedroom', name: 'Quarto 2', point: [1045, 2765] },
      { id: 'comodo-3', type: 'bathroom', name: 'Banheiro', point: [5905, 950] }, { id: 'sala', type: 'living', name: 'Sala', point: [3305, 3035] },
      { id: 'cozinha', type: 'kitchen', name: 'Cozinha', point: [2950, 685] }, { id: 'as', type: 'laundry', name: 'Área de serviço', point: [990, 980] },
    ],
  })
}
