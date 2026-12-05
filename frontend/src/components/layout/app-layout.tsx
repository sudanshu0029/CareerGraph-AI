import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Menu, PanelLeftClose, PanelLeftOpen, Target } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet.tsx";
import { useCareerStore } from "@/lib/store.ts";
import { cn } from "@/lib/utils.ts";
import Logo from "@/components/brand/logo.tsx";
import SidebarNav from "./sidebar-nav.tsx";
import { NAV_ITEMS } from "./nav-items.ts";

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const targetRole = useCareerStore((s) => s.targetRole);
  const current = NAV_ITEMS.find((i) =>
    i.path === "/app" ? location.pathname === "/app" : location.pathname.startsWith(i.path),
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      {/* Desktop / tablet sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-300 md:flex",
          collapsed ? "w-[72px]" : "w-[248px]",
        )}
      >
        <div className={cn("flex h-16 items-center px-5", collapsed && "justify-center px-0")}>
          <Link to="/" className="cursor-pointer">
            <Logo showText={!collapsed} />
          </Link>
        </div>
        <div className={cn("flex-1 overflow-y-auto px-3 pt-4", collapsed && "px-2")}>
          {!collapsed && (
            <p className="px-3 pb-2 text-[11px] font-medium tracking-[0.14em] text-muted-foreground/70 uppercase">
              Workspace
            </p>
          )}
          <SidebarNav collapsed={collapsed} />
        </div>
        <div className={cn("border-t border-sidebar-border p-3", collapsed && "flex justify-center")}>
          <Button
            variant="ghost"
            size={collapsed ? "icon" : "sm"}
            onClick={() => setCollapsed((c) => !c)}
            className="w-full justify-start text-muted-foreground"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            {!collapsed && "Collapse"}
          </Button>
        </div>
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[280px] border-sidebar-border bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-16 items-center px-5">
            <Logo />
          </div>
          <div className="px-3">
            <SidebarNav onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur-xl md:px-8">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu />
          </Button>
          <h1 className="font-display truncate text-[15px] font-semibold tracking-tight">
            {current?.label ?? "Workspace"}
          </h1>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-xs text-muted-foreground sm:flex">
              <Target className="size-3.5 text-primary" />
              <span className="max-w-[200px] truncate">
                {targetRole ? targetRole : "No target role yet"}
              </span>
            </div>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
