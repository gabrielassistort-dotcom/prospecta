import { useEffect, useRef } from "react";
import { MessageSquare, Clock, GitFork, Brain, Zap, List } from "lucide-react";
import { getNodeTone } from "./nodeTone";

const nodeOptions = [
  { type: "message", label: "Mensagem", icon: MessageSquare },
  { type: "delay", label: "Intervalo", icon: Clock },
  { type: "condition", label: "Condição", icon: GitFork },
  { type: "ai", label: "IA", icon: Brain },
  { type: "action", label: "Ação", icon: Zap },
  { type: "switch", label: "Switch", icon: List },
];

export interface InsertNodeMenuProps {
  x: number;
  y: number;
  onSelect: (type: string) => void;
  onClose: () => void;
}

export default function InsertNodeMenu({ x, y, onSelect, onClose }: InsertNodeMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as HTMLElement)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      className="fixed z-[9999] min-w-[170px] rounded-[14px] border border-[var(--via-navy-10)] bg-popover text-popover-foreground shadow-elevated py-1 animate-in fade-in-0 zoom-in-95"
      style={{ top: y, left: x }}
    >
      <p className="eyebrow px-3 py-1.5">Inserir node</p>
      {nodeOptions.map((opt) => (
        <button
          key={opt.type}
          onClick={() => { onSelect(opt.type); onClose(); }}
          className="flex w-full items-center gap-2 px-3 py-2 text-sm text-[var(--via-text-primary)] outline-none transition-colors hover:bg-[var(--via-navy-06)] focus-visible:bg-[var(--via-navy-06)] cursor-pointer"
        >
          <opt.icon className={`w-4 h-4 ${getNodeTone(opt.type).icon}`} />
          {opt.label}
        </button>
      ))}
    </div>
  );
}
