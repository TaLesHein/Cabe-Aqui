import type { Point } from './model/schema'

/**
 * O que a pessoa está pedindo agora: teclas apertadas, posição do joystick (-1 a 1)
 * e o ponto do chão em que ela clicou, em mm.
 * Fica fora do React de propósito: a câmera lê isto a cada quadro, sem redesenhar a tela.
 */
export const walkInput = {
  keys: new Set<string>(),
  joystick: { x: 0, y: 0 },
  goTo: null as Point | null,
  clear() {
    this.keys.clear()
    this.joystick.x = this.joystick.y = 0
    this.goTo = null
  },
}
