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

/** Porta ou janela. `offset` é a distância do ponto `a` da parede até o início do vão. */
const opening = z.object({
  id,
  type: z.enum(['door', 'window']),
  wall: id,
  offset: mm.nonnegative(),
  width: positiveMm,
  height: positiveMm,
  sill: mm.nonnegative(),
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
  value: positiveMm,
  source: z.enum(['ai', 'user']),
  confirmed: z.boolean(),
})

export const projectSchema = z
  .object({
    version: z.literal(1),
    name: z.string().min(1),
    ceilingHeight: positiveMm,
    walls: z.array(wall).min(1),
    dividers: z.array(divider),
    openings: z.array(opening),
    rooms: z.array(room),
    dimensions: z.array(dimension),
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
    })

    project.dimensions.forEach((d, i) => {
      for (const wallId of d.between) {
        if (!ids.has(wallId)) fail(['dimensions', i, 'between'], `Parede inexistente: ${wallId}`)
      }
    })
  })

export type Project = z.infer<typeof projectSchema>
export type Wall = Project['walls'][number]
export type Divider = Project['dividers'][number]
export type Room = Project['rooms'][number]
export type Dimension = Project['dimensions'][number]
export type Point = [number, number]
