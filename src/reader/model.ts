import * as ort from 'onnxruntime-web/wasm'
import type { Mask } from './mask'
import { SIDE, type Pixels } from './pixels'

/** Cor mais comum na beira da foto: preenche as sobras do quadrado sem criar uma borda que pareça parede. */
function edgeColor({ width, height, data }: Pixels): number[] {
  const edge: number[] = []
  for (let x = 0; x < width; x++) edge.push(x, (height - 1) * width + x)
  for (let y = 0; y < height; y++) edge.push(y * width, y * width + width - 1)
  return [0, 1, 2].map((c) => edge.map((i) => data[i * 4 + c]).sort((a, b) => a - b)[edge.length >> 1])
}

export type Model = (image: Pixels) => Promise<Mask>
/** `close` devolve a memória da IA; depois dele, ela não lê mais. */
export type OpenModel = Model & { close: () => Promise<void> }

/** Abre uma das IAs treinadas em `ia/`; `side` é o lado da imagem que ela espera. Ela roda no próprio aparelho: a foto não vai para lugar nenhum. */
export async function openModel(weights: Uint8Array, wasm: ArrayBuffer, side = SIDE): Promise<OpenModel> {
  ort.env.wasm.wasmBinary = wasm
  // Mais de um núcleo exige cabeçalhos que o GitHub Pages não envia.
  ort.env.wasm.numThreads = 1
  const session = await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] })
  const read: Model = async (image) => {
    const { width, height } = image
    const [left, top] = [(side - width) >> 1, (side - height) >> 1]
    const [r, g, b] = edgeColor(image)
    const square = new Uint8Array(side * side * 4)
    for (let i = 0; i < square.length; i += 4) square.set([r, g, b, 255], i)
    for (let y = 0; y < height; y++) {
      square.set(image.data.subarray(y * width * 4, (y + 1) * width * 4), ((y + top) * side + left) * 4)
    }
    const { mapa } = await session.run({ imagem: new ort.Tensor('uint8', square, [1, side, side, 4]) })
    const painted = mapa.data as Uint8Array
    const data = new Uint8Array(width * height)
    for (let y = 0; y < height; y++) {
      const from = (y + top) * side + left
      data.set(painted.subarray(from, from + width), y * width)
    }
    return { width, height, data }
  }
  return Object.assign(read, { close: () => session.release() })
}
