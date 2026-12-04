# Ping Pong Neon

Juego de tenis de mesa en 3D con cámara en primera persona, rival fantasma y tres estilos de bot. Incluye orbes de poder, registro local de partidos, récords y preferencia de sonido.

## Despliegue en Vercel

El juego es un sitio estático: no necesita build, servidor propio ni variables de entorno.

1. Sube el proyecto a un repositorio (o ejecuta `vercel` dentro de la carpeta).
2. En Vercel, importa el proyecto.
3. Usa **Framework Preset: Other**, deja **Build Command** vacío y **Output Directory** en `.` (la raíz del proyecto).
4. Pulsa **Deploy**.

La entrada es `index.html`; three.js y los módulos se sirven localmente desde `vendor/`, sin CDN.

## Controles

| Acción | Ratón / teclado | Táctil |
| --- | --- | --- |
| Mover la pala | Mover el ratón o flechas / WASD | Arrastrar |
| Golpear | Clic o `Espacio` | Botón **Golpear**, tocar o deslizar la pala hacia la bola |
| Sacar | Clic o `Espacio` | Botón **Sacar** |
| Pausa | `Esc` o `P` | Botón de pausa |
| Silenciar | `M` o botón de sonido | Botón de sonido |

## Poderes

Durante la partida aparecen orbes sobre la mesa. Recógelos con la pala o haz que la bola los atraviese: la bola queda cargada y el siguiente golpe activa su efecto:

- **Fuego** — el golpe sale más rápido y con estela naranja.
- **Hielo** — el rival queda ralentizado unos segundos y su pala se tiñe de azul.
- **Eléctrico** — la bola describe una curva fuerte e imprevisible.

El indicador bajo el marcador muestra el orbe disponible o la carga activa. Los efectos funcionan para ambos jugadores: si el rival golpea la bola cargada, el poder se vuelve en tu contra.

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
├── styles.css        Diseño responsive y estilos de la interfaz
├── game.js           Escena three.js, física, bots y persistencia
├── README.md         Instrucciones de despliegue y uso
└── vendor/
    ├── three.module.js
    ├── three.core.js
    └── THREE-LICENSE.txt
```

## Créditos

- [three.js](https://threejs.org) r186 — licencia MIT (ver `vendor/THREE-LICENSE.txt`).
- Tipografía: fuente del sistema, sin dependencias externas.
