import { Post } from './post'
import common from './common.wgsl?raw'
import source from './world.wgsl?raw'
import { basis, turn, sub, dot, unit, type Camera, type V } from './math'
import { type Item, type Scene, Shape, shapes, STRIDE } from './geometry'
import { upload, uploadNoise, uploadProbes, uploadSky } from './textures'
const max = 60000
// Half extent in metres of the shadow cascade that follows the camera.
const NEAR = 12.5
const FAR = 31
// Palettes of the previous frame live after the current ones.
const BONES = 384
type Batch = {
  index: GPUBuffer
  vertex: GPUBuffer
  count: number
  items: { item: Item; fade: number }[]
  casters: Item[]
}
type Surfaces = {
  sky: ImageBitmap
  probes: ArrayBuffer
  bigA: ImageBitmap[]
  bigB: ImageBitmap[]
  smallA: (ImageBitmap | HTMLCanvasElement)[]
  smallB: (ImageBitmap | HTMLCanvasElement)[]
}
export class Renderer {
  private constructor(
    private canvas: HTMLCanvasElement,
    private device: GPUDevice,
    private context: GPUCanvasContext,
  ) {}
  private batches: Batch[] = []
  private data = new Float32Array(STRIDE * max)
  private buffer!: GPUBuffer
  private uniform!: GPUBuffer
  private bones!: GPUBuffer
  private depth?: GPUTexture
  private shadow?: GPUTexture
  private compare!: GPUSampler
  private globals!: GPUBindGroup
  private light!: GPUBindGroup
  private lightLayout!: GPUBindGroupLayout
  private post!: Post
  private main!: GPURenderPipeline
  private decal!: GPURenderPipeline
  private pre!: GPURenderPipeline
  private suns!: GPURenderPipeline[]
  private sky!: GPURenderPipeline
  private frame = 0
  private old?: { eye: V; axes: V[]; t: number; ratio: number; time: number }
  private jitter = [0, 0]
  private lastItems: Item[] = []
  private lastBones = new Float32Array(BONES * 16)
  instances = 0
  scale = 1
  quality = 1
  static async create(canvas: HTMLCanvasElement, bitmaps: Promise<Surfaces>) {
    const adapter = await navigator.gpu?.requestAdapter({
      powerPreference: 'high-performance',
    })
    const context = canvas.getContext('webgpu')
    if (!adapter || !context)
      throw Error(
        'WebGPU is unavailable. Open the game in Chrome with graphics acceleration, on localhost or HTTPS.',
      )
    const device = await adapter.requestDevice()
    const r = new Renderer(canvas, device, context)
    device.pushErrorScope('validation')
    const module = device.createShaderModule({
      // Branches depend on flat inputs only, so derivatives stay well defined.
      code: 'diagnostic(off,derivative_uniformity);' + common + source,
    })
    const errors = (await module.getCompilationInfo()).messages.filter(
      (m) => m.type === 'error',
    )
    if (errors.length)
      throw Error(errors.map((m) => m.lineNum + ': ' + m.message).join('\n'))
    const [surfaces, meshes, skin] = await Promise.all([
      bitmaps,
      shapes(),
      fetch('assets/athlete.skin').then((r) => r.arrayBuffer()),
    ])
    const sky = uploadSky(device, surfaces.sky).createView()
    const textures = [
      upload(device, surfaces.bigA, true),
      upload(device, surfaces.bigB, false),
      upload(device, surfaces.smallA, true),
      upload(device, surfaces.smallB, false),
    ].map((t) => t.createView({ dimension: '2d-array' }))
    const probes = uploadProbes(device, surfaces.probes)
    const noise = uploadNoise(device).createView()
    const tiled = device.createSampler({
      minFilter: 'linear',
      magFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'repeat',
    })
    const format = navigator.gpu.getPreferredCanvasFormat()
    context.configure({ device, format, alphaMode: 'opaque' })
    function buffer(size: number, usage: number) {
      return device.createBuffer({
        size,
        usage: usage | GPUBufferUsage.COPY_DST,
      })
    }
    r.batches = meshes.map((m) => {
      const vertex = buffer(m.vertices.byteLength, GPUBufferUsage.VERTEX)
      const index = buffer(m.indices.byteLength, GPUBufferUsage.INDEX)
      device.queue.writeBuffer(vertex, 0, m.vertices.buffer as ArrayBuffer)
      device.queue.writeBuffer(index, 0, m.indices.buffer as ArrayBuffer)
      return { vertex, index, count: m.indices.length, items: [], casters: [] }
    })
    r.buffer = buffer(r.data.byteLength, GPUBufferUsage.VERTEX)
    r.uniform = buffer(512, GPUBufferUsage.UNIFORM)
    const weights = buffer(skin.byteLength, GPUBufferUsage.STORAGE)
    device.queue.writeBuffer(weights, 0, skin)
    r.bones = buffer(BONES * 2 * 64, GPUBufferUsage.STORAGE)
    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
      frag = GPUShaderStage.FRAGMENT
    const texture = (
      binding: number,
      viewDimension: GPUTextureViewDimension,
    ): GPUBindGroupLayoutEntry => ({
      binding,
      visibility: frag,
      texture: { viewDimension },
    })
    const globals = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: both, buffer: {} },
        { binding: 1, visibility: frag, sampler: {} },
        ...[2, 3, 4, 5].map((i) => texture(i, '2d-array')),
        texture(6, '2d'),
        ...[7, 8, 9].map((i) => texture(i, '3d')),
        { binding: 10, visibility: frag, sampler: {} },
        ...[11, 12].map((binding) => ({
          binding,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'read-only-storage' as const },
        })),
        texture(13, '2d'),
        { binding: 14, visibility: frag, sampler: {} },
      ],
    })
    r.lightLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: frag,
          texture: { sampleType: 'depth', viewDimension: '2d-array' },
        },
        { binding: 1, visibility: frag, sampler: { type: 'comparison' } },
      ],
    })
    const filter = {
      minFilter: 'linear',
      magFilter: 'linear',
      mipmapFilter: 'linear',
    } as const
    r.compare = device.createSampler({ ...filter, compare: 'less-equal' })
    r.globals = device.createBindGroup({
      layout: globals,
      entries: [
        { buffer: r.uniform },
        device.createSampler({
          ...filter,
          addressModeU: 'repeat',
          addressModeV: 'repeat',
          maxAnisotropy: 8,
        }),
        ...textures,
        sky,
        ...probes.map((p) => p.createView()),
        device.createSampler(filter),
        { buffer: weights },
        { buffer: r.bones },
        noise,
        tiled,
      ].map((resource, binding) => ({ binding, resource })),
    })
    const buffers: GPUVertexBufferLayout[] = [
      {
        arrayStride: 32,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x2' },
        ],
      },
      {
        arrayStride: STRIDE * 4,
        stepMode: 'instance',
        attributes: Array.from({ length: STRIDE / 4 }, (_, i) => ({
          shaderLocation: i + 3,
          format: 'float32x4',
          offset: i * 16,
        })),
      },
    ]
    const layout = device.createPipelineLayout({ bindGroupLayouts: [globals] })
    const depthStencil: GPUDepthStencilState = {
      format: 'depth24plus',
      depthWriteEnabled: true,
      depthCompare: 'less',
    }
    const targets = (
      ['rgba16float', 'rgba16float', 'rgba8unorm', 'rg16float'] as const
    ).map((format) => ({ format }))
    const sun = (entryPoint: string) =>
      device.createRenderPipelineAsync({
        layout,
        vertex: { module, entryPoint, buffers },
        fragment: { module, entryPoint: 'depthFS', targets: [] },
        depthStencil: {
          format: 'depth32float',
          depthWriteEnabled: true,
          depthCompare: 'less',
          depthBias: 2,
          depthBiasSlopeScale: 1.6,
        },
      })
    const surface = (depthCompare: GPUCompareFunction) =>
      device.createRenderPipelineAsync({
        layout: device.createPipelineLayout({
          bindGroupLayouts: [globals, r.lightLayout],
        }),
        vertex: { module, entryPoint: 'vs', buffers },
        fragment: { module, entryPoint: 'fs', targets },
        depthStencil: {
          ...depthStencil,
          depthWriteEnabled: false,
          depthCompare,
        },
      })
    ;[r.suns, r.pre, r.main, r.decal, r.sky, r.post] = await Promise.all([
      Promise.all([sun('nearVS'), sun('farVS')]),
      device.createRenderPipelineAsync({
        layout,
        vertex: { module, entryPoint: 'vs', buffers },
        fragment: {
          module,
          entryPoint: 'preFS',
          targets: targets.map((t) => ({ ...t, writeMask: 0 })),
        },
        depthStencil,
      }),
      // Only the surface kept by the prepass is lit; decals float just above it.
      surface('equal'),
      surface('less-equal'),
      device.createRenderPipelineAsync({
        layout,
        vertex: { module, entryPoint: 'skyVS' },
        fragment: { module, entryPoint: 'skyFS', targets },
        depthStencil: {
          ...depthStencil,
          depthWriteEnabled: false,
          depthCompare: 'less-equal',
        },
      }),
      Post.create(
        device,
        r.uniform,
        { 5: r.compare, 10: sky, 13: noise, 14: tiled },
        format,
      ),
    ])
    const err = await device.popErrorScope()
    if (err) throw Error(err.message)
    device.lost.then(() => canvas.dispatchEvent(new Event('gpulost')))
    return r
  }
  private resize(width: number, height: number, size: number) {
    const { canvas, device } = this
    if (this.shadow?.width !== size) {
      this.shadow?.destroy()
      this.shadow = device.createTexture({
        size: [size, size, 2],
        format: 'depth32float',
        usage:
          GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      })
      this.light = device.createBindGroup({
        layout: this.lightLayout,
        entries: [
          { binding: 0, resource: this.shadow.createView() },
          { binding: 1, resource: this.compare },
        ],
      })
    } else if (
      this.depth &&
      canvas.width === width &&
      canvas.height === height
    )
      return
    canvas.width = width
    canvas.height = height
    this.depth?.destroy()
    this.depth = device.createTexture({
      size: [width, height],
      format: 'depth24plus',
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
    this.post.resize(
      width,
      height,
      this.depth.createView(),
      this.shadow!.createView(),
    )
    this.old = undefined
  }
  private halton(i: number, base: number) {
    let f = 1,
      r = 0
    for (; i > 0; i = Math.floor(i / base)) r += (f /= base) * (i % base)
    return r
  }
  render(
    camera: Camera,
    time: number,
    scenes: Scene[],
    preview = false,
    contacts: V[] = [],
  ) {
    const { device, context } = this
    const width = preview
      ? 448
      : Math.round(
          Math.min(devicePixelRatio, 1920 / innerWidth) *
            innerWidth *
            this.scale,
        )
    const height = preview
      ? 252
      : Math.round((width * innerHeight) / innerWidth)
    const size = [1536, 2048, 3072][this.quality]
    this.resize(width, height, size)
    const { eye, yaw, pitch, fov } = camera,
      ratio = width / height,
      t = Math.tan((fov * Math.PI) / 360)
    const [x, y, z] = turn(yaw, pitch, camera.roll)
    const light: V = unit([0.61, 0.69, -0.83])
    const [lx, ly] = basis(light)
    // Snap the near cascade to whole texels so that its edges never crawl.
    const texel = (2 * NEAR) / size
    const focus: V = [eye[0] - z[0] * 7, 0, eye[2] - z[2] * 7]
    const near = [lx, ly].map((a) => Math.round(dot(focus, a) / texel) * texel)
    const n = (this.frame % 16) + 1
    this.jitter = [
      ((this.halton(n, 2) - 0.5) * 2) / width,
      ((this.halton(n, 3) - 0.5) * 2) / height,
    ]
    // A cut to another player must not blend with the previous view.
    const cut = this.old && Math.hypot(...sub(eye, this.old.eye)) > 1.5
    const old =
      this.old && !cut ? this.old : { eye, axes: [x, y, z], t, ratio, time }
    device.queue.writeBuffer(
      this.uniform,
      0,
      new Float32Array([
        ...eye,
        time,
        ...x,
        t,
        ...y,
        ratio,
        ...z,
        this.quality,
        ...light,
        width,
        ...lx,
        height,
        ...ly,
        this.frame % 4096,
        ...this.jitter,
        0,
        0,
        ...near,
        NEAR,
        0,
        ...old.eye,
        old.time,
        ...old.axes[0],
        old.t,
        ...old.axes[1],
        old.ratio,
        ...old.axes[2],
        +(!this.old || !!cut),
        ...Array.from({ length: 16 }, (_, i) =>
          contacts[i] ? [...contacts[i], 1] : [0, 0, 0, 0],
        ).flat(),
        ...(camera.visor ?? [0, 0, 0, 0]),
        ...(camera.lens ?? [0, 0, 0, 0]),
      ]),
    )
    this.old = { eye, axes: [x, y, z], t, ratio, time }
    this.frame++
    for (const batch of this.batches)
      batch.items.length = batch.casters.length = 0
    device.queue.writeBuffer(this.bones, BONES * 64, this.lastBones)
    let base = 0
    for (const scene of scenes) {
      this.lastBones.set(scene.bones, base * 16)
      base += scene.bones.length / 16
    }
    device.queue.writeBuffer(this.bones, 0, this.lastBones)
    // Match moving objects with the previous frame to obtain their motion.
    const moving = scenes.length > 1 ? scenes[scenes.length - 1].items : []
    const held = (list: Item[]) => list.filter((i) => i.data[15])
    const loose = (list: Item[]) => list.filter((i) => !i.data[15])
    for (const pick of [held, loose]) {
      const before = pick(this.lastItems)
      pick(moving).forEach((item, i) => {
        if (before[i]?.shape !== item.shape) return
        const d = sub(item.p, before[i].p)
        if (dot(d, d) < 0.36) item.data.splice(24, 3, ...d)
      })
    }
    this.lastItems = moving
    base = 0
    const detail = preview ? 0.72 : [0.6, 1.1, 1.75][this.quality]
    const reach = [0.8, 1.15, 1.6][this.quality]
    for (const scene of scenes) {
      for (const item of scene.items) {
        if (item.palette !== undefined) item.data[11] = base + item.palette
        // Shadows always use the coarse level, so they never change with distance.
        if (
          item.shadow &&
          Math.abs(item.p[0]) <= 32 &&
          Math.abs(item.p[2]) <= 32
        )
          this.batches[item.lod?.shape ?? item.shape].casters.push(item)
        if (item.ghost) continue
        const d = sub(item.p, eye),
          far = Math.sqrt(dot(d, d))
        const range = item.range < 100 ? item.range * reach : item.range
        const lod = item.lod ?? item.thin
        if (lod && far < range * 0.78) {
          // Complementary dithering keeps both levels opaque together.
          const edge = lod.distance * detail,
            band = Math.min(5, edge * 0.4)
          const k = Math.min(1, Math.max(0, (edge - far) / band + 0.5))
          if (k > 0) this.batches[item.shape].items.push({ item, fade: k })
          if (k < 1)
            this.batches[lod.shape].items.push({
              item,
              fade: k > 0 ? -k : 1,
            })
          continue
        }
        const fade = Math.min(1, (range - far) / (range * 0.22))
        if (fade > 0) this.batches[lod?.shape ?? item.shape].items.push({ item, fade })
      }
      base += scene.bones.length / 16
    }
    const limitX = Math.hypot(1, t * ratio),
      limitY = Math.hypot(1, t)
    const enc = device.createCommandEncoder()
    let offset = 0
    for (const layer of [0, 1, -1]) {
      const shadow = layer >= 0
      const pass = enc.beginRenderPass({
        colorAttachments: shadow
          ? []
          : this.post.targets.map((view) => ({
              view,
              loadOp: 'clear',
              storeOp: 'store',
            })),
        depthStencilAttachment: {
          view: shadow
            ? this.shadow!.createView({
                dimension: '2d',
                baseArrayLayer: layer,
                arrayLayerCount: 1,
              })
            : this.depth!.createView(),
          depthLoadOp: 'clear',
          depthClearValue: 1,
          depthStoreOp: 'store',
        },
      })
      pass.setBindGroup(0, this.globals)
      pass.setPipeline(shadow ? this.suns[layer] : this.pre)
      pass.setVertexBuffer(1, this.buffer)
      const draws: [Batch, number, number][] = []
      const draw = ([b, count, start]: [Batch, number, number]) => {
        pass.setVertexBuffer(0, b.vertex)
        pass.setIndexBuffer(b.index, 'uint32')
        pass.drawIndexed(b.count, count, 0, 0, start)
      }
      this.batches.forEach((b, shape) => {
        const start = offset
        const count = shadow ? b.casters.length : b.items.length
        for (let i = 0; i < count; i++) {
          const o = shadow ? b.casters[i] : b.items[i].item
          const c = o.center ?? o.p,
            r = o.r
          if (shadow) {
            // Each caster goes only to the cascades that can sample it.
            const away = Math.max(
              Math.abs(dot(c, lx) - near[0]),
              Math.abs(dot(c, ly) - near[1]),
            )
            if (layer ? away + r < NEAR * 0.84 : away - r > NEAR) continue
          } else {
            const d = sub(c, eye),
              depth = -dot(d, z)
            if (
              depth < -r ||
              Math.abs(dot(d, x)) > depth * t * ratio + r * limitX ||
              Math.abs(dot(d, y)) > depth * t + r * limitY
            )
              continue
          }
          if (offset >= max) throw Error('Instance budget exceeded')
          const at = offset++ * STRIDE
          this.data.set(o.data, at)
          this.data[at + STRIDE - 1] = shadow ? 1 : b.items[i].fade
        }
        if (offset > start) {
          draws.push([b, offset - start, start])
          // Decals lie on finished surfaces and never write depth.
          if (shape !== Shape.Card) draw(draws[draws.length - 1])
        }
      })
      if (!shadow) {
        pass.setPipeline(this.main)
        pass.setBindGroup(1, this.light)
        draws.filter(([b]) => b !== this.batches[Shape.Card]).forEach(draw)
        pass.setPipeline(this.decal)
        draws.filter(([b]) => b === this.batches[Shape.Card]).forEach(draw)
        pass.setPipeline(this.sky)
        pass.draw(3)
      }
      pass.end()
    }
    this.post.run(
      enc,
      context.getCurrentTexture().createView(),
      preview ? 0 : [0, 260, 420][this.quality],
    )
    this.instances = offset
    device.queue.writeBuffer(this.buffer, 0, this.data, 0, offset * STRIDE)
    device.queue.submit([enc.finish()])
  }
}
