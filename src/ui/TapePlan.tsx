const METER = 72
const LEFT = 24
const TICKS = Array.from({ length: 41 }, (_, i) => i)

/** A marca do site: uma planta medida por uma trena. É só enfeite, então o leitor de tela pula. */
export function TapePlan() {
  return (
    <svg className="tape-plan" viewBox="0 0 624 236" aria-hidden="true">
      <path className="walls" d="M27 11H597V181H27V11M243 11V65M243 127V181M423 11V37M423 99V181M423 99H597" />
      <path className="swing" d="M243 127A62 62 0 0 0 305 65H243M423 37A62 62 0 0 0 361 99H423" />
      <g className="tape">
        <rect x="0" y="196" width="624" height="40" />
        {TICKS.map((i) => (
          <path key={i} d={`M${LEFT + (i * METER) / 5} 196v${i % 5 === 0 ? 20 : 9}`} />
        ))}
        {TICKS.filter((i) => i % 5 === 0 && i < 40).map((i) => (
          <text key={i} x={LEFT + 6 + (i * METER) / 5} y="228">{i / 5}{i > 0 && ' m'}</text>
        ))}
      </g>
    </svg>
  )
}
