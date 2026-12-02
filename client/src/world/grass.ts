import * as THREE from 'three'

// A meadow: blades of grass with flowers among them, swaying in waves of wind and parting round your feet. Reeds are
// the same blades, taller and paler.
// The blades aren't planted anywhere. Each has only a random seed, which gives it a place in a square tile; the GPU lays
// that tile round your eye wherever you stand, reads off a map baked at load how high the ground is there and how tall
// the grass grows (0: none), and draws the blade, or nothing. So there's grass all round you everywhere it grows, and the
// JS never places or moves one. Every blade fades out at its own distance, so there's no line where the grass stops;
// past it the ground is the same green.
// Every blade drawn costs its vertices whether it shows or not, so each tile is cut into small square chunks, a draw
// call each: per frame the JS works out where each chunk lies round you (a few numbers, no blades), and skips the ones
// past the fade or wholly in the fog (three skips those off screen). A blade in the fog is the fog's colour, as the
// ground under it is: it's left out, and so it costs nothing.
// Two layers of grass: thick, near, and a thinner one reaching further, drawn only when you can see that far (up the
// lookout, as a ghost; in the town, always); and the flowers. The blades are solid triangles, not cut-out cards (those
// overdraw and defeat early depth testing), cast no shadow (they move), and have normals pointing up, so the field is lit
// as one surface, like the ground it grows from. Lambert, one shader program for all three; per frame only the time and
// your feet change.
const LAYERS = [
  { tile: 30, chunks: 10, per: 110, fade: [10, 14] }, // near: chunks a side, blades per m², fading out between these m (under half the tile)
  { tile: 72, chunks: 8, per: 28, fade: [24, 34], far: true },
  { tile: 40, chunks: 8, per: 3, fade: [12, 18], flowers: true },
]
const DETAIL = [1, 0.55, 0.3] // of the blades drawn, per detail level (high, medium, low): fewer, a little wider
const RES = 4 // texels per m in the baked map

export function meadow(o: {
  tall: (x: number, z: number) => number // how tall the grass grows here, 0 for none; about 1 is knee high
  floor: (x: number, z: number) => number // the ground's height there
  box: [x0: number, z0: number, x1: number, z1: number] // a rectangle round all of it
  colors?: number[] // the flowers' (five)
  greens?: THREE.ColorRepresentation[] // the grass's two greens and the reeds'
}) {
  const { tall, floor, box: [x0, z0, x1, z1], colors = [0xff8ac8, 0xffffff, 0xffe070, 0xc8a0ff, 0xff6a5a] } = o
  const [gA, gB, gR] = o.greens?.map(c => new THREE.Color(c)) ?? [new THREE.Color().setHSL(0.3, 0.52, 0.17), new THREE.Color().setHSL(0.26, 0.52, 0.22), new THREE.Color().setHSL(0.21, 0.32, 0.25)]
  // The map: the ground's height (r) and how tall the grass is (g). None where the ground breaks off (a blade would
  // stand halfway up a cliff between two texels).
  const w = Math.ceil((x1 - x0) * RES), d = Math.ceil((z1 - z0) * RES)
  const data = new Uint16Array(w * d * 2), ys = new Float32Array(w * d)
  for (let j = 0; j < d; j++)
    for (let i = 0; i < w; i++) {
      const x = x0 + (i + 0.5) / RES, z = z0 + (j + 0.5) / RES, y = floor(x, z)
      let k = tall(x, z)
      if (k > 0 && [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].some(([dx, dz]) => Math.abs(floor(x + dx, z + dz) - y) > 0.3)) k = 0
      ys[j * w + i] = y
      data[(j * w + i) * 2] = THREE.DataUtils.toHalfFloat(y)
      data[(j * w + i) * 2 + 1] = THREE.DataUtils.toHalfFloat(k)
    }
  const field = new THREE.DataTexture(data, w, d, THREE.RGFormat, THREE.HalfFloatType)
  field.minFilter = field.magFilter = THREE.LinearFilter
  field.needsUpdate = true

  // Grass in clumps: a slow pattern of taller, yellower patches; reeds (the tallest) go pale.
  const shared = {
    time: { value: 0 },
    feet: { value: new THREE.Vector3(0, -99, 0) },
    haze: { value: 1e4 }, // the fog's far end, m
    field: { value: field },
    fieldBox: { value: new THREE.Vector4(x0, z0, RES / w, RES / d) },
    grassA: { value: gA },
    grassB: { value: gB },
    reeds: { value: gR },
    petals: { value: colors.slice(0, 5).map(c => new THREE.Color(c)) },
  }

  // A blade: five points, tapering to a tip that curves forward; dark at the root, bright at the tip. Both windings,
  // so it shows from either side with its normals still up (DoubleSide would flip them on the back).
  const blade = new THREE.InstancedBufferGeometry()
  const W = 0.032
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-W, 0, 0, W, 0, 0, -W * 0.7, 0.45, 0.04, W * 0.7, 0.45, 0.04, 0, 1, 0.18], 3))
  blade.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 5 }, () => [0, 1, 0]).flat(), 3))
  blade.setAttribute('color', new THREE.Float32BufferAttribute([0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 1, 1, 1], 3))
  const front = [0, 1, 2, 2, 1, 3, 2, 3, 4]
  blade.setIndex([...front, ...front.slice().reverse()])

  // A flower: five petals opening upward like a cup (so it reads from the side too, not only from above), at the top of
  // a thin stem (lost in the grass).
  const flower = new THREE.InstancedBufferGeometry()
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

  const group = new THREE.Group()
  group.userData.noShadow = true
  const layers = LAYERS.map(({ tile, chunks: C, per, fade, far, flowers }) => {
    const own = { tile: { value: tile }, fade: { value: new THREE.Vector2(fade[0], fade[1]) }, wide: { value: 1 }, bloom: { value: flowers ? 1 : 0 } }
    const material = new THREE.MeshLambertMaterial({ vertexColors: true })
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, shared, own)
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${GRASS_PARS}`).replace('#include <begin_vertex>', GRASS_VERTEX)
    }
    material.customProgramCacheKey = () => 'meadow'
    material.userData.dispose = [field] // world.ts frees it with the map
    const n = Math.round((tile / C) ** 2 * per), size = tile / C
    const parts = []
    for (let b = 0; b < C; b++)
      for (let a = 0; a < C; a++) {
        const geo = new THREE.InstancedBufferGeometry()
        for (const [name, attr] of Object.entries((flowers ? flower : blade).attributes)) geo.setAttribute(name, attr)
        geo.setIndex((flowers ? flower : blade).index)
        const seeds = new Float32Array(n * 4).map(Math.random)
        for (let i = 0; i < n; i++) (seeds[i * 4] = (a + seeds[i * 4]) / C), (seeds[i * 4 + 1] = (b + seeds[i * 4 + 1]) / C) // in this chunk
        geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4))
        geo.instanceCount = n
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), size * 0.75 + 2.5) // moved round you each frame (the same as ball below)
        const mesh = new THREE.Mesh(geo, material)
        group.add(mesh)
        parts.push({ geo, mesh, x: (a + 0.5) * size, z: (b + 0.5) * size })
      }
    return { parts, n, own, far, tile, size, reach: fade[1] + size * 0.71, ball: size * 0.75 + 2.5 }
  })
  // The ground's height near (x, z), from the baked map
  const ground = (x: number, z: number, or: number) => {
    const i = Math.floor((x - x0) * RES), j = Math.floor((z - z0) * RES)
    return i < 0 || j < 0 || i >= w || j >= d ? or : ys[j * w + i]
  }
  return {
    group,
    // every frame: the time, where you are and look, and how far you can see (the fog's far end: it's measured straight
    // ahead, as three's fog is, not round you)
    update(t: number, eye: THREE.Vector3, look: THREE.Vector3, haze = Infinity) {
      shared.time.value = t
      shared.feet.value.copy(eye)
      shared.haze.value = Math.min(haze, 1e4)
      for (const { parts, far, tile, reach, ball } of layers)
        for (const { geo, mesh, x, z } of parts) {
          // where this chunk lies round you (as the shader lays its blades: a blade near its edge may go the other way,
          // but that's half a tile off, past the fade)
          const cx = x + Math.floor((eye.x - x) / tile + 0.5) * tile, cz = z + Math.floor((eye.z - z) / tile + 0.5) * tile
          mesh.visible = (!far || haze > 14) && Math.hypot(cx - eye.x, cz - eye.z) < reach
          if (!mesh.visible) continue
          const cy = ground(cx, cz, eye.y)
          geo.boundingSphere!.center.set(cx, cy, cz)
          mesh.visible = (cx - eye.x) * look.x + (cy - eye.y) * look.y + (cz - eye.z) * look.z - ball < haze // not all in the fog
        }
    },
    // the detail level (0 high .. 2 low): fewer blades, a little wider to make up for them
    detail(level: number) {
      const k = DETAIL[level] ?? 1
      for (const l of layers) {
        for (const p of l.parts) p.geo.instanceCount = Math.round(l.n * k)
        l.own.wide.value = 1 + 0.9 * (1 - k)
      }
    },
  }
}

const GRASS_PARS = /* glsl */ `
  uniform float time, tile, wide, bloom, haze;
  uniform vec2 fade;
  uniform vec3 feet, grassA, grassB, reeds, petals[5];
  uniform sampler2D field;
  uniform vec4 fieldBox;
  attribute vec4 seed;
  float clump(vec2 p) { return 0.5 + 0.25 * (sin(p.x * 0.7 + sin(p.y * 0.45) * 2.0) + sin(p.y * 0.9 - p.x * 0.3)); }`

// Where this blade is (its place in the tile, the tile laid round your eye), how tall the grass is there, then the
// blade: turned, sized, leaning in the wind, pushed aside where you stand, coloured. Where nothing grows, all its
// points at one spot under the ground: nothing is drawn.
const GRASS_VERTEX = /* glsl */ `
  vec2 cell = seed.xy * tile;
  vec2 w = cell + floor( ( cameraPosition.xz - cell ) / tile + 0.5 ) * tile;
  vec2 fuv = ( w - fieldBox.xy ) * fieldBox.zw;
  float end = mix( fade.x, fade.y, seed.z ), far = distance( w, cameraPosition.xz );
  // Most of the tile is out of sight (past its fade, behind you, off to the sides, in the fog, where no grass grows):
  // those blades stop early, before the costly part. Out of view is tested on a ball round the blade, generously; in
  // the fog is as deep ahead of you as three's fog measures it, a metre past its far end.
  vec2 f = far < end ? textureLod( field, fuv, 0.0 ).rg : vec2( 0.0 );
  float k = fuv.x > 0.0 && fuv.y > 0.0 && fuv.x < 1.0 && fuv.y < 1.0 ? f.y : 0.0;
  if ( k > 0.0 ) {
    vec4 ball = projectionMatrix * viewMatrix * vec4( w.x, f.x + 0.4, w.y, 1.0 );
    float margin = 0.9 * max( projectionMatrix[ 0 ][ 0 ], projectionMatrix[ 1 ][ 1 ] );
    if ( ball.w < -0.9 || abs( ball.x ) > ball.w + margin || abs( ball.y ) > ball.w + margin || ball.w > haze + 1.0 ) k = 0.0;
  }
  float grow = k * ( 1.0 - smoothstep( end * 0.7, end, far ) ); // far off, it sinks into the ground
  float cl = k > 0.0 ? clump( w ) : 0.0, reed = clamp( k - 1.5, 0.0, 1.0 );
  float r1 = fract( seed.w * 7.31 ), r2 = fract( seed.w * 13.7 ), r3 = fract( seed.w * 29.1 );
  float tall = bloom > 0.5 ? ( k > 0.6 && k < 1.6 && grow > 0.05 ? 0.32 + 0.18 * r2 : 0.0 ) : ( 0.28 + 0.22 * r2 ) * ( 0.75 + cl * 0.6 ) * grow;
  vec3 transformed = vec3( w.x, f.x - 1.0, w.y );
  if ( tall > 0.005 ) {
    vec3 p = bloom > 0.5 ? position * tall : position * vec3( ( 0.8 + 0.5 * r1 ) * ( 1.0 + reed * 0.4 ) * wide, tall, min( 1.0, grow * 3.0 ) );
    float a = seed.w * 6.2832, c = cos( a ), s = sin( a );
    transformed = vec3( p.x * c + p.z * s, p.y, -p.x * s + p.z * c );
    float bend = position.y * position.y * tall; // the tip sways, the root stays put; tall blades sway more
    float gust = sin( time * 1.1 - w.x * 0.21 - w.y * 0.13 ) * 0.5 + 0.5; // slow waves of wind rolling over the field
    float flutter = sin( time * 2.7 + w.x * 1.9 + w.y * 1.4 ) * 0.22;
    transformed.xz += vec2( 0.85, 0.5 ) * ( gust * 0.9 + flutter ) * bend * 0.5;
    vec2 d = w - feet.xz;
    float l = max( length( d ), 0.01 );
    float near = max( 0.0, 1.0 - l / 0.9 ) * step( abs( f.x - feet.y ), 2.4 ); // within 0.9 m of you: pushed aside
    transformed.xz += d / l * near * bend * 0.9;
    transformed.y -= near * bend * 0.35;
    transformed += vec3( w.x, f.x, w.y );
    vColor.rgb *= bloom > 0.5 ? petals[ int( r3 * 4.99 ) ] : mix( mix( grassA, grassB, cl ), reeds, reed ) * ( 0.85 + 0.3 * r3 );
  }`
