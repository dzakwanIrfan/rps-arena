import { ROLES, spriteToPaths, type Role, type Sprite } from './sprite';
import { LOGO_EMBLEM } from './wordmark';

// A sprite as a standalone SVG document. A favicon cannot read CSS variables, so each role gets a literal colour.
export function spriteToSvg(sprite: Sprite, fills: Partial<Record<Role, string>>): string {
  const paths = spriteToPaths(sprite);
  const body = ROLES.map((role) => (paths[role] && fills[role] ? `<path d="${paths[role]}" fill="${fills[role]}"/>` : '')).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sprite.w} ${sprite.h}" shape-rendering="crispEdges">${body}</svg>`;
}

// The browser tab shows the emblem. Its colours come from the same palette class the page uses (.px-emblem), read
// once from a hidden probe element, so pixel-art.css stays the only place they are defined.
export function installFavicon(doc: Document = document): void {
  const probe = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  probe.setAttribute('class', 'px-sprite px-emblem');
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  doc.body.append(probe);
  const style = getComputedStyle(probe);
  const fills = Object.fromEntries(ROLES.map((role) => [role, style.getPropertyValue(`--px-${role}`).trim()])) as Record<Role, string>;
  probe.remove();
  if (ROLES.some((role) => !fills[role])) return; // stylesheet not applied: keep the empty icon rather than a black one

  let link = doc.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = doc.createElement('link');
    link.rel = 'icon';
    doc.head.append(link);
  }
  link.type = 'image/svg+xml';
  link.href = `data:image/svg+xml,${encodeURIComponent(spriteToSvg(LOGO_EMBLEM, fills))}`;
}
