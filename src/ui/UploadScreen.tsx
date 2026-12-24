import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { Project } from '../model/schema'
import { aiReader, ReadError } from '../reader/ai'
import { ImageError, prepareImage, type PlanImage } from '../reader/image'
import type { Reading } from '../reader/reading'
import type { Work } from '../storage/work'
import { SavedWork } from './SavedWork'
import { TapePlan } from './TapePlan'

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
      onRead(image, await aiReader(image.blob, { signal: controller.signal, onProgress: setStep }))
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof ReadError ? e.message : 'Não consegui ler a planta. Tente outra foto ou desenhe sobre esta.')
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
      <div className="intro">
        <header>
          <h1>Cabe aqui?</h1>
          <p>Envie a planta do seu apartamento e veja em 3D, com móveis em tamanho real, o que cabe nele.</p>
        </header>

        {saved && !image && <SavedWork work={saved} onResume={() => onResume(saved)} onDelete={() => onDelete(saved)} />}
        {damaged && <p className="notice tight">Havia um projeto guardado aqui, mas ele não abre mais. Será preciso começar de novo.</p>}
      </div>

      <div className="send-plan">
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
            <TapePlan />
            <strong className="btn primary">Escolher a imagem da planta</strong>
            <span className="mouse">ou arraste o arquivo até aqui</span>
            <span className="touch">da galeria ou da câmera</span>
            <small>JPG, PNG ou WebP. Quanto mais reta e nítida, melhor.</small>
          </button>
        )}

        {error && <p className="notice blocks" role="alert">{error}</p>}

        {image && !step && (
          <>
            {saved && <p className="notice tight">Quando você ler ou desenhar, esta planta toma o lugar do projeto guardado.</p>}
            <button className="btn primary" onClick={read}>Ler a planta</button>
            <p className="hint">
              A IA acha paredes, portas e janelas, e você confere depois. Ela roda no seu aparelho: a foto não é enviada.
              São uns 17 MB para baixar.
            </p>
            <div className="choices">
              <button className="btn" onClick={() => input.current?.click()}>Trocar imagem</button>
              <button className="btn" onClick={() => onDraw(image)}>Desenhar sobre a foto</button>
            </div>
          </>
        )}

        {step && (
          <div className="progress">
            <p role="status">{step}…</p>
            <button className="btn" onClick={() => reading.current?.abort()}>Cancelar</button>
          </div>
        )}

      </div>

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
