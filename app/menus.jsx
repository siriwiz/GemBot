import { useLayoutEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export function MenuItem({ children, selected, onClick, danger, disabled, keepOpen }) {
  return <button type="button" role={selected === undefined ? "menuitem" : "menuitemradio"}
    aria-checked={selected} tabIndex={-1} data-menu-item="" data-keep-open={keepOpen || undefined} disabled={disabled}
    className={danger ? "menu-item-danger" : ""} onClick={onClick}>
    {children}{selected && <Check size={14} className="menu-selection" />}
  </button>;
}

export function ActionMenu({ label, trigger, children, placement = "below", align = "start", caret = false, className = "", disabled = false, onOpenChange, panelClassName = "" }) {
  const id = useId();
  const anchor = useRef(null);
  const panel = useRef(null);
  const [open, setOpen] = useState(false);
  const getItems = () => Array.from(panel.current?.querySelectorAll("[data-menu-item]:not(:disabled)") || []);

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      if (!anchor.current || !panel.current) return;
      const rect = anchor.current.getBoundingClientRect();
      const menu = panel.current;
      const view = window.visualViewport;
      const leftEdge = (view?.offsetLeft || 0) + 8;
      const rightEdge = (view?.offsetLeft || 0) + (view?.width || window.innerWidth) - 8;
      const topEdge = (view?.offsetTop || 0) + 8;
      const bottomEdge = (view?.offsetTop || 0) + (view?.height || window.innerHeight) - 8;
      const spaceAbove = rect.top - topEdge - 6;
      const spaceBelow = bottomEdge - rect.bottom - 6;
      const height = Math.min(300, menu.scrollHeight + 2);
      const preferred = placement === "above" ? spaceAbove : spaceBelow;
      const above = preferred >= height ? placement === "above" : spaceAbove > spaceBelow;
      const available = above ? spaceAbove : spaceBelow;
      const width = menu.offsetWidth;
      const left = align === "end" ? rect.right - width : rect.left;
      menu.style.maxHeight = Math.max(32, Math.min(available, 300)) + "px";
      menu.style.left = Math.max(leftEdge, Math.min(left, rightEdge - width)) + "px";
      menu.style.top = Math.max(topEdge, above ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6) + "px";
      menu.dataset.positioned = "true";
    }
    place();
    const items = getItems();
    (items.find(item => item.getAttribute("aria-checked") === "true") || items[0])?.focus({ preventScroll: true });
    function followScroll(event) {
      if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) place();
    }
    const observer = panelClassName ? new ResizeObserver(place) : null;
    if (observer && panel.current) observer.observe(panel.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", followScroll, true);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", followScroll, true);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [open, placement, align, panelClassName]);

  function navigate(event) {
    const items = getItems();
    if (event.target instanceof HTMLInputElement && ["Home", "End"].includes(event.key)) return;
    const index = items.indexOf(document.activeElement);
    const next = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: index <= 0 ? items.length - 1 : index - 1,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      items[next]?.focus({ preventScroll: false });
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      panel.current?.hidePopover();
      anchor.current?.focus();
    } else if (event.key === "Tab") {
      panel.current?.hidePopover();
      anchor.current?.focus();
    }
  }

  return <div className="menu-anchor">
    <button type="button" ref={anchor} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
      aria-controls={id} popoverTarget={id} disabled={disabled} className={"menu-trigger " + className}
      onKeyDown={event => {
        if (event.key === "ArrowDown" && !open) {
          event.preventDefault();
          panel.current?.showPopover();
        }
      }}>
      {trigger}{caret && <ChevronDown size={13} className="menu-caret" />}
    </button>
    <div ref={panel} id={id} className={"menu-popup " + panelClassName} role="menu" aria-label={label} popover="auto"
      onToggle={event => {
        const next = event.newState === "open";
        if (!next) delete event.currentTarget.dataset.positioned;
        setOpen(next);
        onOpenChange?.(next);
      }}
      onKeyDown={navigate}
      onClick={event => {
        const item = event.target.closest("[data-menu-item]");
        if (item && !item.dataset.keepOpen) {
          panel.current?.hidePopover();
          if (panelClassName) anchor.current?.focus();
        }
      }}>
      {children}
    </div>
  </div>;
}