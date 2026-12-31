import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';

// =============================================================================
// CONFIGURACIÓN PRINCIPAL
// =============================================================================
const CONFIG = {
  // Cambia este ID por cualquier trackId público de Spotify.
  // Ejemplo: https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXpx3b -> '0VjIjW4GlUZAMYd2vXpx3b'
  SPOTIFY_TRACK_ID: '0VjIjW4GlUZAMYd2vXpx3b',

  // Archivo compilado de imagen objetivo incluido localmente (sin errores de CORS)
  TARGET_MIND_SRC: './assets/targets.mind',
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
let hologramBundle = null;
let isRunning = false;
let isTargetVisible = false;
let currentScale = 0.001;
let spotifyLoaded = false;
let spotifyCollapsed = false;

// =============================================================================
// UTILIDADES DE UI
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
// HOLOGRAMA 3D CON SHADER PERSONALIZADO (THREE.JS)
// =============================================================================
function createHologramGroup() {
  const root = new THREE.Group();

  // Shader semitransparente cian neón con líneas de escaneo y efecto Fresnel
  const hologramUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(0x00f0ff) },
    uOpacity: { value: 0.9 },
  };

  const vertexShader = /* glsl */ `
    varying vec3 vNormal;
    varying vec3 vViewPosition;
    varying vec3 vLocalPos;

    void main() {
      vLocalPos = position;
      vNormal = normalize(normalMatrix * normal);
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      vViewPosition = -mvPosition.xyz;
      gl_Position = projectionMatrix * mvPosition;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uColor;
    uniform float uOpacity;

    varying vec3 vNormal;
    varying vec3 vViewPosition;
    varying vec3 vLocalPos;

    void main() {
      vec3 normal = normalize(vNormal);
      vec3 viewDir = normalize(vViewPosition);

      // Resplandor en bordes (Fresnel)
      float fresnel = pow(1.0 - abs(dot(normal, viewDir)), 2.2);

      // Líneas de escaneo en movimiento
      float scanWave = sin(vLocalPos.y * 52.0 - uTime * 5.0) * 0.5 + 0.5;
      float scanlines = smoothstep(0.35, 0.95, scanWave);

      // Pulso luminoso ascendente
      float beam = smoothstep(0.88, 1.0, sin(vLocalPos.y * 10.0 - uTime * 2.6));

      // Parpadeo sutil estilo holograma
      float shimmer = 0.88 + 0.12 * sin(uTime * 14.0 + vLocalPos.z * 8.0);

      float intensity = (0.28 + fresnel * 0.95 + scanlines * 0.35 + beam * 0.55) * shimmer;
      vec3 finalColor = uColor * intensity;
      float alpha = clamp((0.18 + fresnel * 0.65 + scanlines * 0.22 + beam * 0.3) * uOpacity, 0.0, 0.95);

      gl_FragColor = vec4(finalColor, alpha);
    }
  `;

  // 1. Núcleo holográfico flotante
  const floatingGroup = new THREE.Group();
  floatingGroup.position.set(0, 0, 0.32);

  const coreGeometry = new THREE.IcosahedronGeometry(0.22, 1);
  const coreMaterial = new THREE.ShaderMaterial({
    uniforms: hologramUniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const coreMesh = new THREE.Mesh(coreGeometry, coreMaterial);
  floatingGroup.add(coreMesh);

  // 2. Malla wireframe externa
  const wireGeometry = new THREE.IcosahedronGeometry(0.26, 1);
  const wireMaterial = new THREE.MeshBasicMaterial({
    color: 0x00f0ff,
    wireframe: true,
    transparent: true,
    opacity: 0.35,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const wireMesh = new THREE.Mesh(wireGeometry, wireMaterial);
  floatingGroup.add(wireMesh);

  // 3. Anillo orbital inclinado
  const orbitRingGeometry = new THREE.TorusGeometry(0.32, 0.005, 8, 64);
  const orbitRingMaterial = new THREE.MeshBasicMaterial({
    color: 0x67f8ff,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const orbitRing = new THREE.Mesh(orbitRingGeometry, orbitRingMaterial);
  orbitRing.rotation.x = Math.PI / 3;
  floatingGroup.add(orbitRing);

  root.add(floatingGroup);

  // 4. Anillos de proyección en la base (sobre el marcador)
  const baseRingOuterGeo = new THREE.RingGeometry(0.34, 0.355, 64);
  const baseRingOuterMat = new THREE.MeshBasicMaterial({
    color: 0x00f0ff,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const baseRingOuter = new THREE.Mesh(baseRingOuterGeo, baseRingOuterMat);
  baseRingOuter.position.z = 0.015;
  root.add(baseRingOuter);

  const baseRingInnerGeo = new THREE.RingGeometry(0.22, 0.232, 6, 1);
  const baseRingInnerMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const baseRingInner = new THREE.Mesh(baseRingInnerGeo, baseRingInnerMat);
  baseRingInner.position.z = 0.025;
  root.add(baseRingInner);

  // 5. Partículas ascendentes del holograma
  const particleCount = 42;
  const particlePositions = new Float32Array(particleCount * 3);
  const particleSpeeds = new Float32Array(particleCount);

  for (let i = 0; i < particleCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 0.08 + Math.random() * 0.24;
    particlePositions[i * 3] = Math.cos(angle) * radius;
    particlePositions[i * 3 + 1] = Math.sin(angle) * radius;
    particlePositions[i * 3 + 2] = Math.random() * 0.58;
    particleSpeeds[i] = 0.12 + Math.random() * 0.18;
  }

  const particlesGeo = new THREE.BufferGeometry();
  particlesGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  const particlesMat = new THREE.PointsMaterial({
    color: 0x7ef9ff,
    size: 0.018,
    transparent: true,
    opacity: 0.78,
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
    coreMesh,
    wireMesh,
    orbitRing,
    baseRingOuter,
    baseRingInner,
    particles,
    particlePositions,
    particleSpeeds,
    uniforms: hologramUniforms,
  };
}

function updateHologram(bundle, elapsed, delta) {
  bundle.uniforms.uTime.value = elapsed;

  // Animación suave de aparición / desaparición
  const targetScale = isTargetVisible ? 1.0 : 0.001;
  const lerpFactor = Math.min(1, delta * 7.5);
  currentScale = THREE.MathUtils.lerp(currentScale, targetScale, lerpFactor);
  bundle.root.scale.setScalar(currentScale);

  // Rotación y levitación suave
  bundle.floatingGroup.position.z = 0.32 + Math.sin(elapsed * 2.1) * 0.035;
  bundle.coreMesh.rotation.x = elapsed * 0.45;
  bundle.coreMesh.rotation.y = elapsed * 0.72;
  bundle.wireMesh.rotation.x = -elapsed * 0.3;
  bundle.wireMesh.rotation.y = elapsed * 0.4;
  bundle.orbitRing.rotation.z = elapsed * 0.85;

  // Anillos base en contrarrotación
  bundle.baseRingOuter.rotation.z = elapsed * 0.25;
  bundle.baseRingInner.rotation.z = -elapsed * 0.55;

  // Partículas elevándose en bucle
  const posAttr = bundle.particles.geometry.getAttribute('position');
  for (let i = 0; i < bundle.particleSpeeds.length; i++) {
    let z = posAttr.getZ(i) + bundle.particleSpeeds[i] * delta;
    if (z > 0.6) z = 0.02;
    posAttr.setZ(i, z);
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
  });

  const { scene } = mindarThree;

  // Iluminación sutil complementaria
  const ambientLight = new THREE.AmbientLight(0x88f4ff, 0.7);
  scene.add(ambientLight);

  // Crear ancla para la imagen objetivo índice 0
  const anchor = mindarThree.addAnchor(0);
  hologramBundle = createHologramGroup();
  anchor.group.add(hologramBundle.root);

  anchor.onTargetFound = () => {
    isTargetVisible = true;
    currentScale = 0.01;
    setTargetStatus(true);
    showSpotifyDock();
  };

  anchor.onTargetLost = () => {
    isTargetVisible = false;
    setTargetStatus(false);
    // Importante: NO ocultamos el reproductor de Spotify para que no se corte
    // ni se pierda el control si el usuario mueve ligeramente el celular.
  };
}

async function startAR() {
  if (isRunning) return;
  clearError();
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

    const { renderer, scene, camera } = mindarThree;
    const clock = new THREE.Clock();

    renderer.setAnimationLoop(() => {
      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;
      if (hologramBundle) {
        updateHologram(hologramBundle, elapsed, delta);
      }
      renderer.render(scene, camera);
    });

    isRunning = true;
    isTargetVisible = false;
    setTargetStatus(false);
    landingScreen.classList.add('is-hidden');
    arHud.classList.remove('hidden');
  } catch (err) {
    console.error('[HoloWave AR] Error al iniciar:', err);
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
    console.warn('[HoloWave AR] Aviso al detener cámara:', err);
  }

  isRunning = false;
  isTargetVisible = false;
  setTargetStatus(false);
  arHud.classList.add('hidden');
  landingScreen.classList.remove('is-hidden');
}

// =============================================================================
// EVENTOS DE INTERFAZ
// =============================================================================
btnStartAr.addEventListener('click', startAR);
btnStopAr.addEventListener('click', stopAR);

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
