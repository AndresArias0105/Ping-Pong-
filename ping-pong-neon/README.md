# Ping Pong Neon

Juego de tenis de mesa en 3D con cámara en primera persona, rival fantasma y tres estilos de bot. Incluye registro local de partidos, récords y preferencia de sonido.

## Despliegue en Vercel

El juego es un sitio estático: no necesita build, servidor propio ni variables de entorno.

1. Sube la carpeta `ping-pong-neon` a un repositorio (o ejecuta `vercel` dentro de ella).
2. En Vercel, importa el proyecto.
3. Usa **Framework Preset: Other**, deja **Build Command** vacío y **Output Directory** en `.` (la raíz del proyecto).
4. Pulsa **Deploy**.

Si el repositorio contiene `ping-pong-neon` dentro de otra carpeta, selecciona `ping-pong-neon` como **Root Directory** en Vercel.

La entrada es `index.html`; three.js y los módulos se sirven localmente desde `vendor/`, sin CDN.

## Controles

| Acción | Ratón / teclado | Táctil |
| --- | --- | --- |
| Mover la pala | Mover el ratón o flechas / WASD | Arrastrar |
| Golpear | Clic o `Espacio` | Botón **Golpear** o tocar |
| Sacar | Clic o `Espacio` | Botón **Sacar** |
| Pausa | `Esc` o `P` | Botón de pausa |
| Silenciar | `M` o botón de sonido | Botón de sonido |

## Rivales

- **Muralla** — defensivo: paciencia, globos altos y una defensa sólida.
- **Viper** — agresivo: golpes planos y rápidos, busca siempre el lado contrario.
- **Nébula** — caótico: ritmo irregular, efectos de curva y colocación imprevisible.

Los tres rivales son invisibles: solo verás su pala flotando al otro lado de la mesa.

## Reglas

- Primero en llegar a **7 puntos** con **2 de ventaja**.
- El saque se lanza con clic, `Espacio` o el botón táctil.
- Un golpe válido debe botar en el campo rival. Si la bola toca la red, cae fuera o bota dos veces, el punto es para el contrario.
- El marcador, el historial y el mejor rally se guardan en `localStorage` de este dispositivo.

## Estructura

```text
ping-pong-neon/
├── index.html        Interfaz, menú, HUD y modales
├── styles.css        Diseño responsive, temas y animaciones
├── game.js           Escena three.js, física, bots y persistencia
├── README.md         Instrucciones de despliegue y uso
└── vendor/
    ├── three.module.js
    ├── three.core.js
    └── THREE-LICENSE.txt
```

## Créditos

- [three.js](https://threejs.org) r186 — licencia MIT (ver `vendor/THREE-LICENSE.txt`).
- Tipografías: Space Grotesk y DM Sans, servidas por Google Fonts.
