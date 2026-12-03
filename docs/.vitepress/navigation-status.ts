import type { DefaultTheme } from 'vitepress';

export type NavStatus = 'new' | 'updated' | 'beta' | 'verified';

export interface NavMarker {
  status: NavStatus;
  edition?: string;
  availability: 'published' | 'source';
}

export const DOCS_VERSION = '0.1.0-alpha.0';

/**
 * Curated capability markers for sidebar entries and page mastheads.
 * Mirrors the Jolt & Mavis UI status taxonomy so readers can scan
 * what is new, updated, release-verified, or still beta at a glance.
 */
export const navMarkers: Record<string, NavMarker> = {
  '': { status: 'new', edition: DOCS_VERSION, availability: 'source' },
  'integration-guide': { status: 'updated', edition: DOCS_VERSION, availability: 'source' },
  'local-testing': { status: 'new', edition: DOCS_VERSION, availability: 'source' },
  architecture: { status: 'verified', edition: DOCS_VERSION, availability: 'source' },
  protocol: { status: 'new', edition: DOCS_VERSION, availability: 'source' },
  security: { status: 'updated', edition: DOCS_VERSION, availability: 'source' },
  rollback: { status: 'verified', edition: DOCS_VERSION, availability: 'source' },
  fingerprinting: { status: 'updated', edition: DOCS_VERSION, availability: 'source' },
  cli: { status: 'updated', edition: DOCS_VERSION, availability: 'source' },
  'fixture-server': { status: 'new', edition: DOCS_VERSION, availability: 'source' },
  'store-policy': { status: 'new', edition: DOCS_VERSION, availability: 'source' },
  'support-matrix': { status: 'verified', edition: DOCS_VERSION, availability: 'source' },
  validation: { status: 'verified', edition: DOCS_VERSION, availability: 'source' },
  api: { status: 'updated', edition: DOCS_VERSION, availability: 'source' },
  roadmap: { status: 'updated', availability: 'source' },
};

const statusCopy = {
  '': {
    new: 'New',
    updated: 'Updated',
    beta: 'Beta',
    verified: 'Verified',
    descriptions: {
      new: `Introduced in ${DOCS_VERSION}.`,
      updated: `Updated for ${DOCS_VERSION}.`,
      beta: 'Scheduled or experimental scope; subject to change before v1.',
      verified: 'Proven on iOS 26.2 and Android 16 (R8) release builds.',
    },
  },
  '/pt-BR': {
    new: 'Novo',
    updated: 'Atualizado',
    beta: 'Beta',
    verified: 'Validado',
    descriptions: {
      new: `Adicionado na edição ${DOCS_VERSION}.`,
      updated: `Atualizado na edição ${DOCS_VERSION}.`,
      beta: 'Escopo futuro ou experimental; sujeito a ajustes antes da v1.',
      verified: 'Comprovado em builds release iOS 26.2 e Android 16 (R8).',
    },
  },
} as const;

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  );
}

export function getStatusInfo(
  slug: string,
  prefix: '' | '/pt-BR',
): { status: NavStatus; label: string; description: string } | null {
  const marker = navMarkers[slug];
  if (!marker) return null;
  const localeCopy = statusCopy[prefix] ?? statusCopy[''];
  return {
    status: marker.status,
    label: localeCopy[marker.status],
    description: localeCopy.descriptions[marker.status],
  };
}

/**
 * Decorates VitePress sidebar items with right-aligned status pills
 * while keeping `docFooterText` plain so prev/next pager links stay clean.
 */
export function withNavigationStatus(
  items: DefaultTheme.SidebarItem[],
  prefix: '' | '/pt-BR',
): DefaultTheme.SidebarItem[] {
  return items.map((item) => {
    const next: DefaultTheme.SidebarItem = { ...item };
    if (item.items) {
      next.items = withNavigationStatus(item.items, prefix);
    }
    if (item.link) {
      const slug = item.link.replace(`${prefix}/guide/`, '').replace(/\/$/, '').split(/[?#]/)[0]!;
      const info = getStatusInfo(slug, prefix);
      if (info && typeof item.text === 'string' && !item.text.includes('ota-nav-status')) {
        next.docFooterText = item.text;
        next.text = `<span class="ota-nav-name">${escapeHtml(item.text)}</span><span class="ota-nav-status ${info.status}" title="${escapeHtml(info.description)}" aria-label="${escapeHtml(info.description)}">${escapeHtml(info.label)}</span>`;
      }
    }
    return next;
  });
}
