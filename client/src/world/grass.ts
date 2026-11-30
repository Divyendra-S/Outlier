import * as THREE from 'three'
import { rand } from './kit'

// A meadow: blades of grass with flowers among them, swaying in waves of wind and parting round your feet. Reeds are
// the same blades, taller and paler.
// Instanced meshes sharing one material (one shader program); per frame, only two uniforms change. The blades are solid
// triangles, not cut-out cards (those overdraw and defeat early depth testing), and cast no shadow (they move). Their
// normals all point up, so the field is lit as one surface, like the ground it grows from, not blade by blade.
// It's cut into square patches, each its own pair of meshes: a patch off screen is skipped, and one far from you isn't
// drawn at all (past FADE m the blades have already sunk into the ground, which is the same green).
const FADE = 34
export function meadow(o: {
  tall: (x: number, z: number) => number // how tall the grass grows here, 0 for none; about 1 is knee high
  floor: (x: number, z: number) => number // the ground's height there
  box: [x0: number, z0: number, x1: number, z1: number] // a rectangle round all of it
  density?: number // blades per m²
  flowers?: number // flowers per m², where the grass is middling
  colors?: number[] // the flowers'
  patch?: number // m on a side
}) {
  const { tall, floor, box: [x0, z0, x1, z1], density = 90, flowers = 3, colors = [0xff8ac8, 0xffffff, 0xffe070, 0xc8a0ff, 0xff6a5a], patch = 12 } = o
  const uniforms = { time: { value: 0 }, feet: { value: new THREE.Vector3(0, -99, 0) } }
  const material = new THREE.MeshLambertMaterial({ vertexColors: true })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = 'uniform float time;\nuniform vec3 feet;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      /* glsl */ `
      vec4 mvPosition = instanceMatrix * vec4( transformed, 1.0 );
      vec2 w = mvPosition.xz;
      float root = instanceMatrix[3].y;
      mvPosition.y = root + ( mvPosition.y - root ) * ( 1.0 - smoothstep( ${FADE - 12}.0, ${FADE}.0, distance( w, cameraPosition.xz ) ) ); // far off, it sinks into the ground
      float bend = position.y * position.y * instanceMatrix[1].y; // the tip sways, the root stays put; tall blades sway more
      float gust = sin( time * 1.1 - w.x * 0.21 - w.y * 0.13 ) * 0.5 + 0.5; // slow waves of wind rolling over the field
      float flutter = sin( time * 2.7 + w.x * 1.9 + w.y * 1.4 ) * 0.22;
      mvPosition.xz += vec2( 0.85, 0.5 ) * ( gust * 0.9 + flutter ) * bend * 0.5;
      vec2 d = w - feet.xz;
      float l = max( length( d ), 0.01 );
      float near = max( 0.0, 1.0 - l / 0.9 ) * step( abs( mvPosition.y - feet.y ), 2.2 ); // within 0.9 m of you: pushed aside
      mvPosition.xz += d / l * near * bend * 0.9;
      mvPosition.y -= near * bend * 0.35;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`,
    )
  }
  material.customProgramCacheKey = () => 'meadow'

  // A blade: five points, tapering to a tip that curves forward; dark at the root, bright at the tip. Both windings,
  // so it shows from either side with its normals still up (DoubleSide would flip them on the back).
  const blade = new THREE.BufferGeometry()
  const W = 0.032
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-W, 0, 0, W, 0, 0, -W * 0.7, 0.45, 0.04, W * 0.7, 0.45, 0.04, 0, 1, 0.18], 3))
  blade.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 5 }, () => [0, 1, 0]).flat(), 3))
  blade.setAttribute('color', new THREE.Float32BufferAttribute([0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 1, 1, 1], 3))
  const front = [0, 1, 2, 2, 1, 3, 2, 3, 4]
  blade.setIndex([...front, ...front.slice().reverse()])

  // A flower: five petals opening upward like a cup (so it reads from the side too, not only from above), at the top of
  // a thin stem (lost in the grass).
  const flower = new THREE.BufferGeometry()
  const pos = [-0.02, 0, 0, 0.02, 0, 0, 0, 1, 0]
  const col = [0.25, 0.3, 0.2, 0.25, 0.3, 0.2, 0.35, 0.45, 0.3]
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2, b = ((i + 1) / 5) * Math.PI * 2, r = 0.11
    pos.push(0, 1, 0, Math.cos(b) * r, 1 + r * 0.8, Math.sin(b) * r, Math.cos(a) * r, 1 + r * 0.8, Math.sin(a) * r)
    col.push(1.5, 1.4, 0.9, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2) // a yellow eye
  }
  flower.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  flower.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 }, () => [0, 1, 0]).flat(), 3))
  flower.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  const one = Array.from({ length: pos.length / 3 }, (_, i) => i)
  flower.setIndex([...one, ...one.slice().reverse()]) // both windings, as the blade

  // Scatter them. Grass grows in clumps: a slow pattern of taller, yellower patches; reeds (the tallest) go pale.
  const clump = (x: number, z: number) => 0.5 + 0.25 * (Math.sin(x * 0.7 + Math.sin(z * 0.45) * 2) + Math.sin(z * 0.9 - x * 0.3))
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color()
  const group = new THREE.Group()
  group.userData.noShadow = true
  const patches: { mesh: THREE.Object3D; x: number; z: number }[] = []
  for (let pz = z0; pz < z1; pz += patch)
    for (let px = x0; px < x1; px += patch) {
      const blades: number[] = [], heads: number[] = []
      for (let i = 0; i < patch * patch * density; i++) {
        const x = px + Math.random() * patch, z = pz + Math.random() * patch, k = tall(x, z)
        if (k > 0) blades.push(x, z, k)
      }
      for (let i = 0; i < patch * patch * flowers; i++) {
        const x = px + Math.random() * patch, z = pz + Math.random() * patch, k = tall(x, z)
        if (k > 0.6 && k < 1.6) heads.push(x, z, k)
      }
      if (!blades.length) continue
      const field = new THREE.InstancedMesh(blade, material, blades.length / 3)
      for (let i = 0; i < blades.length; i += 3) {
        const [x, z, k] = [blades[i], blades[i + 1], blades[i + 2]], cl = clump(x, z), reed = Math.min(1, Math.max(0, k - 1.5))
        field.setMatrixAt(i / 3, m.compose(p.set(x, floor(x, z), z), q.setFromAxisAngle(up, rand(0, Math.PI * 2)), s.set(rand(0.8, 1.3) * (1 + reed * 0.4), rand(0.28, 0.5) * (0.75 + cl * 0.6) * k, 1)))
        field.setColorAt(i / 3, c.setHSL(rand(0.26, 0.33) - cl * 0.04 - reed * 0.08, rand(0.45, 0.6) - reed * 0.2, rand(0.14, 0.2) + cl * 0.05 + reed * 0.08))
      }
      const bloom = new THREE.InstancedMesh(flower, material, Math.max(1, heads.length / 3))
      bloom.count = heads.length / 3
      for (let i = 0; i < heads.length; i += 3) {
        const [x, z] = [heads[i], heads[i + 1]]
        bloom.setMatrixAt(i / 3, m.compose(p.set(x, floor(x, z), z), q.setFromAxisAngle(up, rand(0, Math.PI * 2)), s.setScalar(rand(0.32, 0.5)))) // evenly: a squashed cup would show edge-on as a sliver
        bloom.setColorAt(i / 3, c.set(colors[(Math.random() * colors.length) | 0]))
      }
      const both = new THREE.Group()
      for (const mesh of [field, bloom]) mesh.computeBoundingSphere(), both.add(mesh) // off screen, a patch is skipped
      group.add(both)
      patches.push({ mesh: both, x: px + patch / 2, z: pz + patch / 2 })
    }
  const reach = FADE + patch * 0.71
  return {
    group,
    // every frame: the time, where you are, and how far you can see (none of it is drawn past that)
    update(t: number, eye: THREE.Vector3, haze = Infinity) {
      uniforms.time.value = t
      uniforms.feet.value.copy(eye)
      const r = Math.min(reach, haze + patch * 0.71)
      for (const { mesh, x, z } of patches) mesh.visible = Math.hypot(x - eye.x, z - eye.z) < r
    },
  }
}
