/** Small helpers for elements. Setters remember what they wrote: nothing touches the page when nothing changed. */
export function el(tag, className, parent) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (parent) parent.append(e);
  return e;
}

/** A `<button>` that never submits. @param {(e: Event) => void} run on click or tap */
export function button(className, parent, run) {
  const b = el('button', className, parent);
  b.type = 'button';
  b.addEventListener('click', run);
  return b;
}

/** Writer of the text of an element. */
export function texter(e) {
  let shown = null;
  return (text) => {
    if (text === shown) return;
    shown = text;
    e.textContent = text;
  };
}

/** Writer of one CSS property (`transform`, `--x`, …). */
export function styler(e, name) {
  let shown = null;
  return (value) => {
    if (value === shown) return;
    shown = value;
    e.style.setProperty(name, value);
  };
}

/** Writer of a class or, with `attr`, of an attribute that is there or not. */
export function toggler(e, name, attr = false) {
  let shown = null;
  return (on) => {
    const v = Boolean(on);
    if (v === shown) return;
    shown = v;
    if (attr) e.toggleAttribute(name, v);
    else e.classList.toggle(name, v);
  };
}

/** Start a CSS animation class again from its beginning. */
export function replay(e, name) {
  e.classList.remove(name);
  void e.offsetWidth;
  e.classList.add(name);
}
