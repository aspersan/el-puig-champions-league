# El Puig Champions League

Aplicación web para gestionar y mostrar el torneo anual de fútbol sala del **Institut Puig Castellar** (Santa Coloma de Gramenet).

- **Interfaz pública:** equipos, grupos, jornadas, clasificaciones, eliminatorias, pantalla de directo para la TV y archivo de ediciones anteriores.
- **Administración:** torneos, equipos, jugadores, grupos, calendario y control del partido en directo, protegida con contraseña.

## Estado

Fase de planificación y puesta en marcha. Consulta `docs/PROJECT.md` para las fases y el estado.

## Stack

Nuxt 4 (Vue 3, TypeScript) · Node.js 26 · SQLite (better-sqlite3) · Drizzle ORM · Tailwind CSS · Vitest.

## Documentación

| Documento | Contenido |
|---|---|
| [`docs/PROJECT.md`](docs/PROJECT.md) | Objetivos, alcance, fases y estado |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Estructura técnica, API, autenticación, directo |
| [`docs/DATABASE.md`](docs/DATABASE.md) | Modelo de datos y migraciones |
| [`docs/BUSINESS_RULES.md`](docs/BUSINESS_RULES.md) | Reglas del torneo, clasificación y calendario |
| [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) | Entorno local, comandos y convenciones |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Instalación, puesta en marcha, copias y recuperación en la VM |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Registro de decisiones (ADR) |
| [`AGENTS.md`](AGENTS.md) | Instrucciones para agentes de código |

## Inicio rápido

Requisitos: Node.js 26 y npm.

```bash
npm install
cp .env.example .env
npm run dev
```

En PowerShell, copia el archivo con `Copy-Item .env.example .env`. La aplicación estará disponible en `http://localhost:3000`; el resto de comandos está en `docs/DEVELOPMENT.md`.
