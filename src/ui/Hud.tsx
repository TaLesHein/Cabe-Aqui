import { useViewer } from '../store'

export function Hud() {
  const walking = useViewer((s) => s.mode === 'walk')
  const hasWalked = useViewer((s) => s.hasWalked)
  const roomName = useViewer((s) => s.roomName)
  // Antes do primeiro passo, uma linha no rodapé passa despercebida.
  if (walking && !hasWalked) {
    return (
      <div className="walk-help" role="status">
        <strong><span className="mouse">Clique</span><span className="touch">Toque</span> no chão para andar até lá</strong>
        <span className="mouse">Ou segure <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>, ou as setas. Arraste para olhar em volta.</span>
        <span className="touch">Ou use o controle no canto. Arraste para olhar em volta.</span>
      </div>
    )
  }
  return walking ? (
    <div className="hud">
      <b>{roomName ?? 'Caminhar'}</b>
      <span className="mouse"> · clique no chão = ir · arraste = olhar · Shift = correr · clique na porta = abrir</span>
      <span className="touch"> · toque no chão = ir · na porta = abrir</span>
    </div>
  ) : (
    <div className="hud">
      <b>Órbita</b>
      <span className="mouse"> · arraste = girar · scroll = zoom · botão direito = mover</span>
      <span className="touch"> · 1 dedo = girar · 2 dedos = zoom/mover</span>
    </div>
  )
}
