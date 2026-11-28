// ADR 015, docs/threejs-immersion/04 section 4.1: every three.js object that holds GPU memory is created through a
// scope, so one call frees all of it (sign out, HMR, the "3D stage" setting off, a second context loss). Typed with a
// duck shape so this module never imports three and stays testable in Node.

export type ResourceKind = 'geometries' | 'materials' | 'textures' | 'targets' | 'other';

export interface Disposable {
  dispose(): void;
}

type Flags = { isBufferGeometry?: boolean; isMaterial?: boolean; isTexture?: boolean; isRenderTarget?: boolean };

function kindOf(obj: Disposable): ResourceKind {
  const f = obj as Flags;
  if (f.isBufferGeometry) return 'geometries';
  if (f.isMaterial) return 'materials';
  if (f.isTexture) return 'textures';
  if (f.isRenderTarget) return 'targets';
  return 'other';
}

export interface ResourceScope {
  track<T extends Disposable>(obj: T): T;
  // Disposes one object now (a render target replaced on resize) and stops tracking it.
  release(obj: Disposable): void;
  live(): Record<ResourceKind, number>;
  // Newest first, so a target goes before the textures it was built from.
  dispose(): void;
}

export function createResourceScope(): ResourceScope {
  let items: Disposable[] = [];
  return {
    track(obj) {
      if (!items.includes(obj)) items.push(obj);
      return obj;
    },
    release(obj) {
      items = items.filter((i) => i !== obj);
      obj.dispose();
    },
    live() {
      const counts: Record<ResourceKind, number> = { geometries: 0, materials: 0, textures: 0, targets: 0, other: 0 };
      for (const item of items) counts[kindOf(item)] += 1;
      return counts;
    },
    dispose() {
      const all = items.reverse();
      items = [];
      for (const item of all) item.dispose();
    },
  };
}
