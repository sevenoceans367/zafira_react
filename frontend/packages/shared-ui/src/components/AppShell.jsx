import React, { useState, useEffect } from 'react';
import { appPath } from '@bainbridge/shared-routing';
import AppHeader from './AppHeader.jsx';
import styles from './AppShell.module.css';

const SIDEBAR_STORAGE_KEY = 'sidebarOpen';
/** Below this width the navigation becomes a slide-over drawer so pages get the full screen. */
const MOBILE_QUERY = '(max-width: 768px)';

function matchesMobile() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia(MOBILE_QUERY).matches;
}

const AppShell = ({
  children,
  companyName = '',
  sidebar,
  collapseSidebar = false,
  profileHref,
  homeHref,
  onSignOut,
  showMenu,
  sidebarStorageKey = SIDEBAR_STORAGE_KEY,
}) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    const saved = localStorage.getItem(sidebarStorageKey);
    return saved !== 'false';
  });

  const [isMobile, setIsMobile] = useState(matchesMobile);
  // The phone drawer starts closed on every visit and is not persisted, so the desktop
  // open/closed preference is untouched.
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(MOBILE_QUERY);
    const sync = () => {
      setIsMobile(query.matches);
      if (!query.matches) setMobileOpen(false);
    };
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (collapseSidebar) {
      setIsSidebarOpen(false);
      localStorage.setItem(sidebarStorageKey, 'false');
    }
  }, [collapseSidebar, sidebarStorageKey]);

  const handleSetSidebarOpen = (open) => {
    setIsSidebarOpen(open);
    localStorage.setItem(sidebarStorageKey, String(open));
  };

  const toggleSidebar = () => (isMobile ? setMobileOpen((open) => !open) : handleSetSidebarOpen(!isSidebarOpen));

  const resolvedProfileHref = profileHref === undefined ? undefined : profileHref ?? appPath('/profile');
  const renderedSidebar =
    typeof sidebar === 'function'
      ? sidebar({
        // In the phone drawer the menu always shows its labels.
        isOpen: isMobile ? true : isSidebarOpen,
        setIsOpen: isMobile ? setMobileOpen : handleSetSidebarOpen,
      })
      : sidebar;

  return (
    <div className={styles.layout}>
      {isMobile ? (
        <>
          <div
            className={`${styles.drawer} ${mobileOpen ? styles.drawerOpen : ''}`}
            aria-hidden={!mobileOpen}
            onClick={(event) => {
              // Close the drawer once a menu link is followed.
              if (event.target.closest('a[href]')) setMobileOpen(false);
            }}
          >
            {renderedSidebar}
          </div>
          {mobileOpen ? (
            <button
              type="button"
              className={styles.drawerBackdrop}
              aria-label="Close menu"
              onClick={() => setMobileOpen(false)}
            />
          ) : null}
        </>
      ) : renderedSidebar}
      <div className={styles.mainWrapper}>
        <AppHeader
          toggleSidebar={toggleSidebar}
          isSidebarOpen={isMobile ? mobileOpen : isSidebarOpen}
          companyName={companyName}
          showMenu={showMenu ?? sidebar != null}
          homeHref={homeHref}
          profileHref={resolvedProfileHref}
          onSignOut={onSignOut}
        />
        <main className={styles.mainContent}>{children}</main>
      </div>
    </div>
  );
};

export default AppShell;
