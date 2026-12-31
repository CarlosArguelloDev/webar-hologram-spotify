# Corazón AR — 99,999999

Aplicación web minimalista de **Realidad Aumentada (WebAR)** en pantalla completa construida con **MindAR**, **Three.js**, **Tailwind CSS** y **Spotify Embed** transparente.

## Características
- **Cámara en pantalla completa** (`100vw × 100dvh` + Fullscreen API en Android Chrome, manteniendo alineación 1:1 de MindAR).
- **Corazón rojo sólido en 3D** (`THREE.ExtrudeGeometry` + `THREE.MeshPhysicalMaterial` con `clearcoat`) que gira 360°, late suavemente y cuenta con halo Fresnel carmesí.
- **Efectos `99,999999` y símbolos flotantes** (`99,999999`, `99,99%`, `♥`, `∞`, `✦`, `✧`, `♡`) orbitando alrededor del corazón, anillos orbitales y partículas en espiral ascendente.
- **Reproductor Spotify Embed transparente** en tarjeta flotante *glassmorphism* compacta que permanece visible y colapsable aunque la cámara pierda el objetivo.
- **Compatibilidad móvil** (`playsinline`, `webkit-playsinline`, `autoplay` y `muted`).
- **Imagen objetivo de corazón** incluida y compilada localmente en [`assets/target.png`](./assets/target.png) y [`assets/targets.mind`](./assets/targets.mind).

## Cambiar la canción de Spotify
Edita la constante `SPOTIFY_TRACK_ID` al inicio de [`app.js`](./app.js):

```js
const CONFIG = {
  SPOTIFY_TRACK_ID: '1YsHWGRvwLhJZ3wJgx9JrB',
  TARGET_MIND_SRC: './assets/targets.mind',
};
```
