import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import Logo from "@/components/brand/logo.tsx";

const LINKS = [
  { label: "Resume", href: "#resume" },
  { label: "Skill Galaxy", href: "#galaxy" },
  { label: "Interview", href: "#interview" },
  { label: "Evidence", href: "#fusion" },
];

export default function LandingNav() {
  return (
    <header className="fixed inset-x-0 top-0 z-40">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-5 md:h-20 md:px-8">
        <Link to="/" className="cursor-pointer">
          <Logo />
        </Link>
        <nav className="ml-6 hidden items-center gap-1 rounded-full border border-white/[0.06] bg-background/40 px-1.5 py-1 backdrop-blur-xl lg:flex">
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="cursor-pointer rounded-full px-3.5 py-1.5 text-[13px] text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
            >
              {l.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto">
          <Button asChild size="sm" variant="secondary" className="rounded-full border border-white/10 bg-white/[0.06] backdrop-blur-xl hover:bg-white/[0.1]">
            <Link to="/app">
              Open Platform
              <ArrowUpRight />
            </Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
