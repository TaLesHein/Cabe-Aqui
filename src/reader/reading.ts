import { z } from 'zod'
import { projectSchema } from '../model/schema'

const fraction = z.number().min(-0.5).max(1.5)

/**
 * O que a leitura de uma planta devolve. `anchors` liga quatro pontos da planta, em mm, aos
 * lugares deles na imagem, em fração da largura e da altura: é o que permite desenhar por cima.
 */
export const readingSchema = z.object({
  project: projectSchema,
  anchors: z
    .array(z.object({ plan: z.tuple([z.number(), z.number()]), image: z.tuple([fraction, fraction]) }))
    .length(4),
})

export type Reading = z.infer<typeof readingSchema>

export type ReadOptions = { signal: AbortSignal; onProgress: (step: string) => void }

/** Contrato da leitura. A simulada e a feita por IA são trocáveis: as telas só conhecem isto. */
export type PlanReader = (image: Blob, options: ReadOptions) => Promise<Reading>
