import * as THREE from 'three';

export interface SkyAndLightingSystem {
  update(dt: number, timeOfDay: number): void;
  setSunTarget(pos: THREE.Vector3): void;
}

interface SkyKeyframe {
  t: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  nadir: THREE.Color;
  sunGlow: THREE.Color;
  fogDensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  dirColor: THREE.Color;
  dirIntensity: number;
  cloudTint: THREE.Color;
  cloudEmissive: THREE.Color;
  starOpacity: number;
}

interface CloudEntry {
  group: THREE.Group;
  speed: number;
  baseY: number;
  bobPhase: number;
  bobAmp: number;
}

const KEYFRAMES: SkyKeyframe[] = [
  {
    t: 0.0, // Midnight — cozy dreamy twilight indigo
    zenith: new THREE.Color('#19214d'),
    horizon: new THREE.Color('#303d75'),
    nadir: new THREE.Color('#141a3b'),
    sunGlow: new THREE.Color('#475ba8'),
    fogDensity: 0.0034,
    hemiSky: new THREE.Color('#7c92db'),
    hemiGround: new THREE.Color('#383e63'),
    hemiIntensity: 0.82,
    dirColor: new THREE.Color('#c2d3ff'),
    dirIntensity: 0.65,
    cloudTint: new THREE.Color('#5f6ea8'),
    cloudEmissive: new THREE.Color('#28315c'),
    starOpacity: 1.0,
  },
  {
    t: 0.18, // Pre-dawn violet-rose
    zenith: new THREE.Color('#2f356e'),
    horizon: new THREE.Color('#8f6b9e'),
    nadir: new THREE.Color('#23254a'),
    sunGlow: new THREE.Color('#e8999c'),
    fogDensity: 0.0038,
    hemiSky: new THREE.Color('#a48fc7'),
    hemiGround: new THREE.Color('#4d4663'),
    hemiIntensity: 0.85,
    dirColor: new THREE.Color('#f7b8a8'),
    dirIntensity: 0.68,
    cloudTint: new THREE.Color('#c79bbf'),
    cloudEmissive: new THREE.Color('#4d3b5c'),
    starOpacity: 0.55,
  },
  {
    t: 0.25, // Sunrise — peach, gold, lavender
    zenith: new THREE.Color('#6878c9'),
    horizon: new THREE.Color('#ffbe94'),
    nadir: new THREE.Color('#5a5a8c'),
    sunGlow: new THREE.Color('#ffd991'),
    fogDensity: 0.0035,
    hemiSky: new THREE.Color('#ffd3ba'),
    hemiGround: new THREE.Color('#706b66'),
    hemiIntensity: 0.95,
    dirColor: new THREE.Color('#ffc987'),
    dirIntensity: 1.15,
    cloudTint: new THREE.Color('#ffdfc7'),
    cloudEmissive: new THREE.Color('#7a4e42'),
    starOpacity: 0.05,
  },
  {
    t: 0.35, // Morning fresh sky
    zenith: new THREE.Color('#499ef5'),
    horizon: new THREE.Color('#bfe8ff'),
    nadir: new THREE.Color('#5a9bb8'),
    sunGlow: new THREE.Color('#fff2c4'),
    fogDensity: 0.0026,
    hemiSky: new THREE.Color('#b8e6ff'),
    hemiGround: new THREE.Color('#68875b'),
    hemiIntensity: 0.95,
    dirColor: new THREE.Color('#fff1cf'),
    dirIntensity: 1.45,
    cloudTint: new THREE.Color('#ffffff'),
    cloudEmissive: new THREE.Color('#475666'),
    starOpacity: 0.0,
  },
  {
    t: 0.5, // Midday — bright vibrant sky blue + warm sun
    zenith: new THREE.Color('#2e8ef2'),
    horizon: new THREE.Color('#b5ebff'),
    nadir: new THREE.Color('#5aa8c9'),
    sunGlow: new THREE.Color('#fff6d6'),
    fogDensity: 0.0022,
    hemiSky: new THREE.Color('#bde8ff'),
    hemiGround: new THREE.Color('#6d915c'),
    hemiIntensity: 1.0,
    dirColor: new THREE.Color('#fff7e0'),
    dirIntensity: 1.65,
    cloudTint: new THREE.Color('#ffffff'),
    cloudEmissive: new THREE.Color('#4e6275'),
    starOpacity: 0.0,
  },
  {
    t: 0.66, // Golden afternoon
    zenith: new THREE.Color('#4185db'),
    horizon: new THREE.Color('#ffe0ad'),
    nadir: new THREE.Color('#667e99'),
    sunGlow: new THREE.Color('#ffd88a'),
    fogDensity: 0.0028,
    hemiSky: new THREE.Color('#ffe2bd'),
    hemiGround: new THREE.Color('#6e7854'),
    hemiIntensity: 0.95,
    dirColor: new THREE.Color('#ffd896'),
    dirIntensity: 1.4,
    cloudTint: new THREE.Color('#fff0db'),
    cloudEmissive: new THREE.Color('#695343'),
    starOpacity: 0.0,
  },
  {
    t: 0.75, // Sunset — warm coral, rose pink, amber
    zenith: new THREE.Color('#4c4f99'),
    horizon: new THREE.Color('#ff8c7a'),
    nadir: new THREE.Color('#4a3c63'),
    sunGlow: new THREE.Color('#ffbd6b'),
    fogDensity: 0.0036,
    hemiSky: new THREE.Color('#ffab9c'),
    hemiGround: new THREE.Color('#5e4d61'),
    hemiIntensity: 0.9,
    dirColor: new THREE.Color('#ffa270'),
    dirIntensity: 1.1,
    cloudTint: new THREE.Color('#ffc4b8'),
    cloudEmissive: new THREE.Color('#783a42'),
    starOpacity: 0.18,
  },
  {
    t: 0.84, // Dusk twilight
    zenith: new THREE.Color('#23295e'),
    horizon: new THREE.Color('#70538c'),
    nadir: new THREE.Color('#1a1f47'),
    sunGlow: new THREE.Color('#9c6b9e'),
    fogDensity: 0.0036,
    hemiSky: new THREE.Color('#8e85c4'),
    hemiGround: new THREE.Color('#3e3b5e'),
    hemiIntensity: 0.84,
    dirColor: new THREE.Color('#c2c7f7'),
    dirIntensity: 0.68,
    cloudTint: new THREE.Color('#7d75ab'),
    cloudEmissive: new THREE.Color('#322f59'),
    starOpacity: 0.82,
  },
  {
    t: 1.0, // Wrap seamlessly to Midnight
    zenith: new THREE.Color('#19214d'),
    horizon: new THREE.Color('#303d75'),
    nadir: new THREE.Color('#141a3b'),
    sunGlow: new THREE.Color('#475ba8'),
    fogDensity: 0.0034,
    hemiSky: new THREE.Color('#7c92db'),
    hemiGround: new THREE.Color('#383e63'),
    hemiIntensity: 0.82,
    dirColor: new THREE.Color('#c2d3ff'),
    dirIntensity: 0.65,
    cloudTint: new THREE.Color('#5f6ea8'),
    cloudEmissive: new THREE.Color('#28315c'),
    starOpacity: 1.0,
  },
];

function lerpKeyframe(
  a: SkyKeyframe,
  b: SkyKeyframe,
  alpha: number,
  out: {
    zenith: THREE.Color;
    horizon: THREE.Color;
    nadir: THREE.Color;
    sunGlow: THREE.Color;
    hemiSky: THREE.Color;
    hemiGround: THREE.Color;
    dirColor: THREE.Color;
    cloudTint: THREE.Color;
    cloudEmissive: THREE.Color;
    fogDensity: number;
    hemiIntensity: number;
    dirIntensity: number;
    starOpacity: number;
  }
): void {
  const s = alpha * alpha * (3 - 2 * alpha);
  out.zenith.copy(a.zenith).lerp(b.zenith, s);
  out.horizon.copy(a.horizon).lerp(b.horizon, s);
  out.nadir.copy(a.nadir).lerp(b.nadir, s);
  out.sunGlow.copy(a.sunGlow).lerp(b.sunGlow, s);
  out.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, s);
  out.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, s);
  out.dirColor.copy(a.dirColor).lerp(b.dirColor, s);
  out.cloudTint.copy(a.cloudTint).lerp(b.cloudTint, s);
  out.cloudEmissive.copy(a.cloudEmissive).lerp(b.cloudEmissive, s);
  out.fogDensity = a.fogDensity + (b.fogDensity - a.fogDensity) * s;
  out.hemiIntensity = a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * s;
  out.dirIntensity = a.dirIntensity + (b.dirIntensity - a.dirIntensity) * s;
  out.starOpacity = a.starOpacity + (b.starOpacity - a.starOpacity) * s;
}

function createStarfield(): {
  points: THREE.Points;
  uniforms: { uTime: { value: number }; uOpacity: { value: number } };
} {
  const count = 460;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);

  const palette = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#d6e8ff'),
    new THREE.Color('#fff2c4'),
    new THREE.Color('#e8d4ff'),
  ];

  // Deterministic pseudo-random sequence
  let seed = 42197;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(0.08 + rand() * 0.92); // upper sky dome
    const radius = 235 + rand() * 14;

    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

    const col = palette[Math.floor(rand() * palette.length)];
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;

    phases[i] = rand() * Math.PI * 2;
    sizes[i] = 2.0 + rand() * 3.2;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const uniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute float aPhase;
      attribute float aSize;
      varying vec3 vColor;
      varying float vTwinkle;
      uniform float uTime;

      void main() {
        vColor = color;
        vTwinkle = 0.55 + 0.45 * sin(uTime * 2.4 + aPhase * 3.1);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (280.0 / max(100.0, -mvPosition.z));
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vTwinkle;
      uniform float uOpacity;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(vColor, glow * vTwinkle * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    fog: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  return { points, uniforms };
}

function createClouds(scene: THREE.Scene): {
  clouds: CloudEntry[];
  cloudMaterial: THREE.MeshStandardMaterial;
} {
  const cloudMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#4e6275',
    emissiveIntensity: 0.35,
    roughness: 0.95,
    metalness: 0.0,
    flatShading: true,
  });

  const puffGeom = new THREE.IcosahedronGeometry(1, 1);
  const clouds: CloudEntry[] = [];

  let seed = 88321;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const cloudCount = 18;
  for (let i = 0; i < cloudCount; i++) {
    const group = new THREE.Group();
    const puffCount = 4 + Math.floor(rand() * 3);

    for (let p = 0; p < puffCount; p++) {
      const puff = new THREE.Mesh(puffGeom, cloudMaterial);
      const offsetX = (p - (puffCount - 1) * 0.5) * (2.6 + rand() * 0.9);
      const offsetY = (1 - Math.abs(p - (puffCount - 1) * 0.5) * 0.45) * 1.15 + (rand() - 0.5) * 0.4;
      const offsetZ = (rand() - 0.5) * 1.8;
      const scaleBase = 2.4 + (1 - Math.abs(p - (puffCount - 1) * 0.5) * 0.3) * 1.8 + rand() * 0.6;

      puff.position.set(offsetX, offsetY, offsetZ);
      puff.scale.set(scaleBase * 1.2, scaleBase * 0.78, scaleBase * 0.95);
      puff.rotation.y = rand() * Math.PI;
      group.add(puff);
    }

    const overallScale = 0.95 + rand() * 0.85;
    group.scale.setScalar(overallScale);

    const x = -165 + (i / cloudCount) * 330 + (rand() - 0.5) * 24;
    const baseY = 48 + rand() * 24;
    const z = -125 + rand() * 250;
    group.position.set(x, baseY, z);

    scene.add(group);
    clouds.push({
      group,
      speed: 1.0 + rand() * 1.4,
      baseY,
      bobPhase: rand() * Math.PI * 2,
      bobAmp: 0.35 + rand() * 0.4,
    });
  }

  return { clouds, cloudMaterial };
}

export function createSkyAndLighting(scene: THREE.Scene): SkyAndLightingSystem {
  // Atmospheric shader sky dome
  const skyUniforms = {
    uZenith: { value: new THREE.Color('#2e8ef2') },
    uHorizon: { value: new THREE.Color('#b5ebff') },
    uNadir: { value: new THREE.Color('#5aa8c9') },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunGlow: { value: new THREE.Color('#fff6d6') },
    uSunGlowStrength: { value: 0.35 },
  };

  const skyGeom = new THREE.SphereGeometry(280, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uNadir;
      uniform vec3 uSunDir;
      uniform vec3 uSunGlow;
      uniform float uSunGlowStrength;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = dir.y;
        vec3 col;
        if (h >= 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.55);
          col = mix(uHorizon, uZenith, t);
        } else {
          float t = pow(clamp(-h, 0.0, 1.0), 0.65);
          col = mix(uHorizon, uNadir, t);
        }

        float sunAlign = max(0.0, dot(dir, normalize(uSunDir)));
        float halo = pow(sunAlign, 8.0) * uSunGlowStrength;
        col += uSunGlow * halo;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const skyDome = new THREE.Mesh(skyGeom, skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  // Sun disc + soft radial corona
  const sunUniforms = {
    uColor: { value: new THREE.Color('#fff4c4') },
    uOpacity: { value: 1.0 },
  };
  const sunMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 36),
    new THREE.ShaderMaterial({
      uniforms: sunUniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float disc = smoothstep(0.32, 0.25, d);
          float glow = pow(clamp(1.0 - d, 0.0, 1.0), 2.4) * 0.85;
          float alpha = clamp(disc + glow, 0.0, 1.0) * uOpacity;
          if (alpha < 0.005) discard;
          vec3 col = mix(uColor, vec3(1.0), disc * 0.55);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    })
  );
  scene.add(sunMesh);

  // Crescent/full glowing Moon disc
  const moonUniforms = {
    uOpacity: { value: 1.0 },
  };
  const moonMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 28),
    new THREE.ShaderMaterial({
      uniforms: moonUniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float d = length(p);
          float outerGlow = pow(clamp(1.0 - d, 0.0, 1.0), 3.0) * 0.45;
          float body = smoothstep(0.34, 0.30, d);
          // Subtle crescent shadow offset
          float cut = smoothstep(0.30, 0.26, length(p - vec2(0.14, 0.09)));
          float crescent = clamp(body - cut * 0.72, 0.16 * body, 1.0);
          float alpha = clamp(crescent + outerGlow, 0.0, 1.0) * uOpacity;
          if (alpha < 0.005) discard;
          vec3 moonCol = mix(vec3(0.75, 0.83, 1.0), vec3(0.98, 0.97, 0.90), crescent);
          gl_FragColor = vec4(moonCol, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      fog: false,
    })
  );
  scene.add(moonMesh);

  // Twinkling starfield
  const { points: starPoints, uniforms: starUniforms } = createStarfield();
  scene.add(starPoints);

  // Drifting stylized clouds
  const { clouds, cloudMaterial } = createClouds(scene);

  // Lighting: Hemisphere + Directional (mobile-friendly 1024x1024 shadow map)
  const hemiLight = new THREE.HemisphereLight('#bde8ff', '#6d915c', 1.0);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight('#fff7e0', 1.6);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 190;
  const shadowExtent = 46;
  dirLight.shadow.camera.left = -shadowExtent;
  dirLight.shadow.camera.right = shadowExtent;
  dirLight.shadow.camera.top = shadowExtent;
  dirLight.shadow.camera.bottom = -shadowExtent;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.normalBias = 0.03;
  scene.add(dirLight);
  scene.add(dirLight.target);

  // Exponential horizon fog
  const fog = new THREE.FogExp2('#b5ebff', 0.0022);
  scene.fog = fog;
  scene.background = fog.color;

  const sunTarget = new THREE.Vector3(0, 0, 0);
  const sunDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3();
  const activeLightDir = new THREE.Vector3();
  let elapsed = 0;

  const state = {
    zenith: new THREE.Color(),
    horizon: new THREE.Color(),
    nadir: new THREE.Color(),
    sunGlow: new THREE.Color(),
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    dirColor: new THREE.Color(),
    cloudTint: new THREE.Color(),
    cloudEmissive: new THREE.Color(),
    fogDensity: 0.0022,
    hemiIntensity: 1.0,
    dirIntensity: 1.6,
    starOpacity: 0.0,
  };

  return {
    setSunTarget(pos: THREE.Vector3): void {
      sunTarget.copy(pos);
    },

    update(dt: number, timeOfDay: number): void {
      elapsed += dt;
      const t = ((timeOfDay % 1) + 1) % 1;

      // Interpolate sky & lighting palette
      let k0 = KEYFRAMES[0];
      let k1 = KEYFRAMES[1];
      for (let i = 0; i < KEYFRAMES.length - 1; i++) {
        if (t >= KEYFRAMES[i].t && t <= KEYFRAMES[i + 1].t) {
          k0 = KEYFRAMES[i];
          k1 = KEYFRAMES[i + 1];
          break;
        }
      }
      const span = Math.max(0.0001, k1.t - k0.t);
      lerpKeyframe(k0, k1, (t - k0.t) / span, state);

      // Celestial orbit: 0.25 sunrise East (+X), 0.50 noon overhead (+Y), 0.75 sunset West (-X)
      const angle = (t - 0.25) * Math.PI * 2;
      sunDir.set(Math.cos(angle), Math.sin(angle), -0.34).normalize();
      moonDir.copy(sunDir).negate();
      moonDir.z = -0.34;
      moonDir.normalize();

      // Update sky dome shader
      skyUniforms.uZenith.value.copy(state.zenith);
      skyUniforms.uHorizon.value.copy(state.horizon);
      skyUniforms.uNadir.value.copy(state.nadir);
      skyUniforms.uSunDir.value.copy(sunDir);
      skyUniforms.uSunGlow.value.copy(state.sunGlow);
      const horizonProximity = 1 - Math.min(1, Math.abs(sunDir.y) * 2.2);
      skyUniforms.uSunGlowStrength.value = 0.22 + 0.45 * horizonProximity;

      // Keep sky dome, stars, sun, moon centered around target X/Z
      skyDome.position.set(sunTarget.x, 0, sunTarget.z);
      starPoints.position.set(sunTarget.x, 0, sunTarget.z);
      starPoints.rotation.y = elapsed * 0.004;

      const celestialDist = 230;
      sunMesh.position.set(
        sunTarget.x + sunDir.x * celestialDist,
        sunDir.y * celestialDist,
        sunTarget.z + sunDir.z * celestialDist
      );
      sunMesh.lookAt(sunTarget.x, 0, sunTarget.z);
      sunUniforms.uColor.value.copy(state.dirColor);
      sunUniforms.uOpacity.value = THREE.MathUtils.smoothstep(sunDir.y, -0.08, 0.14);

      moonMesh.position.set(
        sunTarget.x + moonDir.x * celestialDist,
        moonDir.y * celestialDist,
        sunTarget.z + moonDir.z * celestialDist
      );
      moonMesh.lookAt(sunTarget.x, 0, sunTarget.z);
      moonUniforms.uOpacity.value = THREE.MathUtils.smoothstep(moonDir.y, -0.05, 0.18);

      // Update stars
      starUniforms.uTime.value = elapsed;
      starUniforms.uOpacity.value = state.starOpacity;
      starPoints.visible = state.starOpacity > 0.01;

      // Update clouds
      cloudMaterial.color.copy(state.cloudTint);
      cloudMaterial.emissive.copy(state.cloudEmissive);
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        c.group.position.x += c.speed * dt;
        if (c.group.position.x > 180) {
          c.group.position.x = -180;
        }
        c.group.position.y = c.baseY + Math.sin(elapsed * 0.45 + c.bobPhase) * c.bobAmp;
      }

      // Update HemisphereLight & Fog
      hemiLight.color.copy(state.hemiSky);
      hemiLight.groundColor.copy(state.hemiGround);
      hemiLight.intensity = state.hemiIntensity;

      fog.color.copy(state.horizon);
      fog.density = state.fogDensity;

      // Update shadow-casting DirectionalLight (smoothly swaps from sun to moon at night)
      const useSun = sunDir.y >= 0.02;
      if (useSun) {
        activeLightDir.copy(sunDir);
      } else {
        activeLightDir.copy(moonDir);
      }
      if (activeLightDir.y < 0.22) {
        activeLightDir.y = 0.22;
        activeLightDir.normalize();
      }

      dirLight.color.copy(state.dirColor);
      dirLight.intensity = state.dirIntensity;
      dirLight.target.position.copy(sunTarget);
      dirLight.position.copy(sunTarget).addScaledVector(activeLightDir, 85);
      dirLight.target.updateMatrixWorld();
    },
  };
}
