<script setup lang="ts">
import AppButton from '../../components/ui/AppButton.vue'
import AppIcon from '../../components/ui/AppIcon.vue'
import AppLogo from '../../components/ui/AppLogo.vue'
import SectionHeader from '../../components/ui/SectionHeader.vue'
import { useApi } from '../../composables/useApi'
import { adminReturnPath, describeLoginError } from '../../utils/admin-auth'

useHead({
  title: 'Acceso de administración · El Puig Champions League',
  meta: [{ name: 'robots', content: 'noindex' }],
})

const route = useRoute()
const api = useApi()
const password = ref('')
const visible = ref(false)
const errorMessage = ref('')
const isSubmitting = ref(false)
const sessionCheck = new AbortController()
const submission = new AbortController()

function enterPanel() {
  return navigateTo(adminReturnPath(route.query.redirect), { replace: true })
}

onMounted(async () => {
  const session = await api<{ authenticated: boolean }>('/api/admin/session', {
    retry: 0,
    timeout: 10000,
    signal: sessionCheck.signal,
  })
  if (!sessionCheck.signal.aborted && session.ok && session.data.authenticated) await enterPanel()
})
onBeforeUnmount(() => {
  sessionCheck.abort()
  submission.abort()
})

async function submit() {
  if (isSubmitting.value) return

  sessionCheck.abort()
  errorMessage.value = ''
  isSubmitting.value = true
  try {
    // Keep the response headers so the rate-limit message can use Retry-After.
    await $fetch('/api/admin/login', {
      method: 'POST',
      body: { password: password.value },
      retry: 0,
      timeout: 10000,
      signal: submission.signal,
    }).catch((error: unknown) => {
      if (!submission.signal.aborted) errorMessage.value = describeLoginError(error)
    })
    if (submission.signal.aborted || errorMessage.value) return

    password.value = ''
    await enterPanel()
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="grid min-h-dvh grid-rows-[auto_1fr] bg-bg bg-[radial-gradient(ellipse_at_50%_0%,var(--color-card),transparent_65%)] font-sans text-fg">
    <header class="px-gutter py-6 lg:px-gutter-wide">
      <NuxtLink to="/" class="inline-block">
        <AppLogo />
      </NuxtLink>
    </header>

    <main class="grid place-items-center px-gutter pt-6 pb-16">
      <section class="w-full max-w-lg space-y-6 rounded-panel border border-border bg-surface p-6 shadow-2xl sm:p-10">
        <SectionHeader
          eyebrow="ÁREA PRIVADA"
          title="LISTOS PARA EL PARTIDO"
          subtitle="Controla el torneo, sin perder una jugada."
        />
        <form class="space-y-4" @submit.prevent="submit">
          <div class="space-y-2">
            <label for="admin-password" class="block text-sm font-semibold">Contraseña</label>
            <div class="flex rounded-panel border border-border bg-bg focus-within:border-accent">
              <input
                id="admin-password"
                v-model="password"
                :type="visible ? 'text' : 'password'"
                autocomplete="current-password"
                required
                maxlength="200"
                :disabled="isSubmitting"
                :aria-describedby="errorMessage ? 'login-error' : undefined"
                class="min-w-0 flex-1 rounded-panel bg-transparent px-3 py-2"
              >
              <AppButton variant="ghost" aria-controls="admin-password" @click="visible = !visible">
                {{ visible ? 'Ocultar' : 'Mostrar' }}
              </AppButton>
            </div>
          </div>
          <p v-if="errorMessage" id="login-error" role="alert" class="text-sm text-danger">{{ errorMessage }}</p>
          <AppButton type="submit" class="w-full" :disabled="isSubmitting">
            {{ isSubmitting ? 'Entrando…' : 'Entrar al panel' }} <AppIcon v-if="!isSubmitting" name="arrow-right" />
          </AppButton>
        </form>

        <p class="text-center text-sm text-muted">Solo para la organización del torneo.</p>
        <NuxtLink
          to="/"
          class="action-surface flex min-h-11 items-center justify-center gap-2 rounded-panel border border-border bg-card px-4 py-2 text-sm font-semibold hover:border-accent"
        >
          <AppIcon name="arrow-left" /> Volver al torneo
        </NuxtLink>
      </section>
    </main>
  </div>
</template>
