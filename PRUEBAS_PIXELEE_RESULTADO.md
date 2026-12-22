# PIXELÉE MANAGER · Resultado de pruebas de mejoras

Se conserva `PRUEBAS_PIXELEE.md` como plan original. Esta hoja registra lo ejecutado en el código local.

## Ejecuciones locales

| Verificación | Resultado | Alcance |
|---|---|---|
| `RUN_SUPABASE_INTEGRATION_TESTS=false pnpm --filter server test` | ✅ 37; ⏭️ 6 omitidas; 43 total | API HTTP, finanzas, esquema, permisos y normalización de posición Kanban pasan. Los casos de integración que escriben fixtures quedan omitidos. |
| `pnpm build` | ✅ | Vite produjo el build de cliente. |
| `node --check` en CRUD, autenticación e integración | ✅ | Sin errores de sintaxis. |

Las pruebas HTTP requieren abrir un puerto loopback efímero. Se ejecutaron localmente con autorización de red para el proceso de prueba. La integración que inserta fixtures quedó desactivada. La migración Kanban sí se aplicó a Supabase y asignó la posición inicial a las cuatro oportunidades existentes.

## Cobertura de las mejoras

| ID | Estado | Evidencia / límite |
|---|---|---|
| M01 | Implementado; integración pendiente | `completeLeadHandoff` usa transacción, bloqueo `FOR UPDATE` e idempotencia. Se añadió caso concurrente al plan de integración, omitido sin base de pruebas. T01 (fallo inducido) no se ejecutó. |
| M02 | Implementado parcialmente; pruebas de matriz pasan | Prueba automática ejercita cada permiso del middleware para cada perfil. No hace login con usuarios reales ni simula cada ruta con sesión válida. |
| M03 | Implementado | `gerencia` aparece como “Gerencia general” y conserva permiso global; `direccion` aparece como “Dirección” y usa permisos explícitos. Prueba unitaria pasa. |
| M04 | En espera | No se implementaron IVA ni retenciones, conforme a la decisión de esperar la regla del contador. |
| M05 | Implementado | Fase 5 rechaza cerrar como Ganado si el contrato firmado registra un servicio sin plantilla habilitada. |
| M06 | Implementado; integración pendiente | Pérdida con motivo desde fases previas, auditoría conserva el cambio y reapertura restaura el estado de fase. El caso de integración está escrito, omitido sin DB de pruebas. |
| M07 | Implementado parcialmente | Aceptar una cotización enlazada pasa la oportunidad directamente a Contrato. Se conservó fase 4 para compatibilidad con registros antiguos. **No se migraron registros existentes**: la CLI de Supabase no está instalada y la migración de datos requiere respaldo y ejecución en un entorno de pruebas. |
| M08 | Implementado parcialmente | Cotizaciones nuevas desde una oportunidad reciben `PRJ-…-v1`, `v2` bajo bloqueo; la aceptación verifica que no haya otra aceptada. Falta PDF de cotización y registro de envío. La prueba de integración de versiones está escrita, omitida sin DB de pruebas. |
| M09 | Implementado; integración pendiente | Cada oportunidad nueva recibe responsable actual y seguimiento inicial; avanzar exige responsable, fecha futura y descripción. Al mover fase se cierra la acción anterior y se registra la nueva. La suite de integración añade el caso de fecha vencida, omitido sin DB de pruebas. |
| M10 | Implementado parcialmente | **Mi día** reúne tareas y seguimientos vencidos/hoy, tickets asignados y renovaciones de los siguientes 30 días; el área Contable ve facturas vencidas. No hay notificaciones entregadas ni deduplicación por destinatario. |
| M11 | Pendiente | La restricción de pagos exige ambos vínculos o ninguno para “Ingreso anterior”. Asociar solo cliente requiere migración de base de datos. |
| M12 | Implementado parcialmente | Dashboard muestra **Mi día** con seguimientos, tareas y tickets asignados vencidos o de hoy; Operaciones ve renovaciones de los próximos 30 días, Contabilidad facturas pendientes vencidas. Los avisos no se envían ni deduplican como notificaciones. |
| M13 | Implementado; prueba visual pendiente | El Kanban sustituye las tablas de fases y de todas las oportunidades. dnd-kit reordena dentro de la columna y traslada entre columnas contiguas; `sales_phase` conserva validaciones del servidor. La migración `0013_commercial_kanban_order.sql` ya está aplicada y las cuatro oportunidades existentes tienen una posición inicial válida. No se verificó el recorrido visual con navegador ni se hizo una integración de API contra datos reales. |
| M14 | Implementado | Botones dicen **Anterior/Siguiente** con fase destino; el detalle muestra progreso y requisitos faltantes. |
| M15 | Implementado parcialmente | Ficha de cliente muestra sumas de contratado/recaudado, saldo estimado y actividad reciente junto con relaciones. La comparación exacta con Contabilidad no se verificó contra una BD de pruebas. |
| M16 | Implementado | `Ctrl+K` busca clientes, proyectos y facturas, consultando solo recursos que el perfil puede leer. No se hizo recorrido visual en navegador. |
| M17 | Implementado parcialmente | Formularios CRUD recuperan borrador de `sessionStorage`, delimitado por usuario y sesión de pestaña. El generador de contratos no se migró a formulario por pasos ni conserva borrador. |
| M18 | Implementado parcialmente | Se impide desbordamiento horizontal de página y se añadió foco visible; Kanban desplaza horizontalmente y las tarjetas usan dnd-kit. No se hizo auditoría AA ni prueba completa a 360 px/solo teclado. |
| M19 | Implementado parcialmente | Dashboard, listados y **Mi día** muestran error y acción para reintentar. No se simularon todas las API caídas ni estados vacíos. |
| M20–M21 | No iniciados | Se mantienen como mejoras futuras del plan. |

## Pruebas con datos y navegador que faltan

El archivo `PRUEBAS_PIXELEE.md` exige un entorno aislado con datos ficticios. Los siguientes casos no se marcaron como aprobados porque no se habilitó una base de pruebas ni se ejecutó un recorrido de navegador: T01/T02, T06/T07/T09/T10/T12/T13, R01–R06, responsive/teclado y prueba con usuarios. No se generaron contratos reales.
