import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { Project } from '../model/schema'
import { ImageError, prepareImage, type PlanImage } from '../reader/image'
import type { Reading } from '../reader/reading'
import { SAMPLES, simulatedReader, type SampleId } from '../reader/simulated'
import type { Work } from '../storage/work'
import { SavedWork } from './SavedWork'

type Props = {
  examples: Project[]
  /** Projeto guardado neste navegador, se houver; `damaged` quando há um que não abre mais. */
  saved: Work | null
  damaged: boolean
  onResume: (work: Work) => void
  onDelete: (work: Work) => void
  onRead: (image: PlanImage, reading: Reading) => void
  /** Segue sem leitura, para a pessoa desenhar a planta sobre a foto. */
  onDraw: (image: PlanImage) => void
  onExample: (project: Project) => void
}

/** Primeira tela: a pessoa envia a imagem da planta e acompanha a leitura. */
export function UploadScreen({ examples, saved, damaged, onResume, onDelete, onRead, onDraw, onExample }: Props) {
  const [image, setImage] = useState<PlanImage | null>(null)
  const [sample, setSample] = useState<SampleId>(SAMPLES[0].id)
  const [step, setStep] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const reading = useRef<AbortController | null>(null)

  useEffect(() => () => reading.current?.abort(), [])

  const choose = async (file: File | undefined) => {
    if (!file || step) return
    setError(null)
    try {
      const next = await prepareImage(file)
      if (image) URL.revokeObjectURL(image.url)
      setImage(next)
    } catch (e) {
      setError(e instanceof ImageError ? e.message : 'Não consegui abrir a imagem. Tente outra.')
    }
  }

  const read = async () => {
    if (!image) return
    const controller = new AbortController()
    reading.current = controller
    setError(null)
    try {
      onRead(image, await simulatedReader(sample)(image.blob, { signal: controller.signal, onProgress: setStep }))
    } catch {
      if (!controller.signal.aborted) setError('Não consegui ler a planta. Tente outra foto ou desenhe sobre esta.')
      setStep(null)
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    void choose(e.dataTransfer.files[0])
  }

  return (
    <main className="screen upload">
      <header>
        <h1>Cabe Aqui</h1>
        <p>Envie a planta do seu apartamento e veja em 3D, com móveis em tamanho real, o que cabe nele.</p>
      </header>

      {saved && !image && <SavedWork work={saved} onResume={() => onResume(saved)} onDelete={() => onDelete(saved)} />}
      {damaged && <p className="notice tight">Havia um projeto guardado aqui, mas ele não abre mais. Será preciso começar de novo.</p>}

      <input
        ref={input}
        className="hidden-input"
        type="file"
        accept="image/*"
        aria-label="Imagem da planta"
        tabIndex={-1}
        onChange={(e) => {
          void choose(e.target.files?.[0])
          // Permite escolher o mesmo arquivo de novo.
          e.target.value = ''
        }}
      />

      {image ? (
        <figure className={step ? 'preview reading' : 'preview'}>
          <img src={image.url} width={image.width} height={image.height} alt="Planta enviada" />
        </figure>
      ) : (
        <button
          className={dragging ? 'drop over' : 'drop'}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <strong>Escolher a imagem da planta</strong>
          <span className="mouse">ou arraste o arquivo até aqui</span>
          <span className="touch">da galeria ou da câmera</span>
          <small>JPG, PNG ou WebP. Quanto mais reta e nítida, melhor.</small>
        </button>
      )}

      {error && <p className="notice blocks" role="alert">{error}</p>}

      {image && !step && (
        <>
          {saved && <p className="notice tight">Quando você começar a desenhar, esta planta toma o lugar do projeto guardado.</p>}
          <div className="choices">
            <button className="btn" onClick={() => input.current?.click()}>Trocar imagem</button>
            <button className="btn primary" onClick={() => onDraw(image)}>Desenhar sobre a foto</button>
          </div>
          {/* Não lê a foto de verdade: no site publicado, enganaria quem visita. */}
          {import.meta.env.DEV && (
            <fieldset className="samples">
              <legend>Leitura simulada, só para as duas plantas de teste</legend>
              {SAMPLES.map((s) => (
                <label key={s.id}>
                  <input type="radio" name="sample" checked={sample === s.id} onChange={() => setSample(s.id)} />
                  {s.name}
                </label>
              ))}
              <button className="btn" onClick={read}>Ler a planta</button>
            </fieldset>
          )}
        </>
      )}

      {step && (
        <div className="progress">
          <p role="status">{step}…</p>
          <button className="btn" onClick={() => reading.current?.abort()}>Cancelar</button>
        </div>
      )}

      {!step && (
        <section className="examples">
          <h2>Ou veja um exemplo pronto</h2>
          <div className="choices">
            {examples.map((p) => (
              <button className="btn" key={p.name} onClick={() => onExample(p)}>
                {p.name.replace('Apartamento ', '')}
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  )
}
