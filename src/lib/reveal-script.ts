/**
 * Scroll reveal. The load-in animations (panels, .anim-*, .count-hold; see
 * globals.css) are paused under html.reveal and play when their element
 * scrolls into view, once.
 *
 * Inline in <head> so it runs before the first paint and sees elements as the
 * HTML streams in (a MutationObserver also catches pages rendered later by
 * client navigation). It never touches React's attributes: it plays the CSS
 * animations through the Web Animations API (play() overrides the paused CSS
 * play-state), so hydration sees exactly the server's HTML. Only the class on
 * <html> changes, and the root layout allows that with suppressHydrationWarning.
 *
 * Without IntersectionObserver (or without JavaScript) nothing is paused and
 * the animations simply play on load. Reduced motion turns them all off in CSS.
 */
export const REVEAL_SCRIPT = `(() => {
  if (!('IntersectionObserver' in window) || !Element.prototype.getAnimations) return;
  const SELECTOR = '.panel, .anim-rise, .anim-pop, .anim-grow-x, .anim-grow-y, .count-hold';
  const root = document.documentElement;
  root.classList.add('reveal');
  const play = (el) => {
    // Scrolled into view: panels and tiles start at once instead of waiting
    // for their place in the load-in stagger.
    const late = window.scrollY > 0;
    for (const a of el.getAnimations()) {
      if (late && (el.matches('.panel, .anim-rise'))) a.effect.updateTiming({ delay: 0 });
      a.play();
    }
  };
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      play(e.target);
    }
  }, { rootMargin: '0px 0px -8% 0px' });
  // An element is watched until it plays. Hiding and showing it again
  // (display: none, e.g. a role switch) restarts its CSS animation, paused
  // again, so an element with a paused animation is watched once more.
  const waiting = (el) => el.getAnimations().some((a) => a.playState === 'paused');
  const seen = new WeakSet();
  const watch = (node) => {
    if (!(node instanceof Element)) return;
    const found = node.matches(SELECTOR) ? [node] : [];
    for (const el of node.querySelectorAll(SELECTOR)) found.push(el);
    for (const el of found) {
      if (seen.has(el) && !waiting(el)) continue;
      seen.add(el);
      io.observe(el);
    }
  };
  // New elements (streaming, client navigation), and elements shown or
  // restyled later: a class change, or a parent's hidden / open toggled.
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') watch(r.target);
      else for (const n of r.addedNodes) watch(n);
    }
  }).observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'hidden', 'open'],
  });
  watch(root);
})();`;
