import './style.css'
import { Renderer } from './engine/renderer'
import { AudioSpace } from './engine/audio'
import { type V, clamp, damp } from './engine/math'
import { woodland } from './game/arena'
import { materials } from './game/materials'
import { decorate, el } from './game/menu'
import { sound } from './game/sounds'
import { Match, type Controls } from './game/match'
import { Visuals } from './game/models'
import { HeadCam, sight } from './game/headcam'
import { hud, results, feedback, resetHUD } from './game/hud'

decorate()
const { world, boxes } = woodland()
const canvas = el<HTMLCanvasElement>('field'),
  modal = el<HTMLDialogElement>('modal')
const audio = new AudioSpace()
const input: Controls = { keys: new Set(), fire: false, aim: false }
const defaults = {
  quality: 1,
  sensitivity: 40,
  volumeLevel: 68,
  stats: 0,
  fov: 68,
  difficulty: 1,
  duration: 120,
  velocity: 84,
  muted: 0,
  helmet: 1,
  motion: 70,
}
const prefs = { ...defaults }
try {
  Object.assign(
    prefs,
    JSON.parse(localStorage.getItem('paintfield.v1') || '{}'),
  )
} catch {}
let match: Match | undefined,
  visuals = new Visuals(),
  paused = false,
  watch = 0,
  loading = false,
  panel = ''
let renderer: Renderer | undefined,
  failed = ''
let last = 0,
  lastPreview = -1,
  carry = 0,
  fps = 60,
  measure = 0
const sway: V = [0, 0, 0]
let head = new HeadCam()
function buttonIcon(id: string, icon: string, title: string) {
  const btn = el(id)
  btn.title = title
  btn.setAttribute('aria-label', title)
  btn.querySelector('use')!.setAttribute('href', '#' + icon)
}
function settings() {
  try {
    localStorage.setItem('paintfield.v1', JSON.stringify(prefs))
  } catch {}
  el('game').classList.toggle('helmet', !!prefs.helmet)
  audio.volume = prefs.muted ? 0 : prefs.volumeLevel / 100
  buttonIcon(
    'audio',
    prefs.muted || !prefs.volumeLevel ? 'muted' : 'volume',
    prefs.muted || !prefs.volumeLevel ? 'Unmute audio' : 'Mute audio',
  )
  if (renderer) {
    renderer.quality = prefs.quality
    renderer.scale = [0.69, 0.91, 1][prefs.quality]
  }
}
for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
  if (key === 'muted') continue
  const field = el<HTMLInputElement>(key)
  field.value = String(prefs[key])
  field.checked = !!prefs[key]
  const readout = () => {
    if (field.type === 'range')
      field.nextElementSibling!.textContent =
        field.value + (key === 'fov' ? '°' : key === 'velocity' ? ' m/s' : '%')
  }
  readout()
  field.oninput = () => {
    prefs[key] = field.type === 'checkbox' ? +field.checked : +field.value
    if (key === 'volumeLevel') prefs.muted = 0
    readout()
    settings()
  }
}
settings()
function show(name: string) {
  panel = name
  for (const s of modal.querySelectorAll('section')) s.hidden = s.id !== name
  el('modal').querySelector<HTMLElement>('.close')!.hidden = [
    'results',
    'pause',
  ].includes(name)
  if (!modal.open) modal.showModal()
}
function back() {
  if (panel === 'results') {
    menu()
    return
  }
  if (panel === 'pause') {
    resume()
    return
  }
  if (paused && match) show('pause')
  else modal.close()
}
let tapped = false
function clear() {
  tapped = false
  input.keys.clear()
  input.aim = input.fire = false
}
function menu() {
  match = undefined
  paused = false
  watch = 0
  clear()
  resetHUD()
  document.exitPointerLock()
  modal.close()
  el('preview').append(canvas)
  el('menu').hidden = false
  el('game').hidden = true
  lastPreview = -1
}
function pause() {
  if (!match || paused || match.phase === 'over') return
  paused = true
  clear()
  document.exitPointerLock()
  show('pause')
}
function resume() {
  paused = false
  modal.close()
  last = performance.now()
  void lock()
}
async function lock() {
  try {
    await document.body.requestPointerLock()
  } catch {
    // Embedded browsers can deny pointer lock. Relative movement still works inside the canvas.
  }
}
function fail(reason: unknown) {
  console.error(reason)
  failed = reason instanceof Error ? reason.message : String(reason)
  el('error').querySelector('p')!.textContent = failed
  if (loading || match) {
    menu()
    show('error')
  }
}
const ready = (async () => {
  await document.fonts.load('800 24px "Barlow Condensed"')
  renderer = await Renderer.create(canvas, materials())
  settings()
})().catch(fail)
canvas.addEventListener('gpulost', () =>
  fail('GPU 연결이 끊어졌습니다. 경기장을 다시 시작하세요.'),
)
async function play() {
  if (loading) return
  if (failed) {
    show('error')
    return
  }
  loading = true
  modal.close()
  audio.start()
  settings()
  el('start').querySelector('span')!.textContent = '준비 중…'
  void lock()
  await ready
  loading = false
  el('start').querySelector('span')!.textContent = '플레이'
  if (!renderer || failed) {
    document.exitPointerLock()
    show('error')
    return
  }
  match = new Match(boxes, prefs)
  const m = match
  m.onEvent = (e) => {
    sound(audio, e)
    feedback(e, m)
    if (e.kind === 'hit') visuals.hit(e, m.clock)
  }
  visuals = new Visuals()
  head = new HeadCam()
  resetHUD()
  clear()
  paused = false
  watch = 0
  carry = 0
  measure = 0
  fps = 60
  last = performance.now()
  el('game').prepend(canvas)
  el('game').hidden = false
  el('menu').hidden = true
}
function spectate() {
  if (!match || !match.hero.out) return
  for (let i = 0; i < 5; i++) {
    watch = (watch % 4) + 1
    if (!match.players[watch].out) return
  }
  watch = 0
}
el('start').onclick = el('again').onclick = play
el('resume').onclick = resume
el('retry').onclick = () => location.reload()
el('audio').onclick = () => {
  audio.start()
  if (!prefs.volumeLevel) {
    prefs.volumeLevel = 68
    const f = el<HTMLInputElement>('volumeLevel')
    f.value = '68'
    f.dispatchEvent(new Event('input'))
  } else prefs.muted = +!prefs.muted
  settings()
}
el('fullscreen').onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen()
  else await document.documentElement.requestFullscreen()
}
document.onfullscreenchange = () =>
  buttonIcon(
    'fullscreen',
    document.fullscreenElement ? 'minimize' : 'expand',
    document.fullscreenElement ? 'Exit full screen' : 'Full screen',
  )
for (const btn of document.querySelectorAll<HTMLElement>('[data-panel]'))
  btn.onclick = () => show(btn.dataset.panel!)
for (const btn of document.querySelectorAll<HTMLElement>('.back,.close'))
  btn.onclick = back
for (const btn of document.querySelectorAll<HTMLElement>('.leave'))
  btn.onclick = menu
modal.oncancel = (e) => {
  e.preventDefault()
  back()
}
modal.onclick = (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect()
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      back()
  }
}
document.onpointerlockchange = () => {
  if (!document.pointerLockElement && match && !paused) pause()
}
window.onblur = pause
window.onkeydown = (e) => {
  if (!match || modal.open) return
  if (e.code === 'Escape' || e.code === 'KeyP') {
    e.preventDefault()
    pause()
    return
  }
  if (e.code === 'Tab') {
    e.preventDefault()
    spectate()
    return
  }
  if (e.repeat && e.code === 'KeyX') return
  input.keys.add(e.code)
}
window.onkeyup = (e) => {
  if (!['KeyR', 'KeyX', 'Space'].includes(e.code)) input.keys.delete(e.code)
}
document.oncontextmenu = (e) => {
  if (match) e.preventDefault()
}
window.onmousedown = (e) => {
  if (!match || modal.open || paused) return
  if (!document.pointerLockElement) void lock()
  if (e.button === 0) tapped = input.fire = true
  if (e.button === 2) input.aim = true
}
window.onmouseup = (e) => {
  if (e.button === 0) input.fire = false
  if (e.button === 2) input.aim = false
}
window.onmousemove = (e) => {
  if (!match || paused || match.hero.out) return
  const a = match.hero,
    s = (prefs.sensitivity + 0.5) * 0.000052 * (1 - a.ads * 0.34)
  const dx = clamp(e.movementX, -240, 240) * s,
    dy = clamp(e.movementY, -240, 240) * s
  a.yaw += dx
  a.pitch = clamp(a.pitch - dy, -1.44, 1.44)
  sway[0] = clamp(sway[0] - dx * 0.065, -0.023, 0.023)
  sway[1] = clamp(sway[1] + dy * 0.062, -0.024, 0.024)
}
function loop(now: number) {
  requestAnimationFrame(loop)
  if (!renderer || document.hidden || paused || failed) return
  if (!match) {
    if (now - lastPreview > 160 || lastPreview < 0) {
      renderer.render(
        {
          eye: [-4, 2.7, 12],
          pitch: -0.08,
          yaw: 0.42 + 0.145 * Math.sin(now * 0.00021),
          fov: 60,
        },
        now * 0.001,
        [world],
        true,
      )
      lastPreview = now
    }
    return
  }
  const m = match
  if (m.phase === 'over') return
  const dt = clamp((now - last) / 1000, 0.001, 0.12)
  last = now
  carry += dt
  const step = 1 / 100,
    round = m.round
  while (carry >= step) {
    m.step(step, tapped ? { ...input, fire: true } : input)
    input.keys.delete('KeyR')
    input.keys.delete('Space')
    input.keys.delete('KeyX')
    tapped = false
    carry -= step
  }
  if (round !== m.round) {
    watch = 0
    resetHUD()
  }
  if (m.players[watch].out) spectate()
  const a = m.players[watch]
  sway[0] = damp(sway[0], 0, 10, dt)
  sway[1] = damp(sway[1], 0, 10, dt)
  const cam = head.look(a, m.clock, dt, {
    helmet: prefs.helmet,
    motion: prefs.motion / 100,
    fov: prefs.fov,
  })
  audio.listen(cam.eye, a.forward, m.clock, 1 - a.energy)
  renderer.render(
    cam,
    m.clock,
    [world, ...visuals.frame(m, a, cam, sway)],
    false,
    m.players.filter((p) => !p.out || m.clock - p.outAt < 2.15).map((p) => p.p),
  )
  hud(m, a)
  const [rx, ry] = sight(a, cam, innerWidth / innerHeight)
  el('reticle').style.translate = `${rx * 50}vw ${ry * 50}vh`
  fps = damp(fps, 1 / dt, 3, dt)
  measure += dt
  if (measure > 1.2) {
    if (prefs.quality === 1)
      renderer.scale = clamp(
        renderer.scale + (fps < 28 ? -0.06 : fps > 52 ? 0.04 : 0),
        0.76,
        1,
      )
    measure = 0
  }
  el('monitor').textContent = prefs.stats
    ? Math.round(fps) +
      ' FPS  ·  ' +
      canvas.width +
      ' × ' +
      canvas.height +
      '  ·  ' +
      renderer.instances +
      ' inst.'
    : ''
  if ((m.phase as string) === 'over') {
    document.exitPointerLock()
    clear()
    results(m)
    show('results')
  }
}
requestAnimationFrame(loop)
