import { z } from 'zod'

/**
 * Formato do projeto salvo. Todas as medidas são em milímetros inteiros.
 * No plano, x cresce para a direita e y cresce para baixo, como numa imagem.
 */
const mm = z.number().int()
const positiveMm = mm.positive()
const id = z.string().min(1)
const point = z.tuple([mm, mm])

/** A linha a→b passa pelo meio da parede; a espessura se divide para os dois lados. */
const wall = z.object({
  id,
  a: point,
  b: point,
  thickness: positiveMm,
  /** Só para muretas e paredes baixas; sem isto, a parede vai até o teto. */
  height: positiveMm.optional(),
})

/** Limite entre dois cômodos sem parede, como a soleira entre cozinha e área de serviço. */
const divider = z.object({ id, a: point, b: point, thickness: positiveMm })

/** O que todo vão tem. `offset` é a distância do ponto `a` da parede até o início do vão. */
const openingBase = z.object({
  id,
  wall: id,
  offset: mm.nonnegative(),
  width: positiveMm,
  height: positiveMm,
  sill: mm.nonnegative(),
})

const opening = z.discriminatedUnion('type', [
  openingBase.extend({ type: z.literal('window') }),
  openingBase.extend({ type: z.literal('sliding-door') }),
  openingBase.extend({
    type: z.literal('door'),
    /** Ponta do vão em que fica a dobradiça, no sentido a→b da parede. */
    hinge: z.enum(['start', 'end']),
    /** Lado para onde a folha abre, de quem anda de `a` para `b`. */
    opensTo: z.enum(['left', 'right']),
    /** A porta de entrada começa fechada; as outras, abertas. */
    entrance: z.boolean().optional(),
  }),
])

/**
 * Móvel preso a uma parede: se a parede mudar de lugar, ele vai junto.
 * `offset` corre ao longo da parede a partir do ponto `a`; largura e profundidade são as do próprio móvel.
 */
const furniture = z.object({
  id,
  type: z.enum([
    'wardrobe', 'bed', 'nightstand', 'desk', 'chair', 'sofa', 'tv', 'tv-panel', 'dining-table', 'rug',
    'sink-cabinet', 'counter', 'wall-cabinet', 'stove', 'hood', 'fridge', 'washer', 'laundry-sink',
    'toilet', 'vanity', 'mirror', 'shower',
  ]),
  name: z.string().min(1),
  wall: id,
  /** Lado da parede, de quem anda de `a` para `b`. */
  side: z.enum(['left', 'right']),
  offset: mm,
  /** Espaço entre a parede e o móvel. */
  distance: mm.nonnegative().default(0),
  /** Altura em que o móvel começa; zero é no piso. */
  elevation: mm.nonnegative().default(0),
  /** Para onde a frente aponta: para longe da parede, para ela, ou para uma das pontas. */
  facing: z.enum(['away', 'wall', 'start', 'end']).default('away'),
  width: positiveMm,
  depth: positiveMm,
  height: positiveMm,
  /** Só no box de canto: o lado que também é de vidro, para quem o olha de frente. */
  glassSide: z.enum(['left', 'right']).optional(),
})

/** O cômodo guarda só um ponto interno; o contorno é calculado pelas paredes. */
const room = z.object({
  id,
  type: z.enum(['bedroom', 'office', 'living', 'kitchen', 'bathroom', 'laundry', 'balcony']),
  name: z.string().min(1),
  point,
})

/** Cota da planta: distância livre, de face a face, entre duas paredes ou divisas. */
const dimension = z.object({
  name: z.string().min(1),
  between: z.tuple([id, id]),
  /** Cômodo por onde a cota passa; serve para mostrar na planta o lugar que ela mede. */
  room: id.optional(),
  value: positiveMm,
  source: z.enum(['ai', 'user']),
  confirmed: z.boolean(),
})

export const projectSchema = z
  .object({
    version: z.literal(1),
    name: z.string().min(1),
    ceilingHeight: positiveMm,
    /** Vazio só enquanto a pessoa ainda não desenhou nada sobre a foto. */
    walls: z.array(wall),
    dividers: z.array(divider),
    openings: z.array(opening),
    rooms: z.array(room),
    dimensions: z.array(dimension),
    furniture: z.array(furniture).default([]),
  })
  .superRefine((project, ctx) => {
    const fail = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message })

    const walls = new Map<string, z.infer<typeof wall>>()
    project.walls.forEach((w, i) => {
      if (walls.has(w.id)) fail(['walls', i, 'id'], `Parede repetida: ${w.id}`)
      if (w.a[0] === w.b[0] && w.a[1] === w.b[1]) fail(['walls', i], `Parede sem comprimento: ${w.id}`)
      walls.set(w.id, w)
    })

    const ids = new Set(walls.keys())
    project.dividers.forEach((d, i) => {
      if (ids.has(d.id)) fail(['dividers', i, 'id'], `Divisa repetida: ${d.id}`)
      if (d.a[0] === d.b[0] && d.a[1] === d.b[1]) fail(['dividers', i], `Divisa sem comprimento: ${d.id}`)
      ids.add(d.id)
    })

    project.openings.forEach((o, i) => {
      const w = walls.get(o.wall)
      if (!w) return fail(['openings', i, 'wall'], `Parede inexistente: ${o.wall}`)
      const length = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])
      if (o.offset + o.width > length) fail(['openings', i], `O vão ${o.id} passa do fim da parede`)
      if (o.sill + o.height > (w.height ?? project.ceilingHeight)) {
        fail(['openings', i], `O vão ${o.id} passa do topo da parede`)
      }
      const overlaps = project.openings
        .slice(0, i)
        .some((p) => p.wall === o.wall && p.offset < o.offset + o.width && o.offset < p.offset + p.width)
      if (overlaps) fail(['openings', i], `O vão ${o.id} invade outro vão da mesma parede`)
    })

    const furnitureIds = new Set<string>()
    project.furniture.forEach((f, i) => {
      if (furnitureIds.has(f.id)) fail(['furniture', i, 'id'], `Móvel repetido: ${f.id}`)
      if (!walls.has(f.wall)) fail(['furniture', i, 'wall'], `Parede inexistente: ${f.wall}`)
      furnitureIds.add(f.id)
    })

    project.dimensions.forEach((d, i) => {
      for (const wallId of d.between) {
        if (!ids.has(wallId)) fail(['dimensions', i, 'between'], `Parede inexistente: ${wallId}`)
      }
      if (d.room && !project.rooms.some((r) => r.id === d.room)) {
        fail(['dimensions', i, 'room'], `Cômodo inexistente: ${d.room}`)
      }
    })
  })

export type Project = z.infer<typeof projectSchema>
export type Wall = Project['walls'][number]
export type Divider = Project['dividers'][number]
export type Opening = Project['openings'][number]
export type Door = Extract<Opening, { type: 'door' }>
export type SlidingDoor = Extract<Opening, { type: 'sliding-door' }>
export type Room = Project['rooms'][number]
export type Furniture = Project['furniture'][number]
export type Dimension = Project['dimensions'][number]
export type Point = [number, number]
