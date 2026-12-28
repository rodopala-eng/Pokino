# Pokino móvil

Web móvil instalable para jugar al Pokino en la misma partida desde varios teléfonos. Cada persona recibe un cartón de 5 × 5 cartas. El anfitrión canta cartas de una baraja de 52; los cartones se marcan automáticamente y el servidor valida los premios.

## Ejecutar

Requiere Node.js 20 o posterior. No hay dependencias externas.

```bash
npm start
```

Abre `http://localhost:3000`. Para que otros móviles entren, ejecuta el servidor en una máquina accesible por ellos y comparte su dirección. Para instalar la web en el móvil y jugar por Internet, publícala con **HTTPS**. El servidor escucha en `0.0.0.0` y admite la variable `PORT`.

```bash
PORT=8080 npm start
```

En Android, abre la web en Chrome y usa **Instalar aplicación** o **Añadir a pantalla de inicio**. En iPhone, abre la web en Safari y usa **Compartir → Añadir a pantalla de inicio**.

## Cómo se juega

1. Una persona crea una sala y comparte el enlace o el código de seis caracteres.
2. Las demás entran con su nombre. La sala admite hasta 12 personas.
3. El anfitrión empieza la partida y canta cartas. Cada jugador ve las mismas cartas cantadas y su propio cartón.
4. Se puede reclamar línea horizontal, vertical o diagonal; cuatro esquinas; o cartón completo. El primer reclamo válido gana cada premio. El cartón completo cierra la ronda.
5. El anfitrión puede empezar otra ronda en la misma sala.

La sesión se guarda en el navegador para poder volver a entrar. Las salas viven en la memoria de **un solo proceso** del servidor y caducan tras 24 horas sin actividad. Reiniciar el proceso borra las salas. Para una instalación permanente con varios procesos haría falta una base de datos y un sistema compartido de eventos.

## Comprobar

```bash
npm test
```
