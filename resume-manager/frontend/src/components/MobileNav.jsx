import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { navigationItems } from './Sidebar.jsx';

// The four screens used most get a tab; everything else sits under More.
const TABS = [
  { path: '/dashboard', label: 'Home' },
  { path: '/job-feed', label: 'Job Feed' },
  { path: '/opportunities', label: 'Jobs' },
  { path: '/interviews', label: 'Interviews' },
];

const tabClass = (isActive) =>
  `flex flex-1 items-center justify-center h-full text-xs font-semibold transition-colors ${
    isActive ? 'text-indigo-300' : 'text-slate-300 hover:text-white'
  }`;

export default function MobileNav() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  const moreItems = navigationItems.filter((item) => !TABS.some((tab) => tab.path === item.path));
  const inMore = moreItems.some((item) => pathname.startsWith(item.path));

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div className="lg:hidden">
      {open && (
        <>
          <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-slate-900/40" />
          <nav id="more-menu" aria-label="More pages" className="fixed bottom-16 left-0 right-0 z-50 bg-slate-900 border-t border-slate-800 p-2">
            {moreItems.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `flex items-center min-h-[44px] px-4 rounded-md text-sm font-medium ${
                    isActive ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`
                }
              >
                {item.name}
              </NavLink>
            ))}
          </nav>
        </>
      )}

      <nav aria-label="Main" className="fixed bottom-0 left-0 right-0 h-16 bg-slate-900 border-t border-slate-800 flex items-stretch px-2 pb-safe z-50">
        {TABS.map((tab) => (
          <NavLink key={tab.path} to={tab.path} onClick={() => setOpen(false)} className={({ isActive }) => tabClass(isActive)}>
            {tab.label}
          </NavLink>
        ))}
        <button type="button" aria-expanded={open} aria-controls="more-menu" onClick={() => setOpen((v) => !v)} className={tabClass(open || inMore)}>
          More
        </button>
      </nav>
    </div>
  );
}
