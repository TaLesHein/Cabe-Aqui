import { useMemo, useState } from 'react'
import { heightAboveStreet, MAX_FLOOR } from '../model/building'
import { furnitureProblems } from '../model/furniture'
import { measureDimension } from '../model/geometry'
import type { Project } from '../model/schema'
import { useViewer, type Settings } from '../store'
import { formatMeters, formatNumber } from './format'
import { Icon } from './Icon'

const TOGGLES: { key: keyof Settings; label: string }[] = [
  { key: 'surroundings', label: 'Mostrar o entorno' },
  { key: 'furniture', label: 'Mostrar móveis' },
  { key: 'passThrough', label: 'Atravessar os móveis ao caminhar' },
  { key: 'night', label: 'Modo noturno' },
  { key: 'ceiling', label: 'Mostrar teto' },
  { key: 'dimensions', label: 'Mostrar nomes e medidas' },
  { key: 'shadows', label: 'Sombras suaves' },
]

type Props = {
  /** Apartamentos de exemplo para alternar; sem eles quando a planta é da pessoa. */
  examples?: Project[]
  project: Project
  /** Peças que não couberam em nenhum lugar do cômodo delas. */
  leftOut: string[]
  /** Cômodos mobiliados pelo site: qual arrumação está à mostra e quantas há. */
  layouts: { room: string; chosen: number; count: number }[]
  onLayout: (room: string, chosen: number) => void
  onSelect?: (project: Project) => void
  /** Volta à conferência da planta; só existe para a planta que a pessoa enviou. */
  onCheck?: () => void
  /** Sem este e sem `onDownload`, o painel é o do arquivo baixado, que só mostra o apartamento. */
  onUpload?: () => void
  onDownload?: () => Promise<void>
}

export function Panel({ examples = [], project, leftOut, layouts, onLayout, onSelect, onCheck, onUpload, onDownload }: Props) {
  const [open, setOpen] = useState(innerWidth >= 700)
  const viewer = useViewer()
  const problems = useMemo(() => furnitureProblems(project), [project])

  // Cozinha, banheiro e área de serviço ainda não têm arrumação automática.
  const bare = onCheck ? project.rooms.filter((r) => ['kitchen', 'bathroom', 'laundry'].includes(r.type) &&
    !layouts.some((l) => l.room === r.id)) : []
  const variable = layouts.filter((l) => l.count > 1)

  const moveCamera = (go: () => void) => {
    go()
    if (innerWidth < 700) setOpen(false)
  }

  return (
    <>
      <button className="panel-button" aria-expanded={open} aria-controls="panel" onClick={() => setOpen(!open)}>
        <Icon name={open ? 'close' : 'panel'} /> Painel
      </button>
      <aside id="panel" className={open ? 'panel' : 'panel closed'} inert={!open}>
        <h1>{project.name}</h1>

        <div className="choices">
          {examples.map((p) => (
            <button className="btn" key={p.name} aria-pressed={p === project} onClick={() => onSelect?.(p)}>
              {p.name.replace('Apartamento ', '')}
            </button>
          ))}
          {onCheck && <button className="btn" onClick={onCheck}>Corrigir a planta</button>}
          {onCheck && <button className="btn" onClick={onUpload}>Outra planta</button>}
        </div>
        {onUpload && !onCheck && <button className="btn primary send" onClick={onUpload}>Enviar a minha planta</button>}
        {onDownload && <DownloadButton onDownload={onDownload} />}

        <h2>Câmera</h2>
        <div className="choices switch">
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

        {viewer.surroundings && (
          <>
            <h2>Vista</h2>
            <label className="field">
              <span>Andar do apartamento</span>
              <select value={viewer.floor} onChange={(e) => viewer.setFloor(Number(e.target.value))}>
                {Array.from({ length: MAX_FLOOR + 1 }, (_, n) => <option key={n} value={n}>{n === 0 ? 'Térreo' : `${n}º andar`}</option>)}
              </select>
            </label>
            <p className="hint">
              {viewer.floor > 0 && `O piso fica a uns ${Math.round(heightAboveStreet(project, viewer.floor) / 1000)} m da rua. `}
              Os prédios em volta são ilustrativos, não os da sua rua.
            </p>
          </>
        )}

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

        {variable.length > 0 && (
          <>
            <h2>Outra arrumação</h2>
            <div className="rooms">
              {variable.map(({ room, chosen, count }) => (
                <button className="btn" key={room} onClick={() => onLayout(room, (chosen + 1) % count)}>
                  {project.rooms.find((r) => r.id === room)!.name} <small className="count">opção {chosen + 1} de {count}</small>
                </button>
              ))}
            </div>
          </>
        )}

        <h2>O que não cabe</h2>
        {bare.length > 0 && (
          <p className="notice tight">Ainda sem móveis: {bare.map((r) => r.name).join(', ')}.</p>
        )}
        {leftOut.map((name) => (
          <p className="notice blocks" key={name}><strong>Não cabe</strong> {name}: não há lugar livre com espaço para usar.</p>
        ))}
        {project.furniture.length === 0 && leftOut.length === 0 && bare.length === 0 && <p className="notice tight">Esta planta ainda está sem móveis.</p>}
        {project.furniture.length > 0 && leftOut.length === 0 && !problems.some((p) => p.level === 'blocks') && (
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

/** Guarda o apartamento num arquivo que abre sem internet. */
function DownloadButton({ onDownload }: { onDownload: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle')
  const download = () => {
    setState('busy')
    onDownload().then(() => setState('done'), () => setState('failed'))
  }
  return (
    <div className="download">
      <button className="btn" disabled={state === 'busy'} onClick={download}>
        {state === 'busy' ? 'Preparando o arquivo…' : 'Baixar planta'}
      </button>
      <p className="hint" role="status">
        {state === 'done' ? 'Pronto. Abra o arquivo no navegador, mesmo sem internet.'
          : state === 'failed' ? 'Não consegui preparar o arquivo. Confira a internet e tente de novo.'
          : 'Um arquivo para guardar e rever quando quiser.'}
      </p>
    </div>
  )
}
