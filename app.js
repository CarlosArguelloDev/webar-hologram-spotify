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
  TARGET_MIND_SRC: './assets/targets.mind?v=5',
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
const rhythmFxLayer = document.querySelector('#rhythm-fx-layer');

const btnStartAr = document.querySelector('#btn-start-ar');
const btnShowTarget = document.querySelector('#btn-show-target');

const targetModal = document.querySelector('#target-modal');
const targetModalBackdrop = document.querySelector('#target-modal-backdrop');
const btnCloseModal = document.querySelector('#btn-close-modal');

const spotifyDock = document.querySelector('#spotify-dock');
const spotifyMount = document.querySelector('#spotify-embed-mount');

// =============================================================================
// ESTADO DE LA APLICACIÓN
// =============================================================================
let mindarThree = null;
let arAnchor = null;
let heartBundle = null;
let isRunning = false;
let hasDetectedOnce = false;
let isTargetVisible = false;
let appearProgress = 0;

// Estado de Spotify Embed IFrame API
let spotifyIFrameAPI = null;
let spotifyController = null;
let spotifyInitialized = false;
let pendingAutoPlay = false;

// Objetos temporales reutilizados para evitar asignaciones por frame
const _targetPos = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _targetScale = new THREE.Vector3();
const _showcasePos = new THREE.Vector3();
const _showcaseQuat = new THREE.Quaternion(); // identidad: de frente y derecho
const _showcaseScale = new THREE.Vector3();
const _desiredScale = new THREE.Vector3();

// =============================================================================
// SPOTIFY EMBED IFRAME API (INTENTO DE AUTOPLAY AL DETECTAR TARGET)
// =============================================================================
function ensureSpotifyFallback() {
  if (spotifyInitialized || spotifyMount.querySelector('iframe')) return;
  spotifyInitialized = true;
  const iframe = document.createElement('iframe');
  iframe.title = 'Reproductor de Spotify';
  iframe.src = `https://open.spotify.com/embed/track/${CONFIG.SPOTIFY_TRACK_ID}?utm_source=generator&theme=0`;
  iframe.width = '100%';
  iframe.height = '80';
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('allowtransparency', 'true');
  iframe.setAttribute('allowfullscreen', '');
  iframe.setAttribute('allow', 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture');
  iframe.style.borderRadius = '12px';
  iframe.style.background = 'transparent';
  spotifyMount.appendChild(iframe);
}

function initSpotifyController() {
  if (spotifyInitialized || !spotifyIFrameAPI) return;
  spotifyInitialized = true;
  spotifyIFrameAPI.createController(
    spotifyMount,
    {
      uri: `spotify:track:${CONFIG.SPOTIFY_TRACK_ID}`,
      width: '100%',
      height: 80,
      theme: 'dark',
    },
    (controller) => {
      spotifyController = controller;
      if (pendingAutoPlay) {
        pendingAutoPlay = false;
        try {
          spotifyController.play();
        } catch (err) {
          console.warn('[Corazón AR] Autoplay bloqueado por el navegador:', err);
        }
      }
    }
  );
}

window.onSpotifyIframeApiReady = (IFrameAPI) => {
  spotifyIFrameAPI = IFrameAPI;
  if (isRunning || pendingAutoPlay) {
    initSpotifyController();
  }
};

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

function activateExperienceUI() {
  spotifyDock.classList.add('is-visible');
  rhythmFxLayer.classList.remove('hidden');
  // Pequeño frame para que la transición de opacidad se ejecute suavemente
  requestAnimationFrame(() => {
    rhythmFxLayer.classList.add('is-active');
  });

  // Intentar reproducir automáticamente usando la API oficial de Spotify
  if (spotifyController) {
    try {
      spotifyController.play();
    } catch (err) {
      console.warn('[Corazón AR] Autoplay bloqueado por el navegador:', err);
    }
  } else {
    pendingAutoPlay = true;
    initSpotifyController();
    setTimeout(ensureSpotifyFallback, 2500);
  }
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
// CORAZÓN ROJO SÓLIDO 3D CON EFECTOS LUMINOSOS (THREE.JS)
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

  // Grupo flotante con giro continuo 360°
  const floatingGroup = new THREE.Group();
  floatingGroup.position.set(0, 0, 0.25);

  const heartPivot = new THREE.Group();
  const heartGeo = createHeartGeometry();

  // 1. Corazón rojo sólido brillante (MeshPhysicalMaterial con clearcoat)
  const heartMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xd90429,
    emissive: 0x5c0018,
    emissiveIntensity: 0.48,
    roughness: 0.14,
    metalness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const heartMesh = new THREE.Mesh(heartGeo, heartMaterial);
  heartMesh.scale.setScalar(0.5);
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
      float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.2);
      float pulse = 0.72 + 0.28 * sin(uTime * 6.0);
      float alpha = clamp(fresnel * 0.82 * pulse, 0.0, 0.92);
      gl_FragColor = vec4(uColor * (1.3 + fresnel), alpha);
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
  auraMesh.scale.setScalar(0.5 * 1.075);
  heartPivot.add(auraMesh);

  floatingGroup.add(heartPivot);

  // 3. Dos anillos orbitales inclinados (rosa carmesí + dorado cálido)
  const ringInnerGeo = new THREE.TorusGeometry(0.42, 0.006, 10, 72);
  const ringInnerMat = new THREE.MeshBasicMaterial({
    color: 0xff4d79,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringInner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
  ringInner.rotation.x = Math.PI / 2.75;
  floatingGroup.add(ringInner);

  const ringOuterGeo = new THREE.TorusGeometry(0.5, 0.005, 10, 72);
  const ringOuterMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringOuter = new THREE.Mesh(ringOuterGeo, ringOuterMat);
  ringOuter.rotation.x = -Math.PI / 3.1;
  ringOuter.rotation.y = Math.PI / 6;
  floatingGroup.add(ringOuter);

  root.add(floatingGroup);

  // 4. Anillos luminosos de base
  const baseRingGeo = new THREE.RingGeometry(0.36, 0.382, 64);
  const baseRingMat = new THREE.MeshBasicMaterial({
    color: 0xff2a5f,
    transparent: true,
    opacity: 0.6,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const baseRing = new THREE.Mesh(baseRingGeo, baseRingMat);
  baseRing.position.z = -0.14;
  root.add(baseRing);

  const baseRingInnerGeo = new THREE.RingGeometry(0.24, 0.252, 64);
  const baseRingInnerMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const baseRingInner = new THREE.Mesh(baseRingInnerGeo, baseRingInnerMat);
  baseRingInner.position.z = -0.12;
  root.add(baseRingInner);

  // 5. Partículas brillantes en espiral ascendente (carmesí, rosa, dorado y blanco)
  const particleCount = 80;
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
    const radius = 0.16 + Math.random() * 0.4;
    const y = -0.35 + Math.random() * 0.9;
    const speed = 0.14 + Math.random() * 0.22;
    const swirl = (Math.random() > 0.5 ? 1 : -1) * (0.4 + Math.random() * 0.65);

    particlePositions[i * 3] = Math.cos(angle) * radius;
    particlePositions[i * 3 + 1] = y;
    particlePositions[i * 3 + 2] = Math.sin(angle) * radius;

    const c = palette[i % palette.length];
    particleColors[i * 3] = c.r;
    particleColors[i * 3 + 1] = c.g;
    particleColors[i * 3 + 2] = c.b;

    particleData.push({ angle, radius, speed, swirl, y });
  }

  const particlesGeo = new THREE.BufferGeometry();
  particlesGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  particlesGeo.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));

  const particlesMat = new THREE.PointsMaterial({
    size: 0.025,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const particles = new THREE.Points(particlesGeo, particlesMat);
  floatingGroup.add(particles);

  // Oculto hasta la primera detección del target
  root.visible = false;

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
    particles,
    particleData,
  };
}

function updateHeart(bundle, anchor, camera, elapsed, delta) {
  if (!hasDetectedOnce) return;

  bundle.auraUniforms.uTime.value = elapsed;

  // Entrada suave al aparecer por primera vez
  appearProgress = Math.min(1, appearProgress + delta * 2.4);
  const easeOut = 1 - Math.pow(1 - appearProgress, 3);

  const poseLerp = Math.min(1, delta * 6.5);

  if (isTargetVisible && anchor) {
    // Seguir suavemente la pose del target mientras esté en cámara
    anchor.group.matrix.decompose(_targetPos, _targetQuat, _targetScale);
    _desiredScale.copy(_targetScale).multiplyScalar(easeOut);
    bundle.root.position.lerp(_targetPos, poseLerp);
    bundle.root.quaternion.slerp(_targetQuat, poseLerp);
    bundle.root.scale.lerp(_desiredScale, poseLerp);
  } else {
    // Modo persistente: el corazón rojo 3D permanece flotando centrado frente a la cámara
    const dist = Math.max(camera.near * 10, 1200);
    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const visibleHeight = 2 * Math.tan(vFovRad / 2) * dist;
    const visibleWidth = visibleHeight * camera.aspect;
    const showcaseScale = Math.min(visibleWidth, visibleHeight) * 0.62 * easeOut;

    _showcasePos.set(0, visibleHeight * 0.05, -dist);
    _showcaseScale.setScalar(showcaseScale);

    bundle.root.position.lerp(_showcasePos, poseLerp);
    bundle.root.quaternion.slerp(_showcaseQuat, poseLerp);
    bundle.root.scale.lerp(_showcaseScale, poseLerp);
  }

  // Latido doble al ritmo (~115 BPM)
  const beatCycle = (elapsed * 1.92) % 1.0;
  const lub = Math.exp(-Math.pow((beatCycle - 0.14) / 0.055, 2));
  const dub = 0.6 * Math.exp(-Math.pow((beatCycle - 0.32) / 0.05, 2));
  const heartbeat = 1.0 + 0.07 * (lub + dub);

  bundle.heartMesh.scale.setScalar(0.5 * heartbeat);
  bundle.auraMesh.scale.setScalar(0.5 * 1.075 * (heartbeat + 0.025 * (lub + dub)));

  // Levitación suave y giro continuo 360° en el eje vertical
  bundle.floatingGroup.position.y = Math.sin(elapsed * 2.1) * 0.04;
  bundle.floatingGroup.position.z = isTargetVisible ? 0.25 : 0;
  bundle.heartPivot.rotation.y = elapsed * 1.2;
  bundle.heartPivot.rotation.z = Math.sin(elapsed * 0.95) * 0.05;

  // Anillos orbitales en contrarrotación
  bundle.ringInner.rotation.z = elapsed * 0.78;
  bundle.ringOuter.rotation.z = -elapsed * 0.56;

  // Anillos base sutiles (más visibles cuando está anclado al target)
  const baseOpacityFactor = isTargetVisible ? 1.0 : 0.35;
  bundle.baseRing.scale.setScalar(1.0 + 0.05 * (lub + dub));
  bundle.baseRing.rotation.z = elapsed * 0.3;
  bundle.baseRing.material.opacity = (0.48 + 0.22 * (lub + dub)) * baseOpacityFactor;
  bundle.baseRingInner.rotation.z = -elapsed * 0.45;
  bundle.baseRingInner.material.opacity = 0.36 * baseOpacityFactor;

  // Partículas brillantes en espiral ascendente alrededor del corazón
  const posAttr = bundle.particles.geometry.getAttribute('position');
  for (let i = 0; i < bundle.particleData.length; i++) {
    const p = bundle.particleData[i];
    p.y += p.speed * delta;
    p.angle += p.swirl * delta;
    if (p.y > 0.55) {
      p.y = -0.4;
    }
    const radialBreath = p.radius * (0.9 + 0.14 * Math.sin(elapsed * 2.0 + i));
    posAttr.setXYZ(i, Math.cos(p.angle) * radialBreath, p.y, Math.sin(p.angle) * radialBreath);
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

  // Iluminación de estudio para reflejos nítidos en el corazón rojo sólido
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.95);
  scene.add(ambientLight);

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.35);
  keyLight.position.set(1.5, 2.2, 2.6);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xffb3c6, 1.3);
  rimLight.position.set(-1.8, -0.5, 1.5);
  scene.add(rimLight);

  const glowPointLight = new THREE.PointLight(0xff1e56, 3.0, 5000);
  glowPointLight.position.set(0, 0.2, 0.8);
  scene.add(glowPointLight);

  // Ancla para detectar el target, pero el corazón vive en `scene` para poder quedarse fijo en pantalla
  arAnchor = mindarThree.addAnchor(0);
  heartBundle = createHeartGroup();
  scene.add(heartBundle.root);

  arAnchor.onTargetFound = () => {
    if (!hasDetectedOnce) {
      hasDetectedOnce = true;
      appearProgress = 0;

      // Posicionar inicialmente sobre el target antes de iniciar la transición suave
      arAnchor.group.matrix.decompose(_targetPos, _targetQuat, _targetScale);
      heartBundle.root.position.copy(_targetPos);
      heartBundle.root.quaternion.copy(_targetQuat);
      heartBundle.root.scale.copy(_targetScale).multiplyScalar(0.05);
      heartBundle.root.visible = true;

      activateExperienceUI();
    }
    isTargetVisible = true;
  };

  arAnchor.onTargetLost = () => {
    // El corazón, los efectos 99,999999 y el reproductor de Spotify PERMANECEN activos
    isTargetVisible = false;
  };
}

async function startAR() {
  if (isRunning) return;
  clearError();
  requestAppFullscreen();
  setLoading(true, 'Activando cámara AR...');
  initSpotifyController();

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
        updateHeart(heartBundle, arAnchor, camera, elapsed, delta);
      }
      renderer.render(scene, camera);
    });

    isRunning = true;
    landingScreen.classList.add('is-hidden');
    arHud.classList.remove('hidden');
  } catch (err) {
    console.error('[Corazón AR] Error al iniciar:', err);
    showError(translateArError(err));
  } finally {
    setLoading(false);
  }
}

// =============================================================================
// EVENTOS DE INTERFAZ Y PANTALLA COMPLETA
// =============================================================================
btnStartAr.addEventListener('click', startAR);

window.addEventListener('resize', syncViewportSize);
window.addEventListener('fullscreenchange', () => setTimeout(syncViewportSize, 120));
window.addEventListener('orientationchange', () => setTimeout(syncViewportSize, 200));
window.visualViewport?.addEventListener('resize', syncViewportSize);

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
