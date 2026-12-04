import DefaultTheme from 'vitepress/theme';
import { defineAsyncComponent } from 'vue';
import type { Theme } from 'vitepress';
import OttoLayout from './OttoLayout.vue';
import StatusBadge from './StatusBadge.vue';
import './documentation.css';
import './navigation-status.css';
import './orbit-signature.css';
import './motion.css';

export default {
  extends: DefaultTheme,
  Layout: OttoLayout,
  enhanceApp({ app }) {
    app.component('StatusBadge', StatusBadge);
    app.component(
      'OttoHome',
      defineAsyncComponent(() => import('./labs/OttoHome.vue')),
    );
    app.component(
      'OttoPipelineLab',
      defineAsyncComponent(() => import('./labs/OttoPipelineLab.vue')),
    );
    app.component(
      'OttoSecurityLab',
      defineAsyncComponent(() => import('./labs/OttoSecurityLab.vue')),
    );
    app.component(
      'OttoRecoveryLab',
      defineAsyncComponent(() => import('./labs/OttoRecoveryLab.vue')),
    );
  },
} satisfies Theme;
