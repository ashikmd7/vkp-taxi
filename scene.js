/* ═══════════════════════════════════════════════════════════
   VKP TAXI — 3D Showroom
   A hand-built luxury sedan + turntable, rendered with Three.js.
   No external models, textures or images — every surface is
   generated procedurally in code.
   ═══════════════════════════════════════════════════════════ */

(function () {
  "use strict";

  const stage = document.getElementById("stage");
  const canvas = document.getElementById("scene");

  if (!stage || !canvas) return;

  /* ── Capability checks ─────────────────────────────────── */
  function webglAvailable() {
    try {
      const test = document.createElement("canvas");
      return !!(
        window.WebGLRenderingContext &&
        (test.getContext("webgl2") ||
          test.getContext("webgl") ||
          test.getContext("experimental-webgl"))
      );
    } catch (err) {
      return false;
    }
  }

  if (!window.THREE || !webglAvailable()) {
    stage.classList.add("no-webgl");
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
  } catch (err) {
    stage.classList.add("no-webgl");
    return;
  }

  const isMobileViewport = window.innerWidth < 960;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, isMobileViewport ? 1.6 : 2);

  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(0x000000, 0);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  const lookTarget = new THREE.Vector3(0, 0.56, 0);
  const probe = new THREE.Vector3();

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedMotionQuery.matches;

  /* ── Small utilities ───────────────────────────────────── */
  const clamp = THREE.MathUtils.clamp;

  /**
   * Merge coincident vertices and recompute normals so extruded
   * bodies shade like sculpted metal instead of faceted blocks.
   */
  function smoothGeometry(geometry, precision) {
    const p = precision || 10000;
    const source = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = source.attributes.position;
    const positions = [];
    const indices = [];
    const lookup = new Map();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const key =
        Math.round(x * p) + "_" + Math.round(y * p) + "_" + Math.round(z * p);
      let id = lookup.get(key);
      if (id === undefined) {
        id = positions.length / 3;
        positions.push(x, y, z);
        lookup.set(key, id);
      }
      indices.push(id);
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    merged.setIndex(indices);
    merged.computeVertexNormals();

    if (source !== geometry) source.dispose();
    geometry.dispose();
    return merged;
  }

  /**
   * Extrude a side-profile shape across the car's width.
   * Shape X → world Z (car length), shape Y → world Y (height).
   * The optional xScale(y, z) lets us sculpt plan-view taper and
   * tumblehome into an otherwise prismatic extrusion.
   */
  function extrudeProfile(shape, depth, bevelSize, bevelThickness, bevelSegments, curveSegments, xScale) {
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelThickness: bevelThickness,
      bevelSize: bevelSize,
      bevelSegments: bevelSegments,
      curveSegments: curveSegments,
      steps: 1,
    });
    geo.translate(0, 0, -depth / 2);
    geo.rotateY(-Math.PI / 2);

    if (xScale) {
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        pos.setX(i, x * xScale(y, z));
      }
      pos.needsUpdate = true;
    }

    return smoothGeometry(geo, 10000);
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function roundedRectShape(w, h, r) {
    const x = -w / 2;
    const y = -h / 2;
    const shape = new THREE.Shape();
    shape.moveTo(x + r, y);
    shape.lineTo(x + w - r, y);
    shape.quadraticCurveTo(x + w, y, x + w, y + r);
    shape.lineTo(x + w, y + h - r);
    shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shape.lineTo(x + r, y + h);
    shape.quadraticCurveTo(x, y + h, x, y + h - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    return shape;
  }

  function drawSpacedText(ctx, text, x, y, spacing) {
    let cursor = x;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      ctx.fillText(ch, cursor, y);
      cursor += ctx.measureText(ch).width + spacing;
    }
    return cursor;
  }

  function makeCanvasTexture(width, height) {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d");
    const texture = new THREE.CanvasTexture(c);
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return { canvas: c, ctx: ctx, texture: texture };
  }

  /* ── Procedural textures ───────────────────────────────── */
  function makeGlowTexture() {
    const size = 128;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.22, "rgba(255,244,220,0.78)");
    g.addColorStop(0.52, "rgba(255,214,150,0.22)");
    g.addColorStop(1, "rgba(255,200,120,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeDiscGlowTexture() {
    const size = 256;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,206,132,0.5)");
    g.addColorStop(0.28, "rgba(255,186,104,0.2)");
    g.addColorStop(0.62, "rgba(232,160,80,0.06)");
    g.addColorStop(1, "rgba(232,160,80,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeShadowTexture() {
    const w = 256;
    const h = 256;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(0.62, 1);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.49);
    g.addColorStop(0, "rgba(0,0,0,0.94)");
    g.addColorStop(0.42, "rgba(0,0,0,0.86)");
    g.addColorStop(0.76, "rgba(0,0,0,0.4)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.49, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  const fontRedrawQueue = [];

  function makeSideDecalTexture() {
    const c = makeCanvasTexture(512, 180);
    const ctx = c.ctx;

    function draw() {
      ctx.clearRect(0, 0, 512, 180);
      const grad = ctx.createLinearGradient(0, 28, 0, 138);
      grad.addColorStop(0, "#fbeac8");
      grad.addColorStop(0.38, "#e7bd72");
      grad.addColorStop(0.7, "#bd843b");
      grad.addColorStop(1, "#f6dba6");
      ctx.fillStyle = grad;
      ctx.textBaseline = "alphabetic";

      // Hand-lettered model script along the doors.
      const word = "ashikmd7";
      ctx.font = 'italic 700 112px "Cormorant Garamond", Georgia, "Times New Roman", serif';
      const wordWidth = ctx.measureText(word).width;
      ctx.fillText(word, (512 - wordWidth) / 2, 114);

      // Hairline flourish with a centre diamond.
      const lineGrad = ctx.createLinearGradient(86, 0, 426, 0);
      lineGrad.addColorStop(0, "rgba(236, 199, 136, 0)");
      lineGrad.addColorStop(0.5, "rgba(246, 217, 160, 0.9)");
      lineGrad.addColorStop(1, "rgba(236, 199, 136, 0)");
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(86, 146);
      ctx.lineTo(426, 146);
      ctx.stroke();

      ctx.fillStyle = "rgba(250, 231, 191, 0.95)";
      ctx.save();
      ctx.translate(256, 146);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-4, -4, 8, 8);
      ctx.restore();

      c.texture.needsUpdate = true;
    }

    draw();
    fontRedrawQueue.push(draw);
    return c.texture;
  }

  /**
   * Badge textures. `script: true` draws the model name in the same
   * italic serif as the door decal (rear deck); otherwise a spaced
   * bold monogram (front grille).
   */
  function makeBadgeTexture(label, script) {
    const c = script ? makeCanvasTexture(512, 144) : makeCanvasTexture(256, 72);
    const ctx = c.ctx;
    const w = c.canvas.width;
    const h = c.canvas.height;

    function draw() {
      ctx.clearRect(0, 0, w, h);
      const grad = ctx.createLinearGradient(0, h * 0.16, 0, h * 0.84);
      grad.addColorStop(0, "#fff0d2");
      grad.addColorStop(0.5, "#e5b96a");
      grad.addColorStop(1, "#b57e36");
      ctx.fillStyle = grad;
      ctx.textBaseline = "middle";

      if (script) {
        ctx.textAlign = "center";
        ctx.font = 'italic 700 102px "Cormorant Garamond", Georgia, "Times New Roman", serif';
        ctx.fillText(label, w / 2, h * 0.53);
      } else {
        ctx.textAlign = "left";
        ctx.font = '800 42px "Manrope", Arial, sans-serif';
        const spacing = 4;
        const textWidth = label.split("").reduce(function (sum, ch) {
          return sum + ctx.measureText(ch).width + spacing;
        }, 0) - spacing;
        drawSpacedText(ctx, label, (w - textWidth) / 2, h * 0.54, spacing);
      }

      c.texture.needsUpdate = true;
    }

    draw();
    fontRedrawQueue.push(draw);
    return c.texture;
  }

  /* ── Studio environment (for true metallic reflections) ── */
  function createEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x05070c);

    const planeGeo = new THREE.PlaneGeometry(1, 1);

    function panel(color, intensity, pos, rot, sx, sy) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensity),
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.rotation.set(rot[0], rot[1], rot[2]);
      mesh.scale.set(sx, sy, 1);
      envScene.add(mesh);
    }

    // Overhead softbox — long clean highlight down the roof & hood
    panel(0xfff2dd, 9, [0, 7.5, 1.2], [-Math.PI / 2, 0, 0], 11, 4.2);
    // Front-left warm key panel
    panel(0xffdfae, 6.5, [-5.5, 3.2, 7], [0.25, 0.62, 0], [5.5, 3.6]);
    // Right warm strip
    panel(0xffb45a, 12, [8.5, 2.4, 1.2], [0, -Math.PI / 2, 0], [12, 1.15]);
    // Left cool midnight strip
    panel(0x4d78ff, 4.6, [-8.5, 2.6, -0.8], [0, Math.PI / 2, 0], [11, 1.7]);
    // Rear cool rim
    panel(0xdfe9ff, 6, [0, 4.4, -8.5], [0.36, 0, 0], [7.5, 2.1]);
    // Low golden horizon line
    panel(0xffc77e, 4.2, [0, 1.05, 8.5], [0, Math.PI, 0], [11, 0.28]);
    // Dim warm floor bounce
    panel(0x3a2a18, 1.2, [0, -2, 0], [-Math.PI / 2, 0, 0], [22, 22]);

    const renderTarget = pmrem.fromScene(envScene, 0.035);

    envScene.traverse(function (obj) {
      if (obj.isMesh) obj.material.dispose();
    });
    planeGeo.dispose();
    pmrem.dispose();

    return renderTarget.texture;
  }

  scene.environment = createEnvironment();

  /* ── Studio lights ─────────────────────────────────────── */
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x090b12, 0.5));

  const keyLight = new THREE.DirectionalLight(0xffe0b0, 2.7);
  keyLight.position.set(4.5, 7, 6);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xa6b9e8, 2.2);
  rimLight.position.set(-6, 4, -5);
  scene.add(rimLight);

  const accentLight = new THREE.DirectionalLight(0xffbe72, 1.4);
  accentLight.position.set(5, 1.5, -4);
  scene.add(accentLight);

  const underLight = new THREE.PointLight(0xffb45e, 1.25, 4.2, 2);
  underLight.position.set(0, 0.16, 0.1);
  scene.add(underLight);

  /* ── Shared materials ──────────────────────────────────── */
  const glowTex = makeGlowTexture();
  const M = {
    paint: new THREE.MeshPhysicalMaterial({
      color: 0x03070f,
      metalness: 0.88,
      roughness: 0.18,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.4,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x0a1420,
      metalness: 1.0,
      roughness: 0.22,
      envMapIntensity: 0.55,
    }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xe7bd76,
      metalness: 1,
      roughness: 0.2,
      envMapIntensity: 1.45,
      emissive: 0x2c1c07,
      emissiveIntensity: 0.45,
    }),
    goldSoft: new THREE.MeshStandardMaterial({
      color: 0xd8b073,
      metalness: 0.95,
      roughness: 0.3,
      envMapIntensity: 1.2,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0xd0d4da,
      metalness: 1,
      roughness: 0.14,
      envMapIntensity: 1.45,
    }),
    darkChrome: new THREE.MeshStandardMaterial({
      color: 0x15181e,
      metalness: 0.92,
      roughness: 0.26,
      envMapIntensity: 1.0,
    }),
    tire: new THREE.MeshStandardMaterial({
      color: 0x020203,
      metalness: 0.0,
      roughness: 0.92,
      envMapIntensity: 0.0,
      side: THREE.DoubleSide,
    }),
    matte: new THREE.MeshStandardMaterial({
      color: 0x050608,
      metalness: 0.35,
      roughness: 0.5,
      envMapIntensity: 0.6,
    }),
    brakeDisc: new THREE.MeshStandardMaterial({
      color: 0x565b64,
      metalness: 1,
      roughness: 0.36,
      envMapIntensity: 1.2,
    }),
    headlight: new THREE.MeshBasicMaterial({
      color: 0xfff5e2,
      toneMapped: false,
    }),
    tailLight: new THREE.MeshStandardMaterial({
      color: 0x360505,
      metalness: 0.3,
      roughness: 0.3,
      emissive: 0xff1c1c,
      emissiveIntensity: 2.6,
      toneMapped: false,
    }),
    platform: new THREE.MeshPhysicalMaterial({
      color: 0x0a0c11,
      metalness: 0.84,
      roughness: 0.18,
      clearcoat: 1,
      clearcoatRoughness: 0.07,
      envMapIntensity: 1.05,
    }),
  };

  /* ═════════════════════════════════════════════════════════
     THE CAR
     ═════════════════════════════════════════════════════════ */
  function buildCar() {
    const car = new THREE.Group();
    car.name = "VKP-Flagship";

    /* — Coachwork — */
    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(2.10, 0.28);
    bodyShape.bezierCurveTo(2.24, 0.285, 2.32, 0.385, 2.33, 0.52);
    bodyShape.bezierCurveTo(2.345, 0.64, 2.30, 0.735, 2.16, 0.79);
    bodyShape.bezierCurveTo(1.85, 0.86, 1.40, 0.91, 0.98, 0.955);
    bodyShape.bezierCurveTo(0.35, 0.995, -0.55, 1.015, -1.30, 1.02);
    bodyShape.bezierCurveTo(-1.70, 1.035, -2.02, 1.035, -2.16, 0.99);
    bodyShape.bezierCurveTo(-2.28, 0.955, -2.34, 0.84, -2.33, 0.70);
    bodyShape.bezierCurveTo(-2.32, 0.55, -2.27, 0.38, -2.10, 0.28);
    bodyShape.lineTo(-1.88, 0.28);
    bodyShape.absarc(-1.42, 0.38, 0.47, Math.PI, 0, true);
    bodyShape.lineTo(0.95, 0.28);
    bodyShape.absarc(1.42, 0.38, 0.47, Math.PI, 0, true);
    bodyShape.lineTo(2.10, 0.28);
    bodyShape.closePath();

    const bodyGeo = extrudeProfile(bodyShape, 1.78, 0.045, 0.045, 5, 24, function (y, z) {
      return 1 - 0.13 * smoothstep(1.72, 2.48, Math.abs(z));
    });
    const body = new THREE.Mesh(bodyGeo, M.paint);
    car.add(body);

    /* — Glasshouse — */
    const glassShape = new THREE.Shape();
    glassShape.moveTo(0.98, 0.95);
    glassShape.bezierCurveTo(0.87, 1.075, 0.64, 1.295, 0.40, 1.405);
    glassShape.bezierCurveTo(0.30, 1.445, 0.15, 1.462, 0.0, 1.462);
    glassShape.lineTo(-0.62, 1.455);
    glassShape.bezierCurveTo(-0.84, 1.445, -1.06, 1.30, -1.28, 1.14);
    glassShape.bezierCurveTo(-1.42, 1.055, -1.55, 1.0, -1.68, 0.97);
    glassShape.lineTo(-1.68, 0.935);
    glassShape.lineTo(0.98, 0.935);
    glassShape.closePath();

    const glassGeo = extrudeProfile(glassShape, 1.55, 0.035, 0.04, 5, 22, function (y) {
      return 1 - 0.15 * smoothstep(1.0, 1.45, y);
    });
    const glass = new THREE.Mesh(glassGeo, M.glass);
    car.add(glass);

    /* — Painted roof skin — */
    const roofShape = new THREE.Shape();
    roofShape.moveTo(0.39, 1.39);
    roofShape.bezierCurveTo(0.30, 1.445, 0.15, 1.476, 0.0, 1.476);
    roofShape.lineTo(-0.62, 1.468);
    roofShape.bezierCurveTo(-0.80, 1.455, -0.98, 1.34, -1.14, 1.22);
    roofShape.lineTo(-1.01, 1.27);
    roofShape.bezierCurveTo(-0.88, 1.36, -0.74, 1.42, -0.60, 1.425);
    roofShape.lineTo(0.0, 1.43);
    roofShape.bezierCurveTo(0.14, 1.43, 0.26, 1.40, 0.34, 1.35);
    roofShape.closePath();

    const roofGeo = extrudeProfile(roofShape, 1.355, 0.02, 0.018, 4, 18);
    const roof = new THREE.Mesh(roofGeo, M.paint);
    car.add(roof);

    /* — Panoramic glass roof with a champagne-gold surround — */
    const roofGlassGeo = new THREE.ShapeGeometry(roundedRectShape(0.86, 0.94, 0.13), 16);
    roofGlassGeo.rotateX(-Math.PI / 2);
    const roofGlass = new THREE.Mesh(roofGlassGeo, M.glass);
    roofGlass.position.set(0, 1.5005, -0.235);
    car.add(roofGlass);

    const roofFrameShape = roundedRectShape(0.92, 1.0, 0.155);
    roofFrameShape.holes.push(
      new THREE.Path(roundedRectShape(0.845, 0.925, 0.125).getPoints(16))
    );
    const roofFrameGeo = new THREE.ShapeGeometry(roofFrameShape, 16);
    roofFrameGeo.rotateX(-Math.PI / 2);
    const roofFrame = new THREE.Mesh(roofFrameGeo, M.gold);
    roofFrame.position.set(0, 1.5025, -0.235);
    car.add(roofFrame);

    /* — Pillars & roof rails — */
    function addTube(points, radius, material, segments, radial) {
      const curve = new THREE.CatmullRomCurve3(
        points.map(function (pt) {
          return new THREE.Vector3(pt[0], pt[1], pt[2]);
        })
      );
      const geo = new THREE.TubeGeometry(curve, segments || 14, radius, radial || 8, false);
      const mesh = new THREE.Mesh(geo, material);
      car.add(mesh);
      return mesh;
    }

    [-1, 1].forEach(function (side) {
      // Sculpted hood ridges that catch the studio softbox
      addTube(
        [
          [side * 0.36, 1.004, 0.9],
          [side * 0.362, 0.962, 1.36],
          [side * 0.35, 0.884, 1.95],
        ],
        0.014,
        M.paint,
        18,
        6
      );
      // A pillars — raked back with the tumblehome glasshouse
      addTube(
        [
          [side * 0.82, 0.975, 0.955],
          [side * 0.757, 1.235, 0.665],
          [side * 0.70, 1.452, 0.405],
        ],
        0.03,
        M.paint,
        16
      );
      // C pillars — broad, elegant fastback haunches
      addTube(
        [
          [side * 0.82, 0.97, -1.66],
          [side * 0.752, 1.225, -1.27],
          [side * 0.70, 1.45, -0.70],
        ],
        0.052,
        M.paint,
        18
      );
      // Roof rails
      addTube(
        [
          [side * 0.69, 1.448, 0.40],
          [side * 0.692, 1.468, -0.10],
          [side * 0.69, 1.445, -0.70],
        ],
        0.026,
        M.paint,
        14
      );
      // B pillars (black chrome)
      addTube(
        [
          [side * 0.826, 1.0, -0.30],
          [side * 0.756, 1.22, -0.285],
          [side * 0.706, 1.42, -0.27],
        ],
        0.022,
        M.darkChrome,
        10
      );
      // Fine gold window trim along the beltline
      addTube(
        [
          [side * 0.835, 1.002, 0.92],
          [side * 0.845, 1.009, 0.25],
          [side * 0.845, 1.013, -0.45],
          [side * 0.83, 1.0, -1.50],
        ],
        0.0085,
        M.gold,
        22,
        6
      );
      // Upper door blade in gold
      addTube(
        [
          [side * 0.939, 0.995, 0.88],
          [side * 0.939, 1.004, -0.2],
          [side * 0.930, 0.992, -1.35],
        ],
        0.0045,
        M.goldSoft,
        18,
        5
      );
    });

    /* — Shark-fin antenna — */
    const finGeo = new THREE.ConeGeometry(0.035, 0.115, 10);
    finGeo.scale(1, 1, 1.7);
    const fin = new THREE.Mesh(finGeo, M.paint);
    fin.position.set(0, 1.535, -0.72);
    fin.rotation.x = -0.35;
    car.add(fin);

    /* — Mirrors — */
    [-1, 1].forEach(function (side) {
      const mirrorGeo = new THREE.SphereGeometry(1, 18, 12);
      mirrorGeo.scale(0.088, 0.058, 0.112);
      const mirror = new THREE.Mesh(mirrorGeo, M.paint);
      mirror.position.set(side * 0.965, 1.055, 0.72);
      car.add(mirror);

      const mirrorGlassGeo = new THREE.SphereGeometry(1, 14, 10);
      mirrorGlassGeo.scale(0.07, 0.046, 0.088);
      const mirrorGlass = new THREE.Mesh(mirrorGlassGeo, M.glass);
      mirrorGlass.position.set(side * 0.972, 1.053, 0.672);
      car.add(mirrorGlass);

      // Mirror stalk
      const stalkGeo = new THREE.BoxGeometry(0.075, 0.025, 0.05);
      const stalk = new THREE.Mesh(stalkGeo, M.paint);
      stalk.position.set(side * 0.928, 1.03, 0.745);
      stalk.rotation.z = side * 0.22;
      car.add(stalk);
    });

    /* — Door handles — */
    [-1, 1].forEach(function (side) {
      [-0.02, -0.86].forEach(function (z) {
        const handleGeo = new THREE.CapsuleGeometry(0.012, 0.145, 4, 8);
        handleGeo.rotateX(Math.PI / 2);
        const handle = new THREE.Mesh(handleGeo, M.gold);
        handle.position.set(side * 0.944, 0.872, z);
        car.add(handle);
      });
      // Side sill gold accent
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 1.78), M.gold);
      sill.position.set(side * 0.941, 0.3, 0);
      car.add(sill);
    });

    /* — Door lettering — */
    const sideDecalTex = makeSideDecalTexture();
    const decalMat = new THREE.MeshBasicMaterial({
      map: sideDecalTex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    [-1, 1].forEach(function (side) {
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.302), decalMat);
      decal.position.set(side * 0.9415, 0.79, 0.3);
      decal.rotation.y = side * (Math.PI / 2);
      car.add(decal);
    });

    /* — Front fascia — */
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.2, 0.035), M.matte);
    grille.position.set(0, 0.585, 2.388);
    car.add(grille);

    // Gold grille frame
    const frameMat = M.gold;
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.014, 0.026), frameMat);
    frameTop.position.set(0, 0.694, 2.407);
    car.add(frameTop);
    const frameBottom = frameTop.clone();
    frameBottom.position.y = 0.476;
    car.add(frameBottom);
    [-1, 1].forEach(function (side) {
      const frameSide = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.232, 0.026), frameMat);
      frameSide.position.set(side * 0.528, 0.585, 2.407);
      car.add(frameSide);
    });
    // Grille slats
    for (let i = 0; i < 6; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.009, 0.014), M.chrome);
      slat.position.set(0, 0.512 + i * 0.0292, 2.408);
      car.add(slat);
    }
    // Front grille monogram
    const badgeMatFront = new THREE.MeshBasicMaterial({
      map: makeBadgeTexture("A7"),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const frontBadge = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.096), badgeMatFront);
    frontBadge.position.set(0, 0.585, 2.411);
    car.add(frontBadge);

    // Lower bumper intake
    const intake = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.085, 0.035), M.matte);
    intake.position.set(0, 0.338, 2.31);
    car.add(intake);
    const intakeBar = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.011, 0.02), M.gold);
    intakeBar.position.set(0, 0.386, 2.33);
    car.add(intakeBar);
    // Front splitter — dark aero blade with a whisper of gold
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.03, 0.14), M.darkChrome);
    splitter.position.set(0, 0.26, 2.29);
    car.add(splitter);
    const splitterLip = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.011, 0.022), M.gold);
    splitterLip.position.set(0, 0.273, 2.352);
    car.add(splitterLip);

    // Front grille side intakes
    [-1, 1].forEach(function (side) {
      const sideIntake = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.115, 0.03), M.matte);
      sideIntake.position.set(side * 0.7, 0.41, 2.3);
      sideIntake.rotation.y = side * 0.16;
      car.add(sideIntake);
      const sideIntakeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.013, 0.026), M.gold);
      sideIntakeBlade.position.set(side * 0.7, 0.435, 2.315);
      sideIntakeBlade.rotation.y = side * 0.16;
      car.add(sideIntakeBlade);
    });

    // Headlights — slim jewel-like blades
    const headGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffe7bb,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.85,
      toneMapped: false,
    });
    const headlightSprites = [];
    [-1, 1].forEach(function (side) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.072, 0.055), M.darkChrome);
      housing.position.set(side * 0.635, 0.748, 2.318);
      housing.rotation.y = side * 0.21;
      car.add(housing);

      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.032, 0.04), M.headlight);
      lamp.position.set(side * 0.64, 0.75, 2.342);
      lamp.rotation.y = side * 0.21;
      car.add(lamp);

      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.013, 0.03), M.headlight);
      drl.position.set(side * 0.732, 0.703, 2.282);
      drl.rotation.y = side * 0.34;
      drl.rotation.z = side * -0.18;
      car.add(drl);

      const glow = new THREE.Sprite(headGlowMat);
      glow.position.set(side * 0.66, 0.745, 2.39);
      glow.scale.set(0.95, 0.52, 1);
      car.add(glow);
      headlightSprites.push(glow);
    });

    /* — Rear fascia — */
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.045, 0.05), M.tailLight);
    tailBar.position.set(0, 0.855, -2.372);
    car.add(tailBar);
    [-1, 1].forEach(function (side) {
      const tailEnd = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.065, 0.05), M.tailLight);
      tailEnd.position.set(side * 0.64, 0.84, -2.345);
      tailEnd.rotation.y = side * -0.16;
      car.add(tailEnd);

      const tailGlowMat = new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xff2b1e,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.48,
        toneMapped: false,
      });
      const tailGlow = new THREE.Sprite(tailGlowMat);
      tailGlow.position.set(side * 0.55, 0.855, -2.42);
      tailGlow.scale.set(0.62, 0.34, 1);
      car.add(tailGlow);
    });

    const rearBadge = new THREE.Mesh(
      new THREE.PlaneGeometry(0.58, 0.163),
      new THREE.MeshBasicMaterial({
        map: makeBadgeTexture("ashikmd7", true),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      })
    );
    rearBadge.position.set(0, 0.712, -2.395);
    rearBadge.rotation.y = Math.PI;
    car.add(rearBadge);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.13, 0.06), M.matte);
    diffuser.position.set(0, 0.34, -2.325);
    car.add(diffuser);
    const rearStrip = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.014, 0.03), M.gold);
    rearStrip.position.set(0, 0.405, -2.35);
    car.add(rearStrip);
    [-1, 1].forEach(function (side) {
      const exhaust = new THREE.Mesh(
        new THREE.CylinderGeometry(0.048, 0.048, 0.16, 20, 1, true),
        M.chrome
      );
      exhaust.rotation.x = Math.PI / 2;
      exhaust.position.set(side * 0.53, 0.315, -2.34);
      car.add(exhaust);
    });

    /* — Rear deck lip — */
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.022, 0.17), M.paint);
    lip.position.set(0, 1.045, -2.02);
    lip.rotation.x = 0.1;
    car.add(lip);

    /* — Wheels — */
    function buildWheel(side, z, steer) {
      const wheel = new THREE.Group();
      wheel.position.set(side * 0.8, 0.38, z);
      wheel.rotation.y = steer || 0;

      const profile = [
        new THREE.Vector2(0.262, -0.132),
        new THREE.Vector2(0.322, -0.132),
        new THREE.Vector2(0.36, -0.112),
        new THREE.Vector2(0.379, -0.076),
        new THREE.Vector2(0.382, -0.03),
        new THREE.Vector2(0.382, 0.03),
        new THREE.Vector2(0.379, 0.076),
        new THREE.Vector2(0.36, 0.112),
        new THREE.Vector2(0.322, 0.132),
        new THREE.Vector2(0.262, 0.132),
      ];
      const tireGeo = new THREE.LatheGeometry(profile, 44);
      tireGeo.rotateZ(Math.PI / 2);
      const tire = new THREE.Mesh(tireGeo, M.tire);
      wheel.add(tire);

      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.268, 0.268, 0.21, 40, 1, true),
        M.darkChrome
      );
      barrel.rotation.z = Math.PI / 2;
      wheel.add(barrel);

      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.195, 0.195, 0.02, 36),
        M.brakeDisc
      );
      disc.rotation.z = Math.PI / 2;
      disc.position.x = side * 0.092;
      wheel.add(disc);

      // Gold brake caliper peeking through the spokes
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.13, 0.075), M.gold);
      caliper.position.set(side * 0.108, 0.07, -0.135);
      caliper.rotation.x = -0.42;
      wheel.add(caliper);

      // Multi-spoke forged alloy face
      const face = new THREE.Group();
      face.position.x = side * 0.133;
      const spokeGeo = new THREE.BoxGeometry(0.024, 0.216, 0.026);
      for (let i = 0; i < 10; i++) {
        const spoke = new THREE.Mesh(spokeGeo, M.chrome);
        spoke.position.y = 0.108;
        const pivot = new THREE.Group();
        pivot.rotation.x = (i / 10) * Math.PI * 2;
        pivot.add(spoke);
        face.add(pivot);
      }
      wheel.add(face);

      // Rim lip
      const lipGeo = new THREE.TorusGeometry(0.252, 0.014, 10, 48);
      lipGeo.rotateY(Math.PI / 2);
      const rimLip = new THREE.Mesh(lipGeo, M.gold);
      rimLip.position.x = side * 0.136;
      wheel.add(rimLip);

      // Center cap
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.054, 0.054, 0.035, 24),
        M.gold
      );
      cap.rotation.z = Math.PI / 2;
      cap.position.x = side * 0.146;
      wheel.add(cap);

      const capInset = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.038, 20),
        M.matte
      );
      capInset.rotation.z = Math.PI / 2;
      capInset.position.x = side * 0.149;
      wheel.add(capInset);

      car.add(wheel);
      return wheel;
    }

    buildWheel(-1, 1.42, 0.1);
    buildWheel(1, 1.42, 0.1);
    buildWheel(-1, -1.42, 0);
    buildWheel(1, -1.42, 0);

    /* — Soft contact shadow (rotates with the car) — */
    const shadowMat = new THREE.MeshBasicMaterial({
      map: makeShadowTexture(),
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      toneMapped: false,
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 5.25), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    shadow.renderOrder = 2;
    car.add(shadow);

    car.userData = {
      headlightSprites: headlightSprites,
      headGlowMat: headGlowMat,
    };

    return car;
  }

  /* ═════════════════════════════════════════════════════════
     TURNTABLE
     ═════════════════════════════════════════════════════════ */
  function buildTurntable() {
    const group = new THREE.Group();

    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x08090c,
      metalness: 0.7,
      roughness: 0.42,
      envMapIntensity: 0.7,
    });
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.74, 0.055, 96), baseMat);
    lower.position.y = -0.19;
    group.add(lower);

    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(2.52, 2.66, 0.16, 96),
      M.platform
    );
    top.position.y = -0.08;
    group.add(top);

    // Warm light pouring across the piano-black deck
    const deckGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.7, 4.7),
      new THREE.MeshBasicMaterial({
        map: makeDiscGlowTexture(),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        opacity: 0.9,
      })
    );
    deckGlow.rotation.x = -Math.PI / 2;
    deckGlow.position.y = 0.006;
    deckGlow.renderOrder = 1;
    group.add(deckGlow);

    // Gold trim rings
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf0cf96,
      toneMapped: false,
      transparent: true,
      opacity: 0.82,
    });
    const outerRingGeo = new THREE.TorusGeometry(2.42, 0.008, 8, 128);
    outerRingGeo.rotateX(Math.PI / 2);
    const outerRing = new THREE.Mesh(outerRingGeo, ringMat);
    outerRing.position.y = 0.008;
    group.add(outerRing);

    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0xd4a45f,
      toneMapped: false,
      transparent: true,
      opacity: 0.5,
    });
    const innerRingGeo = new THREE.TorusGeometry(2.18, 0.0045, 8, 128);
    innerRingGeo.rotateX(Math.PI / 2);
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.position.y = 0.008;
    group.add(innerRing);

    // Gold band around the pedestal edge
    const bandGeo = new THREE.TorusGeometry(2.637, 0.011, 8, 128);
    bandGeo.rotateX(Math.PI / 2);
    const band = new THREE.Mesh(bandGeo, ringMat);
    band.position.y = -0.128;
    group.add(band);

    // Rotating constellation of fine gold tick marks
    const tickCount = 84;
    const tickMat = new THREE.MeshBasicMaterial({
      color: 0xf3d49a,
      transparent: true,
      opacity: 0.58,
      toneMapped: false,
    });
    const ticks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      tickMat,
      tickCount
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tickCount; i++) {
      const angle = (i / tickCount) * Math.PI * 2;
      const major = i % 7 === 0;
      const radius = 2.305;
      dummy.position.set(Math.cos(angle) * radius, 0.011, Math.sin(angle) * radius);
      dummy.rotation.set(0, Math.PI / 2 - angle, 0);
      dummy.scale.set(major ? 0.026 : 0.012, 0.005, major ? 0.13 : 0.058);
      dummy.updateMatrix();
      ticks.setMatrixAt(i, dummy.matrix);
    }
    ticks.instanceMatrix.needsUpdate = true;
    group.add(ticks);

    group.userData = { ticks: ticks };
    return group;
  }

  /* ═════════════════════════════════════════════════════════
     GOLD DUST
     ═════════════════════════════════════════════════════════ */
  function buildDust(count, size, opacity, radiusMin, radiusMax, yMin, yMax) {
    const positions = new Float32Array(count * 3);
    const seeds = [];

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = radiusMin + Math.random() * (radiusMax - radiusMin);
      const y = yMin + Math.random() * (yMax - yMin);
      seeds.push({
        angle: angle,
        radius: radius,
        y: y,
        speed: (0.025 + Math.random() * 0.055) * (Math.random() > 0.5 ? 1 : -1),
        bobSpeed: 0.25 + Math.random() * 0.55,
        bobAmp: 0.1 + Math.random() * 0.26,
        phase: Math.random() * Math.PI * 2,
      });
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      map: glowTex,
      color: 0xffd596,
      size: size,
      sizeAttenuation: true,
      transparent: true,
      opacity: opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;

    function update(time) {
      const posAttr = geo.attributes.position;
      for (let i = 0; i < count; i++) {
        const s = seeds[i];
        const angle = s.angle + time * s.speed;
        posAttr.setXYZ(
          i,
          Math.cos(angle) * s.radius,
          s.y + Math.sin(time * s.bobSpeed + s.phase) * s.bobAmp,
          Math.sin(angle) * s.radius
        );
      }
      posAttr.needsUpdate = true;
    }

    return { points: points, update: update };
  }

  /* ═════════════════════════════════════════════════════════
     ASSEMBLE THE SHOWROOM
     ═════════════════════════════════════════════════════════ */
  const turntable = buildTurntable();
  scene.add(turntable);

  const car = buildCar();
  const baseRotation = -0.64;
  car.rotation.y = baseRotation;
  scene.add(car);

  const dustNear = buildDust(isMobileViewport ? 28 : 44, 0.075, 0.6, 2.3, 4.3, 0.35, 3.1);
  const dustFar = buildDust(isMobileViewport ? 16 : 28, 0.17, 0.24, 3.0, 5.0, 0.5, 3.6);
  const dust = new THREE.Group();
  dust.add(dustNear.points, dustFar.points);
  scene.add(dust);

  /* Refresh canvas lettering once the display fonts arrive */
  if (document.fonts && document.fonts.load) {
    Promise.all([
      document.fonts.load('italic 700 102px "Cormorant Garamond"'),
      document.fonts.load('800 42px "Manrope"'),
    ])
      .then(function () {
        fontRedrawQueue.forEach(function (redraw) {
          redraw();
        });
      })
      .catch(function () {});
  }

  /* ═════════════════════════════════════════════════════════
     CAMERA FRAMING — full-viewport composition
     The headline lives in the top zone of the page; the car is
     sized and nudged down to sit in the space beneath it.
     ═════════════════════════════════════════════════════════ */
  function frameCamera() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (w < 2 || h < 2) return;

    const aspect = w / h;
    const fov = 32;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const turntableWidth = 5.48;
    const elevation = 0.292;
    const lookY = 0.36;

    // The car owns all the space beneath the headline. Measuring the headline
    // lets the same logic adapt to every screen shape.
    const headline = document.querySelector(".headline");
    const headlineBottom = headline ? headline.getBoundingClientRect().bottom : h * 0.24;
    const available = Math.max(h - headlineBottom, h * 0.4);

    // Preferred turntable width (px) and the vertical bias of the car inside
    // that space (0.5 = dead centre, larger = slightly lower).
    let contentW;
    let bias;
    if (aspect < 0.82) {
      // Tall phones and portrait tablets — the turntable bleeds off both edges.
      contentW = w * 1.14;
      bias = 0.56;
    } else if (aspect < 1.25) {
      contentW = Math.min(w * 0.86, 820);
      bias = 0.52;
    } else if (aspect < 1.9) {
      contentW = Math.min(w * 0.66, 1040);
      bias = 0.5;
    } else {
      contentW = Math.min(w * 0.52, 960);
      bias = 0.5;
    }

    function place(cw) {
      const dist = (turntableWidth * w) / (cw * 2 * tanHalf * aspect);
      camera.fov = fov;
      camera.aspect = aspect;
      camera.position.set(0, lookY + dist * elevation, dist);
      lookTarget.set(0, lookY, 0);
      camera.lookAt(lookTarget);
      camera.clearViewOffset();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    }

    // Measure the real silhouette (shark fin / roof at the top, front rim of
    // the turntable at the bottom) in un-shifted screen pixels.
    function measure() {
      const project = function (x, y, z) {
        probe.set(x, y, z).project(camera);
        return (1 - probe.y) * 0.5 * h;
      };
      const top = Math.min(project(0, 1.6, -0.72), project(0, 1.56, 0.2));
      const bottom = project(0, -0.19, 2.74);
      return { top: top, bottom: bottom, height: bottom - top };
    }

    place(contentW);
    let span = measure();

    // Shrink when the composition would crowd the headline or the bottom edge
    // (landscapes, short windows).
    const maxHeight = available * 0.9;
    if (span.height > maxHeight) {
      contentW *= maxHeight / span.height;
      place(contentW);
      span = measure();
    }

    // Slide the view vertically so the car's visual span is balanced in the
    // space beneath the headline.
    const target = headlineBottom + available * bias;
    const centre = (span.top + span.bottom) / 2;
    camera.setViewOffset(w, h, 0, centre - target, w, h);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  function resize() {
    frameCamera();
    needsRender = true;
  }

  if ("ResizeObserver" in window) {
    new ResizeObserver(resize).observe(stage);
  }
  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("orientationchange", function () {
    window.setTimeout(resize, 180);
  });

  // Headline height shifts once the display font arrives — reframe after it does.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(function () {
        resize();
      })
      .catch(function () {});
  }

  /* ═════════════════════════════════════════════════════════
     INTERACTION — drag to orbit with a gentle idle sway
     ═════════════════════════════════════════════════════════ */
  let dragging = false;
  let activePointer = null;
  let lastPointerX = 0;
  let lastDelta = 0;
  let userRotation = 0;
  let userRotationTarget = 0;
  let inertia = 0;

  const ROTATION_LIMIT = 1.32;

  function onPointerDown(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragging = true;
    activePointer = event.pointerId;
    lastPointerX = event.clientX;
    lastDelta = 0;
    inertia = 0;
    stage.classList.add("is-dragging");
    if (canvas.setPointerCapture) {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (err) {}
    }
    needsRender = true;
  }

  function onPointerMove(event) {
    if (!dragging || event.pointerId !== activePointer) return;
    const dx = event.clientX - lastPointerX;
    lastPointerX = event.clientX;
    lastDelta = dx;
    userRotationTarget = clamp(userRotationTarget + dx * 0.0068, -ROTATION_LIMIT, ROTATION_LIMIT);
    needsRender = true;
  }

  function endDrag(event) {
    if (!dragging || (event && event.pointerId !== activePointer)) return;
    dragging = false;
    activePointer = null;
    stage.classList.remove("is-dragging");
    if (Math.abs(lastDelta) > 0.5) {
      inertia = clamp(lastDelta * 0.0052, -0.32, 0.32);
    }
    needsRender = true;
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("lostpointercapture", endDrag);
  canvas.addEventListener("contextmenu", function (e) {
    e.preventDefault();
  });

  /* ═════════════════════════════════════════════════════════
     RENDER LOOP
     ═════════════════════════════════════════════════════════ */
  let needsRender = true;
  let isVisible = true;
  let firstFrameDone = false;
  let elapsed = 0;
  let lastTime = performance.now();

  // Adaptive quality for lower-powered Android devices
  let qualityWindow = 0;
  let slowFrames = 0;
  let framesRendered = 0;

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      function (entries) {
        isVisible = entries[0].isIntersecting;
        if (isVisible) {
          lastTime = performance.now();
          needsRender = true;
        }
      },
      { threshold: 0.02 }
    );
    observer.observe(stage);
  }

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      lastTime = performance.now();
      needsRender = true;
    }
  });

  reducedMotionQuery.addEventListener &&
    reducedMotionQuery.addEventListener("change", function (event) {
      reducedMotion = event.matches;
      needsRender = true;
    });

  canvas.addEventListener("webglcontextlost", function (event) {
    event.preventDefault();
    stage.classList.add("no-webgl");
  });

  function updateScene(dt, time) {
    const sway = reducedMotion
      ? 0
      : Math.sin(time * 0.42) * 0.075 + Math.sin(time * 0.23 + 1.1) * 0.028;

    // Inertia after release
    if (!dragging) {
      if (Math.abs(inertia) > 0.0002) {
        userRotationTarget = clamp(
          userRotationTarget + inertia * dt * 60 * 0.22,
          -ROTATION_LIMIT,
          ROTATION_LIMIT
        );
        inertia *= Math.pow(0.9, dt * 60);
      }
    }

    // Critically-damped follow for silky rotation
    const follow = 1 - Math.exp(-dt * (dragging ? 16 : 7));
    userRotation += (userRotationTarget - userRotation) * follow;

    car.rotation.y = baseRotation + sway + userRotation;

    if (!reducedMotion) {
      turntable.userData.ticks.rotation.y = time * 0.035;
      dustNear.update(time);
      dustFar.update(time * 0.6);

      const pulse = 0.78 + Math.sin(time * 1.8) * 0.09;
      car.userData.headGlowMat.opacity = pulse;
    }
  }

  function render(now) {
    window.requestAnimationFrame(render);

    if (!isVisible || document.hidden) {
      lastTime = now;
      return;
    }

    const rawDt = (now - lastTime) / 1000;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    lastTime = now;

    const rotating = Math.abs(userRotationTarget - userRotation) > 0.0004;
    const settle = dragging || rotating || Math.abs(inertia) > 0.0004;

    if (reducedMotion) {
      if (!needsRender && !settle) return;
      if (settle) updateScene(dt, elapsed);
      renderer.render(scene, camera);
      needsRender = false;
      return;
    }

    elapsed += dt;
    updateScene(dt, elapsed);
    renderer.render(scene, camera);

    // Adaptive resolution: if the device struggles, gently lower DPR
    framesRendered++;
    qualityWindow += dt;
    if (rawDt > 0.036) slowFrames++;
    if (qualityWindow > 2.2) {
      if (slowFrames / framesRendered > 0.55 && pixelRatio > 1.05) {
        pixelRatio = Math.max(1, pixelRatio - 0.3);
        renderer.setPixelRatio(pixelRatio);
        frameCamera();
        needsRender = true;
      }
      qualityWindow = 0;
      slowFrames = 0;
      framesRendered = 0;
    }

    if (!firstFrameDone) {
      firstFrameDone = true;
      stage.classList.add("is-ready");
    }
  }

  // First paint
  frameCamera();
  try {
    renderer.compile(scene, camera);
  } catch (err) {}
  reducedMotion = reducedMotionQuery.matches;

  // If reduced motion is on, show the scene immediately after a single frame.
  if (reducedMotion) {
    updateScene(0.016, 0);
    renderer.render(scene, camera);
    firstFrameDone = true;
    stage.classList.add("is-ready");
    needsRender = false;
  }

  window.requestAnimationFrame(render);
})();
