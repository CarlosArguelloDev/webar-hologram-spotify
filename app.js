import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';

// =============================================================================
// CONFIGURACIÓN PRINCIPAL
// =============================================================================
const CONFIG = {
  // Canción seleccionada de Spotify:
  // https://open.spotify.com/intl-es/track/1YsHWGRvwLhJZ3wJgx9JrB
  SPOTIFY_TRACK_ID: '1YsHWGRvwLhJZ3wJgx9JrB',

  // Archivo compilado del corazón objetivo incluido localmente (sin errores de CORS)
  TARGET_MIND_SRC: './assets/targets.mind?v=3',
};

// =============================================================================
// REFERENCIAS AL DOM
// =============================================================================
const arContainer = document.querySelector('#ar-container');
const landingScreen = document.querySelector('#landing-screen');
const errorBanner = document.querySelector('#error-banner');
const loadingOverlay = document.querySelector('#loading-overlay');
const loadingText = document.querySelector('#loading-text');

const arHud = document.querySelector('#ar-hud');
const statusPill = document.querySelector('#status-pill');
const statusText = document.querySelector('#status-text');
const scanReticle = document.querySelector('#scan-reticle');

const btnStartAr = document.querySelector('#btn-start-ar');
const btnStopAr = document.querySelector('#btn-stop-ar');
const btnShowTarget = document.querySelector('#btn-show-target');

const targetModal = document.querySelector('#target-modal');
const targetModalBackdrop = document.querySelector('#target-modal-backdrop');
const btnCloseModal = document.querySelector('#btn-close-modal');

const spotifyDock = document.querySelector('#spotify-dock');
const spotifyCard = spotifyDock.querySelector('.spotify-card');
const spotifyIframe = document.querySelector('#spotify-iframe');
const btnToggleSpotify = document.querySelector('#btn-toggle-spotify');
const toggleSpotifyLabel = document.querySelector('#toggle-spotify-label');

// =============================================================================
// ESTADO DE LA APLICACIÓN
// =============================================================================
let mindarThree = null;
let heartBundle = null;
let isRunning = false;
let isTargetVisible = false;
let currentScale = 0.001;
let spotifyLoaded = false;
let spotifyCollapsed = false;

// =============================================================================
// UTILIDADES DE UI Y PANTALLA COMPLETA
// =============================================================================
function showError(message) {
  errorBanner.textContent = message;
  errorBanner.classList.remove('hidden');
}

function clearError() {
  errorBanner.textContent = '';
  errorBanner.classList.add('hidden');
}

function setLoading(visible, message = 'Activando cámara AR...') {
  loadingText.textContent = message;
  if (visible) {
    loadingOverlay.classList.remove('hidden');
    loadingOverlay.classList.add('flex');
  } else {
    loadingOverlay.classList.add('hidden');
    loadingOverlay.classList.remove('flex');
  }
}

function setTargetStatus(detected) {
  if (detected) {
    statusPill.classList.add('is-detected');
    statusText.textContent = 'Objetivo detectado';
    scanReticle.classList.add('is-hidden');
  } else {
    statusPill.classList.remove('is-detected');
    statusText.textContent = 'Buscando objetivo...';
    scanReticle.classList.remove('is-hidden');
  }
}

function showSpotifyDock() {
  // Cargar el embed de Spotify una sola vez para no interrumpir la reproducción
  if (!spotifyLoaded) {
    const embedUrl = `https://open.spotify.com/embed/track/${CONFIG.SPOTIFY_TRACK_ID}?utm_source=generator&theme=0`;
    spotifyIframe.src = embedUrl;
    spotifyLoaded = true;
  }
  spotifyDock.classList.add('is-visible');
}

function enforceMobileVideoAttributes() {
  const applyAttrs = (video) => {
    if (!video) return;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('autoplay', '');
    video.setAttribute('muted', '');
    video.playsInline = true;
    video.muted = true;
    video.autoplay = true;
  };

  if (mindarThree?.video) {
    applyAttrs(mindarThree.video);
  }
  arContainer.querySelectorAll('video').forEach(applyAttrs);
}

function syncViewportSize() {
  if (!mindarThree || !isRunning) return;
  try {
    mindarThree.resize?.();
  } catch (err) {
    console.warn('[Corazón AR] No se pudo redimensionar MindAR:', err);
  }
}

function requestAppFullscreen() {
  const docEl = document.documentElement;
  if (docEl.requestFullscreen && !document.fullscreenElement) {
    docEl.requestFullscreen().catch(() => {
      // Ignorado silenciosamente en navegadores que no permiten Fullscreen API (p. ej. iOS Safari)
    });
  }
}

function exitAppFullscreen() {
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
}

function translateArError(error) {
  const name = error?.name || '';
  const msg = String(error?.message || '').toLowerCase();

  if (!window.isSecureContext) {
    return 'La cámara requiere una conexión segura (HTTPS). Abre esta página mediante su enlace HTTPS.';
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return 'Tu navegador no soporta acceso a la cámara. Prueba con Safari en iOS o Chrome en Android.';
  }
  if (name === 'NotAllowedError' || msg.includes('permission')) {
    return 'Permiso de cámara denegado. Habilita el acceso a la cámara en los ajustes de tu navegador y recarga la página.';
  }
  if (name === 'NotFoundError' || msg.includes('not found')) {
    return 'No se encontró una cámara disponible en este dispositivo.';
  }
  if (name === 'NotReadableError') {
    return 'La cámara está siendo usada por otra aplicación. Ciérrala e inténtalo de nuevo.';
  }
  return 'No se pudo iniciar la experiencia AR. Verifica los permisos de cámara y tu conexión.';
}

// =============================================================================
// UTILIDAD PARA SPRITES LUMINOSOS ("99,999999" Y SÍMBOLOS)
// =============================================================================
function createGlowTextSprite(text, {
  font = '700 84px "JetBrains Mono", monospace',
  color = '#fff0f5',
  glowColor = '#ff2a5f',
  glowBlur = 24,
  scaleHeight = 0.11,
  opacity = 0.92,
} = {}) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  ctx.font = font;
  const metrics = ctx.measureText(text);
  const padX = 56;
  const padY = 48;
  const fontSizeMatch = font.match(/(\d+)px/);
  const fontPx = fontSizeMatch ? Number(fontSizeMatch[1]) : 80;

  canvas.width = Math.max(128, Math.ceil(metrics.width + padX * 2));
  canvas.height = Math.max(128, Math.ceil(fontPx + padY * 2));

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Doble halo neón para máxima legibilidad sobre la cámara
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = glowBlur * 1.4;
  ctx.fillStyle = glowColor;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  ctx.shadowBlur = glowBlur * 0.7;
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const sprite = new THREE.Sprite(material);
  const aspect = canvas.width / canvas.height;
  sprite.scale.set(scaleHeight * aspect, scaleHeight, 1);
  return sprite;
}

// =============================================================================
// CORAZÓN ROJO SÓLIDO 3D + EFECTOS "99,999999" (THREE.JS)
// =============================================================================
function createHeartGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.28);
  shape.bezierCurveTo(0, 0.5, -0.32, 0.65, -0.5, 0.42);
  shape.bezierCurveTo(-0.7, 0.16, -0.45, -0.22, 0, -0.56);
  shape.bezierCurveTo(0.45, -0.22, 0.7, 0.16, 0.5, 0.42);
  shape.bezierCurveTo(0.32, 0.65, 0, 0.5, 0, 0.28);

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelSegments: 10,
    steps: 2,
    bevelSize: 0.055,
    bevelThickness: 0.065,
    curveSegments: 32,
  });

  geometry.center();
  geometry.computeVertexNormals();
  return geometry;
}

function createHeartGroup() {
  const root = new THREE.Group();

  // Grupo flotante sobre la imagen objetivo
  const floatingGroup = new THREE.Group();
  floatingGroup.position.set(0, 0, 0.36);

  // Pivote que gira continuamente 360° en el eje vertical
  const heartPivot = new THREE.Group();
  const heartGeo = createHeartGeometry();

  // 1. Corazón rojo sólido brillante (MeshPhysicalMaterial con clearcoat)
  const heartMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xd90429,
    emissive: 0x5c0018,
    emissiveIntensity: 0.45,
    roughness: 0.15,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
  });

  const heartMesh = new THREE.Mesh(heartGeo, heartMaterial);
  heartMesh.scale.setScalar(0.42);
  heartPivot.add(heartMesh);

  // 2. Aura luminosa Fresnel carmesí alrededor del corazón
  const auraUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(0xff2a5f) },
  };

  const auraVertexShader = /* glsl */ `
    varying vec3 vNormal;
    varying vec3 vViewDir;

    void main() {
      vNormal = normalize(normalMatrix * normal);
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vViewDir = normalize(-mvPos.xyz);
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  const auraFragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uColor;
    varying vec3 vNormal;
    varying vec3 vViewDir;

    void main() {
      float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.3);
      float pulse = 0.72 + 0.28 * sin(uTime * 3.8);
      float alpha = clamp(fresnel * 0.78 * pulse, 0.0, 0.9);
      gl_FragColor = vec4(uColor * (1.25 + fresnel), alpha);
    }
  `;

  const auraMaterial = new THREE.ShaderMaterial({
    uniforms: auraUniforms,
    vertexShader: auraVertexShader,
    fragmentShader: auraFragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });

  const auraMesh = new THREE.Mesh(heartGeo, auraMaterial);
  auraMesh.scale.setScalar(0.42 * 1.07);
  heartPivot.add(auraMesh);

  floatingGroup.add(heartPivot);

  // 3. Dos anillos orbitales inclinados (rosa carmesí + dorado cálido)
  const ringInnerGeo = new THREE.TorusGeometry(0.38, 0.0055, 10, 72);
  const ringInnerMat = new THREE.MeshBasicMaterial({
    color: 0xff4d79,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringInner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
  ringInner.rotation.x = Math.PI / 2.8;
  floatingGroup.add(ringInner);

  const ringOuterGeo = new THREE.TorusGeometry(0.45, 0.0045, 10, 72);
  const ringOuterMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringOuter = new THREE.Mesh(ringOuterGeo, ringOuterMat);
  ringOuter.rotation.x = -Math.PI / 3.2;
  ringOuter.rotation.y = Math.PI / 6;
  floatingGroup.add(ringOuter);

  root.add(floatingGroup);

  // 4. Nube orbital de sprites "99,999999" y símbolos flotantes
  const floatingSprites = [];
  const spriteSpecs = [
    { text: '99,999999', radius: 0.44, z: 0.54, speed: 0.55, phase: 0.0, size: 0.095, color: '#fff0f5', glow: '#ff2a5f', font: '700 84px "JetBrains Mono", monospace' },
    { text: '99,999999', radius: 0.48, z: 0.28, speed: 0.48, phase: Math.PI, size: 0.085, color: '#ffe4ec', glow: '#ff1e56', font: '700 80px "JetBrains Mono", monospace' },
    { text: '99,999999', radius: 0.40, z: 0.40, speed: -0.42, phase: Math.PI * 0.55, size: 0.075, color: '#fff6da', glow: '#ff6b8b', font: '700 76px "JetBrains Mono", monospace' },
    { text: '99,99%', radius: 0.37, z: 0.58, speed: -0.62, phase: Math.PI * 1.45, size: 0.075, color: '#ffd6e0', glow: '#ff2a5f', font: '700 78px "JetBrains Mono", monospace' },
    { text: '♥', radius: 0.36, z: 0.34, speed: 0.78, phase: 0.9, size: 0.085, color: '#ff8fa3', glow: '#ff0a54', font: '700 92px "Space Grotesk", sans-serif' },
    { text: '♥', radius: 0.52, z: 0.48, speed: -0.58, phase: 2.6, size: 0.07, color: '#ffccd5', glow: '#ff2a5f', font: '700 92px "Space Grotesk", sans-serif' },
    { text: '∞', radius: 0.46, z: 0.22, speed: 0.64, phase: 4.1, size: 0.09, color: '#fff0f5', glow: '#ffd166', font: '700 96px "Space Grotesk", sans-serif' },
    { text: '✦', radius: 0.39, z: 0.62, speed: 0.92, phase: 1.7, size: 0.075, color: '#fff3b0', glow: '#ffd166', font: '700 96px sans-serif' },
    { text: '✧', radius: 0.50, z: 0.36, speed: -0.82, phase: 3.3, size: 0.072, color: '#ffe5ec', glow: '#ff4d79', font: '700 96px sans-serif' },
    { text: '♡', radius: 0.42, z: 0.24, speed: -0.68, phase: 5.1, size: 0.08, color: '#ffd6e0', glow: '#ff2a5f', font: '700 92px "Space Grotesk", sans-serif' },
    { text: '✦', radius: 0.34, z: 0.26, speed: 1.05, phase: 5.8, size: 0.06, color: '#fff8d6', glow: '#ffb703', font: '700 96px sans-serif' },
  ];

  for (const spec of spriteSpecs) {
    const sprite = createGlowTextSprite(spec.text, {
      font: spec.font,
      color: spec.color,
      glowColor: spec.glow,
      scaleHeight: spec.size,
      opacity: 0.92,
    });
    root.add(sprite);
    floatingSprites.push({ sprite, ...spec });
  }

  // 5. Anillo luminoso base sobre la imagen objetivo
  const baseRingGeo = new THREE.RingGeometry(0.35, 0.375, 64);
  const baseRingMat = new THREE.MeshBasicMaterial({
    color: 0xff2a5f,
    transparent: true,
    opacity: 0.68,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const baseRing = new THREE.Mesh(baseRingGeo, baseRingMat);
  baseRing.position.z = 0.015;
  root.add(baseRing);

  const baseRingInnerGeo = new THREE.RingGeometry(0.24, 0.252, 64);
  const baseRingInnerMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const baseRingInner = new THREE.Mesh(baseRingInnerGeo, baseRingInnerMat);
  baseRingInner.position.z = 0.022;
  root.add(baseRingInner);

  // 6. Partículas brillantes en espiral ascendente (carmesí, rosa y dorado)
  const particleCount = 72;
  const particlePositions = new Float32Array(particleCount * 3);
  const particleColors = new Float32Array(particleCount * 3);
  const particleData = [];

  const palette = [
    new THREE.Color(0xff2a5f),
    new THREE.Color(0xff758f),
    new THREE.Color(0xffd166),
    new THREE.Color(0xfff0f5),
  ];

  for (let i = 0; i < particleCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 0.14 + Math.random() * 0.38;
    const z = Math.random() * 0.72;
    const speed = 0.11 + Math.random() * 0.18;
    const swirl = (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.55);

    particlePositions[i * 3] = Math.cos(angle) * radius;
    particlePositions[i * 3 + 1] = Math.sin(angle) * radius;
    particlePositions[i * 3 + 2] = z;

    const c = palette[i % palette.length];
    particleColors[i * 3] = c.r;
    particleColors[i * 3 + 1] = c.g;
    particleColors[i * 3 + 2] = c.b;

    particleData.push({ angle, radius, speed, swirl, z });
  }

  const particlesGeo = new THREE.BufferGeometry();
  particlesGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  particlesGeo.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));

  const particlesMat = new THREE.PointsMaterial({
    size: 0.022,
    vertexColors: true,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const particles = new THREE.Points(particlesGeo, particlesMat);
  root.add(particles);

  // Comenzar oculto por escala para animación suave al detectar el objetivo
  root.scale.setScalar(0.001);

  return {
    root,
    floatingGroup,
    heartPivot,
    heartMesh,
    auraMesh,
    auraUniforms,
    ringInner,
    ringOuter,
    baseRing,
    baseRingInner,
    floatingSprites,
    particles,
    particleData,
  };
}

function updateHeart(bundle, elapsed, delta) {
  bundle.auraUniforms.uTime.value = elapsed;

  // Animación suave de aparición / desaparición
  const targetScale = isTargetVisible ? 1.0 : 0.001;
  const lerpFactor = Math.min(1, delta * 7.2);
  currentScale = THREE.MathUtils.lerp(currentScale, targetScale, lerpFactor);
  bundle.root.scale.setScalar(currentScale);

  // Latido doble realista (lub-dub)
  const beatCycle = (elapsed * 1.15) % 1.0;
  const lub = Math.exp(-Math.pow((beatCycle - 0.14) / 0.055, 2));
  const dub = 0.65 * Math.exp(-Math.pow((beatCycle - 0.30) / 0.05, 2));
  const heartbeat = 1.0 + 0.065 * (lub + dub);

  bundle.heartMesh.scale.setScalar(0.42 * heartbeat);
  bundle.auraMesh.scale.setScalar(0.42 * 1.07 * (heartbeat + 0.02 * (lub + dub)));

  // Levitación suave y giro continuo 360° del corazón rojo sólido
  bundle.floatingGroup.position.z = 0.36 + Math.sin(elapsed * 2.0) * 0.032;
  bundle.heartPivot.rotation.y = elapsed * 1.15;
  bundle.heartPivot.rotation.z = Math.sin(elapsed * 0.9) * 0.06;

  // Anillos orbitales en contrarrotación
  bundle.ringInner.rotation.z = elapsed * 0.72;
  bundle.ringOuter.rotation.z = -elapsed * 0.54;

  // Pulso del anillo base
  const basePulse = 1.0 + 0.045 * Math.sin(elapsed * 3.0);
  bundle.baseRing.scale.setScalar(basePulse);
  bundle.baseRing.rotation.z = elapsed * 0.28;
  bundle.baseRingInner.rotation.z = -elapsed * 0.45;
  bundle.baseRing.material.opacity = 0.5 + 0.24 * (lub + dub);

  // Órbita, levitación y brillo de los sprites "99,999999" y símbolos
  for (const item of bundle.floatingSprites) {
    const theta = item.phase + elapsed * item.speed;
    item.sprite.position.set(
      Math.cos(theta) * item.radius,
      Math.sin(theta) * item.radius,
      item.z + Math.sin(elapsed * 2.3 + item.phase) * 0.035
    );
    item.sprite.material.opacity = 0.68 + 0.3 * Math.sin(elapsed * 3.1 + item.phase);
  }

  // Partículas brillantes en espiral ascendente
  const posAttr = bundle.particles.geometry.getAttribute('position');
  for (let i = 0; i < bundle.particleData.length; i++) {
    const p = bundle.particleData[i];
    p.z += p.speed * delta;
    p.angle += p.swirl * delta;
    if (p.z > 0.74) {
      p.z = 0.02;
    }
    const radialBreath = p.radius * (0.92 + 0.14 * Math.sin(elapsed * 1.8 + i));
    posAttr.setXYZ(i, Math.cos(p.angle) * radialBreath, Math.sin(p.angle) * radialBreath, p.z);
  }
  posAttr.needsUpdate = true;
}

// =============================================================================
// INICIALIZACIÓN Y CONTROL DE MINDAR
// =============================================================================
function setupMindAR() {
  mindarThree = new MindARThree({
    container: arContainer,
    imageTargetSrc: CONFIG.TARGET_MIND_SRC,
    uiLoading: 'no',
    uiScanning: 'no',
    uiError: 'no',
    filterMinCF: 0.001,
    filterBeta: 0.01,
    warmupTolerance: 2,
    missTolerance: 8,
  });

  const { scene } = mindarThree;

  // Iluminación de estudio para que el corazón rojo sólido brille con reflejos nítidos
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
  scene.add(ambientLight);

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
  keyLight.position.set(1.5, 2.0, 2.5);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xffb3c6, 1.2);
  rimLight.position.set(-1.8, -0.6, 1.5);
  scene.add(rimLight);

  const glowPointLight = new THREE.PointLight(0xff1e56, 3.0, 5);
  glowPointLight.position.set(0, 0.2, 0.7);
  scene.add(glowPointLight);

  // Crear ancla para el corazón objetivo (índice 0)
  const anchor = mindarThree.addAnchor(0);
  heartBundle = createHeartGroup();
  anchor.group.add(heartBundle.root);

  anchor.onTargetFound = () => {
    isTargetVisible = true;
    currentScale = 0.01;
    setTargetStatus(true);
    showSpotifyDock();
  };

  anchor.onTargetLost = () => {
    isTargetVisible = false;
    setTargetStatus(false);
    // El reproductor de Spotify permanece visible y transparente para no cortar la música
  };
}

async function startAR() {
  if (isRunning) return;
  clearError();
  requestAppFullscreen();
  setLoading(true, 'Activando cámara AR...');

  try {
    if (!window.isSecureContext) {
      throw new Error('Insecure context: HTTPS required');
    }

    if (!mindarThree) {
      setupMindAR();
    }

    await mindarThree.start();
    enforceMobileVideoAttributes();
    syncViewportSize();

    const { renderer, scene, camera } = mindarThree;
    const clock = new THREE.Clock();

    renderer.setAnimationLoop(() => {
      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;
      if (heartBundle) {
        updateHeart(heartBundle, elapsed, delta);
      }
      renderer.render(scene, camera);
    });

    isRunning = true;
    isTargetVisible = false;
    setTargetStatus(false);
    landingScreen.classList.add('is-hidden');
    arHud.classList.remove('hidden');
  } catch (err) {
    console.error('[Corazón AR] Error al iniciar:', err);
    showError(translateArError(err));
  } finally {
    setLoading(false);
  }
}

function stopAR() {
  if (!isRunning || !mindarThree) return;

  try {
    mindarThree.stop();
    mindarThree.renderer.setAnimationLoop(null);
  } catch (err) {
    console.warn('[Corazón AR] Aviso al detener cámara:', err);
  }

  exitAppFullscreen();
  isRunning = false;
  isTargetVisible = false;
  setTargetStatus(false);
  arHud.classList.add('hidden');
  landingScreen.classList.remove('is-hidden');
}

// =============================================================================
// EVENTOS DE INTERFAZ Y PANTALLA
// =============================================================================
btnStartAr.addEventListener('click', startAR);
btnStopAr.addEventListener('click', stopAR);

window.addEventListener('resize', syncViewportSize);
window.addEventListener('orientationchange', () => {
  setTimeout(syncViewportSize, 180);
});

// Modal de imagen de prueba
function openTargetModal() {
  targetModal.classList.add('is-open');
}

function closeTargetModal() {
  targetModal.classList.remove('is-open');
}

btnShowTarget.addEventListener('click', openTargetModal);
btnCloseModal.addEventListener('click', closeTargetModal);
targetModalBackdrop.addEventListener('click', closeTargetModal);

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && targetModal.classList.contains('is-open')) {
    closeTargetModal();
  }
});

// Colapsar / expandir reproductor Spotify sin desmontar el iframe
btnToggleSpotify.addEventListener('click', () => {
  spotifyCollapsed = !spotifyCollapsed;
  spotifyCard.classList.toggle('is-collapsed', spotifyCollapsed);
  btnToggleSpotify.setAttribute('aria-expanded', String(!spotifyCollapsed));
  toggleSpotifyLabel.textContent = spotifyCollapsed ? 'Mostrar' : 'Ocultar';
});
