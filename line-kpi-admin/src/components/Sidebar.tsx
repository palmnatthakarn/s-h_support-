'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard, Users, Bot, UserCheck,
  BarChart2, FileText, MessageSquare, Activity, Settings, Tag,
  Shield, UserCog, LogOut, ClipboardCheck, KanbanSquare, Settings2, ChevronDown, Trophy, BarChart3, Building2
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/ThemeToggle';
import type { PermissionKey, UserInfo } from '@/types/api';
import { authApi } from '@/lib/api';
import { useState, useEffect } from 'react';

interface NavItem { label: string; href: string; icon: React.ElementType; permission: PermissionKey; children?: NavItem[] }

const navItems: NavItem[] = [
  { label: 'แดชบอร์ด', href: '/', icon: LayoutDashboard, permission: 'dashboard' },
  {
    label: 'บอร์ดงาน', href: '/tasks', icon: KanbanSquare, permission: 'tasks',
    children: [
      { label: 'บอร์ด', href: '/tasks', icon: KanbanSquare, permission: 'tasks' },
      { label: 'ตั้งค่าทีม', href: '/tasks/team', icon: Settings2, permission: 'team-settings' },
      { label: 'ฝ่ายและ SLA', href: '/tasks/departments', icon: Building2, permission: 'team-settings' },
    ],
  },
  { label: 'จอ Monitor', href: '/monitor', icon: Activity, permission: 'monitor' },
  { label: 'ตรวจ Auto-Resolve', href: '/auto-resolve', icon: ClipboardCheck, permission: 'auto-resolve' },
  { label: 'กลุ่มลูกค้า', href: '/groups', icon: Users, permission: 'groups' },
  { label: 'LINE OA', href: '/oas', icon: Bot, permission: 'oas' },
  { label: 'พนักงาน', href: '/employees', icon: UserCheck, permission: 'employees' },
  {
    label: 'รายงาน', href: '#reports', icon: BarChart3, permission: 'summaries', // shown when any entry is allowed
    children: [
      { label: 'สรุปรายวัน', href: '/summaries', icon: FileText, permission: 'summaries' },
      { label: 'KPI งานรายคน', href: '/kpi', icon: Trophy, permission: 'kpi' },
    ],
  },
  { label: 'ประเภทปัญหา', href: '/issue-categories', icon: Tag, permission: 'issue-categories' },
  { label: 'บทสนทนา', href: '/conversations', icon: MessageSquare, permission: 'conversations' },
  { label: 'ตั้งค่าระบบ', href: '/settings', icon: Settings, permission: 'settings' },
  { label: 'ผู้ใช้งาน', href: '/users', icon: UserCog, permission: 'users' },
  { label: 'กลุ่มสิทธิ์', href: '/permission-groups', icon: Shield, permission: 'permission-groups' },
];

function getUserInfo(): UserInfo | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)user-info=([^;]*)/);
  if (!match) return null;
  try {
    return JSON.parse(decodeURIComponent(match[1])) as UserInfo;
  } catch {
    return null;
  }
}

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export function Sidebar({ isOpen = false, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [userInfo, setUserInfo] = useState<UserInfo | null>(null);

  useEffect(() => {
    setUserInfo(getUserInfo());
  }, []);

  const allowed = (item: NavItem) => {
    if (!userInfo) return !item.children && item.permission !== 'team-settings'; // ก่อน hydrate (middleware handles protection)
    if (userInfo.isSuperAdmin) return true;
    return userInfo.permissions.includes(item.permission);
  };
  const visibleItems = navItems.filter((item) => (item.children ? item.children.some(allowed) : allowed(item))).map((item) => {
    const children = item.children?.filter(allowed);
    // a group with one visible entry is just a link
    if (children && children.length > 1) return { ...item, children };
    // one entry left: a real page keeps its own name (บอร์ดงาน); a heading-only group (#…) shows the entry (สรุปรายวัน)
    if (children?.length === 1) return item.href.startsWith('#') ? { ...children[0], children: undefined } : { ...item, children: undefined };
    return { ...item, children: undefined };
  });
  const isActive = (href: string, exact = false) => (href === '/' || exact ? pathname === href : pathname.startsWith(href));
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const linkClass = (active: boolean) => cn(
    'flex items-center gap-3 px-4 py-3 text-sm transition-all duration-200 ease-in-out group',
    active ? 'bg-card text-primary font-semibold rounded-l-xl shadow-sm' : 'text-on-surface/70 hover:text-primary hover:bg-card/50 rounded-l-xl'
  );

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await authApi.logout();
    } finally {
      router.push('/login');
    }
  }

  function handleNavClick() {
    onClose?.();
  }

  return (
    <aside
      className={cn(
        // Base styles
        'w-64 flex-shrink-0 bg-surface-container-low flex flex-col py-6 pl-4',
        // Mobile: fixed drawer that slides in/out
        'fixed inset-y-0 left-0 z-30 transform transition-transform duration-300 ease-in-out',
        // Mobile open/close
        isOpen ? 'translate-x-0' : '-translate-x-full',
        // Desktop: always visible, relative positioning
        'md:relative md:translate-x-0 md:z-auto'
      )}
    >
      {/* Brand */}
      <div className="flex items-center gap-3 mb-10 pl-2">
        <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shadow-lg shadow-primary/20">
          <BarChart2 className="w-5 h-5 text-primary-foreground" />
        </div>
        <div>
          <h1 className="text-lg font-headline font-extrabold text-primary leading-tight">LINE KPI</h1>
          <p className="text-[10px] uppercase tracking-widest text-on-surface-variant font-bold">Admin Dashboard</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-1 pr-4 overflow-y-auto">
        {visibleItems.map(({ label, href, icon: Icon, children }) => {
          if (children) {
            const inside = children.some((c) => pathname.startsWith(c.href));
            const open = openGroup === href || (openGroup === null && inside);
            return (
              <div key={href}>
                <button type="button" onClick={() => setOpenGroup(open ? '' : href)} className={cn(linkClass(false), 'w-full', inside && 'text-primary font-semibold')} aria-expanded={open}>
                  <Icon className="w-5 h-5 flex-shrink-0 transition-transform group-hover:scale-110" />
                  <span className="flex-1 text-left">{label}</span>
                  <ChevronDown className={cn('w-4 h-4 transition-transform', open && 'rotate-180')} />
                </button>
                {open && (
                  <div className="ml-6 space-y-1 mt-1">
                    {children.map((c) => {
                      const exact = children.some((o) => o.href !== c.href && o.href.startsWith(c.href));
                      const active = isActive(c.href, exact);
                      const CIcon = c.icon;
                      return (
                        <Link key={c.href} href={c.href} onClick={handleNavClick} className={cn(linkClass(active), 'py-2')}>
                          <CIcon className="w-4 h-4 flex-shrink-0" />
                          {c.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              onClick={handleNavClick}
              className={cn(
                'flex items-center gap-3 px-4 py-3 text-sm transition-all duration-200 ease-in-out group',
                active
                  ? 'bg-card text-primary font-semibold rounded-l-xl shadow-sm'
                  : 'text-on-surface/70 hover:text-primary hover:bg-card/50 rounded-l-xl'
              )}
            >
              <Icon className={cn('w-5 h-5 flex-shrink-0 transition-transform group-hover:scale-110', active && 'text-primary')} />
              {label}
            </Link>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="pr-4 pt-4 border-t border-surface-container-high/50">
        {/* User info */}
        {userInfo && (
          <div className="px-4 py-2 mb-1">
            <p className="text-xs font-semibold text-on-surface truncate">{userInfo.displayName}</p>
            <p className="text-[10px] text-on-surface-variant truncate">
              {userInfo.isSuperAdmin ? 'Super Admin' : `@${userInfo.username}`}
            </p>
          </div>
        )}

        <div className="flex items-center justify-between px-4 py-2">
          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex items-center gap-1.5 text-xs text-on-surface-variant hover:text-error transition-colors disabled:opacity-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            {loggingOut ? 'กำลังออก...' : 'ออกจากระบบ'}
          </button>
          <ThemeToggle />
        </div>
      </div>
    </aside>
  );
}
