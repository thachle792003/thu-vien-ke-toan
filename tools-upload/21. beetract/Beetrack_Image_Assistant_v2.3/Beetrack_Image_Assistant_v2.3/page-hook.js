(() => {
  if (window.__BIA_PAGE_HOOK__) return;
  window.__BIA_PAGE_HOOK__ = true;

  let armed = false;
  const origClick = HTMLInputElement.prototype.click;
  const tokenMap = new WeakMap();
  let seq = 0;

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.__bia !== "page") return;
    if (event.data.type === "SET_ARMED") {
      armed = Boolean(event.data.value);
    } else if (event.data.type === "DISPATCH_NATIVE_CLICK") {
      const target = document.querySelector(`[data-bia-hook-id="${event.data.hookId}"]`);
      if (target) {
        target.removeAttribute("data-bia-hook-id");
        origClick.call(target);
      }
    }
  });

  HTMLInputElement.prototype.click = function (...args) {
    if (
      armed &&
      this &&
      this.type === "file" &&
      this.id !== "bia-filepicker" &&
      !this.hasAttribute("data-bia-bypass")
    ) {
      let hookId = tokenMap.get(this);
      if (!hookId) {
        hookId = `bia_h_${++seq}_${Date.now()}`;
        tokenMap.set(this, hookId);
      }
      this.setAttribute("data-bia-hook-id", hookId);
      window.postMessage(
        { __bia: "content", type: "INTERCEPTED_FILE_CLICK", hookId },
        "*"
      );
      return;
    }
    return origClick.apply(this, args);
  };
})();
