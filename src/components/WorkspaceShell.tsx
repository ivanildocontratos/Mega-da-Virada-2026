import { ArrowLeft, LogOut, Menu, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import type { AppView } from '../types/bolao';
import { BrandMark } from './BrandMark';

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

interface WorkspaceShellProps {
  role: 'participant' | 'admin';
  navItems: NavItem[];
  activeTab: string;
  breadcrumb: string;
  primaryAction?: ReactNode;
  userName?: string | null;
  userEmail?: string | null;
  onSelectTab: (id: string) => void;
  onSwitchRole: (view: AppView) => void;
  onLogout?: () => void;
  children: ReactNode;
}

export function WorkspaceShell({
  role,
  navItems,
  activeTab,
  breadcrumb,
  primaryAction,
  userName,
  userEmail,
  onSelectTab,
  onSwitchRole,
  onLogout,
  children,
}: WorkspaceShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#051C14] text-white border-r border-white/10">
      <div className="px-5 h-[68px] flex items-center justify-between border-b border-white/10">
        <button
          type="button"
          onClick={() => onSwitchRole('landing')}
          className="focus-ring rounded-md text-left"
          aria-label="Voltar para a página inicial"
        >
          <BrandMark inverted />
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Fechar navegação"
          className="lg:hidden p-1.5 text-white/75 hover:text-white rounded-md"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Role Switcher inside Workspace Sidebar */}
      <div className="px-4 pt-5 pb-3">
        <p className="text-[11px] font-medium text-white/60 px-2 mb-2">Ambiente ativo</p>
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#03130D] rounded-lg border border-white/10">
          <button
            type="button"
            onClick={() => {
              onSwitchRole('participant');
              setSidebarOpen(false);
            }}
            className={`focus-ring py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              role === 'participant' ? 'bg-[#F4C948] text-[#051C14]' : 'text-white/75 hover:text-white'
            }`}
          >
            Participante
          </button>
          <button
            type="button"
            onClick={() => {
              onSwitchRole('admin');
              setSidebarOpen(false);
            }}
            className={`focus-ring py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              role === 'admin' ? 'bg-[#F4C948] text-[#051C14]' : 'text-white/75 hover:text-white'
            }`}
          >
            Administrador
          </button>
        </div>
      </div>

      <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto" aria-label="Menu do painel">
        {navItems.map((item) => {
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setSidebarOpen(false);
              }}
              aria-current={active ? 'page' : undefined}
              className={`focus-ring w-full flex items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0B4F37] text-white border border-[#F4C948]/30'
                  : 'text-white/75 hover:text-white hover:bg-white/8 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="shrink-0 opacity-90">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="font-mono text-[11px] font-semibold bg-[#F4C948] text-[#051C14] px-1.5 py-0.5 rounded tabular-nums shrink-0">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-2">
        {(userName || userEmail) && (
          <div className="px-3 py-2 rounded-lg bg-[#03130D] border border-white/10">
            <p className="text-xs font-medium text-white truncate">{userName || 'Conta conectada'}</p>
            {userEmail && <p className="text-[11px] text-white/60 truncate mt-0.5">{userEmail}</p>}
          </div>
        )}
        <button
          type="button"
          onClick={() => onSwitchRole('landing')}
          className="focus-ring w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-white/75 hover:text-white hover:bg-white/8 rounded-lg transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Voltar ao site público
        </button>
        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            className="focus-ring w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#F4C948] hover:bg-white/8 rounded-lg transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Encerrar sessão
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F6F7F6] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[256px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#04251C]/50" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-[272px] max-w-[82vw] h-full z-10 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-[68px] bg-white border-b border-[#DFE5E1] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Abrir navegação do painel"
              className="focus-ring lg:hidden p-2 -ml-1 text-[#10201B] hover:bg-[#F0F3F1] rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#667871] hidden sm:inline whitespace-nowrap">
                {role === 'admin' ? 'Administração' : 'Participante'}
              </span>
              <span className="text-[#C9D3CE] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-[#10201B] truncate">{breadcrumb}</h1>
            </div>
          </div>

          {primaryAction && <div className="shrink-0">{primaryAction}</div>}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
