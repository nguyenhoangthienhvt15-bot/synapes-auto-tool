import * as THREE from 'three';

export interface SwampFrogStageOptions {
  clockSec: number;
  progress: number;
  sceneIdx: number;
  cameraMotion?: string;
  isSpeaking?: boolean;
  viewport?: { x: number; y: number; w: number; h: number; isPillarbox43?: boolean };
}

interface SwampFrogWorldRig {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  ambientLight: THREE.AmbientLight;
  hemiLight: THREE.HemisphereLight;
  sunLight: THREE.DirectionalLight;
  rimLight: THREE.PointLight;
  skyColor: THREE.Color;
  fog: THREE.FogExp2;
  textures: THREE.Texture[];
  disposables: Array<{ dispose: () => void }>;
  // Environments
  pondWater: THREE.Mesh;
  mudSlopeGroup: THREE.Group;
  lotusGroup: THREE.Group;
  reedsGroup: THREE.Group;
  mossForestGroup: THREE.Group;
  godRaysGroup: THREE.Group;
  rocksGroup: THREE.Group;
  rippleRings: THREE.Mesh[];
  mudClods: Array<{ mesh: THREE.Mesh; phase: number }>;
  dustMotes: THREE.Points;
  // Props
  rodGroup: THREE.Group;
  vineCoils: THREE.Group;
  raspberryGroup: THREE.Group;
  leafSkisGroup: THREE.Group;
  lilyRaft: THREE.Mesh;
  leafMaskGroup: THREE.Group;
  lotusStemStandoff: THREE.Group;
  snailGroup: THREE.Group;
  // Cast
  frog: {
    root: THREE.Group;
    body: THREE.Mesh;
    belly: THREE.Mesh;
    vocalSac: THREE.Mesh;
    head: THREE.Group;
    leftArm: THREE.Group;
    rightArm: THREE.Group;
    leftLeg: THREE.Group;
    rightLeg: THREE.Group;
    eyelids: THREE.Mesh[];
    brows: THREE.Mesh[];
    grinMesh: THREE.Mesh;
  };
  femaleFrog: {
    root: THREE.Group;
    head: THREE.Group;
    leftArm: THREE.Group;
    rightArm: THREE.Group;
    eyelids: THREE.Mesh[];
  };
  stork: {
    root: THREE.Group;
    neckGroup: THREE.Group;
    headGroup: THREE.Group;
    leftWing: THREE.Group;
    rightWing: THREE.Group;
    beak: THREE.Mesh;
  };
  snake: {
    root: THREE.Group;
    segments: THREE.Group[];
    headGroup: THREE.Group;
    brows: THREE.Mesh[];
  };
}

let cachedSwampRig: SwampFrogWorldRig | null = null;

function createCanvasTex(
  drawFn: (ctx: CanvasRenderingContext2D, size: number) => void,
  size = 512,
  repeat = 1
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat > 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
  }
  return tex;
}

function createMottledFrogSkinTex(baseHex: string, spotHex: string, specularTint: string): THREE.CanvasTexture {
  return createCanvasTex((ctx, s) => {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 65; i++) {
      const x = ((Math.sin(i * 41.3) + 1) * 0.5) * s;
      const y = ((Math.cos(i * 73.7) + 1) * 0.5) * s;
      const r = 8 + (i % 7) * 4.5;
      ctx.fillStyle = spotHex;
      ctx.globalAlpha = 0.25 + (i % 4) * 0.08;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.72, i * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = specularTint;
    for (let i = 0; i < 160; i++) {
      const x = ((Math.sin(i * 19.1) + 1) * 0.5) * s;
      const y = ((Math.cos(i * 29.7) + 1) * 0.5) * s;
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }, 512);
}

function createPythonTex(): THREE.CanvasTexture {
  return createCanvasTex((ctx, s) => {
    ctx.fillStyle = '#d98a1e';
    ctx.fillRect(0, 0, s, s);
    // Diamond/blotch python saddles
    for (let i = 0; i < 18; i++) {
      const x = ((i * 53) % s);
      const y = ((Math.floor(i / 4) * 118 + (i % 2) * 32) % s);
      ctx.fillStyle = '#4a250d';
      ctx.beginPath();
      ctx.ellipse(x, y, 34, 22, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f5d08a';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    // Micro-scale pattern
    ctx.strokeStyle = 'rgba(70,35,10,0.22)';
    ctx.lineWidth = 1.5;
    for (let y = 0; y < s; y += 16) {
      for (let x = 0; x < s; x += 16) {
        ctx.beginPath();
        ctx.arc(x + ((y / 16) % 2) * 8, y, 7, 0, Math.PI);
        ctx.stroke();
      }
    }
  }, 512, 2);
}

function createSwampGroundTex(mossy: boolean): THREE.CanvasTexture {
  return createCanvasTex((ctx, s) => {
    ctx.fillStyle = mossy ? '#274e1e' : '#4a3b2c';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 240; i++) {
      const x = ((Math.sin(i * 17.9) + 1) * 0.5) * s;
      const y = ((Math.cos(i * 31.3) + 1) * 0.5) * s;
      const rad = 4 + (i % 9) * 3.5;
      ctx.fillStyle = mossy
        ? i % 3 === 0 ? '#4d7c0f' : '#1a3813'
        : i % 3 === 0 ? '#6b553f' : '#2f2419';
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }, 512, 4);
}

function createPondWaterTex(): THREE.CanvasTexture {
  return createCanvasTex((ctx, s) => {
    const grad = ctx.createRadialGradient(s * 0.5, s * 0.5, 20, s * 0.5, s * 0.5, s * 0.6);
    grad.addColorStop(0, '#14b8a6');
    grad.addColorStop(0.55, '#0f766e');
    grad.addColorStop(1, '#063d39');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(167, 243, 208, 0.18)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      const x = ((Math.sin(i * 23.1) + 1) * 0.5) * s;
      const y = ((Math.cos(i * 43.7) + 1) * 0.5) * s;
      ctx.beginPath();
      ctx.arc(x, y, 22 + (i % 5) * 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, 512, 2);
}

function buildPixarEye(
  irisColor: number,
  radius: number,
  eyelidMat: THREE.Material,
  withLashes = false
): { group: THREE.Group; eyelid: THREE.Mesh } {
  const g = new THREE.Group();
  const sclera = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 20, 20),
    new THREE.MeshPhysicalMaterial({ color: 0xfffdf7, roughness: 0.1, clearcoat: 0.9 })
  );
  g.add(sclera);

  const iris = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.72, 18, 18),
    new THREE.MeshPhysicalMaterial({ color: irisColor, roughness: 0.08, clearcoat: 1.0 })
  );
  iris.position.set(0, 0, radius * 0.36);
  g.add(iris);

  const pupil = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.38, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0x0b0b0e })
  );
  pupil.position.set(0, 0, radius * 0.74);
  g.add(pupil);

  // Dual crisp Pixar corneal catchlights
  const catchBig = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.16, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  catchBig.position.set(radius * 0.22, radius * 0.25, radius * 0.96);
  g.add(catchBig);

  const catchSmall = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.08, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  catchSmall.position.set(-radius * 0.18, -radius * 0.15, radius * 0.98);
  g.add(catchSmall);

  const eyelid = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.07, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
    eyelidMat
  );
  eyelid.rotation.x = -Math.PI * 0.42;
  g.add(eyelid);

  if (withLashes) {
    const lashMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
    [-0.25, 0, 0.25].forEach((rotZ, idx) => {
      const lash = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.12, radius * 0.42, radius * 0.08), lashMat);
      lash.position.set((idx - 1) * radius * 0.35 + radius * 0.15, radius * 0.95, radius * 0.25);
      lash.rotation.z = rotZ - 0.35;
      lash.rotation.x = -0.3;
      g.add(lash);
    });
  }

  return { group: g, eyelid };
}

function buildPixarFrog(
  isFemale: boolean,
  skinTex: THREE.Texture
): SwampFrogWorldRig['frog'] & { femaleHead?: THREE.Group } {
  const root = new THREE.Group();
  const skinMat = new THREE.MeshPhysicalMaterial({
    map: skinTex,
    roughness: 0.26,
    metalness: 0.02,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
  });
  const bellyMat = new THREE.MeshPhysicalMaterial({
    color: isFemale ? 0xffedd5 : 0xfef3c7,
    roughness: 0.42,
    clearcoat: 0.25,
  });
  const wartMat = new THREE.MeshStandardMaterial({ color: isFemale ? 0xfb923c : 0xfacc15, roughness: 0.3 });

  // Plump pear-shaped frog torso
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.62, 26, 24), skinMat);
  body.scale.set(1.06, 0.94, 0.96);
  body.position.y = 0.62;
  body.castShadow = true;
  root.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.54, 24, 22), bellyMat);
  belly.scale.set(0.95, 0.88, 0.72);
  belly.position.set(0, 0.56, 0.24);
  root.add(belly);

  // Inflatable vocal sac for Scene 10
  const vocalSac = new THREE.Mesh(new THREE.SphereGeometry(0.36, 24, 20), bellyMat);
  vocalSac.position.set(0, 0.72, 0.36);
  vocalSac.scale.set(0.1, 0.1, 0.1);
  vocalSac.visible = false;
  root.add(vocalSac);

  // Head + brow ridges + signature details
  const head = new THREE.Group();
  head.position.set(0, 1.06, 0.12);
  root.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 22), skinMat);
  skull.scale.set(1.16, 0.72, 1.02);
  skull.castShadow = true;
  head.add(skull);

  // Twin brow domes
  const eyelids: THREE.Mesh[] = [];
  const brows: THREE.Mesh[] = [];
  [-0.26, 0.26].forEach((ex, i) => {
    const browDome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 16), skinMat);
    browDome.position.set(ex, 0.22, 0.22);
    head.add(browDome);

    const eye = buildPixarEye(isFemale ? 0x14b8a6 : 0xf97316, 0.18, skinMat, isFemale);
    eye.group.position.set(ex, 0.24, 0.34);
    eye.group.rotation.y = i === 0 ? -0.14 : 0.14;
    head.add(eye.group);
    eyelids.push(eye.eyelid);

    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.18, 6, 10), skinMat);
    brow.position.set(ex, 0.42, 0.38);
    brow.rotation.z = Math.PI / 2;
    head.add(brow);
    brows.push(brow);
  });

  // 3 Yellow cheek warts & Signature Turquoise Crescent Mark under right eye (reference visual detail!)
  if (!isFemale) {
    [
      [0.44, 0.06, 0.25],
      [0.49, 0.0, 0.18],
      [0.43, -0.04, 0.28],
    ].forEach(([wx, wy, wz]) => {
      const wart = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), wartMat);
      wart.position.set(wx, wy, wz);
      head.add(wart);
    });
    const turquoiseMark = new THREE.Mesh(
      new THREE.TorusGeometry(0.065, 0.018, 8, 14, Math.PI * 0.9),
      new THREE.MeshBasicMaterial({ color: 0x06b6d4 })
    );
    turquoiseMark.position.set(0.32, 0.06, 0.46);
    turquoiseMark.rotation.z = Math.PI * 0.95;
    head.add(turquoiseMark);
  }

  // Clean sculpted frog smile lip crease across snout
  const grinMesh = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.016, 8, 18, Math.PI * 0.72),
    new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.45 })
  );
  grinMesh.position.set(0, -0.05, 0.44);
  grinMesh.rotation.set(Math.PI * 0.15, 0, Math.PI * 1.14);
  grinMesh.scale.set(1.15, 0.55, 0.8);
  head.add(grinMesh);

  // Articulated 4-fingered Arms
  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.56, 0.84, 0.06);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.36, 8, 12), skinMat);
    upper.position.set(side * 0.04, -0.2, 0.06);
    upper.rotation.z = side * 0.18;
    arm.add(upper);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 14), skinMat);
    palm.position.set(side * 0.09, -0.44, 0.1);
    arm.add(palm);
    for (let f = -1.5; f <= 1.5; f += 1) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.09, 6, 8), skinMat);
      finger.position.set(side * 0.09 + f * 0.042, -0.53, 0.14);
      finger.rotation.x = 0.25;
      arm.add(finger);
    }
    root.add(arm);
    return arm;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Webbed hind legs
  const makeLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.36, 0.25, 0.04);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.22, 8, 12), skinMat);
    thigh.position.set(0, -0.05, 0.06);
    leg.add(thigh);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.36), skinMat);
    foot.position.set(side * 0.04, -0.2, 0.16);
    leg.add(foot);
    root.add(leg);
    return leg;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    body,
    belly,
    vocalSac,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    eyelids,
    brows,
    grinMesh,
  };
}

function getOrCreateSwampFrogRig(width: number, height: number): SwampFrogWorldRig | null {
  if (!cachedSwampRig) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;

      const scene = new THREE.Scene();
      const skyColor = new THREE.Color(0x93c5fd);
      scene.background = skyColor;
      const fog = new THREE.FogExp2(0xa7f3d0, 0.022);
      scene.fog = fog;

      const camera = new THREE.PerspectiveCamera(42, width / Math.max(1, height), 0.1, 120);
      const disposables: Array<{ dispose: () => void }> = [];
      const textures: THREE.Texture[] = [];

      // Cinematic 3-Point + God-Ray Rig
      const ambientLight = new THREE.AmbientLight(0xdbeafe, 0.62);
      scene.add(ambientLight);
      const hemiLight = new THREE.HemisphereLight(0xfef3c7, 0x1e3a2f, 0.85);
      scene.add(hemiLight);
      const sunLight = new THREE.DirectionalLight(0xfff1c1, 2.25);
      sunLight.position.set(5.5, 9.5, 4.5);
      scene.add(sunLight);
      const rimLight = new THREE.PointLight(0xfde047, 2.4, 24);
      rimLight.position.set(-4.5, 4.2, -5.0);
      scene.add(rimLight);

      const greenFrogTex = createMottledFrogSkinTex('#6b7f2b', '#3f4f15', '#bef264');
      const orangeFrogTex = createMottledFrogSkinTex('#d9571e', '#9a2f08', '#fdba74');
      const pythonTex = createPythonTex();
      const mudTex = createSwampGroundTex(false);
      const mossTex = createSwampGroundTex(true);
      const waterTex = createPondWaterTex();
      textures.push(greenFrogTex, orangeFrogTex, pythonTex, mudTex, mossTex, waterTex);

      // Mud bank & Pond ground
      const bankGeo = new THREE.PlaneGeometry(34, 26);
      const bankMat = new THREE.MeshStandardMaterial({ map: mudTex, roughness: 0.85 });
      const bankMesh = new THREE.Mesh(bankGeo, bankMat);
      bankMesh.rotation.x = -Math.PI / 2;
      bankMesh.position.set(-3.5, -0.02, 0);
      bankMesh.receiveShadow = true;
      scene.add(bankMesh);

      const waterGeo = new THREE.CircleGeometry(14, 48);
      const waterMat = new THREE.MeshPhysicalMaterial({
        map: waterTex,
        roughness: 0.12,
        metalness: 0.15,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      });
      const pondWater = new THREE.Mesh(waterGeo, waterMat);
      pondWater.rotation.x = -Math.PI / 2;
      pondWater.position.set(2.5, 0.0, -1.5);
      scene.add(pondWater);

      const rippleRings: THREE.Mesh[] = [];
      for (let i = 0; i < 4; i++) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.18 + i * 0.24, 0.21 + i * 0.24, 32),
          new THREE.MeshBasicMaterial({ color: 0xa7f3d0, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(0.2, 0.02, 1.4);
        scene.add(ring);
        rippleRings.push(ring);
      }

      // Cattail reeds background
      const reedsGroup = new THREE.Group();
      scene.add(reedsGroup);
      const stalkMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.65 });
      const headMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9 });
      for (let i = 0; i < 28; i++) {
        const rx = -6.5 + (i % 14) * 1.05 + Math.sin(i * 3.1) * 0.3;
        const rz = -5.5 - Math.floor(i / 14) * 2.1;
        const h = 2.6 + (i % 4) * 0.65;
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, h, 8), stalkMat);
        stalk.position.set(rx, h * 0.5, rz);
        stalk.rotation.z = Math.sin(i * 1.9) * 0.09;
        reedsGroup.add(stalk);
        if (i % 3 === 0) {
          const cattail = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.38, 6, 10), headMat);
          cattail.position.set(rx, h - 0.35, rz);
          reedsGroup.add(cattail);
        }
      }

      // Lotus Pond Props (Scene 6 & Scene 9)
      const lotusGroup = new THREE.Group();
      scene.add(lotusGroup);
      const lotusLeafMat = new THREE.MeshPhysicalMaterial({ color: 0x22c55e, roughness: 0.4, side: THREE.DoubleSide });
      const padPositions = [
        [-1.8, 0.04, 1.6, 0.95],
        [1.4, 0.04, -1.2, 1.2],
        [-0.4, 0.04, -2.5, 1.1],
        [2.8, 0.04, 0.8, 0.85],
        [-2.8, 0.04, -0.8, 1.05],
      ];
      padPositions.forEach(([lx, ly, lz, sc]) => {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.85 * sc, 0.85 * sc, 0.06, 24, 1, false, 0, Math.PI * 1.82), lotusLeafMat);
        pad.position.set(lx, ly, lz);
        pad.rotation.y = lx * 0.8;
        lotusGroup.add(pad);
      });
      // Pink Lotus Flower
      const lotusFlower = new THREE.Group();
      lotusFlower.position.set(1.4, 0.25, -1.2);
      const petalMat = new THREE.MeshPhysicalMaterial({ color: 0xf472b6, roughness: 0.28, clearcoat: 0.4 });
      for (let p = 0; p < 8; p++) {
        const petal = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.45, 8), petalMat);
        const a = (p / 8) * Math.PI * 2;
        petal.position.set(Math.cos(a) * 0.18, 0.1, Math.sin(a) * 0.18);
        petal.rotation.z = -Math.cos(a) * 0.55;
        petal.rotation.x = Math.sin(a) * 0.55;
        lotusFlower.add(petal);
      }
      lotusGroup.add(lotusFlower);

      // Mud Slope + Spraying Mud Clods (Scene 5)
      const mudSlopeGroup = new THREE.Group();
      mudSlopeGroup.visible = false;
      scene.add(mudSlopeGroup);
      const slopeMesh = new THREE.Mesh(new THREE.BoxGeometry(10, 0.4, 12), bankMat);
      slopeMesh.position.set(0, -0.3, 0);
      slopeMesh.rotation.x = 0.28;
      mudSlopeGroup.add(slopeMesh);

      const mudClods: Array<{ mesh: THREE.Mesh; phase: number }> = [];
      for (let i = 0; i < 16; i++) {
        const clod = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.08 + (i % 3) * 0.03),
          new THREE.MeshStandardMaterial({ color: 0x573b26, roughness: 0.95 })
        );
        clod.position.set((Math.sin(i * 4.2)) * 0.8, 0.25, -0.8 - i * 0.18);
        mudSlopeGroup.add(clod);
        mudClods.push({ mesh: clod, phase: i * 0.7 });
      }

      // Rocks for Snake Slingshot (Scene 7)
      const rocksGroup = new THREE.Group();
      rocksGroup.visible = false;
      scene.add(rocksGroup);
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.88 });
      [-1.9, 1.9].forEach((rx) => {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 1), rockMat);
        rock.scale.set(1.1, 1.45, 0.95);
        rock.position.set(rx, 0.65, -0.5);
        rocksGroup.add(rock);
      });

      // Mossy Forest Floor, Stump & Stepping Stones (Scenes 10, 11, 12)
      const mossForestGroup = new THREE.Group();
      mossForestGroup.visible = false;
      scene.add(mossForestGroup);
      const mossPatch = new THREE.Mesh(
        new THREE.CylinderGeometry(4.2, 4.5, 0.14, 32),
        new THREE.MeshStandardMaterial({ map: mossTex, roughness: 0.92 })
      );
      mossPatch.position.set(-1.2, 0.01, 0.4);
      mossForestGroup.add(mossPatch);
      const stump = new THREE.Mesh(
        new THREE.CylinderGeometry(0.75, 0.95, 1.1, 18),
        new THREE.MeshStandardMaterial({ color: 0x3e2723, roughness: 0.95 })
      );
      stump.position.set(-2.5, 0.52, -0.6);
      mossForestGroup.add(stump);
      for (let s = 0; s < 5; s++) {
        const stone = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.36, 0.12, 16),
          new THREE.MeshPhysicalMaterial({ color: 0x475569, roughness: 0.22, clearcoat: 0.8 })
        );
        stone.position.set(-0.6 + s * 0.58, 0.04, 1.1 - s * 0.36);
        mossForestGroup.add(stone);
      }

      // Diagonal Volumetric God-Rays (Scene 10)
      const godRaysGroup = new THREE.Group();
      godRaysGroup.visible = false;
      scene.add(godRaysGroup);
      for (let r = 0; r < 5; r++) {
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 1.35, 10, 16, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0xfef08a,
            transparent: true,
            opacity: 0.13,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
          })
        );
        beam.position.set(-1.6 + r * 0.95, 3.2, -1.8 + (r % 2) * 0.7);
        beam.rotation.z = -0.45;
        godRaysGroup.add(beam);
      }

      // Golden dust / firefly motes
      const dCount = 90;
      const dPos = new Float32Array(dCount * 3);
      for (let i = 0; i < dCount; i++) {
        dPos[i * 3] = Math.sin(i * 19.3) * 6.5;
        dPos[i * 3 + 1] = 0.4 + ((Math.cos(i * 41.7) + 1) * 0.5) * 4.2;
        dPos[i * 3 + 2] = Math.sin(i * 73.1) * 5.0;
      }
      const dGeo = new THREE.BufferGeometry();
      dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
      const dustMotes = new THREE.Points(
        dGeo,
        new THREE.PointsMaterial({ color: 0xfef08a, size: 0.07, transparent: true, opacity: 0.72 })
      );
      scene.add(dustMotes);

      // Build Cast
      const frog = buildPixarFrog(false, greenFrogTex);
      scene.add(frog.root);

      const femaleFrog = buildPixarFrog(true, orangeFrogTex);
      femaleFrog.root.visible = false;
      scene.add(femaleFrog.root);

      // Build White Stork
      const storkRoot = new THREE.Group();
      const whiteFeatherMat = new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.45, clearcoat: 0.15 });
      const orangeBeakMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35 });
      const storkLegMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65 });
      [-0.14, 0.14].forEach((lx) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.025, 1.35, 10), storkLegMat);
        leg.position.set(lx, 0.68, 0);
        storkRoot.add(leg);
      });
      const storkBody = new THREE.Mesh(new THREE.SphereGeometry(0.42, 22, 20), whiteFeatherMat);
      storkBody.scale.set(0.85, 0.92, 1.38);
      storkBody.position.set(0, 1.52, 0);
      storkRoot.add(storkBody);
      const makeWing = (s: -1 | 1) => {
        const wg = new THREE.Group();
        wg.position.set(s * 0.34, 1.62, 0);
        const wm = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 14), whiteFeatherMat);
        wm.scale.set(0.28, 0.78, 1.25);
        wm.position.set(s * 0.05, -0.15, -0.08);
        wg.add(wm);
        storkRoot.add(wg);
        return wg;
      };
      const storkLWing = makeWing(-1);
      const storkRWing = makeWing(1);
      const storkNeck = new THREE.Group();
      storkNeck.position.set(0, 1.82, 0.32);
      storkRoot.add(storkNeck);
      const neckCyl = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.68, 8, 12), whiteFeatherMat);
      neckCyl.position.set(0, 0.38, 0.05);
      storkNeck.add(neckCyl);
      const storkHead = new THREE.Group();
      storkHead.position.set(0, 0.82, 0.1);
      storkNeck.add(storkHead);
      const stSkull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 18), whiteFeatherMat);
      storkHead.add(stSkull);
      [-0.14, 0.14].forEach((ex) => {
        const e = buildPixarEye(0xfde047, 0.068, whiteFeatherMat, false);
        e.group.position.set(ex, 0.04, 0.14);
        e.eyelid.rotation.x = -0.12; // Deadpan half-lidded expression!
        storkHead.add(e.group);
      });
      const storkBeak = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.88, 12), orangeBeakMat);
      storkBeak.rotation.x = Math.PI / 2;
      storkBeak.position.set(0, -0.02, 0.56);
      storkHead.add(storkBeak);
      scene.add(storkRoot);

      // Build Spotted Python Snake (14 articulated segments + sculpted head)
      const snakeRoot = new THREE.Group();
      snakeRoot.visible = false;
      const snakeSkinMat = new THREE.MeshPhysicalMaterial({ map: pythonTex, roughness: 0.25, clearcoat: 0.65 });
      const snakeBellyMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.45 });
      const snakeSegments: THREE.Group[] = [];
      for (let i = 0; i < 14; i++) {
        const seg = new THREE.Group();
        const rad = 0.24 - i * 0.009;
        const m = new THREE.Mesh(new THREE.SphereGeometry(rad, 16, 14), snakeSkinMat);
        m.scale.set(1, 0.92, 1.35);
        seg.add(m);
        const bellyRing = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.86, 14, 12), snakeBellyMat);
        bellyRing.position.set(0, -rad * 0.25, 0);
        seg.add(bellyRing);
        snakeRoot.add(seg);
        snakeSegments.push(seg);
      }
      const snakeHead = new THREE.Group();
      const snSkull = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 18), snakeSkinMat);
      snSkull.scale.set(1.15, 0.78, 1.35);
      snakeHead.add(snSkull);
      const snBrows: THREE.Mesh[] = [];
      [-0.19, 0.19].forEach((ex) => {
        const eye = buildPixarEye(0xfef08a, 0.095, snakeSkinMat, false);
        eye.group.position.set(ex, 0.14, 0.22);
        snakeHead.add(eye.group);
        const br = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.12, 6, 8), snakeSkinMat);
        br.position.set(ex, 0.25, 0.24);
        br.rotation.z = Math.PI / 2;
        snakeHead.add(br);
        snBrows.push(br);
      });
      snakeRoot.add(snakeHead);
      scene.add(snakeRoot);

      // Props
      const rodGroup = new THREE.Group();
      const bambooMat = new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.55 });
      const rodPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.048, 2.8, 10), bambooMat);
      rodPole.rotation.z = -0.85;
      rodPole.position.set(0.95, 1.25, 0.35);
      rodGroup.add(rodPole);
      scene.add(rodGroup);

      const vineCoils = new THREE.Group();
      vineCoils.visible = false;
      const vineMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.55 });
      for (let v = 0; v < 3; v++) {
        const torus = new THREE.Mesh(new THREE.TorusGeometry(0.57, 0.045, 10, 28), vineMat);
        torus.rotation.x = Math.PI / 2 + (v - 1) * 0.16;
        torus.position.y = 0.48 + v * 0.12;
        vineCoils.add(torus);
      }
      frog.root.add(vineCoils);

      // Raspberry Macro Bait + Metallic Hook
      const raspberryGroup = new THREE.Group();
      const rubyMat = new THREE.MeshPhysicalMaterial({
        color: 0xe11d48,
        roughness: 0.12,
        clearcoat: 1.0,
        transmission: 0.22,
      });
      for (let d = 0; d < 18; d++) {
        const angle = d * 1.45;
        const layerY = ((d % 3) - 1) * 0.11;
        const drupe = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), rubyMat);
        drupe.position.set(Math.cos(angle) * 0.14, layerY, Math.sin(angle) * 0.14);
        raspberryGroup.add(drupe);
      }
      const metalHook = new THREE.Mesh(
        new THREE.TorusGeometry(0.16, 0.024, 10, 22, Math.PI * 1.35),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.9, roughness: 0.12 })
      );
      metalHook.position.set(0, 0.24, 0);
      raspberryGroup.add(metalHook);
      for (let c = 0; c < 5; c++) {
        const calyx = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 6), lotusLeafMat);
        const ca = (c / 5) * Math.PI * 2;
        calyx.position.set(Math.cos(ca) * 0.11, 0.18, Math.sin(ca) * 0.11);
        calyx.rotation.z = -Math.cos(ca) * 0.85;
        calyx.rotation.x = Math.sin(ca) * 0.85;
        raspberryGroup.add(calyx);
      }
      const baitLine = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, 2.5, 6),
        new THREE.MeshBasicMaterial({ color: 0xf8fafc })
      );
      baitLine.position.set(0, 1.5, 0);
      raspberryGroup.add(baitLine);
      scene.add(raspberryGroup);

      // Leaf Skis + Lily-Pad Raft + Leaf Mask + Lotus Stem Standoff + Snail
      const leafSkisGroup = new THREE.Group();
      leafSkisGroup.visible = false;
      [-0.4, 0.4].forEach((lx) => {
        const ski = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 1.45), lotusLeafMat);
        ski.position.set(lx, 0.03, 0.25);
        leafSkisGroup.add(ski);
      });
      frog.root.add(leafSkisGroup);

      const lilyRaft = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.08, 28), lotusLeafMat);
      lilyRaft.visible = false;
      scene.add(lilyRaft);

      const leafMaskGroup = new THREE.Group();
      leafMaskGroup.visible = false;
      // Curved hollow leaf disguise cap on snout/brow so eyes & torso remain expressive
      const maskHelmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.56, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
        lotusLeafMat
      );
      maskHelmet.position.set(0, 1.15, 0.12);
      maskHelmet.scale.set(1.12, 0.9, 1.05);
      leafMaskGroup.add(maskHelmet);
      frog.root.add(leafMaskGroup);

      const lotusStemStandoff = new THREE.Group();
      lotusStemStandoff.visible = false;
      const thornyStem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 2.6, 12), vineMat);
      thornyStem.position.set(0, 1.2, 0.1);
      lotusStemStandoff.add(thornyStem);
      scene.add(lotusStemStandoff);

      const snailGroup = new THREE.Group();
      snailGroup.visible = false;
      const snailBody = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.09, 0.34, 8, 12),
        new THREE.MeshPhysicalMaterial({ color: 0xeab308, roughness: 0.25, clearcoat: 0.7 })
      );
      snailBody.rotation.x = Math.PI / 2;
      snailGroup.add(snailBody);
      const snailShell = new THREE.Mesh(
        new THREE.TorusGeometry(0.14, 0.09, 12, 20),
        new THREE.MeshPhysicalMaterial({ color: 0x78350f, roughness: 0.2, clearcoat: 0.9 })
      );
      snailShell.rotation.y = Math.PI / 2;
      snailShell.position.set(0, 0.18, -0.04);
      snailGroup.add(snailShell);
      [-0.04, 0.04].forEach((sx) => {
        const stalk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.012, 0.012, 0.14, 6),
          new THREE.MeshStandardMaterial({ color: 0xeab308 })
        );
        stalk.position.set(sx, 0.12, 0.2);
        stalk.rotation.x = 0.25;
        snailGroup.add(stalk);
        const eyeTip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), new THREE.MeshBasicMaterial({ color: 0x111827 }));
        eyeTip.position.set(sx, 0.19, 0.22);
        snailGroup.add(eyeTip);
      });
      scene.add(snailGroup);

      cachedSwampRig = {
        renderer,
        scene,
        camera,
        canvas,
        ambientLight,
        hemiLight,
        sunLight,
        rimLight,
        skyColor,
        fog,
        textures,
        disposables,
        pondWater,
        mudSlopeGroup,
        lotusGroup,
        reedsGroup,
        mossForestGroup,
        godRaysGroup,
        rocksGroup,
        rippleRings,
        mudClods,
        dustMotes,
        rodGroup,
        vineCoils,
        raspberryGroup,
        leafSkisGroup,
        lilyRaft,
        leafMaskGroup,
        lotusStemStandoff,
        snailGroup,
        frog,
        femaleFrog: {
          root: femaleFrog.root,
          head: femaleFrog.head,
          leftArm: femaleFrog.leftArm,
          rightArm: femaleFrog.rightArm,
          eyelids: femaleFrog.eyelids,
        },
        stork: {
          root: storkRoot,
          neckGroup: storkNeck,
          headGroup: storkHead,
          leftWing: storkLWing,
          rightWing: storkRWing,
          beak: storkBeak,
        },
        snake: {
          root: snakeRoot,
          segments: snakeSegments,
          headGroup: snakeHead,
          brows: snBrows,
        },
      };
    } catch {
      return null;
    }
  } else if (cachedSwampRig.canvas.width !== width || cachedSwampRig.canvas.height !== height) {
    cachedSwampRig.canvas.width = width;
    cachedSwampRig.canvas.height = height;
    cachedSwampRig.renderer.setSize(width, height, false);
    cachedSwampRig.camera.aspect = width / Math.max(1, height);
    cachedSwampRig.camera.updateProjectionMatrix();
  }
  return cachedSwampRig;
}

export function disposeSwampFrog3dStage(): void {
  if (!cachedSwampRig) return;
  try {
    cachedSwampRig.textures.forEach((t) => t.dispose());
    cachedSwampRig.disposables.forEach((d) => d.dispose());
    cachedSwampRig.renderer.dispose();
  } catch {
    /* ignore WebGL cleanup error */
  }
  cachedSwampRig = null;
}

/**
 * Renders the 12-beat Pixar 3D Non-Verbal Slapstick Swamp Frog & Friends World via Three.js WebGL2.
 */
export function renderPixarSwampFrogStageToCanvas(
  targetCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: SwampFrogStageOptions
): boolean {
  const vp = options.viewport || { x: 0, y: 0, w: width, h: height };
  const W = Math.max(480, Math.round(vp.w));
  const H = Math.max(360, Math.round(vp.h));
  const rig = getOrCreateSwampFrogRig(W, H);
  if (!rig) return false;

  const { clockSec, progress, sceneIdx } = options;
  const idx = Math.max(0, Math.min(11, sceneIdx));
  const ease = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;

  // Reset visibilities & defaults cleanly per scene
  rig.frog.root.visible = true;
  rig.frog.root.position.set(-0.9, 0, 0.8);
  rig.frog.root.rotation.set(0, 0.3, 0);
  rig.frog.body.scale.set(1.06, 0.94, 0.96);
  rig.frog.belly.scale.set(0.95, 0.88, 0.72);
  rig.frog.vocalSac.visible = false;
  rig.frog.head.rotation.set(0, 0, 0);
  rig.frog.leftArm.rotation.set(0, 0, 0);
  rig.frog.rightArm.rotation.set(0, 0, 0);
  rig.frog.leftLeg.rotation.set(0, 0, 0);
  rig.frog.rightLeg.rotation.set(0, 0, 0);

  rig.femaleFrog.root.visible = false;
  rig.stork.root.visible = false;
  rig.snake.root.visible = false;
  rig.rodGroup.visible = false;
  rig.vineCoils.visible = false;
  rig.raspberryGroup.visible = false;
  rig.leafSkisGroup.visible = false;
  rig.lilyRaft.visible = false;
  rig.leafMaskGroup.visible = false;
  rig.lotusStemStandoff.visible = false;
  rig.snailGroup.visible = false;
  rig.mudSlopeGroup.visible = false;
  rig.rocksGroup.visible = false;
  rig.mossForestGroup.visible = false;
  rig.godRaysGroup.visible = false;
  rig.lotusGroup.visible = idx === 5 || idx === 8;

  // Natural blinking across scenes (keep eyelids open by default)
  const isBlink = Math.sin(clockSec * 2.4) > 0.96;
  rig.frog.eyelids.forEach((lid) => {
    lid.rotation.x = isBlink ? 0.05 : -Math.PI * 0.58;
  });

  // Dynamic lighting mood per beat (golden hour / lotus / twilight dusk / volumetric forest)
  if (idx === 7) {
    rig.skyColor.setHex(0x0b2535);
    rig.fog.color.setHex(0x0f3b4c);
    rig.sunLight.color.setHex(0x38bdf8);
    rig.sunLight.intensity = 1.15;
    rig.rimLight.color.setHex(0x2dd4bf);
    rig.rimLight.intensity = 2.6;
  } else if (idx === 9) {
    rig.skyColor.setHex(0x14331d);
    rig.fog.color.setHex(0x1a4728);
    rig.sunLight.color.setHex(0xfde68a);
    rig.sunLight.intensity = 2.6;
    rig.godRaysGroup.visible = true;
    rig.mossForestGroup.visible = true;
  } else if (idx >= 10) {
    rig.skyColor.setHex(0x7ec8b8);
    rig.fog.color.setHex(0xa7f3d0);
    rig.sunLight.color.setHex(0xfef3c7);
    rig.sunLight.intensity = 1.85;
    rig.mossForestGroup.visible = true;
  } else {
    rig.skyColor.setHex(0x7dd3fc);
    rig.fog.color.setHex(0xbef264);
    rig.sunLight.color.setHex(0xffe8a3);
    rig.sunLight.intensity = 2.25;
    rig.rimLight.color.setHex(0xfacc15);
  }
  rig.scene.background = rig.skyColor;

  const camPos = new THREE.Vector3(0, 1.45, 5.2);
  const camLook = new THREE.Vector3(0, 0.75, 0);

  // Choreograph 12 distinct comedy scenes matching YouTube reference 1fdSSTe5A-8
  if (idx === 0) {
    rig.stork.root.visible = true;
    rig.stork.root.position.set(1.25, 0, -0.2);
    rig.stork.root.rotation.y = -0.65;
    rig.rodGroup.visible = true;
    rig.rodGroup.position.set(-0.9, 0, 0.8);
    rig.frog.leftArm.rotation.x = -0.75;
    rig.frog.rightArm.rotation.x = -0.82;
    rig.frog.head.rotation.y = 0.22;
    camPos.set(0.05 + ease * 0.25, 1.52, 5.75 - ease * 0.3);
    camLook.set(0.18, 1.08, 0.2);
  } else if (idx === 1) {
    rig.frog.root.visible = false;
    rig.raspberryGroup.visible = true;
    const bob = Math.sin(clockSec * 5.2) * 0.06;
    rig.raspberryGroup.position.set(0.2, 0.28 + bob, 1.4);
    camPos.set(0.22 + ease * 0.14, 0.56, 3.2 - ease * 0.22);
    camLook.set(0.2, 0.34, 1.4);
  } else if (idx === 2) {
    rig.rodGroup.visible = true;
    rig.rodGroup.position.set(-0.25, 0, 0.6);
    rig.vineCoils.visible = true;
    rig.frog.root.position.set(-0.25, Math.abs(Math.sin(clockSec * 5)) * 0.08, 0.6);
    rig.frog.root.rotation.y = 0.15;
    rig.frog.rightArm.rotation.x = -2.1 + Math.sin(clockSec * 7) * 0.22;
    rig.frog.leftArm.rotation.x = -0.75;
    camPos.set(-0.15 + ease * 0.2, 1.25, 4.05 - ease * 0.25);
    camLook.set(-0.2, 0.96, 0.6);
  } else if (idx === 3) {
    // Mid-air launch & spin with comedic flail
    rig.frog.root.position.set(-0.5 + ease * 1.1, 1.5 + Math.sin(progress * Math.PI) * 1.8, 0.3);
    rig.frog.root.rotation.set(clockSec * 8.5, clockSec * 6.0, clockSec * 5.2);
    rig.frog.leftArm.rotation.x = -2.6;
    rig.frog.rightArm.rotation.x = -2.6;
    camPos.set(0.1, 0.75, 5.4);
    camLook.copy(rig.frog.root.position);
  } else if (idx === 4) {
    rig.mudSlopeGroup.visible = true;
    rig.leafSkisGroup.visible = true;
    rig.frog.root.position.set(Math.sin(clockSec * 4) * 0.22, 0.35 + (1 - progress) * 0.75, -0.9 + progress * 2.4);
    rig.frog.root.rotation.set(0.25, 0.05, Math.sin(clockSec * 8) * 0.15);
    rig.frog.leftArm.rotation.z = -1.1;
    rig.frog.rightArm.rotation.z = 1.1;
    camPos.set(1.85, 1.35, 2.5 + progress * 1.5);
    camLook.set(rig.frog.root.position.x, rig.frog.root.position.y + 0.58, rig.frog.root.position.z);
  } else if (idx === 5) {
    rig.lilyRaft.visible = true;
    rig.lilyRaft.position.set(-1.15, 0.05, 1.55);
    rig.frog.root.position.set(-1.15, 0.09, 1.55);
    rig.frog.root.rotation.y = 2.45;
    rig.frog.leftArm.rotation.x = -2.1 + Math.sin(clockSec * 12) * 0.5;
    rig.frog.rightArm.rotation.x = -1.9 + Math.cos(clockSec * 12) * 0.5;
    rig.stork.root.visible = true;
    rig.stork.root.position.set(1.15, -0.25, -1.4);
    rig.stork.root.rotation.y = -0.45;
    camPos.set(-1.95, 1.65, 3.35);
    camLook.set(0.55, 1.18, -0.8);
  } else if (idx === 6) {
    // Snake Slingshot Gag — clear arc behind frog between boulders
    rig.rocksGroup.visible = true;
    rig.snake.root.visible = true;
    const pull = 0.75 + Math.sin(clockSec * 4.5) * 0.2;
    rig.snake.segments.forEach((seg, i) => {
      const t = i / 13;
      const x = -1.9 + t * 3.8;
      const z = -0.5 + Math.sin(t * Math.PI) * (0.95 * pull);
      seg.position.set(x, 0.85, z);
    });
    rig.snake.headGroup.position.set(1.9, 1.1, -0.4);
    rig.snake.headGroup.rotation.y = -0.85;
    rig.frog.root.position.set(0, 0.08, 0.95 * pull);
    rig.frog.root.rotation.y = 0.05;
    rig.frog.belly.scale.set(1.08, 0.94, 0.88);
    camPos.set(0.2, 1.15, 5.4 - ease * 0.35);
    camLook.set(0, 0.85, 0.1);
  } else if (idx === 7) {
    // Night Swamp Leaf Disguise + Snake Coils wrapping cleanly around outer body
    rig.frog.root.position.set(-0.15, 0, 0.4);
    rig.frog.root.rotation.y = 0.15;
    rig.leafMaskGroup.visible = true;
    rig.snake.root.visible = true;
    rig.snake.segments.forEach((seg, i) => {
      const ang = i * 0.56 + clockSec * 0.35;
      seg.position.set(-0.15 + Math.cos(ang) * 0.95, 0.28 + (i / 14) * 0.72, 0.4 + Math.sin(ang) * 0.95);
    });
    rig.snake.headGroup.position.set(1.05, 1.32, 0.68);
    rig.snake.headGroup.rotation.y = -1.35;
    camPos.set(0.25 + ease * 0.25, 1.38, 4.45);
    camLook.set(0.28, 0.96, 0.45);
  } else if (idx === 8) {
    // Green Frog vs Orange Female Frog Standoff gripping center thorny lotus stem cleanly
    rig.lotusStemStandoff.visible = true;
    rig.lotusStemStandoff.position.set(0, 0, 0.6);
    rig.frog.root.position.set(-0.84, 0, 0.6);
    rig.frog.root.rotation.y = Math.PI * 0.38;
    rig.frog.rightArm.rotation.x = -1.1;
    rig.femaleFrog.root.visible = true;
    rig.femaleFrog.root.position.set(0.84, 0, 0.6);
    rig.femaleFrog.root.rotation.y = -Math.PI * 0.38;
    rig.femaleFrog.leftArm.rotation.x = -1.1;
    camPos.set(0, 1.25, 4.65 - ease * 0.28);
    camLook.set(0, 0.95, 0.6);
  } else if (idx === 9) {
    // Vocal Sac Inflation ECU under volumetric god-rays (full head + eyes + sac visible)
    rig.frog.root.position.set(0, 0, 0.6);
    rig.frog.root.rotation.y = 0.12;
    const sacPulse = 0.68 + Math.abs(Math.sin(clockSec * 5.2)) * 0.35;
    rig.frog.vocalSac.visible = true;
    rig.frog.vocalSac.scale.set(sacPulse, sacPulse * 0.82, sacPulse * 0.95);
    camPos.set(0.32, 1.22, 4.15 - ease * 0.2);
    camLook.set(0, 0.95, 0.55);
  } else if (idx === 10) {
    // Exhausted slump on mossy pond
    rig.frog.root.position.set(-1.1, -0.05, 0.4);
    rig.frog.root.rotation.set(-0.22, 0.35, 0);
    rig.frog.leftArm.rotation.z = -0.35;
    rig.frog.rightArm.rotation.z = 0.35;
    camPos.set(1.05 - ease * 0.4, 1.35, 4.75);
    camLook.set(-0.75, 0.68, 0.2);
  } else {
    // OTS Rack Focus Snail Epilogue (resting frog blurred in left edge, snail clearly centered)
    rig.frog.root.position.set(-1.55, -0.06, 1.65);
    rig.frog.root.rotation.y = 2.55;
    rig.snailGroup.visible = true;
    rig.snailGroup.scale.setScalar(1.45);
    rig.snailGroup.position.set(0.15 + ease * 0.55, 0.16, 0.55 - ease * 0.45);
    rig.snailGroup.rotation.y = 2.25;
    camPos.set(-0.45, 0.98, 2.95);
    camLook.set(0.15, 0.28, 0.35);
  }

  // Ambient ripples, mud clods & golden pollen drift
  rig.rippleRings.forEach((ring, rIdx) => {
    const t = ((clockSec * 0.85 + rIdx * 0.25) % 1);
    ring.scale.setScalar(0.5 + t * 2.2);
    const mat = ring.material as THREE.MeshBasicMaterial;
    mat.opacity = (1 - t) * 0.42;
  });
  rig.mudClods.forEach((mc) => {
    mc.mesh.position.y = 0.22 + Math.abs(Math.sin(clockSec * 9.0 + mc.phase)) * 0.48;
  });
  rig.dustMotes.rotation.y = clockSec * 0.05;

  rig.camera.position.copy(camPos);
  rig.camera.lookAt(camLook);
  rig.renderer.render(rig.scene, rig.camera);

  targetCtx.save();
  targetCtx.drawImage(rig.canvas, vp.x, vp.y, vp.w, vp.h);
  targetCtx.restore();
  return true;
}
