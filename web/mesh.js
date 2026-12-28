import * as T from 'three'
const box = new T.BoxGeometry().toNonIndexed(),
  stone = new T.DodecahedronGeometry(0.5),
  facet = new T.IcosahedronGeometry(0.5, 0)
const cone = new T.ConeGeometry(0.5, 1, 7).toNonIndexed(),
  pipe = new T.CylinderGeometry(0.5, 0.5, 1, 9).toNonIndexed()
const tint = new T.Color(),
  matrix = new T.Matrix4(),
  normal = new T.Matrix3(),
  tmp = new T.Vector3(),
  rot = new T.Euler()
const lit = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true })
const plain = new T.MeshBasicMaterial({ vertexColors: true })
// Merge decorations up front. Each chunk or joint is one draw, independent of detail.
class Batch {
  constructor() {
    this.p = []
    this.n = []
    this.c = []
  }
  add(g, col, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
    matrix
      .makeRotationFromEuler(rot.set(rx, ry, rz, 'YXZ'))
      .scale(tmp.set(w, h, d))
      .setPosition(x, y + (this.offset || 0), z)
    normal.getNormalMatrix(matrix)
    tint.set(col)
    const { position, normal: n } = g.attributes
    for (let i = 0; i < position.count; i++) {
      tmp.fromBufferAttribute(position, i).applyMatrix4(matrix)
      this.p.push(tmp.x, tmp.y, tmp.z)
      tmp.fromBufferAttribute(n, i).applyNormalMatrix(normal)
      this.n.push(tmp.x, tmp.y, tmp.z)
      this.c.push(tint.r, tint.g, tint.b)
    }
  }
  box(...a) {
    this.add(box, ...a)
  }
  rock(...a) {
    this.add(stone, ...a)
  }
  pole(...a) {
    this.add(pipe, ...a)
  }
  cone(...a) {
    this.add(cone, ...a)
  }
  mesh(material = lit) {
    const geo = new T.BufferGeometry()
    for (const [k, values] of [
      ['position', this.p],
      ['normal', this.n],
      ['color', this.c],
    ])
      geo.setAttribute(k, new T.Float32BufferAttribute(values, 3))
    return new T.Mesh(geo, material)
  }
}
const ink = 0x172336,
  gunmetal = 0x34455a,
  white = 0xf5f1d8,
  amber = 0xff761f,
  cyan = 0x2ee8ff
const mod = (hex, f) => new T.Color(hex).multiplyScalar(f)
const unit = (geo, hex, opt = {}) => new T.Mesh(geo, new T.MeshBasicMaterial({ color: hex, ...opt }))
export { Batch, ink, gunmetal, white, amber, cyan, unit, mod, lit, plain, facet, matrix, tmp }
