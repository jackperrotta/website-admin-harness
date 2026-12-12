// Serve this file from the reviewed website and set data-admin-origin on its script tag.
(() => {
  const admin = document.currentScript?.dataset.adminOrigin;
  if (!admin || window === top || top === parent) return;
  let picking = false;
  let highlighted;
  let previousOutline;
  let previousPriority;
  const send = (type, data = {}) => top.postMessage({vitrisAnnotation: 1, type, path: location.pathname, ...data}, admin);
  function clear() {
    if (highlighted) highlighted.style.setProperty('outline', previousOutline, previousPriority);
    highlighted = undefined;
  }
  function highlight(element) {
    clear();
    if (!element.style) return;
    highlighted = element;
    previousOutline = element.style.getPropertyValue('outline');
    previousPriority = element.style.getPropertyPriority('outline');
    element.style.setProperty('outline', '3px solid #8453db', 'important');
  }
  function label(element) {
    return element.closest('form,[contenteditable],input,textarea,select') ? '' :
      (element.getAttribute('aria-label') || element.getAttribute('alt') || element.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  }
  function selector(element) {
    const parts = [];
    for (let node = element; node && parts.length < 12; node = node.parentElement) {
      if (node.id && document.querySelectorAll('#' + CSS.escape(node.id)).length === 1) {
        parts.unshift('#' + CSS.escape(node.id));
        break;
      }
      const tag = node.localName;
      const siblings = node.parentElement ? [...node.parentElement.children].filter(child => child.localName === tag) : [];
      parts.unshift(siblings.length > 1 ? tag + ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')' : tag);
    }
    return parts.join(' > ');
  }
  addEventListener('message', event => {
    if (event.origin !== admin || event.source !== top || event.data?.vitrisAnnotation !== 1) return;
    if (event.data.type === 'hello') send('ready');
    if (event.data.type === 'locate') {
      const target = event.data.anchor;
      if (!target || typeof target.selector !== 'string' || target.selector.length > 600) return;
      clear();
      let matches;
      try { matches = document.querySelectorAll(target.selector); } catch { matches = []; }
      const element = matches.length === 1 && matches[0];
      const found = !!element && element.localName === target.tag && (!target.text || label(element) === target.text);
      if (found) { element.scrollIntoView({block: 'center'}); highlight(element); }
      send('located', {found, id: event.data.id});
    }
    if (event.data.type === 'pick') {
      picking = event.data.enabled === true;
      if (!picking) clear();
    }
  });
  addEventListener('pointerover', event => {
    if (!picking || !(event.target instanceof HTMLElement)) return;
    highlight(event.target);
  }, true);
  addEventListener('keydown', event => {
    if (event.key === 'Escape' && picking) { clear(); picking = false; send('cancel'); }
  }, true);
  addEventListener('click', event => {
    if (!picking || !(event.target instanceof Element)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    picking = false;
    const element = event.target;
    highlight(element);
    send('selected', {anchor: {
      selector: selector(element), text: label(element), tag: element.localName,
      x: Math.round(event.clientX), y: Math.round(event.clientY),
      width: innerWidth, height: innerHeight,
      scrollX: Math.max(0, Math.round(scrollX)), scrollY: Math.max(0, Math.round(scrollY))
    }});
  }, true);
  send('ready');
})();
