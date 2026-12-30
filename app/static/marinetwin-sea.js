// MarineTwin's sea: a flat plane at the tide's level, shaded to look like real water.
//
// three's Water add-on drew a mirror of the whole scene every frame, which doubled the cost of
// the view on a big model and showed the cranes as crisp as glass on a sea with waves on it. This
// shades the sea from what is round it instead, in one pass:
//   - the swell (from the wave height and the wind) and wind ripples on top, both fading with
//     distance so the far sea does not shimmer;
//   - the sky reflected, brighter at grazing angles (Fresnel), from colours read off the real sky
//     (setSky), and the sun's glitter;
//   - the colour of harbour water seen into it, lighter on the faces of the waves towards the sun;
//   - foam: white water where the waves slap the quay and the hulls, whitecaps in a blow, and the
//     wake behind every ship and tug that moves (the propeller wash and the two arms of the wave
//     pattern spreading behind her);
//   - haze to the horizon, so the edge of the plane is never seen.
//
// It keeps the uniforms the old Water had (time, size, distortionScale, sunDirection, waterColor,
// alpha), so the players that set them carry on as they were.

const MAX_SHIPS = 24;
const MAX_QUAY = 32;

const vertex = /* glsl */`
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const fragment = /* glsl */`
  uniform sampler2D normalSampler;
  uniform float time;
  uniform float size;
  uniform float distortionScale;
  uniform float alpha;
  uniform float hs;
  uniform float day;
  uniform vec2 wind;
  uniform vec3 sunDirection;
  uniform vec3 sunColor;
  uniform vec3 waterColor;
  uniform vec3 skyZenith;
  uniform vec3 skySun;
  uniform vec3 skyAway;
  uniform vec4 shipA[${MAX_SHIPS}];   // x, z, heading x, heading z
  uniform vec4 shipB[${MAX_SHIPS}];   // speed m/s, length, beam, how long she has been moving (0-1)
  uniform int ships;
  uniform vec4 quay[${MAX_QUAY}];     // a stretch of the quay's edge: ax, az, bx, bz
  uniform int quays;
  varying vec3 vWorld;
  #include <common>
  #include <fog_pars_fragment>

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return 0.5 * noise(p) + 0.3 * noise(p * 2.13 + 7.1) + 0.2 * noise(p * 4.31 - 3.7); }

  // The ripples: the tileable normal texture at four scales, drifting different ways.
  vec2 ripples(vec2 p) {
    float t = time;
    vec2 n = vec2(0.0);
    n += (texture2D(normalSampler, p / 103.0 + vec2(t / 17.0, t / 29.0)).rg - 0.5) * 1.0;
    n += (texture2D(normalSampler, p / 57.0 - vec2(t / 19.0, -t / 31.0)).rg - 0.5) * 0.8;
    n += (texture2D(normalSampler, p / 21.0 + vec2(-t / 11.0, t / 13.0)).rg - 0.5) * 0.6;
    n += (texture2D(normalSampler, p / 7.3 + vec2(t / 5.0, t / 7.0)).rg - 0.5) * 0.35;
    return n;
  }

  // The swell: four long waves from about the wind's way, their slopes summed (and how high the crest is).
  vec3 swell(vec2 p, float px) {
    float L = clamp(8.0 + hs * 16.0, 10.0, 90.0);
    float a = clamp(hs, 0.05, 6.0) * 0.5;
    vec2 d0 = normalize(wind + vec2(1e-4));
    vec3 s = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float ang = (fi - 1.5) * 0.35;
      vec2 d = vec2(d0.x * cos(ang) - d0.y * sin(ang), d0.x * sin(ang) + d0.y * cos(ang));
      float l = L * pow(0.62, fi);
      float k = 6.2831853 / l;
      float w = sqrt(9.81 * k);
      float amp = a * pow(0.55, fi) * (1.0 - smoothstep(l * 0.08, l * 0.35, px));
      float ph = k * dot(d, p) - w * time * 1.6 + fi * 1.7;
      float c = cos(ph);
      s.xy += amp * k * c * d;
      s.z += amp * sin(ph);
    }
    return s;
  }

  float segDist(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    float h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
    return length(p - a - ab * h);
  }

  void main() {
    vec2 p = vWorld.xz;
    vec3 toEye = cameraPosition - vWorld;
    float dist = length(toEye);
    vec3 V = toEye / dist;

    // The surface's slope: swell and ripples, less of both as the eye gets further away.
    float near = 1.0 / (1.0 + dist / 450.0);
    float far = 1.0 / (1.0 + dist / 2500.0);
    float px = length(fwidth(p));
    vec3 sw = swell(p, px);
    vec2 rp = ripples(p * size / 6.0);
    float chop = 0.06 + distortionScale * 0.025;
    vec2 slope = sw.xy * 0.4 * far + rp * chop * near;
    vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

    // The sky in the water: from the colours of the real sky, by how high and which way the reflection looks.
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec2 rh = normalize(R.xz + vec2(1e-5));
    vec2 sh = normalize(sunDirection.xz + vec2(1e-5));
    float toSun = pow(clamp(dot(rh, sh) * 0.5 + 0.5, 0.0, 1.0), 2.0);
    vec3 horizon = mix(skyAway, skySun, toSun);
    vec3 skyCol = mix(horizon, skyZenith, smoothstep(0.0, 0.55, R.y));
    float cosT = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
    fresnel = mix(fresnel, 1.0, smoothstep(1500.0, 7000.0, dist) * 0.6);

    // The water itself: the harbour's colour, lit by the sky, lighter where a wave faces the sun.
    float lit = 0.08 + 0.92 * day;
    vec3 Ls = normalize(sunDirection);
    float face = clamp(dot(N, normalize(Ls + vec3(0.0, 0.3, 0.0))), 0.0, 1.0);
    vec3 body = waterColor * lit * (0.65 + 0.35 * face);
    body += vec3(0.0, 0.05, 0.045) * day * clamp(sw.z / max(hs, 0.2) + 0.3, 0.0, 1.0) * near;

    vec3 col = mix(body, skyCol, fresnel);

    // The sun's glitter on the wave faces.
    float sd = max(dot(R, Ls), 0.0);
    float glint = pow(sd, 900.0) * 18.0 + pow(sd, 90.0) * 0.5;
    col += sunColor * glint * day * step(0.0, Ls.y);

    // Foam.
    float foam = 0.0;
    float grain = fbm(p * 0.35 + vec2(time * 0.07, -time * 0.05));
    float fine = noise(p * 1.7 - time * 0.3);
    // Whitecaps on the crests, more as it blows.
    float caps = smoothstep(0.9, 2.8, hs) * smoothstep(0.55, 0.85, sw.z / max(hs * 0.5, 0.05) * 0.5 + 0.5) * smoothstep(0.45, 0.75, grain);
    foam = max(foam, caps * 0.8 * near);
    // Against the quay's face.
    for (int i = 0; i < ${MAX_QUAY}; i++) {
      if (i >= quays) break;
      float d = segDist(p, quay[i].xy, quay[i].zw);
      if (d > 8.0) continue;
      float band = 1.2 + hs * 3.0;
      foam = max(foam, smoothstep(band, 0.0, d) * (0.25 + 0.35 * clamp(hs, 0.0, 2.0)) * smoothstep(0.3, 0.7, grain + fine * 0.4));
    }
    // Round each hull, and the wake behind any that moves.
    for (int i = 0; i < ${MAX_SHIPS}; i++) {
      if (i >= ships) break;
      vec2 c = shipA[i].xy;
      vec2 f = shipA[i].zw;
      vec2 sideDir = vec2(-f.y, f.x);
      float spd = shipB[i].x;
      float L = shipB[i].y;
      float B = shipB[i].z;
      vec2 r = p - c;
      float reach = L * 0.5 + 80.0 + 520.0 * clamp(spd / 3.0, 0.0, 1.0);
      if (dot(r, r) > reach * reach) continue;                 // too far from her for any of it
      float along = dot(r, f);
      float side = abs(dot(r, sideDir));
      // Lapping at her sides.
      vec2 q = vec2(max(abs(along) - L * 0.5, 0.0), max(side - B * 0.5, 0.0));
      float hull = length(q);
      float lap = smoothstep(1.0 + spd * 0.15, 0.0, hull) * (0.2 + 0.2 * clamp(hs, 0.0, 2.0));
      float s = clamp(spd / 3.0, 0.0, 1.0);
      // The bow wave, white along her forward shoulders.
      float bow = smoothstep(1.5 + 4.0 * s, 0.0, hull) * smoothstep(L * 0.25, L * 0.5, along) * s;
      // The wash from her propeller, straight behind her, widening and fading.
      float back = -along - L * 0.5;
      float washLen = 30.0 + 320.0 * s * shipB[i].w;
      float wide = B * 0.35 + back * 0.12;
      float wash = step(-L * 0.05, back) * smoothstep(washLen, 0.0, back) * smoothstep(wide, wide * 0.2, side) * min(1.0, s * 2.0);
      // The two arms of her wave pattern, at about 19.5 degrees either side of her track from the bow.
      float fromBow = L * 0.5 - along;
      float armLen = 60.0 + 500.0 * s * shipB[i].w;
      float armD = abs(side - 0.354 * fromBow);
      float arm = step(0.0, fromBow) * smoothstep(armLen, 0.0, fromBow) * smoothstep(1.5 + fromBow * 0.04, 0.0, armD) * s;
      float streak = noise(vec2(along * 0.06, side * 0.9) + time * 0.2);
      float w = max(max(lap, bow), max(wash * (0.45 + 0.55 * streak), arm * 0.6 * (0.5 + 0.5 * fine)));
      foam = max(foam, w * smoothstep(0.2, 0.55, grain * 0.6 + fine * 0.5));
    }
    vec3 foamCol = vec3(0.92, 0.95, 0.96) * (0.12 + 0.88 * lit);
    col = mix(col, foamCol, clamp(foam, 0.0, 1.0));

    // Haze to the horizon, the colour the sky has there.
    vec2 vh = normalize(-toEye.xz + vec2(1e-5));
    vec3 haze = mix(skyAway, skySun, pow(clamp(dot(vh, sh) * 0.5 + 0.5, 0.0, 1.0), 2.0));
    col = mix(col, haze, smoothstep(3000.0, 26000.0, dist));

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export function makeSea(THREE, { size = 18000, normals } = {}) {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    normalSampler: { value: null },
    time: { value: 0 },
    size: { value: 6 },
    distortionScale: { value: 2.2 },
    alpha: { value: 1 },
    hs: { value: 0.5 },
    day: { value: 1 },
    wind: { value: new THREE.Vector2(1, 0.3) },
    sunDirection: { value: new THREE.Vector3(0.3, 0.8, 0.2) },
    sunColor: { value: new THREE.Color(1, 0.96, 0.88) },
    waterColor: { value: new THREE.Color(0x0f3b4f) },
    skyZenith: { value: new THREE.Color(0.25, 0.42, 0.75) },
    skySun: { value: new THREE.Color(0.9, 0.9, 0.9) },
    skyAway: { value: new THREE.Color(0.7, 0.78, 0.88) },
    shipA: { value: Array.from({ length: MAX_SHIPS }, () => new THREE.Vector4()) },
    shipB: { value: Array.from({ length: MAX_SHIPS }, () => new THREE.Vector4()) },
    ships: { value: 0 },
    quay: { value: Array.from({ length: MAX_QUAY }, () => new THREE.Vector4()) },
    quays: { value: 0 },
  }]);
  uniforms.normalSampler.value = normals;
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader: fragment, fog: true });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = false;
  const u = material.uniforms;

  // The colours of the sky as it is: read off the sky itself, from a tiny picture of it, so the
  // water reflects the sky that is drawn (clear, hazy, a red dawn, night).
  let target = null;
  const cam = new THREE.PerspectiveCamera(20, 1, 1, 100000);
  const pixel = new Float32Array(4 * 4 * 4);
  const look = (renderer, skyScene, dir, out) => {
    cam.position.set(0, 0, 0);
    cam.lookAt(dir);
    renderer.setRenderTarget(target);
    renderer.render(skyScene, cam);
    renderer.readRenderTargetPixels(target, 0, 0, 4, 4, pixel);
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < 16; i++) { r += pixel[i * 4]; g += pixel[i * 4 + 1]; b += pixel[i * 4 + 2]; }
    if (!(r + g + b > 0) || !Number.isFinite(r + g + b)) return;   // nothing read back: keep the last colour
    out.setRGB(r / 16, g / 16, b / 16);
  };
  mesh.setSky = (renderer, skyMesh, sunDir) => {
    try {
      if (!target) target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType });
      const skyScene = new THREE.Scene();
      skyScene.add(skyMesh.clone());
      const was = renderer.getRenderTarget();
      const sh = new THREE.Vector2(sunDir.x, sunDir.z);
      if (sh.lengthSq() < 1e-6) sh.set(1, 0);
      sh.normalize();
      look(renderer, skyScene, new THREE.Vector3(sh.x, 0.03, sh.y), u.skySun.value);
      look(renderer, skyScene, new THREE.Vector3(-sh.x, 0.03, -sh.y), u.skyAway.value);
      look(renderer, skyScene, new THREE.Vector3(-sh.x * 0.6, 0.8, -sh.y * 0.6), u.skyZenith.value);
      renderer.setRenderTarget(was);
      // Keep the sun's own disc out of the horizon colour on the sun's side.
      const cap = Math.max(u.skyAway.value.r, u.skyAway.value.g, u.skyAway.value.b) * 2.5 + 1e-4;
      const m = Math.max(u.skySun.value.r, u.skySun.value.g, u.skySun.value.b);
      if (m > cap) u.skySun.value.multiplyScalar(cap / m);
    } catch (e) {
      // (a browser that cannot read back floats keeps the last colours)
    }
  };
  mesh.setDay = (day, sunDir) => {
    u.day.value = day;
    u.sunDirection.value.copy(sunDir).normalize();
    u.sunColor.value.setHSL(0.09 + 0.03 * day, 0.7 * (1 - day) + 0.15, 0.55 + 0.35 * day);
  };
  // The quay's edge, as stretches [[ax, az], [bx, bz]] in the scene: the foam where the sea meets it.
  mesh.setQuay = (segments) => {
    const list = segments.slice(0, MAX_QUAY);
    list.forEach(([a, b], i) => u.quay.value[i].set(a[0], a[1], b[0], b[1]));
    u.quays.value = list.length;
  };

  // The ships and tugs on the water, followed frame to frame for their wakes: any object in the
  // scene with userData.afloat = { loa, beam } that is shown.
  const seen = new WeakMap();
  const at = new THREE.Vector3();
  mesh.track = (scene, camera, dt, pace) => {
    const list = [];
    for (const o of scene.children) {
      const f = o.userData && o.userData.afloat;
      if (!f || !o.visible) continue;
      o.getWorldPosition(at);
      const e = o.matrixWorld.elements;
      let hx = e[0], hz = e[2];
      const hl = Math.hypot(hx, hz) || 1;
      hx /= hl; hz /= hl;
      let s = seen.get(o);
      if (!s) { s = { x: at.x, z: at.z, speed: 0, run: 0 }; seen.set(o, s); }
      const moved = Math.hypot(at.x - s.x, at.z - s.z);
      const step = dt * Math.max(pace, 1e-3);
      let v = step > 0 ? moved / step : 0;
      if (v > 14) v = s.speed;                      // put somewhere new (a new call, an anchorage): not a speed
      if (dt > 0) {
        s.speed += (v - s.speed) * Math.min(1, dt * 3);
        // How long she has been under way, so a wake grows behind her rather than appearing whole.
        s.run = s.speed > 0.4 ? Math.min(1, s.run + step / 90) : Math.max(0, s.run - step / 120);
      }
      s.x = at.x; s.z = at.z;
      f.speed = s.speed;
      list.push({ x: at.x, z: at.z, hx, hz, speed: s.speed, run: s.run, loa: f.loa, beam: f.beam,
        d: camera.position.distanceToSquared(at) });
    }
    list.sort((a, b) => a.d - b.d);
    const n = Math.min(list.length, MAX_SHIPS);
    for (let i = 0; i < n; i++) {
      const s = list[i];
      u.shipA.value[i].set(s.x, s.z, s.hx, s.hz);
      u.shipB.value[i].set(s.speed < 0.25 ? 0 : s.speed, s.loa, s.beam, s.run);
    }
    u.ships.value = n;
  };
  return mesh;
}
