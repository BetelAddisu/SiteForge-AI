'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { LayoutDashboard, FileStack, FolderOpen, Settings, Gauge, ChevronLeft, ChevronRight, Sparkles, X, Palette } from 'lucide-react';
import { useEffect, useState } from 'react';

const navigation = [
  { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { name: 'Projects', href: '/projects', icon: FolderOpen },
  { name: 'Templates', href: '/templates', icon: FileStack },
  { name: 'Brand guidelines', href: '/brand', icon: Palette },
  { name: 'Settings', href: '/settings', icon: Settings },
];

const adminNavigation = [{ name: 'Admin', href: '/admin', icon: Gauge }];

export function Sidebar({ mobile = false, onClose }: { mobile?: boolean; onClose?: () => void } = {}) {
  const pathname = usePathname();
  const [small, setCollapsed] = useState(false);
  const collapsed = small && !mobile;
  // Remember the choice per browser.
  useEffect(() => { try { setCollapsed(localStorage.getItem('sf-sidebar') === 'small'); } catch { /* ignore */ } }, []);
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem('sf-sidebar', c ? 'wide' : 'small'); } catch { /* ignore */ } return !c; });

  const item = (it: (typeof navigation)[number]) => {
    const active = pathname === it.href || pathname.startsWith(`${it.href}/`);
    return (
      <Link key={it.name} href={it.href} title={collapsed ? it.name : undefined}
        className={cn('group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all',
          active ? 'bg-white/10 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]' : 'text-slate-400 hover:bg-white/5 hover:text-white')}>
        <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg transition', active ? 'sf-gradient text-white shadow-lg shadow-violet-900/40' : 'bg-white/5 text-slate-400 group-hover:text-white', collapsed && 'mx-auto')}>
          <it.icon className="h-4 w-4" />
        </span>
        {!collapsed && <span>{it.name}</span>}
      </Link>
    );
  };

  return (
    <aside className={cn('flex h-screen shrink-0 flex-col bg-[#0f0d1a] text-slate-300 transition-all duration-300', collapsed ? 'w-[76px]' : 'w-64', mobile && 'w-72 shadow-2xl')}>
      <div className="flex h-16 items-center justify-between px-4">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <span className="sf-gradient flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-lg shadow-violet-900/40"><Sparkles className="h-5 w-5" /></span>
          {!collapsed && <span className="text-[15px] font-bold tracking-tight text-white">SiteForge<span className="text-violet-400"> AI</span></span>}
        </Link>
        {mobile ? (
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white" aria-label="Close menu"><X className="h-5 w-5" /></button>
        ) : !collapsed && (
          <button onClick={toggle} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-white" aria-label="Collapse sidebar"><ChevronLeft className="h-4 w-4" /></button>
        )}
      </div>
      {collapsed && <button onClick={toggle} className="mx-auto mb-2 rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-white" aria-label="Expand sidebar"><ChevronRight className="h-4 w-4" /></button>}

      <nav className="flex-1 space-y-1 px-3 py-2">
        {!collapsed && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Build</p>}
        {navigation.map(item)}
        <div className="my-4 border-t border-white/5" />
        {!collapsed && <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Manage</p>}
        {adminNavigation.map(item)}
      </nav>

      {!collapsed && (
        <div className="m-3 rounded-2xl border border-white/5 bg-white/[0.03] p-4">
          <p className="text-sm font-semibold text-white">Plan a new site</p>
          <p className="mt-1 text-xs text-slate-400">One kit, a mix of kits, or a copy of a site you like.</p>
          <Link href="/projects/new" className="sf-gradient mt-3 block rounded-lg px-3 py-2 text-center text-xs font-semibold text-white shadow-lg shadow-violet-900/40 hover:opacity-95">New project</Link>
        </div>
      )}
    </aside>
  );
}
