# Ping Pong

Juego de tenis de mesa en 3D con cámara en primera persona, rival fantasma y tres estilos de bot. Incluye golpes según el movimiento de la pala, orbes de poder, una racha de pongs que enciende la bola, la red, la arena y las palas, registro local de partidos, récords y preferencia de sonido.

## Despliegue en Vercel

El juego es un sitio estático: no necesita build, servidor propio ni variables de entorno.

1. Sube el proyecto a un repositorio (o ejecuta `vercel` dentro de la carpeta).
2. En Vercel, importa el proyecto.
3. Usa **Framework Preset: Other**, deja **Build Command** vacío y **Output Directory** en `.` (la raíz del proyecto).
4. Pulsa **Deploy**.

La entrada es `index.html`; three.js y los módulos se sirven localmente desde `vendor/`, sin CDN.

## Multijugador 1v1 (código de invitación)

El multijugador usa un servidor WebSocket autoritativo propio (`server.js`). No funciona en un despliegue estático como Vercel: hay que ejecutar el servidor Node.

1. Instala dependencias una vez:

   ```bash
   npm install
   ```

2. Arranca el servidor de partidas (puerto `3001`):

   ```bash
   npm start
   # o: node server.js
   ```

3. Sirve el cliente (por ejemplo, en el puerto `8080`):

   ```bash
   python -m http.server 8080
   ```

4. Abre `http://localhost:8080` en dos pestañas o dos dispositivos de la misma red.
   - En una, pulsa **Crear partida** y copia el código de 6 caracteres.
   - En la otra, pulsa **Unirse**, escribe el código y confirma.

La partida empieza automáticamente cuando entra el segundo jugador. El servidor simula la bola y las palas; cada cliente solo envía su posición de pala. La URL del WebSocket es `ws://localhost:3001` (puede cambiarse con la constante `wsUrl` en `game.js` o con la variable de entorno `PORT` del servidor).

## Controles

| Acción | Ratón / teclado | Táctil |
| --- | --- | --- |
| Mover la pala | Mover el ratón o flechas / WASD | Arrastrar |
| Inclinar la pala | `Q` / `E` | Botones `‹` / `›` |
| Golpear | Clic o `Espacio` | Botón **Golpear**, tocar o deslizar la pala hacia la bola |
| Sacar | Clic o `Espacio` | Botón **Sacar** |
| Pausa | `Esc` o `P` | Botón de pausa |
| Silenciar | `M` o botón de sonido | Botón de sonido |

Inclinar la pala cambia su ángulo y desvía la dirección de la devolución: inclina hacia el lado al que quieras dirigir la bola.

El movimiento de la pala en el momento del golpe también define el tiro:

- **Golpe suave** (pala casi quieta o toque corto) — la bola sale más lenta y cerca de la red.
- **Golpe fuerte** (movimiento rápido o deslizamiento veloz) — la bola sale más rápida y profunda.
- **Hacia arriba** — lob alto y lento; **hacia abajo** — drive plano y rápido.
- **Hacia los lados** — coloca la bola en el lado contrario y añade curva.

En el móvil la cámara se adapta a la pantalla vertical: se aleja, amplía el campo de visión y sigue la bola para que nunca salga del encuadre.

## Poderes

Durante la partida aparece un orbe sobre la pala de uno de los dos jugadores. El dueño lo activa con su siguiente golpe:

- **Fuego** — su golpe sale más rápido y con estela naranja.
- **Hielo** — el rival queda ralentizado unos segundos y su pala se tiñe de azul.
- **Eléctrico** — la bola describe una curva fuerte e imprevisible.

El indicador bajo el marcador muestra el poder que lleva cada pala (con «rival» cuando es del bot) o la bola cargada en vuelo. La pala se tiñe del color del orbe mientras lo lleva.

## Combustión

La barra **Racha** (combustión) mide tus pongs consecutivos. Solo cuenta tus golpes: cada saque o devolución válida suma uno, mientras que los golpes del rival no suman.

- La racha solo dura un rally: cuando termina el punto (lo ganes o lo pierdas) vuelve a **0** y los efectos se apagan.
- Para mantenerla, encadena tus golpes dentro del mismo rally.

| Racha | Efecto |
| --- | --- |
| 3 | La bola arde con llamas animadas, brasas y estela de fuego. |
| 5 | La red se enciende con una cortina de llamas y chispas. |
| 8 | La arena y la mesa se iluminan en tonos cálidos. |
| 10 | Las palas ganan un aura de fuego pegada a su silueta. |

La barra se llena hasta 10; a partir de ahí se mantiene llena y conserva el aura hasta que termine el rally. La bola y la red usan llamas animadas por shader, y el aura de las palas se dibuja como un contorno de fuego pegado a su silueta. Los efectos también se reinician al empezar una partida nueva o volver al menú.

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
├── game.js           Escena three.js, física, bots, multijugador y persistencia
├── server.js         Servidor WebSocket autoritativo para partidas 1v1
├── package.json      Dependencia `ws` y script de arranque
├── README.md         Instrucciones de despliegue y uso
└── vendor/
    ├── three.module.js
    ├── three.core.js
    └── THREE-LICENSE.txt
```

## Créditos

- [three.js](https://threejs.org) r186 — licencia MIT (ver `vendor/THREE-LICENSE.txt`).
- Tipografía: fuente del sistema, sin dependencias externas.
