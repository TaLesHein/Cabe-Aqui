import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { FURNITURE_SIDE, readFurniture } from './furnish'
import weightsUrl from './leitor.onnx?url'
import { openModel } from './model'
import furnitureUrl from './moveis.onnx?url'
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
  const files = await Promise.all([download(weightsUrl), download(wasmUrl), download(furnitureUrl)]).catch(() => null)
  if (!files) return answer({ failed: 'download' })
  try {
    answer({ step: 'Procurando paredes, portas e janelas' })
    const model = await openModel(new Uint8Array(files[0]), files[1])
    const mask = await model(image)
    // Uma IA por vez na memória: um celular simples pode não aguentar as duas.
    await model.close()
    answer({ step: 'Montando a planta' })
    const reading = trace(mask)
    if (!reading) return answer({ failed: 'plan' })
    answer({ step: 'Procurando os móveis' })
    // Sem os móveis a leitura ainda serve: o site arruma os cômodos sozinho.
    const furnished = await openModel(new Uint8Array(files[2]), files[1], FURNITURE_SIDE)
      .then((furniture) => readFurniture(furniture, image, reading))
      .catch(() => reading)
    answer({ reading: furnished })
  } catch {
    answer({ failed: 'plan' })
  }
})
