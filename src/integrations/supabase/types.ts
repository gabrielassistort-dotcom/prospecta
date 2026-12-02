export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      app_modules: {
        Row: {
          enabled: boolean
          key: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      app_secrets: {
        Row: {
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          created_at: string
          id: string
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          created_at?: string
          id?: string
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      broadcast_campaigns: {
        Row: {
          batch_size: number
          column_mapping: Json | null
          completed_at: string | null
          created_at: string
          custom_fields: string[] | null
          delay_between_batches: number
          delay_between_batches_max: number
          delay_max_ms: number
          delay_min_ms: number
          failed_count: number
          flow_id: string | null
          id: string
          instance_id: string | null
          instance_ids: string[] | null
          legal_basis: string | null
          media_rotation_mode: string
          media_url: string | null
          media_urls: string[]
          message_template: string
          message_type: string
          meta_template_id: string | null
          meta_template_params: string[]
          name: string
          next_batch_at: string | null
          rotation_strategy: string
          sent_count: number
          started_at: string | null
          status: string
          total_recipients: number
          updated_at: string
          user_id: string
          voice_profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch_size?: number
          column_mapping?: Json | null
          completed_at?: string | null
          created_at?: string
          custom_fields?: string[] | null
          delay_between_batches?: number
          delay_between_batches_max?: number
          delay_max_ms?: number
          delay_min_ms?: number
          failed_count?: number
          flow_id?: string | null
          id?: string
          instance_id?: string | null
          instance_ids?: string[] | null
          legal_basis?: string | null
          media_rotation_mode?: string
          media_url?: string | null
          media_urls?: string[]
          message_template: string
          message_type?: string
          meta_template_id?: string | null
          meta_template_params?: string[]
          name: string
          next_batch_at?: string | null
          rotation_strategy?: string
          sent_count?: number
          started_at?: string | null
          status?: string
          total_recipients?: number
          updated_at?: string
          user_id: string
          voice_profile_id?: string | null
        }
        Update: {
          batch_size?: number
          column_mapping?: Json | null
          completed_at?: string | null
          created_at?: string
          custom_fields?: string[] | null
          delay_between_batches?: number
          delay_between_batches_max?: number
          delay_max_ms?: number
          delay_min_ms?: number
          failed_count?: number
          flow_id?: string | null
          id?: string
          instance_id?: string | null
          instance_ids?: string[] | null
          legal_basis?: string | null
          media_rotation_mode?: string
          media_url?: string | null
          media_urls?: string[]
          message_template?: string
          message_type?: string
          meta_template_id?: string | null
          meta_template_params?: string[]
          name?: string
          next_batch_at?: string | null
          rotation_strategy?: string
          sent_count?: number
          started_at?: string | null
          status?: string
          total_recipients?: number
          updated_at?: string
          user_id?: string
          voice_profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "broadcast_campaigns_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "flows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "broadcast_campaigns_instance_id_fkey"
            columns: ["instance_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_instances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "broadcast_campaigns_meta_template_id_fkey"
            columns: ["meta_template_id"]
            isOneToOne: false
            referencedRelation: "meta_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "broadcast_campaigns_voice_profile_id_fkey"
            columns: ["voice_profile_id"]
            isOneToOne: false
            referencedRelation: "voice_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      broadcast_recipients: {
        Row: {
          campaign_id: string
          contact_id: string | null
          created_at: string
          error_message: string | null
          id: string
          phone_number: string
          sent_at: string | null
          sent_media_url: string | null
          skipped_reason: string | null
          status: string
          variables: Json | null
          variation_indices: number[] | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          contact_id?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          phone_number: string
          sent_at?: string | null
          sent_media_url?: string | null
          skipped_reason?: string | null
          status?: string
          variables?: Json | null
          variation_indices?: number[] | null
        }
        Update: {
          campaign_id?: string
          contact_id?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          phone_number?: string
          sent_at?: string | null
          sent_media_url?: string | null
          skipped_reason?: string | null
          status?: string
          variables?: Json | null
          variation_indices?: number[] | null
        }
        Relationships: [
          {
            foreignKeyName: "broadcast_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "broadcast_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "broadcast_recipients_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_funnel"
            referencedColumns: ["contact_id"]
          },
          {
            foreignKeyName: "broadcast_recipients_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          ai_summary: string | null
          city: string | null
          cnpj: string | null
          created_at: string
          domain: string | null
          email: string | null
          employees_range: string | null
          id: string
          industry: string | null
          instagram: string | null
          linkedin_url: string | null
          name: string
          phone: string | null
          receita: NonNullable<Json>
          revenue: string | null
          state: string | null
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          ai_summary?: string | null
          city?: string | null
          cnpj?: string | null
          created_at?: string
          domain?: string | null
          email?: string | null
          employees_range?: string | null
          id?: string
          industry?: string | null
          instagram?: string | null
          linkedin_url?: string | null
          name: string
          phone?: string | null
          receita?: NonNullable<Json>
          revenue?: string | null
          state?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          ai_summary?: string | null
          city?: string | null
          cnpj?: string | null
          created_at?: string
          domain?: string | null
          email?: string | null
          employees_range?: string | null
          id?: string
          industry?: string | null
          instagram?: string | null
          linkedin_url?: string | null
          name?: string
          phone?: string | null
          receita?: NonNullable<Json>
          revenue?: string | null
          state?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: []
      }
      contact_list_folders: {
        Row: {
          created_at: string
          id: string
          name: string
          nina_auto: boolean
          nina_template_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          nina_auto?: boolean
          nina_template_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          nina_auto?: boolean
          nina_template_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_list_folders_nina_template_id_fkey"
            columns: ["nina_template_id"]
            isOneToOne: false
            referencedRelation: "nina_warmup_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_lists: {
        Row: {
          created_at: string
          folder_id: string | null
          id: string
          name: string
          nina_auto: boolean
          nina_template_id: string | null
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          folder_id?: string | null
          id?: string
          name: string
          nina_auto?: boolean
          nina_template_id?: string | null
          source?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          folder_id?: string | null
          id?: string
          name?: string
          nina_auto?: boolean
          nina_template_id?: string | null
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_lists_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "contact_list_folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_lists_nina_template_id_fkey"
            columns: ["nina_template_id"]
            isOneToOne: false
            referencedRelation: "nina_warmup_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          audience: string | null
          city: string | null
          company: string | null
          company_id: string | null
          consent_source: string | null
          created_at: string
          custom_fields: NonNullable<Json>
          first_meeting_at: string | null
          first_outbound_at: string | null
          first_reply_at: string | null
          first_sale_at: string | null
          id: string
          is_blacklisted: boolean
          last_inbound_at: string | null
          last_outbound_at: string | null
          lead_company_id: string | null
          legal_basis: string
          list_id: string | null
          name: string
          owner_id: string | null
          phone: string
          reply_notified_at: string | null
          score: number
          source: string
          status: string
          tags: string[] | null
          unsubscribe_token: string
          updated_at: string
          whatsapp_valid: boolean | null
        }
        ComputedFields: never
        Insert: {
          audience?: string | null
          city?: string | null
          company?: string | null
          company_id?: string | null
          consent_source?: string | null
          created_at?: string
          custom_fields?: NonNullable<Json>
          first_meeting_at?: string | null
          first_outbound_at?: string | null
          first_reply_at?: string | null
          first_sale_at?: string | null
          id?: string
          is_blacklisted?: boolean
          last_inbound_at?: string | null
          last_outbound_at?: string | null
          lead_company_id?: string | null
          legal_basis?: string
          list_id?: string | null
          name: string
          owner_id?: string | null
          phone: string
          reply_notified_at?: string | null
          score?: number
          source?: string
          status?: string
          tags?: string[] | null
          unsubscribe_token?: string
          updated_at?: string
          whatsapp_valid?: boolean | null
        }
        Update: {
          audience?: string | null
          city?: string | null
          company?: string | null
          company_id?: string | null
          consent_source?: string | null
          created_at?: string
          custom_fields?: NonNullable<Json>
          first_meeting_at?: string | null
          first_outbound_at?: string | null
          first_reply_at?: string | null
          first_sale_at?: string | null
          id?: string
          is_blacklisted?: boolean
          last_inbound_at?: string | null
          last_outbound_at?: string | null
          lead_company_id?: string | null
          legal_basis?: string
          list_id?: string | null
          name?: string
          owner_id?: string | null
          phone?: string
          reply_notified_at?: string | null
          score?: number
          source?: string
          status?: string
          tags?: string[] | null
          unsubscribe_token?: string
          updated_at?: string
          whatsapp_valid?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "contacts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_lead_company_id_fkey"
            columns: ["lead_company_id"]
            isOneToOne: false
            referencedRelation: "lead_companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "contact_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_messages: {
        Row: {
          channel: string
          contact_id: string
          content: string
          created_at: string
          direction: string
          error_message: string | null
          id: string
          instance_id: string | null
          media_url: string | null
          message_id: string | null
          metadata: NonNullable<Json>
          source: string
          source_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          channel?: string
          contact_id: string
          content?: string
          created_at?: string
          direction?: string
          error_message?: string | null
          id?: string
          instance_id?: string | null
          media_url?: string | null
          message_id?: string | null
          metadata?: NonNullable<Json>
          source?: string
          source_id?: string | null
          status?: string
        }
        Update: {
          channel?: string
          contact_id?: string
          content?: string
          created_at?: string
          direction?: string
          error_message?: string | null
          id?: string
          instance_id?: string | null
          media_url?: string | null
          message_id?: string | null
          metadata?: NonNullable<Json>
          source?: string
          source_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_messages_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_funnel"
            referencedColumns: ["contact_id"]
          },
          {
            foreignKeyName: "conversation_messages_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_activities: {
        Row: {
          completed_at: string | null
          created_at: string
          deal_id: string
          description: string | null
          id: string
          is_completed: boolean
          title: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          deal_id: string
          description?: string | null
          id?: string
          is_completed?: boolean
          title: string
          type?: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          deal_id?: string
          description?: string | null
          id?: string
          is_completed?: boolean
          title?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_activities_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          company: string
          company_id: string | null
          contact_email: string | null
          contact_id: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          due_date: string | null
          id: string
          lost_at: string | null
          lost_reason: string | null
          owner_name: string | null
          priority: string
          stage_id: string | null
          tags: string[]
          title: string
          updated_at: string
          value: number
          won_at: string | null
        }
        ComputedFields: never
        Insert: {
          company?: string
          company_id?: string | null
          contact_email?: string | null
          contact_id?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          lost_at?: string | null
          lost_reason?: string | null
          owner_name?: string | null
          priority?: string
          stage_id?: string | null
          tags?: string[]
          title: string
          updated_at?: string
          value?: number
          won_at?: string | null
        }
        Update: {
          company?: string
          company_id?: string | null
          contact_email?: string | null
          contact_id?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          lost_at?: string | null
          lost_reason?: string | null
          owner_name?: string | null
          priority?: string
          stage_id?: string | null
          tags?: string[]
          title?: string
          updated_at?: string
          value?: number
          won_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deals_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_funnel"
            referencedColumns: ["contact_id"]
          },
          {
            foreignKeyName: "deals_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id"]
          },
        ]
      }
      dispatch_profiles: {
        Row: {
          batch_size: number
          created_at: string
          delay_max_s: number
          delay_min_s: number
          description: string | null
          id: string
          is_default: boolean
          name: string
          pause_between_batches_max: number
          pause_between_batches_min: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          batch_size?: number
          created_at?: string
          delay_max_s?: number
          delay_min_s?: number
          description?: string | null
          id?: string
          is_default?: boolean
          name: string
          pause_between_batches_max?: number
          pause_between_batches_min?: number
          updated_at?: string
        }
        Update: {
          batch_size?: number
          created_at?: string
          delay_max_s?: number
          delay_min_s?: number
          description?: string | null
          id?: string
          is_default?: boolean
          name?: string
          pause_between_batches_max?: number
          pause_between_batches_min?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_daily_usage: {
        Row: {
          day: string
          sent: number
        }
        ComputedFields: never
        Insert: {
          day: string
          sent?: number
        }
        Update: {
          day?: string
          sent?: number
        }
        Relationships: []
      }
      email_events: {
        Row: {
          contact_id: string | null
          created_at: string
          email: string
          id: string
          payload: NonNullable<Json>
          provider_event_id: string | null
          provider_message_id: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          contact_id?: string | null
          created_at?: string
          email?: string
          id?: string
          payload?: NonNullable<Json>
          provider_event_id?: string | null
          provider_message_id?: string | null
          type: string
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          email?: string
          id?: string
          payload?: NonNullable<Json>
          provider_event_id?: string | null
          provider_message_id?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_events_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_funnel"
            referencedColumns: ["contact_id"]
          },
          {
            foreignKeyName: "email_events_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      email_sender_daily_usage: {
        Row: {
          day: string
          sender: string
          sent: number
        }
        ComputedFields: never
        Insert: {
          day: string
          sender: string
          sent?: number
        }
        Update: {
          day?: string
          sender?: string
          sent?: number
        }
        Relationships: []
      }
      exclusion_list: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string | null
          reason: string
          value: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note?: string | null
          reason?: string
          value: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string | null
          reason?: string
          value?: string
        }
        Relationships: []
      }
      flow_edges: {
        Row: {
          created_at: string
          flow_id: string
          id: string
          source_handle: string | null
          source_node_id: string
          target_node_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          flow_id: string
          id?: string
          source_handle?: string | null
          source_node_id: string
          target_node_id: string
        }
        Update: {
          created_at?: string
          flow_id?: string
          id?: string
          source_handle?: string | null
          source_node_id?: string
          target_node_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "flow_edges_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "flows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flow_edges_source_node_id_fkey"
            columns: ["source_node_id"]
            isOneToOne: false
            referencedRelation: "flow_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flow_edges_target_node_id_fkey"
            columns: ["target_node_id"]
            isOneToOne: false
            referencedRelation: "flow_nodes"
            referencedColumns: ["id"]
          },
        ]
      }
      flow_execution_logs: {
        Row: {
          action: string
          created_at: string
          execution_id: string
          id: string
          node_id: string | null
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          action?: string
          created_at?: string
          execution_id: string
          id?: string
          node_id?: string | null
          result?: NonNullable<Json>
        }
        Update: {
          action?: string
          created_at?: string
          execution_id?: string
          id?: string
          node_id?: string | null
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "flow_execution_logs_execution_id_fkey"
            columns: ["execution_id"]
            isOneToOne: false
            referencedRelation: "flow_executions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flow_execution_logs_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "flow_nodes"
            referencedColumns: ["id"]
          },
        ]
      }
      flow_executions: {
        Row: {
          completed_at: string | null
          contact_id: string | null
          current_node_id: string | null
          flow_id: string
          id: string
          started_at: string
          status: string
          variables: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          contact_id?: string | null
          current_node_id?: string | null
          flow_id: string
          id?: string
          started_at?: string
          status?: string
          variables?: NonNullable<Json>
        }
        Update: {
          completed_at?: string | null
          contact_id?: string | null
          current_node_id?: string | null
          flow_id?: string
          id?: string
          started_at?: string
          status?: string
          variables?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "flow_executions_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_funnel"
            referencedColumns: ["contact_id"]
          },
          {
            foreignKeyName: "flow_executions_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flow_executions_current_node_id_fkey"
            columns: ["current_node_id"]
            isOneToOne: false
            referencedRelation: "flow_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flow_executions_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "flows"
            referencedColumns: ["id"]
          },
        ]
      }
      flow_nodes: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          flow_id: string
          id: string
          position_x: number
          position_y: number
          type: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          flow_id: string
          id?: string
          position_x?: number
          position_y?: number
          type?: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          flow_id?: string
          id?: string
          position_x?: number
          position_y?: number
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "flow_nodes_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "flows"
            referencedColumns: ["id"]
          },
        ]
      }
      flows: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          status: string
          trigger_config: NonNullable<Json>
          trigger_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          status?: string
          trigger_config?: NonNullable<Json>
          trigger_type?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          status?: string
          trigger_config?: NonNullable<Json>
          trigger_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      followup_enrollments: {
        Row: {
          completed_at: string | null
          contact_id: string
          current_step: number
          enrolled_at: string
          id: string
          next_send_at: string | null
          sequence_id: string
          status: string
          trigger_data: NonNullable<Json>
          variables: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          contact_id: string
          current_step?: number
          enrolled_at?: string
          id?: string
          next_send_at?: string | null
          sequence_id: string
          status?: string
          trigger_data?: NonNullable<Json>
          variables?: NonNullable<Json>
        }
        Update: {
          completed_at?: string | null
          contact_id?: string
          current_step?: number
          enrolled_at?: string
          id?: string
          next_send_at?: string | null
          sequence_id?: string
          status?: string
          trigger_data?: NonNullable<Json>
          variables?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "followup_enrollments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_funnel"
            referencedColumns: ["contact_id"]
          },
          {
            foreignKeyName: "followup_enrollments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "followup_enrollments_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "followup_sequences"
            referencedColumns: ["id"]
          },
        ]
      }
      followup_logs: {
        Row: {
          action: string
          enrollment_id: string
          id: string
          message_id: string | null
          reason: string | null
          sent_at: string
          step_position: number
        }
        ComputedFields: never
        Insert: {
          action?: string
          enrollment_id: string
          id?: string
          message_id?: string | null
          reason?: string | null
          sent_at?: string
          step_position?: number
        }
        Update: {
          action?: string
          enrollment_id?: string
          id?: string
          message_id?: string | null
          reason?: string | null
          sent_at?: string
          step_position?: number
        }
        Relationships: [
          {
            foreignKeyName: "followup_logs_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "followup_enrollments"
            referencedColumns: ["id"]
          },
        ]
      }
      followup_sequences: {
        Row: {
          campaign_id: string | null
          created_at: string
          description: string | null
          filters: NonNullable<Json>
          flow_id: string | null
          id: string
          max_attempts: number
          min_interval_hours: number
          name: string
          on_reply_behavior: string
          post_actions: NonNullable<Json>
          send_window: NonNullable<Json>
          status: string
          timezone: string
          trigger_config: NonNullable<Json>
          trigger_type: string
          ttl_days: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id?: string | null
          created_at?: string
          description?: string | null
          filters?: NonNullable<Json>
          flow_id?: string | null
          id?: string
          max_attempts?: number
          min_interval_hours?: number
          name: string
          on_reply_behavior?: string
          post_actions?: NonNullable<Json>
          send_window?: NonNullable<Json>
          status?: string
          timezone?: string
          trigger_config?: NonNullable<Json>
          trigger_type?: string
          ttl_days?: number
          updated_at?: string
        }
        Update: {
          campaign_id?: string | null
          created_at?: string
          description?: string | null
          filters?: NonNullable<Json>
          flow_id?: string | null
          id?: string
          max_attempts?: number
          min_interval_hours?: number
          name?: string
          on_reply_behavior?: string
          post_actions?: NonNullable<Json>
          send_window?: NonNullable<Json>
          status?: string
          timezone?: string
          trigger_config?: NonNullable<Json>
          trigger_type?: string
          ttl_days?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "followup_sequences_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "broadcast_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "followup_sequences_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "flows"
            referencedColumns: ["id"]
          },
        ]
      }
      followup_steps: {
        Row: {
          ab_variants: NonNullable<Json>
          channel: string
          content: string
          content_type: string
          created_at: string
          delay_type: string
          delay_unit: string
          delay_value: number
          id: string
          instance_id: string | null
          media_urls: string[]
          position: number
          sequence_id: string
          subject: string | null
          updated_at: string
          voice_profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          ab_variants?: NonNullable<Json>
          channel?: string
          content?: string
          content_type?: string
          created_at?: string
          delay_type?: string
          delay_unit?: string
          delay_value?: number
          id?: string
          instance_id?: string | null
          media_urls?: string[]
          position?: number
          sequence_id: string
          subject?: string | null
          updated_at?: string
          voice_profile_id?: string | null
        }
        Update: {
          ab_variants?: NonNullable<Json>
          channel?: string
          content?: string
          content_type?: string
          created_at?: string
          delay_type?: string
          delay_unit?: string
          delay_value?: number
          id?: string
          instance_id?: string | null
          media_urls?: string[]
          position?: number
          sequence_id?: string
          subject?: string | null
          updated_at?: string
          voice_profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "followup_steps_instance_id_fkey"
            columns: ["instance_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_instances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "followup_steps_sequence_id_fkey"
            columns: ["sequence_id"]
            isOneToOne: false
            referencedRelation: "followup_sequences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "followup_steps_voice_profile_id_fkey"
            columns: ["voice_profile_id"]
            isOneToOne: false
            referencedRelation: "voice_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      icp_presets: {
        Row: {
          audience: string
          config: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          is_playbook: boolean
          name: string
          sources: string[]
        }
        ComputedFields: never
        Insert: {
          audience?: string
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          is_playbook?: boolean
          name: string
          sources?: string[]
        }
        Update: {
          audience?: string
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          is_playbook?: boolean
          name?: string
          sources?: string[]
        }
        Relationships: []
      }
      instance_daily_usage: {
        Row: {
          day: string
          instance_id: string
          sent: number
        }
        ComputedFields: never
        Insert: {
          day: string
          instance_id: string
          sent?: number
        }
        Update: {
          day?: string
          instance_id?: string
          sent?: number
        }
        Relationships: [
          {
            foreignKeyName: "instance_daily_usage_instance_id_fkey"
            columns: ["instance_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_instances"
            referencedColumns: ["id"]
          },
        ]
      }
      invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          created_by: string | null
          email: string
          expires_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          token: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          created_by?: string | null
          email: string
          expires_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          token?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          created_by?: string | null
          email?: string
          expires_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          token?: string
        }
        Relationships: []
      }
      lead_companies: {
        Row: {
          address: string | null
          ai_score: number | null
          ai_summary: string | null
          apollo_org_id: string | null
          city: string | null
          company_id: string | null
          created_at: string
          description: string | null
          domain: string | null
          email: string | null
          employees_count: string | null
          facebook: string | null
          founding_year: string | null
          id: string
          industry: string | null
          instagram: string | null
          linkedin_url: string | null
          name: string
          phone: string | null
          revenue: string | null
          search_id: string | null
          services: string | null
          updated_at: string
          website: string | null
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          ai_score?: number | null
          ai_summary?: string | null
          apollo_org_id?: string | null
          city?: string | null
          company_id?: string | null
          created_at?: string
          description?: string | null
          domain?: string | null
          email?: string | null
          employees_count?: string | null
          facebook?: string | null
          founding_year?: string | null
          id?: string
          industry?: string | null
          instagram?: string | null
          linkedin_url?: string | null
          name: string
          phone?: string | null
          revenue?: string | null
          search_id?: string | null
          services?: string | null
          updated_at?: string
          website?: string | null
          whatsapp?: string | null
        }
        Update: {
          address?: string | null
          ai_score?: number | null
          ai_summary?: string | null
          apollo_org_id?: string | null
          city?: string | null
          company_id?: string | null
          created_at?: string
          description?: string | null
          domain?: string | null
          email?: string | null
          employees_count?: string | null
          facebook?: string | null
          founding_year?: string | null
          id?: string
          industry?: string | null
          instagram?: string | null
          linkedin_url?: string | null
          name?: string
          phone?: string | null
          revenue?: string | null
          search_id?: string | null
          services?: string | null
          updated_at?: string
          website?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_companies_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_companies_search_id_fkey"
            columns: ["search_id"]
            isOneToOne: false
            referencedRelation: "lead_searches"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_searches: {
        Row: {
          audience: string
          completed_at: string | null
          config: NonNullable<Json>
          contacts_enriched: number
          contacts_found: number
          contacts_new: number
          created_at: string
          duration_ms: number | null
          enrich_cursor: number | null
          enrich_heartbeat: string | null
          enrich_run_id: string | null
          enrich_step: string | null
          error_message: string | null
          id: string
          last_run_at: string | null
          name: string
          next_run_at: string | null
          result_data: Json | null
          runs_count: number
          schedule_minutes: number | null
          source: string
          source_reports: NonNullable<Json>
          started_at: string | null
          status: string
          target_list_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audience?: string
          completed_at?: string | null
          config?: NonNullable<Json>
          contacts_enriched?: number
          contacts_found?: number
          contacts_new?: number
          created_at?: string
          duration_ms?: number | null
          enrich_cursor?: number | null
          enrich_heartbeat?: string | null
          enrich_run_id?: string | null
          enrich_step?: string | null
          error_message?: string | null
          id?: string
          last_run_at?: string | null
          name?: string
          next_run_at?: string | null
          result_data?: Json | null
          runs_count?: number
          schedule_minutes?: number | null
          source?: string
          source_reports?: NonNullable<Json>
          started_at?: string | null
          status?: string
          target_list_id?: string | null
          updated_at?: string
        }
        Update: {
          audience?: string
          completed_at?: string | null
          config?: NonNullable<Json>
          contacts_enriched?: number
          contacts_found?: number
          contacts_new?: number
          created_at?: string
          duration_ms?: number | null
          enrich_cursor?: number | null
          enrich_heartbeat?: string | null
          enrich_run_id?: string | null
          enrich_step?: string | null
          error_message?: string | null
          id?: string
          last_run_at?: string | null
          name?: string
          next_run_at?: string | null
          result_data?: Json | null
          runs_count?: number
          schedule_minutes?: number | null
          source?: string
          source_reports?: NonNullable<Json>
          started_at?: string | null
          status?: string
          target_list_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_searches_target_list_id_fkey"
            columns: ["target_list_id"]
            isOneToOne: false
            referencedRelation: "contact_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      message_templates: {
        Row: {
          category: string
          content: string
          created_at: string
          id: string
          is_ai_generated: boolean
          media_rotation_enabled: boolean
          media_rotation_mode: string
          media_urls: string[]
          message_type: string
          name: string
          tags: string[]
          updated_at: string
          usage_count: number
        }
        ComputedFields: never
        Insert: {
          category?: string
          content?: string
          created_at?: string
          id?: string
          is_ai_generated?: boolean
          media_rotation_enabled?: boolean
          media_rotation_mode?: string
          media_urls?: string[]
          message_type?: string
          name: string
          tags?: string[]
          updated_at?: string
          usage_count?: number
        }
        Update: {
          category?: string
          content?: string
          created_at?: string
          id?: string
          is_ai_generated?: boolean
          media_rotation_enabled?: boolean
          media_rotation_mode?: string
          media_urls?: string[]
          message_type?: string
          name?: string
          tags?: string[]
          updated_at?: string
          usage_count?: number
        }
        Relationships: []
      }
      meta_templates: {
        Row: {
          body_text: string | null
          category: string | null
          components: NonNullable<Json>
          id: string
          language: string
          meta_id: string
          name: string
          rejected_reason: string | null
          status: string
          synced_at: string
          variable_count: number
        }
        ComputedFields: never
        Insert: {
          body_text?: string | null
          category?: string | null
          components?: NonNullable<Json>
          id?: string
          language: string
          meta_id: string
          name: string
          rejected_reason?: string | null
          status: string
          synced_at?: string
          variable_count?: number
        }
        Update: {
          body_text?: string | null
          category?: string | null
          components?: NonNullable<Json>
          id?: string
          language?: string
          meta_id?: string
          name?: string
          rejected_reason?: string | null
          status?: string
          synced_at?: string
          variable_count?: number
        }
        Relationships: []
      }
      nina_warmup_templates: {
        Row: {
          created_at: string
          id: string
          name: string
          origin_text: string
          reference_text: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          origin_text?: string
          reference_text?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          origin_text?: string
          reference_text?: string
          updated_at?: string
        }
        Relationships: []
      }
      pipeline_stages: {
        Row: {
          ai_trigger_criteria: string | null
          color: string
          created_at: string
          id: string
          is_active: boolean
          is_ai_managed: boolean
          is_system: boolean
          position: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_trigger_criteria?: string | null
          color?: string
          created_at?: string
          id?: string
          is_active?: boolean
          is_ai_managed?: boolean
          is_system?: boolean
          position?: number
          title: string
          updated_at?: string
        }
        Update: {
          ai_trigger_criteria?: string | null
          color?: string
          created_at?: string
          id?: string
          is_active?: boolean
          is_ai_managed?: boolean
          is_system?: boolean
          position?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      provider_connections: {
        Row: {
          account_info: NonNullable<Json>
          enabled: boolean
          key_hint: string | null
          last_error: string | null
          last_tested_at: string | null
          phone_priority: number | null
          provider: string
          status: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          account_info?: NonNullable<Json>
          enabled?: boolean
          key_hint?: string | null
          last_error?: string | null
          last_tested_at?: string | null
          phone_priority?: number | null
          provider: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          account_info?: NonNullable<Json>
          enabled?: boolean
          key_hint?: string | null
          last_error?: string | null
          last_tested_at?: string | null
          phone_priority?: number | null
          provider?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      provider_secrets: {
        Row: {
          api_key: string
          provider: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          api_key: string
          provider: string
          updated_at?: string
        }
        Update: {
          api_key?: string
          provider?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "provider_secrets_provider_fkey"
            columns: ["provider"]
            isOneToOne: true
            referencedRelation: "provider_connections"
            referencedColumns: ["provider"]
          },
        ]
      }
      provider_usage: {
        Row: {
          contact_id: string | null
          created_at: string
          est_usd: number
          hits: number
          id: string
          operation: string
          provider: string
          search_id: string | null
          units: number
        }
        ComputedFields: never
        Insert: {
          contact_id?: string | null
          created_at?: string
          est_usd?: number
          hits?: number
          id?: string
          operation: string
          provider: string
          search_id?: string | null
          units?: number
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          est_usd?: number
          hits?: number
          id?: string
          operation?: string
          provider?: string
          search_id?: string | null
          units?: number
        }
        Relationships: [
          {
            foreignKeyName: "provider_usage_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_funnel"
            referencedColumns: ["contact_id"]
          },
          {
            foreignKeyName: "provider_usage_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_usage_search_id_fkey"
            columns: ["search_id"]
            isOneToOne: false
            referencedRelation: "lead_searches"
            referencedColumns: ["id"]
          },
        ]
      }
      scraping_jobs: {
        Row: {
          completed_at: string | null
          contacts_found: number
          contacts_valid: number
          created_at: string
          duration_ms: number | null
          error_message: string | null
          fields: string[]
          id: string
          result_data: Json | null
          started_at: string | null
          status: string
          target_list_id: string | null
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          contacts_found?: number
          contacts_valid?: number
          created_at?: string
          duration_ms?: number | null
          error_message?: string | null
          fields?: string[]
          id?: string
          result_data?: Json | null
          started_at?: string | null
          status?: string
          target_list_id?: string | null
          updated_at?: string
          url: string
        }
        Update: {
          completed_at?: string | null
          contacts_found?: number
          contacts_valid?: number
          created_at?: string
          duration_ms?: number | null
          error_message?: string | null
          fields?: string[]
          id?: string
          result_data?: Json | null
          started_at?: string | null
          status?: string
          target_list_id?: string | null
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "scraping_jobs_target_list_id_fkey"
            columns: ["target_list_id"]
            isOneToOne: false
            referencedRelation: "contact_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      sdr_tasks: {
        Row: {
          body: string
          contact_id: string
          created_at: string
          done_at: string | null
          due_at: string
          enrollment_id: string | null
          id: string
          outcome: string | null
          owner_id: string | null
          status: string
          step_id: string | null
          title: string
          type: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          contact_id: string
          created_at?: string
          done_at?: string | null
          due_at?: string
          enrollment_id?: string | null
          id?: string
          outcome?: string | null
          owner_id?: string | null
          status?: string
          step_id?: string | null
          title: string
          type: string
        }
        Update: {
          body?: string
          contact_id?: string
          created_at?: string
          done_at?: string | null
          due_at?: string
          enrollment_id?: string | null
          id?: string
          outcome?: string | null
          owner_id?: string | null
          status?: string
          step_id?: string | null
          title?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "sdr_tasks_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_funnel"
            referencedColumns: ["contact_id"]
          },
          {
            foreignKeyName: "sdr_tasks_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sdr_tasks_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "followup_enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sdr_tasks_step_id_fkey"
            columns: ["step_id"]
            isOneToOne: false
            referencedRelation: "followup_steps"
            referencedColumns: ["id"]
          },
        ]
      }
      suppression_list: {
        Row: {
          contact_id: string | null
          created_at: string
          created_by: string | null
          email: string
          id: string
          note: string | null
          phone: string
          reason: string
          source: string
        }
        ComputedFields: never
        Insert: {
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          email?: string
          id?: string
          note?: string | null
          phone?: string
          reason: string
          source?: string
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          email?: string
          id?: string
          note?: string | null
          phone?: string
          reason?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppression_list_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact_funnel"
            referencedColumns: ["contact_id"]
          },
          {
            foreignKeyName: "suppression_list_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      system_settings: {
        Row: {
          created_at: string
          id: string
          registration_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          registration_enabled?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          registration_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      voice_profiles: {
        Row: {
          created_at: string
          description: string | null
          elevenlabs_model: string
          elevenlabs_voice_id: string
          id: string
          is_default: boolean
          name: string
          similarity_boost: number
          speed: number
          stability: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          elevenlabs_model?: string
          elevenlabs_voice_id?: string
          id?: string
          is_default?: boolean
          name: string
          similarity_boost?: number
          speed?: number
          stability?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          elevenlabs_model?: string
          elevenlabs_voice_id?: string
          id?: string
          is_default?: boolean
          name?: string
          similarity_boost?: number
          speed?: number
          stability?: number
          updated_at?: string
        }
        Relationships: []
      }
      webhook_message_dedup: {
        Row: {
          created_at: string
          flow_id: string
          message_id: string
          phone: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          flow_id: string
          message_id: string
          phone: string
        }
        Update: {
          created_at?: string
          flow_id?: string
          message_id?: string
          phone?: string
        }
        Relationships: []
      }
      whatsapp_instance_secrets: {
        Row: {
          api_key: string
          api_url: string
          created_at: string
          id: string
          instance_id: string
          updated_at: string
          verify_token: string | null
        }
        ComputedFields: never
        Insert: {
          api_key: string
          api_url: string
          created_at?: string
          id?: string
          instance_id: string
          updated_at?: string
          verify_token?: string | null
        }
        Update: {
          api_key?: string
          api_url?: string
          created_at?: string
          id?: string
          instance_id?: string
          updated_at?: string
          verify_token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_instance_secrets_instance_id_fkey"
            columns: ["instance_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_instances"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_instances: {
        Row: {
          created_at: string
          daily_cap: number
          id: string
          instance_id_external: string | null
          instance_name: string
          is_active: boolean
          is_default: boolean
          metadata: Json | null
          name: string
          paused_reason: string | null
          paused_until: string | null
          phone_number: string | null
          provider_type: string
          qr_code: string | null
          reply_to_groups: boolean
          status: string
          updated_at: string
          user_id: string | null
          warmup_enabled: boolean
          warmup_started_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          daily_cap?: number
          id?: string
          instance_id_external?: string | null
          instance_name: string
          is_active?: boolean
          is_default?: boolean
          metadata?: Json | null
          name: string
          paused_reason?: string | null
          paused_until?: string | null
          phone_number?: string | null
          provider_type?: string
          qr_code?: string | null
          reply_to_groups?: boolean
          status?: string
          updated_at?: string
          user_id?: string | null
          warmup_enabled?: boolean
          warmup_started_at?: string
        }
        Update: {
          created_at?: string
          daily_cap?: number
          id?: string
          instance_id_external?: string | null
          instance_name?: string
          is_active?: boolean
          is_default?: boolean
          metadata?: Json | null
          name?: string
          paused_reason?: string | null
          paused_until?: string | null
          phone_number?: string | null
          provider_type?: string
          qr_code?: string | null
          reply_to_groups?: boolean
          status?: string
          updated_at?: string
          user_id?: string | null
          warmup_enabled?: boolean
          warmup_started_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      contact_funnel: {
        Row: {
          active_sequence: string | null
          audience: string | null
          contact_id: string | null
          created_at: string | null
          first_channel: string | null
          first_meeting_at: string | null
          first_outbound_at: string | null
          first_reply_at: string | null
          first_sale_at: string | null
          name: string | null
          owner_id: string | null
          reply_hours: number | null
          source: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          active_sequence?: never
          audience?: string | null
          contact_id?: string | null
          created_at?: string | null
          first_channel?: never
          first_meeting_at?: string | null
          first_outbound_at?: string | null
          first_reply_at?: string | null
          first_sale_at?: string | null
          name?: string | null
          owner_id?: string | null
          reply_hours?: never
          source?: never
          status?: string | null
        }
        Update: {
          active_sequence?: never
          audience?: string | null
          contact_id?: string | null
          created_at?: string | null
          first_channel?: never
          first_meeting_at?: string | null
          first_outbound_at?: string | null
          first_reply_at?: string | null
          first_sale_at?: string | null
          name?: string | null
          owner_id?: string | null
          reply_hours?: never
          source?: never
          status?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      app_secret_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          configured: boolean
          hint: string
          key: string
          updated_at: string
        }[]
      }
      ativar_rotinas: { Args: { p_project_url: string }; Returns: Json }
      awaiting_reply_count: { Args: { p_owner?: string }; Returns: number }
      bootstrap_self: { Args: Record<PropertyKey, never>; Returns: Json }
      can_see_contact: { Args: { p_contact_id: string }; Returns: boolean }
      cron_key_valid: { Args: { p_token: string }; Returns: boolean }
      ensure_cron_secrets: { Args: { p_project_url: string }; Returns: Json }
      funnel_stats: { Args: { p_from?: string; p_to?: string }; Returns: Json }
      get_campaign_response_stats: {
        Args: { p_campaign_id: string }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      import_contacts: { Args: { p_rows: Json }; Returns: number }
      in_send_window: { Args: { p_now?: string }; Returns: boolean }
      instagram_handle: { Args: { p: string }; Returns: string }
      instance_effective_cap: {
        Args: { p_instance_id: string }
        Returns: number
      }
      instance_optout_today: { Args: { p_instance_id: string }; Returns: Json }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_excluded_company: {
        Args: { p_cnpj?: string; p_domain?: string; p_name?: string }
        Returns: boolean
      }
      is_member: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_suppressed: {
        Args: { p_email?: string; p_phone: string }
        Returns: boolean
      }
      list_team: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          full_name: string
          id: string
        }[]
      }
      normalize_phone_br: { Args: { p: string }; Returns: string }
      phone_variants: { Args: { p: string }; Returns: string[] }
      release_email_send:
        | { Args: Record<PropertyKey, never>; Returns: undefined }
        | { Args: { p_sender: string }; Returns: undefined }
      release_instance_send: {
        Args: { p_instance_id: string }
        Returns: undefined
      }
      reserve_email_send:
        | { Args: Record<PropertyKey, never>; Returns: Json }
        | { Args: { p_sender: string }; Returns: Json }
      reserve_instance_send: {
        Args: { p_ignore_window?: boolean; p_instance_id: string }
        Returns: Json
      }
      resume_instance: { Args: { p_instance_id: string }; Returns: undefined }
      rotinas_status: { Args: Record<PropertyKey, never>; Returns: Json }
      schedule_platform_crons: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      set_app_secret: {
        Args: { p_key: string; p_value: string }
        Returns: Json
      }
      signup_mode: { Args: Record<PropertyKey, never>; Returns: string }
      signup_open: { Args: Record<PropertyKey, never>; Returns: boolean }
      suppress_contact: {
        Args: {
          p_contact_id: string
          p_note?: string
          p_reason: string
          p_source?: string
        }
        Returns: Json
      }
      upsert_company: { Args: { p: Json }; Returns: string }
      upsert_lead_contact: {
        Args: {
          p_city?: string
          p_company?: string
          p_custom_fields?: Json
          p_list_id?: string
          p_name: string
          p_phone: string
          p_score?: number
          p_source?: string
          p_tags?: string[]
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
