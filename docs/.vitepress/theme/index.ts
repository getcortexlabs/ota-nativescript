import DefaultTheme from 'vitepress/theme';
import { defineAsyncComponent } from 'vue';
import type { Theme } from 'vitepress';
import OtaLayout from './OtaLayout.vue';
import StatusBadge from './StatusBadge.vue';
import './documentation.css';
import './navigation-status.css';
import './orbit-signature.css';
import './motion.css';

export default {
  extends: DefaultTheme,
  Layout: OtaLayout,
  enhanceApp({ app }) {
    app.component('StatusBadge', StatusBadge);
    app.component(
      'OtaHome',
      defineAsyncComponent(() => import('./labs/OtaHome.vue')),
    );
    app.component(
      'OtaPipelineLab',
      defineAsyncComponent(() => import('./labs/OtaPipelineLab.vue')),
    );
    app.component(
      'OtaSecurityLab',
      defineAsyncComponent(() => import('./labs/OtaSecurityLab.vue')),
    );
    app.component(
      'OtaRecoveryLab',
      defineAsyncComponent(() => import('./labs/OtaRecoveryLab.vue')),
    );
  },
} satisfies Theme;
