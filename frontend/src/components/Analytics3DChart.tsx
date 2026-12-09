import React, { useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls, Text } from '@react-three/drei'

interface Cell3D {
  subject: string
  month: string
  x: number
  z: number
  count: number
}

interface Props {
  subjects: string[]
  months: string[]
  cells: Cell3D[]
}

const WARM_PALETTE = ['#F59E0B', '#EAB308', '#EA580C', '#10B981', '#D97706', '#F43F5E']

class ErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { err: boolean }
> {
  state = { err: false }
  static getDerivedStateFromError() {
    return { err: true }
  }
  render() {
    return this.state.err ? this.props.fallback : this.props.children
  }
}

export function Analytics3DChart({ subjects, months, cells }: Props) {
  const [hovered, setHovered] = useState<string | null>(null)
  const maxVal = Math.max(1, ...cells.map((c) => c.count))

  return (
    <div className="relative h-80 w-full overflow-hidden rounded-3xl border border-amber-200/90 bg-gradient-to-b from-[#FFFDF5] to-[#FEF3C7]/75">
      <ErrorBoundary
        fallback={
          <div className="flex h-full items-center justify-center p-4 text-xs text-[#786B53]">
            3D WebGL view unavailable on this display.
          </div>
        }
      >
        <Canvas camera={{ position: [7.6, 6.4, 8.8], fov: 44 }}>
          <ambientLight intensity={0.85} />
          <directionalLight position={[8, 12, 8]} intensity={1.15} color="#FFFBEB" />

          <gridHelper args={[12, 12, '#E5D3A8', '#F3E8CC']} position={[0, 0, 0]} />

          {cells.map((c) => {
            const h = Math.max(0.18, (c.count / maxVal) * 4.0)
            const px = (c.x - (subjects.length - 1) / 2) * 1.45
            const pz = (c.z - (months.length - 1) / 2) * 1.45
            const color = WARM_PALETTE[c.x % WARM_PALETTE.length]
            return (
              <mesh
                key={`${c.x}-${c.z}`}
                position={[px, h / 2, pz]}
                onPointerOver={(e) => {
                  e.stopPropagation()
                  setHovered(`${c.subject} · ${c.month}: ${c.count} borrows`)
                }}
                onPointerOut={() => setHovered(null)}
              >
                <boxGeometry args={[0.85, h, 0.85]} />
                <meshStandardMaterial color={color} roughness={0.3} metalness={0.08} />
              </mesh>
            )
          })}

          {subjects.map((s, idx) => {
            const px = (idx - (subjects.length - 1) / 2) * 1.45
            const pz = ((months.length - 1) / 2) * 1.45 + 1.15
            return (
              <Text
                key={s}
                position={[px, 0.05, pz]}
                rotation={[-Math.PI / 2, 0, 0]}
                fontSize={0.28}
                color="#473D2B"
                anchorX="center"
              >
                {s.slice(0, 8)}
              </Text>
            )
          })}

          {months.map((m, idx) => {
            const px = ((subjects.length - 1) / 2) * 1.45 + 1.35
            const pz = (idx - (months.length - 1) / 2) * 1.45
            return (
              <Text
                key={m}
                position={[px, 0.05, pz]}
                rotation={[-Math.PI / 2, 0, 0]}
                fontSize={0.24}
                color="#786B53"
                anchorX="left"
              >
                {m}
              </Text>
            )
          })}

          <OrbitControls enableDamping dampingFactor={0.08} maxPolarAngle={Math.PI / 2.1} />
        </Canvas>
      </ErrorBoundary>

      <div className="pointer-events-none absolute left-3 top-3 rounded-full border border-amber-200 bg-white/90 px-3.5 py-1.5 text-xs font-bold text-[#1F1A11] shadow-sm backdrop-blur">
        {hovered || '3D Borrows by Subject × Month · Drag to rotate'}
      </div>
    </div>
  )
}
