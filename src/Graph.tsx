import { laneX, type Edge, type GraphRow } from './lanes.ts'

export { layout, type GraphRow } from './lanes.ts'

const colors = ['#087c70', '#e79515', '#269ede', '#e3674e', '#2382ad', '#86ad38']
const color = (lane: number) => colors[lane % colors.length]

type Props = { row: GraphRow; width: number; height: number }

export function Graph({ row, width, height }: Props) {
  const x = laneX(row.lane)
  const y = height / 2

  // Each pair of adjacent SVGs clips the same curve at the row boundary.
  function draw(edges: Edge[], start: number) {
    return edges.map(({ from, to, colorLane }, index) => {
      const a = laneX(from)
      const b = laneX(to)
      const mid = start + y
      const d = `M${a} ${start} C${a} ${mid} ${b} ${mid} ${b} ${start + height}`
      return <path key={index} d={d} stroke={color(colorLane)} />
    })
  }

  return (
    <svg aria-hidden="true" width={width} height={height} overflow="hidden" style={{ display: 'block' }}>
      <g fill="none" strokeWidth={2} strokeLinecap="round">
        {draw(row.above, -y)}
        {draw(row.below, y)}
      </g>
      {row.workingCopy ? (
        <>
          <circle cx={x} cy={y} r={7} stroke={colors[0]} strokeWidth={2.3} fill="white" />
          <circle cx={x} cy={y} r={3.5} fill={colors[0]} />
        </>
      ) : (
        <circle cx={x} cy={y} r={5.3} fill={color(row.lane)} stroke="white" strokeWidth={1.8} />
      )}
    </svg>
  )
}
