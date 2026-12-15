'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard, Users, Bot, UserCheck,
  BarChart2, FileText, MessageSquare, Activity, Settings, Tag,
  Shield, UserCog, LogOut, ClipboardCheck, KanbanSquare, Settings2, ChevronDown, Trophy, Building2
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/ThemeToggle';
import type { PermissionKey, UserInfo } from '@/types/api';
import { authApi } from '@/lib/api';
import { useState, useEffect, useRef } from 'react';

interface NavItem { label: string; href: string; icon: React.ElementType; permission: PermissionKey }
interface NavSection { title?: string; items: NavItem[] }

/** Everyday pages, always visible. A section with nothing the user may open is left out, heading included. */
const navSections: NavSection[] = [
  { items: [{ label: 'แดชบอร์ด', href: '/', icon: LayoutDashboard, permission: 'dashboard' }] },
  {
    title: 'งานประจำวัน',
    items: [
      { label: 'บอร์ดงาน', href: '/tasks', icon: KanbanSquare, permission: 'tasks' },
      { label: 'จอ Monitor', href: '/monitor', icon: Activity, permission: 'monitor' },
      { label: 'บทสนทนา', href: '/conversations', icon: MessageSquare, permission: 'conversations' },
      { label: 'ตรวจ Auto-Resolve', href: '/auto-resolve', icon: ClipboardCheck, permission: 'auto-resolve' },
    ],
  },
  {
    title: 'ลูกค้าและทีม',
    items: [
      { label: 'กลุ่มลูกค้า', href: '/groups', icon: Users, permission: 'groups' },
      { label: 'พนักงาน', href: '/employees', icon: UserCheck, permission: 'employees' },
    ],
  },
  {
    title: 'รายงาน',
    items: [
      { label: 'สรุปรายวัน', href: '/summaries', icon: FileText, permission: 'summaries' },
      { label: 'KPI งานรายคน', href: '/kpi', icon: Trophy, permission: 'kpi' },
    ],
  },
];

/** Set-once pages, folded under "ตั้งค่า"; the group opens by itself on any of them. */
const settingsItems: NavItem[] = [
  { label: 'ตั้งค่าทีม', href: '/tasks/team', icon: Settings2, permission: 'team-settings' },
  { label: 'ฝ่ายและ SLA', href: '/tasks/departments', icon: Building2, permission: 'team-settings' },
  { label: 'ประเภทปัญหา', href: '/issue-categories', icon: Tag, permission: 'issue-categories' },
  { label: 'LINE OA', href: '/oas', icon: Bot, permission: 'oas' },
  { label: 'ผู้ใช้งาน', href: '/users', icon: UserCog, permission: 'users' },
  { label: 'กลุ่มสิทธิ์', href: '/permission-groups', icon: Shield, permission: 'permission-groups' },
  { label: 'ตั้งค่าระบบ', href: '/settings', icon: Settings, permission: 'settings' },
];

const allHrefs = [...navSections.flatMap((s) => s.items), ...settingsItems].map((i) => i.href);
/** The one menu entry for a path: the longest match, so /tasks/team lights ตั้งค่าทีม and not บอร์ดงาน. */
function activeHref(pathname: string): string | undefined {
  return allHrefs
    .filter((h) => pathname === h || (h !== '/' && pathname.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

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
    if (!userInfo) return item.permission !== 'team-settings'; // ก่อน hydrate (middleware handles protection)
    return userInfo.isSuperAdmin || userInfo.permissions.includes(item.permission);
  };
  const sections = navSections.map((s) => ({ ...s, items: s.items.filter(allowed) })).filter((s) => s.items.length);
  const settings = settingsItems.filter(allowed);

  const current = activeHref(pathname);
  const inSettings = settingsItems.some((i) => i.href === current);
  const [settingsOpen, setSettingsOpen] = useState(inSettings);
  // the group unfolds on a settings page and folds again on leaving for an everyday page
  useEffect(() => setSettingsOpen(inSettings), [inSettings]);
  // it is the last thing in the menu: on a short screen, scroll so its entries are not left below the edge
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (settingsOpen && navRef.current) navRef.current.scrollTop = navRef.current.scrollHeight;
  }, [settingsOpen, userInfo]);

  const linkClass = (active: boolean) => cn(
    'flex items-center gap-3 px-4 py-2 text-sm transition-all duration-200 ease-in-out group rounded-l-xl',
    active ? 'bg-card text-primary font-semibold shadow-sm' : 'text-on-surface/70 hover:text-primary hover:bg-card/50'
  );
  const navLink = ({ label, href, icon: Icon }: NavItem) => (
    <Link key={href} href={href} onClick={handleNavClick} className={linkClass(href === current)} aria-current={href === current ? 'page' : undefined}>
      <Icon className="w-5 h-5 flex-shrink-0 transition-transform group-hover:scale-110" />
      {label}
    </Link>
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
      <div className="flex items-center gap-3 mb-6 pl-2">
        <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shadow-lg shadow-primary/20">
          <BarChart2 className="w-5 h-5 text-primary-foreground" />
        </div>
        <div>
          <h1 className="text-lg font-headline font-extrabold text-primary leading-tight">LINE KPI</h1>
          <p className="text-[10px] uppercase tracking-widest text-on-surface-variant font-bold">Admin Dashboard</p>
        </div>
      </div>

      {/* Nav */}
      <nav ref={navRef} className="flex-1 pr-4 pb-2 overflow-y-auto" aria-label="เมนูหลัก">
        {sections.map((s) => (
          <div key={s.title ?? 'top'} className="space-y-0.5">
            {s.title && <p className="px-4 pt-4 pb-1 text-xs text-on-surface-variant">{s.title}</p>}
            {s.items.map(navLink)}
          </div>
        ))}
        {settings.length > 0 && (
          <div className="mt-4 pt-2 border-t border-surface-container-high/50">
            <button type="button" onClick={() => setSettingsOpen((o) => !o)} aria-expanded={settingsOpen}
              className={cn(linkClass(false), 'w-full', inSettings && 'text-primary font-semibold')}>
              <Settings className="w-5 h-5 flex-shrink-0 transition-transform group-hover:scale-110" />
              <span className="flex-1 text-left">ตั้งค่า</span>
              <ChevronDown className={cn('w-4 h-4 transition-transform', settingsOpen && 'rotate-180')} />
            </button>
            {settingsOpen && <div className="ml-4 mt-0.5 space-y-0.5">{settings.map(navLink)}</div>}
          </div>
        )}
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
