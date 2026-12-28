import { useEffect, useMemo, useState } from 'react'
import apartamento32 from './data/apartamento-32m2.json'
import apartamento38 from './data/apartamento-38m2.json'
import { furnish, type RoomLayouts } from './model/arrange'
import { projectSchema, type Project } from './model/schema'
import { layoutsOf } from './model/settle'
import { deleteWork, loadWork, saveWork } from './storage/database'
import { useAutosave } from './storage/useAutosave'
import { hasWork, type Work } from './storage/work'
import { useViewer } from './store'
import { ApartmentView } from './ui/ApartmentView'
import { blankDraft, CheckScreen, readDraft, type Draft } from './ui/CheckScreen'
import { UploadScreen } from './ui/UploadScreen'
import { downloadVisit } from './visit/file'

const examples = [apartamento32, apartamento38].map((data) => projectSchema.parse(data))

type View = {
  name: 'view'
  project: Project
  example: boolean
  /** As arrumações possíveis de cada cômodo e a que a pessoa escolheu; vazio quando a planta já vem mobiliada. */
  rooms: RoomLayouts[]
  choices: Record<string, number>
}
type Screen = { name: 'upload' } | { name: 'check' } | { name: 'arranging' } | View

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'upload' })
  const [draft, setDraft] = useState<Draft | null>(null)
  const resetView = useViewer((s) => s.resetView)
  const floor = useViewer((s) => s.floor)
  const setFloor = useViewer((s) => s.setFloor)

  /** O projeto guardado, para a primeira tela oferecer. */
  const [saved, setSaved] = useState<Work | null>(null)
  const [damaged, setDamaged] = useState(false)

  useEffect(() => {
    // Sem acesso ao banco, como em algumas janelas anônimas, o site funciona igual, só não guarda.
    loadWork().then((work) => (work === 'damaged' ? setDamaged(true) : setSaved(work)), () => {})
  }, [])

  const work = useMemo<Work | null>(() => {
    if (!draft || !hasWork(draft)) return null
    const view = screen.name === 'view' && !screen.example ? { project: screen.project, choices: screen.choices, floor } : null
    return { savedAt: Date.now(), draft, view }
  }, [draft, screen, floor])
  const saveFailed = useAutosave(work)

  const view = (project: Project, example: boolean, choices: Record<string, number> = {}) => {
    resetView()
    // Os exemplos já vêm arrumados; na planta da pessoa, os móveis lidos ainda precisam se acomodar.
    const isFurnished = example && project.furniture.length > 0
    const open = () => setScreen({ name: 'view', project, example, rooms: isFurnished ? [] : layoutsOf(project), choices })
    if (isFurnished) return open()
    // Arrumar trava a tela por um instante. A espera deixa o aviso aparecer antes.
    setScreen({ name: 'arranging' })
    setTimeout(open, 50)
  }
  const startOver = () => {
    if (work) {
      // A última mudança pode ainda estar esperando o relógio de guardar.
      saveWork(work).catch(() => {})
      if (saved && saved.draft.image !== work.draft.image) URL.revokeObjectURL(saved.draft.image.url)
      setSaved(work)
      setDamaged(false)
    } else if (draft && draft.image !== saved?.draft.image) {
      URL.revokeObjectURL(draft.image.url)
    }
    setDraft(null)
    // Outra planta pode ser de outro prédio.
    setFloor(0)
    setScreen({ name: 'upload' })
  }
  const resume = ({ draft, view: last }: Work) => {
    setDraft(draft)
    if (last) {
      setFloor(last.floor)
      view(last.project, false, last.choices)
    } else setScreen({ name: 'check' })
  }
  const discard = (work: Work) => {
    deleteWork().catch(() => {})
    URL.revokeObjectURL(work.draft.image.url)
    setSaved(null)
  }

  const shown = screen.name === 'view' ? screen : null
  const furnished = useMemo(
    () => shown && (shown.rooms.length > 0 ? furnish(shown.project, shown.rooms, shown.choices) : { project: shown.project, leftOut: [] }),
    [shown],
  )

  if (screen.name === 'arranging') return <p className="loading" role="status">Arrumando os móveis…</p>
  if (screen.name === 'check' && draft) {
    return (
      <>
        <CheckScreen draft={draft} onChange={setDraft} onBack={startOver} onConfirm={(p) => view(p, false)} />
        {saveFailed && <SaveFailed />}
      </>
    )
  }
  if (screen.name === 'view' && furnished) {
    const { example, rooms, choices } = screen
    const { project, leftOut } = furnished
    return (
      <>
        <ApartmentView
          examples={example ? examples : []}
          project={project}
          leftOut={leftOut}
          rooms={rooms}
          choices={choices}
          onLayout={(room, chosen) =>
            setScreen((s) => (s.name === 'view' ? { ...s, choices: { ...s.choices, [room]: chosen } } : s))}
          onSelect={(p) => p !== project && view(p, true)}
          onCheck={example ? undefined : () => setScreen({ name: 'check' })}
          onUpload={startOver}
          onDownload={() => downloadVisit({ project: screen.project, rooms, choices, floor })}
        />
        {saveFailed && <SaveFailed />}
      </>
    )
  }
  return (
    <UploadScreen
      examples={examples}
      saved={saved}
      damaged={damaged}
      onResume={resume}
      onDelete={discard}
      onExample={(p) => view(p, true)}
      onDraw={(image) => {
        setDraft(blankDraft(image))
        setScreen({ name: 'check' })
      }}
      onRead={(image, reading) => {
        setDraft(readDraft(image, reading))
        setScreen({ name: 'check' })
      }}
    />
  )
}

const SaveFailed = () => (
  <p className="notice blocks save-failed" role="alert">
    Não consegui guardar o projeto neste navegador. Se fechar a página, o desenho se perde.
  </p>
)
