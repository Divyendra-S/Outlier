import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// The vehicles' models (vehicles/): each fetched the first time a map wants it. What's drawn with it is built with the
// map, with blank textures and nothing to draw, so its shaders compile with the map's; the model's geometry and textures
// slip into the same meshes and materials when it arrives.
export type Model = { geo: Map<string, THREE.BufferGeometry>; mat: Map<string, THREE.MeshStandardMaterial> } // by name
const models = new Map<string, Promise<Model>>()
// Fetch one (once; again if that failed).
export function fetchModel(url: string) {
  let model = models.get(url)
  if (!model)
    models.set(
      url,
      (model = new GLTFLoader().loadAsync(url).then(
        gltf => {
          const m: Model = { geo: new Map(), mat: new Map() }
          gltf.scene.traverse(o => {
            if (!(o instanceof THREE.Mesh)) return
            m.geo.set(o.name, o.geometry)
            m.mat.set(o.material.name, o.material)
          })
          return m
        },
        e => {
          models.delete(url)
          throw e
        },
      )),
    )
  return model
}

// A texture of one colour, for a map that's still to come.
export function pixel(...rgba: number[]) {
  const t = new THREE.DataTexture(new Uint8Array(rgba), 1, 1)
  t.needsUpdate = true
  return t
}
// Nothing to draw, but with what the shaders ask for.
export function blankGeometry() {
  const blank = new THREE.BufferGeometry()
  for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2]] as const) blank.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(3 * n), n))
  return blank
}
