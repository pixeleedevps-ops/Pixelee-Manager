# PIXELÉE MANAGER · Flujo actual del sistema

**Revisión:** 22 de diciembre de 2026
**Propósito:** explicar cómo se usa la plataforma, qué hace cada sección y cómo se relaciona con Supabase.

Esta guía describe la aplicación que implementa el código actual. Para nombres exactos de tablas, columnas, claves foráneas y restricciones de PostgreSQL, consulta [`SUPABASE_SCHEMA_MAP.md`](./SUPABASE_SCHEMA_MAP.md). Los valores de `.env` son secretos y no se incluyen en este documento.

## 1. Recorrido general

PIXELÉE MANAGER organiza el trabajo en torno al cliente y a la oportunidad comercial. Una oportunidad inicia en Comercial; cuando se formaliza y se confirma el anticipo, se entrega a las áreas de ejecución. Contabilidad y Gerencia reúnen los importes y movimientos asociados. Clientes, proyectos, servicios, contratos y documentos se conectan mediante identificadores y relaciones de base de datos.

```text
Inicio de sesión
    ↓
Comercial: prospecto → reunión → cotización → propuesta aceptada
    → contrato → anticipo y entrega
    ↓
Proyecto y servicios asignados a las áreas seleccionadas
    ├─ Clientes: ficha y relaciones
    ├─ Desarrollo / Marketing / Operaciones: ejecución
    └─ Contabilidad / Gerencia: facturación, recaudos, gastos e indicadores
```

## 2. Interfaz y elementos compartidos

- **Navegación:** barra lateral fija y contraíble en escritorio; menú superpuesto en pantallas pequeñas. Solo lista módulos que el perfil puede abrir, aunque el servidor vuelve a validar los permisos.
- **Encabezado:** identifica el panel, muestra el usuario y perfil, el botón **Crear** y el estado de sesión. **Crear** abre un buscador de tipos de registro que el usuario puede crear y lleva al formulario correspondiente.
- **Buscador global:** **Buscar** o `Ctrl+K` busca clientes, proyectos y facturas dentro de los recursos permitidos por el perfil. Seleccionar un resultado abre su ficha.
- **Módulos:** usan pestañas. Cuando una sección tiene grupos, hay una fila para el grupo y otra para sus pestañas. La selección se guarda en la URL para poder recargar o compartir el enlace interno.
- **Resúmenes:** tarjetas KPI, gráficos y tablas breves. Los módulos cargan sus resúmenes desde la API y muestran estado de carga, error o ausencia de información.
- **Listados:** normalmente usan una tabla con búsqueda, filtros, paginación y columnas ordenables. Clientes y proyectos se muestran en tarjetas para resaltar su identidad y estado.
- **Acciones de registros:** según el módulo y los permisos, aparecen **Ver detalle**, **Editar**, **Eliminar** y acciones propias del proceso. El detalle muestra relaciones y enlaces a las secciones donde se administran.
- **Formularios:** se construyen a partir del esquema de entidades entregado por la API. Los campos de relación ofrecen opciones de registros existentes; los campos requeridos y los valores permitidos se validan en el servidor.
- Los formularios CRUD guardan borradores por usuario en `sessionStorage` y los recuperan al reabrirlos en la misma pestaña. El guardado elimina el borrador. El generador de contratos conserva su flujo propio.
- **Estilo visual:** fondo de trabajo gris claro, tarjetas blancas, textos oscuros, barra lateral casi negra, verde lima para acciones principales y azul para enlaces o navegación. Las etiquetas de estado usan insignias de color; los formularios y confirmaciones aparecen en modales. En general se conserva la misma estructura para que cada módulo se sienta parte del mismo panel.
- En formularios y navegación se marca el foco de teclado. Las pantallas mantienen el contenido dentro del ancho del dispositivo; las tablas y el tablero permiten desplazamiento interno cuando necesitan más espacio.
- **Mi día:** el Dashboard muestra seguimientos y tareas asignados con vencimiento de hoy o anterior. Los perfiles contables también pueden ver facturas pendientes vencidas con fecha registrada.

### Acciones comunes de las tablas

| Acción | Resultado |
|---|---|
| **Crear / Nuevo** | Abre el formulario del registro. El servidor asigna los campos automáticos y valida relaciones y permisos. |
| **Ver detalle** | Abre la ficha del registro, sus datos relacionados y accesos de administración. |
| **Editar** | Permite cambiar los campos habilitados para el usuario y la fase actual. |
| **Eliminar** | Solicita confirmación y solo aparece para entidades y perfiles que pueden eliminar. Clientes, perfiles y tablas de auditoría tienen restricciones adicionales. |
| **Buscar / filtrar** | Acota los resultados por texto, estado, fecha o claves relacionadas. **Limpiar** retira esos filtros. |
| **Anterior / Siguiente** | Cambia la página de resultados. |

## 3. Flujo por módulo

### 3.1 Dashboard

**Qué reúne:** clientes, proyectos activos y finalizados, cotizaciones, facturas, prospectos, tickets abiertos, valor contratado, recaudos confirmados, gastos, utilidad, margen y cuentas por cobrar.

**Interfaz:** tarjetas KPI en cuadrícula; gráficos de recaudos y gastos por mes, tendencias y desglose de actividad; tablas de actividad reciente, próximas entregas y recaudos recientes. Los importes se presentan en COP.

**Acciones:** sirve principalmente para consultar. Los enlaces o accesos de detalle llevan a los módulos que administran cada registro. El Dashboard distingue el valor facturado del dinero recibido: una factura no suma como recaudo hasta que el pago correspondiente está confirmado.

### 3.2 Clientes

**Secciones:**

- **Cartera de clientes:** tarjetas con nombre, tipo, correo, ciudad y estado.
- **Contactos:** personas vinculadas a la ficha del cliente; se marca el contacto principal.
- **Documentos:** documentos asociados a cliente o proyecto, con tipo, nombre y enlace.

**Acciones:** en una tarjeta, **Ver ficha y relaciones** abre la vista consolidada del cliente. Muestra saldos estimados y actividad reciente, además de prospectos, contactos, proyectos, cotizaciones, contratos, facturas, recaudos, servicios, dominios, hosting, sitios y otros elementos relacionados que existan. Los accesos de administración llevan a la pestaña que gestiona cada relación. Gerencia es el único perfil con permiso de eliminar clientes.

La cartera se alimenta principalmente desde Comercial. Al registrar un prospecto, el sistema busca coincidencias por tipo y número de documento normalizados; si encuentra una ficha única, la vincula. Si no existe, crea la ficha principal y su contacto sin duplicar un cliente ya registrado.

### 3.3 Comercial

Tiene un resumen de indicadores y un único tablero Kanban de oportunidades como vista principal. Las pestañas complementarias son **Seguimientos**, **Proyectos en operación**, **Documentos creados** e **Ítems de cotización**. Ya no hay tablas paralelas por fase ni una tabla independiente de todas las oportunidades.

#### Fase 1 · Nuevo prospecto

El comercial registra la empresa o persona, el contacto principal, correo, teléfono, origen, servicio o necesidad, responsable y notas. Debe indicar identificación del cliente. El servidor busca al cliente por documento y lo vincula o lo crea según corresponda. Si no cambia el responsable, asigna la oportunidad al usuario conectado. Al crearla programa un seguimiento para el día siguiente con el primer paso; se puede editar desde **Seguimientos**. También asigna un código de proyecto `PRJ-` más 12 caracteres hexadecimales; se muestra como dato automático y se reutiliza durante el flujo.

#### Fase 2 · Contacto y reunión

Se completa necesidad, presupuesto aproximado, plazo, persona que decide, fecha y resumen de reunión. Para avanzar, el servidor exige esos datos y un presupuesto mayor que cero. Toda transición requiere además un seguimiento pendiente con responsable, fecha futura y descripción; al cambiar de fase se completa la acción previa y se crea una nueva para la fase destino.

#### Fase 3 · Cotización

El botón **Cotizar** abre el detalle de esa oportunidad y la sección de cotizaciones. **Nuevo** crea una cotización numerada `PRJ-…-v1`, `v2`, etc.; los ítems se agregan en la sección de conceptos, donde se indican servicio, descripción, cantidad y precio. Cada versión queda en el historial.

La cotización conserva dos relaciones: el prospecto que la originó y el cliente al que va dirigida. Si se inicia desde la oportunidad, cliente y prospecto se precargan y el número se asigna como versión del ID de proyecto. Si se abre una cotización general, la lista de prospectos se filtra por el cliente seleccionado. Al marcar **Aceptada**, la API valida que pertenezca al cliente principal, enlaza la versión y pasa de fase 3 directamente a **Contrato**. Solo puede quedar una cotización aceptada por oportunidad.

#### Fase 4 · Propuesta aceptada

Se conserva para consultar oportunidades antiguas que llegaron a esta fase antes del cambio. En el flujo nuevo, aceptar una cotización de fase 3 enlaza esa versión y pasa a Contrato. Los registros antiguos siguen visibles en esta columna y pueden avanzar desde el Kanban si cumplen las validaciones actuales.

#### Fase 5 · Contrato

En **Acciones**, **Generar** abre el flujo de contrato de esa oportunidad. El selector actual ofrece **Pauta de Redes** y **Desarrollo Web**. Pauta de Redes usa su plantilla; Desarrollo Web permite escoger producto y plan entre las plantillas disponibles.

El formulario toma el cliente principal vinculado y precarga sus datos; el comercial puede corregir los datos del documento y debe completar los campos obligatorios. Cuando el cliente es empresa, se exige nombre y documento del representante legal. **Generar vista previa** construye el Word con `docxtemplater` y muestra el PDF para revisión. **Descargar contrato Word** descarga el archivo para enviárselo al cliente. La previsualización y el Word sin firma se generan en memoria temporal; no crean el registro definitivo ni se suben al bucket.

Después de recibir la firma, se cargan el PDF firmado y las fechas de envío y firma con **Guardar contrato firmado**. Ese PDF sí se almacena en Storage privado, se registra junto con cliente, oportunidad, servicio y datos usados, y actualiza el enlace y las fechas comerciales. En cualquier fase comercial, **Perdido** cierra la oportunidad y exige motivo; se puede reabrir restaurando el estado que corresponde a su fase actual antes de entregar el proyecto. En fase 5 se usan **Abierta**, **Ganado** o **Perdido**. Para marcar Ganado debe existir el contrato firmado y estar completo el valor y las fechas.

#### Fase 6 · Anticipo y entrega

Se define el alcance vendido, las áreas destino, el porcentaje pactado, el importe recibido, la fecha de confirmación y el comprobante. **Finalizar y enviar** verifica que la oportunidad esté Ganada, que el contrato firmado exista, que el anticipo alcance el mínimo pactado y que el valor no supere el contrato.

Al finalizar, el servidor crea el proyecto, registra una factura por el valor contratado, registra el importe recibido como pago confirmado y crea un servicio para cada área seleccionada. La factura queda pagada si se recibió el 100%; de lo contrario queda pendiente. El proyecto y los servicios quedan vinculados al cliente y a la oportunidad. Después, el proyecto aparece en **Proyectos en operación** y los registros de servicio aparecen en las áreas correspondientes.

#### Acciones de fase y operación

- **Ver detalle:** abre la oportunidad y sus relaciones.
- **Editar:** abre solo los campos permitidos para la fase; las fases y datos protegidos se validan también en el servidor.
- Arrastrar una tarjeta a la columna contigua avanza o devuelve una fase. No permite saltarse fases ni requisitos; la API valida el cambio.
- Arrastrar una tarjeta dentro de su columna cambia el orden y lo guarda en la posición Kanban del prospecto.
- Al seleccionar la tarjeta se abre su ficha con relaciones, edición y acciones de la fase.
- **Cotizar** está disponible en la ficha de fase 3; **Generar contrato** en fase 5; **Finalizar y enviar** en una oportunidad Ganada de fase 6 sin entrega previa.

El detalle incluye una barra de progreso y los requisitos completos o pendientes de la fase.

#### Tablero Kanban comercial

Es la única vista de las fases comerciales. Las seis columnas existentes muestran las tarjetas de cada etapa; se conserva la fase 4 para registros antiguos. Sigue el tema oscuro del panel, con acentos coral, gris, azul, violeta, amarillo y verde PIXELÉE por fase. Cada cabecera resalta fase y nombre, y muestra el número de tarjetas. Las tarjetas usan un tono oscuro ligeramente más claro que la columna. La tarjeta identifica el proyecto y cliente, responsable, servicio, fecha de creación, plazo estimado, estado, valor y tiempo desde el último movimiento. Se puede arrastrar desde cualquier parte de la tarjeta; al seleccionarla se abre la ficha. Las columnas tienen desplazamiento horizontal. Un movimiento entre columnas cambia y guarda la fase usando la API existente y respeta sus validaciones; una oportunidad perdida no se puede arrastrar. Los proyectos ya entregados dejan el embudo y pasan a **Proyectos en operación**.

La posición dentro de cada columna se almacena en `prospectos.posicion_kanban`. La migración `0013_commercial_kanban_order.sql` agrega y rellena esa columna e indexa fase/posición; ya quedó aplicada a la base Supabase configurada para PIXELÉE.

#### Proyectos en operación

No es una fase 7. Es una pestaña con tarjetas que presentan código de proyecto, cliente, servicio, alcance, áreas, valor y fecha de contrato. **Actualizar** vuelve a cargar los datos; **Ver contrato firmado** solicita un enlace temporal al PDF privado. Los nombres de área enlazan a su módulo.

### 3.4 Servicios de clientes

Es el registro común de trabajo vendido y entregado a Marketing, Desarrollo u Operaciones. Cada fila relaciona cliente, oportunidad, servicio, área, alcance, estado, responsable, fechas y, cuando corresponde, proyecto de Desarrollo. Los estados contemplan pendiente, en proceso, revisión, pausa, finalizado o cancelado. Desarrollo debe quedar vinculado a un proyecto; marketing y operaciones pueden operar sin que el formulario obligue a elegirlo.

Las áreas asignadas al finalizar fase 6 reciben aquí sus servicios. Coordinadores y perfiles autorizados pueden asignar responsable y actualizar ejecución según su permiso.

### 3.5 Contabilidad

**Resumen:** valor contratado, facturado, recaudado, gastos, utilidad, margen, saldos y desgloses por cliente o proyecto. El instructivo del resumen separa una obligación emitida de dinero cobrado.

**Pestañas:**

- **Facturas emitidas:** documento, cliente, proyecto, emisión, vencimiento, total y estado.
- **Recaudos recibidos:** cada pago real, cliente, proyecto, fecha, tipo, método, estado y comprobante. Para un ingreso de un trabajo previo se usa **Ingreso anterior**; el registro queda sin cliente ni proyecto y no se crea otra ficha.
- **Contratos:** consulta contratos relacionados.
- **Gastos operativos:** permite categorías como gasto de proyecto, nómina, software, publicidad, servicios profesionales, administración u otro. La categoría determina campos asociados; gasto de proyecto permite buscar el proyecto por texto y elegir coincidencias; nómina busca integrantes activos del equipo, no clientes.
- **Costos directos de proyecto:** detalle de costos asociados a proyecto. Si corresponde a un gasto ya registrado, se referencia ese gasto para evitar sumarlo dos veces.
- **Otros egresos:** datos históricos en modo de consulta.
- **Bonificaciones:** cliente/proyecto, importe, motivo, estado y fecha.
- **Administración:** distribuciones de utilidad, participaciones y retiros.

Los pagos normales requieren cliente y proyecto. El servidor impide que los pagos confirmados superen el valor del proyecto y vuelve a calcular el estado de las facturas relacionadas. El ingreso anterior es la excepción que permanece sin cliente/proyecto. Los ingresos del dashboard y del resumen corresponden a pagos confirmados; facturación se presenta aparte.

### 3.6 Desarrollo

**Resumen:** proyectos activos/finalizados, próximas entregas, tickets y fechas estimadas.

**Pestañas:** proyectos en tarjetas; servicios de clientes del área Desarrollo; servicios del proyecto; tareas; entregables; registro de horas; historial. Las tareas y entregables se asocian al proyecto; se actualizan estados, fechas, horas y revisión de entregables. La base usa el estado del proyecto, no una fase separada.

### 3.7 Marketing

**Resumen:** campañas y métricas reportadas manualmente.

**Pestañas:** campañas; métricas por campaña; servicios asignados a Marketing; acceso al catálogo de servicios. Presupuesto y estado se guardan en campaña. Inversión, impresiones, clics, prospectos y conversiones se capturan en métricas. El código indica que Google Ads y Meta Ads no están integrados: esos datos se registran manualmente.

### 3.8 Operaciones

**Resumen:** clientes, tickets abiertos y próximas entregas; panel visual del inventario de infraestructura.

**Pestañas:** dominios; hosting; sitios web; renovaciones; planes de mantenimiento; servicios asignados a Operaciones; tickets; incidencias; encuestas. Las entidades se relacionan con clientes, proyectos, sitios y dominios mediante campos de referencia. Los vencimientos se administran en Renovaciones.

### 3.9 Gerencia

**Resumen:** ingresos recaudados, egresos, utilidad, margen, valor contratado, saldos, bonificaciones, cuentas por cobrar, distribuciones y retiros.

El panel **Mis utilidades y participaciones** muestra acumulado, retirado, pendiente y detalle por periodo del perfil autenticado. **Administrar utilidades** abre distribuciones; **Administrar retiros** abre retiros. La matriz de permisos y la API determinan qué datos de esta vista recibe cada perfil.

### 3.10 Configuración

- **Usuarios y roles:** lista perfiles ya vinculados a Supabase Auth; permite actualizar rol y actividad con permisos de administración. No crea por sí sola un usuario de Auth.
- **Catálogo de servicios:** crea y mantiene servicios, categoría, descripción, precio por defecto y estado.
- **Auditoría:** consulta actividad generada por la base de datos; es de solo lectura.
- **Migraciones:** consulta el registro de migraciones; es de solo lectura.
- **Resumen:** estado e indicadores de configuración.

## 4. Perfiles y permisos

El servidor valida permisos por perfil en cada ruta y operación. Las rutas del frontend también se ocultan o redirigen según los permisos recibidos. Los controles de interfaz no sustituyen la validación de API.

| Clave de perfil | Nombre en la interfaz | Acceso principal implementado |
|---|---|---|
| `administrador` | Administrador | Permiso global. |
| `gerencia` | Gerencia general | Permiso global. |
| `direccion` | Dirección | Acceso amplio a clientes, comercial, servicios, contabilidad, marketing, proyectos, operaciones y gerencia; consulta configuración, sin permiso global de administración. |
| `finanzas` | Contabilidad | Contabilidad, clientes, proyectos, consultas/acciones financieras habilitadas y vista de gerencia. Algunas acciones comerciales además verifican el perfil concreto. |
| `comercial` | Comercial | Clientes y proceso comercial, incluidas cotizaciones y contratos; puede consultar dashboard. |
| `desarrollo` | Desarrollo | Proyectos, servicios, clientes y operaciones vinculadas; no recibe permisos contables. |
| `marketing` | Marketing | Campañas, métricas, clientes y servicios de Marketing. |
| `soporte` | Soporte | Servicios, clientes, proyectos y operaciones/tickets según permiso. |
| `empleado` | Empleado (clave histórica) | Acceso base a dashboard, lectura de clientes/proyectos y permisos de trabajo definidos en la matriz. |

`gerencia`, `empleado` y `marketing` también aparecen en la restricción de valores de rol de la base. `administrador` y `gerencia` tienen acceso global en la matriz de API; `direccion` conserva permisos amplios por módulo.

## 5. Datos, conexiones y reglas

### Conexiones

1. **Cliente web:** React + Vite. El cliente habla con la API de Express bajo `/api`; no recibe la conexión PostgreSQL ni una clave `service_role`.
2. **API:** Node.js + Express, normalmente en el puerto 4000. Protege rutas con sesión, rol y permiso; también ejecuta reglas de negocio.
3. **PostgreSQL:** Supabase PostgreSQL mediante `DATABASE_URL` y el Session Pooler. El servidor crea un pool de conexiones y consulta directamente el esquema `public`; no hay ORM.
4. **Supabase Auth:** el login se valida con Supabase Auth. La API busca el perfil correspondiente en `public.perfiles`, comprueba que esté activo y devuelve los permisos.
5. **Supabase Storage:** Authenticated REST requests desde backend usan la URL de Supabase, publishable/anon key y el JWT del usuario. Las plantillas y los contratos firmados viven en buckets privados.

Variables que intervienen: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` o `SUPABASE_ANON_KEY`, `PORT`, `CORS_ORIGIN`, opciones de reCAPTCHA y, para generar PDF, `LIBREOFFICE_PATH` si `soffice` no está en una ruta detectada. Sus valores se guardan en `server/.env` y no deben publicarse.

### Modelo relacional central

- `perfiles.id` corresponde al usuario de Supabase Auth.
- `clientes` conserva la ficha principal y los datos de identificación; `contactos` guarda personas vinculadas.
- `prospectos.cliente_convertido_id` relaciona la oportunidad con su cliente principal. `prospectos.codigo_proyecto` es el ID comercial estable.
- `cotizaciones` relaciona `prospecto_id` y `cliente_id`; `detalle_cotizaciones` conserva sus conceptos.
- Al entregar, `proyectos` relaciona cliente y prospecto. `servicios_cliente` relaciona cliente, oportunidad, área y proyecto.
- `facturas` y `pagos` registran la obligación emitida y el dinero recibido por separado.
- `gastos`, `costos_proyecto`, `gastos_adicionales`, distribuciones, participaciones y retiros componen el registro financiero y gerencial.
- Dominios, hosting, sitios, renovaciones, mantenimiento, tickets, incidencias y encuestas relacionan sus datos con clientes, proyectos o sitios.
- `contratos_generados` conserva cliente, prospecto, servicio, datos usados y la ruta del PDF firmado. Los archivos Word/PDF sin firma de la vista previa no se guardan como contrato definitivo.

El backend expone alias en inglés al frontend y los traduce a nombres reales en español en PostgreSQL mediante el mapa `server/src/db.js`. `server/src/services/catalog.js` define las entidades, campos, tipos, filtros, permisos y restricciones que usa el CRUD genérico.

### Validaciones de integridad importantes

- Un cliente se busca por tipo y número de documento normalizados; una coincidencia ambigua bloquea la creación en vez de duplicar.
- El ID de proyecto se genera al crear la oportunidad, no se edita desde formulario y se conserva al entregar.
- Las fases solo avanzan o retroceden una etapa cada vez. El servidor verifica los requisitos de reuniones, cotización aceptada, contrato firmado, estado comercial, anticipo y entrega.
- La cotización de una oportunidad debe estar vinculada al mismo prospecto y al cliente principal.
- En fase 5, Ganado requiere el PDF firmado, importe positivo y fechas comerciales; Perdido requiere motivo. Abierta representa seguimiento pendiente del cliente.
- El anticipo no puede superar el valor contratado y debe llegar al porcentaje pactado antes de finalizar la entrega.
- Los servicios de Desarrollo exigen proyecto relacionado; fechas de fin no pueden quedar antes de fechas de inicio cuando aplica.
- Restricciones CHECK, UNIQUE, claves foráneas e índices completan las validaciones de la API. Las reglas del esquema y las migraciones se describen en [`SUPABASE_SCHEMA_MAP.md`](./SUPABASE_SCHEMA_MAP.md) y `supabase/migrations/`.

### Buckets y carpetas privadas

- `client-contracts`: privado; contiene marcadores de carpeta de cliente y PDFs firmados.
- `contract-templates`: privado; contiene plantillas Word por servicio (`pauta-de-redes/` y `desarrollo-web/`). Desarrollo Web tiene diez variantes de producto/plan configuradas en código.
- La carpeta raíz identifica al cliente con nombre normalizado e ID. El contrato firmado se guarda bajo una subcarpeta de cliente + código de proyecto y nombre del servicio. El objeto se registra en `contratos_generados.archivo_firmado`.
- Las políticas de `storage.objects` verifican perfil activo y permisos por operación: lectura de plantillas/contratos y escritura de contratos para perfiles comerciales autorizados; gestión de plantillas y borrado se limita a administración/dirección/gerencia.
- La interfaz obtiene un enlace firmado temporal para **Ver contrato firmado**; no expone el bucket como público.

### Auditoría y RLS

La tabla de auditoría y triggers alimentan la sección de actividad; la API la publica en modo consulta. En las tablas de negocio, el control usado por la aplicación se ejecuta principalmente en la API: el backend conecta con el rol PostgreSQL configurado para el pooler y la documentación de conexión señala que dicho rol puede omitir RLS. Por ello, los permisos de `auth.js`, los controladores y las validaciones de `crud.js` son parte esencial del límite de acceso. Storage sí cuenta con políticas propias sobre `storage.objects`. No se debe asumir que una restricción visual en React protege un dato.

## 6. Términos internos y puntos de lectura

- La fase 4 visible es **Propuesta aceptada**; su clave interna conserva `propuesta_aprobada`.
- La fase 5 visible es **Contrato**; su clave interna se llama `contrato_firmado` aunque allí se genera, envía y registra la firma.
- La fase 6 visible es **Anticipo y entrega**; la clave interna es `anticipo_confirmado`.
- Los valores de fase/estado del esquema pueden conservar nombres antiguos. Para explicar el uso a comerciales, tomar como referencia las etiquetas y acciones de `client/src/pages/Commercial.jsx`.
- No hay integración automática con Google Ads o Meta Ads para métricas, y los enlaces generales de documentos no sustituyen los flujos privados de Storage para contratos firmados.

## 7. Archivos fuente para mantener esta guía

- Navegación y rutas: `client/src/components/Layout.jsx`, `client/src/App.jsx`.
- Pestañas y formularios genéricos: `client/src/components/ModulePage.jsx`, `client/src/components/ResourcePage.jsx`.
- Módulos: `client/src/pages/`.
- Permisos y autenticación: `server/src/middleware/auth.js`, `server/src/controllers/authController.js`.
- Entidades y campos: `server/src/services/catalog.js`, `server/src/db.js`.
- Reglas de operación: `server/src/services/crud.js`, controladores y servicios de cada módulo.
- Estructura SQL: `supabase/migrations/` y [`SUPABASE_SCHEMA_MAP.md`](./SUPABASE_SCHEMA_MAP.md).
