import { BufferGeometry, DataTexture, ShaderMaterial, WebGLRenderTarget } from 'three';
import { describe, expect, it } from 'vitest';
import { createResourceScope } from './resources';

// docs/threejs-immersion/04 section 4.1: three's objects fire a 'dispose' event, so freeing can be tested without WebGL.
describe('createResourceScope', () => {
  it('counts what it tracks and disposes all of it, newest first', () => {
    const scope = createResourceScope();
    const order: string[] = [];
    const geometry = scope.track(new BufferGeometry());
    const material = scope.track(new ShaderMaterial());
    const texture = scope.track(new DataTexture(new Uint8Array(4), 1, 1));
    const target = scope.track(new WebGLRenderTarget(2, 2));
    geometry.addEventListener('dispose', () => order.push('geometry'));
    material.addEventListener('dispose', () => order.push('material'));
    texture.addEventListener('dispose', () => order.push('texture'));
    target.addEventListener('dispose', () => order.push('target'));
    expect(scope.live()).toEqual({ geometries: 1, materials: 1, textures: 1, targets: 1, other: 0 });

    scope.dispose();
    expect(order).toEqual(['target', 'texture', 'material', 'geometry']);
    expect(scope.live()).toEqual({ geometries: 0, materials: 0, textures: 0, targets: 0, other: 0 });
  });

  it('releases one object early and never tracks the same one twice', () => {
    const scope = createResourceScope();
    const target = scope.track(new WebGLRenderTarget(2, 2));
    scope.track(target);
    let disposed = 0;
    target.addEventListener('dispose', () => (disposed += 1));
    scope.release(target);
    scope.dispose();
    expect(disposed).toBe(1);
    expect(scope.live().targets).toBe(0);
  });
});
