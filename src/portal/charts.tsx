// Tiny, dependency-free SVG charts for the portal. Each chart carries a text summary for screen
// readers and a visually hidden data table, and uses the portal's tokens for both themes.
import { useState } from 'preact/hooks'

export interface Point { label: string; value: number; value2?: number }

const short = (n: number) => (n >= 1e7 ? `${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)))

/** Vertical bars (value) with an optional thinner second series (value2). Hover/focus shows the exact numbers. */
export function BarChart(props: { data: Point[]; label: string; name?: string; name2?: string; format?: (n: number) => string; height?: number }) {
  const { data, format = short, height = 180 } = props
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((p) => Math.max(p.value, p.value2 ?? 0)))
  const w = 100 / Math.max(data.length, 1)
  const total = data.reduce((a, p) => a + p.value, 0)
  const tip = hover != null ? data[hover] : null
  return (
    <figure class="p-chart" style={{ '--h': `${height}px` } as any}>
      <div class="p-chart-tip" aria-hidden="true">
        {tip ? <><strong>{tip.label}</strong> · {props.name ?? 'Value'} {format(tip.value)}{tip.value2 != null && ` · ${props.name2} ${format(tip.value2)}`}</> : <span class="p-muted">Total {format(total)} · max {format(max)}</span>}
      </div>
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img" aria-label={`${props.label}: total ${format(total)}`} onMouseLeave={() => setHover(null)}>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2="100" y1={height * g} y2={height * g} class="p-chart-grid" vector-effect="non-scaling-stroke" />)}
        {data.map((p, i) => {
          const h = (p.value / max) * (height - 6)
          const h2 = p.value2 != null ? (p.value2 / max) * (height - 6) : 0
          return (
            <g key={i} onMouseEnter={() => setHover(i)} class={hover === i ? 'is-on' : ''}>
              <rect x={i * w} y="0" width={w} height={height} fill="transparent" />
              <rect class="p-chart-bar" x={i * w + w * 0.14} y={height - h} width={w * 0.72} height={Math.max(h, p.value ? 1 : 0)} rx="0.6" />
              {p.value2 != null && <rect class="p-chart-bar2" x={i * w + w * 0.36} y={height - h2} width={w * 0.28} height={Math.max(h2, p.value2 ? 1 : 0)} rx="0.4" />}
            </g>
          )
        })}
      </svg>
      <div class="p-chart-axis" aria-hidden="true">
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
      {props.name2 && (
        <figcaption class="p-chart-legend"><span class="k1" />{props.name ?? 'Value'} <span class="k2" />{props.name2}</figcaption>
      )}
      <table class="sr-only">
        <caption>{props.label}</caption>
        <tbody>{data.map((p) => <tr key={p.label}><th scope="row">{p.label}</th><td>{format(p.value)}</td>{p.value2 != null && <td>{format(p.value2)}</td>}</tr>)}</tbody>
      </table>
    </figure>
  )
}

/** Horizontal bar list (top pages, sources). */
export function BarList(props: { rows: { label: string; value: number }[]; empty?: string; format?: (n: number) => string }) {
  const { rows, format = short } = props
  if (!rows.length) return <p class="p-muted p-small">{props.empty ?? 'Nothing yet.'}</p>
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <ul class="p-barlist">
      {rows.map((r) => (
        <li key={r.label}>
          <span class="p-barlist-fill" style={{ width: `${(r.value / max) * 100}%` }} />
          <span class="p-barlist-label" title={r.label}>{r.label}</span>
          <span class="p-barlist-value">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Change versus the previous period, as a small coloured badge. */
export function Delta({ now, before }: { now: number; before: number }) {
  if (!before) return now ? <span class="p-delta" data-tone="up">new</span> : null
  const pct = Math.round(((now - before) / before) * 100)
  return <span class="p-delta" data-tone={pct >= 0 ? 'up' : 'down'}>{pct >= 0 ? '▲' : '▼'} {Math.abs(pct)}%</span>
}
