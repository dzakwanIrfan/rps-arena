import { BufferAttribute, BufferGeometry } from 'three';
import type { Role, Sprite } from '../../../components/pixel-art/sprite';
import { rampOf, type Ramp } from '../../palette';
import type { ResourceScope } from '../../resources';
import { voxelize, type DepthProfile, type RoleRamp } from '../../voxel';

// ADR 015, docs/threejs-immersion/03 section 5: voxel geometry for approved sprites, cached by sprite and palette
// class (LRU of 32), shared by every mesh that shows it. The colours come from the same palette classes the 2D
// sprites use (styles/pixel-art.css), read from the live CSS, so a skin is the same repaint in 2D and 3D.

export interface PieceSpec {
  sprite: Sprite;
  // Palette classes, as on the 2D sprite: "px-rock", "px-skin-gold", "px-rock px-rock-sealed".
  className: string;
  profile: DepthProfile;
}

const ROLES: readonly Role[] = ['o', 'f', 's', 'h'];
const CAPACITY = 32;

// The material token behind each role of a palette class, from a hidden probe element.
function roleColors(className: string): Partial<Record<Role, string>> {
  const probe = document.createElement('span');
  probe.className = `px-sprite ${className}`;
  probe.hidden = true;
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const out: Partial<Record<Role, string>> = {};
  for (const role of ROLES) out[role] = style.getPropertyValue(`--px-${role}`).trim();
  probe.remove();
  return out;
}

export interface PieceCache {
  geometry(spec: PieceSpec): BufferGeometry;
  size(): number;
}

export function createPieceCache(scope: ResourceScope, ramps: () => readonly Ramp[]): PieceCache {
  const cache = new Map<string, BufferGeometry>();
  return {
    geometry(spec) {
      const key = `${spec.sprite.name}|${spec.className}`;
      const hit = cache.get(key);
      if (hit) {
        cache.delete(key);
        cache.set(key, hit);
        return hit;
      }
      const colors = roleColors(spec.className);
      const roles: Partial<Record<Role, RoleRamp>> = {};
      for (const role of ROLES) {
        const found = colors[role] ? rampOf(colors[role]!, ramps()) : null;
        if (found) roles[role] = found;
      }
      const data = voxelize(spec.sprite, { roles, profile: spec.profile });
      const g = scope.track(new BufferGeometry());
      g.setAttribute('position', new BufferAttribute(data.position, 3));
      g.setAttribute('normal', new BufferAttribute(data.normal, 3));
      g.setAttribute('aRamp', new BufferAttribute(data.ramp, 1));
      g.setAttribute('aBase', new BufferAttribute(data.base, 1));
      g.computeBoundingSphere();
      cache.set(key, g);
      if (cache.size > CAPACITY) {
        const [oldestKey, oldest] = cache.entries().next().value as [string, BufferGeometry];
        cache.delete(oldestKey);
        scope.release(oldest);
      }
      return g;
    },
    size: () => cache.size,
  };
}
