/**
 * Localisation: `ctx.i18n` and `ctx.t` (DESIGN 4.9). Two languages, `en` and `pt`
 * (European Portuguese). Every module registers its own strings under its system id.
 */
export const LANGUAGES = ['en', 'pt'];

export class I18n {
  /**
   * @param {object} [o]
   * @param {string} [o.lang] initial language
   * @param {(lang: string) => void} [o.onChange] called after a change
   */
  constructor({ lang = 'en', onChange = () => {} } = {}) {
    this.lang = LANGUAGES.includes(lang) ? lang : 'en';
    this.onChange = onChange;
    this._strings = { en: new Map(), pt: new Map() };
    this._unknown = new Set();
    this.t = this.t.bind(this);
  }

  /**
   * Register strings. Registering a key again replaces it.
   * @param {string} namespace the system id
   * @param {{ en: Record<string, string>, pt: Record<string, string> }} strings flat or nested one level or more
   */
  register(namespace, strings) {
    const add = (map, prefix, node) => {
      for (const [k, v] of Object.entries(node || {})) {
        if (v && typeof v === 'object') add(map, prefix + k + '.', v);
        else map.set(prefix + k, String(v));
      }
    };
    for (const lang of LANGUAGES) add(this._strings[lang], namespace + '.', strings[lang]);
  }

  /**
   * Translate `'namespace.key'`; `{name}` in the text is replaced by `vars.name`. Falls
   * back to the other language, then to the key itself.
   */
  t(key, vars) {
    let s = this._strings[this.lang].get(key);
    if (s === undefined) s = this._strings.en.get(key) ?? this._strings.pt.get(key);
    if (s === undefined) {
      this._unknown.add(key);
      return key;
    }
    return vars ? s.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name]) : all)) : s;
  }

  /** True when the key exists in the current language. */
  has(key) {
    return this._strings[this.lang].has(key);
  }

  /** Change the language; emits `i18n:change`. */
  setLanguage(lang) {
    if (!LANGUAGES.includes(lang) || lang === this.lang) return;
    this.lang = lang;
    this.onChange(lang);
  }

  /** Format a number for the current language: 1,250.5 or 1 250,5. */
  number(value, digits = 0) {
    const [int, frac] = Math.abs(value).toFixed(digits).split('.');
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, this.lang === 'pt' ? '\u00a0' : ',');
    const sign = value < 0 && Number(value.toFixed(digits)) !== 0 ? '\u2212' : '';
    return sign + grouped + (frac ? (this.lang === 'pt' ? ',' : '.') + frac : '');
  }

  /** Keys that lack a language, as `'pt:ui.play'`, and unregistered keys that were asked for, as `'?:ui.x'`. */
  missing() {
    const out = [];
    const { en, pt } = this._strings;
    for (const k of en.keys()) if (!pt.has(k)) out.push('pt:' + k);
    for (const k of pt.keys()) if (!en.has(k)) out.push('en:' + k);
    for (const k of this._unknown) if (!en.has(k) && !pt.has(k)) out.push('?:' + k);
    return out;
  }
}

/** Language of the browser: `pt` for any Portuguese, else `en`. */
export function browserLanguage(list) {
  return /^pt\b/i.test((list && list[0]) || '') ? 'pt' : 'en';
}
