/** Lado maior, em pixels, que ainda deixa as cotas da planta legíveis sem pesar no celular. */
const MAX_SIDE = 2000
const MAX_BYTES = 25 * 1024 * 1024
const MIN_SIDE = 400

export type PlanImage = { blob: Blob; url: string; width: number; height: number }

/** Erro com texto pronto para mostrar à pessoa. */
export class ImageError extends Error {}

/**
 * Abre, endireita e reduz a imagem no próprio aparelho. Redesenhar também descarta os dados
 * escondidos da foto, como o local em que foi tirada.
 */
export async function prepareImage(file: File): Promise<PlanImage> {
  if (file.type === 'application/pdf') {
    throw new ImageError('Ainda não leio PDF. Tire uma foto ou faça uma captura de tela da planta.')
  }
  if (file.size > MAX_BYTES) throw new ImageError('A imagem passa de 25 MB. Escolha uma menor.')

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new ImageError('Não consegui abrir este arquivo. Use uma imagem JPG, PNG ou WebP.')
  }
  try {
    const longest = Math.max(bitmap.width, bitmap.height)
    if (longest < MIN_SIDE) throw new ImageError('A imagem é pequena demais para ler as cotas.')
    const scale = Math.min(1, MAX_SIDE / longest)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const context = canvas.getContext('2d')!
    // PNG transparente viraria preto em JPEG.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!blob) throw new ImageError('Não consegui preparar a imagem. Tente outra foto.')
    return { blob, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height }
  } finally {
    bitmap.close()
  }
}
