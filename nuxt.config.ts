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
      link: [
        { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
      ],
      meta: [{ name: 'theme-color', content: '#030b24' }],
    },
  },

  $production: {
    ignore: ['app/pages/ui-kit.vue'],
  },

  vite: {
    plugins: [tailwindcss()],
  },
})
