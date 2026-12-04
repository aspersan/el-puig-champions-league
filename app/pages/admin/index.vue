<script setup lang="ts">
const errorMessage = ref('')
const isLoggingOut = ref(false)

useHead({
  title: 'Panel de administración',
  meta: [{ name: 'robots', content: 'noindex' }],
})

async function logout() {
  if (isLoggingOut.value) {
    return
  }

  errorMessage.value = ''
  isLoggingOut.value = true

  try {
    await $fetch('/api/admin/logout', { method: 'POST' })
    await navigateTo('/admin/login')
  } catch {
    errorMessage.value = 'No se pudo cerrar sesión'
  } finally {
    isLoggingOut.value = false
  }
}
</script>

<template>
  <main class="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">
    <section class="w-full max-w-md rounded-lg border border-slate-800 bg-slate-900 p-8 text-center">
      <h1 class="text-2xl font-bold">
        Panel de administración
      </h1>
      <p class="mt-3 text-sm text-slate-400">
        El panel está en construcción.
      </p>

      <p v-if="errorMessage" role="alert" class="mt-4 text-sm text-red-400">
        {{ errorMessage }}
      </p>

      <button
        type="button"
        :disabled="isLoggingOut"
        class="mt-6 rounded-md border border-slate-700 px-4 py-2 font-semibold text-slate-100 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        @click="logout"
      >
        Cerrar sesión
      </button>
    </section>
  </main>
</template>
