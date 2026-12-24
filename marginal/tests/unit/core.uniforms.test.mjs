/** The counter of uniform vectors that `phoneperf.compat` holds every program to. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { preprocess, uniformVectors } from '../lib/uniforms.mjs';

const rows = (source) => { const { declared, active } = uniformVectors(source); return [declared, active]; };

test('rows by type: matrices, arrays, vec3 and what shares a row', () => {
  assert.deepEqual(rows('uniform mat4 a; uniform mat3 b; uniform mat4 c[3]; void main() { a; b; c; }'), [19, 19]);
  assert.deepEqual(rows('uniform vec4 a[5]; uniform highp uvec4 b[2]; uniform float c[4]; void main() { a; b; c; }'), [11, 11]);
  assert.deepEqual(rows('uniform vec3 a, b; uniform vec2 c; uniform float d; uniform int e; void main() { a; b; c; d; e; }'), [3, 3]);
  assert.deepEqual(rows('uniform sampler2D a; uniform mediump sampler2DArray b; uniform float c; uniform bool d; uniform float e; void main() { a; b; c; d; e; }'), [2, 2]);
});

test('declared and not used counts apart', () => {
  assert.deepEqual(rows('uniform vec4 used; uniform vec4 idle[7]; // idle\n/* idle */ void main() { used; }'), [8, 1]);
});

test('structs count by member and array', () => {
  const s = 'struct Spot { vec3 position; vec3 colour; float reach; float decay; };\nuniform Spot spots[ N ];\nvoid main() { spots[0]; }';
  assert.deepEqual(rows('#define N 4\n' + s), [10, 10]);
});

test('sizes may be macros, constants and sums', () => {
  assert.deepEqual(rows('#define LIGHTS 2\n#define STEPS 3\nconst int N = 5;\nuniform vec4 a[ LIGHTS * STEPS ]; uniform vec4 b[N + 1]; void main() { a; b; }'), [12, 12]);
  assert.throws(() => rows('uniform vec4 a[UNKNOWN]; void main() {}'), /not a constant/);
  assert.throws(() => rows('uniform Thing a; void main() {}'), /unknown type/);
});

test('what the preprocessor leaves out does not count', () => {
  const source = (define) => `${define}
#if defined( RICH ) && LEVEL > 1
  uniform vec4 a[10];
  #ifdef MORE
    uniform vec4 b[10];
  #else
    uniform vec4 c;
  #endif
#elif !defined RICH
  uniform vec4 d[2];
#else
  uniform vec4 e[3];
#endif
#ifndef RICH
  uniform vec4 f;
#endif
void main() {}`;
  const declared = (define) => uniformVectors(source(define)).declared;
  assert.equal(declared('#define RICH\n#define LEVEL 2'), 11);
  assert.equal(declared('#define RICH\n#define LEVEL 2\n#define MORE'), 20);
  assert.equal(declared('#define RICH\n#define LEVEL 1\n#define MORE'), 3);
  assert.equal(declared(''), 3);
  assert.equal(declared('#define RICH\n#undef RICH'), 3);
  assert.throws(() => preprocess('#if 1\n'), /endif/);
});
