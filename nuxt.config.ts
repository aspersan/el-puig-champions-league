import tailwindcss from '@tailwindcss/vite'
import { existsSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { resolve } from 'node:path'

export default defineNuxtConfig({
  ssr: false,

  compatibilityDate: '2025-07-15',

  nitro: {
    hooks: {
      async compiled(nitro) {
        if (nitro.options.dev) {
          return
        }

        // Nitro's file tracer can copy sharp without all of dist/ (for example,
        // only the .mjs files, breaking require()), so copy the complete dist/
        // into the production output. Re-check this quirk when upgrading Nitro,
        // Nuxt or sharp, and run npm run verify:sharp after building.
        const source = resolve(nitro.options.rootDir, 'node_modules/sharp/dist')

        if (!existsSync(source)) {
          return
        }

        const destination = resolve(
          nitro.options.output.serverDir,
          'node_modules/sharp/dist',
        )

        await cp(source, destination, { recursive: true, force: true })
      },
    },
  },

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
