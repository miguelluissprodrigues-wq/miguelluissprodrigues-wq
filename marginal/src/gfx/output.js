/**
 * `OutputPass` (tone mapping and sRGB, untouched) followed by two things that belong after them:
 * the fade to a colour, which must arrive at exactly that colour, and half a step of noise, without
 * which the 8 bits of the canvas show as bands in a clear sky.
 */
import { SRGBColorSpace } from 'three';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { patch } from './smaa.js';

export class FinalPass extends OutputPass {
  constructor() {
    super();
    const { material } = this;
    this._fade = [0, 0, 0, 0];
    this._scratch = { r: 0, g: 0, b: 0 };
    this.uniforms.fade = { value: this._fade };
    this.uniforms.dither = { value: 1 };
    const source = material.fragmentShader;
    const end = source.lastIndexOf('}');
    material.fragmentShader = patch(source.slice(0, end), 'varying vec2 vUv;', 'varying vec2 vUv;\nuniform vec4 fade;\nuniform float dither;') + /* glsl */`
      float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
      gl_FragColor.rgb = mix(gl_FragColor.rgb + dither * noise / 255.0, fade.rgb, fade.a);
      gl_FragColor.a = 1.0;
    }`;
  }

  /** @param {{ color: import('three').Color, amount: number }} fade colour in linear light */
  apply({ color, amount }) {
    color.getRGB(this._scratch, SRGBColorSpace);
    this._fade[0] = this._scratch.r;
    this._fade[1] = this._scratch.g;
    this._fade[2] = this._scratch.b;
    this._fade[3] = amount;
  }
}
