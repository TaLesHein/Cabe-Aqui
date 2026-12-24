/** Lado, em pontos, da imagem quadrada com que a IA foi treinada. */
export const SIDE = 512

/** Imagem em RGBA, como o canvas a entrega. */
export type Pixels = { width: number; height: number; data: Uint8ClampedArray }

/** Tamanho em que a imagem cabe no quadrado da IA, sem mudar a proporção. */
export function fitted(width: number, height: number): { width: number; height: number } {
  const scale = SIDE / Math.max(width, height)
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}
