<script setup lang="ts">
const password = ref('')
const errorMessage = ref('')
const isSubmitting = ref(false)

useHead({
  title: 'Acceso de administración',
  meta: [{ name: 'robots', content: 'noindex' }],
})

onMounted(async () => {
  try {
    await $fetch('/api/admin/session')
    await navigateTo('/admin')
  } catch {
    // There is no active session; keep the login form visible.
  }
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function getStatusCode(error: unknown): number | undefined {
  if (!isRecord(error) || typeof error.statusCode !== 'number') {
    return undefined
  }

  return error.statusCode
}

function getRetryAfterMinutes(error: unknown): number {
  if (!isRecord(error) || !isRecord(error.response)) {
    return 1
  }

  const headers = error.response.headers

  if (!(headers instanceof Headers)) {
    return 1
  }

  const retryAfter = Number(headers.get('retry-after'))

  if (!Number.isFinite(retryAfter) || retryAfter <= 0) {
    return 1
  }

  return Math.max(1, Math.ceil(retryAfter / 60))
}

function describeLoginError(error: unknown): string {
  const statusCode = getStatusCode(error)

  if (statusCode === 401) {
    return 'Contraseña incorrecta'
  }

  if (statusCode === 429) {
    return `Demasiados intentos. Inténtalo de nuevo en ${getRetryAfterMinutes(error)} minutos.`
  }

  if (statusCode === 500) {
    return 'El servidor no está configurado correctamente'
  }

  if (statusCode === undefined) {
    return 'No se pudo conectar con el servidor'
  }

  return 'No se pudo iniciar sesión'
}

async function submit() {
  if (isSubmitting.value) {
    return
  }

  errorMessage.value = ''
  isSubmitting.value = true

  try {
    await $fetch('/api/admin/login', {
      method: 'POST',
      body: { password: password.value },
    })

    await navigateTo('/admin')
  } catch (error) {
    errorMessage.value = describeLoginError(error)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <main class="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">
    <section class="w-full max-w-sm">
      <h1 class="text-2xl font-bold">
        Acceso de administración
      </h1>
      <p class="mt-2 text-sm text-slate-400">
        Introduce la contraseña para entrar en el panel.
      </p>

      <form class="mt-6 space-y-4" @submit.prevent="submit">
        <div>
          <label for="admin-password" class="mb-2 block text-sm font-medium">
            Contraseña
          </label>
          <input
            id="admin-password"
            v-model="password"
            type="password"
            autocomplete="current-password"
            autofocus
            required
            :disabled="isSubmitting"
            class="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-white outline-none focus:border-emerald-400 disabled:opacity-60"
          >
        </div>

        <p v-if="errorMessage" role="alert" class="text-sm text-red-400">
          {{ errorMessage }}
        </p>

        <button
          type="submit"
          :disabled="isSubmitting"
          class="w-full rounded-md bg-emerald-500 px-4 py-2 font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Entrar
        </button>
      </form>
    </section>
  </main>
</template>
