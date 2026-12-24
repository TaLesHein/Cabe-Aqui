import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import weightsUrl from './leitor.onnx?url'
import { openModel } from './model'
import type { Pixels } from './pixels'
import type { Reading } from './reading'
import { trace } from './trace'

/** O que sai daqui: em que passo está, e no fim a leitura ou o motivo de não ter dado. */
export type Answer = { step: string } | { reading: Reading } | { failed: 'download' | 'plan' }

const answer = (message: Answer) => postMessage(message)

const download = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} em ${url}`)
  return response.arrayBuffer()
}

/** Roda fora da tela principal: ler leva alguns segundos num celular, e a página não pode travar. */
addEventListener('message', async ({ data: image }: MessageEvent<Pixels>) => {
  answer({ step: 'Baixando a IA' })
  const files = await Promise.all([download(weightsUrl), download(wasmUrl)]).catch(() => null)
  if (!files) return answer({ failed: 'download' })
  try {
    answer({ step: 'Procurando paredes, portas e janelas' })
    const model = await openModel(new Uint8Array(files[0]), files[1])
    const mask = await model(image)
    answer({ step: 'Montando a planta' })
    const reading = trace(mask)
    answer(reading ? { reading } : { failed: 'plan' })
  } catch {
    answer({ failed: 'plan' })
  }
})
