/** The own light of plants leans on names in core's shader chunks: when those change, this must be known here and not on the screen. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ShaderChunk } from 'three';
import { patchFogChunks } from '../../src/core/gfx/glsl.js';
import { ownSunShadow } from '../../src/world/flora/materials.js';

test('core still declares what the short shadow lookup of plants reads', () => {
  patchFogChunks();
  assert.ok(ownSunShadow(), 'plants would fall back to the filter of core, four to eight comparisons instead of one to four');
  // The meaning of the two values that are used: place in the atlas and share of it; offset along the normal and end of all shadows.
  const text = ShaderChunk.shadowmap_pars_fragment;
  assert.ok(/\(\s*at\.x \+ cascade\.x\s*\) \* cascade\.y/.test(text), 'place in the atlas');
  assert.ok(text.includes('vSunShadowWorldNormal * cascade.z'), 'offset along the normal');
});

test('the physical light that plants leave out reads its table only where they switch it off', () => {
  const begin = ShaderChunk.lights_fragment_begin;
  const at = begin.search(/dfgLUT|gfxDfg/);         // the table, or core's function that reads it
  assert.ok(at > 0 && begin.lastIndexOf('#ifdef STANDARD', at) > begin.lastIndexOf('#endif', at));
  assert.equal(begin.slice(at + 10).search(/texture2D\( dfgLUT|gfxDfg\(/), -1);
});
