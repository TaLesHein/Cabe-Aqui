import { expect, it } from 'vitest'
import { projection } from '../model/projection'
import { SAMPLES, simulatedReader } from './simulated'

const image = new Blob()

it.each(SAMPLES.map((s) => [s.name, s.id] as const))('%s: devolve uma leitura válida e desenhável', async (_, id) => {
  const steps: string[] = []
  const reading = await simulatedReader(id, 0)(image, {
    signal: new AbortController().signal,
    onProgress: (step) => steps.push(step),
  })
  expect(steps).toHaveLength(4)
  const toImage = projection(reading.anchors.map((a) => a.plan), reading.anchors.map((a) => a.image))!
  for (const room of reading.project.rooms) {
    for (const v of toImage(room.point)) {
      expect(v).toBeGreaterThan(0)
      expect(v).toBeLessThan(1)
    }
  }
})

it('para na hora quando a pessoa cancela', async () => {
  const controller = new AbortController()
  const reading = simulatedReader('32', 10_000)(image, { signal: controller.signal, onProgress: () => {} })
  controller.abort()
  await expect(reading).rejects.toThrow()
})
