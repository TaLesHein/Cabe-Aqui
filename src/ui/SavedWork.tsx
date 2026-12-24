import { useState } from 'react'
import type { Work } from '../storage/work'

const when = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

type Props = { work: Work; onResume: () => void; onDelete: () => void }

/** O projeto guardado neste navegador, na primeira tela. */
export function SavedWork({ work, onResume, onDelete }: Props) {
  const [asking, setAsking] = useState(false)
  const { image, reading } = work.draft
  return (
    <section className="saved" aria-label="Projeto guardado">
      <img src={image.url} width={image.width} height={image.height} alt="Planta do projeto guardado" />
      <div>
        <strong>{reading.project.name}</strong>
        <small>{work.view ? '3D pronto' : 'Desenho em andamento'} · {when.format(work.savedAt)}</small>
        <small>Guardado só neste navegador.</small>
      </div>
      {asking ? (
        <div className="choices" role="group" aria-label="Apagar o projeto?">
          <button className="btn danger" onClick={onDelete}>Apagar de vez</button>
          <button className="btn" onClick={() => setAsking(false)}>Manter</button>
        </div>
      ) : (
        <div className="choices">
          <button className="btn primary" onClick={onResume}>Continuar de onde parei</button>
          <button className="btn" onClick={() => setAsking(true)}>Apagar</button>
        </div>
      )}
    </section>
  )
}
