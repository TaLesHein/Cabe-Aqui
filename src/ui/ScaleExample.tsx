/** Um cômodo de exemplo com o risco certo: por dentro, de parede a parede, no número que já está escrito. */
export function ScaleExample() {
  return (
    <figure className="scale-example">
      <svg viewBox="0 0 220 124" role="img" aria-label="Exemplo: um risco de uma parede à outra do cômodo, sobre o número 392">
        <path className="walls" d="M10 14H210V110H10Z M10 14V2 M210 14V2 M10 110V122 M210 110V122" />
        <text x="110" y="42">392</text>
        <line x1="15" y1="62" x2="205" y2="62" />
        <circle cx="15" cy="62" r="6" />
        <circle cx="205" cy="62" r="6" />
        <text className="room" x="110" y="90">SALA</text>
      </svg>
      <figcaption>
        <strong>Risque um número só, de parede a parede, por dentro.</strong>
        <ol>
          <li>Ache um número escrito na planta. Quanto maior, melhor.</li>
          <li>Na foto, arraste de uma parede até a outra que ele mede.</li>
          <li>Digite esse número, sem somar com outros.</li>
        </ol>
      </figcaption>
    </figure>
  )
}
