export async function bitmap(name: string) {
  const r = await fetch('assets/' + name)
  if (!r.ok) throw Error(name)
  return createImageBitmap(await r.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })
}
export function surface(n = 1024) {
  const c = document.createElement('canvas')
  c.width = c.height = n
  return c.getContext('2d')!
}
const full = `
struct V{@builtin(position) p:vec4f,@location(0) uv:vec2f}
@vertex fn vs(@builtin(vertex_index) i:u32)->V{
 let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));return V(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0,1),uv);}
@group(0) @binding(0) var s:sampler;
@group(0) @binding(1) var t:texture_2d<f32>;`
function mipmaps(
  device: GPUDevice,
  texture: GPUTexture,
  format: GPUTextureFormat,
) {
  const module = device.createShaderModule({
    code:
      full +
      '@fragment fn fs(v:V)->@location(0) vec4f{return textureSampleLevel(t,s,v.uv,0.);}',
  })
  const pipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module },
    fragment: { module, targets: [{ format }] },
  })
  const sampler = device.createSampler({
    minFilter: 'linear',
    magFilter: 'linear',
  })
  const enc = device.createCommandEncoder()
  for (let i = 0; i < texture.depthOrArrayLayers; i++) {
    const view = (level: number) =>
      texture.createView({
        dimension: '2d',
        format,
        baseArrayLayer: i,
        arrayLayerCount: 1,
        baseMipLevel: level,
        mipLevelCount: 1,
      })
    for (let j = 1; j < texture.mipLevelCount; j++) {
      const pass = enc.beginRenderPass({
        colorAttachments: [
          { view: view(j), loadOp: 'clear', storeOp: 'store' },
        ],
      })
      pass.setPipeline(pipe)
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: sampler },
            { binding: 1, resource: view(j - 1) },
          ],
        }),
      )
      pass.draw(3)
      pass.end()
    }
  }
  device.queue.submit([enc.finish()])
}
// Smooth value noise with 64 cells across, evaluated once on the GPU.
export function uploadNoise(device: GPUDevice) {
  const texture = device.createTexture({
    size: [1024, 1024],
    format: 'r16float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  const module = device.createShaderModule({
    code: `
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 return vec4f(f32((i<<1u)&2u)*2.-1.,f32(i&2u)*2.-1.,0.,1.);}
fn hash(c:vec2f)->f32{let p=c-64.*floor(c/64.);
 var q=fract(vec3f(p.xyx)*vec3f(.1031,.103,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
@fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f{
 let q=p.xy/16.;let i=floor(q);let f=fract(q);let u=f*f*f*(f*(f*6.-15.)+10.);
 return vec4f(mix(mix(hash(i),hash(i+vec2f(1,0)),u.x),mix(hash(i+vec2f(0,1)),hash(i+1.),u.x),u.y));}`,
  })
  const pipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module },
    fragment: { module, targets: [{ format: 'r16float' }] },
  })
  const enc = device.createCommandEncoder()
  const pass = enc.beginRenderPass({
    colorAttachments: [
      { view: texture.createView(), loadOp: 'clear', storeOp: 'store' },
    ],
  })
  pass.setPipeline(pipe)
  pass.draw(3)
  pass.end()
  device.queue.submit([enc.finish()])
  return texture
}
const usage = () =>
  GPUTextureUsage.COPY_DST |
  GPUTextureUsage.TEXTURE_BINDING |
  GPUTextureUsage.RENDER_ATTACHMENT
// Colour layers are sRGB, so filtering and mipmaps happen on linear values.
export function upload(
  device: GPUDevice,
  images: (HTMLCanvasElement | ImageBitmap)[],
  color: boolean,
) {
  const { width, height } = images[0]
  const format = color ? 'rgba8unorm-srgb' : 'rgba8unorm'
  const texture = device.createTexture({
    size: [width, height, images.length],
    format,
    mipLevelCount: 1 + Math.floor(Math.log2(Math.min(width, height))),
    usage: usage(),
  })
  images.forEach((source, i) => {
    device.queue.copyExternalImageToTexture(
      { source },
      { texture, origin: [0, 0, i] },
      [width, height],
    )
    if (source instanceof ImageBitmap) source.close()
  })
  mipmaps(device, texture, format)
  return texture
}
// The panorama stores colour divided by a smooth gain, with the gain in alpha.
export function uploadSky(device: GPUDevice, source: ImageBitmap) {
  const size = [source.width, source.height]
  const raw = device.createTexture({
    size,
    format: 'rgba8unorm',
    usage: usage(),
  })
  device.queue.copyExternalImageToTexture({ source }, { texture: raw }, size)
  source.close()
  const texture = device.createTexture({
    size,
    format: 'rgba16float',
    mipLevelCount: 1 + Math.floor(Math.log2(size[1])),
    usage: usage(),
  })
  const module = device.createShaderModule({
    code:
      full +
      `@fragment fn fs(v:V)->@location(0) vec4f{
 let c=textureLoad(t,vec2i(v.p.xy),0);return vec4f(pow(c.rgb,vec3f(2.2))*exp2(c.a*16.-6.),1.);}`,
  })
  const pipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module },
    fragment: { module, targets: [{ format: 'rgba16float' }] },
  })
  const enc = device.createCommandEncoder()
  const pass = enc.beginRenderPass({
    colorAttachments: [
      {
        view: texture.createView({ mipLevelCount: 1 }),
        loadOp: 'clear',
        storeOp: 'store',
      },
    ],
  })
  pass.setPipeline(pipe)
  pass.setBindGroup(
    0,
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [{ binding: 1, resource: raw.createView() }],
    }),
  )
  pass.draw(3)
  pass.end()
  device.queue.submit([enc.finish()])
  mipmaps(device, texture, 'rgba16float')
  return texture
}
// Three volumes, one per colour channel, holding first-order SH.
export function uploadProbes(device: GPUDevice, data: ArrayBuffer) {
  const size = [33, 6, 45],
    bytes = 33 * 6 * 45 * 8
  return [0, 1, 2].map((i) => {
    const texture = device.createTexture({
      size,
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
    device.queue.writeTexture(
      { texture },
      data,
      { offset: i * bytes, bytesPerRow: 33 * 8, rowsPerImage: 6 },
      size,
    )
    return texture
  })
}
