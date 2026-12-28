import {
  random,
  add,
  sub,
  unit,
  len,
  cross,
  scale,
  up,
  identity,
  type Basis,
  type V,
} from "./math";
export type Mesh = { vertices: Float32Array; indices: Uint32Array };
export const enum Shape {
  Box,
  Cylinder,
  Sphere,
  Card,
  Fern,
  Grass,
  Sprig,
  Pod,
  Athlete,
  Blade,
  Litter,
  FirWood,
  FirLeaf,
  FirWoodLow,
  FirLeafLow,
  SpruceWood,
  SpruceLeaf,
  SpruceWoodLow,
  SpruceLeafLow,
  Rock,
  RockB,
  RockC,
  Branch,
  BranchB,
  BranchC,
  Debris,
  DebrisB,
  FernWide,
  FernSmall,
  DryGrass,
  DryGrassSmall,
  // Sculpted equipment (tools/bake/sculpt.py); each near mesh precedes its far one.
  GunMetal,
  GunMetalFar,
  GunRubber,
  GunRubberFar,
  GunSteel,
  GunSteelFar,
  GunAccent,
  GunAccentFar,
  GunLoader,
  GunLoaderFar,
  HandRight,
  HandRightFar,
  GuardRight,
  GuardRightFar,
  HandLeft,
  HandLeftFar,
  GuardLeft,
  GuardLeftFar,
  HandOpen,
  HandOpenFar,
  GuardOpen,
  GuardOpenFar,
  Helmet,
  HelmetFar,
  HelmetLens,
  HelmetLensFar,
  HelmetSeal,
  HelmetSealFar,
  HelmetBadge,
  HelmetBadgeFar,
  Pods,
  PodsFar,
  Harness,
  HarnessFar,
  Armband,
  ArmbandFar,
  Sleeve,
  Gauntlet,
  Cuff,
  Piping,
  PodTube,
}
export const STRIDE = 28;
export type Item = {
  shape: Shape;
  p: V;
  r: number;
  data: number[];
  center?: V;
  lod?: { shape: Shape; distance: number };
  // Small plants fade to a lighter mesh that sits on the same spot.
  thin?: { shape: Shape; distance: number };
  palette?: number;
  // Casts a shadow without being drawn: the player's own body.
  ghost?: boolean;
  shadow: boolean;
  range: number;
};
export class Scene {
  items: Item[] = [];
  view = false;
  bones: number[] = [];
  put(
    shape: Shape,
    p: V,
    size: V,
    color: number,
    mat = 0,
    b: Basis = identity,
    rough = 0.76,
    seed = 0,
    shadow = true,
    range = 120,
  ) {
    const data = [
      ...scale(b[0], size[0]),
      mat,
      ...scale(b[1], size[1]),
      rough,
      ...scale(b[2], size[2]),
      seed,
      ...p,
      +this.view,
      (color >> 16) / 255,
      ((color >> 8) & 255) / 255,
      (color & 255) / 255,
      // Tells the shader how to unwrap planks and round their edges.
      shape === Shape.Box ? 1 : shape === Shape.Cylinder ? 2 : 0,
      0,
      0,
      0,
      0,
      // Displacement since the previous frame, then the dithered fade.
      0,
      0,
      0,
      1,
    ];
    const item: Item = {
      shape,
      p,
      r: Math.max(...size) * (shape >= Shape.Fern ? 1.3 : 0.88),
      data,
      shadow: shadow && !this.view,
      range,
    };
    this.items.push(item);
    return item;
  }
  beam(
    a: V,
    b: V,
    w: number,
    color: number,
    mat = 0,
    h = w,
    rough = 0.7,
    shape = Shape.Cylinder,
  ) {
    const y = unit(sub(b, a)),
      x = unit(cross(y, Math.abs(y[1]) > 0.99 ? [0, 0, 1] : up));
    return this.put(
      shape,
      scale(add(a, b), 0.5),
      [w, len(sub(b, a)), h],
      color,
      mat,
      [x, y, cross(x, y)],
      rough,
    );
  }
}
function grid(
  sx: number,
  sy: number,
  fn: (u: number, v: number) => number[],
  out = { v: [] as number[], i: [] as number[] },
) {
  const offset = out.v.length / 8;
  for (let y = 0; y <= sy; y++)
    for (let x = 0; x <= sx; x++) {
      out.v.push(...fn(x / sx, y / sy));
      const a = offset + y * (sx + 1) + x;
      if (x < sx && y < sy)
        out.i.push(a, a + 1, a + sx + 1, a + 1, a + sx + 2, a + sx + 1);
    }
  return out;
}
function mesh(m: ReturnType<typeof grid>): Mesh {
  return { vertices: new Float32Array(m.v), indices: new Uint32Array(m.i) };
}
function box(card = false) {
  const m = { v: [] as number[], i: [] as number[] };
  for (const n of (card
    ? [[0, 0, 1]]
    : [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 0, 1],
        [0, 0, -1],
        [0, 1, 0],
        [0, -1, 0],
      ]) as V[]) {
    const x = cross(n[1] ? [0, 0, -1] : up, n),
      y = cross(n, x);
    grid(
      1,
      1,
      (u, v) => [
        ...add(
          scale(n, card ? 0 : 0.5),
          add(scale(x, u - 0.5), scale(y, 0.5 - v)),
        ),
        ...n,
        u,
        v,
      ],
      m,
    );
  }
  return mesh(m);
}
function spindle(type: number) {
  const cylinder = type === 0;
  const ring = [
    [0, -0.5, 0, -1],
    [0.48, -0.5, 0, -1],
    [0.5, -0.48, 1, 0],
    [0.5, 0.48, 1, 0],
    [0.48, 0.5, 0, 1],
    [0, 0.5, 0, 1],
  ];
  return mesh(
    grid(cylinder ? 20 : 18, cylinder ? 5 : 12, (u, v) => {
      const a = u * Math.PI * 2,
        s = Math.sin(a),
        c = Math.cos(a),
        t = (v - 0.5) * Math.PI;
      const [r, y, n, h] = cylinder
        ? ring[Math.round(v * 5)]
        : [0.5 * Math.cos(t), 0.5 * Math.sin(t), Math.cos(t), Math.sin(t)];
      const wide = type === 2 ? 1 + 0.32 * y : 1;
      return [
        s * r * wide,
        y,
        c * r * wide,
        ...unit([s * n, h, c * n]),
        u,
        1 - v,
      ];
    }),
  );
}
async function load(name: string): Promise<Mesh> {
  const a = new Float32Array(
    await (await fetch("assets/" + name + ".mesh")).arrayBuffer(),
  );
  const end = 1 + 8 * a[0];
  return { vertices: a.slice(1, end), indices: new Uint32Array(a.slice(end)) };
}
// A clump shares one draw and one transform across many tiny ground shoots.
async function clump() {
  const { vertices, indices } = await load("grass_medium_0111");
  const out = { v: [] as number[], i: [] as number[] },
    rnd = random(714);
  for (let j = 0; j < 10; j++) {
    const a = rnd() * 6.28,
      dx = (rnd() - 0.5) * 0.105,
      dz = (rnd() - 0.5) * 0.105,
      h = 0.52 + rnd() * 0.67;
    const base = out.v.length / 8;
    for (let i = 0; i < vertices.length; i += 8) {
      const [x, y, z, nx, ny, nz, u, v] = vertices.subarray(i, i + 8);
      out.v.push(
        x * Math.cos(a) + z * Math.sin(a) + dx,
        y * h,
        z * Math.cos(a) - x * Math.sin(a) + dz,
        nx,
        ny,
        nz,
        u,
        v,
      );
    }
    for (const i of indices) out.i.push(base + i);
  }
  return mesh(out);
}
export async function shapes() {
  return Promise.all([
    box(),
    spindle(0),
    spindle(1),
    box(true),
    load("fern_022"),
    load("grass_medium_014"),
    clump(),
    spindle(2),
    load("athlete"),
    ...groundMeshes(),
    ...["fir", "spruce"].flatMap((name) =>
      [0, 1].flatMap((i) =>
        ["wood", "leaf"].map((part) => load(name + i + part)),
      ),
    ),
    ...[
      "rock0",
      "rock1",
      "rock2",
      "branch0",
      "branch1",
      "branch2",
      "debris0",
      "debris1",
      "fern_a",
      "fern_b",
      "grass_dry",
      "grass_dry_low",
    ].map(load),
    ...sculpted.flatMap((name) => [load(name), load(name + "-far")]),
    ...held.map(load),
  ]);
}

// Same order as the enum above.
const sculpted = [
  "gun-metal",
  "gun-rubber",
  "gun-steel",
  "gun-accent",
  "gun-loader",
  "hand-right",
  "guard-right",
  "hand-left",
  "guard-left",
  "hand-open",
  "guard-open",
  "helmet",
  "helmet-lens",
  "helmet-seal",
  "helmet-badge",
  "pods",
  "harness",
  "armband",
];
const held = ["sleeve", "gauntlet", "cuff", "piping", "pod"];
function groundMeshes(): Mesh[] {
  const blades = { v: [] as number[], i: [] as number[] },
    rng = random(38);
  for (let i = 0; i < 52; i++) {
    const a = rng() * 6.28,
      x = rng() - 0.5,
      z = rng() - 0.5,
      h = 0.26 + rng() * 0.74,
      r = 0.04 + rng() * 0.32,
      w = 0.007 + rng() * 0.008;
    grid(
      1,
      3,
      (u, v) => {
        const bend = r * v * v;
        return [
          x + bend * Math.sin(a) + (u - 0.5) * w * (1.05 - v) * Math.cos(a),
          v * h,
          z + bend * Math.cos(a) - (u - 0.5) * w * (1.05 - v) * Math.sin(a),
          Math.sin(a),
          0.5 + v,
          Math.cos(a),
          u,
          v,
        ];
      },
      blades,
    );
  }
  // Curled leaf litter, twigs and needles, batched by patch.
  const litter = { v: [] as number[], i: [] as number[] };
  for (let i = 0; i < 64; i++) {
    const angle = rng() * Math.PI * 2,
      x = rng() - 0.5,
      z = rng() - 0.5,
      h = rng() * 0.008;
    const twig = i % 5 === 0,
      w = twig ? 0.003 : 0.008 + rng() * 0.01,
      l = twig ? 0.066 + rng() * 0.094 : 0.025 + rng() * 0.04;
    const c = Math.cos(angle),
      s = Math.sin(angle),
      shade = rng();
    grid(
      2,
      2,
      (u, v) => {
        const along = (v - 0.5) * l,
          across = (u - 0.5) * w * (twig ? 1 : 1 - 0.93 * Math.abs(v * 2 - 1));
        const lift = twig ? 0.004 : Math.abs(u - 0.5) * 0.009 + 0.008 * v * v;
        return [
          x + c * along - s * across,
          h + lift,
          z + s * along + c * across,
          -s * (0.5 - u),
          0.8,
          c * (0.5 - u),
          shade,
          twig ? 0 : u,
        ];
      },
      litter,
    );
  }
  return [mesh(blades), mesh(litter)];
}
