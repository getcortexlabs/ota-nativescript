import { defineConfig } from 'vitepress';
import { buildSidebar } from './sidebar';

export default defineConfig({
  title: 'ota-nativescript',
  description:
    'Signed over-the-air updates for NativeScript: native pre-boot selection, runtime compatibility checks and offline crash rollback.',
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ['link', { rel: 'icon', href: '/favicon.ico', sizes: 'any' }],
    ['link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32.png' }],
    ['link', { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/favicon-192.png' }],
    ['link', { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' }],
    ['meta', { name: 'theme-color', content: '#0c100f' }],
    ['meta', { property: 'og:image', content: 'https://otto.getcortexlabs.com/docs/logo.png' }],
    ['meta', { name: 'twitter:image', content: 'https://otto.getcortexlabs.com/docs/logo.png' }],
  ],
  themeConfig: {
    logo: {
      src: '/logo.png',
      alt: 'ota-nativescript',
    },
    siteTitle: 'ota-nativescript',
    search: {
      provider: 'local',
    },
    socialLinks: [{ icon: 'github', link: 'https://github.com/getcortexlabs/ota-nativescript' }],
    outline: {
      level: [2, 3],
    },
  },
  locales: {
    root: {
      label: 'English',
      lang: 'en',
      themeConfig: {
        nav: [
          { text: 'Guide', link: '/guide/' },
          { text: 'Security', link: '/guide/security' },
          { text: 'CLI', link: '/guide/cli' },
          { text: 'Validation (8/8)', link: '/guide/validation' },
          { text: 'Support Matrix', link: '/guide/support-matrix' },
        ],
        sidebar: {
          '/guide/': buildSidebar(''),
        },
        editLink: {
          pattern: 'https://github.com/getcortexlabs/ota-nativescript/edit/main/docs/:path',
          text: 'Edit this page on GitHub',
        },
        docFooter: {
          prev: 'Previous',
          next: 'Next',
        },
      },
    },
    'pt-BR': {
      label: 'Português',
      lang: 'pt-BR',
      link: '/pt-BR/',
      title: 'ota-nativescript',
      description:
        'Atualizações OTA assinadas para NativeScript: seleção nativa antes do V8, fingerprint de compatibilidade e rollback offline.',
      themeConfig: {
        nav: [
          { text: 'Guia', link: '/pt-BR/guide/' },
          { text: 'Segurança', link: '/pt-BR/guide/security' },
          { text: 'CLI', link: '/pt-BR/guide/cli' },
          { text: 'Validação (8/8)', link: '/pt-BR/guide/validation' },
          { text: 'Matriz de Suporte', link: '/pt-BR/guide/support-matrix' },
        ],
        sidebar: {
          '/pt-BR/guide/': buildSidebar('/pt-BR'),
        },
        editLink: {
          pattern: 'https://github.com/getcortexlabs/ota-nativescript/edit/main/docs/:path',
          text: 'Editar esta página no GitHub',
        },
        docFooter: {
          prev: 'Anterior',
          next: 'Próxima',
        },
        outlineTitle: 'Nesta página',
        lastUpdatedText: 'Atualizado em',
      },
    },
  },
});
