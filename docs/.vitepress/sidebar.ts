import type { DefaultTheme } from 'vitepress';
import { escapeHtml, withNavigationStatus } from './navigation-status';

type Bilingual = readonly [en: string, pt: string];

export interface SidebarGroupMeta {
  id: string;
  title: Bilingual;
  slugs: string[];
}

export const SIDEBAR_GROUPS: SidebarGroupMeta[] = [
  {
    id: 'start',
    title: ['Start here', 'Comece aqui'],
    slugs: ['', 'integration-guide', 'local-testing'],
  },
  {
    id: 'architecture',
    title: ['Core architecture', 'Arquitetura'],
    slugs: ['architecture', 'protocol', 'security', 'rollback'],
  },
  {
    id: 'cli',
    title: ['CLI & compatibility', 'CLI e compatibilidade'],
    slugs: ['fingerprinting', 'cli', 'fixture-server'],
  },
  {
    id: 'operations',
    title: ['Operations & release', 'Operação e release'],
    slugs: ['otto', 'store-policy', 'support-matrix', 'validation'],
  },
  {
    id: 'reference',
    title: ['Reference', 'Referência'],
    slugs: ['api', 'roadmap'],
  },
];

const pageTitles: Record<string, Bilingual> = {
  '': ['Overview', 'Visão geral'],
  'integration-guide': ['Integration guide', 'Guia de integração'],
  'local-testing': ['Local testing workflow', 'Teste local ponta a ponta'],
  architecture: ['Native pre-boot', 'Inicialização nativa'],
  protocol: ['Signed wire protocol', 'Protocolo assinado'],
  security: ['Security model', 'Modelo de segurança'],
  rollback: ['Rollback & data limits', 'Rollback e dados locais'],
  fingerprinting: ['Runtime fingerprinting', 'Fingerprint de compatibilidade'],
  cli: ['CLI reference (ota-ns)', 'Referência da CLI (ota-ns)'],
  'fixture-server': ['Fault-injection server', 'Servidor local de falhas'],
  otto: ['Operating Otto', 'Operando o Otto'],
  'store-policy': ['Store policy boundaries', 'Regras das lojas'],
  'support-matrix': ['Support matrix', 'Matriz de suporte'],
  validation: ['Device validation (8/8)', 'Validação em devices (8/8)'],
  api: ['TypeScript SDK API', 'API do SDK TypeScript'],
  roadmap: ['Roadmap & deferred', 'Roadmap e escopo futuro'],
};

export function findGroupForSlug(slug: string, pt: boolean): string | null {
  const group = SIDEBAR_GROUPS.find((g) => g.slugs.includes(slug));
  return group ? group.title[pt ? 1 : 0] : null;
}

export function buildSidebar(prefix: '' | '/pt-BR'): DefaultTheme.SidebarItem[] {
  const idx = prefix === '/pt-BR' ? 1 : 0;

  const groups: DefaultTheme.SidebarItem[] = SIDEBAR_GROUPS.map((group) => {
    const items: DefaultTheme.SidebarItem[] = group.slugs.map((slug) => ({
      text: pageTitles[slug]![idx],
      link: slug === '' ? `${prefix}/guide/` : `${prefix}/guide/${slug}`,
    }));

    return {
      text: `<span class="ota-nav-topic">${escapeHtml(group.title[idx])}</span><span class="ota-nav-count" aria-hidden="true">${items.length}</span>`,
      collapsed: false,
      items,
    };
  });

  return withNavigationStatus(groups, prefix);
}
