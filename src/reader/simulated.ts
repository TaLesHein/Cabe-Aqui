import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { readingSchema, type PlanReader } from './reading'

const STEPS = ['Procurando as paredes', 'Lendo as cotas', 'Achando portas e janelas', 'Reconhecendo os cômodos']
const STEP_MS = 700

/** Plantas que a leitura simulada conhece, com quatro cantos marcados à mão sobre a imagem. */
export const SAMPLES = [
  {
    id: '32',
    name: 'Planta de 32,62 m²',
    data: apartamento32,
    anchors: [
      { plan: [660, -150], image: [0.186, 0.097] },
      { plan: [7200, -150], image: [0.905, 0.121] },
      { plan: [7200, 4790], image: [0.938, 0.864] },
      { plan: [-150, 4300], image: [0.049, 0.784] },
    ],
  },
  {
    id: '38',
    name: 'Planta de 38,95 m², com terraço',
    data: apartamento38,
    anchors: [
      { plan: [-150, -150], image: [0.216, 0.162] },
      { plan: [7200, 360], image: [0.811, 0.201] },
      { plan: [7200, 4800], image: [0.79, 0.648] },
      { plan: [-150, 5760], image: [0.264, 0.771] },
    ],
  },
] as const

export type SampleId = (typeof SAMPLES)[number]['id']

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason)
    }, { once: true })
  })

/** Finge ler a imagem: devolve uma planta conhecida, no mesmo formato e com a mesma espera da IA. */
export const simulatedReader =
  (id: SampleId, stepMs = STEP_MS): PlanReader =>
  async (_image, { signal, onProgress }) => {
    for (const step of STEPS) {
      onProgress(step)
      await wait(stepMs, signal)
    }
    const sample = SAMPLES.find((s) => s.id === id)!
    return readingSchema.parse({ project: sample.data, anchors: sample.anchors })
  }
