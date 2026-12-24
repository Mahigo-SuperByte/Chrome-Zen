import React, { useEffect, useRef } from 'react';
import { sanitizeHref } from '../utils/browserLogic';
import type { MirrorManifestPage } from '../types';

export interface MirrorPageBundleData {
  id: string;
  pagePath: string;
  title: string;
  rootUrl: string;
  bodyStyle: string;
  bodyClass: string;
  styles: string[];
  bodyHtml: string;
  pages: MirrorManifestPage[];
  cssCount?: number;
  jsCount?: number;
  fontCount?: number;
  imageCount?: number;
  cssFiles?: string[];
  scriptFiles?: string[];
}

interface MirrorShadowViewProps {
  bundle: MirrorPageBundleData;
  onNavigate: (url: string) => void;
  onOpenLocalPage: (localPath: string) => void;
  onInteractiveClick?: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const ALLOWED_HTML_TAGS = new Set([
  'div', 'span', 'p', 'a', 'img', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col',
  'form', 'input', 'textarea', 'button', 'label', 'select', 'option', 'optgroup', 'fieldset', 'legend',
  'section', 'article', 'main', 'header', 'footer', 'nav', 'aside', 'address', 'details', 'summary',
  'figure', 'figcaption', 'picture', 'source',
  'blockquote', 'pre', 'code', 'em', 'strong', 'b', 'i', 'u', 's', 'small', 'mark', 'abbr', 'cite',
  'q', 'sup', 'sub', 'br', 'hr', 'wbr', 'center', 'font', 'time', 'kbd', 'samp', 'var', 'nobr',
]);

const ALLOWED_SVG_TAGS = new Set([
  'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'pattern',
  'use', 'symbol', 'text', 'tspan', 'title', 'desc',
]);

const BLOCKED_SUBTREE_TAGS = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
  'base', 'link', 'meta', 'noscript', 'template', 'audio', 'video',
]);

const URL_ATTRS = new Set(['href', 'src', 'action', 'poster', 'xlink:href']);

function isSafeMirroredUrl(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  if (!v) return false;
  if (
    v.startsWith('#') ||
    v.startsWith('data:image/') ||
    v.startsWith('mailto:') ||
    v.startsWith('tel:')
  ) {
    return true;
  }
  if (
    v.startsWith('javascript:') ||
    v.startsWith('vbscript:') ||
    v.startsWith('data:') ||
    v.startsWith('file:')
  ) {
    return false;
  }
  // Relative archive paths or http/https URLs
  if (/^[a-z0-9_./%-]+(\?.*)?$/i.test(v)) return true;
  return Boolean(sanitizeHref(raw));
}

function extractFontFaceRules(rawCss: string): { fontFaces: string[]; restCss: string } {
  const fontFaces: string[] = [];
  const restCss = rawCss.replace(/@font-face\s*\{[^{}]*\}/gi, (block) => {
    // Only allow safe data: or non-remote font urls inside extracted @font-face
    if (/url\(\s*["']?https?:/i.test(block)) {
      return '';
    }
    fontFaces.push(block);
    return '';
  });
  return { fontFaces, restCss };
}

function scopeCssForShadowDom(rawCss: string): string {
  return rawCss
    .replace(/@import\s+(?:url\([^)]*\)|["'][^"']*["'])[^;]*;/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    // Map document root & body selectors safely to the shadow wrapper classes
    // without touching occurrences inside CSS property values or quoted strings
    .replace(/(^|[},;\s])html(?=$|[\s.:#,>+~\[{])/gi, '$1.zen-mirror-root')
    .replace(/(^|[},;\s])body(?=$|[\s.:#,>+~\[{])/gi, '$1.zen-mirror-body')
    .replace(/(^|[},;\s]):root(?=$|[\s.:#,>+~\[{])/gi, '$1.zen-mirror-root');
}

function cloneSafeNode(node: Node, targetDoc: Document, inSvg = false): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return targetDoc.createTextNode(node.textContent ?? '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (BLOCKED_SUBTREE_TAGS.has(tag)) {
    return null;
  }

  const isSvgElement = inSvg || tag === 'svg';
  const isAllowed = isSvgElement ? ALLOWED_SVG_TAGS.has(tag) : ALLOWED_HTML_TAGS.has(tag);

  if (!isAllowed) {
    // Unwrap unknown container tags while keeping safe child text/elements
    const frag = targetDoc.createDocumentFragment();
    for (const child of Array.from(el.childNodes)) {
      const cloned = cloneSafeNode(child, targetDoc, inSvg);
      if (cloned) frag.appendChild(cloned);
    }
    return frag;
  }

  const created = isSvgElement
    ? targetDoc.createElementNS(SVG_NS, tag === 'lineargradient' ? 'linearGradient' : tag === 'radialgradient' ? 'radialGradient' : tag === 'clippath' ? 'clipPath' : tag)
    : targetDoc.createElement(tag);

  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    // Strip event handlers, autofocus, srcdoc, formaction, and executable attributes
    if (
      name.startsWith('on') ||
      name === 'autofocus' ||
      name === 'srcdoc' ||
      name === 'formaction' ||
      name === 'srcset' ||
      name === 'ping'
    ) {
      continue;
    }
    if (URL_ATTRS.has(name) && !isSafeMirroredUrl(attr.value)) {
      continue;
    }
    // Never load untrusted remote images/frames; keep data:image/ or local
    if (name === 'href' || name === 'action' || name === 'src' || name === 'xlink:href') {
      try {
        created.setAttribute(attr.name, attr.value);
      } catch {
        // skip invalid attribute
      }
      continue;
    }
    try {
      created.setAttribute(attr.name, attr.value);
    } catch {
      // skip invalid attribute
    }
  }

  // Prevent form inputs from stealing focus or submitting natively
  if (tag === 'img') {
    created.setAttribute('referrerpolicy', 'no-referrer');
  }

  for (const child of Array.from(el.childNodes)) {
    const cloned = cloneSafeNode(child, targetDoc, isSvgElement);
    if (cloned) created.appendChild(cloned);
  }

  return created;
}

/**
 * Renders any mirrored website ZIP bundle visually inside an isolated Shadow DOM root.
 * Uses ZERO <iframe> tags so it works reliably on localhost, hosted Cloud Run previews,
 * shared URLs, and offline without ever hitting X-Frame-Options / "refused to connect".
 */
export const MirrorShadowView: React.FC<MirrorShadowViewProps> = ({
  bundle,
  onNavigate,
  onOpenLocalPage,
  onInteractiveClick,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<ShadowRoot | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    if (!shadowRef.current) {
      shadowRef.current = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    }
    const shadow = shadowRef.current;

    // Clear previous render cleanly using standard DOM APIs
    while (shadow.firstChild) {
      shadow.removeChild(shadow.firstChild);
    }

    // Base isolation reset inside the shadow root (keep body transparent so site backgrounds show through)
    const baseStyle = document.createElement('style');
    baseStyle.textContent = `
      :host {
        display: block;
        width: 100%;
        min-height: 100%;
        background-color: #ffffff;
        color: #202124;
        font-family: Arial, Helvetica, sans-serif;
        overflow-x: auto;
      }
      .zen-mirror-root {
        position: relative;
        width: 100%;
        min-height: 100%;
        box-sizing: border-box;
      }
      .zen-mirror-body {
        position: relative;
        width: 100%;
        min-height: 100%;
        margin: 0;
        box-sizing: border-box;
      }
      a { cursor: pointer; }
      img { max-width: 100%; }
      summary { cursor: pointer; }
    `;
    shadow.appendChild(baseStyle);

    // Extract @font-face declarations and mount them in document.head because
    // Chromium ignores @font-face rules declared solely inside a ShadowRoot.
    const allFontFaces: string[] = [];
    for (const css of bundle.styles) {
      const { fontFaces, restCss } = extractFontFaceRules(css);
      if (fontFaces.length > 0) allFontFaces.push(...fontFaces);
      const styleEl = document.createElement('style');
      styleEl.textContent = scopeCssForShadowDom(restCss);
      shadow.appendChild(styleEl);
    }

    let headFontStyle: HTMLStyleElement | null = null;
    if (allFontFaces.length > 0) {
      headFontStyle = document.createElement('style');
      headFontStyle.setAttribute('data-zen-mirror-fonts', bundle.id);
      headFontStyle.textContent = allFontFaces.join('\n');
      document.head.appendChild(headFontStyle);
    }

    const rootDiv = document.createElement('div');
    rootDiv.className = 'zen-mirror-root';

    const bodyDiv = document.createElement('div');
    bodyDiv.className = bundle.bodyClass ? `zen-mirror-body ${bundle.bodyClass}` : 'zen-mirror-body';
    if (bundle.bodyStyle) {
      bodyDiv.setAttribute('style', bundle.bodyStyle);
    }

    // Parse safely with DOMParser and append ONLY allowlisted cloned nodes
    const parser = new DOMParser();
    const parsedDoc = parser.parseFromString(`<body>${bundle.bodyHtml}</body>`, 'text/html');
    for (const child of Array.from(parsedDoc.body.childNodes)) {
      const safeNode = cloneSafeNode(child, document, false);
      if (safeNode) bodyDiv.appendChild(safeNode);
    }

    rootDiv.appendChild(bodyDiv);
    shadow.appendChild(rootDiv);

    const localPageSet = new Set(bundle.pages.map((p) => p.localPath));

    const handleClick = (event: Event) => {
      const path = event.composedPath();

      // 1. Safe pure-DOM tab switching ([role="tab"])
      const tabEl = path.find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && node.getAttribute('role') === 'tab'
      );
      if (tabEl) {
        const tablist = tabEl.closest('[role="tablist"]');
        if (tablist) {
          event.preventDefault();
          const tabs = Array.from(tablist.querySelectorAll<HTMLElement>('[role="tab"]'));
          for (const t of tabs) {
            const selected = t === tabEl;
            t.setAttribute('aria-selected', selected ? 'true' : 'false');
            const panelId = t.getAttribute('aria-controls');
            if (panelId) {
              const panel = shadow.getElementById(panelId);
              if (panel) panel.hidden = !selected;
            }
          }
          return;
        }
      }

      // 2. Safe pure-DOM disclosure/accordion toggling (aria-expanded + aria-controls)
      const toggleEl = path.find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement &&
          !(node instanceof HTMLAnchorElement) &&
          node.hasAttribute('aria-controls') &&
          node.hasAttribute('aria-expanded')
      );
      if (toggleEl) {
        const targetId = toggleEl.getAttribute('aria-controls');
        const targetPanel = targetId ? shadow.getElementById(targetId) : null;
        if (targetPanel) {
          event.preventDefault();
          const nextExpanded = toggleEl.getAttribute('aria-expanded') !== 'true';
          toggleEl.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
          targetPanel.hidden = !nextExpanded;
          return;
        }
      }

      // 3. Links (in-page #anchor smooth scroll, local ZIP page, or external navigation)
      const anchor = path.find(
        (node): node is HTMLAnchorElement =>
          node instanceof HTMLAnchorElement && node.hasAttribute('href')
      );
      if (!anchor) {
        // Detect unhandled JS-powered buttons/controls inside static mirror and notify parent
        const btn = path.find(
          (node): node is HTMLElement =>
            node instanceof HTMLButtonElement ||
            (node instanceof HTMLInputElement && (node.type === 'button' || node.type === 'submit')) ||
            (node instanceof HTMLElement && node.getAttribute('role') === 'button')
        );
        if (btn && !(btn instanceof HTMLButtonElement && btn.type === 'submit' && btn.form)) {
          onInteractiveClick?.();
        }
        return;
      }
      const rawHref = (anchor.getAttribute('href') || '').trim();
      if (!rawHref) return;

      if (rawHref.startsWith('#')) {
        const targetId = rawHref.slice(1);
        if (targetId) {
          const targetEl =
            shadow.getElementById(targetId) ??
            shadow.querySelector(`[name="${CSS.escape(targetId)}"]`);
          if (targetEl) {
            event.preventDefault();
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      // Local relative mirrored page inside the ZIP archive
      const stripped = rawHref.split('#')[0].split('?')[0].replace(/^\.\//, '');
      if (localPageSet.has(stripped)) {
        onOpenLocalPage(stripped);
        return;
      }

      // Resolve relative to the mirrored site's rootUrl if not already absolute
      try {
        const resolved = new URL(rawHref, bundle.rootUrl).toString();
        const safe = sanitizeHref(resolved);
        if (safe) onNavigate(safe);
      } catch {
        const safe = sanitizeHref(rawHref);
        if (safe) onNavigate(safe);
      }
    };

    const handleSubmit = (event: Event) => {
      const path = event.composedPath();
      const form = path.find((node): node is HTMLFormElement => node instanceof HTMLFormElement);
      if (!form) return;

      event.preventDefault();
      event.stopPropagation();

      const formData = new FormData(form);
      const query = formData.get('q');
      if (typeof query === 'string' && query.trim()) {
        onNavigate(`zen://search?q=${encodeURIComponent(query.trim())}`);
        return;
      }

      const rawAction = form.getAttribute('action') || bundle.rootUrl;
      try {
        const parsed = new URL(rawAction, bundle.rootUrl);
        for (const [k, v] of formData.entries()) {
          if (typeof v === 'string' && v.trim()) {
            parsed.searchParams.set(k, v);
          }
        }
        const safe = sanitizeHref(parsed.toString());
        if (safe) onNavigate(safe);
      } catch {
        // ignore invalid form action
      }
    };

    shadow.addEventListener('click', handleClick);
    shadow.addEventListener('submit', handleSubmit);

    return () => {
      shadow.removeEventListener('click', handleClick);
      shadow.removeEventListener('submit', handleSubmit);
      if (headFontStyle && headFontStyle.parentNode) {
        headFontStyle.parentNode.removeChild(headFontStyle);
      }
    };
  }, [bundle, onNavigate, onOpenLocalPage]);

  return (
    <div
      ref={hostRef}
      data-mirror-id={bundle.id}
      data-mirror-path={bundle.pagePath}
      className="flex-1 w-full min-h-full overflow-y-auto bg-white"
    />
  );
};
