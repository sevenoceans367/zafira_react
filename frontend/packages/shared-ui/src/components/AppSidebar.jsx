import React, { useEffect, useRef } from 'react';
import { theme } from '../theme.js';
import sevenOceanLogo from '../../../../assets/sevenOceanLogo.svg';
import sevenOceanText from '../../../../assets/sevenoceanText.svg';
import './AppSidebar.css';

const VIEWPORT_EDGE = 12;
/** How long an open flyout survives after the pointer leaves its item. */
const FLYOUT_CLOSE_DELAY_MS = 500;
/** How long the pointer must rest on another item before the open flyout switches to it. */
const FLYOUT_SWITCH_DELAY_MS = 150;

function clearFlyoutAnchor(menu) {
  if (!menu) return;
  menu.style.top = '';
  menu.style.left = '';
  menu.style.maxHeight = '';
  menu.removeAttribute('data-anchored');
}

function positionTreeviewFlyout(treeviewLi) {
  const menu = Array.from(treeviewLi.children).find(
    (el) => el.classList?.contains('treeview-menu'),
  );
  if (!menu) return;

  const liRect = treeviewLi.getBoundingClientRect();
  const gap = 6;
  const vh = window.innerHeight;
  menu.style.left = `${Math.round(liRect.right + gap)}px`;
  menu.style.top = `${Math.round(liRect.top)}px`;
  menu.style.maxHeight = '';
  void menu.offsetHeight;

  const rect = menu.getBoundingClientRect();
  let top = liRect.top;
  if (rect.bottom > vh - VIEWPORT_EDGE) {
    top -= rect.bottom - (vh - VIEWPORT_EDGE);
  }
  if (top < VIEWPORT_EDGE) {
    top = VIEWPORT_EDGE;
    menu.style.maxHeight = `${Math.max(160, vh - VIEWPORT_EDGE * 2)}px`;
  }
  menu.style.top = `${Math.round(top)}px`;
  menu.setAttribute('data-anchored', 'true');
}

const AppSidebar = ({ isOpen, children }) => {
  const asideRef = useRef(null);

  useEffect(() => {
    const root = asideRef.current;
    if (!root) return undefined;

    // Hover intent: the flyout sits a few px right of the sidebar, so the pointer
    // briefly leaves the item while crossing to it. Keep the open flyout alive for
    // a grace period, and hold off switching to an item crossed on the way.
    let openLi = null;
    let closeTimer = 0;
    let switchTimer = 0;
    let pendingLi = null;

    const flyoutOf = (li) => Array.from(li.children).find((el) => el.classList?.contains('treeview-menu'));

    const schedulePosition = (li) => {
      // Position immediately so the menu never paints at CSS left/top 0.
      positionTreeviewFlyout(li);
      requestAnimationFrame(() => positionTreeviewFlyout(li));
    };

    const cancelClose = () => {
      clearTimeout(closeTimer);
      closeTimer = 0;
    };

    const cancelSwitch = () => {
      clearTimeout(switchTimer);
      switchTimer = 0;
      pendingLi = null;
    };

    const activate = (li) => {
      cancelClose();
      cancelSwitch();
      if (openLi && openLi !== li && !openLi.contains(li)) clearFlyoutAnchor(flyoutOf(openLi));
      openLi = li;
      schedulePosition(li);
    };

    const handleOver = (event) => {
      const li = event.target.closest?.('li.treeview');
      if (!li || !root.contains(li)) return;
      if (openLi && openLi.contains(li)) {
        // Back on the open item or its flyout before the grace period ran out.
        cancelClose();
        cancelSwitch();
        schedulePosition(li);
        return;
      }
      if (event.type === 'mouseover' && openLi && closeTimer) {
        // Crossing another item on the way to the open flyout: switch only if the pointer stays.
        if (pendingLi === li) return;
        cancelSwitch();
        pendingLi = li;
        switchTimer = setTimeout(() => activate(li), FLYOUT_SWITCH_DELAY_MS);
        return;
      }
      activate(li);
    };

    const handleLeave = (event) => {
      const li = event.target.closest?.('li.treeview');
      if (!li || !root.contains(li)) return;
      const next = event.relatedTarget;
      // Stay open while pointer moves into any descendant (including position:fixed nested menus).
      if (next instanceof Node && li.contains(next)) return;
      if (li === pendingLi) {
        cancelSwitch();
        return;
      }
      if (li !== openLi) {
        clearFlyoutAnchor(flyoutOf(li));
        return;
      }
      cancelClose();
      closeTimer = setTimeout(() => {
        closeTimer = 0;
        if (openLi !== li || li.matches(':hover')) return;
        clearFlyoutAnchor(flyoutOf(li));
        openLi = null;
      }, FLYOUT_CLOSE_DELAY_MS);
    };

    const repositionOpen = () => {
      root.querySelectorAll('li.treeview:hover, li.treeview.open, li.treeview:focus-within').forEach((li) => {
        positionTreeviewFlyout(li);
      });
    };

    const handleClick = (event) => {
      const li = event.target.closest?.('li.treeview');
      if (!li || !root.contains(li)) return;
      // Click-toggled `.open` menus need an immediate re-anchor.
      requestAnimationFrame(() => schedulePosition(li));
    };

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type !== 'attributes' || mutation.attributeName !== 'class') continue;
        const li = mutation.target;
        if (!(li instanceof HTMLElement) || !li.classList.contains('treeview')) continue;
        if (li.classList.contains('open') || li.matches(':hover, :focus-within')) {
          schedulePosition(li);
        } else if (li !== openLi) {
          // The hover-open flyout closes through handleLeave's grace timer instead.
          clearFlyoutAnchor(flyoutOf(li));
        }
      }
    });

    observer.observe(root, {
      attributes: true,
      attributeFilter: ['class'],
      subtree: true,
    });

    const nav = root.querySelector('.sidebar-nav');
    root.addEventListener('mouseover', handleOver);
    root.addEventListener('focusin', handleOver);
    root.addEventListener('mouseout', handleLeave);
    root.addEventListener('click', handleClick);
    window.addEventListener('resize', repositionOpen);
    nav?.addEventListener('scroll', repositionOpen, { passive: true });
    return () => {
      cancelClose();
      cancelSwitch();
      observer.disconnect();
      root.removeEventListener('mouseover', handleOver);
      root.removeEventListener('focusin', handleOver);
      root.removeEventListener('mouseout', handleLeave);
      root.removeEventListener('click', handleClick);
      window.removeEventListener('resize', repositionOpen);
      nav?.removeEventListener('scroll', repositionOpen);
    };
  }, []);

  useEffect(() => {
    const root = asideRef.current;
    if (!root) return;
    root.querySelectorAll('li.treeview:hover, li.treeview.open, li.treeview:focus-within').forEach((li) => {
      positionTreeviewFlyout(li);
    });
  }, [isOpen]);

  return (
    <aside
      ref={asideRef}
      className={`sidebar-wrapper ${isOpen ? 'open' : 'closed'}`}
      style={{
        width: isOpen ? '220px' : '60px',
        minWidth: isOpen ? '220px' : '60px',
        maxWidth: isOpen ? '220px' : '60px',
        '--sidebar-font-size': theme.fontSizes.body,
        '--sidebar-sub-font-size': theme.fontSizes.small,
      }}
    >
      <div className="sidebar-user-panel">
        <img src={sevenOceanLogo} alt="Seven Ocean" className="sidebar-brand-logo" />
        {isOpen && <img src={sevenOceanText} alt="" className="sidebar-brand-text" />}
      </div>
      <nav className="sidebar-nav">{children}</nav>
    </aside>
  );
};

export default AppSidebar;
