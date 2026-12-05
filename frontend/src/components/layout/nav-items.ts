import {
  BarChart3,
  FileSearch,
  FolderGit2,
  LayoutDashboard,
  MessagesSquare,
  Mic,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
  /** Phase in which the page is wired to the backend. */
  phase: number;
};

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", path: "/app", icon: LayoutDashboard, phase: 4 },
  { label: "Resume Analysis", path: "/app/resume", icon: FileSearch, phase: 3 },
  { label: "Career Copilot", path: "/app/copilot", icon: MessagesSquare, phase: 5 },
  { label: "GitHub Evidence", path: "/app/github", icon: FolderGit2, phase: 6 },
  { label: "Mock Interview", path: "/app/interview", icon: Mic, phase: 7 },
  { label: "Interview Reports", path: "/app/reports", icon: BarChart3, phase: 8 },
  { label: "Evidence Profile", path: "/app/evidence", icon: ShieldCheck, phase: 9 },
];
