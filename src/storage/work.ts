import { z } from 'zod'
import { MAX_FLOOR } from '../model/building'
import { projectSchema } from '../model/schema'
import { readingSchema } from '../reader/reading'
import type { Draft } from '../ui/CheckScreen'

const fraction = z.number().min(0).max(1)
const point = z.tuple([fraction, fraction])
const length = z.number().positive().nullable()

/** O projeto como fica guardado. Os passos de desfazer não vão: são muitos e só servem durante o desenho. */
const workSchema = z.object({
  version: z.literal(1),
  savedAt: z.number(),
  image: z.object({ blob: z.instanceof(Blob), width: z.number().positive(), height: z.number().positive() }),
  reading: readingSchema,
  reference: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('line'), line: z.tuple([point, point]).nullable(), length, fitted: z.boolean().optional() }),
      z.object({ kind: z.literal('corners'), width: length, depth: length }),
    ])
    .nullable(),
  typed: z.record(z.string(), z.string()),
  checked: z.array(z.string()),
  /** Quando a pessoa está no 3D: a planta que o gerou e a arrumação escolhida em cada cômodo e o andar. */
  view: z.object({
    project: projectSchema,
    choices: z.record(z.string(), z.number().int().nonnegative()),
    /** Projeto guardado antes de o andar existir abre no térreo. */
    floor: z.number().int().min(0).max(MAX_FLOOR).default(0),
  }).nullable(),
})

type Stored = z.infer<typeof workSchema>
export type WorkView = NonNullable<Stored['view']>
/** O projeto em que a pessoa está trabalhando: o desenho e, se já gerou, o 3D. */
export type Work = { savedAt: number; draft: Draft; view: WorkView | null }

/** Abrir a foto e não riscar nada ainda não é um projeto, e não pode tomar o lugar do que está guardado. */
export const hasWork = ({ reading, reference }: Draft) =>
  !reference || reference.kind === 'corners' || reference.line !== null || reading.project.walls.length > 0

export function pack({ savedAt, draft, view }: Work): Stored {
  const { image, reading, reference, typed, checked } = draft
  const { blob, width, height } = image
  return { version: 1, savedAt, image: { blob, width, height }, reading, reference, typed, checked, view }
}

/** Confere tudo antes de abrir: o que está no navegador pode ser de uma versão antiga do site ou ter estragado. */
export function unpack(stored: unknown): Work {
  const { savedAt, image, view, reading, reference, typed, checked } = workSchema.parse(stored)
  const url = URL.createObjectURL(image.blob)
  return { savedAt, view, draft: { image: { ...image, url }, reading, reference, typed, checked, past: [], future: [] } }
}
