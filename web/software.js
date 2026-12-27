// CPU fallback for WebViews without WebGL. It draws the same Three.js scene,
// using flat triangle colours, clipping against the near plane and a depth buffer.
import { Matrix4, Color, Frustum } from 'three'
const meshMatrix = new Matrix4(),
  model = new Matrix4(),
  instance = new Matrix4(),
  vp = new Matrix4(),
  frustum = new Frustum()
const shades = new WeakMap(),
  rgb = new Color(),
  near = 0.067
const pack = (r, g, b) => 0xff000000 | (r << 16) | (g << 8) | b
function blend(a, b, t) {
  const v = 1 - t
  return pack(
    ((a >> 16) & 255) * v + ((b >> 16) & 255) * t,
    ((a >> 8) & 255) * v + ((b >> 8) & 255) * t,
    (a & 255) * v + (b & 255) * t,
  )
}
function baked(g) {
  if (shades.has(g)) return shades.get(g)
  const { position, normal, color } = g.attributes
  const array = new Uint32Array(position.count / 3)
  for (let i = 0; i < position.count; i += 3) {
    const n = normal.array,
      o = i * 3
    const light = 0.58 + 0.59 * Math.max(0, -n[o] * 0.42 + n[o + 1] * 0.81 - n[o + 2] * 0.37)
    array[i / 3] = rgb.fromBufferAttribute(color, i).multiplyScalar(light).getHex() | 0xff000000
  }
  shades.set(g, array)
  return array
}
export class SoftwareRenderer {
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', { alpha: false })
    if (!this.ctx) throw Error('No canvas renderer')
    this.clip = new Float64Array(12)
  }
  setPixelRatio(value) {
    this.ratio = value
  }
  setSize(w, h) {
    const s = Math.min(this.ratio, Math.sqrt(380000 / (w * h)))
    this.w = this.canvas.width = Math.floor(w * s)
    this.h = this.canvas.height = Math.floor(h * s)
    this.depth = new Float32Array(this.w * this.h)
    this.frame = this.ctx.createImageData(this.w, this.h)
    this.pix = new Uint32Array(this.frame.data.buffer)
  }
  triangle(a, b, d, e, f, g, h, i, j, col, alpha) {
    const w = this.w,
      H = this.h
    d = 1 / d
    g = 1 / g
    j = 1 / j
    a = w * 0.5 * (1 + a * d)
    e = w * 0.5 * (1 + e * g)
    h = w * 0.5 * (1 + h * j)
    b = H * 0.5 * (1 - b * d)
    f = H * 0.5 * (1 - f * g)
    i = H * 0.5 * (1 - i * j)
    const x0 = Math.max(0, Math.ceil(Math.min(a, e, h))),
      x1 = Math.min(w - 1, Math.floor(Math.max(a, e, h)))
    const y0 = Math.max(0, Math.ceil(Math.min(b, f, i))),
      y1 = Math.min(H - 1, Math.floor(Math.max(b, f, i)))
    if (x0 > x1 || y0 > y1) return
    const det = (e - a) * (i - b) - (h - a) * (f - b)
    if (Math.abs(det) < 0.002) return
    const ux = (i - b) / det,
      uy = (a - h) / det,
      vx = (b - f) / det,
      vy = (e - a) / det
    const pixels = this.pix,
      depth = this.depth
    for (let y = y0; y <= y1; y++) {
      let u = ux * (x0 - a) + uy * (y - b),
        v = vx * (x0 - a) + vy * (y - b)
      for (let k = y * w + x0, end = y * w + x1; k <= end; k++, u += ux, v += vx) {
        if (u < -0.00001 || v < -0.00001 || u + v > 1.00001) continue
        const z = d + u * (g - d) + v * (j - d)
        if (z <= depth[k]) continue
        depth[k] = z
        pixels[k] = alpha < 1 ? blend(pixels[k], col, alpha) : col
      }
    }
  }
  clipped(x, y, z, X, Y, Z, a, b, c, color, alpha) {
    const src = [x, y, z, X, Y, Z, a, b, c],
      p = this.clip
    let count = 0
    for (let i = 0; i < 9; i += 3) {
      const j = (i + 3) % 9,
        u = src[i + 2],
        v = src[j + 2]
      if (u >= near) {
        p[count++] = src[i]
        p[count++] = src[i + 1]
        p[count++] = u
      }
      if (u >= near !== v >= near) {
        const t = (near - u) / (v - u)
        p[count++] = src[i] + t * (src[j] - src[i])
        p[count++] = src[i + 1] + t * (src[j + 1] - src[i + 1])
        p[count++] = near
      }
    }
    for (let i = 6; i < count; i += 3)
      this.triangle(p[0], p[1], p[2], p[i - 3], p[i - 2], p[i - 1], p[i], p[i + 1], p[i + 2], color, alpha)
  }
  mesh(item, world) {
    const geo = item.geometry,
      material = item.material
    const pos = geo.attributes.position.array,
      idx = geo.index?.array,
      length = idx ? idx.length : pos.length / 3
    const paint = geo.attributes.color ? baked(geo) : null
    const solid = material.color.getHex() | 0xff000000,
      alpha = material.opacity
    const m = meshMatrix.multiplyMatrices(vp, world).elements
    for (let i = 0; i < length; i += 3) {
      const A = (idx ? idx[i] : i) * 3,
        B = (idx ? idx[i + 1] : i + 1) * 3,
        C = (idx ? idx[i + 2] : i + 2) * 3
      const z = m[3] * pos[A] + m[7] * pos[A + 1] + m[11] * pos[A + 2] + m[15]
      const Z = m[3] * pos[B] + m[7] * pos[B + 1] + m[11] * pos[B + 2] + m[15]
      const c = m[3] * pos[C] + m[7] * pos[C + 1] + m[11] * pos[C + 2] + m[15]
      if (z < near && Z < near && c < near) continue
      const x = m[0] * pos[A] + m[4] * pos[A + 1] + m[8] * pos[A + 2] + m[12]
      const X = m[0] * pos[B] + m[4] * pos[B + 1] + m[8] * pos[B + 2] + m[12]
      const a = m[0] * pos[C] + m[4] * pos[C + 1] + m[8] * pos[C + 2] + m[12]
      if ((x > z && X > Z && a > c) || (x < -z && X < -Z && a < -c)) continue
      const y = m[1] * pos[A] + m[5] * pos[A + 1] + m[9] * pos[A + 2] + m[13]
      const Y = m[1] * pos[B] + m[5] * pos[B + 1] + m[9] * pos[B + 2] + m[13]
      const b = m[1] * pos[C] + m[5] * pos[C + 1] + m[9] * pos[C + 2] + m[13]
      if ((y > z && Y > Z && b > c) || (y < -z && Y < -Z && b < -c)) continue
      let color = paint ? paint[i / 3] : solid
      if (material.fog && z + Z + c > 174)
        color = blend(color, this.fog, Math.min(0.97, (z + Z + c - 174) / 389))
      if (z < near || Z < near || c < near) this.clipped(x, y, z, X, Y, Z, a, b, c, color, alpha)
      else this.triangle(x, y, z, X, Y, Z, a, b, c, color, alpha)
    }
  }
  render(scene, cam) {
    scene.updateMatrixWorld()
    cam.updateMatrixWorld()
    vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    frustum.setFromProjectionMatrix(vp)
    this.fog = scene.fog.color.getHex() | 0xff000000
    this.depth.fill(0)
    for (let y = 0; y < this.h; y++) {
      const sky = blend(0xff549bd8, this.fog, Math.min(1, 0.1 + (1.95 * y) / this.h))
      this.pix.fill(sky, y * this.w, (y + 1) * this.w)
    }
    const later = []
    scene.traverseVisible((o) => {
      if (!o.isMesh || o.material.isShaderMaterial) return
      if (o.isInstancedMesh) {
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, instance)
          this.mesh(o, model.multiplyMatrices(o.matrixWorld, instance))
        }
      } else if (frustum.intersectsObject(o)) {
        if (o.material.transparent) later.push(o)
        else this.mesh(o, o.matrixWorld)
      }
    })
    for (const o of later) this.mesh(o, o.matrixWorld)
    // ImageData uses RGBA byte order.
    const pix = this.pix
    for (let i = 0; i < pix.length; i++) {
      const k = pix[i]
      pix[i] = (k & 0xff00ff00) | ((k & 255) << 16) | ((k >> 16) & 255)
    }
    this.ctx.putImageData(this.frame, 0, 0)
  }
}
