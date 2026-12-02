// Forma do `data` dos nodes do React Flow e do `config` (jsonb em flow_nodes.config).

export interface ConditionRule {
  source: string;
  operator: string;
  value: string;
  field_name?: string;
  case_sensitive?: boolean;
}

export interface SwitchCase {
  value: string;
}

/** Configuração de um node. Os campos conhecidos são tipados; o resto continua aceito. */
export interface FlowNodeConfig {
  label?: string;
  // message / ai
  content_type?: string;
  content?: string;
  media_url?: string;
  wait_for_reply?: boolean;
  wait_timeout_hours?: number | string;
  model?: string;
  system_prompt?: string;
  context_mode?: string;
  output_mode?: string;
  fallback?: string;
  // delay
  duration?: number | string;
  unit?: string;
  wait_mode?: string;
  // action
  action_type?: string;
  tag?: string;
  field_name?: string;
  field_value?: string;
  value_source?: string;
  // condition
  source?: string;
  operator?: string;
  value?: string;
  case_sensitive?: boolean;
  conditions?: ConditionRule[];
  logic_operator?: "and" | "or";
  // switch
  match_mode?: string;
  cases?: SwitchCase[];
  // trigger
  trigger_type?: string;
  keyword?: string;
  test_mode?: boolean;
  test_phone?: string;
  delay_after?: number | string;
  delay_unit?: string;
  filter_keyword?: string;
  description?: string;
  [key: string]: unknown;
}

export interface FlowNodeData {
  type?: string;
  config?: FlowNodeConfig;
  flowId?: string;
  [key: string]: unknown;
}

/** Lê o `data` de um node do React Flow (tipado como Record<string, unknown> pela lib). */
export function nodeData(data: unknown): FlowNodeData {
  return (data ?? {}) as FlowNodeData;
}
