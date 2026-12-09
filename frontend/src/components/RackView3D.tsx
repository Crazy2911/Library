import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { RackHeatmapCell } from '../types'

export interface PvpsitRackMeta {
  rack: number
  label: string
  dept: string
  columns: Record<number, string>
}

export const PVPSIT_RACKS: PvpsitRackMeta[] = [
  {
    rack: 1,
    label: 'CSE · ARCH & NET',
    dept: 'CSE · IT',
    columns: {
      1: 'Architecture & Microprocessors',
      2: 'Digital Logic, OR & Research',
      3: 'Computer Networks & Cloud',
      4: 'Cyber Security, Web & IoT',
      5: 'Algorithms & Distributed Systems',
    },
  },
  {
    rack: 2,
    label: 'CSE · CODE & OS',
    dept: 'CSE · IT',
    columns: {
      1: 'C, Let Us C & Data Structures',
      2: 'C++, Java & Python',
      3: 'Software Eng & Design Patterns',
      4: 'Operating Systems, Linux & UNIX',
      5: 'Compilers & Automata Theory',
    },
  },
  {
    rack: 3,
    label: 'DBMS / AI & ML',
    dept: 'CSE (DS & AI/ML)',
    columns: {
      1: 'DBMS, SQL & Oracle',
      2: 'MongoDB, Big Data & Blockchain',
      3: 'Artificial Intelligence & Mining',
      4: 'Machine Learning & Deep Learning',
      5: 'Data Science, NLP & Graphics',
    },
  },
  {
    rack: 4,
    label: 'GRE / ENGLISH',
    dept: 'S&H · English',
    columns: {
      1: 'GRE & TOEFL Prep',
      2: 'IELTS & English Grammar',
      3: 'Reasoning & Aptitude',
      4: 'Engineering Ethics & Humanities',
      5: 'Managerial Economics (MEFA)',
    },
  },
  {
    rack: 5,
    label: 'MATHS / SCIENCE',
    dept: 'S&H · Sciences',
    columns: {
      1: 'Engineering Mathematics',
      2: 'Discrete Maths & Linear Algebra',
      3: 'Probability & Numerical Methods',
      4: 'Engineering Physics',
      5: 'Chemistry & Eng. Drawing',
    },
  },
  {
    rack: 6,
    label: 'ECE ELECTRONICS',
    dept: 'ECE',
    columns: {
      1: 'Electronic Devices & Circuits',
      2: 'Microelectronics & Op-Amps',
      3: 'Signals, Systems & DSP',
      4: 'Comm, Antennas & Microwave',
      5: 'VLSI, Optical Fiber, RADAR & DIP',
    },
  },
  {
    rack: 7,
    label: 'EEE POWER & CTRL',
    dept: 'EEE',
    columns: {
      1: 'Basic Electrical & Circuits',
      2: 'Electrical Machines & Drives',
      3: 'Power Systems & Smart Grid',
      4: 'Power Electronics & Measurements',
      5: 'Control Systems & Renewables',
    },
  },
  {
    rack: 8,
    label: 'MECHANICAL ENG',
    dept: 'Mechanical',
    columns: {
      1: 'Eng. Mechanics & Materials',
      2: 'Thermodynamics & Heat Transfer',
      3: 'Fluid Mechanics & Hydraulics',
      4: 'Machine Design & Theory',
      5: 'Manufacturing, Robotics & CAD',
    },
  },
  {
    rack: 9,
    label: 'CIVIL ENG',
    dept: 'Civil',
    columns: {
      1: 'Structural Analysis',
      2: 'Concrete & Reinforced Concrete',
      3: 'Steel Structures & Building Eng',
      4: 'Soil Mechanics & Surveying',
      5: 'Highway, Hydrology & Env. Eng',
    },
  },
  {
    rack: 10,
    label: 'MBA / MGMT',
    dept: 'Management',
    columns: {
      1: 'Marketing & Consumer Behavior',
      2: 'Financial Accounting & Mgmt',
      3: 'HRM & Organizational Behavior',
      4: 'Operations & Strategic Mgmt',
      5: 'E-Commerce, Ethics, Soft Skills & SAP',
    },
  },
]

export function getRackColumnTitle(rackNo: number, columnNo: number): string {
  const r = PVPSIT_RACKS.find((x) => x.rack === rackNo)
  return r?.columns[columnNo] || `Column ${columnNo}`
}

interface RackView3DProps {
  mode: 'locator' | 'heatmap'
  targetRack?: number
  targetColumn?: number
  targetTitle?: string
  selectedRack?: number | null
  heatmapCells?: RackHeatmapCell[]
  heightClass?: string
  onSelectBay?: (rackNo: number, columnNo: number) => void
}

const _camTarget = new THREE.Vector3()
const _camGoal = new THREE.Vector3()

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return true
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER
    const gpu = String(gl.getParameter(param))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu)
  } catch {
    return true
  }
}

function makePlaqueTexture(
  rackTitle: string,
  deptLabel: string,
  accent: boolean,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 340
  canvas.height = 120
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = accent ? '#FACC15' : '#262118'
    ctx.fillRect(0, 0, 340, 120)
    ctx.strokeStyle = accent ? '#B45309' : '#786B53'
    ctx.lineWidth = 5
    ctx.strokeRect(4, 4, 332, 112)

    ctx.fillStyle = accent ? '#1F1A11' : '#FEF08A'
    ctx.font = '800 34px "Plus Jakarta Sans", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(rackTitle, 170, 42)

    ctx.fillStyle = accent ? '#5C4514' : '#FFFDF5'
    ctx.font = '700 21px "Plus Jakarta Sans", sans-serif'
    ctx.fillText(deptLabel, 170, 84)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = maxAniso
  return tex
}

function heatColorHex(issued: number): number {
  if (issued >= 4) return 0xbe123c
  if (issued >= 2) return 0xd97706
  if (issued >= 1) return 0xeab308
  return 0xc9beaa
}

export const RackView3D: React.FC<RackView3DProps> = ({
  mode,
  targetRack = 1,
  targetColumn = 1,
  targetTitle,
  selectedRack = null,
  heatmapCells = [],
  heightClass = 'h-[420px]',
  onSelectBay,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const [activePreset, setActivePreset] = useState<'focus' | 'iso' | 'top'>(
    mode === 'locator' ? 'focus' : 'iso'
  )
  const [hoveredBay, setHoveredBay] = useState<{
    rack: number
    col: number
    label: string
    colGroup: string
    issued: number
    titles: number
  } | null>(null)
  const [webglError, setWebglError] = useState(false)
  const presetActionRef = useRef<((preset: 'iso' | 'top' | 'focus') => void) | null>(null)

  const onSelectRef = useRef(onSelectBay)
  onSelectRef.current = onSelectBay

  const targetMeta = PVPSIT_RACKS.find((r) => r.rack === targetRack)
  const targetColName = getRackColumnTitle(targetRack, targetColumn)

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const isSoftwareGl = detectSoftwareGl()
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      })
    } catch {
      setWebglError(true)
      return
    }

    const width = container.clientWidth || 720
    const height = container.clientHeight || 420
    renderer.setSize(width, height)
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
    renderer.shadowMap.enabled = !isSoftwareGl
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0xfef9e7)
    scene.fog = new THREE.Fog(0xfef9e7, 28, 66)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex
    pmrem.dispose()

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 130)
    camera.position.set(14, 13, 18)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = !isSoftwareGl
    controls.dampingFactor = 0.07
    controls.maxPolarAngle = Math.PI / 2.08
    controls.minDistance = 5
    controls.maxDistance = 42
    controls.target.set(0, 1.4, 0)

    const hemi = new THREE.HemisphereLight(0xfffbeb, 0xe5d7b8, 0.95)
    scene.add(hemi)

    const keyLight = new THREE.DirectionalLight(0xfff4d6, 1.7)
    keyLight.position.set(14, 20, 12)
    keyLight.castShadow = !isSoftwareGl
    keyLight.shadow.mapSize.set(1024, 1024)
    keyLight.shadow.camera.left = -16
    keyLight.shadow.camera.right = 16
    keyLight.shadow.camera.top = 14
    keyLight.shadow.camera.bottom = -14
    keyLight.shadow.bias = -0.0005
    keyLight.shadow.normalBias = 0.02
    scene.add(keyLight)

    const rimLight = new THREE.DirectionalLight(0xfde68a, 0.65)
    rimLight.position.set(-14, 10, -14)
    scene.add(rimLight)

    const disposables: { dispose: () => void }[] = [envTex]
    const maxAniso = renderer.capabilities.getMaxAnisotropy()

    const floorGeo = new THREE.PlaneGeometry(46, 36)
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xf7eed6,
      roughness: 0.88,
      metalness: 0.04,
    })
    const floor = new THREE.Mesh(floorGeo, floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(floor)
    disposables.push(floorGeo, floorMat)

    const grid = new THREE.GridHelper(34, 34, 0xdecb9f, 0xede2c4)
    grid.position.y = 0.02
    scene.add(grid)

    const heatMap = new Map<string, RackHeatmapCell>()
    for (const c of heatmapCells) {
      heatMap.set(`${c.rack_no}-${c.column_no}`, c)
    }

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x2b251c,
      roughness: 0.45,
      metalness: 0.58,
    })
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0xe3d1ae,
      roughness: 0.76,
      metalness: 0.04,
    })
    const neutralBayMat = new THREE.MeshStandardMaterial({
      color: 0xc9beaa,
      roughness: 0.68,
      metalness: 0.06,
    })
    const highlightBayMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xeab308,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.14,
    })
    disposables.push(frameMat, woodMat, neutralBayMat, highlightBayMat)

    const uprightGeo = new THREE.BoxGeometry(0.11, 2.95, 0.95)
    const shelfDeckGeo = new THREE.BoxGeometry(3.55, 0.06, 0.88)
    const bayBlockGeo = new THREE.BoxGeometry(0.58, 0.44, 0.68)
    const spineDetailGeo = new THREE.BoxGeometry(0.08, 0.36, 0.71)
    const plaqueGeo = new THREE.BoxGeometry(1.65, 0.52, 0.09)
    disposables.push(uprightGeo, shelfDeckGeo, bayBlockGeo, spineDetailGeo, plaqueGeo)

    const pickables: THREE.Mesh[] = []
    let focusPos = new THREE.Vector3(0, 1.4, 0)

    // Balanced 10 PVPSIT Racks: 2 clean rows of 5 architectural racks covering CSE -> MBA
    for (const info of PVPSIT_RACKS) {
      const rack = info.rack
      const rowIdx = rack <= 5 ? 0 : 1
      const colSlot = (rack - 1) % 5
      const rx = (colSlot - 2) * 4.5
      const rz = rowIdx === 0 ? -3.4 : 3.4

      const rackGroup = new THREE.Group()
      rackGroup.position.set(rx, 0, rz)

      let rackIssued = 0
      let rackTitles = 0
      for (let col = 1; col <= 5; col++) {
        const cell = heatMap.get(`${rack}-${col}`)
        rackIssued += cell?.issued_copies ?? 0
        rackTitles += cell?.total_titles ?? cell?.titles_count ?? 10
      }

      const rackWholeData = {
        rack,
        col: 0,
        label: info.label,
        colGroup: 'All Columns',
        issued: rackIssued,
        titles: rackTitles,
      }

      for (const ux of [-1.76, 0, 1.76]) {
        const up = new THREE.Mesh(uprightGeo, frameMat)
        up.position.set(ux, 1.475, 0)
        up.castShadow = !isSoftwareGl
        up.receiveShadow = true
        up.userData = rackWholeData
        rackGroup.add(up)
        pickables.push(up)
      }

      for (const sy of [0.12, 0.96, 1.84, 2.86]) {
        const deck = new THREE.Mesh(shelfDeckGeo, woodMat)
        deck.position.set(0, sy, 0)
        deck.castShadow = !isSoftwareGl
        deck.receiveShadow = true
        deck.userData = rackWholeData
        rackGroup.add(deck)
        pickables.push(deck)
      }

      const isTargetRack =
        (mode === 'locator' && rack === targetRack) || (mode === 'heatmap' && selectedRack === rack)
      const plaqueTex = makePlaqueTexture(`RACK ${rack}`, info.label, isTargetRack, maxAniso)
      const plaqueMat = new THREE.MeshStandardMaterial({
        map: plaqueTex,
        roughness: 0.4,
        metalness: 0.1,
      })
      disposables.push(plaqueTex, plaqueMat)
      const plaque = new THREE.Mesh(plaqueGeo, plaqueMat)
      plaque.position.set(0, 3.22, 0)
      plaque.userData = rackWholeData
      rackGroup.add(plaque)
      pickables.push(plaque)

      for (let col = 1; col <= 5; col++) {
        const bx = (col - 3) * 0.66
        const cell = heatMap.get(`${rack}-${col}`)
        const issued = cell?.issued_copies ?? 0
        const titles = cell?.total_titles ?? cell?.titles_count ?? 10
        const colGroup = info.columns[col] || `Column ${col}`

        const isTarget = mode === 'locator' && rack === targetRack && col === targetColumn
        let bayMat: THREE.MeshStandardMaterial
        if (mode === 'heatmap') {
          bayMat = new THREE.MeshStandardMaterial({
            color: heatColorHex(issued),
            emissive: issued >= 3 ? heatColorHex(issued) : 0x000000,
            emissiveIntensity: issued >= 3 ? 0.22 : 0,
            roughness: 0.42,
            metalness: 0.12,
          })
          disposables.push(bayMat)
        } else {
          bayMat = isTarget ? highlightBayMat : neutralBayMat
        }

        for (const tierY of [0.38, 1.24, 2.12]) {
          const bay = new THREE.Mesh(bayBlockGeo, bayMat)
          bay.position.set(bx, tierY, 0)
          bay.castShadow = !isSoftwareGl
          bay.receiveShadow = true
          bay.userData = { rack, col, label: info.label, colGroup, issued, titles }
          rackGroup.add(bay)
          pickables.push(bay)

          if (isTarget && tierY === 2.12) {
            const beaconRingGeo = new THREE.TorusGeometry(0.46, 0.045, 12, 32)
            const beaconRingMat = new THREE.MeshStandardMaterial({
              color: 0xf59e0b,
              emissive: 0xfacc15,
              emissiveIntensity: 0.85,
              roughness: 0.2,
              metalness: 0.35,
            })
            disposables.push(beaconRingGeo, beaconRingMat)
            const ring = new THREE.Mesh(beaconRingGeo, beaconRingMat)
            ring.rotation.x = Math.PI / 2
            ring.position.set(bx, 3.85, 0)
            rackGroup.add(ring)

            const stemGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.15, 8)
            const stem = new THREE.Mesh(stemGeo, beaconRingMat)
            stem.position.set(bx, 3.22, 0)
            disposables.push(stemGeo)
            rackGroup.add(stem)

            focusPos = new THREE.Vector3(rx + bx, 1.9, rz)
          } else if (tierY === 1.24) {
            const spine = new THREE.Mesh(spineDetailGeo, frameMat)
            spine.position.set(bx + 0.16, tierY, 0.01)
            spine.userData = { rack, col, label: info.label, colGroup, issued, titles }
            rackGroup.add(spine)
            pickables.push(spine)
          }
        }
      }

      scene.add(rackGroup)
    }

    let frameId = 0
    let renderBusy = false
    let renderDirty = false
    let animatingCamera = false
    let disposed = false

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      gl.flush()
      const poll = () => {
        if (disposed) return
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5)
        } else {
          if (sync) gl.deleteSync(sync)
          frameId = window.setTimeout(cb, 75)
        }
      }
      frameId = window.setTimeout(poll, 5)
    }

    const requestRender = () => {
      if (disposed) return
      if (renderBusy) {
        renderDirty = true
        return
      }
      renderBusy = true
      frameId = requestAnimationFrame(() => {
        if (disposed) return
        renderDirty = false
        if (animatingCamera) {
          const alpha = isSoftwareGl ? 1 : 0.14
          camera.position.lerp(_camGoal, alpha)
          controls.target.lerp(_camTarget, alpha)
          if (
            camera.position.distanceTo(_camGoal) < 0.08 &&
            controls.target.distanceTo(_camTarget) < 0.08
          ) {
            camera.position.copy(_camGoal)
            controls.target.copy(_camTarget)
            animatingCamera = false
          } else {
            renderDirty = true
          }
        }
        controls.update()
        renderer.render(scene, camera)
        const done = () => {
          renderBusy = false
          if (renderDirty && !disposed) requestRender()
        }
        if (isSoftwareGl) afterDraw(done)
        else done()
      })
    }

    const goPreset = (preset: 'iso' | 'top' | 'focus') => {
      setActivePreset(preset)
      if (preset === 'top') {
        _camGoal.set(0, 27, 0.5)
        _camTarget.set(0, 0, 0)
      } else if (preset === 'focus' && mode === 'locator') {
        _camGoal.set(focusPos.x + 4.8, focusPos.y + 4.8, focusPos.z + (focusPos.z >= 0 ? 6.6 : -6.6))
        _camTarget.copy(focusPos)
      } else {
        _camGoal.set(14, 13, 18)
        _camTarget.set(0, 1.4, 0)
      }
      animatingCamera = true
      requestRender()
    }
    presetActionRef.current = goPreset

    if (mode === 'locator') {
      goPreset('focus')
    } else {
      requestRender()
    }

    controls.addEventListener('change', requestRender)
    controls.addEventListener('start', () => {
      animatingCamera = false
    })

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let lastRay = 0

    const handlePointerMove = (e: PointerEvent) => {
      const now = Date.now()
      if (now - lastRay < 60) return
      lastRay = now
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(pickables, false)
      if (hits.length > 0) {
        const d = hits[0].object.userData as {
          rack: number
          col: number
          label: string
          colGroup: string
          issued: number
          titles: number
        }
        setHoveredBay(d)
        renderer.domElement.style.cursor = 'pointer'
      } else {
        setHoveredBay(null)
        renderer.domElement.style.cursor = 'grab'
      }
    }

    let downX = 0
    let downY = 0
    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX
      downY = e.clientY
    }

    const handleClick = (e: MouseEvent) => {
      // Ignore orbit-drag releases so dragging doesn't unintentionally select a rack
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(pickables, false)
      if (hits.length > 0 && onSelectRef.current) {
        const d = hits[0].object.userData as { rack: number; col: number }
        onSelectRef.current(d.rack, d.col)
      }
    }

    renderer.domElement.addEventListener('pointerdown', handlePointerDown)
    renderer.domElement.addEventListener('pointermove', handlePointerMove)
    renderer.domElement.addEventListener('click', handleClick)

    const onResize = () => {
      if (!container || disposed) return
      const w = container.clientWidth || 720
      const h = container.clientHeight || 420
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
      requestRender()
    }
    const resizeObserver = new ResizeObserver(onResize)
    resizeObserver.observe(container)

    return () => {
      disposed = true
      cancelAnimationFrame(frameId)
      clearTimeout(frameId)
      resizeObserver.disconnect()
      controls.dispose()
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown)
      renderer.domElement.removeEventListener('pointermove', handlePointerMove)
      renderer.domElement.removeEventListener('click', handleClick)
      disposables.forEach((d) => d.dispose())
      renderer.dispose()
    }
  }, [mode, targetRack, targetColumn, selectedRack, heatmapCells])

  if (webglError) {
    return (
      <div
        className={`${heightClass} rounded-3xl border border-amber-200 bg-[#FEF9E7] flex flex-col items-center justify-center p-6 text-center`}
      >
        <p className="text-sm font-bold text-[#1F1A11]">
          Rack {targetRack} ({targetMeta?.label}) → Column {targetColumn} ({targetColName})
        </p>
        <p className="text-xs text-[#786B53] mt-1">
          3D WebGL preview is unavailable on this browser; use the shelf coordinates above.
        </p>
      </div>
    )
  }

  return (
    <div className="relative rounded-3xl border border-amber-200/90 overflow-hidden bg-[#FEF9E7] shadow-sm">
      <div className="absolute top-3 left-3 z-10 pointer-events-none bg-white/95 border border-amber-200 rounded-2xl px-3.5 py-2 shadow-sm">
        <div className="text-xs font-extrabold text-[#1F1A11]">
          {mode === 'locator'
            ? `Rack ${targetRack} (${targetMeta?.label || 'Shelf'}) → Col ${targetColumn}: ${targetColName}`
            : 'PVPSIT 3D Library Map (10 Racks × 5 Subject Cols · CSE → MBA)'}
        </div>
        {targetTitle && mode === 'locator' && (
          <div className="text-[11px] font-medium text-[#786B53] max-w-[300px] truncate">{targetTitle}</div>
        )}
        {hoveredBay && (
          <div className="font-mono text-[11px] font-bold text-[#B45309] mt-0.5 tabular-nums">
            Rack {hoveredBay.rack}{' '}
            {hoveredBay.col > 0
              ? `· Col ${hoveredBay.col} (${hoveredBay.colGroup})`
              : `(${hoveredBay.label}) · All Columns`}{' '}
            — {hoveredBay.issued} issued / {hoveredBay.titles} titles
          </div>
        )}
      </div>

      <div ref={mountRef} className={`w-full ${heightClass}`} />

      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 bg-white/95 border border-amber-200 rounded-2xl px-2.5 py-1.5 shadow-md">
        {mode === 'locator' && (
          <button
            type="button"
            onClick={() => presetActionRef.current?.('focus')}
            className={`px-3 py-1 text-[11.5px] font-bold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
              activePreset === 'focus'
                ? 'text-[#1F1A11] bg-[#FACC15]'
                : 'text-[#473D2B] hover:bg-amber-50'
            }`}
          >
            Focus Book
          </button>
        )}
        <button
          type="button"
          onClick={() => presetActionRef.current?.('iso')}
          className={`px-3 py-1 text-[11.5px] font-bold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
            activePreset === 'iso'
              ? 'text-[#1F1A11] bg-[#FACC15]'
              : 'text-[#473D2B] hover:bg-amber-50'
          }`}
        >
          Isometric
        </button>
        <button
          type="button"
          onClick={() => presetActionRef.current?.('top')}
          className={`px-3 py-1 text-[11.5px] font-bold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
            activePreset === 'top'
              ? 'text-[#1F1A11] bg-[#FACC15]'
              : 'text-[#473D2B] hover:bg-amber-50'
          }`}
        >
          Floor Plan
        </button>
        {mode === 'heatmap' && (
          <div className="hidden sm:flex items-center gap-2 pl-2.5 ml-1 border-l border-amber-200 text-[11px] font-semibold text-[#5C513D] whitespace-nowrap">
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#C9BEAA]" />0
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#EAB308]" />1
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#D97706]" />2–3
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#BE123C]" />4+
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
