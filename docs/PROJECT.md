# PROJECT.md — Objetivos, alcance y fases

## 1. Objetivo

Sustituir la gestión manual (papel y carteles de Figma rellenados a mano) del torneo de fútbol sala **El Puig Champions League** por una aplicación web sencilla y fiable, con una pantalla de directo pensada para una televisión grande.

Prioridad absoluta: **que funcione durante el torneo.** Después, simplicidad y mantenimiento.

## 2. Contexto

- Los torneos se crean desde cero en administración, con su propia fecha y configuración; la aplicación no trae ninguna edición fija. El Figma muestra el 18 de diciembre de 2026 (IX edición), que coincide con la fecha real de este curso, pero es solo diseño.
- El día del torneo: un portátil conectado a la TV con una pestaña de marcador y clasificación, y otra pestaña de administración. Los espectadores deben poder seguirlo también desde el móvil.
- Formato mostrado en el Figma: 4 grupos de 4 equipos, 7 jugadores por equipo, 3 jornadas, el primero de cada grupo pasa a semifinales y luego final. El formato es **configurable por torneo**.
- Producción: VM del instituto con Node.js y nginx o Apache, dominio `champions.elpuig.xeill.net` (detalles pendientes con el administrador TIC).

## 3. Funcionalidad

### Pública
Inicio, equipos y detalle de equipo, jugadores, grupos, jornadas, clasificación (todas las columnas), eliminatorias, **pantalla de directo para TV** (marcador, clasificación provisional, próximo partido con overlay), y archivo de ediciones anteriores. Todo adaptado a escritorio, TV y móvil.

### Administración (contraseña única)
Torneos (crear, editar, borrar, configurar), equipos y jugadores (con escudo), grupos (manual o sorteo aleatorio), calendario (generación automática y edición), control del partido en directo (goles y faltas por equipo, iniciar y finalizar), eliminatorias, e importación opcional desde CSV de Google Sheets.

### Fuera de alcance
Cronómetro de partido, goles o faltas por jugador y minuto, cuentas de usuario individuales, relación de equipos entre ediciones, WebSockets.

## 4. Roles

| Rol | Responsabilidad |
|---|---|
| Propietario (Daniel) | Decisión final, validación, pruebas |
| Claude | Arquitectura, documentación, tareas para OpenCode, revisión |
| OpenCode | Implementación, tests, depuración |
| ChatGPT | Revisión técnica independiente |

Flujo: el propietario y Claude discuten → (revisión opcional) → el propietario aprueba → Claude documenta y prepara la tarea → OpenCode implementa → revisión y prueba → se actualiza la documentación.

## 5. Fases

Cada fase incluye sus tests y actualiza la documentación que toque. Las pantallas se construyen según el Figma en la fase correspondiente; la fase 11 es solo de pulido.

| # | Fase | Criterio de aceptación | Depende de |
|---|---|---|---|
| 1 | Esqueleto del proyecto | `dev`, `build` y `test` funcionan; Nuxt, Tailwind, Drizzle y Vitest configurados; SQLite con WAL y claves foráneas | — |
| 2 | Esquema y migraciones | Migración inicial según `DATABASE.md`; tests de restricciones (únicos, cascadas, un solo partido en directo) | 1 |
| 3 | Motor de clasificación | Función pura con tests de puntos, desempates, enfrentamiento directo, fair play y modo provisional | 2 |
| 4 | Autenticación de administración | Login por contraseña, sesión segura, rutas y API protegidas, límite de intentos | 1 |
| 5 | Torneos | CRUD y configuración (reglas, duraciones, pausa, eliminatorias); selector de edición (servidor completado; las pantallas de torneos y el selector de edición se construirán tras UI_DESIGN.md) | 2, 4 |
| 6 | Equipos y jugadores | Servidor de equipos y plantillas completado (capitán primero, máximo 12 jugadores); subida y borrado de escudos completados (ADR-030; sin escudos estáticos ni respaldo por nombre, ADR-031) y pantallas pendientes | 5 |
| 7 | Grupos y sorteo | Servidor y pantalla de administración disponibles: gestión de grupos, asignación por arrastre, vista previa y aplicación del sorteo. Página pública `/grupos` aplazada | 6 |
| 8 | Calendario | Servidor y pantalla de administración disponibles: horario base, jornadas, generación, regeneración y borrado, corrección individual de hora y publicación del torneo. Edición de orden, desplazamientos en bloque y cambios de equipos o etiquetas quedan fuera del bloque 7 | 7 |
| 9 | Directo | Servidor completo: ciclo de vida del partido en directo (iniciar, finalizar, reabrir, deshacer inicio, contadores y control de un solo `live`), clasificación provisional/definitiva, decisiones manuales de empate (secuencia de override; en empates a tres se repite la elección; borrado por grupo), estado de la pantalla de TV y regla de revisión. Las pantallas de TV y de administración quedan para la fase de UI | 3, 8 |
| 10 | Eliminatorias | Servidor completo: cuadro de 4/8 clasificados, cruces por clasificación y manuales (sorteo aleatorio pendiente), avance explícito, borrado y bloqueo de configuración con cuadro; sin empates al finalizar. Las pantallas quedan para la fase de UI | 9 |
| 11 | Pulido de interfaz | Responsive (TV, escritorio, móvil), estados vacíos, overlay del próximo partido | 6–10 |
| 12 | Histórico e importación CSV | Archivo de torneos terminados, edición para correcciones, importación desde Google Sheets | 10 |
| 13 | Seguridad y pruebas | Revisión de seguridad, tests de integración y ensayo con datos simulados | 11 |
| 14 | Despliegue | VM operativa con HTTPS, systemd, copias de seguridad y procedimiento de restauración | 13 (empezar antes con un despliegue vacío) |

**MVP para el torneo de este curso (18 de diciembre de 2026):** fases 1–11 y 14. La 12 se hace si hay tiempo; el histórico completo puede esperar a después del torneo.

Calendario orientativo (a ajustar): fases 1–4 hasta el 6 de dic; 5–8 hasta el 10; 9–10 hasta el 13; 11 y 14 hasta el 15; ensayo general y congelación del código el 16–17.

## 6. Pendiente de confirmar

- Si las jornadas empiezan a horas fijas o seguidas (el Figma muestra una por hora).
- Capacidades de la VM (sudo, Node, HTTPS, copias de seguridad).
