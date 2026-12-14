# AGENTS.md — Instrucciones para agentes de código

Este archivo lo lee el agente de implementación (OpenCode) antes de cada tarea.

## Reglas generales

1. **Lee antes de escribir.** Cada tarea indica qué documentos de `docs/` leer. La documentación es la fuente de verdad; si el código y el documento discrepan, para y pregunta.
2. **Implementa lo aprobado, no rediseñes.** No cambies arquitectura, modelo de datos ni dependencias sin que la tarea lo pida. Si encuentras un problema con una decisión aprobada, descríbelo y espera revisión; no lo resuelvas por tu cuenta.
3. **Alcance estricto.** Haz solo lo que pide la tarea. No añadas funcionalidades "ya que estamos".
4. **Sin dependencias nuevas** sin justificarlo y sin aprobación (ver `docs/DECISIONS.md`).
5. **No inventes** reglas del torneo, nombres de campos, rutas ni APIs que no estén en los documentos. Si falta información, pregunta.

## Entorno

- Windows 11, PowerShell; Node 26, npm. Producción: Linux. Escribe código portable (rutas con `path`, finales de línea LF).
- El repositorio es `C:\proyectos\el-puig-champions-league`.

## Código

- TypeScript estricto. Evita `any` y las aserciones inseguras.
- Código, nombres de tablas, variables y comentarios en **inglés**; textos de la interfaz en **español**.
- Componentes Vue con `<script setup lang="ts">`. Estilos con Tailwind; no añadas librerías de componentes.
- Valida siempre en el servidor, aunque el cliente también valide.
- Cambios de esquema **solo con migraciones** de `drizzle-kit`. No edites migraciones ya aplicadas ni la base de datos a mano.
- La clasificación **nunca se guarda**; se calcula (ver `docs/BUSINESS_RULES.md`).
- El correo del capitán **nunca** aparece en respuestas de la API pública.
- Ninguna contraseña, secreto, base de datos ni archivo subido va a Git. Usa variables de entorno y mantén `.env.example` al día.

## Convenciones de UI

- Define los tokens de diseño solo en `@theme` de `app/assets/css/main.css`.
- Escribe todos los textos de interfaz en español.
- Los componentes base reciben datos por props y emiten eventos; no consultan la API.
- Usa Tailwind y componentes propios, sin librerías de componentes.

## Pruebas

- La lógica de clasificación, desempates y calendario lleva tests unitarios exhaustivos (Vitest).
- Ejecuta los tests antes de dar una tarea por terminada, y no los desactives para que pasen.

## Datos de demostración

- Ejecuta `npm run db:seed:demo` para recrear `data/demo.sqlite` con datos ficticios. Si el servidor de desarrollo usa esa base, detenlo antes. El comando usa una ruta fija y no modifica la base de datos habitual.
- Sin argumentos se prepara un partido de grupo en directo. También puedes recrear la base con `npm run db:seed:demo -- --stage=semifinales` (semifinales programadas), `npm run db:seed:demo -- --stage=final` (final programada) o `npm run db:seed:demo -- --stage=campeon` (final jugada).
- Para abrir la demostración en PowerShell: `$env:DATABASE_PATH="data/demo.sqlite"; npm run dev`. Para el acceso de administración se usan las credenciales de `.env`.
- `DATABASE_PATH` permanece definida durante toda la sesión de PowerShell. Para volver a la base habitual o generar de nuevo la demostración, detén el servidor y ejecuta `Remove-Item Env:DATABASE_PATH`. Después puedes iniciar `npm run dev` con la configuración habitual.

## Git

- Commits pequeños y descriptivos en español, con formato Conventional Commits (`feat: ...`, `fix: ...`, `docs: ...`, `test: ...`).
- Trabaja en la rama indicada por la tarea. No hagas `push --force` ni reescribas la historia.

## Al terminar una tarea

Responde con: qué se hizo, archivos modificados, resultado de los tests, problemas o dudas encontrados, y qué documentación habría que actualizar. No des la tarea por cerrada si algún criterio de aceptación no se cumple.
