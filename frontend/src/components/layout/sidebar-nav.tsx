import { NavLink } from "react-router-dom";
import { cn } from "@/lib/utils.ts";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { NAV_ITEMS } from "./nav-items.ts";

type SidebarNavProps = {
  collapsed?: boolean;
  onNavigate?: () => void;
};

export default function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  return (
    <nav className="flex flex-col gap-1">
      {NAV_ITEMS.map((item) => {
        const link = (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === "/app"}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "group relative flex h-10 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                collapsed && "justify-center px-0",
                isActive && "bg-sidebar-accent text-sidebar-accent-foreground",
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span className="absolute top-2 bottom-2 left-0 w-[2px] rounded-full bg-primary shadow-[0_0_10px_oklch(0.8_0.115_220)]" />
                )}
                <item.icon className={cn("size-[18px]", isActive && "text-primary")} />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </>
            )}
          </NavLink>
        );
        if (!collapsed) return link;
        return (
          <Tooltip key={item.path}>
            <TooltipTrigger asChild>{link}</TooltipTrigger>
            <TooltipContent side="right">{item.label}</TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}
