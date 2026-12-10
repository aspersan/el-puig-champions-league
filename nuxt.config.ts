import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  ssr: false,

  compatibilityDate: '2025-07-15',

  devtools: {
    enabled: false,
  },

  typescript: {
    strict: true,
  },

  css: ['~/assets/css/main.css'],

  app: {
    head: {
      htmlAttrs: { lang: 'es' },
    },
  },

  $production: {
    ignore: ['app/pages/ui-kit.vue'],
  },

  vite: {
    plugins: [tailwindcss()],
  },
})
