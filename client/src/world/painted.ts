import * as THREE from 'three'
import { canvasTexture, rand } from './kit'

// The painted look (the jungle and the town by day, the desert at dusk): its lamps and fires lit in the shader instead of by three's
// lights, a haze that warms toward the sun, and tree crowns of leaf dabs, each crown shaded as one soft ball.

const LAMPS = 32 // at most (a bit each); a map with more lights than this keeps the first LAMPS
const REACH_RES = 1 // texels per m in the map of which lamps reach where

// lamps(p, n): the light the lamps cast on a surface at world position p, facing n. The same falloff as a three
// PointLight of that range with decay 1 (so a lamp looks as it did), diffuse only. Most of the map is out of every
// lamp's reach: a map baked at load (seen from above, a bit per lamp) says which lamps reach each spot, so there it costs
// one texture read, and near a lamp only the lamps marked there are checked. Their colour and intensity are uniforms: a
// lamp dims, flickers or goes out without anything recompiling.
const lampsGlsl = (n: number) => /* glsl */ `
  uniform vec4 lampAt[${n}]; // where (xyz) and how far it reaches (w)
  uniform vec3 lampCol[${n}]; // colour times intensity
  uniform highp usampler2D lampReach;
  uniform vec2 lampReachAt; // the map's corner (x, z)
  uniform vec3 airSun, airTint, airLow;
  vec3 lamps(vec3 p, vec3 n) {
    ivec2 c = ivec2( floor( ( p.xz - lampReachAt ) * ${REACH_RES}.0 ) );
    if ( any( lessThan( c, ivec2( 0 ) ) ) || any( greaterThanEqual( c, textureSize( lampReach, 0 ) ) ) ) return vec3( 0.0 );
    uint near = texelFetch( lampReach, c, 0 ).r;
    if ( near == 0u ) return vec3( 0.0 );
    vec3 sum = vec3(0.0);
    for (int i = 0; i < ${n}; i++) {
      if ( ( near & ( 1u << uint( i ) ) ) == 0u ) continue;
      vec3 v = lampAt[i].xyz - p;
      float d2 = dot(v, v), r2 = lampAt[i].w * lampAt[i].w;
      if (d2 >= r2 || d2 < 1e-6) continue;
      float d = sqrt(d2), k = 1.0 - d2 * d2 / (r2 * r2);
      sum += lampCol[i] * (k * k / max(d, 0.01)) * max(dot(n, v / d), 0.0);
    }
    return sum * RECIPROCAL_PI;
  }`

// air: three's fog, the same distances (vision is gameplay), but the haze has depth: low down, where the forest stands
// behind it, it's deeper and greener (airLow), paling up into the sky, and toward the sun it takes on its warmth. The
// sky's own haze (jungle.ts) deepens the same way, so the two meet without a seam. Past the fog's far end a pixel is
// FAR_AIR straight away, unlit (main.ts). Just before main(): Lambert declares vViewPosition late.
const AIR_PARS = /* glsl */ `
  vec3 farAir() {
    vec3 v = transpose( mat3( viewMatrix ) ) * -vViewPosition; // from your eye to here, in the world
    float l = length( v );
    vec3 d = l > 1e-4 ? v / l : vec3( 0.0, 1.0, 0.0 );
    float sunward = pow( max( dot( d, airSun ), 0.0 ), 3.0 );
    return fogColor * mix( airLow, vec3( 1.0 ), smoothstep( -0.25, 0.05, d.y ) ) * mix( vec3( 1.0 ), airTint, sunward * 0.6 );
  }
  #define FAR_AIR farAir()
  void main() {`
const AIR_GLSL = /* glsl */ `
  #ifdef USE_FOG
    gl_FragColor.rgb = mix( gl_FragColor.rgb, FAR_AIR, smoothstep( fogNear, fogFar, vFogDepth ) );
  #endif`

// Which lamps reach each square metre of the map, seen from above: bit i for lamp i, wherever its range touches the square.
function reachMap(lamps: THREE.PointLight[]) {
  const xs = lamps.flatMap(l => [l.position.x - l.distance, l.position.x + l.distance]), zs = lamps.flatMap(l => [l.position.z - l.distance, l.position.z + l.distance])
  const x0 = lamps.length ? Math.floor(Math.min(...xs)) : 0, z0 = lamps.length ? Math.floor(Math.min(...zs)) : 0
  const w = lamps.length ? Math.max(1, Math.ceil((Math.max(...xs) - x0) * REACH_RES)) : 1, d = lamps.length ? Math.max(1, Math.ceil((Math.max(...zs) - z0) * REACH_RES)) : 1
  const bits = new Uint32Array(w * d)
  lamps.forEach((l, b) => {
    const { x, z } = l.position, r = l.distance
    for (let j = Math.floor((z - r - z0) * REACH_RES); j < Math.ceil((z + r - z0) * REACH_RES); j++)
      for (let i = Math.floor((x - r - x0) * REACH_RES); i < Math.ceil((x + r - x0) * REACH_RES); i++) {
        // the square's nearest point to the lamp
        const nx = THREE.MathUtils.clamp(x, x0 + i / REACH_RES, x0 + (i + 1) / REACH_RES), nz = THREE.MathUtils.clamp(z, z0 + j / REACH_RES, z0 + (j + 1) / REACH_RES)
        if (i >= 0 && j >= 0 && i < w && j < d && Math.hypot(nx - x, nz - z) < r) bits[j * w + i] |= 1 << b
      }
  })
  const texture = new THREE.DataTexture(bits, w, d, THREE.RedIntegerFormat, THREE.UnsignedIntType)
  texture.needsUpdate = true
  return { texture, x: x0, z: z0 }
}

// Puts lamps() and the warm haze into every lit material in the world (keeping each material's own shader changes),
// in place of the room lights, which aren't added to the scene: main.ts still dims, flickers and reddens them, and
// update() copies their colour and intensity into the uniforms each frame. Glowing (basic) materials are left alone.
export function paintLights(group: THREE.Group, lights: THREE.PointLight[], sun: THREE.Vector3, tint: THREE.Color, low: THREE.Color) {
  if (lights.length > LAMPS) console.warn(`${lights.length} lamps, only ${LAMPS} drawn`)
  const used = lights.slice(0, LAMPS), n = Math.max(1, used.length), glsl = lampsGlsl(n)
  const at = Array.from({ length: n }, (_, i) => (used[i] ? new THREE.Vector4(...used[i].position.toArray(), used[i].distance) : new THREE.Vector4()))
  const col = Array.from({ length: n }, () => new THREE.Color(0, 0, 0))
  const reach = reachMap(used)
  const uniforms = { lampAt: { value: at }, lampCol: { value: col }, lampReach: { value: reach.texture }, lampReachAt: { value: new THREE.Vector2(reach.x, reach.z) }, airSun: { value: sun }, airTint: { value: tint }, airLow: { value: low } }
  const done = new Set<THREE.Material>()
  group.traverse(o => {
    if (!(o as THREE.Mesh).isMesh) return
    for (const mat of [(o as THREE.Mesh).material].flat()) {
      const m = mat as THREE.MeshStandardMaterial & THREE.MeshLambertMaterial & THREE.MeshPhongMaterial
      if (done.has(mat) || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial)) continue
      done.add(mat)
      const own = mat.onBeforeCompile, key = mat.customProgramCacheKey()
      mat.onBeforeCompile = (shader, renderer) => {
        own.call(mat, shader, renderer)
        Object.assign(shader.uniforms, uniforms)
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${glsl}`)
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            { mat3 toWorld = transpose( mat3( viewMatrix ) ); reflectedLight.directDiffuse += material.diffuseColor * lamps( toWorld * ( geometryPosition - viewMatrix[ 3 ].xyz ), toWorld * geometryNormal ); }`,
          )
          .replace('#include <fog_fragment>', AIR_GLSL)
          .replace('void main() {', AIR_PARS)
      }
      mat.customProgramCacheKey = () => `${key}|painted${n}`
      mat.userData.dispose = [...(mat.userData.dispose ?? []), reach.texture] // world.ts frees it with the map
    }
  })
  return {
    // every frame: the lamps as main.ts (and the theme's fire) left them
    update() {
      for (let i = 0; i < used.length; i++) col[i].copy(used[i].color).multiplyScalar(used[i].intensity)
    },
  }
}

// A frond: a stalk arching out and drooping, leaflets hanging off both sides, shorter toward the tip (a palm's, and
// small, a fern's or a lettuce's). Light at the tips, dark at the stalk. `seg` leaflets a side: fewer for small ones.
export function frondGeo(n: number, len: number, rise: number, drop: number, seg = 10) {
  const pos: number[] = [], col: number[] = []
  const at = (t: number) => [0, rise * t - drop * t * t, len * t]
  for (let f = 0; f < n; f++) {
    const turn = (f / n) * Math.PI * 2 + rand(-0.2, 0.2), cs = Math.cos(turn), sn = Math.sin(turn), up = rand(-0.15, 0.15)
    const put = (x: number, y: number, z: number, c: number) => (pos.push(x * cs + z * sn, y + up * z, -x * sn + z * cs), col.push(c, c, c))
    for (let i = 0; i < seg; i++) {
      const [, y0, z0] = at(i / seg), [, y1, z1] = at((i + 1) / seg), wide = len * 0.2 * (1 - (i / seg) * 0.75)
      for (const side of [-1, 1]) {
        put(0, y0, z0, 0.5), put(0, y1, z1, 0.6), put(side * wide, y0 - wide * 0.45, z0 + wide * 0.6, 1)
      }
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

// Bark: ridges running up the trunk, lichen in pale flecks.
export function barkTexture() {
  const t = canvasTexture(64, 256, g => {
    g.fillStyle = '#4a3a2a'
    g.fillRect(0, 0, 64, 256)
    for (let i = 0; i < 70; i++) (g.fillStyle = Math.random() < 0.5 ? '#2a1e14a0' : '#6a584270'), g.fillRect(rand(0, 64), rand(0, 256), rand(1, 4), rand(30, 140))
    for (let i = 0; i < 60; i++) (g.fillStyle = `hsla(${rand(70, 110)}, 25%, ${rand(45, 65)}%, 0.5)`), g.fillRect(rand(0, 64), rand(0, 256), rand(2, 6), rand(2, 6))
  })
  t.repeat.set(2, 3)
  return t
}

// A crown of leaf dabs: n small squares through a few lumps run together (each lump [x, y, z, r], about a unit across in
// all), turned to face you in the shader, each with four to seven leaves in it (one of the drawings in leafAtlas()). The normal of every
// dab points out from the crown's middle, so the crown is lit as one soft mass; its vertex colour is darker underneath
// and deeper in, where the light doesn't reach. They're in random order, so drawing only the first so many (the low
// detail settings) thins the whole crown evenly.
// Per vertex: position, the dab's middle; dab = (corner x, corner y, size, seed).
export function dabCrown(lumps: number[][], n: number) {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], dab: number[] = [], index: number[] = []
  const total = lumps.reduce((a, l) => a + l[3] * l[3], 0)
  const dir = new THREE.Vector3(), c = new THREE.Vector3(), out = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    let pick = Math.random() * total, l = lumps[0]
    for (const x of lumps) if ((pick -= x[3] * x[3]) <= 0) { l = x; break }
    do dir.randomDirection()
    while (dir.y < -0.55)
    const deep = Math.random() < 0.2 ? rand(0.3, 0.6) : rand(0.7, 1.02) // most out at the surface, some further in, so it isn't hollow
    c.set(l[0], l[1], l[2]).addScaledVector(dir, l[3] * deep)
    out.copy(c).setY(c.y * 1.3)
    if (out.lengthSq() < 0.01) out.set(0, 1, 0)
    out.normalize()
    const shade = (0.6 + 0.4 * THREE.MathUtils.smoothstep(c.y, -0.7, 0.8)) * (0.6 + 0.4 * deep)
    const size = l[3] * rand(0.36, 0.48), seed = Math.random(), base = pos.length / 3
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(c.x, c.y, c.z), nor.push(out.x, out.y, out.z), col.push(shade, shade, shade), dab.push(x, y, size, seed)
    index.push(base, base + 1, base + 2, base, base + 2, base + 3) // counter-clockwise as you see it: the front
  }
  const g = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    .setAttribute('dab', new THREE.Float32BufferAttribute(dab, 4))
    .setIndex(index)
  g.computeBoundingSphere()
  g.boundingSphere!.radius += 0.5 * 1.6 // the dabs reach past their middles (at the largest leaves)
  g.userData.dabs = n
  return g
}

const DAB_VERTEX_PARS = /* glsl */ `
  uniform float wind, leafScale;
  attribute vec4 dab;
  varying vec2 vCorner;
  varying float vSeed;`
const DABS = 8 // drawings of leaves in the atlas
// The dab's corner, pushed out square to your view (to the sun's, drawing its shadow), sized with its crown; the crown
// sways from its foot, each dab stirs on it. A few cm: the shadows are drawn once and must still sit under them.
const DAB_VERTEX = /* glsl */ `
  vec3 transformed = vec3( position );
  vCorner = dab.xy * vec2( fract( dab.w * 3.1 ) < 0.5 ? -1.0 : 1.0, fract( dab.w * 5.3 ) < 0.5 ? -1.0 : 1.0 ); // mirrored, either way
  vSeed = floor( fract( dab.w * 7.7 ) * ${DABS}.0 ); // which drawing
  {
    vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
    vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
    #ifdef USE_INSTANCING
      mat3 dabM = mat3( instanceMatrix );
      vec2 foot = instanceMatrix[ 3 ].xz;
    #else
      mat3 dabM = mat3( 1.0 );
      vec2 foot = vec2( 0.0 );
    #endif
    float k = length( dabM[ 0 ] );
    vec3 off = ( right * dab.x + up * dab.y ) * dab.z * k * leafScale;
    float lift = max( position.y + 0.6, 0.0 );
    off += vec3( sin( wind * 1.3 + foot.x * 0.4 + foot.y * 0.3 ), 0.0, cos( wind * 1.1 + foot.x * 0.3 - foot.y * 0.5 ) ) * 0.03 * lift * k;
    off += vec3( sin( wind * 2.3 + dab.w * 40.0 ), 0.0, cos( wind * 1.9 + dab.w * 31.0 ) ) * 0.012 * k;
    transformed += inverse( dabM ) * off;
  }`
// The leaves in a dab: DABS drawings side by side, each four to seven leaves from near the middle of its square, pointed
// at both ends and a little bent, a little lighter or darker than the next, with a midrib (grey: their tone; clear
// round them). Drawn once: working the shapes out per pixel cost too much, as the dabs overlap.
function leafAtlas() {
  return canvasTexture(DABS * 128, 128, g => {
    for (let v = 0; v < DABS; v++) {
      const n = 4 + (v % 4), turn = rand(0, Math.PI * 2)
      for (let i = 0; i < n; i++) {
        const a = turn + ((i + rand(0, 0.7)) / n) * Math.PI * 2, L = rand(0.3, 0.43) * 64, bend = rand(-0.25, 0.25), t = rand(0.72, 1)
        g.save()
        g.translate(v * 128 + 64 + Math.cos(a) * 4, 64 + Math.sin(a) * 4)
        g.rotate(a)
        g.fillStyle = `rgb(${t * 255},${t * 255},${t * 255})`
        g.beginPath()
        g.moveTo(0, 0)
        g.quadraticCurveTo(L, L * (0.76 + bend), 2 * L, 0)
        g.quadraticCurveTo(L, -L * (0.76 - bend), 0, 0)
        g.fill()
        g.strokeStyle = `rgba(0,0,0,0.14)`
        g.lineWidth = 1.5
        g.beginPath(), g.moveTo(2, 0), g.quadraticCurveTo(L, L * bend * 0.5, 2 * L - 4, 0), g.stroke()
        g.restore()
      }
    }
  }, false)
}
const LEAF_GLSL = /* glsl */ `
  uniform sampler2D leafMap;
  varying vec2 vCorner;
  varying float vSeed;`
const LEAF_FRAGMENT = /* glsl */ `
  vec4 lf = texture2D( leafMap, vec2( ( vSeed + vCorner.x * 0.5 + 0.5 ) / ${DABS}.0, vCorner.y * 0.5 + 0.5 ) );
  if ( lf.a < 0.5 ) discard;
  diffuseColor.rgb *= lf.r * 1.12;`

// The crowns' material (Lambert: cut-outs overdraw, so each of their pixels must be cheap), and the one that draws their
// shadow the same shape. Give every mesh of dabs `customDepthMaterial = depth`. With the sun behind a crown, its edge
// glows, the light coming through the leaves.
export function dabMaterial(wind: { value: number }, sun: THREE.Vector3, sunLight: THREE.Color) {
  const leaves = leafAtlas()
  const uniforms = { wind, leafScale: { value: 1 }, leafMap: { value: leaves }, sunDir: { value: sun }, sunThrough: { value: sunLight.clone().multiplyScalar(0.35 / Math.PI) } }
  const vertex = (s: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }) => {
    Object.assign(s.uniforms, uniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${DAB_VERTEX_PARS}`).replace('#include <begin_vertex>', DAB_VERTEX)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${LEAF_GLSL}`)
      .replace('#include <alphatest_fragment>', LEAF_FRAGMENT)
  }
  const material = new THREE.MeshLambertMaterial({ vertexColors: true })
  material.shadowSide = THREE.DoubleSide // the dabs face the sun in its pass, whichever way they face you
  material.onBeforeCompile = s => {
    vertex(s)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 sunDir, sunThrough;').replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      {
        vec3 look = transpose( mat3( viewMatrix ) ) * normalize( -vViewPosition + vec3( 0.0, 0.0, 1e-6 ) );
        float edge = 1.0 - abs( dot( normal, geometryViewDir ) );
        totalEmissiveRadiance += diffuseColor.rgb * sunThrough * pow( max( dot( look, sunDir ), 0.0 ), 3.0 ) * edge;
      }`,
    )
  }
  material.customProgramCacheKey = () => 'dabs'
  material.userData.dispose = [leaves] // world.ts frees it with the map
  const depth = new THREE.MeshDepthMaterial()
  depth.onBeforeCompile = vertex
  depth.customProgramCacheKey = () => 'dabs-depth'
  return { material, depth, uniforms }
}
