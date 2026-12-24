import { useMemo, useState } from 'react'
import { correctDimensions } from '../model/correction'
import type { Point, Project } from '../model/schema'
import type { PlanImage } from '../reader/image'
import type { Reading } from '../reader/reading'
import { formatNumber, parseMeters } from './format'
import { PlanOverlay } from './PlanOverlay'

/** O que a pessoa já fez na conferência. Fica guardado para ela poder voltar do 3D e corrigir. */
export type Draft = {
  image: PlanImage
  reading: Reading
  /** Texto digitado em cada cota, pelo nome; sem entrada, vale o que foi lido. */
  typed: Record<string, string>
  checked: string[]
}

type Props = {
  draft: Draft
  onChange: (draft: Draft) => void
  onBack: () => void
  onConfirm: (project: Project) => void
}

export function CheckScreen({ draft, onChange, onBack, onConfirm }: Props) {
  const { image, reading, typed, checked } = draft
  const { dimensions } = reading.project
  const [selected, setSelected] = useState<string | null>(null)

  const invalid = dimensions.filter((d) => d.name in typed && parseMeters(typed[d.name]) === null).map((d) => d.name)
  const correction = useMemo(() => {
    const values: Record<string, number> = {}
    for (const [name, text] of Object.entries(typed)) {
      const mm = parseMeters(text)
      if (mm !== null) values[name] = mm
    }
    return correctDimensions(reading.project, values)
  }, [reading.project, typed])

  const setTyped = (name: string, text: string) =>
    onChange({
      ...draft,
      typed: { ...typed, [name]: text },
      // Quem corrigiu a cota já a conferiu.
      checked: checked.includes(name) ? checked : [...checked, name],
    })
  const setChecked = (name: string, on: boolean) =>
    onChange({ ...draft, checked: on ? [...checked, name] : checked.filter((c) => c !== name) })
  const moveAnchor = (index: number, position: Point) =>
    onChange({
      ...draft,
      reading: { ...reading, anchors: reading.anchors.map((a, i) => (i === index ? { ...a, image: position } : a)) },
    })

  const confirm = () => {
    if (!correction.ok || invalid.length > 0) return
    const { project } = correction
    onConfirm({
      ...project,
      dimensions: project.dimensions.map((d) => ({ ...d, confirmed: checked.includes(d.name) })),
    })
  }

  const conflicts = correction.ok ? [] : correction.dimensions
  const missing = dimensions.length - checked.length
  const allChecked = missing === 0
  const label = selected ? `${typed[selected] ?? formatNumber(dimensions.find((d) => d.name === selected)!.value)} m` : ''

  return (
    <main className="screen check">
      <div className="check-plan">
        <PlanOverlay image={image} reading={reading} selected={selected} label={label} onMoveAnchor={moveAnchor} />
        <p className="hint">O desenho saiu do lugar? Arraste os quatro pontos até as paredes encaixarem.</p>
      </div>

      <section className="check-list">
        <h1>Confira as medidas</h1>
        <p className="hint">Toque numa medida para ver onde ela fica. Compare com a planta e corrija o que estiver errado.</p>

        <button
          className="btn"
          onClick={() => onChange({ ...draft, checked: allChecked ? [] : dimensions.map((d) => d.name) })}
        >
          {allChecked ? 'Desmarcar todas' : 'Marcar todas como conferidas'}
        </button>

        <ul className="dimensions">
          {dimensions.map((d) => {
            const wrong = invalid.includes(d.name) || conflicts.includes(d.name)
            const changed = d.name in typed && parseMeters(typed[d.name]) !== d.value
            const classes = [selected === d.name && 'selected', wrong && 'wrong'].filter(Boolean).join(' ')
            return (
              <li key={d.name} className={classes} onClick={() => setSelected(d.name)}>
                <input
                  type="checkbox"
                  aria-label={`${d.name}: conferida`}
                  checked={checked.includes(d.name)}
                  onFocus={() => setSelected(d.name)}
                  onChange={(e) => setChecked(d.name, e.target.checked)}
                />
                <span className="name">
                  {d.name}
                  {changed && <small>lido: {formatNumber(d.value)} m</small>}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={`${d.name}, em metros`}
                  aria-invalid={wrong}
                  value={typed[d.name] ?? formatNumber(d.value)}
                  onFocus={(e) => {
                    setSelected(d.name)
                    e.target.select()
                  }}
                  onChange={(e) => setTyped(d.name, e.target.value)}
                />
                <span>m</span>
              </li>
            )
          })}
        </ul>

        <div className="check-actions">
          {invalid.length > 0 && (
            <p className="notice blocks" role="alert">Escreva a medida em metros, como 2,40: {invalid.join('; ')}.</p>
          )}
          {!correction.ok && (
            <p className="notice blocks" role="alert">
              {correction.message}
              {conflicts.length > 0 && `: ${conflicts.join('; ')}. Uma delas precisa mudar junto`}.
            </p>
          )}
          {missing > 0 && (
            <p className="hint">
              {missing === 1 ? 'Falta conferir 1 medida.' : `Faltam conferir ${missing} medidas.`} Dá para gerar assim mesmo.
            </p>
          )}
          <div className="choices">
            <button className="btn" onClick={onBack}>Outra planta</button>
            <button className="btn primary" disabled={!correction.ok || invalid.length > 0} onClick={confirm}>
              Gerar o 3D
            </button>
          </div>
        </div>
      </section>
    </main>
  )
}
