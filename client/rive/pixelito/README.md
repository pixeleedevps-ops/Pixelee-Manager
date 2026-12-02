# Pixelito · Rive

Proyecto fuente editable de la animación. El SVG conserva sus capas; `scene.rml`
las convierte en formas vectoriales de Rive y agrega el state machine `Pixelito
idle`.

## Capas

- `head`: carcasa, laterales de vidrio y antena.
- `eyes` y `curious-eyes`: expresiones feliz y curiosa en grupos independientes.
- `body`: render 3D de vidrio con torso, hombros, brazos y botas, separado como imagen transparente para conservar el volumen realista.
- `pixels`: acentos flotantes.

La capa de cuerpo usa `pixelito-body.png`, un render 3D con núcleo negro y vidrio verde refractado. La animación `Idle · balanceo y parpadeo` mueve suavemente la cabeza y hace dos
parpadeos en su ciclo y acompaña el cuerpo con un contrapeso sutil. La capa
`Expression` alterna entre la sonrisa y los ojos curiosos del SVG recibido. El input `cursorCurious` activa esa expresión; el listener
de movimiento lo activa y el de salida/clic vuelve a feliz.

En la gestión, el componente React también cambia a curioso mientras se mueve
el cursor, orienta los ojos en esa dirección y vuelve a feliz al hacer clic o
enfocar un control. Respeta la preferencia de movimiento reducido del sistema.

## Comandos

```sh
rive ./Pixelee-Manager/client/rive/pixelito
rive ./Pixelee-Manager/client/rive/pixelito --verify
```

El segundo comando comprueba el proyecto fuente. Exportar un `.riv` runtime
firmado con `--publish` requiere iniciar sesión en Rive.
