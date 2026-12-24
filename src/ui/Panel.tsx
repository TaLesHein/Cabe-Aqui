import { useMemo, useState } from 'react'
import { furnitureProblems } from '../model/furniture'
import { measureDimension } from '../model/geometry'
import type { Project } from '../model/schema'
import { useViewer, type Settings } from '../store'
import { formatMeters, formatNumber } from './format'

const TOGGLES: { key: keyof Settings; label: string }[] = [
  { key: 'furniture', label: 'Mostrar móveis' },
  { key: 'night', label: 'Modo noturno' },
  { key: 'ceiling', label: 'Mostrar teto' },
  { key: 'dimensions', label: 'Mostrar nomes e medidas' },
  { key: 'shadows', label: 'Sombras suaves' },
]

type Props = {
  /** Apartamentos de exemplo para alternar; vazio quando a planta é da pessoa. */
  examples: Project[]
  project: Project
  onSelect: (project: Project) => void
  /** Volta à conferência da planta; só existe para a planta que a pessoa enviou. */
  onCheck?: () => void
  onUpload: () => void
}

export function Panel({ examples, project, onSelect, onCheck, onUpload }: Props) {
  const [open, setOpen] = useState(innerWidth >= 700)
  const viewer = useViewer()
  const problems = useMemo(() => furnitureProblems(project), [project])

  const moveCamera = (go: () => void) => {
    go()
    if (innerWidth < 700) setOpen(false)
  }

  return (
    <>
      <button className="panel-button" aria-expanded={open} aria-controls="panel" onClick={() => setOpen(!open)}>
        ☰ Painel
      </button>
      <aside id="panel" className={open ? 'panel' : 'panel closed'} inert={!open}>
        <h1>{project.name}</h1>

        <h2>Apartamento</h2>
        <div className="choices">
          {examples.map((p) => (
            <button className="btn" key={p.name} aria-pressed={p === project} onClick={() => onSelect(p)}>
              {p.name.replace('Apartamento ', '')}
            </button>
          ))}
          {onCheck && <button className="btn" onClick={onCheck}>Corrigir a planta</button>}
          {onCheck && <button className="btn" onClick={onUpload}>Outra planta</button>}
        </div>
        {!onCheck && <button className="btn primary send" onClick={onUpload}>Enviar a minha planta</button>}

        <h2>Câmera</h2>
        <div className="choices">
          <button className="btn" aria-pressed={viewer.mode === 'orbit'} onClick={() => moveCamera(viewer.goToOverview)}>
            Visão geral
          </button>
          <button
            className="btn"
            aria-pressed={viewer.mode === 'walk'}
            onClick={() => moveCamera(() => viewer.walkTo(null))}
          >
            Caminhar
          </button>
        </div>
        <div className="rooms">
          {project.rooms.map((room) => (
            <button className="btn" key={room.id} onClick={() => moveCamera(() => viewer.walkTo(room.id))}>
              {room.name}
            </button>
          ))}
        </div>

        <h2>Ambiente</h2>
        {TOGGLES.map(({ key, label }) => (
          <label className="toggle" key={key}>
            <span>{label}</span>
            <input
              type="checkbox"
              checked={viewer[key]}
              onChange={(e) => viewer.set({ [key]: e.target.checked })}
            />
          </label>
        ))}

        <h2>O que não cabe</h2>
        {project.furniture.length === 0 && <p className="notice tight">Esta planta ainda está sem móveis.</p>}
        {project.furniture.length > 0 && !problems.some((p) => p.level === 'blocks') && (
          <p className="notice ok">Todos os móveis cabem e nenhum impede porta ou janela.</p>
        )}
        {problems.map((p) => (
          <p className={`notice ${p.level}`} key={p.message}>
            <strong>{p.level === 'blocks' ? 'Não cabe' : 'Apertado'}</strong> {p.message}
          </p>
        ))}

        <h2>Medidas livres</h2>
        <table className="legend">
          <thead>
            <tr>
              <th>Cota</th>
              <th>Planta</th>
              <th>Modelo</th>
            </tr>
          </thead>
          <tbody>
            {project.dimensions.map((d) => {
              const measured = measureDimension(project, d)
              return (
                <tr key={d.name}>
                  <td>{d.name}</td>
                  <td>{formatMeters(d.value)}</td>
                  <td>{measured === null ? '–' : formatMeters(measured)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <h2>Móveis</h2>
        <table className="legend">
          <thead>
            <tr>
              <th>Peça</th>
              <th>L × P × A (m)</th>
            </tr>
          </thead>
          <tbody>
            {project.furniture
              .filter((f) => f.type !== 'chair' && f.type !== 'rug')
              .map((f) => (
                <tr key={f.id}>
                  <td>{f.name}</td>
                  <td>{[f.width, f.depth, f.height].map(formatNumber).join(' × ')}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </aside>
    </>
  )
}
