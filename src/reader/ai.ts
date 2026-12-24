import { fitted, type Pixels } from './pixels'
import { readingSchema, type PlanReader } from './reading'
import type { Answer } from './worker'

/** Erro da leitura com texto pronto para mostrar à pessoa. */
export class ReadError extends Error {}

const FAILURES = {
  download: 'Não consegui baixar a IA. Confira a internet e tente de novo, ou desenhe sobre a foto.',
  plan: 'Não achei uma planta nesta imagem. Tente uma foto mais reta e próxima, ou desenhe sobre esta.',
}

/** Reduz a foto pela metade várias vezes antes do tamanho final: de uma vez só, as linhas finas somem. */
async function shrink(blob: Blob): Promise<Pixels> {
  const bitmap = await createImageBitmap(blob)
  try {
    const { width, height } = fitted(bitmap.width, bitmap.height)
    let source: ImageBitmap | HTMLCanvasElement = bitmap
    let [w, h] = [bitmap.width, bitmap.height]
    for (;;) {
      const isLast = w <= width * 2
      ;[w, h] = isLast ? [width, height] : [Math.ceil(w / 2), Math.ceil(h / 2)]
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const context = canvas.getContext('2d', { willReadFrequently: isLast })!
      context.imageSmoothingQuality = 'high'
      context.drawImage(source, 0, 0, w, h)
      if (isLast) return { width, height, data: context.getImageData(0, 0, width, height).data }
      source = canvas
    }
  } finally {
    bitmap.close()
  }
}

/** Lê a planta com a IA, no próprio aparelho. */
export const aiReader: PlanReader = async (blob, { signal, onProgress }) => {
  onProgress('Preparando a foto')
  const image = await shrink(blob)
  signal.throwIfAborted()
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.addEventListener('error', () => reject(new ReadError(FAILURES.download)))
      worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
        if ('step' in data) onProgress(data.step)
        else if ('failed' in data) reject(new ReadError(FAILURES[data.failed]))
        else resolve(readingSchema.parse(data.reading))
      })
      worker.postMessage(image, [image.data.buffer])
    })
  } finally {
    // Encerrar devolve a memória da IA, que é bastante para um celular.
    worker.terminate()
  }
}
