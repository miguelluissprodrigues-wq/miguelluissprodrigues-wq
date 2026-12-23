/**
 * Default `ctx.env` (DESIGN 4.4): a clear summer midday, written by the environment system
 * once it exists.
 */
import { Color, Vector2, Vector3 } from 'three';

/** Unit vector towards compass azimuth `a` and elevation `e`, radians. */
export function skyDirection(a, e, out = new Vector3()) {
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

/**
 * Light of core's stand-in sky, used until an environment system exists: the brightness of
 * `skyColor` with a twentieth of its colour. The blue of a clear sky on its own, without the light
 * that clouds and surroundings throw back, turns every shadow blue.
 */
export function plainSkyLight(skyColor, out = new Color()) {
  const grey = 0.2126 * skyColor.r + 0.7152 * skyColor.g + 0.0722 * skyColor.b;
  return out.setRGB(grey, grey, grey).lerp(skyColor, 0.05);
}

export function createEnv() {
  const rad = Math.PI / 180;
  const sunDir = skyDirection(215 * rad, 56 * rad);
  const sunColor = new Color(1, 0.94, 0.84);
  const moonDir = skyDirection(35 * rad, -20 * rad);
  return {
    sunDir, sunColor, sunIntensity: 3.4,
    moonDir, moonColor: new Color(0.62, 0.72, 0.95), moonIntensity: 0,
    /** The one directional light of the frame: sun by day, moon by night. */
    key: { dir: sunDir.clone(), color: sunColor.clone(), intensity: 3.4 },
    /** Ground colour of the hemisphere light and its intensity. */
    ambientColor: new Color(0.44, 0.38, 0.29),
    ambientIntensity: 1.5,
    /** Sky colour at the horizon; also the default background. */
    skyColor: new Color(0.3, 0.55, 0.92),
    fogColor: new Color(0.4, 0.62, 0.88),
    fogDensity: 0.00011,
    night: 0,
    dusk: 0,
    clock: 12,
    weather: { kind: 'clear', rain: 0, fog: 0, cloud: 0.1, wetness: 0, wind: new Vector2(3, 3) },
    exposure: 0.8,
  };
}
