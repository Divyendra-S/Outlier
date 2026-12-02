import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

// The old town's look, from spacify (Long Light: src/render/lit.ts, src/city/houses.ts), whose house pieces are after
// Small Magic v2.2.1 (src/ruin.js, src/structures.js: MIT, Copyright (c) 2026 Patch). A house is a few dozen boxes and
// no textures: every box is a piece, and the shader paints it as what it's made of (its LOOK): coursed stone, timber
// with its grain, limewashed plaster, rows of tiles, boards, brick, flagstones, cobbles, and windows with a room behind
// the glass (interior mapping). One program for every piece in the map, another for the floors (the same painting,
// the look a uniform). Both are three's standard material underneath: the sun, its shadows, the sky's light and the
// painted lamps (painted.ts) light them as they light everything else.

export const LOOK = { plain: 0, stone: 5, timber: 6, plaster: 7, tile: 8, boards: 9, brick: 10, paving: 11, glass: 12, bark: 13, ivy: 14, cobbles: 15, earth: 16, turf: 17, concrete: 18, iron: 19, sheet: 20, soot: 21, canvas: 22, awning: 23, rock: 24 }

// Shared by every piece and floor: the light the windows' rooms and reflections need (they're painted, not lit), the
// moss and the clock.
export const townUniforms = {
  tSun: { value: new THREE.Vector3(0, 1, 0) }, // toward the sun
  tSunCol: { value: new THREE.Color(1, 0.8, 0.6) },
  tSky: { value: new THREE.Color(0.3, 0.32, 0.3) }, // the sky, as the glass reflects it
  tHaze: { value: new THREE.Color(0.3, 0.3, 0.26) }, // low down, toward the horizon
  tDay: { value: 0.3 }, // 1 broad day, 0 night: how bright the rooms are by daylight, how many lamps are on
  tMoss: { value: new THREE.Color(0.06, 0.12, 0.03) },
  tMoss2: { value: new THREE.Color(0.16, 0.24, 0.05) },
  tTime: { value: 0 },
}

const PARS_V = /* glsl */ `
  #ifdef PIECES
  attribute float surf;
  attribute vec3 aLocal, aLN; // a piece's: where in it (m, from its middle), its face's normal
  attribute vec4 aBox; // its half size, and its own seed
  #else
  uniform float uLook;
  #endif
  varying float vSurf;
  varying vec3 vLocal, vLN, vObj, vWN;
  varying vec4 vBox;`

const MAIN_V = /* glsl */ `
  vObj = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
  vWN = mat3( modelMatrix ) * objectNormal;
  #ifdef PIECES
  vSurf = surf; vLocal = aLocal; vLN = aLN; vBox = aBox;
  #else
  // (a floor or a cliff: measured in the world, a box too big to have edges, its long side along the face)
  vSurf = uLook; vLocal = vObj; vLN = vWN; vBox = abs( vWN.x ) > 0.5 ? vec4( 1e4, 9e3, 1.1e4, 0.37 ) : vec4( 1.1e4, 9e3, 1e4, 0.37 );
  #endif`

const PARS_F = /* glsl */ `
  uniform vec3 tSun, tSunCol, tSky, tHaze, tMoss, tMoss2;
  uniform float tDay, tTime;
  varying float vSurf;
  varying vec3 vLocal, vLN, vObj, vWN;
  varying vec4 vBox;
  float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float aNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  // Paints the piece: alb (in: its tint), what it gives off (a window's room, the sky in its glass), how rough it is
  // (-1: leave it), and a slope in the world to tip its normal by (the relief of cobbles and stone).
  void townPaint(inout vec3 alb, inout vec3 glow, inout float rough, inout vec3 bump) {
    int surf = int(vSurf + 0.5);
    if (surf < ${LOOK.stone}) return;
    vec3 n = vWN * inversesqrt(max(dot(vWN, vWN), 1e-8));
    vec3 nl = abs(vLN), hb = vBox.xyz;
    vec3 seed = fract(sin(vec3(vBox.w * 12.9898, vBox.w * 78.233, vBox.w * 37.719)) * 43758.5453);
    vec2 uv = nl.x > 0.5 ? vLocal.zy : nl.y > 0.5 ? vLocal.xz : vLocal.xy;
    vec3 pE = hb - abs(vLocal);
    float pEdge = max(min(pE.x, pE.y), min(max(pE.x, pE.y), pE.z));
    vec3 pLong = hb.x >= hb.y && hb.x >= hb.z ? vec3(1.0, 0.0, 0.0) : hb.y >= hb.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
    float along = dot(vLocal, pLong), across = dot(vLocal, max(vec3(1.0) - pLong - vec3(greaterThan(nl, vec3(0.5))), 0.0));
    vec3 tint = alb;
    alb = tint * (0.9 + 0.2 * seed.y);
    float fwd = max(fwidth(uv.x), fwidth(uv.y)) + 1e-5;
    // the foot of a wall is damp, and green
    float damp = 1.0 - smoothstep(0.0, 0.8, vObj.y + (aNoise(vObj.xz * 1.7 + vObj.y) - 0.5) * 0.5);
    rough = 0.92;
    if (surf == ${LOOK.stone} || surf == ${LOOK.ivy}) {
      // coursed stone: blocks a hand's breadth high, each its own shade, mortar between; flags on top. The courses
      // are level in the world, so they run on from one piece to the next (a tower's rings, a stair's steps)
      vec2 sc = nl.y > 0.5 ? uv / 0.8 : vec2(uv.x, vObj.y + 7.0) / vec2(0.62, 0.3);
      float row = floor(sc.y);
      sc.x += 0.5 * mod(row, 2.0) + 0.3 * pHash(vec2(row, seed.x * 9.0));
      vec2 sf = fract(sc), sid = floor(sc);
      alb = tint * (0.78 + 0.32 * pHash(sid + seed.xy * 31.0)) * (0.9 + 0.2 * smoothstep(0.35, 0.65, aNoise(uv * 3.0 + sid * 1.7)));
      float joint = min(min(sf.x, 1.0 - sf.x) * 0.62, min(sf.y, 1.0 - sf.y) * 0.3);
      alb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.02 + fwd, joint)) * (1.0 - smoothstep(0.02, 0.05, fwd));
      alb *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.04, pEdge));
      float moss = smoothstep(0.55, 0.9, n.y) * smoothstep(0.42, 0.7, aNoise(vObj.xz * 1.6 + seed.z * 5.0));
      alb = mix(alb, mix(tMoss, tMoss2, aNoise(vObj.xz * 3.0)), moss * 0.6);
      alb = mix(alb * (1.0 - 0.28 * damp), tMoss * 0.6, damp * smoothstep(0.35, 0.7, aNoise(vObj.xz * 2.3 + vObj.y + 9.0)) * 0.45);
      if (surf == ${LOOK.ivy}) {
        // ivy over it from the ground up, ragged at its top: leaves each their own green, the dark between
        float top = hb.y * 2.0 * (0.45 + 0.5 * seed.x) + (aNoise(vec2(along * 0.35, 3.0 + seed.z * 9.0)) - 0.5) * 1.6;
        vec2 lp = vec2(along, vObj.y) * 6.0;
        float lf = aNoise(lp) * 0.6 + aNoise(lp * 2.1 + 5.0) * 0.4;
        float cover = (1.0 - smoothstep(top - 0.4, top, vObj.y)) * smoothstep(0.3, 0.42, lf + 0.15) * step(n.y, 0.5);
        alb = mix(alb, mix(tMoss * 0.7, tMoss2 * 1.1, smoothstep(0.45, 0.8, lf)) * (0.85 + 0.3 * pHash(floor(lp))), cover);
      }
      bump = vec3(0.0);
    } else if (surf == ${LOOK.timber}) {
      // timber: its grain runs along it, dark in the furrow and pale beside it; darker at its edges
      float aa = 1.0 - smoothstep(0.3, 1.2, fwidth(across * 75.0));
      float g = sin(across * 75.0 + sin(along * 5.0 + seed.x * 20.0) * 1.6 + seed.z * 30.0), furrow = smoothstep(0.7, 0.95, g) * aa;
      alb = mix(alb, tint * 0.5, furrow * 0.7) + tint * 0.2 * smoothstep(0.3, 0.7, g) * (1.0 - furrow) * aa + tint * 0.1 * (1.0 - aa);
      alb *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.025 + fwd, pEdge));
      rough = 0.85;
    } else if (surf == ${LOOK.plaster}) {
      // plaster: limewash in broad strokes, stained toward the foot of each panel; soot and rain run down it in streaks
      alb *= 0.92 + 0.1 * smoothstep(0.3, 0.7, aNoise(uv * 1.7 + seed.xy * 30.0));
      alb *= 0.9 + 0.1 * smoothstep(-0.9, 0.6, vLocal.y / max(hb.y, 0.01));
      alb *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.03 + fwd, pEdge));
      float streak = smoothstep(0.55, 0.85, aNoise(vec2(along * 3.0 + seed.x * 40.0, vObj.y * 0.22))) * (0.4 + 0.6 * seed.z);
      alb *= 1.0 - 0.35 * streak;
      // and now and then it's fallen away, down to the brick
      float lath = smoothstep(0.76, 0.79, aNoise(uv * 0.9 + seed.yz * 20.0)) * step(0.8, seed.x);
      alb = mix(alb, vec3(0.32, 0.15, 0.09) * (0.8 + 0.4 * pHash(floor(vec2(along / 0.24, vObj.y / 0.08)))), lath);
      alb = mix(alb, alb * vec3(0.72, 0.76, 0.62), damp * 0.8);
    } else if (surf == ${LOOK.tile}) {
      // tiles: in rows down the slope (the piece's +z), each row half a tile along from the last; every tile its
      // own shade, its foot rounded and in the shadow of the row above
      if (nl.y > 0.5 && hb.z > 0.3) {
        float row = (vLocal.z + hb.z) / 0.3404, id = floor(row), fr = fract(row), cc = vLocal.x / 0.27 + 0.5 * mod(id, 2.0) + seed.x, fc = fract(cc);
        float aa = 1.0 - smoothstep(0.25, 0.8, fwidth(row));
        alb = tint * mix(1.0, 0.78 + 0.42 * pHash(vec2(id + seed.y * 40.0, floor(cc))), aa);
        alb *= 1.0 - 0.5 * smoothstep(0.76, 0.9, fr + 0.17 * pow(abs(fc - 0.5) * 2.0, 2.0)) * aa;
        alb *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, 0.06, min(fc, 1.0 - fc))) * (1.0 - smoothstep(0.7, 0.9, fr)) * aa;
        alb *= 1.0 + 0.16 * smoothstep(0.3, 0.0, fr) * aa;
        // lichen and moss in the old roofs
        alb = mix(alb, mix(tMoss2, vec3(0.5, 0.48, 0.3), 0.4), smoothstep(0.7, 0.86, aNoise(vObj.xz * 0.9 + seed.z * 7.0)) * 0.35);
      } else alb *= 0.8;
      rough = 0.75;
    } else if (surf == ${LOOK.boards}) {
      // boards: planks side by side along its length, a dark line between them
      float pl = across / 0.2 + seed.x * 3.0, fp = fract(pl);
      alb *= 0.84 + 0.3 * pHash(vec2(floor(pl), seed.z * 50.0));
      alb *= 1.0 - 0.4 * (1.0 - smoothstep(0.0, 0.07, min(fp, 1.0 - fp))) * (1.0 - smoothstep(0.03, 0.1, fwd));
      alb *= 0.94 + 0.08 * sin(across * 140.0 + sin(along * 4.0) * 2.0) * (1.0 - smoothstep(0.004, 0.012, fwd));
      alb *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.02 + fwd, pEdge));
      alb *= 1.0 - 0.2 * damp;
    } else if (surf == ${LOOK.brick}) {
      // brick, in bond, with its mortar
      vec2 bu = nl.y > 0.5 ? uv : vec2(along, vObj.y);
      float row = bu.y / 0.1 + 50.0, bx = bu.x / 0.27 + 0.5 * mod(floor(row), 2.0) + 20.0, fy = fract(row), fx2 = fract(bx);
      float mortar = (1.0 - smoothstep(0.06, 0.14, min(fy, 1.0 - fy)) * smoothstep(0.02, 0.06, min(fx2, 1.0 - fx2))) * (1.0 - smoothstep(0.01, 0.03, fwd));
      alb = mix(tint * (0.74 + 0.5 * pHash(vec2(floor(row), floor(bx)))), vec3(0.5, 0.47, 0.42), mortar * 0.85) * (1.0 - 0.25 * damp);
      alb *= 1.0 - 0.4 * smoothstep(0.5, 0.9, aNoise(vec2(along * 2.0, vObj.y * 0.3) + seed.xy * 10.0)); // soot
    } else if (surf == ${LOOK.paving}) {
      // flagstones on top, each its own grey and none square with the next; coursed stone down its sides
      vec2 c = nl.y > 0.5 ? vObj.xz / 0.95 : uv / vec2(0.9, 0.42);
      float row = floor(c.y);
      c.x += 0.5 * mod(row, 2.0) + 0.37 * pHash(vec2(row, 3.0));
      vec2 f = fract(c);
      float joint = min(min(f.x, 1.0 - f.x) * (nl.y > 0.5 ? 0.95 : 0.9), min(f.y, 1.0 - f.y) * (nl.y > 0.5 ? 0.95 : 0.42));
      alb = tint * (0.8 + 0.34 * pHash(floor(c) + 7.0)) * (0.94 + 0.1 * smoothstep(0.3, 0.7, aNoise(vObj.xz * 2.1)));
      alb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.045 + fwd, joint)) * (1.0 - smoothstep(0.03, 0.08, fwd));
      alb = mix(alb, tMoss, (1.0 - smoothstep(0.0, 0.03, joint)) * smoothstep(0.45, 0.6, aNoise(vObj.xz * 0.9 + 5.0)) * 0.8 * step(0.5, nl.y));
      float tip = pHash(floor(c) + 3.0) - 0.5;
      bump = vec3(tip, 0.0, pHash(floor(c) + 11.0) - 0.5) * 0.06 * step(0.5, nl.y);
      rough = 0.8;
    } else if (surf == ${LOOK.cobbles}) {
      // setts, in rows across the lane, each its own stone; dirt and moss in the joints, and rain lying in the hollows
      vec2 c = vObj.xz / vec2(0.21, 0.15);
      float row = floor(c.y);
      c.x += 0.5 * mod(row, 2.0) + 0.3 * pHash(vec2(row, 5.0));
      vec2 f = fract(c), id = floor(c), q = (f - 0.5) * vec2(0.21, 0.15);
      float joint = min(min(f.x, 1.0 - f.x) * 0.21, min(f.y, 1.0 - f.y) * 0.15);
      float aa = 1.0 - smoothstep(0.004, 0.02, fwd);
      vec3 stone = tint * (0.62 + 0.5 * pHash(id)) * (0.9 + 0.18 * aNoise(vObj.xz * 1.3));
      float gap = 1.0 - smoothstep(0.004, 0.016 + fwd, joint);
      alb = mix(stone * (0.85 + 0.25 * smoothstep(0.0, 0.05, joint)), mix(vec3(0.07, 0.06, 0.045), tMoss, smoothstep(0.4, 0.7, aNoise(vObj.xz * 1.7))), gap * aa);
      bump = vec3(q.x, 0.0, q.y) * 4.0 * aa * (1.0 - gap);
      float wet = smoothstep(0.62, 0.7, aNoise(vObj.xz * 0.33 + 4.0));
      alb *= 1.0 - 0.45 * wet;
      rough = mix(0.82, 0.12, wet);
      bump *= 1.0 - wet;
      vec3 eye = cameraPosition - vObj;
      glow += tSky * 0.35 * wet * pow(1.0 - max(dot(eye * inversesqrt(max(dot(eye, eye), 1e-8)), n), 0.0), 3.0);
    } else if (surf == ${LOOK.earth}) {
      // trodden earth: lumps and pebbles, darker where it's wet
      alb = tint * (0.72 + 0.38 * aNoise(vObj.xz * 1.1)) * (0.88 + 0.24 * aNoise(vObj.xz * 7.0));
      float peb = step(0.94, pHash(floor(vObj.xz * 14.0)));
      alb = mix(alb, tint * 1.5, peb * 0.6);
      alb *= 1.0 - 0.35 * smoothstep(0.6, 0.72, aNoise(vObj.xz * 0.4 + 2.0));
      bump = vec3(aNoise(vObj.xz * 5.0) - 0.5, 0.0, aNoise(vObj.xz * 5.0 + 9.0) - 0.5) * 0.25;
    } else if (surf == ${LOOK.turf}) {
      // the ground under the grass: the meadow's own colour, patched with bare earth
      float k = aNoise(vObj.xz * 0.18), e = smoothstep(0.62, 0.78, aNoise(vObj.xz * 0.6 + 3.0));
      alb = mix(mix(tMoss, tMoss2, k) * (0.8 + 0.3 * aNoise(vObj.xz * 3.0)), vec3(0.16, 0.11, 0.06), e * 0.7);
    } else if (surf == ${LOOK.concrete}) {
      // cast concrete: the formwork's lines, stains, rust run down from the bolts, grime from the ground up
      vec2 cu = vec2(along, vObj.y);
      float form = 1.0 - smoothstep(0.0, 0.015 + fwd, abs(fract(cu.x / 1.2) - 0.5) * 1.2 - 0.58);
      alb = tint * (0.82 + 0.25 * aNoise(cu * 1.3 + seed.xy * 20.0)) * (1.0 - 0.25 * form);
      alb *= 1.0 - 0.3 * smoothstep(0.55, 0.8, aNoise(vec2(cu.x * 2.5, cu.y * 0.3) + seed.yz * 9.0));
      alb = mix(alb, vec3(0.2, 0.08, 0.03), smoothstep(0.75, 0.9, aNoise(vec2(cu.x * 6.0, cu.y * 0.6) + 40.0)) * 0.6);
      alb *= 1.0 - 0.5 * damp;
    } else if (surf == ${LOOK.iron} || surf == ${LOOK.sheet}) {
      // painted iron gone to rust in patches; corrugated sheet has its ribs
      float rust = smoothstep(0.5, 0.8, aNoise(vObj.xz * 3.0 + vObj.y * 2.0 + seed.xy * 9.0));
      if (surf == ${LOOK.sheet}) {
        float r = sin(across * 41.0);
        alb *= 0.85 + 0.15 * r;
        rust = max(rust, smoothstep(0.45, 0.75, aNoise(vec2(across * 2.0, vObj.y * 0.4) + seed.yz * 7.0)));
      }
      alb = mix(alb, vec3(0.2, 0.07, 0.025) * (0.8 + 0.4 * aNoise(vObj.xz * 20.0 + vObj.y * 9.0)), rust * 0.75);
      rough = 0.55 + 0.35 * rust;
    } else if (surf == ${LOOK.canvas} || surf == ${LOOK.awning}) {
      // canvas: the weave in it, stained; an awning in broad stripes (half of them)
      float st = surf == ${LOOK.awning} ? step(0.5, fract(across * 2.2 + 0.25)) * step(0.5, seed.x) : 0.0;
      alb = mix(tint, vec3(0.62, 0.58, 0.5), st) * (0.92 + 0.08 * sin(along * 300.0) * sin(across * 300.0) * (1.0 - smoothstep(0.002, 0.006, fwd)));
      alb *= 1.0 - 0.25 * smoothstep(0.5, 0.8, aNoise(uv * 2.0 + seed.yz * 10.0));
    } else if (surf == ${LOOK.soot}) {
      // burnt through: charred, cracked into blocks, ash on what faces up
      float cr = aNoise(uv * 9.0 + seed.xy * 30.0);
      alb = vec3(0.025, 0.022, 0.02) * (0.7 + 0.8 * cr) + tint * 0.05;
      alb = mix(alb, vec3(0.2, 0.19, 0.18), smoothstep(0.6, 0.9, n.y) * 0.5);
    } else if (surf == ${LOOK.glass}) {
      // a window: panes in a painted frame (the piece's colour), the room dim behind, the sky in the glass
      vec2 hw = vec2(nl.x > 0.5 ? hb.z : hb.x, hb.y), e2 = hw - abs(uv);
      float frame = 1.0 - smoothstep(0.065, 0.065 + fwd, min(e2.x, e2.y));
      float bars = 1.0 - smoothstep(0.022, 0.022 + fwd, min(abs(uv.x), abs(uv.y - hw.y * 0.3)));
      float glassK = (1.0 - max(frame, bars)) * step(0.5, max(nl.x, nl.z));
      if (glassK > 0.0) {
        vec3 V0 = cameraPosition - vObj;
        V0 *= inversesqrt(max(dot(V0, V0), 1e-8));
        vec3 rf = reflect(-V0, n);
        float fres = 0.12 + 0.88 * pow(1.0 - abs(dot(n, V0)), 4.0);
        vec3 sky = mix(tHaze * 0.7, tSky * 0.8, clamp(rf.y * 1.6 + 0.2, 0.0, 1.0));
        // The room behind it (interior mapping): a box of a room the window looks into, its walls, floor and ceiling
        // found per pixel where the eye's ray through the glass meets them, so it has depth as you walk by. Its size,
        // colours and picture are the window's own; it's lit dimly through the window, and some of them by a lamp.
        vec3 T = cross(vec3(0.0, 1.0, 0.0), n);
        T *= inversesqrt(max(dot(T, T), 1e-6));
        float sgn = dot(dFdx(vObj), T) * dFdx(uv.x) + dot(dFdy(vObj), T) * dFdy(uv.x) < 0.0 ? -1.0 : 1.0;
        vec3 rd = vec3(dot(-V0, T) * sgn, -V0.y, max(dot(V0, n), 0.03));
        vec3 ro = vec3(uv.x, uv.y, 0.0);
        float Wr = hw.x + 0.8 + 1.4 * seed.x, D = 2.2 + 2.4 * seed.y, Fb = hw.y + 0.8, Ct = hw.y + 0.55;
        vec3 tt = vec3(((rd.x >= 0.0 ? Wr : -Wr) - ro.x) / (rd.x + (rd.x >= 0.0 ? 1e-5 : -1e-5)), ((rd.y >= 0.0 ? Ct : -Fb) - ro.y) / (rd.y + (rd.y >= 0.0 ? 1e-5 : -1e-5)), D / rd.z);
        float t = min(tt.x, min(tt.y, tt.z));
        vec3 h = ro + rd * t;
        vec3 hue3 = clamp(abs(fract(pHash(seed.yz * 3.1) + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
        vec3 paint = mix(vec3(0.62, 0.58, 0.5), hue3, 0.22), rc;
        if (t == tt.y) {
          if (rd.y > 0.0) rc = vec3(0.6, 0.58, 0.55) * 0.8; // the ceiling
          else {
            float bd = fract(h.x / 0.16 + 0.5 * floor(h.z / 1.3));
            rc = vec3(0.3, 0.19, 0.1) * (0.8 + 0.35 * pHash(vec2(floor(h.x / 0.16), floor(h.z / 1.3)))) * (0.7 + 0.3 * smoothstep(0.0, 0.08, min(bd, 1.0 - bd)));
          }
        } else {
          rc = paint * (t == tt.z ? 1.0 : 0.82);
          // a panelled dado, darker; and on the back wall a picture
          if (h.y < -Fb + 0.9) rc = mix(paint, vec3(0.3, 0.22, 0.16), 0.55) * (0.85 + 0.15 * step(0.02, abs(h.y + Fb - 0.88)));
          if (t == tt.z) {
            vec2 pc = vec2((seed.x - 0.5) * Wr, 0.25), pq = abs(h.xy - pc);
            if (pq.x < 0.32 && pq.y < 0.4) rc = pq.x < 0.27 && pq.y < 0.35 ? mix(vec3(0.35, 0.08, 0.06), vec3(0.75, 0.6, 0.35), smoothstep(0.1, 0.0, length((h.xy - pc) * vec2(1.0, 0.8) - vec2(0.0, 0.08)))) : vec3(0.25, 0.17, 0.1);
          }
        }
        // light: the day's through the window (falling off with depth), and a lamp in a third of the rooms, some of
        // them on a failing bulb
        vec3 dayL = (tSky * 0.35 + tSunCol * 0.12 * smoothstep(-0.03, 0.08, tSun.y)) * (0.15 + 0.85 * tDay) / (1.0 + 0.1 * h.z * h.z);
        vec3 lp = vec3((seed.z - 0.5) * Wr, Ct - 0.45, D * 0.55) - h;
        float on = step(0.62, seed.z) * (1.0 - 0.7 * tDay);
        on *= seed.y > 0.9 ? step(0.35, pHash(vec2(floor(tTime * 9.0), seed.x * 50.0))) : 1.0;
        vec3 lampL = vec3(1.0, 0.6, 0.28) * 1.4 * on / (1.0 + 0.3 * dot(lp, lp));
        vec3 room = rc * (dayL + lampL + 0.003);
        // curtains drawn back to either side, in the window itself
        float cw = hw.x * (0.2 + 0.15 * seed.x), cur = smoothstep(hw.x - cw - fwd, hw.x - cw + fwd, abs(uv.x)) * step(0.3, seed.y);
        vec3 curtain = (hue3 * 0.3 + 0.2) * (0.75 + 0.25 * sin(uv.x * 55.0)) * (dayL * 1.5 + vec3(1.0, 0.62, 0.3) * 0.7 * on);
        room = mix(room, curtain, cur);
        glow += glassK * (mix(room, sky, fres * 0.85) + vec3(2.0) * pow(max(dot(rf, tSun), 0.0), 600.0));
        alb *= 1.0 - glassK;
        rough = mix(rough, 0.2, glassK);
      }
    } else if (surf == ${LOOK.rock}) {
      // limestone cliff: beds a metre or so thick, gently warped, each its own shade, split by joints into great blocks;
      // a dark crack under each bed's lip, weathered pale along it; streaked grey where rain runs down, and moss, grass
      // and ivy wherever water lies (the ledges, the foot)
      vec3 t = vec3(-n.z, 0.0, n.x);
      t *= inversesqrt(max(dot(t, t), 1e-6));
      float a = dot(vObj, t), y = vObj.y, fy = fwidth(y) + 1e-4;
      float bed = y / 1.15 + (aNoise(vec2(a * 0.06, 3.0)) - 0.5) * 1.4 + (aNoise(vec2(a * 0.31, 9.0)) - 0.5) * 0.25;
      float id = floor(bed), fb = fract(bed);
      float span = 1.6 + 2.6 * pHash(vec2(id, 1.7)), jc = a / span + pHash(vec2(id, 5.3)) + (aNoise(vec2(y * 1.3, id)) - 0.5) * 0.15;
      float jid = floor(jc), fj = fract(jc);
      vec3 c = tint * (0.8 + 0.26 * pHash(vec2(id, jid))) * (0.86 + 0.2 * aNoise(vec2(a, y) * 1.9)) * (0.92 + 0.12 * aNoise(vec2(a, y) * 7.0));
      float aa = 1.0 - smoothstep(0.08, 0.3, fy);
      c *= 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.05 + fy, fb)) * aa; // the crack under the bed above
      c *= 1.0 + 0.18 * smoothstep(0.75, 0.97, fb) * aa; // its weathered lip
      c *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.025 + fwidth(jc) * 1.5, min(fj, 1.0 - fj) * span)) * aa;
      float st = smoothstep(0.45, 0.85, aNoise(vec2(a * 0.9, y * 0.035 + 2.0))) * (0.5 + 0.5 * aNoise(vec2(a * 4.0, y * 0.2)));
      c = mix(c, c * vec3(0.52, 0.54, 0.52), st * 0.55);
      float green = max(smoothstep(0.72, 0.95, fb) * smoothstep(0.45, 0.7, aNoise(vec2(a * 0.5, id * 3.1))), (1.0 - smoothstep(0.2, 1.8, y + (aNoise(vec2(a * 0.4, 7.0)) - 0.5) * 1.5)));
      green = max(green, smoothstep(0.66, 0.8, aNoise(vec2(a * 0.18, y * 0.12) + 13.0)) * smoothstep(0.35, 0.6, aNoise(vec2(a, y) * 3.0)));
      c = mix(c, mix(tMoss, tMoss2, aNoise(vec2(a, y) * 2.3)) * (0.75 + 0.5 * aNoise(vec2(a, y) * 9.0)), green * 0.85);
      alb = c;
      bump = (t * (aNoise(vec2(a, y) * 2.0) - 0.5) * 0.5 + vec3(0.0, 1.0, 0.0) * (smoothstep(0.85, 1.0, fb) - (1.0 - smoothstep(0.0, 0.12, fb))) * 0.6) * aa;
      rough = 0.95;
    } else if (surf == ${LOOK.bark}) {
      // bark: long plates up the trunk, dark furrows between that wander, moss low down and on what faces the sky
      vec2 bp = vec2(atan(vLocal.z, vLocal.x + 1e-5) * 1.6 + aNoise(vec2(vLocal.y * 0.7, seed.x * 9.0)) * 1.2, vLocal.y * 0.32);
      float plate = aNoise(bp * vec2(2.2, 1.0) + seed.xy * 13.0);
      alb = tint * (0.78 + 0.36 * smoothstep(0.3, 0.7, plate));
      alb *= 1.0 - 0.5 * (1.0 - smoothstep(0.04, 0.12, abs(fract(bp.x * 1.3 + 0.3 * plate) - 0.5))) * (1.0 - smoothstep(0.3, 1.0, fwd * 6.0));
      float bm = max(1.0 - smoothstep(0.2, 1.4, vLocal.y + hb.y), smoothstep(0.55, 0.9, n.y)) * smoothstep(0.35, 0.7, aNoise(vObj.xz * 2.0 + vObj.y * 1.3));
      alb = mix(alb, tMoss * 0.9, bm * 0.65);
    }
  }`

// Puts the painting into a standard material: where its colour is set, its roughness, its normal and what it gives off.
// `pieces`: the attributes come from the Builder (houses, walls, props); else the look is the uniform `look` (floors).
function painted(mat: THREE.MeshStandardMaterial, pieces: boolean, look = 0) {
  const uLook = { value: look }
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, townUniforms, { uLook })
    if (pieces) s.defines = { ...s.defines, PIECES: 1 }
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${PARS_V}`).replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${MAIN_V}`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS_F}`)
      // after the haze's early out (main.ts): nothing is painted that the fog hides
      .replace('#include <alphahash_fragment>', '#include <alphahash_fragment>\nvec3 townGlow = vec3( 0.0 ), townBump = vec3( 0.0 ), townAlb = diffuseColor.rgb;\nfloat townRough = -1.0;\ntownPaint( townAlb, townGlow, townRough, townBump );\ndiffuseColor.rgb = townAlb;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif ( townRough >= 0.0 ) roughnessFactor = townRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalizeSafe( normal + mat3( viewMatrix ) * townBump );')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += townGlow;')
  }
  mat.customProgramCacheKey = () => (pieces ? 'town-pieces' : 'town-floor')
  return mat
}
// Every piece in the map: one material (and so one program), their colours in the geometry.
export const pieceMaterial = () => painted(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), true)
// A floor, cliff or ceiling painted as `look`, in `color` (world.ts's surfaces: no attributes of their own).
export const lookMaterial = (look: number, color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) =>
  painted(new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o }), false, look)

// Collects pieces and merges them, one mesh per material per cell of the plan.
// Ported from spacify (render/lit.ts Builder).
export class Builder {
  private parts: THREE.BufferGeometry[] = []
  private static seeds = 0
  private static _m = new THREE.Matrix4()
  private static _q = new THREE.Quaternion()
  private static _e = new THREE.Euler()
  private static _v = new THREE.Vector3()
  private static _s = new THREE.Vector3(1, 1, 1)

  // A piece (painted as `look`): `geo` built round its own middle, `m` puts it in place. Its own measure (where in it
  // each point is, which way each face looks, its half size and a seed) goes with it, so the shader can lay stone
  // courses, tile rows and worn edges on it.
  piece(look: number, color: THREE.ColorRepresentation, geo: THREE.BufferGeometry, m: THREE.Matrix4) {
    const g = geo.index ? geo.toNonIndexed() : geo
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k)
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    g.computeBoundingBox()
    const bb = g.boundingBox!, n = g.getAttribute('position').count
    const hx = (bb.max.x - bb.min.x) / 2, hy = (bb.max.y - bb.min.y) / 2, hz = (bb.max.z - bb.min.z) / 2
    const box = new Float32Array(n * 4), seed = (Builder.seeds = (Builder.seeds + 1) % 4093) * 0.6180339 + 0.37
    for (let i = 0; i < n; i++) box.set([hx, hy, hz, seed], i * 4)
    g.setAttribute('aLocal', new THREE.BufferAttribute((g.getAttribute('position').array as Float32Array).slice(), 3))
    g.setAttribute('aLN', new THREE.BufferAttribute((g.getAttribute('normal').array as Float32Array).slice(), 3))
    g.setAttribute('aBox', new THREE.BufferAttribute(box, 4))
    g.applyMatrix4(m)
    const c = new THREE.Color(color), col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(n).fill(look), 1))
    this.parts.push(g)
    return g
  }
  // A shape already shaped round its middle, at (x, y, z), turned by yaw.
  shape(look: number, color: THREE.ColorRepresentation, geo: THREE.BufferGeometry, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0) {
    Builder._q.setFromEuler(Builder._e.set(pitch, yaw, roll, 'YXZ'))
    return this.piece(look, color, geo, Builder._m.compose(Builder._v.set(x, y, z), Builder._q, Builder._s))
  }
  // a box piece: size (x, y, z), its middle at `at`, turned by `yaw` about y and then tilted by `pitch` about its own x
  block(look: number, color: THREE.ColorRepresentation, sx: number, sy: number, sz: number, at: number[], yaw = 0, pitch = 0, roll = 0) {
    return this.shape(look, color, new THREE.BoxGeometry(sx, sy, sz), at[0], at[1], at[2], yaw, pitch, roll)
  }
  // a box from corner to corner, in the world's axes
  box(look: number, color: THREE.ColorRepresentation, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    return this.block(look, color, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2])
  }
  // a beam from one point to another, `w` wide and `t` thick
  beam(look: number, color: THREE.ColorRepresentation, a: THREE.Vector3, b: THREE.Vector3, w: number, t = w) {
    const len = a.distanceTo(b)
    if (len < 1e-4) return
    const geo = new THREE.BoxGeometry(w, len, t)
    Builder._q.setFromUnitVectors(Builder._s.set(0, 1, 0), Builder._v.subVectors(b, a).normalize())
    Builder._s.set(1, 1, 1)
    return this.piece(look, color, geo, Builder._m.compose(Builder._v.addVectors(a, b).multiplyScalar(0.5), Builder._q, Builder._s))
  }
  get empty() {
    return !this.parts.length
  }

  // One mesh for each `cell` metres square of the plan (by where each part's middle is), each indexed (corners shared):
  // the camera draws only the cells it sees.
  meshes(material: THREE.Material, cell = 1e9) {
    const cells = new Map<string, THREE.BufferGeometry[]>()
    const c = new THREE.Vector3()
    for (const p of this.parts) {
      if (!p.boundingBox) p.computeBoundingBox()
      p.boundingBox!.getCenter(c)
      const key = `${Math.floor(c.x / cell)},${Math.floor(c.z / cell)}`
      ;(cells.get(key) ?? cells.set(key, []).get(key)!).push(p)
    }
    const out: THREE.Mesh[] = []
    for (const list of cells.values()) {
      const merged = mergeGeometries(list, false)!
      const g = mergeVertices(merged, 1e-5)
      merged.dispose()
      g.computeBoundingSphere()
      out.push(new THREE.Mesh(g, material))
    }
    for (const p of this.parts) p.dispose()
    this.parts = []
    return out
  }
}

// ---- Houses: ported from spacify (src/city/houses.ts) -------------------------------------------------------------

const PLASTER = ['#d9cdb2', '#d8c39c', '#cfae8c', '#bfc8b5', '#c5c9cc', '#ddd2c0', '#c9a084', '#cdbb8e']
const ROOF = ['#9a4e30', '#8a4430', '#a05a34', '#80392c', '#565961', '#4a4d50']
const SHUTTER = ['#3a5a40', '#344e6a', '#6e3226', '#4a6670', '#584a6e', '#2a4030']
const TIMBER = '#4a3322'
const STONE = '#948a7c'
const FLOWERS = ['#e8506a', '#f2c84a', '#f4f0f0', '#c86ad8', '#f08a3a', '#e84a3a']
export const DOOR = { half: 0.5, h: 2.2 }

// A house's state: kept up and lived in; shut up, its windows boarded and ivy over it; or burnt out, roofless.
export type Kept = 'lived' | 'boarded' | 'burnt'

// One house. (cx, cz): its middle; w along its front, d deep; `face`: which way its front looks (0 -z, 1 +x, 2 +z,
// 3 -x); g: the ground's height there. The door's in its front, a lamp beside it (in `glow`, a basic material's builder:
// the lamp's glass).
export function house(b: Builder, glow: THREE.Vector3[], rnd: () => number, cx: number, cz: number, w: number, d: number, face: number, g: number, floors: number, kept: Kept) {
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
  const yaw = -face * (Math.PI / 2) // local -v (its front) points the way it faces
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1)
  // local (u along the front, y, v back from the front) to the world
  const at = (u: number, y: number, v: number) => [cx + u * cy + v * sy, y, cz - u * sy + v * cy]
  const burnt = kept === 'burnt', boarded = kept === 'boarded'
  // a box piece from local corners
  const P = (look: number, col: THREE.ColorRepresentation, u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, extraYaw = 0) =>
    b.block(burnt && look !== LOOK.stone && look !== LOOK.brick ? LOOK.soot : look, col, Math.abs(u1 - u0), Math.abs(y1 - y0), Math.abs(v1 - v0), at((u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2), yaw + extraYaw)
  // a box piece like P's, but its front face (-v) has the door's opening in it, from its foot up to `top`
  const holed = (look: number, col: THREE.ColorRepresentation, u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, door: number, top: number) => {
    const sx = u1 - u0, sy2 = y1 - y0, sz = v1 - v0, box = new THREE.BoxGeometry(sx, sy2, sz).toNonIndexed()
    const P0 = box.getAttribute('position').array as Float32Array, N0 = box.getAttribute('normal').array as Float32Array
    const pos: number[] = [], nor: number[] = []
    for (let i = 0; i < P0.length / 3; i++) if (N0[i * 3 + 2] > -0.5) (pos.push(P0[i * 3], P0[i * 3 + 1], P0[i * 3 + 2]), nor.push(N0[i * 3], N0[i * 3 + 1], N0[i * 3 + 2]))
    const z = -sz / 2, hx0 = door - DOOR.half - (u0 + u1) / 2, hx1 = door + DOOR.half - (u0 + u1) / 2, hy = top - (y0 + y1) / 2
    const quad = (x0: number, a0: number, x1: number, a1: number) => {
      pos.push(x0, a0, z, x0, a1, z, x1, a0, z, x1, a0, z, x0, a1, z, x1, a1, z)
      for (let k = 0; k < 6; k++) nor.push(0, 0, -1)
    }
    quad(-sx / 2, -sy2 / 2, hx0, sy2 / 2)
    quad(hx1, -sy2 / 2, sx / 2, sy2 / 2)
    quad(hx0, hy, hx1, sy2 / 2)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    _q.setFromEuler(_e.set(0, yaw, 0, 'YXZ'))
    const [x, y, zz] = at((u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2)
    b.piece(burnt ? LOOK.soot : look, col, geo, _m.compose(_v.set(x, y, zz), _q, ONE))
    box.dispose()
  }
  const style = rnd() // < 0.5 timber-framed, < 0.78 rendered with trim, else a stone ground floor
  const framed = style < 0.5, stoneFloor = style >= 0.78
  const wall = framed ? pick(['#d9cdb2', '#ddd2c0', '#d8c39c']) : pick(PLASTER)
  const roof = pick(ROOF), shutter = pick(SHUTTER), trim = framed ? TIMBER : '#d8d2c4'
  const FH = 2.8, base = g + 0.55, H = base + floors * FH
  const w2 = w / 2, d2 = d / 2
  const plasterLook = boarded ? LOOK.ivy : LOOK.plaster // shut up for years: the ivy's over it

  // plinth (the walls go up once the door's placed: they have its opening in them)
  P(LOOK.stone, STONE, -w2 - 0.08, g - 0.5, -d2 - 0.08, w2 + 0.08, base, d2 + 0.08)

  // the frame: posts at the corners, a beam at each floor and the eaves (framed houses); or painted quoins and a band
  // at each floor (rendered ones)
  const t = framed ? 0.22 : 0.3, o = framed ? 0.04 : 0.03
  for (const [u, v] of [[-w2, -d2], [w2, -d2], [w2, d2], [-w2, d2]]) {
    const su = Math.sign(u), sv = Math.sign(v)
    P(framed ? LOOK.timber : LOOK.plaster, trim, u - su * (t - o), stoneFloor ? base + FH : base, v + sv * o, u + su * o, H, v - sv * (t - o))
  }
  for (let f = framed ? 0 : 1; f <= floors; f++) {
    const y = base + f * FH, hh = framed ? 0.11 : 0.07
    if (!framed && f === floors) continue
    P(framed ? LOOK.timber : LOOK.plaster, trim, -w2 - o, y - hh, -d2 - o, w2 + o, y + hh, -d2 + 0.1)
    P(framed ? LOOK.timber : LOOK.plaster, trim, -w2 - o, y - hh, d2 - 0.1, w2 + o, y + hh, d2 + o)
    P(framed ? LOOK.timber : LOOK.plaster, trim, -w2 - o, y - hh, -d2 - o, -w2 + 0.1, y + hh, d2 + o)
    P(framed ? LOOK.timber : LOOK.plaster, trim, w2 - 0.1, y - hh, -d2 - o, w2 + o, y + hh, d2 + o)
  }

  // windows: front and back, a row a floor; one a floor in each end wall. The door's in the front, off the middle.
  const n = Math.max(1, Math.floor((w - 1.2) / 2.5))
  const doorAt = ((Math.floor(rnd() * n) + 0.5) / n) * w - w2
  if (stoneFloor) {
    holed(LOOK.stone, '#a09684', -w2, base, -d2, w2, base + FH, d2, doorAt, base + DOOR.h)
    P(plasterLook, wall, -w2, base + FH, -d2, w2, H, d2)
    P(LOOK.stone, '#8a8274', -w2 - 0.06, base + FH - 0.12, -d2 - 0.06, w2 + 0.06, base + FH + 0.06, d2 + 0.06)
  } else holed(plasterLook, wall, -w2, base, -d2, w2, H, d2, doorAt, base + DOOR.h)
  // a framed house's walls are its frame: a stud between each two windows, a rail under them, studs beside the end
  // walls' windows and braces in the bays outside those, and in each gable two struts up to its king post
  const U = new THREE.Vector3(cy, 0, -sy), Vv = new THREE.Vector3(sy, 0, cy), Y = new THREE.Vector3(0, 1, 0)
  const X = new THREE.Vector3(), Yb = new THREE.Vector3(), Z = new THREE.Vector3()
  const timber = (a0: number, y0: number, a1: number, y1: number, off: number, alongU: boolean, out: number) => {
    const A = alongU ? U : Vv, N = alongU ? Vv : U
    X.copy(A).multiplyScalar(a1 - a0).addScaledVector(Y, y1 - y0)
    const L = X.length()
    X.normalize()
    Z.copy(N).multiplyScalar(out)
    Yb.crossVectors(Z, X)
    const [x, y, z] = alongU ? at((a0 + a1) / 2, (y0 + y1) / 2, off) : at(off, (y0 + y1) / 2, (a0 + a1) / 2)
    _m.makeBasis(X, Yb, Z).setPosition(x, y, z)
    b.piece(burnt ? LOOK.soot : LOOK.timber, TIMBER, new THREE.BoxGeometry(L, 0.17, 0.1), _m)
  }
  if (framed) {
    for (let f = 0; f < floors; f++) {
      const y0 = base + f * FH + 0.11, y1 = base + (f + 1) * FH - 0.11, rail = base + f * FH + 0.52
      for (const side of [-1, 1]) {
        const v = side * (d2 + 0.02)
        for (let k = 1; k < n; k++) P(LOOK.timber, TIMBER, (k / n) * w - w2 - 0.09, y0, v - 0.05, (k / n) * w - w2 + 0.09, y1, v + 0.05)
        const gaps = f === 0 && side < 0 ? [[-w2, doorAt - 0.62], [doorAt + 0.62, w2]] : [[-w2, w2]]
        for (const [a0, a1] of gaps) if (a1 - a0 > 0.3) P(LOOK.timber, TIMBER, a0, rail - 0.08, v - 0.05, a1, rail + 0.08, v + 0.05)
        const u = side * (w2 + 0.02)
        for (const e of [-1, 1]) {
          P(LOOK.timber, TIMBER, u - 0.05, y0, e * 1.15 - 0.09, u + 0.05, y1, e * 1.15 + 0.09)
          timber(e * (d2 - 0.2), y0 + 0.05, e * 1.32, y1 - 0.05, u, false, side)
        }
        P(LOOK.timber, TIMBER, u - 0.05, rail - 0.08, -d2, u + 0.05, rail + 0.08, d2)
      }
    }
  }
  const shutters = rnd() < 0.7, frameCol = framed ? '#d8d2c4' : pick(['#d8d2c4', '#d8d2c4', shutter])
  const win = (u: number, y: number, side: number, along: boolean) => {
    // side: which wall (front -1, back +1 for along-u walls; left -1, right +1 for the ends)
    const ww = 1.0, wh = 1.3
    // boarded up: planks nailed across the opening, every which way; burnt: a black hole
    const shut = boarded || (rnd() < 0.12 && !burnt)
    const glass = (u0: number, y0: number, v0: number, u1: number, y1: number, v1: number) => {
      if (burnt) return P(LOOK.soot, '#000000', u0, y0, v0, u1, y1, v1)
      P(LOOK.glass, frameCol, u0, y0, v0, u1, y1, v1)
      if (!shut) return
      for (let k = 0; k < 3; k++) {
        const [x, yy, z] = at((u0 + u1) / 2, y0 + (k + 0.6) * (wh / 3.2), (v0 + v1) / 2)
        const out = along ? side * 0.1 : 0
        const [ox, , oz] = along ? [sy * out, 0, cy * out] : [cy * side * 0.1, 0, -sy * side * 0.1]
        b.block(LOOK.boards, pick(['#6a5236', '#5a4630', '#7a6448']), along ? ww + 0.2 : 0.04, 0.17, along ? 0.04 : ww + 0.2, [x + ox, yy, z + oz], yaw, 0, (rnd() - 0.5) * 0.3)
      }
    }
    if (along) {
      const v = side * (d2 + 0.03)
      glass(u - ww / 2, y, v - 0.07, u + ww / 2, y + wh, v + 0.07)
      P(LOOK.stone, '#bfb6a4', u - ww / 2 - 0.12, y - 0.1, v - side * 0.02, u + ww / 2 + 0.12, y, v + side * 0.16)
      if (framed) P(LOOK.timber, TIMBER, u - ww / 2 - 0.1, y + wh, v - side * 0.0, u + ww / 2 + 0.1, y + wh + 0.18, v + side * 0.06)
      if (shutters && !shut) for (const s of [-1, 1]) P(LOOK.boards, shutter, u + s * (ww / 2 + 0.03), y - 0.02, v - side * 0.0, u + s * (ww / 2 + 0.52), y + wh + 0.02, v + side * 0.05)
      if (y < base + FH && rnd() < (kept === 'lived' ? 0.6 : 0.3) && !burnt) {
        P(LOOK.boards, pick(['#6a4a2e', shutter]), u - ww / 2, y - 0.38, v, u + ww / 2, y - 0.1, v + side * 0.28) // a box for flowers
        if (kept === 'lived') { // in flower: leaves, and blooms in one colour or two
          const bloom = [pick(FLOWERS), pick(FLOWERS)]
          P(LOOK.plain, '#3e6a2c', u - ww / 2 + 0.04, y - 0.1, v + side * 0.03, u + ww / 2 - 0.04, y + 0.06, v + side * 0.25)
          for (let k = 0; k < 6; k++) {
            const x0 = u - ww / 2 + 0.08 + (k / 6) * (ww - 0.16)
            P(LOOK.plain, bloom[k % 2], x0, y + 0.02, v + side * (0.06 + 0.1 * (k % 2)), x0 + 0.12, y + 0.14, v + side * (0.16 + 0.1 * (k % 2)))
          }
        }
      }
    } else {
      const uu = side * (w2 + 0.03)
      glass(uu - 0.07, y, u - ww / 2, uu + 0.07, y + wh, u + ww / 2)
      P(LOOK.stone, '#bfb6a4', uu - side * 0.02, y - 0.1, u - ww / 2 - 0.12, uu + side * 0.16, y, u + ww / 2 + 0.12)
      if (shutters && !shut) for (const s of [-1, 1]) P(LOOK.boards, shutter, uu, y - 0.02, u + s * (ww / 2 + 0.03), uu + side * 0.05, y + wh + 0.02, u + s * (ww / 2 + 0.52))
    }
  }
  for (let f = 0; f < floors; f++) {
    const y = base + f * FH + 0.75
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) / n) * w - w2
      if (!(f === 0 && Math.abs(u - doorAt) < 0.1)) win(u, y, -1, true)
      if (rnd() < 0.85) win(u, y, 1, true)
    }
    if (d > 6.5) for (const s of [-1, 1]) if (rnd() < 0.7) win(0, y, s, false)
  }
  // the door: boards in a stone frame, a step, a lamp over it
  const dv = -d2 - 0.03
  P(LOOK.stone, '#b4ab98', doorAt - 0.75, base - 0.05, dv - 0.08, doorAt - DOOR.half, base + DOOR.h, dv + 0.03)
  P(LOOK.stone, '#b4ab98', doorAt + DOOR.half, base - 0.05, dv - 0.08, doorAt + 0.75, base + DOOR.h, dv + 0.03)
  P(LOOK.stone, '#b4ab98', doorAt - 0.75, base + DOOR.h, dv - 0.08, doorAt + 0.75, base + 2.45, dv + 0.03)
  P(burnt ? LOOK.soot : LOOK.boards, pick(['#5a3420', shutter, '#2a4430', '#6a2820']), doorAt - DOOR.half, base, dv + 0.04, doorAt + DOOR.half, base + DOOR.h, dv + 0.1)
  if (boarded) for (const s of [-1, 1]) b.block(LOOK.boards, '#6a5236', 0.16, 2.5, 0.04, at(doorAt, base + 1.1, dv - 0.02), yaw, 0, s * 0.42) // nailed shut
  P(LOOK.stone, STONE, doorAt - 0.9, g - 0.2, dv - 0.75, doorAt + 0.9, base - 0.02, dv)
  if (rnd() < 0.5 && !burnt) P(LOOK.tile, roof, doorAt - 0.9, base + 2.55, dv - 0.75, doorAt + 0.9, base + 2.68, dv + 0.05) // a little hood
  if (kept === 'lived') glow.push(new THREE.Vector3(...at(doorAt + 0.95, base + 2.2, dv - 0.12)))
  P(LOOK.iron, '#24211e', doorAt + 0.95 - 0.1, base + 2.29, dv - 0.22, doorAt + 0.95 + 0.1, base + 2.34, dv - 0.02)
  P(LOOK.iron, '#24211e', doorAt + 0.95 - 0.02, base + 2.2, dv - 0.05, doorAt + 0.95 + 0.02, base + 2.24, dv + 0.02)

  // the roof: two slopes of tile, the ridge capped, barge boards down the gables, the gables filled. Burnt out, only
  // the charred rafters are left.
  const pitch = THREE.MathUtils.degToRad(36 + rnd() * 12), over = 0.5, rise = d2 * Math.tan(pitch)
  const L = (d2 + over) / Math.cos(pitch), wr = w + 0.7
  for (const side of [-1, 1]) {
    const vm = (side * (d2 + over)) / 2, ym = H + rise - ((d2 + over) / 2) * Math.tan(pitch)
    const nx = Math.sin(pitch) * side, ny = Math.cos(pitch)
    if (burnt) {
      for (let k = 0; k < 5; k++) {
        if (rnd() < 0.35) continue
        const [x, y, z] = at(-w2 + (k + 0.5) * (w / 5), ym, vm)
        b.block(LOOK.soot, '#000', 0.14, 0.18, L * (0.5 + 0.5 * rnd()), [x, y, z], yaw + (side < 0 ? Math.PI : 0), pitch)
      }
      continue
    }
    const [x, y, z] = at(0, ym + ny * 0.09, vm + nx * 0.09)
    b.block(LOOK.tile, roof, wr, 0.16, L, [x, y, z], yaw + (side < 0 ? Math.PI : 0), pitch)
    for (const e of [-1, 1]) {
      const [bx, by, bz] = at(e * (wr / 2 + 0.03), ym + ny * 0.02, vm + nx * 0.02)
      b.block(LOOK.timber, TIMBER, 0.07, 0.3, L, [bx, by, bz], yaw + (side < 0 ? Math.PI : 0), pitch)
    }
  }
  if (!burnt) P(LOOK.tile, new THREE.Color(roof).multiplyScalar(0.8), -wr / 2 - 0.05, H + rise + 0.02, -0.2, wr / 2 + 0.05, H + rise + 0.24, 0.2)
  const tri = new THREE.Shape([new THREE.Vector2(-d2, 0), new THREE.Vector2(d2, 0), new THREE.Vector2(0, rise)])
  for (const e of [-1, 1]) {
    const gg = new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false }).translate(0, -rise / 2, -0.1)
    _q.setFromEuler(_e.set(0, yaw - Math.PI / 2, 0, 'YXZ'))
    const [x, y, z] = at(e * (w2 - 0.1), H + rise / 2, 0)
    b.piece(burnt ? LOOK.soot : plasterLook, wall, gg, _m.compose(_v.set(x, y, z), _q, ONE))
    if (framed && !burnt) {
      P(LOOK.timber, TIMBER, e * w2 - 0.1, H + 0.02, -0.1, e * w2 + e * 0.05, H + rise * 0.85, 0.1)
      for (const sv of [-1, 1]) timber(sv * d2 * 0.62, H + 0.1, sv * 0.12, H + rise * 0.55, e * (w2 + 0.02), false, e)
    }
  }
  // the chimney, through the roof near one end
  if (rnd() < 0.8) {
    const cu = (rnd() < 0.5 ? -1 : 1) * (w2 - 1.2), cv = (rnd() - 0.5) * d2 * 0.6
    const top = H + rise + 0.9 + rnd() * 0.5
    P(LOOK.brick, pick(['#8a4a38', '#985a44', '#7c4a3c']), cu - 0.38, H + rise * 0.3, cv - 0.38, cu + 0.38, top, cv + 0.38)
    P(LOOK.stone, '#8a8274', cu - 0.48, top, cv - 0.48, cu + 0.48, top + 0.14, cv + 0.48)
  }
  return { top: H + rise, door: at(doorAt, g, dv - 0.4), front: at(0, base + 2.6, -d2 - 0.06), yaw }
}

// A picket fence from (x0, z0) to (x1, z1) on the ground, after spacify's (houses.ts fence).
export function fence(b: Builder, x0: number, z0: number, x1: number, z1: number, y: number, col = '#b8b0a0') {
  const len = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(-(z1 - z0), x1 - x0)
  const ux = (x1 - x0) / len, uz = (z1 - z0) / len
  const n = Math.max(1, Math.round(len / 2.2))
  for (let i = 0; i < n; i++) {
    const a = i / n, c = (i + 1) / n
    const mx = x0 + (ux * len * (a + c)) / 2, mz = z0 + (uz * len * (a + c)) / 2
    for (const h of [0.35, 0.75]) b.block(LOOK.boards, col, len / n, 0.08, 0.04, [mx, y + h, mz], yaw)
    for (let k = 0; k < 5; k++) {
      const f = a + ((c - a) * (k + 0.5)) / 5, px = x0 + ux * len * f, pz = z0 + uz * len * f
      b.block(LOOK.boards, col, 0.09, 0.95, 0.03, [px + Math.sin(yaw) * 0.04, y + 0.47, pz + Math.cos(yaw) * 0.04], yaw, 0, (Math.sin(px * 13.1 + pz * 7.3) - 0.5) * 0.06)
    }
  }
}
