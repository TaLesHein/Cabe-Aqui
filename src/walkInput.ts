/**
 * O que a pessoa está pedindo agora: teclas apertadas e posição do joystick (-1 a 1).
 * Fica fora do React de propósito: a câmera lê isto a cada quadro, sem redesenhar a tela.
 */
export const walkInput = {
  keys: new Set<string>(),
  joystick: { x: 0, y: 0 },
  clear() {
    this.keys.clear()
    this.joystick.x = this.joystick.y = 0
  },
}
