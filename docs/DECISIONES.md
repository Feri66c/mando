# Decisiones y supuestos de la Fase 0

Fecha: 24 de noviembre de 2026. Fer delegó estas decisiones para no bloquear el arranque
(preguntas 1 a 3 de `docs/10-preguntas-abiertas.md` del paquete). Todas se pueden revisar.

| # | Pregunta abierta | Decisión tomada | Cómo cambiarla |
| --- | --- | --- | --- |
| 1 | Stack | Next.js (App Router) + TypeScript + Tailwind + Supabase, el propuesto en el paquete. No se reutiliza el stack de medios ni SEVEN. | El modelo y las reglas viven en SQL; se pueden llevar a otro stack. |
| 2 | Escala de criticidad | La de `config/criticidad.json`: Informativo, Atención, Crítico, Red Flag. Se copia a `events.criticality_config` de cada evento. | Editar el JSON (una prueba exige que el seed coincida) o la columna del evento. Vive en datos, no en el código. |
| 3 | Dónde se aloja | Nube: Vercel (app) + Supabase (base, sesión, archivos). Región sugerida de Supabase: São Paulo (`sa-east-1`), la más cercana a Lima. | Si se exige residencia de datos en Perú o servidores propios, Supabase se puede autoalojar. |

## Otros supuestos

- **Qué ve el cliente** (pregunta 4): lo propuesto en `docs/04`: actividades, bitácora, evidencias y documentos según `visible_to_viewer`; alertas solo si están marcadas visibles. Momentos críticos, compromisos, permisos, briefs, cambios y proveedores son internos del equipo.
- **Permisos por área** (pregunta 5): no; en el MVP todo productor opera todo el evento.
- **Crear eventos y proveedores**: los administradores de la organización (`organization_members.is_admin`). La pantalla llega en la Fase 3.
- **Ajustes al esquema del paquete**: `permits.is_required` (las reglas hablan de «permiso obligatorio»); perfil creado automáticamente al registrarse un usuario; `received_at` de evidencias fijado por el servidor; `event_role_of()` deja de ser pública porque revelaba roles ajenos.
- **Seed**: además del evento de ejemplo del paquete, crea los tres usuarios de prueba en Supabase Auth y carga la escala de criticidad. Es solo para desarrollo (regla 9).
- **Cache Components de Next.js**: apagado; todas las pantallas dependen de la sesión.

# Decisiones del prompt maestro (v1) y supuestos de la Etapa 1

Fecha: 26 de noviembre de 2026. Fer confirmó el plan de la Etapa 1 y las recomendaciones de la
sección 6 de `docs/PROMPT-MAESTRO.md`.

## Sección 6 del prompt maestro

| # | Decisión | Qué se decidió | Cuándo aplica |
| --- | --- | --- | --- |
| 4 | App móvil | Expo (React Native) en este mismo repositorio, compartiendo tipos y reglas con la web. No una app que solo envuelve la web. | Etapa 2 |
| 5 | Trabajo sin señal | Cola local de evidencias y marcas de hora que se sincroniza al volver la señal. Vale la hora del servidor (`received_at`); se guarda también la del teléfono (`captured_at`). La base ya guarda las dos desde la Etapa 1. | Etapa 2 |
| 6 | Avisos al teléfono | Notificaciones de Expo, disparadas desde la base según el nivel de criticidad. En la Etapa 1 los avisos se ven solo dentro de la web abierta. | Etapa 2 |
| 7 | Ingreso | Código de 6 dígitos al correo, Google y Apple, los tres juntos (Apple pide su propio ingreso si se ofrece el de Google). En la Etapa 1 sigue el ingreso con contraseña. | Etapa 2 |
| 8 | Estructura | Monorepo `apps/web`, `apps/mobile`, `packages/core`. La mudanza se hace al empezar la Etapa 2; en la Etapa 1 la lógica común queda en `src/lib/core/` para moverla sin reescribirla. | Etapa 2 |
| 9 | Sitio público | Dentro de `apps/web`, en rutas públicas sin sesión. | Etapa 6 |

## Decisiones nuevas de la Etapa 1

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 10 | Red Flag en el tema oscuro | El color del nivel 4 (`#061428`) es el mismo del fondo oscuro. En el tema oscuro la etiqueta Red Flag es blanca con texto azul noche y la palabra escrita. El tema claro no cambia y el JSON no cambia. |
| 11 | Prometido contra entregado | `commitments.outcome` con tres estados: `met` (cumplido), `partial` (parcial), `unmet` (incumplido). `matches` se mantiene y se calcula (`true` solo si es cumplido). Parcial levanta la regla `compromiso_no_coincide` con nivel `nivel_parcial` (2, Atención); incumplido con su nivel (3, Crítico). |
| 12 | Rol Proveedor | Se deja para la Etapa 3, con la hoja de llamado. En la Etapa 1 el proveedor no entra a MANDO. |

## Supuestos de la Etapa 1

- **Todo cambio de la hoja de ruta pasa por funciones de la base** (`request_change`, `confirm_change`, `mark_item`). La app sigue sin poder hacer `update` directo en `route_items`. Cada función valida el rol, trabaja en una transacción, escribe en la bitácora y evalúa las reglas.
- **Recálculo en cascada** (docs/07): si una actividad dependiente empieza antes de que termine aquella de la que depende (más su `lag_minutes`), se desplaza lo necesario conservando su duración. Las actividades listas o canceladas no se mueven. Adelantar una actividad no adelanta a las que dependen de ella.
- **Tipos de cambio en la Etapa 1:** `extend` (más o menos minutos al final) y `move` (desplazar inicio y fin). Reasignar, agregar o cancelar actividades llega con la torre de control.
- **Reglas por reloj** (`actividad_retrasada`, `actividad_sin_responsable`, `momento_critico_sin_resolver`, permisos): las evalúa `evaluate_clock_rules`, que la pantalla del equipo llama cada minuto mientras está abierta. Un programador en el servidor (pg_cron) queda para cuando haya avisos al teléfono (Etapa 2).
- **Una alerta por situación:** si ya hay una alerta abierta o reconocida con la misma regla y la misma actividad, solo sube su nivel si corresponde.
- **Qué ve el cliente en la bitácora:** cambios y marcas de actividades visibles, evidencias visibles y alertas de nivel 4. Momentos críticos, respuestas y compromisos son internos.
- **Evidencias:** archivo en Supabase Storage, cubo privado `evidences`, ruta `<id del evento>/<archivo>`. Se ven con enlaces firmados de corta duración. La huella SHA-256 se calcula en el teléfono antes de subir. Límite de 50 MB por archivo.
- **Tiempo real:** las pantallas se suscriben a los cambios del evento con Supabase Realtime y se vuelven a dibujar. Qué filas llegan lo decide la seguridad por fila, no la pantalla.
- **Tema oscuro:** es el de las pantallas del evento (Hoy, Hoja de ruta, Alertas, Más, Modo En Vivo). Ingreso y «Mis eventos» siguen en tema claro por ahora.

## Cierre de la Etapa 1

- Las cinco pruebas de aceptación del prompt maestro corren en el navegador del teléfono (`tests/e2e/operacion.spec.ts`) contra Supabase local. El cliente vio el cambio de la prueba de sonido en menos de 1 segundo.
- Con el seed, alargar la prueba de sonido 60 minutos no arrastra nada: hay 2 h 30 de holgura antes de la apertura de puertas. El arrastre se ve al moverla más de 2 h 30 o al mover la apertura.
- El Modo En Vivo solo dice «X min tarde / antes» cuando la diferencia es menor a 12 horas; si la marca es de otro día (por ejemplo, al probar antes de la fecha del evento) no muestra nada.
- Siguiente: la Etapa 2 (app iOS/Android) se presenta como plan y no empieza sin la confirmación de Fer.

# Decisiones de la Etapa 2 (app móvil)

Fecha: 26 de noviembre de 2026. Fer confirmó el plan de la Etapa 2 y sus cuatro recomendaciones.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 13 | Cuentas de Apple y Google | A nombre de la empresa de Fer (con RUC). Apple pide número D-U-N-S para cuentas de empresa. |
| 14 | GRABA AQUÍ | Completo: graba una nota de voz (evidencia), la pasa a texto en el teléfono y Claude propone el cambio, que la persona confirma con la misma vista previa de siempre. Sin clave de Anthropic en el servidor, el botón guarda solo la nota de voz. |
| 15 | Qué funciona sin señal | Marcas Empezó / Terminó, fotos, videos, notas de voz y respuestas de momentos críticos se guardan en el teléfono y se envían al volver la señal. Los cambios a la hoja de ruta necesitan señal, porque la vista previa depende de la hoja de ruta al día. |
| 16 | Primer teléfono de prueba | iPhone de Fer: la primera versión de prueba sale por TestFlight. |

## Supuestos de la Etapa 2

- **Monorepo con npm workspaces:** `apps/web` (Next.js), `apps/mobile` (Expo) y `packages/core` (`@mando/core`). `config/`, `supabase/`, `docs/`, `scripts/` y `tests/db/` quedan en la raíz porque son de las tres partes. En Vercel, la carpeta raíz del proyecto pasa a ser `apps/web`.
- **Expo SDK 58**, con Expo Router y React 19.3 (la misma versión que la web).

# Decisiones de la arquitectura por invitación

Fecha: 26 de noviembre de 2026. Fer confirmó la lógica («Estoy de acuerdo con toda la lógica. Comienza a crear.»). El aspecto visual se trabaja aparte; aquí solo la arquitectura.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 17 | Quién entra | Solo personas invitadas. Solo el productor general (administrador de la organización, nivel 1 en el evento) crea eventos e invita. Nadie se registra por su cuenta: la cuenta se crea al pedir el primer código, y solo si el correo tiene una invitación pendiente. |
| 18 | Tipos de evento | Seis tipos en `config/tipos-de-evento.json`: sampling, activación en centro comercial, fiesta corporativa, feria, concierto y podcast (ver decisión 24). Tres tamaños: ligero, medio y mayor. Cada tipo trae sus piezas, su hora clave, sus no negociables y sus cargos. Al crear el evento la plantilla se copia al evento y la hoja de ruta nace de sus piezas. |
| 19 | Cargos y jerarquía | Cuatro niveles: 1 productor general, 2 productor de campo, 3 coordinación, 4 técnicos y proveedores. El cliente no tiene nivel y solo mira. El cargo puede llevar un nombre propio (por ejemplo, «Road manager»). |
| 20 | Bienvenida | La primera vez que alguien entra a un evento ve: gracias con su nombre, el evento y su cargo; los mandatorios de MANDO y los no negociables del tipo; su reto; y una cuenta 3-2-1 que termina en «Se inició la acción» con el reloj hacia la hora clave. Recién ahí queda con el mando activo (`event_members.welcomed_at`). |
| 21 | Primer evento real | Un sampling. |

## Supuestos

- **Cómo llega la invitación:** MANDO todavía no manda el correo de invitación por su cuenta (necesita un servicio de correo propio, que se configura junto con Supabase). Por ahora el panel arma el mensaje con el enlace de ingreso y el productor general lo manda por WhatsApp o correo con un toque. El código de 6 dígitos sí lo manda MANDO cuando la persona escribe su correo.
- **Todo pasa por funciones de la base:** `create_event_from_template`, `invite_to_event`, `revoke_invitation`, `claim_invitations` y `mark_welcomed`. La tabla `invitations` solo la lee el productor general del evento y nadie escribe en ella directo. Invitar y unirse quedan en la bitácora.
- **Quien ya tiene cuenta** entra al evento en el momento de la invitación; quien no, al iniciar sesión por primera vez.
- **Eventos anteriores a los tipos:** siguen funcionando; sus miembros quedaron con nivel según su rol y con la bienvenida ya vista.
- **Pruebas:** `tests/db/invitaciones.test.ts` (permisos) y `apps/web/tests/e2e/invitacion.spec.ts` (el recorrido completo en el teléfono, con el código leído del buzón de prueba). Las pruebas del navegador corren una tras otra porque comparten la base.

# Decisiones de méritos, cierre y podcast

Fecha: 26 de noviembre de 2026. Fer aprobó la lógica de méritos y pidió sumar la producción de podcast.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 22 | Estrellas del evento | De 0 a 5, en medios. Cinco criterios con peso en `config/meritos.json`: puntualidad 30, prometido = entregado 25, respuesta a incidentes 15, momentos wow 15, valoración de técnicos y proveedores 15. Un criterio sin datos no cuenta y su peso se reparte. Si falla un no negociable, el evento queda en 0 estrellas y levanta una Red Flag que el cliente ve. |
| 23 | Citados | Hosts e invitados que no usan MANDO: hora de citación, recordatorio por WhatsApp o correo con el mensaje ya escrito, y marca de llegada. Su puntualidad entra en el criterio de puntualidad. Sirve para cualquier tipo de evento. |
| 24 | Tipo podcast | Ocho piezas: Brief, Imagen, Citación, Set, Prueba técnica, Grabación, Edición y Publicado. La hora clave es el inicio de la grabación. El enlace de YouTube se registra en el cierre y sale en el informe. |

## Supuestos

- **Quién marca:** los no negociables y los hitos estrella los marcan los niveles 1 y 2. Un no negociable fallado exige explicación. Si luego se corrige a cumplido, la Red Flag se resuelve y las estrellas vuelven; la bitácora conserva las dos marcas.
- **Valoración:** la da el equipo de campo (niveles 2 a 4), de 1 a 5, una por persona. Solo el productor general ve cada nota; en la bitácora queda que valoró, no cuánto.
- **Las mismas estrellas para todos:** la base entrega solo números (`event_score_inputs`) y la cuenta se hace con las reglas del archivo. El cliente ve las mismas estrellas que el equipo sin leer nada interno.
- **Puntualidad:** una pieza está a tiempo si empezó hasta 10 minutos después de la hora publicada (el plan original, no el plan movido). Las piezas clave valen doble. Una pieza que ya debía empezar y nadie marcó cuenta como tarde.
- **Cierre:** solo el productor general cierra, y solo con todos los no negociables marcados. Un evento cerrado no acepta marcas ni cambios; el equipo todavía puede valorar.
- **Informe en PDF:** la pantalla «Estrellas y cierre» es el informe. El botón «Guardar como PDF» abre la impresión del teléfono o la computadora, con fondo blanco y sin botones. Un PDF generado en el servidor y enviado por correo queda para cuando haya servicio de correo.
- **Recordatorios a citados:** igual que las invitaciones, MANDO arma el mensaje y la persona lo manda desde su WhatsApp o su correo; MANDO anota que se mandó. El envío automático queda para cuando haya servicio de correo y de WhatsApp.
- **Insignias y rangos por persona:** siguen para la Etapa 5.

# Decisiones del expediente y la locación

Fecha: 26 de noviembre de 2026. Pedido de Fer: toda la documentación del evento en un solo lugar, con pendientes y recordatorios.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 25 | Expediente | Cada tipo de evento trae su lista de documentos (`config/expediente.json`) en seis grupos: seguridad, permisos, proveedores, logística, administración y cobranza, eventualidades. Al crear el evento todos nacen pendientes, con plazo contado desde la hora clave. La productora marca «no aplica» lo que ese evento no necesita, asigna responsable y sube el archivo o escribe el dato. El EPP (equipos de protección personal, confirmado por Fer) va en seguridad y es no negociable. |
| 26 | Recordatorios del expediente | Una alerta por documento que va subiendo: Atención cuando quedan 2 días, Crítico cuando vence, Red Flag si es no negociable y el evento ya llegó a su hora clave. Se resuelve sola al subir el documento o marcarlo «no aplica». Reglas en `config/criticidad.json`. |
| 27 | Locación | Punto de encuentro con enlace de mapa, quién coordina, placa y datos del transporte, antecedentes del lugar, zonas killer y puntos ciegos. La cargan los niveles 1 y 2 y la ve todo el equipo. |

## Supuestos

- **El cliente no ve el expediente ni la locación:** tienen contratos, facturas, teléfonos y placas. Sí ve la Red Flag de un no negociable sin documento.
- **Quién hace qué:** cualquiera del equipo sube un documento. «No aplica», responsable, plazo y documentos nuevos los deciden los niveles 1 y 2. Un no negociable marcado «no aplica» exige la razón.
- **Archivos:** van al mismo cubo privado, en `<evento>/expediente/`, con su huella SHA-256. Se pueden subir también con el evento cerrado, porque facturas y cobranza llegan después.
- **Recordatorio a la persona:** el botón «Recordar por WhatsApp» arma el mensaje («Tatiana, falta subir… te quedan 2 días. Recuerda que es un requisito no negociable»). El aviso automático al teléfono llega con la app móvil; el reenvío automático de facturas por correo, cuando haya servicio de correo.
- **Eventos anteriores:** no reciben la lista sola; se les agregan documentos a mano desde la pantalla.

# Decisiones de las aprobaciones del cliente

Fecha: 26 de noviembre de 2026. Pedido de Fer: un recuadro para que la productora suba casting, utilería, uniforme y referencias visuales, que el cliente apruebe en tiempo real, y que sin todo aprobado no se marque el inicio.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 28 | Aprobaciones del cliente | Cuatro grupos (`config/aprobaciones.json`): casting, uniforme, utilería y referencias visuales. Cada tipo de evento trae los suyos y los niveles 1 y 2 los ajustan según el brief. El equipo (niveles 1 a 3) sube cada elemento con foto, nombre y detalle; recibe un código corto (C-01, U-02). El cliente aprueba con un toque o pide un cambio contando qué cambiar. Reemplazar la foto devuelve el elemento a «por aprobar». Cada paso queda en la bitácora. |
| 29 | Sin todo aprobado no se empieza | Mientras un grupo pedido no tenga elementos o quede algo sin aprobar, las piezas clave de la hoja de ruta no se pueden marcar como empezadas. Lo impide la base de datos, no solo la pantalla, y el mensaje dice qué falta. «Hoy» muestra el aviso al equipo y al cliente. |

## Supuestos

- **Quién aprueba:** el cliente. El productor general puede registrar una aprobación que el cliente dio por otro medio, y debe anotar cómo la recibió; la bitácora lo dice así. Los demás del equipo no pueden aprobar.
- **Fotos:** van al cubo privado, en `<evento>/aprobaciones/`, con su huella. Las ve todo miembro del evento, porque el cliente tiene que verlas.
- **Eventos anteriores:** nacen sin grupos pedidos, así que nada se bloquea; se prenden desde la pantalla.
- **Minuto a minuto referencial desde el brief:** hoy cada tipo de evento ya crea su hoja de ruta de referencia desde la plantilla. Que una IA lea el brief y proponga guion y minuto a minuto necesita un servicio de IA conectado en el servidor; queda pendiente hasta conectar los servicios.

# Decisiones de la planificación: los 5 elementos

Fecha: 26 de noviembre de 2026. Fer definió el flujo completo (planificación, apertura, desarrollo, cierre) y lo confirmó.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 30 | Los 5 elementos y el candado | Legal, Personal, Técnico, Presupuesto y Aprobaciones del cliente (`config/planificacion.json`). Los eventos nuevos nacen con el timeline bloqueado: la hoja de ruta no se abre y la base no deja marcar el inicio de una pieza clave hasta que los cinco estén completos. La pantalla «Planificación» muestra el avance y qué falta. |
| 31 | Base de personas | Cada persona se registra una vez por organización (nombre, rol, DNI, vencimiento, foto y copia del DNI). Si el DNI ya existe, se actualiza esa ficha. En cada evento se elige con un check. Un DNI que vence antes del día del evento, o una ficha sin foto, deja Legal incompleto. |
| 32 | Lista técnica | Cada tipo de evento trae su lista sugerida (`config/tecnica.json`). Los obligatorios se confirman para desbloquear; el resto se completa hasta 24 o 2 horas antes y la pantalla marca el plazo vencido. |
| 33 | Presupuesto | El productor general carga el monto global y el cliente lo aprueba. Si el monto cambia, hay que aprobarlo otra vez. El desglose lo ve el productor de campo solo si se le habilita. MANDO avisa cuando una partida está por debajo del costo de referencia (`config/costos-referencia.json`). |

## Supuestos

- **Qué completa cada elemento:** Legal, los documentos no negociables del expediente subidos o marcados «no aplica», y todo el personal con foto y DNI vigente. Personal, al menos una persona elegida. Técnico, los obligatorios confirmados. Presupuesto, aprobado por el cliente. Aprobaciones, la regla de la decisión 29.
- **Datos personales:** el DNI, su copia y el teléfono solo los ven el administrador de la organización y los niveles 1 y 2. Coordinación y técnicos ven nombre, rol y foto. El cliente no ve al personal (el casting que aprueba va por Aprobaciones). Las copias van al cubo privado, en `personas/<organización>/dni/`.
- **Montos:** los ven el cliente y los niveles 1 y 2. Coordinación y técnicos no. La bitácora registra que hubo presupuesto y aprobación, sin montos.
- **Costos de referencia:** los valores de `config/costos-referencia.json` son iniciales y de ejemplo. El productor general debe ajustarlos a su mercado.
- **Eventos anteriores:** no tienen candado; solo cuenta la regla de aprobaciones. Sí pueden usar personal, técnico y presupuesto.
- **Pendiente:** aviso automático cuando vence el plazo de 24 o 2 horas (hoy lo marca la pantalla), y el código de ingreso por WhatsApp o SMS, que necesita un servicio de mensajería.

# Decisiones del timeline: tiempos, inconsistencias y márgenes

Fecha: 26 de noviembre de 2026.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 34 | Control de tiempos | En «Tiempos», el productor general o el de campo arrastra un control grande por actividad para decir cuánto toma (de 5 minutos a 8 horas, `config/timeline.json`). Se guarda al soltar. La estimación no mueve la hoja de ruta: el plan solo cambia con una solicitud de cambio, como siempre. |
| 35 | Avisos y márgenes | MANDO compara cada estimación con el plan y avisa: cuando una actividad no entra antes de la hora del evento («Pusiste 4 h para Montaje y el evento empieza en 3 h»), cuando pide más de lo que le da la hoja de ruta, y cuando antes de un hito no queda el margen recomendado (30 min, 50 min o 2 h según lo que dura la actividad). |

## Supuestos

- **Tiempo sugerido:** hoy es la duración que trae la plantilla del tipo de evento. Que una IA lo estime leyendo el brief necesita un servicio de IA conectado; queda pendiente.
- **Quién ve qué:** los niveles 3 y 4 ven los tiempos sin poder cambiarlos. El cliente no ve esta pantalla. Cada estimación queda en la bitácora, sin mostrarse al cliente.
- **Los avisos no bloquean:** orientan a la productora. Lo que sí bloquea es la planificación incompleta (decisión 30).

# Decisiones del cierre: aprendizajes y ficha de satisfacción

Fecha: 26 de noviembre de 2026.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 36 | Encuesta de cierre | Cada persona del equipo deja hasta 6 aprendizajes y responde «¿Algo más que agregar?» (`config/aprendizajes.json`). El cliente llena su ficha de satisfacción: de 1 a 5 y su impresión. Se puede llenar y corregir también después del cierre. |
| 37 | Closeout y repositorio | El informe de cierre ya lo arma MANDO solo con lo que pasó en el evento y el cliente lo ve y lo guarda en PDF. Desde el informe se entra al repositorio del evento (fotos, voz y video con hora y huella) y a la encuesta. |

## Supuestos

- **Quién lee:** cada persona ve lo suyo. El productor general y el productor de campo leen todos los aprendizajes y la ficha del cliente. El cliente no ve los aprendizajes del equipo.
- **Bitácora:** registra que alguien compartió sus aprendizajes o que el cliente dejó su ficha, nunca el contenido.
- **Pendiente, necesita servicios externos:** cortos de video hechos por IA, publicación directa en YouTube y TikTok, tiempos estimados por IA a partir del brief y el código de ingreso por WhatsApp o SMS.

# Decisiones del look: lenguaje de mando

Fecha: 26 de noviembre de 2026. Fer aprobó el rediseño y pidió aplicarlo a la app.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 38 | Lenguaje de mando | Toda la app usa el tema navy con un solo oro. Cuatro piezas: corte (dos esquinas cortadas en tarjetas y botones), encastre (Ahora calza en Sigue), tramo (el avance en tramos inclinados) y botón hexagonal (acciones rápidas, «+» y el selector de tiempos). Una forma por nivel de criticidad, siempre con su nombre: hexágono, rombo, octágono y bandera. Tipografías: Chakra Petch en títulos y botones, IBM Plex Sans en texto, IBM Plex Mono en horas y cifras. Iconos propios, rectos. |

## Supuestos

- **Dónde vive:** las reglas de forma están en `apps/web/src/app/globals.css` y las piezas en `components/operacion/ui.tsx` y `nav.tsx`, para que todas las pantallas cambien juntas. La lógica no se tocó.
- **Foco y contraste:** lo que está cortado dibuja el foco hacia adentro. Los estados siguen llevando su palabra escrita.
- **Pendiente del rediseño:** el teclado propio del código de 6 dígitos, «elige tu mando», las insignias y las pantallas de podcast y minuto a minuto del lienzo de diseño.

# Decisiones del repaso con Fer sobre el link de prueba

Fecha: 26 de noviembre de 2026. Fer revisó la demo pantalla por pantalla, dictó los cambios y dijo «Listo confirmado, comienza a programar».

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 39 | Modo oscuro con neón de evento | Reemplaza la regla de «un solo oro» (decisión 38 conserva las formas). Fondo negro, botones de contorno fino con brillo por dentro, del mismo tamaño grande. El amarillo es el acento principal y se suman naranja, rojo y verde. Letras y avisos más grandes para iPhone y iPad. |
| 40 | Botón «Acepto» | En «Mis eventos» la persona ve «Te convocaron como» y su cargo, con un botón hexagonal grande «ACEPTO». Sin aceptar no entra. Queda en la bitácora. El cliente no tiene cargo que aceptar. |
| 41 | Brief con dudas al backend | Después de aceptar, lo primero es el brief que carga el backend. La persona responde «¿Estás enterado del brief?» con «Acepto» o deja una duda. Con una duda abierta no avanza: la duda llega al backend como alerta de Atención y solo el backend la responde, confirmando o corrigiendo el brief. Cada corrección sube la versión y hay que leerlo de nuevo. Sin brief leído no se toma el mando. |
| 42 | Técnico con documento y «No aplica» revisado | Los conceptos son genéricos (Sonido, Luces, Escenario). Cada uno tiene a la derecha «Adjuntar», que abre de inmediato la ventana para subir el documento y deja el concepto confirmado, y «No aplica». El «No aplica» de la productora va al backend: si acepta, deja de contar; si dice que sí aplica, sigue bloqueando y, si es obligatorio, levanta un Red Flag. |
| 43 | Presupuesto asignado y adicionales | La productora ve el presupuesto asignado. Si el backend abre los adicionales, puede solicitar más personal, técnica o locación. El backend aprueba o no, y actualiza el monto. |
| 44 | Avance en porcentaje con semáforo | La planificación muestra el avance en porcentaje con una barra que va de rojo a amarillo y termina en verde total solo cuando todo está completo. El avance lo decide el sistema, no una persona. |
| 45 | Plazo y Red Flag | Lo obligatorio desbloquea el reto. Lo demás se completa hasta el plazo que fija el backend (5 horas antes por defecto). Al aplicar el plazo, lo que siga pendiente levanta un Red Flag y queda en la bitácora. |
| 46 | Dos roles: Productor y Backend | En MANDO trabajan solo el productor y el backend. La «Torre de control» ahora se llama «Backend». |
| 47 | MANDO Express para el cliente | El cliente ya no ve la operación. Ve el estado de su evento, el semáforo, lo que le toca aprobar y «Tus ocurrencias»: avisos «Todo OK» que genera el sistema cuando se cumple un hito, «Observación» (factura no pagada, adelanto no generado) y «Sin confirmación». Las ocurrencias internas se quedan con el equipo para el aprendizaje. |
| 48 | Pantalla del backend | El backend tiene una pantalla con lo que espera su revisión, el plazo, la instrucción al productor (le llega como aviso y queda en la bitácora) y «Informar al cliente» con las observaciones y su propio aviso desplegable. |

## Supuestos

- **Dónde carga el brief el backend:** en el panel del evento, junto con las dudas por responder.
- **Quién lee el brief:** solo el equipo. El cliente no lo ve.
- **Eventos sin brief:** si el backend no cargó brief, la bienvenida sigue como antes.
- **App de teléfono (Expo):** todavía no muestra «Acepto» ni el brief; se hace en la web primero.
- **El plazo no corre solo:** por ahora el backend lo aplica con un botón. El aviso automático necesita un servicio programado.
- **Cliente:** conserva sus aprobaciones, el presupuesto y la ficha de satisfacción. Ya no tiene accesos a la hoja de ruta ni a las alertas; los permisos de la base de datos no se relajaron.
- **Casting con fotos numeradas por cargo:** queda en la demo; en la app sigue el flujo actual de aprobaciones.
- **«Entrevistado»:** sigue apagado fuera de los eventos tipo podcast.
- **App de teléfono (Expo):** todavía no tiene estos cambios.

# Decisión de la puesta en vivo

Fecha: 26 de noviembre de 2026. Al entrar por primera vez a MANDO en vivo, «Mis eventos» falló con «permission denied for table event_members».

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 49 | Permisos explícitos en la base de datos | Los proyectos nuevos de Supabase ya no dan acceso a las tablas por defecto. La instalación ahora otorga el acceso de forma explícita a las personas con sesión iniciada. Las reglas por evento y por rol (RLS) no cambiaron y siguen decidiendo qué ve cada quien. Quien no inició sesión no recibe acceso a ninguna tabla, y las funciones internas siguen cerradas. |

## Supuestos

- **Por qué no se vio antes:** la base de pruebas daba esos permisos por su cuenta, igual que los proyectos antiguos de Supabase.
- **Proyectos ya instalados:** basta con ejecutar una vez `supabase/migrations/20261208000015_permisos_explicitos.sql` en el SQL Editor. No hace falta volver a publicar la app.

# Decisiones del centro de mando · Entrega 1

Fecha: 26 de noviembre de 2026. Fer dictó 23 cambios mirando la app en vivo («Mando es poder»). Se construyen en cuatro entregas. Esta es la primera.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 50 | Semáforo de casting | Cada persona del casting recibe un veredicto: **Aprobado** (verde), **Backup** (ámbar) o **No admitido** (rojo). La luz prendida late y siempre lleva su nombre escrito. Decide el cliente, o el backend en su nombre; la productora lo ve al instante. Nadie se retira del casting: los botones «Reemplazar» y «Retirar» se cambian por «Actualizar foto» y «Editar ficha», y la persona queda guardada con su veredicto. El casting queda completo cuando nadie espera revisión y hay al menos una persona aprobada. |
| 51 | Mini ficha junto a la foto | Cada persona del casting lleva su mini ficha: edad, talla, estatura, contextura, tono de piel, color de ojos, nacionalidad, disponibilidad, habilidad, hobby, idiomas, experiencia, distrito, calzado, alergias y tatuajes visibles. Se llena al subir y se ve al lado de la foto, también para el cliente que aprueba. Los campos y sus opciones viven en `config/ficha-casting.json`. |
| 52 | Tipo de documento | La ficha de personal pide tipo y número: **DNI** (8 números exactos, no deja escribir más ni letras), **carnet de extranjería** (9 a 12 letras o números) o **pasaporte** (6 a 12). La persona se reconoce por tipo y número: volver a escribir el mismo documento trae su ficha. |
| 53 | Cargos con «Agregar otro» | La lista de cargos es más larga y va en orden alfabético. Su última opción siempre es «Agregar otro cargo». El cargo escrito se usa de inmediato en la ficha y queda **propuesto**: el backend lo aprueba en su pantalla y pasa al catálogo de toda la organización. Toda lista de la mini ficha también termina en «Agregar otro». |
| 54 | Continuidad y MANDO vivo | Después de «Registrar y sumar al evento» la pantalla ya no vuelve a cero: confirma, ofrece «Siguiente persona» y pregunta «¿A dónde quieres ir?» con las partes de la planificación. Lo mismo al subir al casting. Las tarjetas llevan una luz que recorre su filo, el botón principal respira y los semáforos laten. Quien pide menos movimiento en su teléfono ve todo quieto. |

## Supuestos

- **Quién da el veredicto:** el cliente, igual que las demás aprobaciones; el backend puede marcarlo en su nombre. La productora sube y corrige, pero no decide.
- **Datos personales:** el documento y el teléfono siguen visibles solo para los niveles 1 y 2. El cliente ve foto y mini ficha de su propio evento, nunca el documento.
- **Listas largas:** solo las primeras tarjetas de cada lista llevan la luz en movimiento, para no cansar al teléfono.
- **Proyectos ya instalados:** ejecutar una vez `supabase/migrations/20261209000016_casting_ficha_documento_cargos.sql` en el SQL Editor.
- **Pendiente en las siguientes entregas:** banco de talentos con importación de CSV, cadena de mando con visibilidad por jerarquía, logos de marca y agencia, minuto a minuto exportable y cierre con People Experience.

# Decisiones del centro de mando · Entrega 2

Fecha: 26 de noviembre de 2026. «No estamos trabajando para un evento, estamos almacenando.»

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 55 | Banco de talentos | La base de personas de la organización es ahora un banco de talentos que sirve para todos los eventos. Cada persona se reconoce por tipo y número de documento: al volver a escribirlo, vuelve con su foto y su mini ficha, y lo nuevo se suma a lo que ya había. Se ordena por categorías (anfitriona, promotora, modelo, host, animador, locutor, personaje, actor) y la productora puede agregar otras. Tiene buscador por nombre, documento, talla o habilidad. Las categorías viven en `config/banco-talentos.json`. |
| 56 | Del banco al casting | Cada persona del banco tiene el botón «Sumar al casting»: entra al casting del evento con su foto y su ficha, lista para el semáforo del cliente. Una persona entra una sola vez por evento. |
| 57 | Ingresar e exportar listas | «Ingresar CSV» recibe la lista de una castinera. Lo mínimo es nombre y apellido; edad, talla, documento, celular y categoría entran si la columna se llama así. Antes de ingresar, MANDO muestra cuántas personas entran y qué filas no, con el motivo. Volver a subir la misma lista no duplica a nadie. Límite: 500 personas por lista. «Exportar a Excel (CSV)» baja todo el banco. |
| 58 | Autorización de datos | El banco guarda datos personales (documento, foto, tono de piel). Para registrar a alguien nuevo o ingresar una lista hay que confirmar que la persona autorizó guardar sus datos; queda anotado quién lo confirmó y cuándo. |

## Supuestos

- **Quién ve el banco:** solo el productor general y el productor de campo (niveles 1 y 2). El cliente ve la foto y la mini ficha de quienes están en el casting de su evento, nunca el documento ni el celular. Lo decide la base de datos, no solo la pantalla.
- **Sin documento:** una persona importada sin documento se reconoce por su nombre exacto. Conviene completar el documento después.
- **Exportación segura:** lo que empieza con `=`, `+`, `-` o `@` se exporta como texto, para que Excel no lo ejecute como fórmula.
- **Excel directo:** por ahora la lista entra y sale en CSV, que Excel abre y guarda. Leer archivos `.xlsx` queda para después.
- **Proyectos ya instalados:** ejecutar una vez `supabase/migrations/20261210000017_banco_de_talentos.sql` en el SQL Editor, después de la migración 16.

# Decisiones del centro de mando · Entrega 3

Fecha: 26 de noviembre de 2026. «Mando es poder»: un mando central, sus submandos y lo que ve cada uno.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 59 | Cadena de mando | Cada persona del equipo tiene un área, un mando al que reporta y una visibilidad. El backend arma toda la cadena; el productor de campo suma y ordena a sus submandos (coordinación y técnicos), que quedan bajo su mando. La pantalla «Cadena de mando» muestra el árbol y cuánta gente tiene conectada cada mando, contando a toda la que cuelga de él. El mando al que alguien reporta tiene igual o mayor jerarquía y no se pueden cerrar círculos. Cada cambio queda en la bitácora. |
| 60 | Visibilidad por persona | Hay tres alcances: **Todo el evento**, **Solo su área** y **Solo lo suyo**. Si nadie dice otra cosa: productores, todo; coordinación, su área; técnicos y proveedores, lo suyo. Un submando ve las actividades de su área, las que tiene a su cargo y los hitos del evento; de alertas, evidencias, bitácora y cambios, solo lo de esas actividades y lo que hizo él. Nunca ve presupuesto, casting, banco de talentos, citados, avisos al cliente ni documentos de otros. Lo decide la base de datos, no la pantalla, y tampoco puede marcar ni pedir cambios sobre actividades que no ve. Los productores (niveles 1 y 2) siempre ven todo. |
| 61 | Marcas del evento | El backend carga las marcas del evento: del cliente, de la agencia y de la productora, con su logo oficial (PNG, JPG o WebP, hasta 2 MB) o solo el nombre. Aparecen junto al nombre del evento para todo el equipo y para el cliente. MANDO no trae logos de terceros: los sube quien tiene derecho a usarlos. |
| 62 | Modalidad: tercerización | El evento se marca como directo con el cliente, de agencia o **tercerizado**, con el nombre de la agencia. La etiqueta se ve junto al nombre del evento. |
| 63 | Cambios de emergencia | Un cambio cerca del evento (persona, proveedor, horario, locación u otro) se registra con una línea y su detalle. El servidor lo clasifica con la hora del evento: con tiempo, **48 horas**, **24 horas** o **último minuto**, y levanta una alerta cada vez más alta. No se edita ni se borra y queda en la bitácora. Lo reportan producción y coordinación. |
| 64 | Staff de mando y lista de ingreso | La misma pantalla resume el Staff de mando (mandos y personas en campo) y exporta la **lista de ingreso** para el local: «MANDO · nombre del evento · Participantes», numerada, con nombre, documento, cargo y estado del documento; completa o por cargo. El responsable de un documento del expediente es quien lo sube, salvo que se haya asignado antes a otra persona. |

## Supuestos

- **Último minuto** es a 2 horas o menos del inicio, o con el evento en marcha. Entre 2 y 24 horas es «24 horas»; entre 24 y 48, «48 horas». Si Fer prefiere otros cortes, se cambian en la función `report_emergency_change`.
- **Lista técnica y locación** las sigue viendo todo el equipo: un técnico las necesita para trabajar.
- **Archivos:** antes cualquier persona del equipo podía abrir cualquier archivo del evento si conocía su ruta. Ahora un submando abre solo las evidencias que ve, los documentos que le tocan y los logos.
- **Miembros que ya estaban** conservan visibilidad completa: nada cambia para ellos hasta que el backend lo decida.
- **Pendiente:** reasignar el responsable buscando a la persona por su documento (hoy se elige por nombre), el estado de EPP por persona en la lista de ingreso y el filtro de la lista por área.
- **Proyectos ya instalados:** ejecutar una vez `supabase/migrations/20261211000018_cadena_de_mando.sql` en el SQL Editor, después de las migraciones 16 y 17.

# Decisiones del minuto a minuto y el cierre · Entrega 4

Fecha: 26 de noviembre de 2026. Que el evento se explique solo: qué cambió, por quién, qué salió increíble y qué no.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 65 | Origen de cada cambio | Al pedir un cambio a la hoja de ruta se elige de dónde viene: **pedido del cliente**, **producción** o **eventualidad**. Lo marca quien pide el cambio; producción (niveles 1 y 2) puede corregirlo después. El cierre cuenta los cambios por origen. |
| 66 | Nuevo minuto a minuto | Cada cambio aplicado guarda una versión nueva del minuto a minuto, numerada (la 1 es el plan publicado), con su origen y su motivo, y lo anota en la bitácora. Las versiones no se editan ni se borran. La pantalla «Minuto a minuto» muestra la versión vigente, se guarda como PDF, se envía por WhatsApp o se copia como texto, y lista el historial. Las versiones las lee quien ve todo el evento. |
| 67 | Momento wow y eventualidad | En «Hoy» hay dos botones de un toque. **Momento wow** abre la cámara y guarda la foto: la ve el cliente. **Eventualidad** pide una línea de lo que pasó: se queda con el equipo. Los dos quedan marcados, con hora del servidor, en evidencias y en la bitácora, y aparecen en el cierre. |
| 68 | People Experience | El cierre muestra un índice de 0 a 100 con seis factores y el dato de cada uno: puntualidad, cumplimiento, estabilidad del plan, anticipación, respuesta a las alertas y satisfacción del cliente. Un cambio pedido por el cliente pesa menos que uno de producción; un cambio de último minuto pesa más que uno con tiempo. Lo que no tiene datos no cuenta. Pesos, tolerancia y lecturas viven en `config/people-experience.json`. Son solo números, sin nombres, y los ve producción (niveles 1 y 2). Junto al índice: staff de mando, personal de campo, versiones, mejores momentos y eventualidades. |
| 69 | Brief largo, con sinopsis y documento | El brief admite hasta 10 000 letras, con contador. Se agrega una **sinopsis** (hasta 600 letras), que es lo primero que lee cada persona, y un **documento adjunto** que abre todo el equipo. Al corregir el brief el documento se conserva si no se adjunta otro. |

## Supuestos

- **A tiempo** es empezar hasta 10 minutos después de la hora del plan publicado. Se cambia en `config/people-experience.json`.
- **Cambios ya aplicados** antes de esta entrega quedan «sin clasificar» y no tienen versión guardada: el historial empieza con el siguiente cambio.
- **La app del teléfono** todavía no pregunta el origen: sus cambios entran «sin clasificar» y producción los clasifica después.
- **Sinopsis con IA:** por ahora la escribe el backend. Generarla sola y resumir un documento largo necesita una llave de IA que carga Fer en Vercel; queda pendiente.
- **Videos cortos para redes** a partir de los momentos wow: pendiente, depende de un servicio externo.
- **Proyectos ya instalados:** ejecutar una vez `supabase/migrations/20261212000019_minuto_a_minuto_y_experiencia.sql` en el SQL Editor, después de la migración 18.

# Decisiones de «Mis eventos» · Señales

Fecha: 26 de noviembre de 2026. Pedido de Fer al revisar la app publicada.

| # | Decisión | Qué se decidió |
| --- | --- | --- |
| 70 | Cuadros de señal | En «Mis eventos» el logo va más grande y la pantalla se nombra una sola vez. El estado del evento es un cuadro de señal con un pulsador que late siempre mientras el evento no esté cerrado: **programado en verde**, en vivo en rojo, borrador en hielo y cerrado en gris. El rol (Backend, Productor) es un cuadro más grande con filo de luz: amarillo para Backend, hielo para Productor. La fecha va en blanco con luz y las horas en naranja neón. Quien apaga el movimiento en su teléfono ve lo mismo, quieto. |
| 71 | Hoy empieza por la planificación | Mientras la planificación esté incompleta, «Hoy» abre con ella: el semáforo y las cinco piezas, cada una con entrada directa y en el orden que se quiera. El timeline (ahora, sigue y etapas) baja al final hasta que se desbloquea. En la cabecera el reloj, la fecha y la etapa van grandes para leerse en el iPhone. «En línea» es un cuadro de señal que parpadea con la norma del semáforo: verde en línea, amarillo conectando, rojo sin conexión. |
| 72 | Hora del evento | Al crear un evento la torre elige su hora: Lima, Colombia, Ecuador, Argentina, Chile, Bolivia, Brasil, México, Panamá, Miami y Nueva York o España. La lista vive en `config/zonas-horarias.json`. La fecha y la hora que se escriben al crear el evento se entienden en esa zona y todo el equipo ve el reloj del evento así. Los eventos ya creados conservan su hora; cambiarla después queda pendiente. |
| 73 | Tablero vivo | La luz que recorre el filo de las tarjetas va más lenta y más suave, sin destello blanco. Las piezas de la planificación se encienden y sobresalen al presionarlas, con un sonido corto que sube al tocar y baja al soltar; el sonido se genera en el teléfono y suena bajo. El avance es una línea de 20 LEDs: los apagados se ven de fondo y se encienden de rojo a verde conforme se completa, y el siguiente LED late. «En rojo · falta lo mínimo» parpadea. Quien apaga el movimiento ve lo mismo, quieto. |
| 74 | Tope de los documentos | La fecha tope de los documentos no es el día del evento: lo que se pide antes del evento vence, como máximo, **48 horas antes** de la hora clave. La base rechaza un plazo dentro de esas 48 horas y un documento nuevo sin fecha nace con el tope. Los documentos de después del evento (facturas, cobranza) conservan su plazo. El número vive en `config/expediente.json` y viaja con el evento. El expediente muestra un reloj grande con la cuenta regresiva y, al entrar, un aviso «No olvides: te quedan N días». |
| 75 | Declaración jurada | Para subir un documento o escribir un dato hay que aceptar la declaración jurada: quien lo sube declara que es verdadero, que tiene validez legal y que lo verificó, y es la única persona responsable. Sin esa aceptación la base no lo guarda. Queda registrado quién lo visó y cuándo, y se anota en la bitácora. El texto vive en `config/expediente.json`. |
| 76 | La línea legal no se quiebra | Los niveles 1 y 2 asignan al responsable de un documento. Una vez asignado, **solo esa persona lo sube** y **solo el backend puede cambiarla o quitarla**; el cambio queda en la bitácora con quién era y quién es. Sin responsable asignado, el responsable es quien lo sube. |
| 77 | La presión se anota | MANDO anota solo en la bitácora cuando a un documento pendiente le quedan 15, 7, 3 y 2 días, y otra vez cuando vence, con su responsable (o «aún no tiene responsable»). Una sola anotación por umbral. Los días viven en `config/expediente.json`. |
| 78 | La mesa: las cinco piezas a la mano | Dentro de la planificación y de cada pieza (Legal, Personal, Técnico, Presupuesto, Aprobaciones) hay una barra fija con las cinco, para pasar de una a otra sin salir. La flecha de la cabecera vuelve a «Hoy» del mismo evento; solo desde «Hoy» sale a Mis eventos. |
| 79 | Expediente como fortaleza | Cabecera «Tienes el mando: no importa qué documento llega primero, pero todos deben quedar visados». Cada categoría (Seguridad, Permisos, Proveedores, Logística, Administración, Eventualidades) lleva título grande y su color de acento. Los botones tienen volumen: bajan y se encienden al presionarlos, con sonido. |
| 80 | Último minuto | En «Hoy», en lugar de las acciones rápidas, hay un botón grande **Último minuto**. Se elige qué llegó (nuevo permiso o documento, cambio en el personal, pago a cuenta de un proveedor, cambio técnico, otra cosa), se cuenta en una línea y se adjunta el comprobante si lo hay. Queda en la bitácora marcado como «Último minuto» y solo lo ve el equipo. Los tipos viven en `config/ultimo-minuto.json`. Evidencia, Cambio, Alerta, Momento crítico, Momento wow y Eventualidad pasan al bloque del timeline, que se abre con la planificación completa. |
| 81 | Red flags a la vista | «Hoy» muestra las red flags (nivel 4 o más) en un bloque rojo con título grande, banderas en movimiento y parpadeo. Lo que está en ámbar (niveles 2 y 3) va en «Verifica · te queda poco tiempo». Debajo, la cuenta regresiva al evento y los puntos del brief (la sinopsis en frases cortas; con la IA conectada, aquí irá su lectura). |
| 82 | La red flag va primero | En «Hoy» lo primero que se ve es el bloque de red flags, antes de la planificación. Cada una muestra su bandera y el nombre de lo que falta (Plan de seguridad, Permiso municipal, EPP) en grande; el motivo («No negociable · sin documento») va al pie, como etiqueta. |
| 83 | Evento personalizado | En «Crear evento» hay un séptimo tipo, **Personalizado**. El productor general le pone nombre y marca componentes de un catálogo de 34 en 7 bloques (base del proyecto, entorno, estructuras y montaje, talento y personal, importaciones y exportaciones, transporte y almacén, producto y experiencias), en `config/personalizado.json`. Cada componente dice a qué áreas deriva (legal, logística, transporte, personal y talento, técnico, presupuesto, aprobación del cliente, seguridad) y trae sus documentos al expediente, sus ítems técnicos, sus grupos de aprobación, sus cargos, sus piezas del timeline, sus no negociables y sus partidas de presupuesto. Antes de crear se ve «Así se deriva» con LEDs por área. El tamaño sale solo: un componente pesado (recinto masivo, estructuras, gira, talento internacional, importación, internamiento, pirotecnia) u 8 componentes es Mayor; 3 o más, Medio. Usa la misma función de la base que los demás tipos, sin migración. Los documentos usan las 6 categorías del expediente y respetan el tope de 48 horas. Los trámites son referencias para Perú (SUNAT, Migraciones, DIGESA, SUCAMEC, MTC, APDAYC): el productor general ajusta lo que aplique. |
| 84 | Tipos personalizados guardados y lectura del brief | Al crear un evento personalizado, «Guardar este tipo para reusarlo» (marcado por defecto) lo guarda en la organización (`custom_event_types`, migración 21). Solo los administradores de la organización lo ven, lo guardan (`save_custom_event_type`, mismo nombre = se actualiza) y lo borran (`delete_custom_event_type`, con un segundo toque «¿Borrar?»). Los eventos ya creados no cambian: llevan su copia. En el armado, «Tus tipos guardados» los carga con un toque. El brief se escribe dentro del armado y «Leer el brief y marcar» marca los componentes cuyas palabras clave aparecen (`palabras` en `config/personalizado.json`) y dice qué palabra disparó cada uno; es la base sin IA, y la IA usará la misma forma cuando esté conectada. Si la migración 21 aún no corre, crear eventos sigue funcionando: solo no aparecen los tipos guardados. |
| 85 | La IA de MANDO | La IA corre solo en el servidor (`apps/web/src/lib/ai.ts`, SDK oficial de Anthropic, modelo `claude-opus-5-5` con esfuerzo bajo y respaldo automático si el modelo declina). La clave vive en Vercel como `ANTHROPIC_API_KEY` y nunca llega al navegador. Solo el productor general (administrador de la organización) la usa. Dos botones: **«Escribir la sinopsis con IA»** en el brief (lee el brief, el objetivo y los asistentes aunque aún no estén guardados; la sinopsis queda en el campo para revisarla antes de guardar) y **«Leer el brief con IA y marcar»** en el evento personalizado (elige componentes del catálogo con una razón corta; solo acepta claves que existen; además suma lo que el brief nombra con palabras clave del catálogo, por si la IA lo pasó por alto). Cada pedido usa una respuesta JSON con forma fija. Sin clave, o si la IA falla, la lectura del brief vuelve a las palabras clave y lo dice. El brief se trata como información, nunca como instrucciones para la IA. Sin migración. |
| 86 | Cuéntame tu brief (por voz) | En el evento personalizado, un botón rojo de micrófono que late, **«Cuéntame tu brief»**. El productor habla y ve en vivo lo que el navegador entiende (dictado del propio navegador en español de Perú: Chrome en computadora, Safari en iPhone; el audio no pasa por MANDO, solo el texto). Al tocar de nuevo, la IA (`briefFromVoice`) ordena el dictado en un brief claro sin inventar datos, propone el nombre del tipo (solo si está vacío) y marca los componentes con su razón, más los que el dictado nombra con palabras clave. Todo queda para revisar antes de crear. Sin IA, el dictado queda tal cual y se marca por palabras. Si el navegador no permite dictar, lo dice y sugiere el micrófono del teclado. El movimiento respeta «reducir movimiento». Sin migración. |
| 87 | Revisión del brief en rondas | Debajo del brief del evento personalizado aparece «Revisión con tu equipo o el cliente». **Enviar por WhatsApp** abre WhatsApp con el brief y la pregunta de qué falta, qué sobra o qué no se entendió; **Copiar el brief** lo deja listo para correo o chat. En «Lo que te respondieron» el productor pega el texto (o la transcripción del audio de WhatsApp) o lo dicta con el micrófono. **Corregir el brief con esto** manda brief + respuesta a la IA (`reviseBrief`): reescribe el brief completo sin inventar, lista qué cambió y qué componentes sumar o quitar (solo claves del catálogo), y se puede repetir en rondas. El borrador (nombre, brief y componentes) se guarda solo en ese navegador hasta crear el evento, porque la revisión puede tomar horas; se recupera al volver a elegir Personalizado. Subir el archivo de audio de WhatsApp directo queda pendiente: necesita un servicio de transcripción aparte. |
| 88 | Subir audios de WhatsApp | El productor sube la nota de voz (.opus, .m4a, .mp3 y otros, hasta 4 MB, unos 30 minutos) en dos lugares: **«O sube un audio de WhatsApp con la idea»** junto a «Cuéntame tu brief» (el texto va a `briefFromVoice`), y **«Subir el audio que te mandaron»** en la revisión (el texto se escribe en la caja y la IA corrige el brief de una vez). La transcripción la hace OpenAI (`whisper-1`, español; se puede cambiar con `OPENAI_TRANSCRIBE_MODEL`) desde el servidor (`apps/web/src/lib/transcribe.ts`, `transcribeAudio`); la clave vive en Vercel como `OPENAI_API_KEY`. Solo el productor general la usa. Las acciones del servidor aceptan hasta 4,5 MB. El audio no se guarda: solo se transcribe. |
| 89 | Brief procesado por la IA, recomendaciones y Excel para cotizar | En el brief del panel ya no se «carga»: se escribe o dicta el **brief**, se suma **«Corrección o algo adicional»** (con micrófono y audio) y **documentos complementarios** (noticias, notas policiales, directivas; PDF y fotos los lee la IA). **Procesar** (`processBrief`): la IA busca en internet lo que hay que verificar (local, permisos, aforo, noticias; herramienta de búsqueda web del servidor, con fuentes), lee los documentos y devuelve el brief reescrito con la estructura de la industria (lo sugerido queda marcado «sugerido por IA»), la sinopsis, el objetivo, el aforo y de 3 a 10 **recomendaciones: posibles puntos ciegos** con nivel y fuente. El productor marca «Leí…» y elige **Modificar** (el brief vuelve al campo) o **Continuar** (`continueWithBrief`: guarda una nueva versión con `set_brief` y `accept_brief_recommendations` deja en la bitácora que leyó y aceptó la lista). Mientras lee, MANDO ya arma el **desglose para cotizar** (`buildQuoteBreakdown`, tres pedidos en paralelo por grupos de rubros de `config/desglose.json`, 100 a 150 ítems con cantidad, días y criterio de cálculo) en Excel: hoja Desglose con total por fila, hoja **Resumen** con subtotal por rubro, fee e IGV ajustables, y una hoja oculta con el original. El productor recorta el Excel y lo **sube para revisarlo** (`reviewQuoteExcel`): MANDO compara con el original (qué quitó, qué cambió de cantidad, qué sumó) y la IA avisa omisiones y cantidades que no cuadran; se descarga con una hoja «Revisión IA». **Exportar el brief en Word** (`exportBriefDocx`). Migración 22: `brief_documents` (lee el equipo; escribe `add_brief_document`, solo backend), `can_read_brief_file` incluye esos documentos, y `accept_brief_recommendations`. La página del panel admite hasta 300 s por pedido. |
| 90 | Excel de cotización por país, con equivalencia en dólares | El Excel elige el país según la zona horaria del evento (`config/paises.json`: Perú, Argentina, Colombia, México, Chile, Ecuador, Bolivia, Brasil, Panamá, Estados Unidos y España). En la hoja **Resumen** el país es una lista desplegable: al cambiarlo cambian la moneda, el impuesto y el tipo de cambio, y cada total muestra su equivalente en US$. El tipo de cambio del día viene de un servicio público sin clave (`lib/fx.ts`, se refresca cada 6 horas) y, si falla, usa el de referencia del archivo de países; la hoja **Países** se puede editar. Para que el Excel nunca se vea roto, ninguna fórmula usa rangos fijos: los subtotales buscan por nombre de rubro en columnas completas y se apoyan en dos columnas ocultas (M y N). Probado en LibreOffice llenando precios, borrando una fila, borrando un rubro entero, vaciando un precio y cambiando de país: cero errores. Portada MANDO con indicadores, al estilo de los presupuestos de producción audiovisual. |
| 91 | Cargos agrupados por mando y aviso «con copia» al invitar | La lista de cargos del formulario de invitación ya no usa el menú del sistema (no se puede ordenar ni pintar): ahora agrupa por mando con separadores, tres puntitos y un color por bloque (**Producción** dorado, **Coordinación** celeste, **Técnica y proveedores** verde, **Cliente** gris), con resaltado al pasar el mouse y teclado. Nuevo campo **«Con copia»**: varios correos separados por coma que reciben solo un aviso de a quién se nombró, con qué cargo y en qué evento; no entran a MANDO. «Correo» acepta una sola persona y lo dice si se pegan varias. Los correos salen **directo del buzón de MANDO** por SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` en Vercel, `lib/mail.ts`), sin abrir Mail ni Outlook: al «Dar el mando» se envía la invitación a la persona y el aviso a los con copia (en copia oculta), y el botón «Enviar por correo» de cada invitación pendiente la reenvía. El buzón de MANDO recibe copia oculta de todo como acuse. Si el buzón no está conectado, se vuelve a lo de antes: se abre el correo propio con el texto listo. Lógica en `packages/core/src/invite-copy.ts` con pruebas. |
| 92 | Red flags vivas y no negociables juntos | En Alertas, las alertas de no negociables van juntas bajo un título rojo grande **«Activas · No negociables»** con un punto que parpadea y el conteo; la tarjeta ya no repite «No negociable» (dice «Sin documento: …»). Toda red flag abierta (nivel más alto) tiene fondo rojo bajo que late despacio, porque está viva. Solo pantalla: el texto guardado en la base y en la bitácora no cambia. |
| 93 | Red flag de documento: se resuelve adjuntando, la IA da el pase, y modo diseño | «Reconocer» se cambia por **«Necesito más tiempo»** (30 min a 4 h, `ack_alert_with_time`): la bitácora anota a qué hora se comprometió. Una alerta de documento ya no se «marca resuelta»: **Resolver** abre la carga del documento (PDF, foto o captura) con declaración jurada (fidedigno, parte de la producción, se regulariza en horas, única persona responsable) y pop-up «Adjuntado». La **IA de MANDO revisa** el documento (`reviewRequirementDocument`): si es lo que se pide, si se lee, si está vigente el día del evento (DNI o CE vencido, pólizas, emisión anterior al evento, foto que no corresponde) y da el pase; si está vencido, no corresponde o no se lee, `record_document_review` lo deja en la bitácora y el documento vuelve a pendiente, con lo que la red flag se enciende otra vez. Alertas agrupadas en **«Activas · Red flag»** (rojo) y **«Activas · Vencidas»** (ámbar); el título muestra solo el documento. **Modo diseño** (`events.design_mode`, `set_design_mode`, solo backend): pausa las alertas automáticas y el candado de planificación para recorrer el evento con casillas en blanco; «Listo, activa» lo apaga y MANDO vuelve a vigilar de inmediato. Migración 23. |
| 94 | Reportar alertas por audio y levantarlas solo con evidencia | «Reportar un problema» se hace por audio: un botón graba «¿Qué pasa?», luego «Detalle», y después las respuestas (dictado del navegador o audio de WhatsApp, `transcribeForEvent`). Tras cada audio la IA de MANDO (`interpretAlert`) contesta al estilo WhatsApp con el nombre de quien reporta (felicita si es informativo, pregunta por el backup o por qué sigue el retraso) y llena la ficha: qué pasa, detalle, nivel, actividad y **reemplazo o plan B**, que se corrige antes de «Levantar alerta». Al levantarla, MANDO responde según el nivel. En cada alerta abierta: **«Necesito más tiempo»** con plazo, un audio corto que queda como nota en la alerta y en la bitácora (en Atención: «¿Por qué sigue el retraso?»), y **«Levantar alerta»**, que exige adjuntar una evidencia (captura del WhatsApp del cliente o foto), contar cómo se resolvió (escrito o por audio) y dar la palabra. La IA lee la captura y, si no respalda nada, no la acepta; su lectura queda en la bitácora. Migración 24: `resolve_alert` no deja resolver sin una evidencia con archivo registrada en la alerta y anota «X responde por lo que informa». Aviso fijo: todo productor es responsable de lo que informa; MANDO filtra procesos, no es abogado ni fiscalizador ni avala a nadie. |
| 95 | Mando de marca, logo del cliente en cada evento y pedidos especiales | Cada organización firma su mando: «MANDO Momentum», «MANDO Circus». `organizations` suma `brand_name` (lo que acompaña a MANDO), `parent_name` (el grupo, por ejemplo McCann Erickson) y `logo_path` (cubo privado, `org/<organización>/logo/`, PNG/JPG/WebP, lo sube solo quien administra y lo lee quien ve la organización). La cabecera muestra el logo MANDO más grande y, al lado, la placa de la agencia (`MandoLockup`) en «Mis eventos» y en el panel. Cada tarjeta de «Mis eventos» muestra abajo a la derecha la marca del cliente (la primera marca «cliente» del evento con logo; sin marca cargada, el nombre del cliente). Pedidos especiales (`organization_requests`): lo que cada mando quiere distinto se registra, se cotiza y se activa (pedido, cotizado, aprobado, activo, descartado) y queda marcado si se cobra; solo lo ve y lo cambia quien administra la organización y nada se borra. Supuesto: mientras no exista un rol «dueño de MANDO», el estado lo cambia el administrador de la organización. Migración `20261218000025_mando_de_marca.sql`. |
| 96 | Foto, avatar con IA, modo avatar, modos de pantalla e ícono de voz | Cada persona tiene su foto (`profiles.photo_path`): la sube ella o el backend de un evento donde es parte del equipo (`can_set_photo_of`, `set_profile_photo`); el cliente no. Desde su foto crea su avatar con IA (servicio de imágenes de OpenAI, `lib/avatar.ts`, estilos Héroe 3D, Cómic y Pixel, `set_my_avatar`) y elige si se muestra la foto o el avatar; el avatar lo decide solo ella. Archivos en `perfil/<persona>/` del cubo privado, visibles para quien puede ver a esa persona. La cara (hexágono, `Cara`) aparece en la cabecera, en el saludo del evento y en el equipo del panel; tocarla abre «Mi perfil» (`/perfil`). Modo avatar: con 2 minutos sin tocar la pantalla del evento aparece el avatar flotando con el reloj, lo que viene y las alertas abiertas; un toque vuelve, y una alerta nueva lo rompe al instante. Modos de pantalla Neón, Sol (fondo claro, contraste máximo, sin brillos, para exteriores) y Sobrio (oscuro, colores calmados, sin brillos): `profiles.display_mode` + cookie `mando-modo` + `html[data-modo]`; el logo cambia a su versión para fondo claro en Sol. Un disparador impide cambiar foto, avatar o modo sin las funciones. Ícono de voz nuevo: onda de cinco barras en hexágono que respira en reposo y baila al grabar. Migración `20261219000026_foto_avatar_y_modos.sql`. |
| 97 | Momento crítico propio | Al abrir un momento crítico, además de las plantillas, la lista trae «Otro · crear mi propio momento»: nombre, preguntas para el productor (una por línea, hasta 12) y lo que promete el proveedor (una cosa por línea, cada una con su casilla de «Lo que prometió»). «Sugerir preguntas con IA» (`suggestMomentQuestions`) propone 4 a 7 preguntas y 2 a 4 compromisos solo con el nombre; la persona las corrige antes de abrir. Se guarda con `template_key = 'otro'` usando la misma función `create_moment`: no hay cambio en la base. Pendiente: guardar plantillas propias para reutilizarlas en otros eventos. |
| 98 | Crear nuevo backend | En el panel, «Crear nuevo backend» (nombre y correo) suma a otra persona con el mismo poder del administrador: crear eventos, armar equipos e invitar. Se guarda una invitación a la organización (`org_invitations`, `invite_org_admin`); con ella el correo puede pedir su código (`invitation_pending`) y al entrar queda como administrador (`claim_org_invitations`). Si ya tiene cuenta, queda al instante; una cuenta bloqueada no puede volver. Le llega un correo desde el buzón de MANDO y el mensaje se puede copiar para WhatsApp. La lista muestra quiénes tienen el mando (`org_admins`) y las invitaciones pendientes, que se pueden retirar. Para ser backend de un solo evento sigue siendo el cargo «Productor general» dentro del evento. Migración `20261220000027_nuevo_backend.sql`. |
| 99 | Un solo brief por evento | El brief que se escribe o dicta al crear el evento se guardaba solo en `briefs` (fuente cruda) y la pantalla «Brief del evento» y la bienvenida del equipo leen `event_briefs`. Un trigger copia el primer brief a `event_briefs` como versión 1 (sin pisar uno ya cargado) y lo anota en la bitácora; los eventos existentes lo reciben una vez desde su brief de creación. Migración 28. |
| 100 | Ordenar, ocultar, bloquear y eliminar eventos | Cada tarjeta de «Mis eventos» tiene la casilla «Opciones». Cualquiera pone su prioridad (Alta, Media, Baja: la lista se ordena por prioridad y después por fecha) y oculta el evento solo de su lista (`event_members.priority`, `hidden_at`, `set_my_event_view`); los ocultos quedan plegados abajo. Solo el productor general: «Bloquear evento» por crisis o por actualización, con nota opcional (`set_event_block`): la tarjeta se pone roja con el motivo y nadie más del equipo entra hasta que la desbloquee. «Eliminar evento» con motivo (crisis, actualización, cancelado, duplicado, era de prueba; `set_event_archived`): sale de la lista de todos y va a la «Papelera», desde donde se restaura. No se borra de verdad porque la bitácora no se borra; cada bloqueo, eliminación y restauración queda en la bitácora. Supuesto: el bloqueo se aplica en las pantallas, no todavía en cada función de escritura. Migración `20261222000029_orden_bloqueo_y_papelera.sql`. |
| 101 | Lógica única: chequeo de piezas | La base se instala a mano en el SQL Editor y no guardaba qué migraciones tenía. `mando_check()` dice, de la 1 a la 30, si cada pieza está instalada (busca una tabla, columna o función propia de cada migración). El Panel muestra un aviso con las piezas que faltan; si la base no tiene ni el chequeo, avisa que falta la pieza 30. Migración `20261223000030_logica_unica.sql`, que reemplaza el PR 30 (bloqueo y papelera en el servidor). |
| 102 | Quién es backend | El backend es una persona de la organización (administrador), no un cargo del evento. Dentro del evento los cargos son Productor general, Productor de campo, Coordinación y Técnicos; el cliente solo entra a MANDO Express. Un backend ve todos los eventos de su organización con el mismo poder: al nombrarlo entra a todos los eventos que ya existen, y cada evento nuevo suma a todos los backends de la organización (disparadores `organization_members_admin_events` y `events_add_org_backends`, con una carga única para los eventos actuales). |
| 103 | El ciclo del evento lo lleva el reloj | Un evento programado pasa a **En vivo** solo a su hora de inicio y se **cierra solo 12 horas después del final** (`_sync_event_status`, lo corre el reloj de reglas cada minuto y también al abrir las alertas). El backend puede **«Empezar ahora»** (`start_event`) y **«Reabrir evento»** (`reopen_event`); un evento reabierto ya no se cierra solo. La lista de eventos muestra una sola fase calculada en la base (`my_event_phases`): En planificación (con lo que falta), Listo, En vivo, Cerrado, Bloqueado o En la papelera. El servidor ya no deja escribir en un evento cerrado, en la papelera o bloqueado (salvo el backend en el bloqueado). |
| 104 | Documentos que no nacen vencidos | Si un documento se crea cuando ya pasó su plazo normal, su plazo pasa a 48 horas desde que se creó y queda marcado **«Urgente»** (`event_requirements.urgent`). Los pendientes de eventos ya creados que nacieron vencidos se corrigen una vez y se cierran sus alertas «Documento vencido». |
| 105 | El cliente ve el minuto a minuto | Desde MANDO Express, «Ver el minuto a minuto» muestra las actividades que la producción marcó visibles para el cliente, solo lectura, sin áreas, costos ni historial de versiones. |
| 106 | Casting aprobado y desglose guardado | Al aprobar a alguien en casting pasa solo al personal del evento con su rol (`_casting_to_personal`). El desglose para cotizar que arma la IA ya no se pierde: el Excel queda en el evento y los ítems en `event_breakdowns` (`save_breakdown`); en Presupuesto, **«Pasar al presupuesto»** (`apply_breakdown_to_budget`) los vuelve partidas a costo 0, por cotizar, sin repetir las que ya pasaron. |
| 107 | Hoja de ruta desde el brief | En Backend, **«Proponer la hoja de ruta desde el brief»**: la IA lee el brief guardado y propone de 8 a 30 actividades con hora, duración, momentos clave y qué ve el cliente. El backend la revisa y, con **«Usar esta hoja de ruta»**, reemplaza la actual (`replace_route_from_proposal`), solo si ninguna actividad empezó; las que tienen evidencias o cambios se cancelan en vez de borrarse. |
| 108 | Una sola entrada de cambios y red flags por correo | «Último minuto» y «Cambios de emergencia» se juntan en **«Registrar un cambio»** (en Hoy y en Mando): se elige qué cambia (permiso, personal, pago, técnico, horario, locación u otro), se cuenta en una línea y se adjunta el comprobante. El servidor (`register_change`) pone la urgencia con la hora del evento (con tiempo, 48 h, 24 h, último minuto), levanta una alerta de nivel 1 a 3 y lo deja en la bitácora y en «Cambios registrados». Cada red flag (nivel 4 o más) manda un correo a la producción (niveles 1 y 2) desde el buzón de MANDO: la base llama a `/api/avisos` con una clave compartida (`AVISOS_SECRET` en Vercel; `avisos_url` y `avisos_secret` en `app_settings`). Sin clave no se manda nada. |
| 109 | La clave de los avisos vive solo en la base | La base genera sola la clave de los correos de red flag (`avisos_secret` en `app_settings`); nadie la escribe ni la copia a Vercel. `/api/avisos` le pregunta a la base con `avisos_key_ok` si la clave que llegó es la correcta (solo responde sí o no). Si `AVISOS_SECRET` está en Vercel, se usa esa. |
| 110 | Un evento cerrado se sigue pudiendo leer | El banco de talentos usaba el candado de «cambiar» para leer y su pantalla se caía en los eventos cerrados. Leer pide ser del equipo con nivel 1 o 2; cambiar sigue pidiendo el candado completo. |
| 111 | Empezar pide la planificación completa | «Empezar ahora» solo funciona con la planificación completa (o en modo diseño) y dice qué falta. A su hora el evento entra en vivo igual, porque ocurre, pero si falta algo levanta una red flag «El evento empezó con la planificación incompleta» con la lista. |
| 112 | Una sola fecha tope en el expediente | Si el evento se creó con poco tiempo, la fecha tope del expediente es la de los documentos urgentes (48 h desde que se crearon), no la de 48 h antes del evento, para que la pantalla no muestre dos plazos distintos. |
| 113 | Fechas y lecturas más claras | La hoja de ruta bloqueada muestra el plan en solo lectura; cada actividad de otro día dice su día. Varias alertas automáticas del mismo minuto salen en una línea de la bitácora. «Cambio» en Hoy pasa a llamarse «Mover hora» para no confundirlo con «Registrar un cambio». La app corre en São Paulo, junto a la base. El índice de People Experience no cuenta «Cumplimiento» hasta que empieza la primera actividad. |
| 114 | «Cambio de horario» en un solo paso | En «Registrar un cambio», «Cambio de horario» ya no manda a la hoja de ruta para completarlo: ahí mismo se elige la actividad, si se atrasa o se adelanta y cuántos minutos (5 a 60), con un porqué opcional. Al tocar «Mover y registrar» la actividad se mueve y arrastra a las siguientes (igual que «Mover hora»: `request_change` + `confirm_change`), y el cambio queda registrado con su urgencia y aviso a la cadena de mando (`register_change`). Si mover falla, no se registra nada. Sin cambio en la base. |
| 115 | Un solo aviso para los documentos por vencer | Los documentos que entran en su plazo ya no encienden una alerta cada uno: comparten una sola, «N documentos por subir» (o «Falta subir: …» si es uno), que se pone al día al subir, marcar «no aplica» o cambiar el plazo de cada documento, y se resuelve sola cuando no queda ninguno (`_sync_pending_docs_alert` y un disparador en `event_requirements`). «Documento vencido» y «No negociable sin documento» siguen siendo una alerta por documento. Las alertas «Falta subir» abiertas se juntaron una vez, con una línea por evento en la bitácora. Migración 33. |
| 116 | Bienvenida: «Pon tu cara en MANDO» | Después de «Gracias por sumarte», quien todavía no tiene foto ve un paso opcional con su cara (o sus iniciales) y dos botones: «Tómate una foto» (en el iPhone abre la cámara o la galería) y «Después». La foto es la misma de Mi perfil (decisión 96): ahí se cambia o se crea el avatar con IA. Quien ya tiene cara no ve el paso. Sin cambio en la base. |
| 117 | El reto a pantalla completa | En la bienvenida del productor, «Producción impecable. Buen People Experience.» ocupa casi toda la pantalla, en dos líneas grandes (la segunda en oro), antes de «Tomar el mando». El cliente sigue viendo su texto de siempre. |
| 118 | Etapas que se deslizan | En «Hoy», «Etapa X de N» ya no es solo una barra: las etapas son tarjetas que se deslizan con el dedo, el número cambia con la tarjeta a la vista, cada tramo de la barra lleva a su tarjeta y la pantalla abre en la etapa en curso. Cada tarjeta abre el Modo En Vivo en esa etapa (`/en-vivo?etapa=…`), con «Ir a lo de ahora» para volver. Una etapa ya hecha no muestra los botones de marcar. |
| 119 | Delegar con enlace de 48 horas | El productor elige pendientes (documentos del expediente y alertas abiertas; las alertas, solo niveles 1 y 2) y el nombre de quien los tramita. MANDO arma una imagen JPG con solo esas tareas y un enlace sin cuenta que vale 48 horas, y la comparte por WhatsApp desde el menú del iPhone. El tramitador ve solo sus tareas y sube cada archivo; llega al productor «Por aprobar» (alerta de nivel 2). Al aprobar, el documento entra al expediente bajo declaración jurada de quien aprueba, o la alerta se levanta con esa evidencia; la bitácora nombra a los dos. Se puede pedir corregir (el tramitador lo ve en su enlace) o anular el enlace. En Atención, Alertas y Expediente lo delegado dice «Delegado a X, vence HH:MM». La base guarda solo la huella de la clave del enlace. Migración 34. |
| 120 | Adjuntar el brief | Al crear un tipo de evento, junto a «Cuéntame tu brief» y al audio de WhatsApp está «O adjunta el brief: PDF, Word o captura». Un Word (.docx) o un texto se leen directo; un PDF o una captura (también foto del iPhone, que se achica a JPG en el teléfono) los lee la IA y copia el texto del evento tal cual. Ese texto sigue el mismo camino que el dictado: la IA lo ordena en el brief, propone el nombre y marca los componentes, y después «Leer el brief con IA y marcar» funciona igual. Hasta 4 MB por archivo; un .doc antiguo se pide como .docx o PDF. Sin cambio en la base. |
| 121 | Un solo nombre del evento | En la pantalla de crear evento ya no hay «Nombre de tu tipo de evento»: queda solo «Nombre del evento» (por ejemplo «Récord Guinness de marinera»). En un evento personalizado ese mismo nombre es el de su armado. «Tus tipos guardados» pasa a «Tus eventos guardados» y la casilla dice «Guardar este evento para reusarlo». |
| 122 | Código interno (orden de servicio) | Cada evento recibe al crearse un código `OS-AAAAMMDD-HHMM-NNNN` con la fecha y la hora de creación en hora de Lima y un correlativo. La hora la pone el servidor aunque se mande otra, y un candado en la base impide cambiar el código o la fecha de creación, ni siquiera desde el SQL Editor. Los eventos que ya existían recibieron su código en el orden en que se crearon. Sale en el panel y en el brief en PDF. |
| 123 | Cuentas oficiales del evento | Instagram, Facebook, TikTok y LinkedIn (este para eventos corporativos). Se escribe la cuenta con o sin @ o se pega el enlace del perfil; MANDO la deja limpia y muestra el enlace para revisarla. Sirven para monitorear y, en una versión siguiente, publicar los momentos wow. |
| 124 | Hora según cliente | Además de la hora del evento (hora de Lima u otra zona), se elige dónde está el cliente (Reino Unido, Colombia, California, Francia y otros 30 lugares). MANDO dice qué hora será para él, cuántas horas de diferencia hay, si ya es el día siguiente, y tiene en cuenta el horario de verano. Sale al crear, en el panel y en el PDF. |
| 125 | Dirección con mapa | Dirección del evento con «Ubicar en el mapa» (busca la dirección en OpenStreetMap, gratis y sin clave), «Estoy aquí» (ubicación del teléfono) o pegando el enlace de Google Maps o Waze. Con el punto se ve el mapa y los botones «Abrir en Google Maps» y «Abrir en Waze». |
| 126 | Referencias y brief en PDF | Junto al brief hay «Imágenes de referencia» y «Audios de referencia». Cada una lleva su número (Ref. 1, Ref. 2…) y una nota de qué tomar de ella; un audio se puede pasar a texto. Entran al brief y la IA las cita («según Ref. 2») al procesarlo. «Brief en PDF · Imprimir» arma una hoja con logo de MANDO: código, fecha y hora, hora del cliente, lugar, dirección, mapa, cuentas, brief, referencias y documentos. El PDF se guarda desde la ventana de impresión. El desglose de presupuesto en PDF queda para la segunda parte. |
| 127 | Panel más vivo | En las pantallas del panel (crear evento, panel del evento) los recuadros, campos y botones se redondean; atrás corre un circuito electrónico casi invisible que sube despacio y cambia de densidad entre 2 % y 4 %; los botones principales respiran y una luz suave los cruza de vez en cuando. Quien pide menos movimiento en su teléfono ve todo quieto. La operación en vivo conserva su corte. |
| 128 | Qué se imprime | Cada componente del evento personalizado (Presupuesto desglosado, Proveedores, Adelantos, Interior, Exterior…) lleva a la derecha un botón «Imprimir». Lo decide el backend antes de dar el mando. Nace en «Privado»: solo el backend imprime o exporta lo de ese componente. En «Imprime», quien lo vea en su pantalla tiene el botón de imprimir. Se elige al crear el evento y se cambia después en el panel del evento («Qué se imprime»), y queda en la bitácora. Hoy lo respeta el Presupuesto: sin «Presupuesto desglosado» en «Imprime», nadie fuera del backend tiene el botón y, si imprime desde el navegador, la hoja sale con «Este presupuesto es privado»; las partidas de los componentes privados no salen en el papel. Las exportaciones que se sumen (PDF del presupuesto, fase 2) usan la misma regla. Una captura de pantalla no se puede impedir. Pieza 36 de la base (`set_event_printables`). |
| 129 | Borrar para siempre | En «Mis eventos → Papelera» cada evento tiene su casilla, hay «Seleccionar todo» y «Borrar para siempre» (uno por uno o los marcados). Solo se borra lo que ya está en la papelera y solo lo hace el productor general (backend) del evento. Se confirma escribiendo ELIMINAR; si uno de los elegidos no se puede, no se borra ninguno. Se borra todo el evento (hoja de ruta, bitácora, evidencias, documentos, equipo) y sus archivos. Antes queda una constancia en `deleted_events` que nadie edita ni borra: código interno, nombre, tipo, fecha de creación, motivo, quién lo borró, cuándo, cuántas entradas tenía la bitácora y su huella sha256. La bitácora de los demás eventos sigue sin poder borrarse. Pieza 37 de la base (`purge_events`). |
| 130 | Aprobar el brief antes de crear el evento | En el evento personalizado, «Leer el brief con IA y revisar» ya no solo marca componentes: la IA ordena el brief en seis secciones (Qué es, Objetivo, Dónde y cuándo, Público y aforo, Qué se necesita, Lo que no puede fallar), propone el nombre y marca los componentes con su razón, todo en una vista previa editable. El productor corrige cada sección, quita o vuelve a marcar componentes y toca «Aprobar el brief»: el brief ordenado reemplaza al original y recién entonces se activa «Crear evento». Si el brief cambia después (a mano o en una ronda de revisión), hay que aprobarlo de nuevo; el servidor también lo exige. Sin brief, el evento se crea como antes. Lo dictado o adjuntado pasa por la misma vista previa. Sin cambios en la base. |
| 131 | Campañas con varias fechas | Al crear se elige «Evento único» o «Campaña con varias fechas». La campaña (nombre, cliente, brief madre) junta varias fechas bajo una marca: una feria de varios días, semanas o un mes de acciones. Cada fecha es un evento completo con su día, hora, lugar, equipo, minuto a minuto, bitácora y código interno; se llama «Campaña · nombre de la fecha». Las fechas se arman una por una («Sumar fecha» copia la última un día después) o con «Repetir» (N fechas, cada día o cada semana). La base crea todas o ninguna. La página de la campaña muestra el calendario por mes, la próxima fecha, cuántas van en vivo y cerradas, el avance y las alertas abiertas, y deja sumar fechas que copian tipo, cliente y brief madre. Un día con muchas acciones o un show con varias activaciones sigue siendo un evento único: sus bloques van en el minuto a minuto. Pieza 38 de la base (`campaigns`, `create_campaign`, `add_campaign_date`). |
| 132 | Campañas por acciones y puntos | Pedido de Fer al probar la 131: una campaña es la marca global del año (nombre, cliente, brief madre y código madre CP-AAAAMMDD-0001) y adentro tiene **acciones**, no fechas sueltas. Cada acción tiene su nombre (p. ej. «Activación por Fiestas Patrias»), su rango (desde 21 jul / hasta 30 jul) y su día central con hora (28 jul, 10:00); el minuto a minuto se arma para el día central. Cada acción ocurre en uno o varios **puntos de activación** («¿En cuántos?», «+ Sumar punto»): ciudad, locación y responsable. Cada punto nace como un evento completo con su equipo, minuto a minuto, bitácora y código OS-, y además lleva su código hijo CP-…-A1-P2. La base crea todo o nada (hasta 24 acciones, 20 puntos por acción y 60 puntos por campaña). La dirección y el mapa de la ficha van solo a los puntos sin locación propia. La página de la campaña agrupa por acción (rango, día central, puntos con estado y alertas) y deja sumar acciones y puntos; las fechas de campañas de antes quedan como «Fechas sueltas». Se quita «Repetir». Pieza 39 de la base (`campaign_actions`, `campaigns.code`, columnas de punto en `events`, `create_campaign_actions`, `add_campaign_action`, `add_action_point`); el script no tiene `drop`, para que Supabase no pida la confirmación naranja. |
| 133 | Asistente de ubicación | Pedido de Fer: un productor que no conoce Lima (o viene de fuera) escribe el lugar como se lo dijeron («Parque La Exposición») y el mapa daba error. Ahora «Ubicar en el mapa» busca en el mapa y, a la vez, la IA de MANDO corrige y completa el nombre y la dirección; si cambió algo pregunta «¿Quisiste decir…?» con un mini mapa y los botones «Sí, es ahí» / «No, es otro». Si el mapa no encuentra la dirección, usa el punto aproximado de la IA y lo avisa. Con el lugar listo: botones grandes «Ir con Google Maps» / «Ir con Waze» y «Mandar el lugar por WhatsApp». Botón opcional «Analizar accesos»: la IA busca el lugar en internet y arma la **ficha de zona** (dificultad, avenidas principales, ingresos de público y carga, evacuación, estacionamiento, clínica, comisaría y bomberos cercanos, alertas de tráfico con horas y consejos para el día, con sus fuentes). Se guarda en el evento (`events.zone_sheet`, `set_event_zone_sheet`, queda en la bitácora), sale en Locación y se imprime. Siempre va marcada como **referencia que el productor confirma en la visita técnica**. Pieza 40, sin borrar nada. |

## Supuestos de esta tanda

- **Nombres de etapas:** en la feria «Diseño aprobado» pasa a «Aprobación de diseño» y en el podcast «Publicado» pasa a «Publicación», porque una etapa pendiente no puede leerse como ya hecha. Los eventos ya creados conservan sus nombres.
- **Insignias por cuidar el expediente:** pendiente; se suma al sistema de méritos en la siguiente tanda.
- **Arrastrar y soltar** archivos entre piezas: pendiente. Por ahora todo está a un toque desde la mesa.
- **Proyectos ya instalados:** ejecutar una vez `supabase/migrations/20261213000020_expediente_fortaleza.sql` en el SQL Editor, después de la migración 19, y recién entonces publicar.
