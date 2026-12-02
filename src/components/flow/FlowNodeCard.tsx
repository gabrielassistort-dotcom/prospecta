import { Handle, Position, type NodeProps, useReactFlow, useUpdateNodeInternals } from "@xyflow/react";
import { MessageSquare, Clock, GitFork, Brain, Zap, Play, X, List, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { getNodeTone } from "./nodeTone";
import { useState, useEffect } from "react";
import { nodeData, type FlowNodeConfig } from "./types";

// Tipo → ícone + rótulo; o tom vem da rampa navy → azul-aço (nodeTone).
const iconMap: Record<string, { icon: LucideIcon; label: string }> = {
  trigger: { icon: Play, label: "Início" },
  message: { icon: MessageSquare, label: "Mensagem" },
  delay: { icon: Clock, label: "Intervalo" },
  condition: { icon: GitFork, label: "Condição" },
  ai: { icon: Brain, label: "IA" },
  action: { icon: Zap, label: "Ação" },
  switch: { icon: List, label: "Switch" },
};

const HANDLE = "!w-3 !h-3 !border-2 !border-[hsl(var(--card))]";
const HANDLE_NEUTRAL = `${HANDLE} !bg-[var(--via-navy-40)]`;
const HANDLE_POSITIVE = `${HANDLE} !bg-[var(--via-chart-2)]`;
const HANDLE_WAIT = `${HANDLE} !bg-[var(--via-chart-4)]`;
const HANDLE_NEGATIVE = `${HANDLE} !bg-destructive`;
const HANDLE_CASE = `${HANDLE} !bg-[var(--via-chart-3)]`;

export default function FlowNodeCard({ id, data, selected }: NodeProps) {
  const nodeType = nodeData(data).type || "message";
  const config: FlowNodeConfig = nodeData(data).config || {};
  const info = iconMap[nodeType] || iconMap.message;
  const Icon = info.icon;
  const tone = getNodeTone(nodeType);
  const [hovered, setHovered] = useState(false);
  const { deleteElements, getEdges } = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();

  // Force React Flow to recalculate handles when cases change
  const casesLength = nodeType === "switch" ? (config.cases || []).length : 0;
  useEffect(() => {
    if (nodeType === "switch") {
      updateNodeInternals(id);
    }
  }, [casesLength, id, nodeType, updateNodeInternals]);

  const triggerLabels: Record<string, string> = {
    message_received: "Mensagem recebida",
    keyword: `Keyword: ${config.keyword || "..."}`,
    after_campaign: "Após campanha",
    followup: "Follow-up",
    manual: "Manual",
  };

  const subtitle =
    config.label ||
    (nodeType === "trigger" ? triggerLabels[config.trigger_type || "message_received"] : "") ||
    config.content?.substring(0, 40) ||
    (nodeType === "delay" ? `${config.duration || "?"} ${config.unit || "min"}` : "") ||
    info.label;

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (nodeType === "trigger") return;
    const connectedEdges = getEdges().filter(edge => edge.source === id || edge.target === id);
    deleteElements({ nodes: [{ id }], edges: connectedEdges });
  };

  return (
    <div
      className={cn(
        "relative group min-w-[190px] max-w-[240px] rounded-[14px] border border-[var(--via-navy-10)] bg-card shadow-card transition-[box-shadow,transform] duration-200 ease-snap",
        selected && "ring-2 ring-[var(--via-navy)]"
      )}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {hovered && nodeType !== "trigger" && (
        <button
          onClick={handleDelete}
          aria-label="Excluir node"
          className="absolute -top-2 -right-2 z-10 w-5 h-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center shadow-card hover:scale-110 transition-transform"
        >
          <X className="w-3 h-3" />
        </button>
      )}
      {nodeType !== "trigger" && (
        <Handle
          type="target"
          position={Position.Top}
          className={HANDLE_NEUTRAL}
        />
      )}

      <div className="px-3 py-3 flex items-center gap-2.5">
        <div className={cn("w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0", tone.tile)}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="eyebrow !text-[10px] leading-none mb-1">{info.label}</p>
          <p className="text-sm font-medium text-foreground truncate leading-tight">{subtitle}</p>
        </div>
      </div>

    {nodeType === "switch" ? (
        <>
          {(() => {
            const cases: { value: string }[] = config.cases || [{ value: "Caso 1" }, { value: "Caso 2" }];
            const total = cases.length + 1; // +1 for default
            return (
              <>
                {cases.map((c: { value: string }, i: number) => (
                  <Handle
                    key={`case-${i}`}
                    type="source"
                    position={Position.Bottom}
                    id={`case-${i}`}
                    className={HANDLE_CASE}
                    style={{ left: `${((i + 1) / (total + 1)) * 100}%` }}
                  />
                ))}
                <Handle
                  type="source"
                  position={Position.Bottom}
                  id="default"
                  className={HANDLE_NEUTRAL}
                  style={{ left: `${(total / (total + 1)) * 100}%` }}
                />
              </>
            );
          })()}
        </>
      ) : nodeType === "condition" ? (
        <>
          <Handle type="source" position={Position.Bottom} id="true"
            className={HANDLE_POSITIVE} style={{ left: '30%' }} />
          <Handle type="source" position={Position.Bottom} id="false"
            className={HANDLE_NEGATIVE} style={{ left: '70%' }} />
        </>
      ) : nodeType === "delay" ? (
        <>
          <Handle type="source" position={Position.Bottom} id="replied"
            className={HANDLE_POSITIVE} style={{ left: '30%' }} />
          <Handle type="source" position={Position.Bottom} id="timeout"
            className={HANDLE_WAIT} style={{ left: '70%' }} />
        </>
      ) : (nodeType === "message" || nodeType === "ai") && config.wait_for_reply ? (
        <>
          <Handle type="source" position={Position.Bottom} id="default"
            className={HANDLE_POSITIVE} style={{ left: '30%' }} />
          <Handle type="source" position={Position.Bottom} id="timeout"
            className={HANDLE_WAIT} style={{ left: '70%' }} />
        </>
      ) : (
        <Handle type="source" position={Position.Bottom}
          className={HANDLE_NEUTRAL} />
      )}
    </div>
  );
}
