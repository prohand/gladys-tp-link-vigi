# TP-Link VIGI

Controle sus cámaras profesionales **TP-Link VIGI** desde Gladys, **en local**: imágenes, detecciones en tiempo real (movimiento, persona, vehículo, cruce de línea…), sirena, modo privado, LED y las posiciones de las cámaras motorizadas. No necesita ninguna cuenta en la nube: la integración se comunica directamente con las cámaras de su red.

## Antes de empezar

- Cámaras **VIGI** (gama C, por ejemplo C340, C540V, C450) o InSight, en la misma red que Gladys.
- Una **dirección IP fija** para cada cámara (reserva DHCP en su router).
- La **contraseña de la cuenta `admin`** de la cámara, la de su página web local (`https://<ip-de-la-cámara>`). Use la misma contraseña en todas sus cámaras.
- Para las detecciones: **ONVIF** activado en la cámara (activado por defecto) y la detección deseada (movimiento, persona, vehículo…) activada en los ajustes de la cámara.
- Para las imágenes: el flujo **RTSP** activado (puerto 554, activado por defecto).

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **TP-Link VIGI** y haga clic en **Instalar**.
3. Espere a que el contenedor arranque: la integración aparece en la lista.

## Configuración

En la pestaña **Configuración** de la integración:

| Campo                              | Función                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| Direcciones de las cámaras         | Direcciones IP de las cámaras, separadas por comas (`192.168.1.20, 192.168.1.21`).   |
| Nombre de usuario                  | Cuenta local de las cámaras, `admin` en las cámaras VIGI.                            |
| Contraseña                         | Contraseña de esta cuenta.                                                           |
| Detecciones en tiempo real (ONVIF) | Recibe las detecciones de movimiento, persona, vehículo… en cuanto ocurren.          |
| Actualización de la imagen (s)     | Intervalo entre dos imágenes enviadas a Gladys (60 s por defecto, 0 = bajo demanda). |
| Actualización de los ajustes (s)   | Frecuencia de lectura de los interruptores de las cámaras (un minuto mínimo).        |

Guarde y haga clic en **Probar las cámaras**: el mensaje indica las cámaras accesibles (nombre, modelo) y el motivo del fallo de las demás. Tras varias contraseñas rechazadas, la cámara bloquea su cuenta unos minutos: la integración espera entonces 5 minutos antes de volver a intentarlo.

Abra después la pestaña **Descubrimiento** y añada las cámaras encontradas.

## Dispositivos

Cada cámara se convierte en un dispositivo de Gladys, con las funciones que admite:

- **Imagen**: la imagen de la cámara, mostrada por el widget de cámara del panel y enviable por mensaje.
- **Detección**: vale 1 mientras dura una detección (movimiento, persona, vehículo…).
- **Detección de movimiento**: activa o desactiva la detección de la cámara.
- **Alarma en detección**: activa o desactiva la alarma sonora y luminosa que provoca una detección.
- **Sirena**: dispara la alarma de la cámara a mano (la cámara la detiene sola tras unos segundos).
- **LED de estado** y **Modo privado** (objetivo tapado).
- **Posición** (cámaras motorizadas): va a una posición guardada en la aplicación VIGI.

Si una cámara deja de responder, su indicador pasa a «inaccesible»; se vuelve a buscar cada 5 minutos.

## Escenas y paneles

**Disparadores de escena**:

- **Detección VIGI**: una cámara detectó algo. Filtros: la cámara, los tipos de detección (movimiento, persona, vehículo, cruce de línea, intrusión, sabotaje, merodeo, sonido anómalo, otra detección inteligente). Variables: `detection_type`, `camera_name`.
- **Cámara VIGI inaccesible** y **Cámara VIGI de nuevo en línea**: una cámara deja de responder o vuelve a hacerlo. Variable: `camera_name`.

**Acciones de escena**:

- **Tomar una imagen VIGI**: captura una imagen nueva; encadene con la acción de Gladys «Enviar una imagen de cámara» para recibirla. Salida: `captured` (verdadero si se tomó la imagen).
- **Activar la sirena VIGI** / **Detener la sirena VIGI**.
- **Ir a una posición VIGI**: orienta una cámara motorizada hacia una posición guardada (número de la posición).

**Widget «Cámaras VIGI»**: la última imagen de una cámara (elegida en los ajustes del widget, la primera si no), el estado de cada cámara con su última detección, y los accesos «Nueva imagen», «Sirena» (con confirmación) y «Parar sirena».

## Privacidad

Todo se queda en su red local: las imágenes y la contraseña nunca salen de su casa. La contraseña nunca se escribe en los registros.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra una issue en el [repositorio de GitHub](https://github.com/prohand/gladys-tp-link-vigi/issues).
