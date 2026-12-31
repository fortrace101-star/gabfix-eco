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
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      account_deletions: {
        Row: {
          bookings_kept: number
          created_at: string
          deleted_by: string | null
          id: string
          phone_code: string
          profile_id: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          bookings_kept?: number
          created_at?: string
          deleted_by?: string | null
          id?: string
          phone_code: string
          profile_id: string
          reason?: string | null
        }
        Update: {
          bookings_kept?: number
          created_at?: string
          deleted_by?: string | null
          id?: string
          phone_code?: string
          profile_id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_deletions_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_deletions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      addresses: {
        Row: {
          area: string | null
          created_at: string
          customer_id: string
          id: string
          is_default: boolean
          label: string
          latitude: number | null
          line1: string
          line2: string | null
          longitude: number | null
          notes: string | null
        }
        ComputedFields: never
        Insert: {
          area?: string | null
          created_at?: string
          customer_id: string
          id?: string
          is_default?: boolean
          label?: string
          latitude?: number | null
          line1: string
          line2?: string | null
          longitude?: number | null
          notes?: string | null
        }
        Update: {
          area?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          is_default?: boolean
          label?: string
          latitude?: number | null
          line1?: string
          line2?: string | null
          longitude?: number | null
          notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "addresses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: number
          new_value: Json | null
          old_value: Json | null
          record_id: string | null
          table_name: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: never
          new_value?: Json | null
          old_value?: Json | null
          record_id?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: never
          new_value?: Json | null
          old_value?: Json | null
          record_id?: string | null
          table_name?: string
        }
        Relationships: []
      }
      auth_tickets: {
        Row: {
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          kind: string
          profile_id: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          kind: string
          profile_id: string
          token_hash: string
        }
        Update: {
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          profile_id?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "auth_tickets_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_drafts: {
        Row: {
          abandoned_at: string | null
          booking_id: string | null
          created_at: string
          customer_id: string
          follow_up_reason: string | null
          followed_up_at: string | null
          followed_up_by: string | null
          id: string
          last_step: string | null
          payload: NonNullable<Json>
          selected_services: NonNullable<Json>
          status: Database["public"]["Enums"]["draft_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          abandoned_at?: string | null
          booking_id?: string | null
          created_at?: string
          customer_id: string
          follow_up_reason?: string | null
          followed_up_at?: string | null
          followed_up_by?: string | null
          id?: string
          last_step?: string | null
          payload?: NonNullable<Json>
          selected_services?: NonNullable<Json>
          status?: Database["public"]["Enums"]["draft_status"]
          updated_at?: string
        }
        Update: {
          abandoned_at?: string | null
          booking_id?: string | null
          created_at?: string
          customer_id?: string
          follow_up_reason?: string | null
          followed_up_at?: string | null
          followed_up_by?: string | null
          id?: string
          last_step?: string | null
          payload?: NonNullable<Json>
          selected_services?: NonNullable<Json>
          status?: Database["public"]["Enums"]["draft_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_drafts_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_drafts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_drafts_followed_up_by_fkey"
            columns: ["followed_up_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_feedback: {
        Row: {
          booking_id: string
          comment: string | null
          created_at: string
          customer_id: string | null
          followed_up_at: string | null
          followed_up_by: string | null
          guest_link_id: string | null
          id: string
          rating: number
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          comment?: string | null
          created_at?: string
          customer_id?: string | null
          followed_up_at?: string | null
          followed_up_by?: string | null
          guest_link_id?: string | null
          id?: string
          rating: number
        }
        Update: {
          booking_id?: string
          comment?: string | null
          created_at?: string
          customer_id?: string | null
          followed_up_at?: string | null
          followed_up_by?: string | null
          guest_link_id?: string | null
          id?: string
          rating?: number
        }
        Relationships: [
          {
            foreignKeyName: "booking_feedback_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_feedback_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_feedback_followed_up_by_fkey"
            columns: ["followed_up_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_feedback_guest_link_id_fkey"
            columns: ["guest_link_id"]
            isOneToOne: false
            referencedRelation: "guest_links"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_form_snapshots: {
        Row: {
          answers: NonNullable<Json>
          booking_id: string
          created_at: string
          details: Json | null
          extras: Json | null
          form_definition_id: string | null
          form_version: number
          id: string
          questions: NonNullable<Json>
          service_id: string | null
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          booking_id: string
          created_at?: string
          details?: Json | null
          extras?: Json | null
          form_definition_id?: string | null
          form_version?: number
          id?: string
          questions?: NonNullable<Json>
          service_id?: string | null
        }
        Update: {
          answers?: NonNullable<Json>
          booking_id?: string
          created_at?: string
          details?: Json | null
          extras?: Json | null
          form_definition_id?: string | null
          form_version?: number
          id?: string
          questions?: NonNullable<Json>
          service_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_form_snapshots_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_form_snapshots_form_definition_id_fkey"
            columns: ["form_definition_id"]
            isOneToOne: false
            referencedRelation: "service_form_definitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_form_snapshots_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_items: {
        Row: {
          booking_id: string
          id: string
          option_id: string | null
          option_name: string | null
          price: number
          quantity: number
          service_id: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          id?: string
          option_id?: string | null
          option_name?: string | null
          price?: number
          quantity?: number
          service_id: string
        }
        Update: {
          booking_id?: string
          id?: string
          option_id?: string | null
          option_name?: string | null
          price?: number
          quantity?: number
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_items_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_items_option_id_fkey"
            columns: ["option_id"]
            isOneToOne: false
            referencedRelation: "service_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_media: {
        Row: {
          booking_id: string
          bytes: number | null
          client_id: string | null
          created_at: string
          created_by: string | null
          duration_ms: number | null
          height: number | null
          id: string
          kind: string
          mime_type: string | null
          status: string
          storage_path: string
          uploaded_at: string | null
          width: number | null
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          bytes?: number | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          duration_ms?: number | null
          height?: number | null
          id?: string
          kind: string
          mime_type?: string | null
          status?: string
          storage_path: string
          uploaded_at?: string | null
          width?: number | null
        }
        Update: {
          booking_id?: string
          bytes?: number | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          duration_ms?: number | null
          height?: number | null
          id?: string
          kind?: string
          mime_type?: string | null
          status?: string
          storage_path?: string
          uploaded_at?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_media_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_media_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          media_bytes: number | null
          media_duration_ms: number | null
          media_kind: string | null
          media_mime: string | null
          media_path: string | null
          sender_id: string
          thread_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          media_bytes?: number | null
          media_duration_ms?: number | null
          media_kind?: string | null
          media_mime?: string | null
          media_path?: string | null
          sender_id: string
          thread_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          media_bytes?: number | null
          media_duration_ms?: number | null
          media_kind?: string | null
          media_mime?: string | null
          media_path?: string | null
          sender_id?: string
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "booking_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_status_history: {
        Row: {
          booking_id: string
          changed_at: string
          changed_by: string | null
          from_status: Database["public"]["Enums"]["booking_status"] | null
          id: string
          note: string | null
          to_status: Database["public"]["Enums"]["booking_status"]
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          changed_at?: string
          changed_by?: string | null
          from_status?: Database["public"]["Enums"]["booking_status"] | null
          id?: string
          note?: string | null
          to_status: Database["public"]["Enums"]["booking_status"]
        }
        Update: {
          booking_id?: string
          changed_at?: string
          changed_by?: string | null
          from_status?: Database["public"]["Enums"]["booking_status"] | null
          id?: string
          note?: string | null
          to_status?: Database["public"]["Enums"]["booking_status"]
        }
        Relationships: [
          {
            foreignKeyName: "booking_status_history_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_threads: {
        Row: {
          booking_id: string
          created_at: string
          customer_id: string
          customer_last_read_at: string | null
          id: string
          last_message_at: string
          lead_id: string | null
          lead_last_read_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          customer_id: string
          customer_last_read_at?: string | null
          id?: string
          last_message_at?: string
          lead_id?: string | null
          lead_last_read_at?: string | null
          updated_at?: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          customer_id?: string
          customer_last_read_at?: string | null
          id?: string
          last_message_at?: string
          lead_id?: string | null
          lead_last_read_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_threads_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_threads_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_threads_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          address_id: string | null
          billed_hours: number | null
          cancel_reason: string | null
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          customer_name: string | null
          customer_phone: string | null
          id: string
          notes: string | null
          promo_code: string | null
          promo_discount: number
          reference: string
          scheduled_end: string
          scheduled_start: string
          source: Database["public"]["Enums"]["booking_source"]
          status: Database["public"]["Enums"]["booking_status"]
          technicians_needed: number
          total_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_id?: string | null
          billed_hours?: number | null
          cancel_reason?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          customer_name?: string | null
          customer_phone?: string | null
          id?: string
          notes?: string | null
          promo_code?: string | null
          promo_discount?: number
          reference?: string
          scheduled_end: string
          scheduled_start: string
          source?: Database["public"]["Enums"]["booking_source"]
          status?: Database["public"]["Enums"]["booking_status"]
          technicians_needed?: number
          total_price?: number
          updated_at?: string
        }
        Update: {
          address_id?: string | null
          billed_hours?: number | null
          cancel_reason?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          customer_name?: string | null
          customer_phone?: string | null
          id?: string
          notes?: string | null
          promo_code?: string | null
          promo_discount?: number
          reference?: string
          scheduled_end?: string
          scheduled_start?: string
          source?: Database["public"]["Enums"]["booking_source"]
          status?: Database["public"]["Enums"]["booking_status"]
          technicians_needed?: number
          total_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_address_id_fkey"
            columns: ["address_id"]
            isOneToOne: false
            referencedRelation: "addresses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cancellation_requests: {
        Row: {
          booking_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          reason: string
          requested_by: string
          status: Database["public"]["Enums"]["request_status"]
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          reason: string
          requested_by: string
          status?: Database["public"]["Enums"]["request_status"]
        }
        Update: {
          booking_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          reason?: string
          requested_by?: string
          status?: Database["public"]["Enums"]["request_status"]
        }
        Relationships: [
          {
            foreignKeyName: "cancellation_requests_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cancellation_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cancellation_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      capabilities: {
        Row: {
          description: string
          key: string
        }
        ComputedFields: never
        Insert: {
          description: string
          key: string
        }
        Update: {
          description?: string
          key?: string
        }
        Relationships: []
      }
      cash_disputes: {
        Row: {
          created_at: string
          expected_amount: number
          id: string
          payment_id: string
          received_amount: number
          resolution_reason: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["cash_dispute_status"]
          technician_id: string
          technician_note: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expected_amount: number
          id?: string
          payment_id: string
          received_amount: number
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["cash_dispute_status"]
          technician_id: string
          technician_note?: string | null
        }
        Update: {
          created_at?: string
          expected_amount?: number
          id?: string
          payment_id?: string
          received_amount?: number
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["cash_dispute_status"]
          technician_id?: string
          technician_note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cash_disputes_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_disputes_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_disputes_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: false
            referencedRelation: "technician_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      cash_handovers: {
        Row: {
          amount: number
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          id: string
          note: string | null
          technician_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          id?: string
          note?: string | null
          technician_id: string
        }
        Update: {
          amount?: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          id?: string
          note?: string | null
          technician_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_handovers_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_handovers_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: false
            referencedRelation: "technician_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      categories: {
        Row: {
          active: boolean
          description: string | null
          display_order: number
          id: string
          image_path: string | null
          name: string
          parent_id: string | null
          slug: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          description?: string | null
          display_order?: number
          id?: string
          image_path?: string | null
          name: string
          parent_id?: string | null
          slug: string
        }
        Update: {
          active?: boolean
          description?: string | null
          display_order?: number
          id?: string
          image_path?: string | null
          name?: string
          parent_id?: string | null
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      cleaner_change_requests: {
        Row: {
          booking_id: string
          created_at: string
          customer_id: string
          decided_at: string | null
          decided_by: string | null
          id: string
          note: string | null
          preferred_cleaner_name: string | null
          preferred_cleaner_ref: string | null
          scope: string
          status: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          customer_id: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          preferred_cleaner_name?: string | null
          preferred_cleaner_ref?: string | null
          scope?: string
          status?: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          customer_id?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          preferred_cleaner_name?: string | null
          preferred_cleaner_ref?: string | null
          scope?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "cleaner_change_requests_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cleaner_change_requests_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cleaner_change_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commission_entries: {
        Row: {
          amount: number
          approved_at: string | null
          approved_by: string | null
          booking_id: string | null
          computed_at: string
          id: string
          lead_id: string
          owner_id: string
          paid_at: string | null
          paid_by: string | null
          proposal_id: string | null
          status: Database["public"]["Enums"]["commission_status"]
        }
        ComputedFields: never
        Insert: {
          amount?: number
          approved_at?: string | null
          approved_by?: string | null
          booking_id?: string | null
          computed_at?: string
          id?: string
          lead_id: string
          owner_id: string
          paid_at?: string | null
          paid_by?: string | null
          proposal_id?: string | null
          status?: Database["public"]["Enums"]["commission_status"]
        }
        Update: {
          amount?: number
          approved_at?: string | null
          approved_by?: string | null
          booking_id?: string | null
          computed_at?: string
          id?: string
          lead_id?: string
          owner_id?: string
          paid_at?: string | null
          paid_by?: string | null
          proposal_id?: string | null
          status?: Database["public"]["Enums"]["commission_status"]
        }
        Relationships: [
          {
            foreignKeyName: "commission_entries_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_entries_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_entries_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "sales_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_entries_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_entries_paid_by_fkey"
            columns: ["paid_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_entries_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "sales_proposals"
            referencedColumns: ["id"]
          },
        ]
      }
      device_sessions: {
        Row: {
          app_version: string | null
          approx_location: string | null
          device_id: string
          id: string
          last_used_at: string
          name: string
          os_version: string | null
          platform: string
          revoked_at: string | null
          signed_in_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          approx_location?: string | null
          device_id: string
          id?: string
          last_used_at?: string
          name?: string
          os_version?: string | null
          platform: string
          revoked_at?: string | null
          signed_in_at?: string
          user_id: string
        }
        Update: {
          app_version?: string | null
          approx_location?: string | null
          device_id?: string
          id?: string
          last_used_at?: string
          name?: string
          os_version?: string | null
          platform?: string
          revoked_at?: string | null
          signed_in_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "device_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      device_tokens: {
        Row: {
          created_at: string
          disabled_at: string | null
          expo_push_token: string
          id: string
          last_error: string | null
          last_seen_at: string
          platform: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          disabled_at?: string | null
          expo_push_token: string
          id?: string
          last_error?: string | null
          last_seen_at?: string
          platform: string
          user_id: string
        }
        Update: {
          created_at?: string
          disabled_at?: string | null
          expo_push_token?: string
          id?: string
          last_error?: string | null
          last_seen_at?: string
          platform?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "device_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment: {
        Row: {
          created_at: string
          id: string
          last_service_date: string | null
          location: string | null
          name: string
          status: Database["public"]["Enums"]["equipment_status"]
          type: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_service_date?: string | null
          location?: string | null
          name: string
          status?: Database["public"]["Enums"]["equipment_status"]
          type?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          last_service_date?: string | null
          location?: string | null
          name?: string
          status?: Database["public"]["Enums"]["equipment_status"]
          type?: string | null
        }
        Relationships: []
      }
      event_recipients: {
        Row: {
          created_at: string
          event_id: string
          event_key: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          event_key: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          event_key?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_recipients_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_recipients_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          actor_id: string | null
          booking_id: string | null
          created_at: string
          event_key: string
          id: string
          payload: NonNullable<Json>
          type: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          booking_id?: string | null
          created_at?: string
          event_key: string
          id?: string
          payload?: NonNullable<Json>
          type: string
        }
        Update: {
          actor_id?: string | null
          booking_id?: string | null
          created_at?: string
          event_key?: string
          id?: string
          payload?: NonNullable<Json>
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_links: {
        Row: {
          booking_id: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          revoked_at: string | null
          token_hash: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          revoked_at?: string | null
          token_hash: string
          used_at?: string | null
        }
        Update: {
          booking_id?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          revoked_at?: string | null
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "guest_links_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      idempotency_keys: {
        Row: {
          created_at: string
          id: string
          key: string
          method: string
          path: string
          response: Json | null
          status: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key: string
          method: string
          path: string
          response?: Json | null
          status: number
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          key?: string
          method?: string
          path?: string
          response?: Json | null
          status?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "idempotency_keys_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_addenda: {
        Row: {
          author_id: string | null
          created_at: string
          id: string
          inspection_id: string
          note: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          created_at?: string
          id?: string
          inspection_id: string
          note: string
        }
        Update: {
          author_id?: string | null
          created_at?: string
          id?: string
          inspection_id?: string
          note?: string
        }
        Relationships: [
          {
            foreignKeyName: "inspection_addenda_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspection_addenda_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_media: {
        Row: {
          caption: string | null
          created_at: string
          id: string
          inspection_id: string
          kind: Database["public"]["Enums"]["inspection_media_kind"]
          storage_path: string
          taken_at: string | null
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          id?: string
          inspection_id: string
          kind?: Database["public"]["Enums"]["inspection_media_kind"]
          storage_path: string
          taken_at?: string | null
          uploaded_by?: string | null
        }
        Update: {
          caption?: string | null
          created_at?: string
          id?: string
          inspection_id?: string
          kind?: Database["public"]["Enums"]["inspection_media_kind"]
          storage_path?: string
          taken_at?: string | null
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inspection_media_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "inspections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspection_media_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inspections: {
        Row: {
          booking_id: string
          checklist: NonNullable<Json>
          created_at: string
          id: string
          inspector_id: string | null
          measurements: NonNullable<Json>
          notes: string | null
          quote_id: string
          recommended_crew: number | null
          recommended_hours: number | null
          required_at: string
          required_by: string | null
          required_note: string | null
          scheduled_at: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["inspection_status"]
          submitted_at: string | null
          updated_at: string
          withdrawn_by: string | null
          withdrawn_reason: string | null
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          checklist?: NonNullable<Json>
          created_at?: string
          id?: string
          inspector_id?: string | null
          measurements?: NonNullable<Json>
          notes?: string | null
          quote_id: string
          recommended_crew?: number | null
          recommended_hours?: number | null
          required_at?: string
          required_by?: string | null
          required_note?: string | null
          scheduled_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["inspection_status"]
          submitted_at?: string | null
          updated_at?: string
          withdrawn_by?: string | null
          withdrawn_reason?: string | null
        }
        Update: {
          booking_id?: string
          checklist?: NonNullable<Json>
          created_at?: string
          id?: string
          inspector_id?: string | null
          measurements?: NonNullable<Json>
          notes?: string | null
          quote_id?: string
          recommended_crew?: number | null
          recommended_hours?: number | null
          required_at?: string
          required_by?: string | null
          required_note?: string | null
          scheduled_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["inspection_status"]
          submitted_at?: string | null
          updated_at?: string
          withdrawn_by?: string | null
          withdrawn_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inspections_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_inspector_id_fkey"
            columns: ["inspector_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_required_by_fkey"
            columns: ["required_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspections_withdrawn_by_fkey"
            columns: ["withdrawn_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_assignments: {
        Row: {
          assigned_by: string | null
          booking_id: string
          completed_at: string | null
          created_at: string
          crew_role: Database["public"]["Enums"]["crew_role"]
          ends_at: string | null
          id: string
          started_at: string | null
          starts_at: string | null
          status: Database["public"]["Enums"]["assignment_status"]
          technician_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          booking_id: string
          completed_at?: string | null
          created_at?: string
          crew_role?: Database["public"]["Enums"]["crew_role"]
          ends_at?: string | null
          id?: string
          started_at?: string | null
          starts_at?: string | null
          status?: Database["public"]["Enums"]["assignment_status"]
          technician_id: string
        }
        Update: {
          assigned_by?: string | null
          booking_id?: string
          completed_at?: string | null
          created_at?: string
          crew_role?: Database["public"]["Enums"]["crew_role"]
          ends_at?: string | null
          id?: string
          started_at?: string | null
          starts_at?: string | null
          status?: Database["public"]["Enums"]["assignment_status"]
          technician_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_assignments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_assignments_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: false
            referencedRelation: "technician_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      job_checklist_answers: {
        Row: {
          answered_at: string
          answered_by: string
          booking_id: string
          item_id: string
          value: string
        }
        Insert: {
          answered_at?: string
          answered_by?: string
          booking_id: string
          item_id: string
          value: string
        }
        Update: {
          answered_at?: string
          answered_by?: string
          booking_id?: string
          item_id?: string
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_checklist_answers_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_checklist_answers_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "job_checklist_items"
            referencedColumns: ["id"]
          },
        ]
      }
      job_checklist_items: {
        Row: {
          active: boolean
          created_at: string
          customer_visible: boolean
          id: string
          kind: string
          label: string
          position: number
          skill_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          customer_visible?: boolean
          id?: string
          kind?: string
          label: string
          position?: number
          skill_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          customer_visible?: boolean
          id?: string
          kind?: string
          label?: string
          position?: number
          skill_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_checklist_items_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      job_costs: {
        Row: {
          amount: number
          approved_at: string | null
          approved_by: string | null
          booking_id: string
          created_at: string
          decision_note: string | null
          description: string
          entered_by: string
          id: string
          status: Database["public"]["Enums"]["cost_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          approved_at?: string | null
          approved_by?: string | null
          booking_id: string
          created_at?: string
          decision_note?: string | null
          description: string
          entered_by: string
          id?: string
          status?: Database["public"]["Enums"]["cost_status"]
          updated_at?: string
        }
        Update: {
          amount?: number
          approved_at?: string | null
          approved_by?: string | null
          booking_id?: string
          created_at?: string
          decision_note?: string | null
          description?: string
          entered_by?: string
          id?: string
          status?: Database["public"]["Enums"]["cost_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_costs_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_costs_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_costs_entered_by_fkey"
            columns: ["entered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_photos: {
        Row: {
          booking_id: string
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["photo_kind"]
          storage_path: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["photo_kind"]
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          booking_id?: string
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["photo_kind"]
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_photos_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_photos_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      laundry_order_events: {
        Row: {
          actor_id: string | null
          created_at: string
          id: string
          note: string | null
          order_id: string
          status: Database["public"]["Enums"]["laundry_status"]
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          order_id: string
          status: Database["public"]["Enums"]["laundry_status"]
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          order_id?: string
          status?: Database["public"]["Enums"]["laundry_status"]
        }
        Relationships: [
          {
            foreignKeyName: "laundry_order_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "laundry_order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "laundry_order_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "laundry_order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "laundry_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      laundry_order_lines: {
        Row: {
          amount: number
          created_at: string
          description: string
          id: string
          order_id: string
          position: number
          quantity: number
          unit: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          description: string
          id?: string
          order_id: string
          position?: number
          quantity: number
          unit?: string
          unit_price: number
        }
        Update: {
          amount?: number
          created_at?: string
          description?: string
          id?: string
          order_id?: string
          position?: number
          quantity?: number
          unit?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "laundry_order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "laundry_order_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "laundry_order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "laundry_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      laundry_orders: {
        Row: {
          booking_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          delivered_at: string | null
          id: string
          notes: string | null
          picked_up_at: string | null
          piece_count: number | null
          promised_at: string | null
          ready_notified_at: string | null
          reference: string
          status: Database["public"]["Enums"]["laundry_status"]
          updated_at: string
          walk_in_name: string | null
          walk_in_phone: string | null
          weight_kg: number | null
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          delivered_at?: string | null
          id?: string
          notes?: string | null
          picked_up_at?: string | null
          piece_count?: number | null
          promised_at?: string | null
          ready_notified_at?: string | null
          reference?: string
          status?: Database["public"]["Enums"]["laundry_status"]
          updated_at?: string
          walk_in_name?: string | null
          walk_in_phone?: string | null
          weight_kg?: number | null
        }
        Update: {
          booking_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          delivered_at?: string | null
          id?: string
          notes?: string | null
          picked_up_at?: string | null
          piece_count?: number | null
          promised_at?: string | null
          ready_notified_at?: string | null
          reference?: string
          status?: Database["public"]["Enums"]["laundry_status"]
          updated_at?: string
          walk_in_name?: string | null
          walk_in_phone?: string | null
          weight_kg?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "laundry_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "laundry_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      laundry_price_list: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          name: string
          sort_order: number
          unit: string
          unit_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          sort_order?: number
          unit?: string
          unit_price: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          sort_order?: number
          unit?: string
          unit_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "laundry_price_list_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      login_events: {
        Row: {
          created_at: string
          device_id: string | null
          device_name: string | null
          id: string
          ip: unknown
          kind: string
          location: string | null
          method: string | null
          new_device: boolean
          platform: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_id?: string | null
          device_name?: string | null
          id?: string
          ip?: unknown
          kind?: string
          location?: string | null
          method?: string | null
          new_device?: boolean
          platform?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          device_id?: string | null
          device_name?: string | null
          id?: string
          ip?: unknown
          kind?: string
          location?: string | null
          method?: string | null
          new_device?: boolean
          platform?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "login_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      machine_logs: {
        Row: {
          action: string
          ended_at: string | null
          equipment_id: string
          id: string
          laundry_order_id: string | null
          operator_id: string | null
          started_at: string
        }
        ComputedFields: never
        Insert: {
          action: string
          ended_at?: string | null
          equipment_id: string
          id?: string
          laundry_order_id?: string | null
          operator_id?: string | null
          started_at?: string
        }
        Update: {
          action?: string
          ended_at?: string | null
          equipment_id?: string
          id?: string
          laundry_order_id?: string | null
          operator_id?: string | null
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "machine_logs_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machine_logs_laundry_order_id_fkey"
            columns: ["laundry_order_id"]
            isOneToOne: false
            referencedRelation: "laundry_order_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machine_logs_laundry_order_id_fkey"
            columns: ["laundry_order_id"]
            isOneToOne: false
            referencedRelation: "laundry_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "machine_logs_operator_id_fkey"
            columns: ["operator_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          booking_updates: boolean
          payment_updates: boolean
          promotions: boolean
          push_enabled: boolean
          quiet_end: string
          quiet_hours_enabled: boolean
          quiet_start: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          booking_updates?: boolean
          payment_updates?: boolean
          promotions?: boolean
          push_enabled?: boolean
          quiet_end?: string
          quiet_hours_enabled?: boolean
          quiet_start?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          booking_updates?: boolean
          payment_updates?: boolean
          promotions?: boolean
          push_enabled?: boolean
          quiet_end?: string
          quiet_hours_enabled?: boolean
          quiet_start?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          actor_id: string | null
          body: string
          category: string
          created_at: string
          data: NonNullable<Json>
          event_key: string | null
          id: string
          push_state: string
          read_at: string | null
          title: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          body: string
          category?: string
          created_at?: string
          data?: NonNullable<Json>
          event_key?: string | null
          id?: string
          push_state?: string
          read_at?: string | null
          title: string
          type?: string
          user_id: string
        }
        Update: {
          actor_id?: string | null
          body?: string
          category?: string
          created_at?: string
          data?: NonNullable<Json>
          event_key?: string | null
          id?: string
          push_state?: string
          read_at?: string | null
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      operations_settings: {
        Row: {
          auto_assign: boolean
          cash_reminder_hours: number
          id: boolean
          notify_failed_payment: boolean
          notify_unassigned: boolean
          support_email: string
          support_hours: string
          support_phone: string
          support_whatsapp: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          auto_assign?: boolean
          cash_reminder_hours?: number
          id?: boolean
          notify_failed_payment?: boolean
          notify_unassigned?: boolean
          support_email: string
          support_hours: string
          support_phone: string
          support_whatsapp: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          auto_assign?: boolean
          cash_reminder_hours?: number
          id?: boolean
          notify_failed_payment?: boolean
          notify_unassigned?: boolean
          support_email?: string
          support_hours?: string
          support_phone?: string
          support_whatsapp?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "operations_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      owner_access_codes: {
        Row: {
          audit_note: string | null
          code_format: string
          code_hash: string
          created_at: string
          created_by: string
          expires_at: string
          hash_algorithm: string
          owner_code_id: string
          redeemed_at: string | null
          redeemed_by_staff_id: string | null
          released_at: string | null
          released_by_staff_id: string | null
          revoked_at: string | null
          revoked_by_staff_id: string | null
          status: string
          surface: string
        }
        ComputedFields: never
        Insert: {
          audit_note?: string | null
          code_format?: string
          code_hash: string
          created_at?: string
          created_by?: string
          expires_at: string
          hash_algorithm?: string
          owner_code_id?: string
          redeemed_at?: string | null
          redeemed_by_staff_id?: string | null
          released_at?: string | null
          released_by_staff_id?: string | null
          revoked_at?: string | null
          revoked_by_staff_id?: string | null
          status?: string
          surface: string
        }
        Update: {
          audit_note?: string | null
          code_format?: string
          code_hash?: string
          created_at?: string
          created_by?: string
          expires_at?: string
          hash_algorithm?: string
          owner_code_id?: string
          redeemed_at?: string | null
          redeemed_by_staff_id?: string | null
          released_at?: string | null
          released_by_staff_id?: string | null
          revoked_at?: string | null
          revoked_by_staff_id?: string | null
          status?: string
          surface?: string
        }
        Relationships: [
          {
            foreignKeyName: "owner_access_codes_redeemed_by_staff_id_fkey"
            columns: ["redeemed_by_staff_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_access_codes_released_by_staff_id_fkey"
            columns: ["released_by_staff_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_access_codes_revoked_by_staff_id_fkey"
            columns: ["revoked_by_staff_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_gateway_ipn: {
        Row: {
          created_at: string
          environment: string
          ipn_id: string
          provider: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          environment: string
          ipn_id: string
          provider: string
          url: string
        }
        Update: {
          created_at?: string
          environment?: string
          ipn_id?: string
          provider?: string
          url?: string
        }
        Relationships: []
      }
      payment_intents: {
        Row: {
          amount: number
          booking_id: string
          checkout_url: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          expires_at: string
          failure_reason: string | null
          id: string
          idempotency_key: string | null
          kind: string
          method: string
          payment_id: string | null
          provider: string
          provider_reference: string
          settled_at: string | null
          status: Database["public"]["Enums"]["payment_status"]
        }
        ComputedFields: never
        Insert: {
          amount: number
          booking_id: string
          checkout_url?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          expires_at?: string
          failure_reason?: string | null
          id?: string
          idempotency_key?: string | null
          kind?: string
          method: string
          payment_id?: string | null
          provider: string
          provider_reference: string
          settled_at?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
        }
        Update: {
          amount?: number
          booking_id?: string
          checkout_url?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          expires_at?: string
          failure_reason?: string | null
          id?: string
          idempotency_key?: string | null
          kind?: string
          method?: string
          payment_id?: string | null
          provider?: string
          provider_reference?: string
          settled_at?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
        }
        Relationships: [
          {
            foreignKeyName: "payment_intents_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_intents_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_intents_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_intents_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          booking_id: string | null
          created_at: string
          id: string
          kind: string | null
          laundry_order_id: string | null
          method: Database["public"]["Enums"]["payment_method"]
          paid_at: string | null
          provider: string | null
          provider_reference: string | null
          recorded_by: string | null
          status: Database["public"]["Enums"]["payment_status"]
        }
        ComputedFields: never
        Insert: {
          amount: number
          booking_id?: string | null
          created_at?: string
          id?: string
          kind?: string | null
          laundry_order_id?: string | null
          method: Database["public"]["Enums"]["payment_method"]
          paid_at?: string | null
          provider?: string | null
          provider_reference?: string | null
          recorded_by?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
        }
        Update: {
          amount?: number
          booking_id?: string | null
          created_at?: string
          id?: string
          kind?: string | null
          laundry_order_id?: string | null
          method?: Database["public"]["Enums"]["payment_method"]
          paid_at?: string | null
          provider?: string | null
          provider_reference?: string | null
          recorded_by?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
        }
        Relationships: [
          {
            foreignKeyName: "payments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_laundry_order_id_fkey"
            columns: ["laundry_order_id"]
            isOneToOne: false
            referencedRelation: "laundry_order_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_laundry_order_id_fkey"
            columns: ["laundry_order_id"]
            isOneToOne: false
            referencedRelation: "laundry_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_events: {
        Row: {
          created_at: string
          event: string
          id: string
          phone_last4: string | null
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event: string
          id?: string
          phone_last4?: string | null
          profile_id: string
        }
        Update: {
          created_at?: string
          event?: string
          id?: string
          phone_last4?: string | null
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_events_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_otp_codes: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          phone: string
          profile_id: string | null
          purpose: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          phone: string
          profile_id?: string | null
          purpose?: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          phone?: string
          profile_id?: string | null
          purpose?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_otp_codes_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_visits: {
        Row: {
          booking_id: string | null
          created_at: string
          id: string
          plan_id: string
          skip_reason: string | null
          status: string
          visit_date: string
          visit_time: string
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          created_at?: string
          id?: string
          plan_id: string
          skip_reason?: string | null
          status?: string
          visit_date: string
          visit_time: string
        }
        Update: {
          booking_id?: string | null
          created_at?: string
          id?: string
          plan_id?: string
          skip_reason?: string | null
          status?: string
          visit_date?: string
          visit_time?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_visits_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_visits_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "recurring_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          auth_user_id: string | null
          created_at: string
          deactivated_at: string | null
          deactivated_by: string | null
          full_name: string
          id: string
          phone: string | null
          phone_verified_at: string | null
          referral_code: string
          role: Database["public"]["Enums"]["app_role"]
          status: Database["public"]["Enums"]["profile_status"]
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          full_name: string
          id?: string
          phone?: string | null
          phone_verified_at?: string | null
          referral_code: string
          role?: Database["public"]["Enums"]["app_role"]
          status?: Database["public"]["Enums"]["profile_status"]
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          full_name?: string
          id?: string
          phone?: string | null
          phone_verified_at?: string | null
          referral_code?: string
          role?: Database["public"]["Enums"]["app_role"]
          status?: Database["public"]["Enums"]["profile_status"]
        }
        Relationships: [
          {
            foreignKeyName: "profiles_deactivated_by_fkey"
            columns: ["deactivated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_codes: {
        Row: {
          active: boolean
          caption: string
          code: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          kind: string
          max_redemptions: number | null
          per_customer_limit: number
          scope: string
          service_category: string | null
          service_slugs: string[]
          show_on_dashboard: boolean
          sort_order: number
          starts_at: string
          title: string
          updated_at: string
          value: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          caption?: string
          code: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          kind: string
          max_redemptions?: number | null
          per_customer_limit?: number
          scope?: string
          service_category?: string | null
          service_slugs?: string[]
          show_on_dashboard?: boolean
          sort_order?: number
          starts_at?: string
          title: string
          updated_at?: string
          value: number
        }
        Update: {
          active?: boolean
          caption?: string
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          kind?: string
          max_redemptions?: number | null
          per_customer_limit?: number
          scope?: string
          service_category?: string | null
          service_slugs?: string[]
          show_on_dashboard?: boolean
          sort_order?: number
          starts_at?: string
          title?: string
          updated_at?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "promo_codes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_redemptions: {
        Row: {
          amount_discounted: number
          booking_id: string
          created_at: string
          customer_id: string
          id: string
          promo_id: string
        }
        ComputedFields: never
        Insert: {
          amount_discounted: number
          booking_id: string
          created_at?: string
          customer_id: string
          id?: string
          promo_id: string
        }
        Update: {
          amount_discounted?: number
          booking_id?: string
          created_at?: string
          customer_id?: string
          id?: string
          promo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_redemptions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_redemptions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_redemptions_promo_id_fkey"
            columns: ["promo_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      push_deliveries: {
        Row: {
          checked_at: string | null
          created_at: string
          device_token_id: string | null
          error: string | null
          id: string
          notification_id: string
          status: string
          ticket_id: string | null
        }
        ComputedFields: never
        Insert: {
          checked_at?: string | null
          created_at?: string
          device_token_id?: string | null
          error?: string | null
          id?: string
          notification_id: string
          status?: string
          ticket_id?: string | null
        }
        Update: {
          checked_at?: string | null
          created_at?: string
          device_token_id?: string | null
          error?: string | null
          id?: string
          notification_id?: string
          status?: string
          ticket_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "push_deliveries_device_token_id_fkey"
            columns: ["device_token_id"]
            isOneToOne: false
            referencedRelation: "device_tokens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_deliveries_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      push_settings: {
        Row: {
          enabled: boolean
          function_url: string
          id: boolean
          receipts_url: string
          updated_at: string
          webhook_secret: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          function_url?: string
          id?: boolean
          receipts_url?: string
          updated_at?: string
          webhook_secret?: string
        }
        Update: {
          enabled?: boolean
          function_url?: string
          id?: boolean
          receipts_url?: string
          updated_at?: string
          webhook_secret?: string
        }
        Relationships: []
      }
      quotes: {
        Row: {
          booking_id: string
          created_at: string
          description: string | null
          expires_at: string | null
          id: string
          inspection_required: boolean
          prepared_by: string | null
          quoted_amount: number | null
          quoted_at: string | null
          requested_by: string | null
          responded_at: string | null
          status: Database["public"]["Enums"]["quote_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          description?: string | null
          expires_at?: string | null
          id?: string
          inspection_required?: boolean
          prepared_by?: string | null
          quoted_amount?: number | null
          quoted_at?: string | null
          requested_by?: string | null
          responded_at?: string | null
          status?: Database["public"]["Enums"]["quote_status"]
          updated_at?: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          description?: string | null
          expires_at?: string | null
          id?: string
          inspection_required?: boolean
          prepared_by?: string | null
          quoted_amount?: number | null
          quoted_at?: string | null
          requested_by?: string | null
          responded_at?: string | null
          status?: Database["public"]["Enums"]["quote_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quotes_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_prepared_by_fkey"
            columns: ["prepared_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_card: {
        Row: {
          card: NonNullable<Json>
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          card: NonNullable<Json>
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          card?: NonNullable<Json>
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rate_card_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reactivation_requests: {
        Row: {
          decided_at: string | null
          decided_by: string | null
          id: string
          message: string | null
          profile_id: string
          requested_at: string
          status: Database["public"]["Enums"]["request_status"]
        }
        ComputedFields: never
        Insert: {
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          message?: string | null
          profile_id: string
          requested_at?: string
          status?: Database["public"]["Enums"]["request_status"]
        }
        Update: {
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          message?: string | null
          profile_id?: string
          requested_at?: string
          status?: Database["public"]["Enums"]["request_status"]
        }
        Relationships: [
          {
            foreignKeyName: "reactivation_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reactivation_requests_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      receipts: {
        Row: {
          amount: number
          booking_id: string
          created_at: string
          id: string
          issued_to: string | null
          number: string
          payment_id: string | null
          storage_path: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          booking_id: string
          created_at?: string
          id?: string
          issued_to?: string | null
          number: string
          payment_id?: string | null
          storage_path?: string | null
        }
        Update: {
          amount?: number
          booking_id?: string
          created_at?: string
          id?: string
          issued_to?: string | null
          number?: string
          payment_id?: string | null
          storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "receipts_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_issued_to_fkey"
            columns: ["issued_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      recurring_plans: {
        Row: {
          address_id: string
          created_at: string
          customer_id: string
          ended_at: string | null
          frequency: Database["public"]["Enums"]["plan_frequency"]
          id: string
          interval_days: number
          last_generated_through: string | null
          next_visit_date: string | null
          pause_reason: string | null
          preferred_duration_minutes: number
          preferred_start_time: string
          preferred_technician_id: string | null
          repeat_discount_pct: number
          service_id: string
          status: Database["public"]["Enums"]["plan_status"]
          updated_at: string
          visit_weekdays: number[]
        }
        ComputedFields: never
        Insert: {
          address_id: string
          created_at?: string
          customer_id: string
          ended_at?: string | null
          frequency: Database["public"]["Enums"]["plan_frequency"]
          id?: string
          interval_days?: number
          last_generated_through?: string | null
          next_visit_date?: string | null
          pause_reason?: string | null
          preferred_duration_minutes?: number
          preferred_start_time?: string
          preferred_technician_id?: string | null
          repeat_discount_pct?: number
          service_id: string
          status?: Database["public"]["Enums"]["plan_status"]
          updated_at?: string
          visit_weekdays?: number[]
        }
        Update: {
          address_id?: string
          created_at?: string
          customer_id?: string
          ended_at?: string | null
          frequency?: Database["public"]["Enums"]["plan_frequency"]
          id?: string
          interval_days?: number
          last_generated_through?: string | null
          next_visit_date?: string | null
          pause_reason?: string | null
          preferred_duration_minutes?: number
          preferred_start_time?: string
          preferred_technician_id?: string | null
          repeat_discount_pct?: number
          service_id?: string
          status?: Database["public"]["Enums"]["plan_status"]
          updated_at?: string
          visit_weekdays?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "recurring_plans_address_id_fkey"
            columns: ["address_id"]
            isOneToOne: false
            referencedRelation: "addresses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_plans_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_plans_preferred_technician_id_fkey"
            columns: ["preferred_technician_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_plans_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_credits: {
        Row: {
          amount: number
          created_at: string
          id: string
          kind: string
          note: string | null
          profile_id: string
          referral_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          profile_id: string
          referral_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          profile_id?: string
          referral_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_credits_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_credits_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "referrals"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          code: string
          created_at: string
          id: string
          invitee_id: string | null
          invitee_phone: string | null
          joined_at: string | null
          referrer_id: string
          reward_amount: number
          rewarded_at: string | null
          status: Database["public"]["Enums"]["referral_status"]
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          invitee_id?: string | null
          invitee_phone?: string | null
          joined_at?: string | null
          referrer_id: string
          reward_amount?: number
          rewarded_at?: string | null
          status?: Database["public"]["Enums"]["referral_status"]
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          invitee_id?: string | null
          invitee_phone?: string | null
          joined_at?: string | null
          referrer_id?: string
          reward_amount?: number
          rewarded_at?: string | null
          status?: Database["public"]["Enums"]["referral_status"]
        }
        Relationships: [
          {
            foreignKeyName: "referrals_invitee_id_fkey"
            columns: ["invitee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      refunds: {
        Row: {
          amount: number
          booking_id: string
          created_at: string
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          payment_id: string | null
          provider: string | null
          provider_reference: string | null
          reason: string | null
          refunded_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          booking_id: string
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          payment_id?: string | null
          provider?: string | null
          provider_reference?: string | null
          reason?: string | null
          refunded_at?: string | null
          status?: string
        }
        Update: {
          amount?: number
          booking_id?: string
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          payment_id?: string | null
          provider?: string | null
          provider_reference?: string | null
          reason?: string | null
          refunded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "refunds_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          booking_id: string
          comment: string | null
          created_at: string
          customer_id: string
          id: string
          photo_paths: string[]
          rating: number
          service_id: string | null
          target_type: Database["public"]["Enums"]["review_target"]
          technician_id: string | null
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          comment?: string | null
          created_at?: string
          customer_id: string
          id?: string
          photo_paths?: string[]
          rating: number
          service_id?: string | null
          target_type: Database["public"]["Enums"]["review_target"]
          technician_id?: string | null
        }
        Update: {
          booking_id?: string
          comment?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          photo_paths?: string[]
          rating?: number
          service_id?: string | null
          target_type?: Database["public"]["Enums"]["review_target"]
          technician_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reviews_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: false
            referencedRelation: "technician_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      role_capabilities: {
        Row: {
          capability: string
          role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          capability: string
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          capability?: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "role_capabilities_capability_fkey"
            columns: ["capability"]
            isOneToOne: false
            referencedRelation: "capabilities"
            referencedColumns: ["key"]
          },
        ]
      }
      sales_follow_ups: {
        Row: {
          created_at: string
          done_at: string | null
          due_at: string
          id: string
          lead_id: string
          note: string | null
          owner_id: string
          reminded_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          done_at?: string | null
          due_at: string
          id?: string
          lead_id: string
          note?: string | null
          owner_id: string
          reminded_at?: string | null
        }
        Update: {
          created_at?: string
          done_at?: string | null
          due_at?: string
          id?: string
          lead_id?: string
          note?: string | null
          owner_id?: string
          reminded_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_follow_ups_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "sales_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_follow_ups_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_leads: {
        Row: {
          created_at: string
          customer_id: string | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          phone: string | null
          source: string | null
          stage: Database["public"]["Enums"]["sales_stage"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id?: string | null
          id?: string
          name: string
          notes?: string | null
          owner_id: string
          phone?: string | null
          source?: string | null
          stage?: Database["public"]["Enums"]["sales_stage"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          id?: string
          name?: string
          notes?: string | null
          owner_id?: string
          phone?: string | null
          source?: string | null
          stage?: Database["public"]["Enums"]["sales_stage"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_leads_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_leads_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_proposals: {
        Row: {
          amount: number
          booking_id: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          description: string | null
          id: string
          lead_id: string
          owner_id: string
          status: Database["public"]["Enums"]["proposal_status"]
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          booking_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          description?: string | null
          id?: string
          lead_id: string
          owner_id: string
          status?: Database["public"]["Enums"]["proposal_status"]
          title?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          booking_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          description?: string | null
          id?: string
          lead_id?: string
          owner_id?: string
          status?: Database["public"]["Enums"]["proposal_status"]
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_proposals_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_proposals_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_proposals_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "sales_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_proposals_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_wallet_numbers: {
        Row: {
          created_at: string
          id: string
          is_default: boolean
          label: string | null
          network: Database["public"]["Enums"]["wallet_network"]
          phone: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_default?: boolean
          label?: string | null
          network: Database["public"]["Enums"]["wallet_network"]
          phone: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_default?: boolean
          label?: string | null
          network?: Database["public"]["Enums"]["wallet_network"]
          phone?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_wallet_numbers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      service_form_definitions: {
        Row: {
          category_id: string | null
          created_at: string
          created_by: string | null
          default_scores: Json | null
          id: string
          is_current: boolean
          is_default: boolean
          schema: NonNullable<Json>
          service_id: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          default_scores?: Json | null
          id?: string
          is_current?: boolean
          is_default?: boolean
          schema: NonNullable<Json>
          service_id?: string | null
          version?: number
        }
        Update: {
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          default_scores?: Json | null
          id?: string
          is_current?: boolean
          is_default?: boolean
          schema?: NonNullable<Json>
          service_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "service_form_definitions_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_form_definitions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_form_definitions_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      service_options: {
        Row: {
          active: boolean
          created_at: string
          description: string | null
          display_order: number
          duration_minutes: number
          group_name: string | null
          id: string
          is_addon: boolean
          max_quantity: number
          name: string
          price: number
          service_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          description?: string | null
          display_order?: number
          duration_minutes: number
          group_name?: string | null
          id?: string
          is_addon?: boolean
          max_quantity?: number
          name: string
          price: number
          service_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          description?: string | null
          display_order?: number
          duration_minutes?: number
          group_name?: string | null
          id?: string
          is_addon?: boolean
          max_quantity?: number
          name?: string
          price?: number
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_options_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      service_skills: {
        Row: {
          service_id: string
          skill_id: string
        }
        ComputedFields: never
        Insert: {
          service_id: string
          skill_id: string
        }
        Update: {
          service_id?: string
          skill_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_skills_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_skills_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      services: {
        Row: {
          active: boolean
          area_label: string | null
          booking_mode: string
          category_id: string
          created_at: string
          cta_caption: string | null
          cta_label: string | null
          description: string | null
          duration_label: string | null
          duration_minutes: number
          excludes: string[] | null
          express_percent: number
          faqs: Json | null
          guarantee: string | null
          hero_icon: string | null
          highlights: string[] | null
          how_it_works: Json | null
          id: string
          image_focus: string | null
          image_path: string | null
          includes: string[] | null
          items_title: string | null
          name: string
          popular_rank: number | null
          prep: string[] | null
          price: number
          pricing_type: Database["public"]["Enums"]["pricing_type"]
          slug: string | null
          tag: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          area_label?: string | null
          booking_mode?: string
          category_id: string
          created_at?: string
          cta_caption?: string | null
          cta_label?: string | null
          description?: string | null
          duration_label?: string | null
          duration_minutes?: number
          excludes?: string[] | null
          express_percent?: number
          faqs?: Json | null
          guarantee?: string | null
          hero_icon?: string | null
          highlights?: string[] | null
          how_it_works?: Json | null
          id?: string
          image_focus?: string | null
          image_path?: string | null
          includes?: string[] | null
          items_title?: string | null
          name: string
          popular_rank?: number | null
          prep?: string[] | null
          price?: number
          pricing_type?: Database["public"]["Enums"]["pricing_type"]
          slug?: string | null
          tag?: string | null
        }
        Update: {
          active?: boolean
          area_label?: string | null
          booking_mode?: string
          category_id?: string
          created_at?: string
          cta_caption?: string | null
          cta_label?: string | null
          description?: string | null
          duration_label?: string | null
          duration_minutes?: number
          excludes?: string[] | null
          express_percent?: number
          faqs?: Json | null
          guarantee?: string | null
          hero_icon?: string | null
          highlights?: string[] | null
          how_it_works?: Json | null
          id?: string
          image_focus?: string | null
          image_path?: string | null
          includes?: string[] | null
          items_title?: string | null
          name?: string
          popular_rank?: number | null
          prep?: string[] | null
          price?: number
          pricing_type?: Database["public"]["Enums"]["pricing_type"]
          slug?: string | null
          tag?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "services_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      skills: {
        Row: {
          id: string
          max_daily_hours: number
          name: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          max_daily_hours?: number
          name: string
        }
        Update: {
          id?: string
          max_daily_hours?: number
          name?: string
        }
        Relationships: []
      }
      sms_events: {
        Row: {
          created_at: string
          http_status: number | null
          id: string
          outcome: string
          phone_last4: string
          purpose: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          http_status?: number | null
          id?: string
          outcome: string
          phone_last4: string
          purpose: string
        }
        Update: {
          created_at?: string
          http_status?: number | null
          id?: string
          outcome?: string
          phone_last4?: string
          purpose?: string
        }
        Relationships: []
      }
      staff_access_codes: {
        Row: {
          code_hash: string
          code_hint: string
          consumed_at: string | null
          consumed_by: string | null
          created_at: string
          created_by: string
          expires_at: string
          id: string
          invitee_name: string | null
          invitee_phone: string | null
          kind: string
          photo_path: string | null
          revoked_at: string | null
          role: Database["public"]["Enums"]["app_role"]
          skill_ids: string[]
          target_profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          code_hint: string
          consumed_at?: string | null
          consumed_by?: string | null
          created_at?: string
          created_by: string
          expires_at: string
          id?: string
          invitee_name?: string | null
          invitee_phone?: string | null
          kind: string
          photo_path?: string | null
          revoked_at?: string | null
          role: Database["public"]["Enums"]["app_role"]
          skill_ids?: string[]
          target_profile_id?: string | null
        }
        Update: {
          code_hash?: string
          code_hint?: string
          consumed_at?: string | null
          consumed_by?: string | null
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          invitee_name?: string | null
          invitee_phone?: string | null
          kind?: string
          photo_path?: string | null
          revoked_at?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          skill_ids?: string[]
          target_profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_access_codes_consumed_by_fkey"
            columns: ["consumed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_access_codes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_access_codes_target_profile_id_fkey"
            columns: ["target_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_auth_attempts: {
        Row: {
          bucket: string
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          created_at?: string
          id?: string
        }
        Update: {
          bucket?: string
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      staff_challenges: {
        Row: {
          attempts: number
          code_id: string | null
          consumed_at: string | null
          expires_at: string
          id: string
          last_sent_at: string | null
          master: boolean
          otp_hash: string
          owner_code_id: string | null
          payload: Json | null
          phone: string
          profile_id: string | null
          purpose: string
          surface: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_id?: string | null
          consumed_at?: string | null
          expires_at: string
          id?: string
          last_sent_at?: string | null
          master?: boolean
          otp_hash: string
          owner_code_id?: string | null
          payload?: Json | null
          phone: string
          profile_id?: string | null
          purpose: string
          surface: string
        }
        Update: {
          attempts?: number
          code_id?: string | null
          consumed_at?: string | null
          expires_at?: string
          id?: string
          last_sent_at?: string | null
          master?: boolean
          otp_hash?: string
          owner_code_id?: string | null
          payload?: Json | null
          phone?: string
          profile_id?: string | null
          purpose?: string
          surface?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_challenges_code_id_fkey"
            columns: ["code_id"]
            isOneToOne: false
            referencedRelation: "staff_access_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_challenges_owner_code_id_fkey"
            columns: ["owner_code_id"]
            isOneToOne: false
            referencedRelation: "owner_access_codes"
            referencedColumns: ["owner_code_id"]
          },
          {
            foreignKeyName: "staff_challenges_owner_code_id_fkey"
            columns: ["owner_code_id"]
            isOneToOne: false
            referencedRelation: "owner_codes_overview"
            referencedColumns: ["owner_code_id"]
          },
          {
            foreignKeyName: "staff_challenges_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_credentials: {
        Row: {
          password_hash: string
          profile_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          password_hash: string
          profile_id: string
          updated_at?: string
        }
        Update: {
          password_hash?: string
          profile_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_credentials_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_invites: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          revoked: boolean
          role: Database["public"]["Enums"]["app_role"]
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          revoked?: boolean
          role: Database["public"]["Enums"]["app_role"]
          used_at?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          revoked?: boolean
          role?: Database["public"]["Enums"]["app_role"]
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_invites_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_conversations: {
        Row: {
          category: Database["public"]["Enums"]["support_category"]
          created_at: string
          customer_id: string
          id: string
          last_message_at: string
          last_read_by_customer_at: string | null
          last_read_by_staff_at: string | null
          reference: string
          status: Database["public"]["Enums"]["support_status"]
          subject: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: Database["public"]["Enums"]["support_category"]
          created_at?: string
          customer_id: string
          id?: string
          last_message_at?: string
          last_read_by_customer_at?: string | null
          last_read_by_staff_at?: string | null
          reference?: string
          status?: Database["public"]["Enums"]["support_status"]
          subject?: string | null
          updated_at?: string
        }
        Update: {
          category?: Database["public"]["Enums"]["support_category"]
          created_at?: string
          customer_id?: string
          id?: string
          last_message_at?: string
          last_read_by_customer_at?: string | null
          last_read_by_staff_at?: string | null
          reference?: string
          status?: Database["public"]["Enums"]["support_status"]
          subject?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_conversations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_messages: {
        Row: {
          body: string
          booking_id: string | null
          conversation_id: string
          created_at: string
          id: string
          laundry_order_id: string | null
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          booking_id?: string | null
          conversation_id: string
          created_at?: string
          id?: string
          laundry_order_id?: string | null
          sender_id: string
        }
        Update: {
          body?: string
          booking_id?: string | null
          conversation_id?: string
          created_at?: string
          id?: string
          laundry_order_id?: string | null
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_messages_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "support_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_messages_laundry_order_fk"
            columns: ["laundry_order_id"]
            isOneToOne: false
            referencedRelation: "laundry_order_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_messages_laundry_order_fk"
            columns: ["laundry_order_id"]
            isOneToOne: false
            referencedRelation: "laundry_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_messages: {
        Row: {
          attachment_paths: string[]
          body: string
          created_at: string
          id: string
          sender_id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          attachment_paths?: string[]
          body: string
          created_at?: string
          id?: string
          sender_id: string
          ticket_id: string
        }
        Update: {
          attachment_paths?: string[]
          body?: string
          created_at?: string
          id?: string
          sender_id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          booking_id: string | null
          category: string
          created_at: string
          customer_id: string
          id: string
          last_message_at: string
          last_read_by_staff_at: string | null
          reference: string
          status: string
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          category?: string
          created_at?: string
          customer_id: string
          id?: string
          last_message_at?: string
          last_read_by_staff_at?: string | null
          reference?: string
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          booking_id?: string | null
          category?: string
          created_at?: string
          customer_id?: string
          id?: string
          last_message_at?: string
          last_read_by_staff_at?: string | null
          reference?: string
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      technician_availability: {
        Row: {
          end_time: string
          id: string
          start_time: string
          technician_id: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          end_time: string
          id?: string
          start_time: string
          technician_id: string
          weekday: number
        }
        Update: {
          end_time?: string
          id?: string
          start_time?: string
          technician_id?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "technician_availability_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: false
            referencedRelation: "technician_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      technician_locations: {
        Row: {
          accuracy_m: number | null
          booking_id: string
          captured_at: string
          heading: number | null
          lat: number
          lng: number
          received_at: string
          route_eta_seconds: number | null
          route_polyline: string | null
          route_updated_at: string | null
          speed_mps: number | null
          technician_id: string
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          booking_id: string
          captured_at: string
          heading?: number | null
          lat: number
          lng: number
          received_at?: string
          route_eta_seconds?: number | null
          route_polyline?: string | null
          route_updated_at?: string | null
          speed_mps?: number | null
          technician_id: string
        }
        Update: {
          accuracy_m?: number | null
          booking_id?: string
          captured_at?: string
          heading?: number | null
          lat?: number
          lng?: number
          received_at?: string
          route_eta_seconds?: number | null
          route_polyline?: string | null
          route_updated_at?: string | null
          speed_mps?: number | null
          technician_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "technician_locations_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "technician_locations_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: true
            referencedRelation: "technician_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      technician_overrides: {
        Row: {
          date: string
          end_time: string | null
          id: string
          is_off: boolean
          start_time: string | null
          technician_id: string
        }
        ComputedFields: never
        Insert: {
          date: string
          end_time?: string | null
          id?: string
          is_off?: boolean
          start_time?: string | null
          technician_id: string
        }
        Update: {
          date?: string
          end_time?: string | null
          id?: string
          is_off?: boolean
          start_time?: string | null
          technician_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "technician_overrides_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: false
            referencedRelation: "technician_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      technician_profiles: {
        Row: {
          active: boolean
          commission_rate: number
          display_name: string
          photo_path: string | null
          priority_rating: number
          user_id: string
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          commission_rate?: number
          display_name: string
          photo_path?: string | null
          priority_rating?: number
          user_id: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          active?: boolean
          commission_rate?: number
          display_name?: string
          photo_path?: string | null
          priority_rating?: number
          user_id?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "technician_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      technician_skills: {
        Row: {
          skill_id: string
          technician_id: string
        }
        ComputedFields: never
        Insert: {
          skill_id: string
          technician_id: string
        }
        Update: {
          skill_id?: string
          technician_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "technician_skills_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "technician_skills_technician_id_fkey"
            columns: ["technician_id"]
            isOneToOne: false
            referencedRelation: "technician_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      web_push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          last_seen_at: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          last_seen_at?: string
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          last_seen_at?: string
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "web_push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      laundry_order_summary: {
        Row: {
          balance: number | null
          booking_id: string | null
          created_at: string | null
          created_by: string | null
          customer_id: string | null
          customer_name: string | null
          customer_phone: string | null
          delivered_at: string | null
          id: string | null
          line_count: number | null
          notes: string | null
          paid: number | null
          part_paid: boolean | null
          picked_up_at: string | null
          piece_count: number | null
          promised_at: string | null
          ready_notified_at: string | null
          reference: string | null
          status: Database["public"]["Enums"]["laundry_status"] | null
          total: number | null
          updated_at: string | null
          walk_in_name: string | null
          walk_in_phone: string | null
          weight_kg: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "laundry_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "laundry_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      owner_codes_overview: {
        Row: {
          audit_note: string | null
          code_format: string | null
          code_hash: string | null
          created_at: string | null
          created_by: string | null
          expires_at: string | null
          hash_algorithm: string | null
          owner_code_id: string | null
          redeemed_at: string | null
          redeemed_by_staff_id: string | null
          released_at: string | null
          released_by_staff_id: string | null
          revoked_at: string | null
          revoked_by_staff_id: string | null
          status: string | null
          surface: string | null
        }
        ComputedFields: never
        Insert: {
          audit_note?: string | null
          code_format?: string | null
          code_hash?: string | null
          created_at?: string | null
          created_by?: string | null
          expires_at?: string | null
          hash_algorithm?: string | null
          owner_code_id?: string | null
          redeemed_at?: string | null
          redeemed_by_staff_id?: string | null
          released_at?: string | null
          released_by_staff_id?: string | null
          revoked_at?: string | null
          revoked_by_staff_id?: string | null
          status?: string | null
          surface?: string | null
        }
        Update: {
          audit_note?: string | null
          code_format?: string | null
          code_hash?: string | null
          created_at?: string | null
          created_by?: string | null
          expires_at?: string | null
          hash_algorithm?: string | null
          owner_code_id?: string | null
          redeemed_at?: string | null
          redeemed_by_staff_id?: string | null
          released_at?: string | null
          released_by_staff_id?: string | null
          revoked_at?: string | null
          revoked_by_staff_id?: string | null
          status?: string | null
          surface?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "owner_access_codes_redeemed_by_staff_id_fkey"
            columns: ["redeemed_by_staff_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_access_codes_released_by_staff_id_fkey"
            columns: ["released_by_staff_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_access_codes_revoked_by_staff_id_fkey"
            columns: ["revoked_by_staff_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      account_deletion_blockers: { Args: { p_profile: string }; Returns: Json }
      account_deletion_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      add_job_cost: {
        Args: { p_amount: number; p_booking: string; p_description: string }
        Returns: {
          amount: number
          approved_at: string | null
          approved_by: string | null
          booking_id: string
          created_at: string
          decision_note: string | null
          description: string
          entered_by: string
          id: string
          status: Database["public"]["Enums"]["cost_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "job_costs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      approve_cash_handover: {
        Args: { p_handover: string; p_note?: string }
        Returns: {
          amount: number
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          id: string
          note: string | null
          technician_id: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_handovers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      assign_booking_team: {
        Args: {
          p_booking: string
          p_helper_technicians?: string[]
          p_lead_technician: string
        }
        Returns: {
          assigned_by: string | null
          booking_id: string
          completed_at: string | null
          created_at: string
          crew_role: Database["public"]["Enums"]["crew_role"]
          ends_at: string | null
          id: string
          started_at: string | null
          starts_at: string | null
          status: Database["public"]["Enums"]["assignment_status"]
          technician_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "job_assignments"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      assign_technician: {
        Args: {
          p_booking: string
          p_crew_role?: Database["public"]["Enums"]["crew_role"]
          p_technician: string
        }
        Returns: {
          assigned_by: string | null
          booking_id: string
          completed_at: string | null
          created_at: string
          crew_role: Database["public"]["Enums"]["crew_role"]
          ends_at: string | null
          id: string
          started_at: string | null
          starts_at: string | null
          status: Database["public"]["Enums"]["assignment_status"]
          technician_id: string
        }
        SetofOptions: {
          from: "*"
          to: "job_assignments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      audit_log_page: {
        Args: {
          p_action?: string
          p_actor?: string
          p_from?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_table?: string
          p_to?: string
        }
        Returns: {
          action: string
          actor_id: string
          actor_name: string
          actor_role: string
          created_at: string
          id: number
          new_value: Json
          old_value: Json
          record_id: string
          table_name: string
          total: number
        }[]
      }
      audit_log_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      audit_log_tables: {
        Args: Record<PropertyKey, never>
        Returns: {
          events: number
          table_name: string
        }[]
      }
      auth_role: { Args: Record<PropertyKey, never>; Returns: string }
      booking_cancel: {
        Args: { p_booking_id: string; p_reason?: string }
        Returns: {
          already_cancelled: boolean
          booking_state: string
          late_fee: number
          late_fee_due: boolean
          refund_amount: number
        }[]
      }
      booking_checklist: {
        Args: { p_booking: string }
        Returns: {
          answered_at: string | null
          customer_visible: boolean
          item_id: string
          kind: string
          label: string
          position: number
          value: string | null
        }[]
      }
      booking_id_from_path: { Args: { p_path: string }; Returns: string }
      bookings_expire_unpaid: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      can_view_booking: { Args: { p_booking: string }; Returns: boolean }
      can_view_booking_thread: { Args: { p_thread: string }; Returns: boolean }
      can_view_conversation: {
        Args: { p_conversation: string }
        Returns: boolean
      }
      can_view_inspection: { Args: { p_inspection: string }; Returns: boolean }
      can_view_ticket: { Args: { p_ticket: string }; Returns: boolean }
      cancel_booking: {
        Args: { p_booking: string; p_note?: string; p_reason: string }
        Returns: Database["public"]["Enums"]["booking_status"]
      }
      claim_verified_phone: {
        Args: { p_phone: string; p_profile: string }
        Returns: undefined
      }
      complete_job: {
        Args: { p_billed_hours?: number; p_booking: string }
        Returns: undefined
      }
      confirm_booking: {
        Args: { p_booking: string; p_note?: string }
        Returns: Database["public"]["Enums"]["booking_status"]
      }
      confirm_cash_handover: {
        Args: { p_amount: number; p_note?: string; p_technician: string }
        Returns: {
          amount: number
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          id: string
          note: string | null
          technician_id: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_handovers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      conversation_id_from_path: { Args: { p_path: string }; Returns: string }
      create_recurring_plan: {
        Args: {
          p_address: string
          p_duration_minutes?: number
          p_first_visit_date?: string
          p_frequency: Database["public"]["Enums"]["plan_frequency"]
          p_interval_days?: number
          p_preferred_technician?: string
          p_service: string
          p_start_time?: string
          p_visit_weekdays?: number[]
        }
        Returns: string
      }
      custom_access_token_hook: { Args: { event: Json }; Returns: Json }
      decide_cancellation_request: {
        Args: { p_approve: boolean; p_note?: string; p_request: string }
        Returns: Database["public"]["Enums"]["request_status"]
      }
      decide_commission_entry: {
        Args: { p_approve: boolean; p_entry: string }
        Returns: {
          amount: number
          approved_at: string | null
          approved_by: string | null
          booking_id: string | null
          computed_at: string
          id: string
          lead_id: string
          owner_id: string
          paid_at: string | null
          paid_by: string | null
          proposal_id: string | null
          status: Database["public"]["Enums"]["commission_status"]
        }
        SetofOptions: {
          from: "*"
          to: "commission_entries"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      decide_job_cost: {
        Args: { p_approve: boolean; p_cost: string; p_note?: string }
        Returns: {
          amount: number
          approved_at: string | null
          approved_by: string | null
          booking_id: string
          created_at: string
          decision_note: string | null
          description: string
          entered_by: string
          id: string
          status: Database["public"]["Enums"]["cost_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "job_costs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      decide_reactivation_request: {
        Args: { p_approve: boolean; p_request: string }
        Returns: {
          decided_at: string | null
          decided_by: string | null
          id: string
          message: string | null
          profile_id: string
          requested_at: string
          status: Database["public"]["Enums"]["request_status"]
        }
        SetofOptions: {
          from: "*"
          to: "reactivation_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      decide_sales_proposal: {
        Args: { p_approve: boolean; p_proposal: string }
        Returns: {
          amount: number
          booking_id: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          description: string | null
          id: string
          lead_id: string
          owner_id: string
          status: Database["public"]["Enums"]["proposal_status"]
          title: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "sales_proposals"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      device_session_register: {
        Args: {
          p_app_version?: string
          p_approx_location?: string
          p_device_id: string
          p_name: string
          p_os_version?: string
          p_platform: string
        }
        Returns: {
          app_version: string | null
          approx_location: string | null
          device_id: string
          id: string
          last_used_at: string
          name: string
          os_version: string | null
          platform: string
          revoked_at: string | null
          signed_in_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "device_sessions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      device_session_revoked: {
        Args: { p_device_id: string; p_user: string }
        Returns: boolean
      }
      device_session_sign_out: { Args: { p_id: string }; Returns: boolean }
      device_session_sign_out_others: {
        Args: { p_keep_device_id: string }
        Returns: number
      }
      dispatch_pending_pushes: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_sales_follow_up_reminders: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      eligible_technicians: {
        Args: { p_booking: string; p_strict?: boolean }
        Returns: {
          active: boolean
          busy_with: string
          display_name: string
          eligible: boolean
          phone: string
          qualified: boolean
          reason: string
          technician_id: string
        }[]
      }
      emit_event: {
        Args: {
          p_actor: string
          p_booking: string
          p_event_key: string
          p_payload?: Json
          p_push?: boolean
          p_title_by_audience: Json
          p_type: string
        }
        Returns: number
      }
      end_recurring_plan: { Args: { p_plan: string }; Returns: undefined }
      ensure_no_real_owner_present: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      event_recipients: {
        Args: { p_booking_id: string; p_payload?: Json; p_type: string }
        Returns: {
          audience: string
          user_id: string
        }[]
      }
      expire_stale_quotes: { Args: Record<PropertyKey, never>; Returns: number }
      finalise_customer_deletion: {
        Args: {
          p_deleted_by?: string
          p_phone_code: string
          p_profile: string
          p_reason?: string
        }
        Returns: Json
      }
      generate_plan_visits: { Args: { p_through?: string }; Returns: number }
      google_unlink_identity: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      guest_feedback_submit: {
        Args: { p_comment?: string; p_rating: number; p_token: string }
        Returns: Json
      }
      guest_link_create: {
        Args: { p_booking: string; p_created_by?: string }
        Returns: Json
      }
      guest_link_lookup: { Args: { p_token: string }; Returns: Json }
      guest_link_revoke: { Args: { p_booking: string }; Returns: undefined }
      has_capability: { Args: { p_capability: string }; Returns: boolean }
      hash_owner_code: { Args: { code: string }; Returns: string }
      inspection_detail: {
        Args: { p_inspection: string }
        Returns: {
          address_line: string
          area: string
          booking_id: string
          booking_reference: string
          booking_status: Database["public"]["Enums"]["booking_status"]
          checklist: Json
          customer_name: string
          customer_phone: string
          id: string
          measurements: Json
          notes: string
          quote_amount: number
          quote_description: string
          quote_status: Database["public"]["Enums"]["quote_status"]
          recommended_crew: number
          recommended_hours: number
          required_at: string
          required_note: string
          scheduled_at: string
          scheduled_end: string
          scheduled_start: string
          services: string
          status: Database["public"]["Enums"]["inspection_status"]
          submitted_at: string
        }[]
      }
      inspection_id_from_path: { Args: { p_path: string }; Returns: string }
      is_assigned_technician: { Args: { p_booking: string }; Returns: boolean }
      is_desk: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_laundry_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      issue_owner_code: {
        Args: { p_label: string; p_surface: string }
        Returns: {
          audit_note: string | null
          code_format: string
          code_hash: string
          created_at: string
          created_by: string
          expires_at: string
          hash_algorithm: string
          owner_code_id: string
          redeemed_at: string | null
          redeemed_by_staff_id: string | null
          released_at: string | null
          released_by_staff_id: string | null
          revoked_at: string | null
          revoked_by_staff_id: string | null
          status: string
          surface: string
        }[]
        SetofOptions: {
          from: "*"
          to: "owner_access_codes"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      job_cost_lines: {
        Args: { p_booking?: string }
        Returns: {
          amount: number
          approved_at: string
          approved_by_name: string
          booking_id: string
          created_at: string
          decision_note: string
          description: string
          entered_by_name: string
          id: string
          reference: string
          status: Database["public"]["Enums"]["cost_status"]
        }[]
      }
      job_cost_overview: {
        Args: { p_from?: string; p_to?: string }
        Returns: {
          booking_id: string
          commission: number
          commission_rate: number
          commission_ready: boolean
          costs: number
          customer_name: string
          margin: number
          pending_costs: number
          reference: string
          revenue: number
          scheduled_start: string
          status: Database["public"]["Enums"]["booking_status"]
          technicians: string
        }[]
      }
      laundry_create_order: {
        Args: {
          p_customer_id?: string
          p_lines?: Json
          p_notes?: string
          p_piece_count?: number
          p_promised_at?: string
          p_walk_in_name?: string
          p_walk_in_phone?: string
          p_weight_kg?: number
        }
        Returns: Json
      }
      laundry_mark_ready_notified: { Args: { p_order: string }; Returns: Json }
      laundry_paid: { Args: { p_order: string }; Returns: number }
      laundry_record_payment: {
        Args: {
          p_amount: number
          p_method: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_order: string
        }
        Returns: Json
      }
      laundry_replace_lines: {
        Args: { p_lines: Json; p_order: string }
        Returns: undefined
      }
      laundry_set_stage: {
        Args: {
          p_note?: string
          p_order: string
          p_status: Database["public"]["Enums"]["laundry_status"]
        }
        Returns: Json
      }
      laundry_ticket: { Args: { p_order: string }; Returns: Json }
      laundry_total: { Args: { p_order: string }; Returns: number }
      laundry_update_order: {
        Args: {
          p_customer_id?: string
          p_lines?: Json
          p_notes?: string
          p_order: string
          p_piece_count?: number
          p_promised_at?: string
          p_walk_in_name?: string
          p_walk_in_phone?: string
          p_weight_kg?: number
        }
        Returns: Json
      }
      login_event_record: {
        Args: { p_device_id?: string; p_kind: string; p_method?: string }
        Returns: undefined
      }
      move_booking_status: {
        Args: {
          p_booking: string
          p_note?: string
          p_to: Database["public"]["Enums"]["booking_status"]
        }
        Returns: undefined
      }
      my_inspections: {
        Args: Record<PropertyKey, never>
        Returns: {
          address_line: string
          area: string
          booking_id: string
          booking_reference: string
          booking_status: Database["public"]["Enums"]["booking_status"]
          checklist: Json
          customer_name: string
          customer_phone: string
          id: string
          measurements: Json
          notes: string
          quote_amount: number
          quote_description: string
          quote_status: Database["public"]["Enums"]["quote_status"]
          recommended_crew: number
          recommended_hours: number
          required_at: string
          required_note: string
          scheduled_at: string
          scheduled_end: string
          scheduled_start: string
          services: string
          status: Database["public"]["Enums"]["inspection_status"]
          submitted_at: string
        }[]
      }
      my_profile_id: { Args: Record<PropertyKey, never>; Returns: string }
      new_booking_reference: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      new_laundry_reference: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      normalise_owner_code: { Args: { code: string }; Returns: string }
      notify_admins: {
        Args: {
          p_body: string
          p_data?: Json
          p_exclude_profile_id?: string
          p_title: string
          p_type: string
        }
        Returns: undefined
      }
      owner_code_check: { Args: { p_code_hash: string }; Returns: boolean }
      owner_code_claim: {
        Args: { p_actor_id?: string; p_code_hash: string }
        Returns: boolean
      }
      owner_code_finish: {
        Args: { p_actor_id?: string; p_code_hash: string }
        Returns: boolean
      }
      owner_code_release: {
        Args: { p_actor_id?: string; p_code_hash: string }
        Returns: boolean
      }
      owns_booking: { Args: { p_booking: string }; Returns: boolean }
      pause_recurring_plan: {
        Args: { p_plan: string; p_reason?: string }
        Returns: undefined
      }
      pay_commission_entry: {
        Args: { p_entry: string }
        Returns: {
          amount: number
          approved_at: string | null
          approved_by: string | null
          booking_id: string | null
          computed_at: string
          id: string
          lead_id: string
          owner_id: string
          paid_at: string | null
          paid_by: string | null
          proposal_id: string | null
          status: Database["public"]["Enums"]["commission_status"]
        }
        SetofOptions: {
          from: "*"
          to: "commission_entries"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      payment_intent_fail: {
        Args: { p_intent_id: string; p_reason?: string }
        Returns: {
          amount: number
          booking_id: string
          checkout_url: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          expires_at: string
          failure_reason: string | null
          id: string
          idempotency_key: string | null
          kind: string
          method: string
          payment_id: string | null
          provider: string
          provider_reference: string
          settled_at: string | null
          status: Database["public"]["Enums"]["payment_status"]
        }
        SetofOptions: {
          from: "*"
          to: "payment_intents"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      payment_intent_settle: {
        Args: {
          p_amount: number
          p_intent_id: string
          p_paid_at?: string
          p_provider_reference: string
        }
        Returns: {
          already_settled: boolean
          balance: number
          paid: number
          payment_id: string
        }[]
      }
      promo_apply: {
        Args: {
          p_booking_id: string
          p_code: string
          p_customer: string
          p_service_slug: string
        }
        Returns: {
          code: string
          discount: number
          reason: string
          title: string
          valid: boolean
        }[]
      }
      push_section: {
        Args: { p_payload: Json; p_type: string }
        Returns: string
      }
      queue_expo_push: {
        Args: { p_body: string; p_data?: Json; p_title: string; p_user: string }
        Returns: undefined
      }
      record_cash_handover: {
        Args: { p_amount: number; p_note?: string }
        Returns: {
          amount: number
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          id: string
          note: string | null
          technician_id: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_handovers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_cash_payment: {
        Args: { p_amount: number; p_booking: string }
        Returns: {
          amount: number
          booking_id: string | null
          created_at: string
          id: string
          kind: string | null
          laundry_order_id: string | null
          method: Database["public"]["Enums"]["payment_method"]
          paid_at: string | null
          provider: string | null
          provider_reference: string | null
          recorded_by: string | null
          status: Database["public"]["Enums"]["payment_status"]
        }
        SetofOptions: {
          from: "*"
          to: "payments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      referral_assign_code: { Args: { p_profile_id: string }; Returns: string }
      referral_assign_code_noarg: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      referral_claim: {
        Args: { p_code: string; p_customer: string }
        Returns: {
          found: boolean
          message: string
          referral_id: string
          stage: Database["public"]["Enums"]["referral_status"]
        }[]
      }
      referral_credits_available: {
        Args: { p_profile_id: string }
        Returns: number
      }
      referral_credits_balance: {
        Args: { p_profile_id: string }
        Returns: {
          available: number
          pending: number
          total: number
        }[]
      }
      referral_credits_for: {
        Args: { p_customer: string }
        Returns: {
          amount: number
          created_at: string
          id: string
          note: string
          referral_id: string
        }[]
      }
      referral_eligibility_key: {
        Args: { p_profile_id: string }
        Returns: string
      }
      referral_redeem: {
        Args: { p_code: string; p_customer: string }
        Returns: {
          found: boolean
          message: string
          referral_id: string
          stage: Database["public"]["Enums"]["referral_status"]
        }[]
      }
      referral_settle_first: {
        Args: { p_customer: string }
        Returns: undefined
      }
      register_device_token: {
        Args: { p_platform: string; p_token: string }
        Returns: {
          created_at: string
          disabled_at: string | null
          expo_push_token: string
          id: string
          last_error: string | null
          last_seen_at: string
          platform: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "device_tokens"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      register_web_push: {
        Args: {
          p_auth: string
          p_endpoint: string
          p_p256dh: string
          p_user_agent?: string
        }
        Returns: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          last_seen_at: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "web_push_subscriptions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      request_push_receipts: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      require_laundry_operator: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      resume_recurring_plan: { Args: { p_plan: string }; Returns: undefined }
      revoke_owner_code: {
        Args: { p_actor_id?: string; p_code_hash: string; p_note: string }
        Returns: boolean
      }
      set_booking_on_the_way: {
        Args: { p_booking: string }
        Returns: undefined
      }
      set_sales_lead_stage: {
        Args: {
          p_lead: string
          p_stage: Database["public"]["Enums"]["sales_stage"]
        }
        Returns: {
          created_at: string
          customer_id: string | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          phone: string | null
          source: string | null
          stage: Database["public"]["Enums"]["sales_stage"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "sales_leads"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_staff_active: {
        Args: { p_active: boolean; p_profile: string }
        Returns: undefined
      }
      set_staff_name: {
        Args: { p_full_name: string; p_profile: string }
        Returns: string
      }
      set_technician_active: {
        Args: { p_active: boolean; p_technician: string }
        Returns: undefined
      }
      set_technician_photo: {
        Args: { p_path: string; p_technician: string }
        Returns: string
      }
      set_technician_skills: {
        Args: { p_skill_ids: string[]; p_technician: string }
        Returns: {
          skill_id: string
          skill_name: string
        }[]
      }
      skip_plan_visit: {
        Args: { p_reason?: string; p_visit: string }
        Returns: undefined
      }
      staff_find_auth_user: { Args: { p_email: string }; Returns: string }
      start_job: { Args: { p_booking: string }; Returns: undefined }
      start_support_chat: {
        Args: {
          p_category?: Database["public"]["Enums"]["support_category"]
          p_customer: string
          p_message: string
          p_subject?: string
        }
        Returns: {
          conversation_id: string
          created: boolean
          reference: string
          sent: boolean
        }[]
      }
      submit_inspection: {
        Args: {
          p_checklist?: Json
          p_inspection: string
          p_measurements?: Json
          p_notes?: string
          p_recommended_crew?: number
          p_recommended_hours?: number
        }
        Returns: Database["public"]["Enums"]["inspection_status"]
      }
      technician_label: { Args: { p_id: string }; Returns: string }
      technician_schedule_conflict: {
        Args: {
          p_end: string
          p_exclude_booking?: string
          p_start: string
          p_technician: string
        }
        Returns: {
          conflict_booking_id: string
          conflict_end: string
          conflict_reference: string
          conflict_start: string
        }[]
      }
      technician_turnaround_interval: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      unregister_device_token: { Args: { p_token: string }; Returns: undefined }
      unregister_web_push: { Args: { p_endpoint: string }; Returns: boolean }
      verify_technician: { Args: { p_technician: string }; Returns: undefined }
    }
    Enums: {
      app_role:
        | "customer"
        | "technician"
        | "laundry_operator"
        | "sales_operator"
        | "customer_relations"
        | "manager"
        | "admin"
      assignment_status:
        | "assigned"
        | "accepted"
        | "declined"
        | "in_progress"
        | "done"
        | "removed"
      booking_source: "app" | "staff" | "sales"
      booking_status:
        | "requested"
        | "awaiting_confirmation"
        | "confirmed"
        | "scheduled"
        | "on_the_way"
        | "in_progress"
        | "completed"
        | "cancelled"
      cash_dispute_status: "open" | "resolved"
      commission_status: "pending" | "approved" | "paid" | "rejected"
      cost_status: "submitted" | "approved" | "rejected"
      crew_role: "lead" | "helper"
      draft_status: "in_progress" | "abandoned" | "followed_up" | "completed"
      equipment_status:
        | "available"
        | "in_use"
        | "maintenance"
        | "out_of_service"
      inspection_media_kind: "photo" | "video"
      inspection_status:
        | "required"
        | "scheduled"
        | "in_progress"
        | "submitted"
        | "withdrawn"
      laundry_status: "received" | "washing" | "drying" | "ready" | "delivered"
      payment_method: "app" | "cash"
      payment_status: "pending" | "paid" | "failed" | "refunded"
      photo_kind: "before" | "after"
      plan_frequency:
        | "weekly"
        | "twice_weekly"
        | "thrice_weekly"
        | "monthly"
        | "custom"
      plan_status: "active" | "paused" | "ended"
      pricing_type: "fixed" | "hourly" | "quote"
      profile_status: "active" | "deactivated"
      proposal_status: "proposed" | "confirmed" | "declined" | "cancelled"
      quote_status:
        | "requested"
        | "inspection_required"
        | "inspection_scheduled"
        | "inspected"
        | "quoted"
        | "accepted"
        | "declined"
        | "expired"
      referral_status:
        | "invited"
        | "joined"
        | "completed"
        | "rewarded"
        | "expired"
      request_status: "pending" | "approved" | "declined"
      review_target: "service" | "technician"
      sales_stage: "lead" | "contacted" | "proposal" | "won" | "lost"
      support_category: "booking" | "payment" | "service" | "account" | "other"
      support_status: "open" | "waiting_on_customer" | "resolved"
      wallet_network: "MTN" | "Airtel"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: [
        "customer",
        "technician",
        "laundry_operator",
        "sales_operator",
        "customer_relations",
        "manager",
        "admin",
      ],
      assignment_status: [
        "assigned",
        "accepted",
        "declined",
        "in_progress",
        "done",
        "removed",
      ],
      booking_source: ["app", "staff", "sales"],
      booking_status: [
        "requested",
        "awaiting_confirmation",
        "confirmed",
        "scheduled",
        "on_the_way",
        "in_progress",
        "completed",
        "cancelled",
      ],
      cash_dispute_status: ["open", "resolved"],
      commission_status: ["pending", "approved", "paid", "rejected"],
      cost_status: ["submitted", "approved", "rejected"],
      crew_role: ["lead", "helper"],
      draft_status: ["in_progress", "abandoned", "followed_up", "completed"],
      equipment_status: [
        "available",
        "in_use",
        "maintenance",
        "out_of_service",
      ],
      inspection_media_kind: ["photo", "video"],
      inspection_status: [
        "required",
        "scheduled",
        "in_progress",
        "submitted",
        "withdrawn",
      ],
      laundry_status: ["received", "washing", "drying", "ready", "delivered"],
      payment_method: ["app", "cash"],
      payment_status: ["pending", "paid", "failed", "refunded"],
      photo_kind: ["before", "after"],
      plan_frequency: [
        "weekly",
        "twice_weekly",
        "thrice_weekly",
        "monthly",
        "custom",
      ],
      plan_status: ["active", "paused", "ended"],
      pricing_type: ["fixed", "hourly", "quote"],
      profile_status: ["active", "deactivated"],
      proposal_status: ["proposed", "confirmed", "declined", "cancelled"],
      quote_status: [
        "requested",
        "inspection_required",
        "inspection_scheduled",
        "inspected",
        "quoted",
        "accepted",
        "declined",
        "expired",
      ],
      referral_status: [
        "invited",
        "joined",
        "completed",
        "rewarded",
        "expired",
      ],
      request_status: ["pending", "approved", "declined"],
      review_target: ["service", "technician"],
      sales_stage: ["lead", "contacted", "proposal", "won", "lost"],
      support_category: ["booking", "payment", "service", "account", "other"],
      support_status: ["open", "waiting_on_customer", "resolved"],
      wallet_network: ["MTN", "Airtel"],
    },
  },
} as const
