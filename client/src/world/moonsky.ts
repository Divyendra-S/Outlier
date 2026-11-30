// The sky over Selene Station, painted once on the GPU into a cube map (kit.ts skybox): everything infinitely far that
// doesn't move. The Milky Way, lumpy with star clouds, cut by dark dust lanes, pink where stars are being born; the
// Magellanic Clouds, a spiral galaxy seen at a slant and specks of fainter ones; a few million faint stars, thickest along
// the band; the Sun's corona and the zodiacal light over the south-west horizon; the far massifs in earthshine, their
// highest peaks catching the Sun from below the horizon. Earth, the bright stars (they bloom) and the satellite are
// drawn live over it in moon.ts.
//
// GLSL, defining vec3 sky(vec3 d): the linear color along unit direction d (y up). Uniforms: pole, bandA, bandB, core
// (the galactic frame: see moon.ts), sun, earth, lmc, smc, spiral (directions), fog (the dark under the horizon).
export const MOON_SKY = /* glsl */ `
  #define PI 3.14159265
  uniform vec3 pole, bandA, bandB, sun, earth, lmc, smc, spiral, fog;
  uniform float core;

  // hashes without sin(): the same pattern on every GPU
  float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
  float vnoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), f.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), f.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  // 0-1, mean 0.5
  float fbm(vec3 p, int n) {
    float s = 0.0, a = 0.5, t = 0.0;
    for (int i = 0; i < 8; i++) {
      if (i >= n) break;
      s += a * vnoise(p);
      t += a;
      p = p * 2.03 + vec3(1.7, 9.2, 3.1);
      a *= 0.5;
    }
    return s / t;
  }
  float wrapAngle(float a) { return mod(a + PI, 2.0 * PI) - PI; }
  float sq(float x) { return x * x; }

  // Faint stars, too many to draw one by one: in a 3D grid of R cells to the radian, each cell near the sphere holds a
  // star with chance dens, a soft point sig texels across, mostly faint (a few bright), red dwarfs to blue giants.
  vec3 grain(vec3 d, float R, float dens, float bright, float sig) {
    vec3 p = d * R, c0 = floor(p), col = vec3(0.0);
    float s = sig * texel * R; // texels -> cells
    for (int z = -1; z <= 1; z++)
      for (int y = -1; y <= 1; y++)
        for (int x = -1; x <= 1; x++) {
          vec3 c = c0 + vec3(x, y, z);
          vec3 h = h33(c);
          if (h.x > dens) continue;
          vec3 q = c + 0.5 + (h33(c + 7.31) - 0.5) * 0.9;
          float L = length(q);
          if (abs(L - R) > 0.5) continue; // one shell of cells: the same number of stars to the square degree everywhere
          float r = length(d - q / L) * R;
          col += mix(vec3(1.0, 0.78, 0.56), vec3(0.72, 0.84, 1.0), h.z) * pow(h.y, 6.0) * bright * exp(-r * r / (2.0 * s * s));
        }
    return col;
  }

  // A patch of sky round direction c, flattened: in units of r, turned by turn.
  vec2 onPatch(vec3 d, vec3 c, float r, float turn) {
    vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), c)), v = cross(c, u);
    vec2 q = vec2(dot(d, u), dot(d, v)) / r;
    float cs = cos(turn), sn = sin(turn);
    return vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y);
  }
  // A cloud of glowing gas on the band: at galactic (l, b), r across, ragged.
  float nebula(vec2 g, vec2 at, float r, float seed) {
    vec2 p = (g - at) / r;
    float k = exp(-dot(p, p));
    return k * smoothstep(0.3, 0.85, fbm(vec3(p * 2.5, seed), 5) + 0.35 * k);
  }

  // The Milky Way. dens: how crowded the faint stars are here (for grain).
  vec3 milkyWay(vec3 d, out float dens) {
    float b = asin(clamp(dot(d, pole), -1.0, 1.0));
    float l = wrapAngle(atan(dot(d, bandB), dot(d, bandA)) - core);
    dens = 0.0;
    if (abs(b) > 0.75) return vec3(0.0);
    vec2 g = vec2(l, b);
    float toCore = exp(-l * l / 0.8);
    // the disk thins away from the plane, broadest and brightest toward the core; brighter arms here and there
    float disk = exp(-abs(b) / mix(0.075, 0.13, toCore)) * (0.4 + 0.75 * toCore + 0.4 * exp(-sq(l + 1.25) / 0.05) + 0.25 * exp(-sq(l - 1.55) / 0.12));
    float bulge = exp(-(l * l / 0.06 + b * b / 0.03));
    // star clouds: the glow is lumpy at every scale
    float clouds = smoothstep(0.32, 0.74, fbm(d * 5.5 + 2.0, 6));
    float mottle = 0.6 + 0.8 * fbm(d * 45.0, 4);
    float light = (disk * (0.3 + 1.0 * clouds) + bulge * 1.3) * mottle;
    vec3 col = mix(vec3(0.64, 0.75, 1.0), vec3(1.0, 0.86, 0.66), clamp(bulge * 1.5 + toCore * 0.3, 0.0, 1.0)) * light * 0.08;
    dens = clamp(disk * (0.4 + 0.8 * clouds) + bulge, 0.0, 1.0);
    // dust: a dark lane down the band, split and ragged toward the core; dark clouds and streamers off it. It dims and
    // reddens whatever is behind.
    if (abs(b) < 0.4) {
      vec3 w = d * 3.0;
      w += 0.5 * vec3(fbm(w * 1.7 + 4.0, 4), fbm(w * 1.7 + 9.0, 4), fbm(w * 1.7 + 13.0, 4));
      float fil = 1.0 - abs(2.0 * fbm(w * 2.4, 6) - 1.0); // ridged: filaments where it's near 1
      float b0 = 0.012 * sin(l * 2.7 + 0.6) + 0.03 * (fbm(vec3(l * 2.5, 0.5, 2.0), 3) - 0.5);
      float lane = exp(-sq((b - b0) / mix(0.022, 0.05, toCore)));
      float tau = 2.4 * lane * smoothstep(0.45, 0.9, fil) + 1.3 * lane * smoothstep(0.45, 0.7, fbm(w * 4.0, 4))
                + 1.8 * exp(-b * b / 0.025) * smoothstep(0.78, 0.95, fil) * smoothstep(0.45, 0.65, fbm(w * 1.2 + 7.0, 4));
      col *= exp(-tau * vec3(0.7, 1.0, 1.4));
      dens *= exp(-tau);
      // gas where stars are being born: pink knots along the plane, and a few great clouds
      float hii = smoothstep(0.68, 0.88, fbm(d * 11.0 + 21.0, 5)) * exp(-b * b / 0.004) * (0.3 + toCore);
      hii += 2.5 * nebula(g, vec2(-1.25, -0.012), 0.05, 3.0) + 2.0 * nebula(g, vec2(0.12, -0.03), 0.022, 5.0) + 1.2 * nebula(g, vec2(0.62, 0.01), 0.03, 7.0);
      col += vec3(1.0, 0.3, 0.42) * hii * 0.03 * exp(-tau * 0.5);
    }
    // over the core, a little off the band: a bright orange star in a yellow haze, a blue reflection cloud by it
    col += vec3(1.0, 0.6, 0.3) * 0.05 * nebula(g, vec2(-0.07, 0.27), 0.035, 11.0) + vec3(0.35, 0.55, 1.0) * 0.045 * nebula(g, vec2(-0.015, 0.32), 0.028, 13.0);
    return col;
  }

  // A spiral galaxy seen at a slant: a warm bulge, two blue arms winding out with pink knots, dust along their inner
  // edges and a dark lane across the near side.
  vec3 spiralGalaxy(vec3 d) {
    if (dot(d, spiral) < cos(0.45)) return vec3(0.0);
    vec2 s = onPatch(d, spiral, 0.18, -0.5);
    vec2 q = vec2(s.x, s.y / 0.36); // tilted about 70° from face-on
    float r = length(q), th = atan(q.y, q.x);
    float n = fbm(vec3(q * 3.5, 5.0), 5);
    float arm = th - log(max(r, 0.02)) / 0.3 + 2.2 * n;
    float arms = pow(0.5 + 0.5 * cos(2.0 * arm), 2.0);
    float disk = exp(-r / 0.25) * (1.0 - smoothstep(0.8, 1.2, r));
    float bulge = exp(-r * r / 0.01) + 0.4 * exp(-r / 0.06);
    float knots = smoothstep(0.66, 0.86, fbm(vec3(q * 20.0, 8.0), 4)) * arms * disk;
    vec3 col = vec3(1.0, 0.85, 0.64) * bulge * 0.45
             + vec3(0.7, 0.8, 1.0) * disk * (0.12 + 0.9 * arms) * (0.7 + 0.6 * fbm(vec3(q * 12.0, 3.0), 4)) * 0.28
             + vec3(1.0, 0.45, 0.7) * knots * 0.2;
    float dust = pow(0.5 + 0.5 * cos(2.0 * arm - 1.0), 6.0) * smoothstep(0.08, 0.3, r) * disk * 2.5
               + 1.8 * exp(-sq((s.y + 0.1) / 0.035)) * (1.0 - smoothstep(0.25, 0.75, abs(s.x)));
    return col * exp(-dust * vec3(1.4, 1.8, 2.4));
  }

  // An irregular galaxy, a satellite of ours: a bar of old stars in a lumpy halo, pink clouds of gas, the biggest off
  // the end of the bar. Adds to dens where its stars crowd.
  vec3 cloud(vec3 d, vec3 c, float R, float turn, float seed, float giant, inout float dens) {
    if (dot(d, c) < cos(R * 2.2)) return vec3(0.0);
    vec2 q = onPatch(d, c, R, turn);
    float halo = exp(-dot(q, q) / 0.3);
    float bar = exp(-(q.x * q.x / 0.14 + q.y * q.y / 0.018));
    float clump = smoothstep(0.32, 0.78, fbm(vec3(q * 3.5, seed), 5));
    float stars = (bar * 0.9 + halo * (0.2 + 0.8 * clump)) * (0.6 + 0.8 * fbm(vec3(q * 16.0, seed + 2.0), 4));
    dens = clamp(dens + stars * 0.7, 0.0, 1.0);
    vec2 t = q - vec2(-0.42, 0.18);
    float big = exp(-dot(t, t) / 0.005) + 0.8 * exp(-dot(t, t) / 0.03) * smoothstep(0.35, 0.8, fbm(vec3(t * 14.0, seed + 5.0), 5));
    float hii = smoothstep(0.72, 0.9, fbm(vec3(q * 7.0, seed + 9.0), 4)) * halo;
    return vec3(0.8, 0.85, 1.0) * stars * 0.06 + vec3(1.0, 0.34, 0.5) * (big * giant + hii * 0.5) * 0.07;
  }

  // Galaxies far beyond: specks, a pixel or a few, oval, any which way.
  vec3 faraway(vec3 d) {
    vec3 col = vec3(0.0);
    for (int i = 0; i < 48; i++) {
      vec3 h = h33(vec3(float(i), 3.7, 1.9));
      vec3 c = normalize(h * 2.0 - 1.0 + vec3(0.0, 0.35, 0.0));
      float r = mix(0.0025, 0.007, h33(c * 9.1).x);
      if (dot(d, c) < cos(r * 4.0)) continue;
      vec2 q = onPatch(d, c, r, h.z * 6.3);
      q.y /= mix(0.25, 1.0, h.x);
      col += mix(vec3(1.0, 0.86, 0.7), vec3(0.75, 0.82, 1.0), h.y) * (exp(-dot(q, q) * 1.5) * 0.04 + exp(-dot(q, q) * 12.0) * 0.06);
    }
    return col;
  }

  // The Sun, just under the horizon: its pearly corona in streamers, and the zodiacal light, a faint cone leaning up
  // along the ecliptic.
  vec3 sunGlow(vec3 d) {
    float a = acos(clamp(dot(d, sun), -1.0, 1.0));
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), sun)), up = cross(sun, side);
    float pa = atan(dot(d, up), dot(d, side));
    float streak = 0.5 + 1.0 * pow(fbm(vec3(cos(pa) * 3.0, sin(pa) * 3.0, 1.0), 4), 2.0);
    float corona = 0.45 * exp(-a / 0.012) + 0.12 * exp(-a / 0.05) * streak + 0.025 * exp(-a / 0.16) * streak;
    vec3 ecl = normalize(up * cos(0.42) + side * sin(0.42)), n = cross(sun, ecl);
    float along = atan(dot(d, ecl), dot(d, sun)), off = asin(clamp(dot(d, n), -1.0, 1.0));
    float zodi = along > 0.0 ? exp(-along / 0.5) * exp(-off * off / (2.0 * sq(0.05 + 0.16 * along))) : 0.0;
    return vec3(1.0, 0.9, 0.76) * corona + vec3(1.0, 0.92, 0.8) * zodi * 0.03;
  }

  // The far massifs: three ranges round the horizon, each a skyline going round without a seam. Low toward the Sun
  // (a pass the corona shines through).
  float skyline(int k, float az) {
    float da = abs(wrapAngle(az - atan(sun.z, sun.x)));
    float pass = mix(0.4, 1.0, smoothstep(0.06, 0.5, da));
    vec3 c = vec3(cos(az), sin(az), 0.0);
    if (k == 0) return (0.075 + 0.13 * pow(smoothstep(0.32, 0.78, fbm(c * 2.2 + vec3(0, 0, 1), 6)), 1.4)) * pass;
    if (k == 1) return (0.055 + 0.075 * pow(smoothstep(0.3, 0.8, fbm(c * 3.4 + vec3(0, 0, 5), 6)), 1.3)) * pass;
    return 0.035 + 0.035 * smoothstep(0.25, 0.8, fbm(c * 6.0 + vec3(0, 0, 9), 5));
  }
  // The relief on a range's face: ridges and gullies, a height field over (az, e).
  float relief(vec2 p, float seed) { return fbm(vec3(p * vec2(150.0, 210.0), seed), 5); }
  // A range's face at (az, e), under its skyline at top. Earth, high in the north, lights the faces turned toward it,
  // dim and blue-grey. The Sun, a few degrees under the horizon, reaches only what stands above a shadow line over thr:
  // the tops of the highest peaks, raggedly (ridges catch it lower, gullies stay dark), and grazing, so their relief
  // stands out hard. Looking toward the Sun the lit faces turn away: only a hairline of light along the crest.
  vec3 rock(int k, float az, float e, float top, float thr) {
    float t = top - e, seed = float(k) * 7.0 + 1.0;
    float sunAz = atan(sun.z, sun.x), earthAz = atan(earth.z, earth.x);
    vec2 p = vec2(az, e);
    float h0 = relief(p, seed), eps = 0.0008;
    vec2 g = vec2(relief(p + vec2(eps, 0.0), seed) - h0, relief(p + vec2(0.0, eps), seed) - h0) / (eps * 160.0); // its slope, about 1
    float slope = (skyline(k, az + 0.006) - skyline(k, az - 0.006)) / 0.012; // the big forms: shoulders and spurs run down the face
    float alb = 0.75 + 0.5 * (fbm(vec3(az * 40.0, e * 40.0, seed + 5.0), 4) - 0.5) + 0.3 * (fbm(vec3(az * 700.0, e * 70.0, seed + 3.0), 3) - 0.5);
    float sideE = sign(sin(earthAz - az)), sideS = sign(sin(sunAz - az));
    float lE = (0.3 + 0.7 * max(0.0, -cos(az - earthAz))) * clamp(0.75 + 0.5 * (g.x - slope * 0.5) * sideE + 0.35 * g.y, 0.2, 1.6);
    vec3 col = vec3(0.52, 0.6, 0.78) * 0.12 * alb * lE * (k == 2 ? 0.45 : k == 1 ? 0.7 : 1.0) * (0.5 + 0.5 * smoothstep(0.02, 0.12, e)); // darker toward the foot, where the plain lies in shadow
    if (k == 2) return col + vec3(0.52, 0.6, 0.78) * 0.015 * exp(-t / 0.002); // the crest, catching the earthlight
    float away = 0.5 - 0.5 * cos(az - sunAz);
    float line = thr + (top - thr) * (0.3 + 0.5 * fbm(vec3(az * 14.0, 0.0, seed), 3)) + 0.01 * (h0 - 0.5) - 0.004 * g.x * sideS;
    float lit = smoothstep(line - 0.0012, line + 0.0012, e) * step(thr, top);
    float lS = clamp(0.35 + 1.1 * (g.x - slope * 0.8) * sideS, 0.0, 1.8);
    col += vec3(1.0, 0.9, 0.76) * 0.2 * alb * lit * lS * (0.2 + 0.8 * away);
    col += vec3(1.0, 0.86, 0.68) * 0.3 * exp(-t / 0.0012) * pow(1.0 - away, 3.0) * smoothstep(thr - 0.01, thr + 0.03, top);
    return col;
  }

  vec3 sky(vec3 d) {
    float e = asin(clamp(d.y, -1.0, 1.0)), az = atan(d.z, d.x);
    vec3 col = vec3(0.00012, 0.00015, 0.00024);
    float dens;
    col += milkyWay(d, dens);
    col += cloud(d, lmc, 0.17, 0.5, 3.0, 1.0, dens) + cloud(d, smc, 0.065, -0.3, 8.0, 0.25, dens);
    col += spiralGalaxy(d) + faraway(d);
    col += grain(d, 950.0, 0.03 + 0.55 * dens, 0.05 + 0.05 * dens, 0.6) + grain(d, 300.0, 0.05 + 0.12 * dens, 0.45, 0.65);
    col += sunGlow(d);
    // the ranges, back to front, edges smoothed over a texel
    float aa = texel * 0.7;
    for (int k = 0; k < 3; k++) {
      float top = skyline(k, az);
      if (e > top + 2.0 * aa) continue;
      col = mix(col, rock(k, az, e, top, k == 0 ? 0.15 : 0.11), smoothstep(-aa, aa, top - e));
    }
    return mix(col, fog, 1.0 - smoothstep(-0.04, 0.0, e));
  }
`
