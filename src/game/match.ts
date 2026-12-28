import {
  type V,
  add,
  sub,
  unit,
  direction,
  len,
  scale,
  damp,
  clamp,
} from '../engine/math'
import { move, trace, trajectory, type Box } from '../engine/physics'
import { Tactics, decide } from './tactics'
import { Navigation } from '../engine/navigation'
export type Controls = { keys: Set<string>; fire: boolean; aim: boolean }
export type Options = { duration: number; difficulty: number; velocity: number }
export type Ball = { p: V; v: V; owner: Player }
export type Event = {
  kind:
    | 'fire'
    | 'hit'
    | 'step'
    | 'reload'
    | 'out'
    | 'point'
    | 'dive'
    | 'land'
    | 'rise'
  p: V
  player: Player
  normal?: V
  material?: number
  target?: Player
}
const names = [
  '나',
  'Mason',
  'Reed',
  'Cole',
  'Hayes',
  'Brooks',
  'Carter',
  'Quinn',
  'Blake',
  'Stone',
]
export const DIVE = 0.95
export class Player {
  p: V = [0, 0, 0]
  v: V = [0, 0, 0]
  yaw = 0
  pitch = 0
  eye = 1.6
  stride = 0
  cycle = 0
  lowerYaw = 0
  gait = 0
  recoilVelocity = 0
  recoil = 0
  landing = 0
  landingVelocity = 0
  speed = 0
  ammo = 100
  reserve = 300
  reload = 0
  cool = 0
  kick = 0
  sprint = 0
  // Lying down: the wish, the eased pose and what is left of a dive.
  down = false
  prone = 0
  dive = 0
  bodyYaw = 0
  heldLow = false
  ads = 0
  energy = 1
  out = false
  outAt = -Infinity
  impact: V = [0, 0, 0]
  tags = 0
  shots = 0
  aliveTime = 0
  route: V[] = []
  think = 0
  reaction = 0
  target?: Player
  search = 0
  lastSeen?: V
  brain: Tactics
  constructor(public id: number) {
    this.brain = new Tactics(id % 5)
  }
  get name() {
    return names[this.id]
  }
  get team() {
    return this.id < 5 ? 0 : 1
  }
  get head() {
    return add(this.p, [0, this.eye, 0])
  }
  get forward() {
    return direction(this.yaw, this.pitch)
  }
  // A dive needs momentum and breath; without them the player just lies down.
  dash(dir?: V) {
    if (this.down || this.v[1] !== 0) return false
    this.down = true
    if (!dir || len(dir) < 0.5 || this.energy < 0.16) return false
    this.energy -= 0.16
    this.dive = DIVE
    this.v = [dir[0] * 5.9, 2.5, dir[2] * 5.9]
    return true
  }
  stance(height: number, rate: number, dt: number) {
    this.prone = damp(this.prone, this.down ? 1 : 0, this.down ? 9 : 5.5, dt)
    this.eye = damp(
      this.eye,
      this.down ? 0.4 : height,
      this.down ? 8 : this.prone > 0.05 ? 5.5 : rate,
      dt,
    )
  }
  // The legs trail behind the head, so a prone body is a row of low volumes.
  get parts(): Box[] {
    if (this.prone < 0.35) return [this.box]
    const back = direction(this.bodyYaw + Math.PI)
    return [
      this.box,
      ...[0.52, 1.02].map((d) => ({
        p: add(this.p, [back[0] * d, 0.16, back[2] * d]),
        half: [0.23, 0.16, 0.23] as V,
        material: 14,
      })),
    ]
  }
  get box(): Box {
    return {
      p: add(this.p, [0, (this.eye + 0.16) / 2, 0]),
      half: [0.255, (this.eye + 0.16) / 2, 0.225],
      material: 14,
    }
  }
}
const gravity = 9.81,
  drag = 0.016
export class Match {
  players = Array.from({ length: 10 }, (_, i) => new Player(i))
  hero = this.players[0]
  balls: Ball[] = []
  score = [0, 0]
  round = 1
  remaining = 0
  phase: 'ready' | 'live' | 'point' | 'over' = 'ready'
  delay = 0
  winner = -1
  clock = 0
  nav: Navigation
  onEvent = (e: Event) => {}
  constructor(
    public boxes: Box[],
    public options: Options,
  ) {
    this.nav = new Navigation(boxes, 14, 20)
    this.reset()
  }
  reset() {
    this.remaining = this.options.duration
    this.phase = 'ready'
    this.delay = 3
    this.balls = []
    for (const a of this.players) {
      const s = a.team ? -1 : 1
      Object.assign(a, new Player(a.id), { tags: a.tags, shots: a.shots })
      a.target = undefined
      a.lastSeen = undefined
      a.p = [
        [0, -9, 9, -2.65, 2.65][a.id % 5] * s,
        0,
        s * (a.id % 5 === 0 ? 19.4 : 16.25),
      ]
      a.yaw = a.team ? Math.PI : 0
      a.think = Math.random() * 0.2
    }
  }
  count(team: number) {
    return this.players.filter((a) => a.team === team && !a.out).length
  }
  private shoot(a: Player, dir: V) {
    if (a.cool > 0 || a.reload > 0 || !a.ammo) return
    a.cool = 0.117
    a.kick = 1
    a.recoilVelocity += 22
    a.shots++
    a.ammo--
    const p = add(a.head, [0, -0.065, 0])
    this.balls.push({ p, v: scale(dir, this.options.velocity), owner: a })
    for (const listener of this.players) {
      if (listener.team === a.team || listener.out || listener === this.hero)
        continue
      const dist = len(sub(listener.p, p))
      if (dist < 25) {
        const uncertainty = 1.1 + dist * 0.16
        listener.brain.noise = add(p, [
          (Math.random() - 0.5) * uncertainty,
          0,
          (Math.random() - 0.5) * uncertainty,
        ])
        listener.brain.noiseTime = 2.7
      }
    }
    this.onEvent({ kind: 'fire', player: a, p })
  }
  private refill(a: Player) {
    if (!a.reload && a.reserve && a.ammo < 100) {
      a.reload = 1.75
      this.onEvent({ player: a, p: a.head, kind: 'reload' })
    }
  }
  private rise(a: Player) {
    a.down = false
    this.onEvent({ kind: 'rise', player: a, p: a.p })
  }
  private human(a: Player, input: Controls, dt: number) {
    const down = (k: string) => input.keys.has(k)
    const x = +down('KeyD') - +down('KeyA'),
      z = +down('KeyW') - +down('KeyS')
    const low = down('KeyC') || down('ControlLeft')
    const run =
      down('ShiftLeft') &&
      z > 0 &&
      !low &&
      !a.down &&
      a.prone < 0.3 &&
      !input.aim &&
      !input.fire &&
      a.energy > (a.sprint > 0.45 ? 0.01 : 0.24)
    a.energy = clamp(a.energy + (run ? -0.14 : 0.1) * dt)
    a.ads = damp(a.ads, input.aim && !a.reload ? 1 : 0, 14, dt)
    a.sprint = damp(a.sprint, run ? 1 : 0, 9, dt)
    const dir = unit(
      add(scale(direction(a.yaw), z), scale(direction(a.yaw + Math.PI / 2), x)),
    )
    const pressed = low && !a.heldLow
    a.heldLow = low
    if (down('KeyX')) {
      input.keys.delete('KeyX')
      if (a.down && a.dive <= 0) this.rise(a)
      else if (!a.down) {
        if (a.dash(x || z ? dir : undefined))
          this.onEvent({ kind: 'dive', player: a, p: a.p })
      }
    } else if (
      a.down &&
      a.dive <= 0 &&
      (down('Space') || pressed || (down('ShiftLeft') && z > 0))
    ) {
      input.keys.delete('Space')
      this.rise(a)
    }
    a.stance(low ? 1.04 : 1.61, 13, dt)
    const speed = a.prone > 0.4 ? 0.95 : low ? 1.95 : run ? 6.6 : input.aim ? 2.6 : 4.25
    if (a.dive <= 0)
      for (const i of [0, 2]) a.v[i] = damp(a.v[i], dir[i] * speed, 13, dt)
    if (down('Space') && a.prone < 0.2 && a.p[1] === 0 && a.v[1] === 0 && !low) {
      a.v[1] = 4.5
      input.keys.delete('Space')
    }
    if (down('KeyR') || !a.ammo) this.refill(a)
    if (input.fire && a.sprint < 0.42) {
      const r = (0.006 + 0.0013 * a.speed) * (1 - 0.55 * a.ads) *
        (a.dive > 0 ? 4 : 1 - 0.35 * a.prone)
      this.shoot(
        a,
        direction(
          a.yaw + (Math.random() - 0.5) * r,
          a.pitch + 0.008 + (Math.random() - 0.5) * r,
        ),
      )
    }
  }
  private bot(a: Player, dt: number) {
    decide(
      a,
      dt,
      this.players,
      this.nav,
      this.boxes,
      this.options.difficulty,
      this.remaining,
      this.options.velocity,
      (dir) => this.shoot(a, dir),
      () => this.onEvent({ kind: 'dive', player: a, p: a.p }),
    )
    if (!a.ammo) this.refill(a)
  }
  private projectile(ball: Ball, dt: number) {
    const { velocity, delta } = trajectory(ball.v, dt, drag, gravity)
    const candidates = this.players.filter((p) => !p.out && p !== ball.owner)
    const owners: Player[] = [],
      body: Box[] = []
    for (const a of candidates)
      for (const part of a.parts) {
        owners.push(a)
        body.push(part)
      }
    const wall = trace(ball.p, delta, this.boxes, 0.009),
      contact = trace(ball.p, delta, body, 0.009)
    const hit = contact && (!wall || contact.t < wall.t) ? contact : wall
    if (hit) {
      const p = add(ball.p, scale(delta, hit.t))
      const target = owners[body.indexOf(hit.box)]
      if (target && target.team !== ball.owner.team) {
        target.out = true
        target.impact = p
        target.outAt = this.clock
        ball.owner.tags++
        this.onEvent({ p, kind: 'out', player: ball.owner, target })
      }
      this.onEvent({
        p,
        kind: 'hit',
        player: ball.owner,
        material: hit.box.material,
        normal: hit.n,
        target,
      })
      return false
    }
    ball.p = add(ball.p, delta)
    ball.v = velocity
    return len(ball.p) < 62
  }
  // In a dive the body follows the leap; on the ground it follows the eyes.
  private align(a: Player, dt: number) {
    if (a.prone < 0.04) {
      a.bodyYaw = a.yaw
      return
    }
    const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x))
    let goal = a.yaw
    if (a.dive > 0) {
      const leap = wrap(Math.atan2(a.v[0], -a.v[2]) - a.yaw)
      if (Math.cos(leap) > -0.2) goal = a.yaw + clamp(leap, -1.15, 1.15)
    }
    const off = wrap(goal - a.bodyYaw)
    a.bodyYaw += off * (1 - Math.exp(-(a.dive > 0 ? 9 : 4.5) * dt))
    a.bodyYaw = a.yaw + clamp(wrap(a.bodyYaw - a.yaw), -1.3, 1.3)
  }
  // Slide forward when there is a wall where the legs should lie.
  private settle(a: Player) {
    const back = direction(a.bodyYaw + Math.PI)
    for (const d of [0.62, 1.2]) {
      const at: V = [a.p[0] + back[0] * d, a.p[1], a.p[2] + back[2] * d]
      const q: V = [...at]
      move(q, [0, 0, 0], 0, this.boxes, 0.17, 0.35)
      a.p[0] += (q[0] - at[0]) * 0.5
      a.p[2] += (q[2] - at[2]) * 0.5
    }
    move(a.p, [0, 0, 0], 0, this.boxes, 0.31, a.eye + 0.15)
  }
  step(dt: number, input: Controls) {
    this.clock += dt
    if (this.phase === 'over') return
    if (this.phase !== 'live') {
      this.delay -= dt
      if (this.delay <= 0) {
        if (this.phase === 'ready') this.phase = 'live'
        else if (Math.max(...this.score) >= 2 || this.round === 3)
          this.phase = 'over'
        else {
          this.round++
          this.reset()
        }
      }
      return
    }
    this.remaining -= dt
    for (const a of this.players) {
      if (a.out) continue
      a.aliveTime += dt
      a.cool -= dt
      a.kick *= Math.exp(-16 * dt)
      a.recoilVelocity += (-980 * a.recoil - 39 * a.recoilVelocity) * dt
      a.recoil += a.recoilVelocity * dt
      a.landingVelocity += (-210 * a.landing - 23 * a.landingVelocity) * dt
      a.landing += a.landingVelocity * dt
      if (a.reload > 0) {
        a.reload = Math.max(0, a.reload - dt)
        if (a.reload === 0) {
          const n = Math.min(100 - a.ammo, a.reserve)
          a.reserve -= n
          a.ammo += n
        }
      }
      if (a === this.hero) this.human(a, input, dt)
      else this.bot(a, dt)
      if (a.dive > 0) {
        a.dive -= dt
        // Clothes on dirt: the slide dies out quickly.
        if (a.v[1] === 0)
          for (const i of [0, 2]) a.v[i] = damp(a.v[i], 0, 5.2, dt)
      }
      this.align(a, dt)
      a.v[1] -= 13 * dt
      const before: V = [...a.p]
      for (const b of this.players) {
        if (a === b || b.out) continue
        const x = a.p[0] - b.p[0],
          z = a.p[2] - b.p[2],
          d = Math.hypot(x, z)
        if (d >= 0.68 || !d) continue
        const separation = ((0.68 - d) * 0.5) / d
        a.p[0] += x * separation
        a.p[2] += z * separation
        if (a !== this.hero && d < 0.61) {
          a.p[0] -= (z * 0.012) / d
          a.p[2] += (x * 0.012) / d
        }
      }
      const vertical = a.v[1]
      move(a.p, a.v, dt, this.boxes, 0.31, a.eye + 0.15)
      if (vertical < -1.8 && a.v[1] === 0) a.landingVelocity += vertical * 0.31
      if (a.dive > 0 && vertical < -0.9 && a.v[1] === 0)
        this.onEvent({ kind: 'land', player: a, p: a.p })
      if (a.prone > 0.3) this.settle(a)
      const d = sub(a.p, before)
      d[1] = 0
      a.speed = damp(a.speed, len(d) / dt, 12, dt)
      const prev = a.stride
      const bearing = Math.atan2(d[0], -d[2]) - a.yaw
      const reverse = Math.cos(bearing) < -0.18
      const heading = reverse ? bearing + Math.PI : bearing
      const relative =
        len(d) > 0.001
          ? clamp(Math.atan2(Math.sin(heading), Math.cos(heading)), -1.28, 1.28)
          : 0
      a.gait = damp(a.gait, clamp(a.speed / 1.28), 12, dt)
      a.lowerYaw = damp(a.lowerYaw, relative, 10, dt)
      const strideLength = 1.61 + 1.04 * clamp((a.speed - 1.7) / 1.4)
      a.cycle += (len(d) * (reverse ? -1 : 1)) / strideLength
      a.stride += (len(d) * Math.PI * 2) / strideLength
      if (
        Math.floor(prev / Math.PI) !== Math.floor(a.stride / Math.PI) &&
        a.v[1] === 0
      )
        this.onEvent({ p: a.p, player: a, kind: 'step' })
    }
    this.balls = this.balls.filter((b) => this.projectile(b, dt))
    const first = this.count(0),
      second = this.count(1)
    if (!first || !second || this.remaining <= 0) {
      this.winner = first === second ? -1 : first > second ? 0 : 1
      if (this.winner >= 0) this.score[this.winner]++
      this.phase = 'point'
      this.delay = 3.2
      this.balls = []
      this.onEvent({ kind: 'point', player: this.hero, p: this.hero.p })
    }
  }
}
