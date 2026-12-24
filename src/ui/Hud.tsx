import { useViewer } from '../store'

export function Hud() {
  const walking = useViewer((s) => s.mode === 'walk')
  const roomName = useViewer((s) => s.roomName)
  return walking ? (
    <div className="hud">
      <b>{roomName ?? 'Caminhar'}</b>
      <span className="mouse"> · WASD ou setas = andar · arraste = olhar · Shift = correr · clique na porta = abrir</span>
      <span className="touch"> · arraste = olhar · toque na porta = abrir</span>
    </div>
  ) : (
    <div className="hud">
      <b>Órbita</b>
      <span className="mouse"> · arraste = girar · scroll = zoom · botão direito = mover</span>
      <span className="touch"> · 1 dedo = girar · 2 dedos = zoom/mover</span>
    </div>
  )
}
