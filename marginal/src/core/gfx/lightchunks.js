/**
 * What this game changes in the light of three's own materials, for all of them at once (they are patched in `ShaderChunk`
 * before the first program is compiled):
 *
 * - Shadows of the sun: three cascades chosen by place, a fixed soft filter without noise (`shadows.js` fills the matrices).
 * - Shadows of clouds on the sun's light, worked out at the vertices: no texture unit of the fragment shader.
 * - Lights that do not reach a pixel cost nothing there.
 * - The environment map lights matt surfaces with `IBL_DIFFUSE` of its strength (the hemisphere light gives the rest) and is
 *   mirrored at full strength.
 * - `gfx_surround`: the hook for what the surroundings do to the light of the sky (`SURROUND` below).
 */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, ShaderChunk } from 'three';
import { shareUniform } from './haze.js';

/** Share of the captured sky in the light on matt surfaces; `light.js` of the environment system counts on it. */
export const IBL_DIFFUSE = 0.4;
/** Cascades the shaders are built for. A tier with fewer leaves the last ones empty. */
export const CASCADES = 3;

/**
 * Hook of the surroundings. Two chunks, both empty of effect here:
 * `gfx_surround_pars_fragment`: uniforms and functions, once per shader (add uniforms with `shareUniform`);
 * `gfx_surround_fragment`: statements after all light of the sky is gathered and before it meets the material. They see
 * `geometryPosition`, `geometryNormal`, `geometryViewDir` (view space), `material.roughness` (STANDARD) and may set
 *   gfxSkyOpen     0…1, share of the open sky a matt surface sees,
 *   gfxMirrorOpen  0…1, the same for the mirror image,
 *   gfxBounce      irradiance thrown back by the surroundings (E lights white to E / π).
 * To fill them, assign the two strings before the first program is compiled.
 */
const SURROUND = {
  gfx_surround_pars_fragment: '',
  gfx_surround_fragment: '',
};

const APPLY_SURROUND = `
#if defined( RE_IndirectDiffuse )
  {
    float gfxSkyOpen = 1.0;
    #if defined( DOUBLE_SIDED ) && ! defined( USE_CLEARCOAT )
      float gfxMirrorOpen = 0.4;                       // leaves, grass, awnings: a sheet among others, not a free mirror
    #else
      float gfxMirrorOpen = 1.0;
    #endif
    vec3 gfxBounce = vec3( 0.0 );
    #include <gfx_surround_fragment>
    irradiance = irradiance * gfxSkyOpen + gfxBounce;
    iblIrradiance *= gfxSkyOpen;
    #if defined( RE_IndirectSpecular )
      radiance *= gfxMirrorOpen;
      clearcoatRadiance *= gfxMirrorOpen;
    #endif
  }
#endif
`;

/** 5 × 5 tent from nine hardware-filtered comparisons, exact at any position: no dots, no steps. */
const FILTER = `
#if defined( SHADOWMAP_TYPE_PCF )
  float gfxSoftShadow( sampler2DShadow shadowMap, vec2 mapSize, vec2 tile, vec3 at ) {
    vec2 uv = at.xy * mapSize;
    vec2 base = floor( uv + 0.5 );
    vec2 s = uv + 0.5 - base;
    base -= 0.5;
    vec2 w0 = 4.0 - 3.0 * s; vec2 w2 = 1.0 + 3.0 * s;
    vec2 o0 = ( 3.0 - 2.0 * s ) / w0 - 2.0; vec2 o1 = ( 3.0 + s ) / 7.0; vec2 o2 = s / w2 + 2.0;
    vec2 k = vec2( tile.y, 1.0 ) / mapSize;
    vec2 a = base * k + vec2( tile.x * tile.y, 0.0 );
    vec2 p0 = a + o0 * k; vec2 p1 = a + o1 * k; vec2 p2 = a + o2 * k;
    float sum = w0.y * ( w0.x * texture( shadowMap, vec3( p0.x, p0.y, at.z ) ) + 7.0 * texture( shadowMap, vec3( p1.x, p0.y, at.z ) ) + w2.x * texture( shadowMap, vec3( p2.x, p0.y, at.z ) ) );
    sum += 7.0 * ( w0.x * texture( shadowMap, vec3( p0.x, p1.y, at.z ) ) + 7.0 * texture( shadowMap, vec3( p1.x, p1.y, at.z ) ) + w2.x * texture( shadowMap, vec3( p2.x, p1.y, at.z ) ) );
    sum += w2.y * ( w0.x * texture( shadowMap, vec3( p0.x, p2.y, at.z ) ) + 7.0 * texture( shadowMap, vec3( p1.x, p2.y, at.z ) ) + w2.x * texture( shadowMap, vec3( p2.x, p2.y, at.z ) ) );
    return sum / 144.0;
  }
#endif
`;

/**
 * The finest cascade that holds the point, blended into the next one along its border. Which one it is depends on the place
 * alone, not on the view: a cascade that is drawn only now and then needs nothing else to stay right.
 * `sunShadowCascade[ i ]`: place in the atlas, 1 / number of places (0: no such cascade), offset along the normal in metres,
 * and depth of view at which all shadows end.
 */
const SUN_SHADOW = `
    float getSunShadow( sampler2DShadow shadowMap, SunLightShadow sunLightShadow, int shadowIndex ) {
      float lit = 0.0;
      float rest = 1.0;
      float reach = 1.0;
      for ( int i = 0; i < SUN_LIGHT_CASCADES; i ++ ) {
        vec4 cascade = sunShadowCascade[ shadowIndex * SUN_LIGHT_CASCADES + i ];
        if ( cascade.y == 0.0 || vSunShadowWorldPosition.w > cascade.w ) break;
        reach = cascade.w;
        vec3 at = ( sunShadowMatrix[ shadowIndex * SUN_LIGHT_CASCADES + i ] * vec4( vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * cascade.z, 1.0 ) ).xyz;
        vec2 out2 = abs( at.xy - 0.5 ) * 2.0;
        float share = rest * ( 1.0 - smoothstep( 0.88, 1.0 - 8.0 / sunLightShadow.shadowMapSize.x, max( out2.x, out2.y ) ) );
        if ( share <= 0.0 ) continue;
        lit += share * gfxSoftShadow( shadowMap, sunLightShadow.shadowMapSize, cascade.xy, vec3( at.xy, clamp( at.z, 0.0, 1.0 ) ) );
        rest -= share;
        if ( rest < 0.004 ) break;
      }
      lit += rest;
      return mix( mix( lit, 1.0, smoothstep( 0.88, 1.0, vSunShadowWorldPosition.w / reach ) ), 1.0, 1.0 - sunLightShadow.shadowIntensity );
    }

  #endif

  #if NUM_POINT_LIGHT_SHADOWS > 0`;

/**
 * Shade of the clouds: the cover of the drawn clouds at the place where the ray to the sun meets them.
 * `uGfxCloud[0]`: offset x, z of the clouds in metres, 1 / size of the picture, cover above which the shade begins;
 * `uGfxCloud[1]`: way to the sun per metre of height in x and z, height of the clouds, strength (0: none).
 */
export const CLOUD_SHADE_GLSL = `
uniform sampler2D uGfxClouds;
uniform vec4 uGfxCloud[2];
float gfxCloudShade(vec3 at) {
  if (uGfxCloud[1].w <= 0.0) return 1.0;
  vec2 p = at.xz + uGfxCloud[1].xy * max(uGfxCloud[1].z - at.y, 0.0) + uGfxCloud[0].xy;
  float cover = textureLod(uGfxClouds, p * uGfxCloud[0].z, 1.5).r;
  return 1.0 - uGfxCloud[1].w * smoothstep(uGfxCloud[0].w + 0.03, uGfxCloud[0].w + 0.16, cover);
}
`;
/**
 * The clouds' picture, 256 × 256: cover in red. One object for the whole session, because every material keeps the one it was
 * made with; the environment system fills it and draws its own clouds from it.
 */
const PICTURE = 256;
export const cloudPicture = new DataTexture(new Uint8Array(PICTURE * PICTURE * 4), PICTURE, PICTURE, RGBAFormat);
Object.assign(cloudPicture, {
  name: 'core.clouds', wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
  generateMipmaps: true, colorSpace: NoColorSpace, needsUpdate: true,
});
export const cloudUniforms = { uGfxClouds: { value: cloudPicture }, uGfxCloud: { value: new Float32Array(8) } };

function swap(name, from, to) {
  const text = ShaderChunk[name];
  if (!text.includes(from)) throw new Error(`three's shader chunk ${name} has changed: no "${from.slice(0, 60)}"`);
  ShaderChunk[name] = text.replace(from, () => to);
}

function cut(name, from, until, to) {
  const text = ShaderChunk[name];
  const a = text.indexOf(from);
  const b = text.indexOf(until, a);
  if (a < 0 || b < 0) throw new Error(`three's shader chunk ${name} has changed: no "${from.slice(0, 60)}"`);
  ShaderChunk[name] = text.slice(0, a) + to + text.slice(b + until.length);
}

const SHADED = 'defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0';

/** Once, before the first material is compiled. */
export function patchLightChunks() {
  if (ShaderChunk.gfx_surround_fragment !== undefined) return;
  Object.assign(ShaderChunk, SURROUND);
  shareUniform('uGfxCloud', cloudUniforms.uGfxCloud);
  shareUniform('uGfxClouds', cloudUniforms.uGfxClouds);

  const pars = 'shadowmap_pars_fragment';
  swap(pars, '#define SUN_LIGHT_CASCADES 2', `#define SUN_LIGHT_CASCADES ${CASCADES}`);
  swap(pars, 'varying vec4 vSunShadowWorldPosition;', 'varying vec4 vSunShadowWorldPosition;\n\t\tvarying float vGfxCloudShade;');
  cut(pars, 'float getSunShadow(', '#if NUM_POINT_LIGHT_SHADOWS > 0', `${FILTER}\n${SUN_SHADOW}`);

  swap('shadowmap_pars_vertex', 'varying vec4 vSunShadowWorldPosition;', `varying vec4 vSunShadowWorldPosition;\n\t\tvarying float vGfxCloudShade;\n${CLOUD_SHADE_GLSL}`);
  swap('shadowmap_vertex', 'vSunShadowWorldNormal = shadowWorldNormal;', 'vSunShadowWorldNormal = shadowWorldNormal;\n\t\tvGfxCloudShade = gfxCloudShade( worldPosition.xyz );');

  const begin = 'lights_fragment_begin';
  const direct = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const text = ShaderChunk[begin];
  if (text.split(direct).length !== 5) throw new Error("three's shader chunk lights_fragment_begin has changed");
  ShaderChunk[begin] = text.split(direct).join(`if ( directLight.visible ) { ${direct} }`);
  swap(begin, 'getSunLightInfo( sunLight, directLight );', `getSunLightInfo( sunLight, directLight );
    #if ${SHADED}
      directLight.color *= vGfxCloudShade;
    #endif
`);
  // In full shadow the sun needs no evaluation either.
  swap(begin, 'getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX ) : 1.0;', `getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX ) : 1.0;
    directLight.visible = directLight.visible && directLight.color != vec3( 0.0 );`);
  ShaderChunk.lights_pars_begin += '\n#include <gfx_surround_pars_fragment>\n';
  ShaderChunk.lights_fragment_maps += APPLY_SURROUND;

  swap('envmap_physical_pars_fragment', 'return PI * envMapColor.rgb * envMapIntensity;', `return PI * ${IBL_DIFFUSE} * envMapColor.rgb * envMapIntensity;`);
}
