# HoloWave AR

Aplicación web minimalista de **Realidad Aumentada (WebAR)** construida con **MindAR**, **Three.js**, **Tailwind CSS** y **Spotify Embed**.

## Características
- **100% estática** (sin backend ni compilación manual de archivos `.mind`).
- **Holograma 3D cian neón** con `THREE.ShaderMaterial` (líneas de escaneo animadas, efecto Fresnel, anillos de proyección y partículas ascendentes).
- **Reproductor Spotify Embed** en tarjeta flotante *glassmorphism* que permanece visible y colapsable aunque la cámara pierda el objetivo.
- **Compatibilidad móvil** (`playsinline`, `webkit-playsinline`, `autoplay` y `muted`).
- **Imagen de prueba incluida** en [`assets/target.png`](./assets/target.png) y su archivo compilado en [`assets/targets.mind`](./assets/targets.mind).

## Cambiar la canción de Spotify
Edita la constante `SPOTIFY_TRACK_ID` al inicio de [`app.js`](./app.js):

```js
const CONFIG = {
  SPOTIFY_TRACK_ID: '0VjIjW4GlUZAMYd2vXpx3b',
  TARGET_MIND_SRC: './assets/targets.mind',
};
```

Solo copia el identificador que aparece después de `/track/` en el enlace de Spotify.

## Créditos de imagen objetivo
Los archivos de prueba `assets/target.png` y `assets/targets.mind` provienen del ejemplo oficial de `hiukim/mind-ar-js` (`card-example`).
