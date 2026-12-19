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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      activities: {
        Row: {
          active: boolean
          activity_date: string
          age_from: number | null
          age_to: number | null
          capacity: number | null
          club_id: string | null
          coach_id: string
          created_at: string
          currency: string
          description: string | null
          end_time: string
          eur_ron_rate_micros: number | null
          hero_photo_storage_path: string | null
          id: string
          location_id: string
          name: string
          payment_recipient: string
          price: number
          rules_file_content_type: string | null
          rules_file_name: string | null
          rules_file_size_bytes: number | null
          rules_file_storage_path: string | null
          sport_id: string
          start_time: string
          updated_at: string | null
        }
        Insert: {
          active?: boolean
          activity_date: string
          age_from?: number | null
          age_to?: number | null
          capacity?: number | null
          club_id?: string | null
          coach_id: string
          created_at?: string
          currency?: string
          description?: string | null
          end_time: string
          eur_ron_rate_micros?: number | null
          hero_photo_storage_path?: string | null
          id?: string
          location_id: string
          name: string
          payment_recipient?: string
          price?: number
          rules_file_content_type?: string | null
          rules_file_name?: string | null
          rules_file_size_bytes?: number | null
          rules_file_storage_path?: string | null
          sport_id: string
          start_time: string
          updated_at?: string | null
        }
        Update: {
          active?: boolean
          activity_date?: string
          age_from?: number | null
          age_to?: number | null
          capacity?: number | null
          club_id?: string | null
          coach_id?: string
          created_at?: string
          currency?: string
          description?: string | null
          end_time?: string
          eur_ron_rate_micros?: number | null
          hero_photo_storage_path?: string | null
          id?: string
          location_id?: string
          name?: string
          payment_recipient?: string
          price?: number
          rules_file_content_type?: string | null
          rules_file_name?: string | null
          rules_file_size_bytes?: number | null
          rules_file_storage_path?: string | null
          sport_id?: string
          start_time?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activities_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_sport_id_fkey"
            columns: ["sport_id"]
            isOneToOne: false
            referencedRelation: "sports"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_attendance: {
        Row: {
          activity_id: string
          child_id: string
          id: string
          recorded_at: string
          recorded_by: string | null
          status: string
        }
        Insert: {
          activity_id: string
          child_id: string
          id?: string
          recorded_at?: string
          recorded_by?: string | null
          status: string
        }
        Update: {
          activity_id?: string
          child_id?: string
          id?: string
          recorded_at?: string
          recorded_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_attendance_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_attendance_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_attendance_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_photos: {
        Row: {
          activity_id: string
          caption: string | null
          consent_confirmed_at: string | null
          created_at: string
          display_order: number
          id: string
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          activity_id: string
          caption?: string | null
          consent_confirmed_at?: string | null
          created_at?: string
          display_order?: number
          id?: string
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          activity_id?: string
          caption?: string | null
          consent_confirmed_at?: string | null
          created_at?: string
          display_order?: number
          id?: string
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_photos_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_photos_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_attachments: {
        Row: {
          announcement_id: string | null
          club_announcement_id: string | null
          content_type: string | null
          created_at: string
          display_order: number
          expires_at: string | null
          id: string
          storage_path: string | null
          type: string
          url: string | null
        }
        Insert: {
          announcement_id?: string | null
          club_announcement_id?: string | null
          content_type?: string | null
          created_at?: string
          display_order?: number
          expires_at?: string | null
          id?: string
          storage_path?: string | null
          type: string
          url?: string | null
        }
        Update: {
          announcement_id?: string | null
          club_announcement_id?: string | null
          content_type?: string | null
          created_at?: string
          display_order?: number
          expires_at?: string | null
          id?: string
          storage_path?: string | null
          type?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "announcement_attachments_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "course_announcements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_attachments_club_announcement_id_fkey"
            columns: ["club_announcement_id"]
            isOneToOne: false
            referencedRelation: "club_announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance: {
        Row: {
          child_id: string
          id: string
          note: string | null
          occurrence_id: string
          status: string
        }
        Insert: {
          child_id: string
          id?: string
          note?: string | null
          occurrence_id: string
          status: string
        }
        Update: {
          child_id?: string
          id?: string
          note?: string | null
          occurrence_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_occurrence_id_fkey"
            columns: ["occurrence_id"]
            isOneToOne: false
            referencedRelation: "course_occurrences"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_accounting: {
        Row: {
          child_id: string
          created_at: string
          debit_enrollment_id: string | null
          debit_monthly_package_id: string | null
          id: string
          manual_override: boolean
          occurrence_id: string
          qr_processed: boolean
          updated_at: string
        }
        Insert: {
          child_id: string
          created_at?: string
          debit_enrollment_id?: string | null
          debit_monthly_package_id?: string | null
          id?: string
          manual_override?: boolean
          occurrence_id: string
          qr_processed?: boolean
          updated_at?: string
        }
        Update: {
          child_id?: string
          created_at?: string
          debit_enrollment_id?: string | null
          debit_monthly_package_id?: string | null
          id?: string
          manual_override?: boolean
          occurrence_id?: string
          qr_processed?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_accounting_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_accounting_debit_enrollment_id_fkey"
            columns: ["debit_enrollment_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_accounting_debit_monthly_package_id_fkey"
            columns: ["debit_monthly_package_id"]
            isOneToOne: false
            referencedRelation: "enrollment_monthly_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_accounting_occurrence_id_fkey"
            columns: ["occurrence_id"]
            isOneToOne: false
            referencedRelation: "course_occurrences"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_operations: {
        Row: {
          actor_id: string
          created_at: string
          id: string
          payload_hash: string
          request_id: string
          result: Json
        }
        Insert: {
          actor_id: string
          created_at?: string
          id?: string
          payload_hash: string
          request_id: string
          result: Json
        }
        Update: {
          actor_id?: string
          created_at?: string
          id?: string
          payload_hash?: string
          request_id?: string
          result?: Json
        }
        Relationships: [
          {
            foreignKeyName: "attendance_operations_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_user_id: string | null
          field_name: string | null
          id: string
          ip_address: string | null
          metadata: Json | null
          new_value: string | null
          old_value: string | null
          target_entity_id: string
          target_entity_type: string
          timestamp: string
        }
        Insert: {
          action: string
          actor_user_id?: string | null
          field_name?: string | null
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          new_value?: string | null
          old_value?: string | null
          target_entity_id: string
          target_entity_type: string
          timestamp?: string
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          field_name?: string | null
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          new_value?: string | null
          old_value?: string | null
          target_entity_id?: string
          target_entity_type?: string
          timestamp?: string
        }
        Relationships: []
      }
      camp_adult_prices: {
        Row: {
          amount: number
          camp_id: string
          components: Json
          created_at: string
        }
        Insert: {
          amount: number
          camp_id: string
          components?: Json
          created_at?: string
        }
        Update: {
          amount?: number
          camp_id?: string
          components?: Json
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_adult_prices_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: true
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_age_prices: {
        Row: {
          age_from: number
          age_to: number
          amount: number
          camp_id: string
          components: Json
          created_at: string
          display_order: number
          id: string
        }
        Insert: {
          age_from: number
          age_to: number
          amount: number
          camp_id: string
          components?: Json
          created_at?: string
          display_order?: number
          id?: string
        }
        Update: {
          age_from?: number
          age_to?: number
          amount?: number
          camp_id?: string
          components?: Json
          created_at?: string
          display_order?: number
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_age_prices_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_coaches: {
        Row: {
          camp_id: string
          coach_profile_id: string
          created_at: string
          invited_at: string
          responded_at: string | null
          status: string
        }
        Insert: {
          camp_id: string
          coach_profile_id: string
          created_at?: string
          invited_at?: string
          responded_at?: string | null
          status?: string
        }
        Update: {
          camp_id?: string
          coach_profile_id?: string
          created_at?: string
          invited_at?: string
          responded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_coaches_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camp_coaches_coach_profile_id_fkey"
            columns: ["coach_profile_id"]
            isOneToOne: false
            referencedRelation: "coach_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_participation: {
        Row: {
          arrived_at: string
          arrived_by: string | null
          camp_id: string
          created_at: string
          departed_at: string | null
          departed_by: string | null
          enrollment_id: string
          id: string
          updated_at: string
        }
        Insert: {
          arrived_at: string
          arrived_by?: string | null
          camp_id: string
          created_at?: string
          departed_at?: string | null
          departed_by?: string | null
          enrollment_id: string
          id?: string
          updated_at?: string
        }
        Update: {
          arrived_at?: string
          arrived_by?: string | null
          camp_id?: string
          created_at?: string
          departed_at?: string | null
          departed_by?: string | null
          enrollment_id?: string
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_participation_arrived_by_fkey"
            columns: ["arrived_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camp_participation_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camp_participation_departed_by_fkey"
            columns: ["departed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camp_participation_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: true
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_photos: {
        Row: {
          camp_id: string
          caption: string | null
          consent_confirmed_at: string | null
          created_at: string
          display_order: number
          id: string
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          camp_id: string
          caption?: string | null
          consent_confirmed_at?: string | null
          created_at?: string
          display_order?: number
          id?: string
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          camp_id?: string
          caption?: string | null
          consent_confirmed_at?: string | null
          created_at?: string
          display_order?: number
          id?: string
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "camp_photos_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camp_photos_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_price_items: {
        Row: {
          amount: number
          camp_id: string
          created_at: string
          description: string | null
          display_order: number
          id: string
          name: string
        }
        Insert: {
          amount: number
          camp_id: string
          created_at?: string
          description?: string | null
          display_order?: number
          id?: string
          name: string
        }
        Update: {
          amount?: number
          camp_id?: string
          created_at?: string
          description?: string | null
          display_order?: number
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_price_items_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_templates: {
        Row: {
          age_prices: Json
          allow_cash: boolean
          camp_requirements: Json
          capacity: number | null
          club_id: string | null
          coach_id: string | null
          created_at: string
          currency: string
          description: string | null
          id: string
          location_id: string | null
          location_text: string | null
          name: string
          rules: string | null
          updated_at: string
        }
        Insert: {
          age_prices: Json
          allow_cash?: boolean
          camp_requirements?: Json
          capacity?: number | null
          club_id?: string | null
          coach_id?: string | null
          created_at?: string
          currency: string
          description?: string | null
          id?: string
          location_id?: string | null
          location_text?: string | null
          name: string
          rules?: string | null
          updated_at?: string
        }
        Update: {
          age_prices?: Json
          allow_cash?: boolean
          camp_requirements?: Json
          capacity?: number | null
          club_id?: string | null
          coach_id?: string | null
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          location_id?: string | null
          location_text?: string | null
          name?: string
          rules?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_templates_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camp_templates_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camp_templates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      camps: {
        Row: {
          allow_cash: boolean
          camp_requirements: Json
          capacity: number | null
          club_id: string | null
          coach_id: string | null
          currency: string
          deposit_mode: string
          deposit_value: number
          description: string | null
          eur_ron_rate_micros: number | null
          gallery_json: string | null
          hero_photo_storage_path: string | null
          id: string
          location_id: string | null
          location_text: string | null
          period_end: string
          period_start: string
          price: number
          pricing_mode: string
          rules: string | null
          rules_file_content_type: string | null
          rules_file_name: string | null
          rules_file_size_bytes: number | null
          rules_file_storage_path: string | null
          slug: string
          title: string
        }
        Insert: {
          allow_cash?: boolean
          camp_requirements?: Json
          capacity?: number | null
          club_id?: string | null
          coach_id?: string | null
          currency?: string
          deposit_mode?: string
          deposit_value?: number
          description?: string | null
          eur_ron_rate_micros?: number | null
          gallery_json?: string | null
          hero_photo_storage_path?: string | null
          id?: string
          location_id?: string | null
          location_text?: string | null
          period_end: string
          period_start: string
          price?: number
          pricing_mode?: string
          rules?: string | null
          rules_file_content_type?: string | null
          rules_file_name?: string | null
          rules_file_size_bytes?: number | null
          rules_file_storage_path?: string | null
          slug: string
          title: string
        }
        Update: {
          allow_cash?: boolean
          camp_requirements?: Json
          capacity?: number | null
          club_id?: string | null
          coach_id?: string | null
          currency?: string
          deposit_mode?: string
          deposit_value?: number
          description?: string | null
          eur_ron_rate_micros?: number | null
          gallery_json?: string | null
          hero_photo_storage_path?: string | null
          id?: string
          location_id?: string | null
          location_text?: string | null
          period_end?: string
          period_start?: string
          price?: number
          pricing_mode?: string
          rules?: string | null
          rules_file_content_type?: string | null
          rules_file_name?: string | null
          rules_file_size_bytes?: number | null
          rules_file_storage_path?: string | null
          slug?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "camps_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camps_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camps_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_acceptances: {
        Row: {
          accepted_at: string
          client_terms_version: string | null
          enrollment_ids: string[]
          entity_id: string
          id: string
          kind: string
          payment_method: string
          rules_file_name: string | null
          rules_file_path: string | null
          rules_sha256: string | null
          rules_source: string | null
          rules_text: string | null
          rules_text_sha256: string | null
          terms_sha256: string
          terms_version: string
          user_id: string
        }
        Insert: {
          accepted_at?: string
          client_terms_version?: string | null
          enrollment_ids: string[]
          entity_id: string
          id?: string
          kind: string
          payment_method: string
          rules_file_name?: string | null
          rules_file_path?: string | null
          rules_sha256?: string | null
          rules_source?: string | null
          rules_text?: string | null
          rules_text_sha256?: string | null
          terms_sha256: string
          terms_version: string
          user_id: string
        }
        Update: {
          accepted_at?: string
          client_terms_version?: string | null
          enrollment_ids?: string[]
          entity_id?: string
          id?: string
          kind?: string
          payment_method?: string
          rules_file_name?: string | null
          rules_file_path?: string | null
          rules_sha256?: string | null
          rules_source?: string | null
          rules_text?: string | null
          rules_text_sha256?: string | null
          terms_sha256?: string
          terms_version?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_acceptances_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      child_consent_events: {
        Row: {
          action: string
          child_id: string
          created_at: string
          id: string
          kind: string
          parent_id: string
          text_version: string
        }
        Insert: {
          action: string
          child_id: string
          created_at?: string
          id?: string
          kind: string
          parent_id: string
          text_version: string
        }
        Update: {
          action?: string
          child_id?: string
          created_at?: string
          id?: string
          kind?: string
          parent_id?: string
          text_version?: string
        }
        Relationships: [
          {
            foreignKeyName: "child_consent_events_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "child_consent_events_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      child_health_pending: {
        Row: {
          allergies: string | null
          child_id: string
          created_at: string
          delete_after: string
          dietary_restrictions: string | null
          medical_notes: string | null
          parent_id: string
        }
        Insert: {
          allergies?: string | null
          child_id: string
          created_at?: string
          delete_after?: string
          dietary_restrictions?: string | null
          medical_notes?: string | null
          parent_id: string
        }
        Update: {
          allergies?: string | null
          child_id?: string
          created_at?: string
          delete_after?: string
          dietary_restrictions?: string | null
          medical_notes?: string | null
          parent_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "child_health_pending_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: true
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "child_health_pending_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      children: {
        Row: {
          allergies: string | null
          birth_date: string
          dietary_restrictions: string | null
          emergency_contact_name: string | null
          emergency_phone: string | null
          gdpr_consent_at: string | null
          health_consent_at: string | null
          health_consent_version: string | null
          id: string
          level: string | null
          medical_notes: string | null
          name: string
          parent_id: string
          photo_consent: boolean | null
          photo_storage_path: string | null
          pickup_persons: string | null
          qr_token: string
          secondary_contact_name: string | null
          secondary_phone: string | null
          swim_level: string | null
          tshirt_size: string | null
        }
        Insert: {
          allergies?: string | null
          birth_date: string
          dietary_restrictions?: string | null
          emergency_contact_name?: string | null
          emergency_phone?: string | null
          gdpr_consent_at?: string | null
          health_consent_at?: string | null
          health_consent_version?: string | null
          id?: string
          level?: string | null
          medical_notes?: string | null
          name: string
          parent_id: string
          photo_consent?: boolean | null
          photo_storage_path?: string | null
          pickup_persons?: string | null
          qr_token?: string
          secondary_contact_name?: string | null
          secondary_phone?: string | null
          swim_level?: string | null
          tshirt_size?: string | null
        }
        Update: {
          allergies?: string | null
          birth_date?: string
          dietary_restrictions?: string | null
          emergency_contact_name?: string | null
          emergency_phone?: string | null
          gdpr_consent_at?: string | null
          health_consent_at?: string | null
          health_consent_version?: string | null
          id?: string
          level?: string | null
          medical_notes?: string | null
          name?: string
          parent_id?: string
          photo_consent?: boolean | null
          photo_storage_path?: string | null
          pickup_persons?: string | null
          qr_token?: string
          secondary_contact_name?: string | null
          secondary_phone?: string | null
          swim_level?: string | null
          tshirt_size?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "children_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      club_announcements: {
        Row: {
          audience_id: string | null
          audience_kind: string
          author_user_id: string
          club_id: string
          content: string
          created_at: string
          expires_at: string | null
          id: string
          is_active: boolean
          priority: string
          publish_at: string | null
          title: string
          updated_at: string
        }
        Insert: {
          audience_id?: string | null
          audience_kind?: string
          author_user_id: string
          club_id: string
          content: string
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          priority?: string
          publish_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          audience_id?: string | null
          audience_kind?: string
          author_user_id?: string
          club_id?: string
          content?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          priority?: string
          publish_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_announcements_author_user_id_fkey"
            columns: ["author_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_announcements_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      club_coaches: {
        Row: {
          club_id: string
          coach_profile_id: string
          is_head: boolean
        }
        Insert: {
          club_id: string
          coach_profile_id: string
          is_head?: boolean
        }
        Update: {
          club_id?: string
          coach_profile_id?: string
          is_head?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "club_coaches_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_coaches_coach_profile_id_fkey"
            columns: ["coach_profile_id"]
            isOneToOne: false
            referencedRelation: "coach_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      club_invitation_codes: {
        Row: {
          club_id: string
          code: string
          created_at: string
          created_by_user_id: string
          current_uses: number
          expires_at: string | null
          id: string
          max_uses: number
          notes: string | null
        }
        Insert: {
          club_id: string
          code: string
          created_at?: string
          created_by_user_id: string
          current_uses?: number
          expires_at?: string | null
          id?: string
          max_uses?: number
          notes?: string | null
        }
        Update: {
          club_id?: string
          code?: string
          created_at?: string
          created_by_user_id?: string
          current_uses?: number
          expires_at?: string | null
          id?: string
          max_uses?: number
          notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "club_invitation_codes_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_invitation_codes_created_by_user_id_fkey"
            columns: ["created_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      club_sports: {
        Row: {
          club_id: string
          sport_id: string
        }
        Insert: {
          club_id: string
          sport_id: string
        }
        Update: {
          club_id?: string
          sport_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_sports_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_sports_sport_id_fkey"
            columns: ["sport_id"]
            isOneToOne: false
            referencedRelation: "sports"
            referencedColumns: ["id"]
          },
        ]
      }
      clubs: {
        Row: {
          address: string | null
          anaf_checked_name: string | null
          anaf_verified_at: string | null
          approved_at: string | null
          approved_by: string | null
          bank_account: string | null
          bank_name: string | null
          city: string | null
          company_address: string | null
          company_cui: string | null
          company_name: string | null
          company_reg_number: string | null
          county: string | null
          created_at: string
          description: string | null
          email: string | null
          hero_photo_storage_path: string | null
          hidden_from_public: boolean
          id: string
          lat: number | null
          lng: number | null
          logo_storage_path: string | null
          name: string
          owner_user_id: string
          phone: string | null
          public_email: string | null
          public_email_consent: boolean
          rejected_at: string | null
          rejected_by: string | null
          rejection_kind: string | null
          rejection_reason: string | null
          stripe_account_id: string | null
          stripe_charges_enabled: boolean
          stripe_onboarding_complete: boolean
          stripe_payouts_enabled: boolean
          website: string | null
        }
        Insert: {
          address?: string | null
          anaf_checked_name?: string | null
          anaf_verified_at?: string | null
          approved_at?: string | null
          approved_by?: string | null
          bank_account?: string | null
          bank_name?: string | null
          city?: string | null
          company_address?: string | null
          company_cui?: string | null
          company_name?: string | null
          company_reg_number?: string | null
          county?: string | null
          created_at?: string
          description?: string | null
          email?: string | null
          hero_photo_storage_path?: string | null
          hidden_from_public?: boolean
          id?: string
          lat?: number | null
          lng?: number | null
          logo_storage_path?: string | null
          name: string
          owner_user_id: string
          phone?: string | null
          public_email?: string | null
          public_email_consent?: boolean
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_kind?: string | null
          rejection_reason?: string | null
          stripe_account_id?: string | null
          stripe_charges_enabled?: boolean
          stripe_onboarding_complete?: boolean
          stripe_payouts_enabled?: boolean
          website?: string | null
        }
        Update: {
          address?: string | null
          anaf_checked_name?: string | null
          anaf_verified_at?: string | null
          approved_at?: string | null
          approved_by?: string | null
          bank_account?: string | null
          bank_name?: string | null
          city?: string | null
          company_address?: string | null
          company_cui?: string | null
          company_name?: string | null
          company_reg_number?: string | null
          county?: string | null
          created_at?: string
          description?: string | null
          email?: string | null
          hero_photo_storage_path?: string | null
          hidden_from_public?: boolean
          id?: string
          lat?: number | null
          lng?: number | null
          logo_storage_path?: string | null
          name?: string
          owner_user_id?: string
          phone?: string | null
          public_email?: string | null
          public_email_consent?: boolean
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_kind?: string | null
          rejection_reason?: string | null
          stripe_account_id?: string | null
          stripe_charges_enabled?: boolean
          stripe_onboarding_complete?: boolean
          stripe_payouts_enabled?: boolean
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clubs_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clubs_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clubs_rejected_by_fkey"
            columns: ["rejected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_entrance_codes: {
        Row: {
          coach_id: string
          created_at: string
          rotated_at: string
          token: string
        }
        Insert: {
          coach_id: string
          created_at?: string
          rotated_at?: string
          token: string
        }
        Update: {
          coach_id?: string
          created_at?: string
          rotated_at?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_entrance_codes_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_invitation_codes: {
        Row: {
          code: string
          created_at: string
          created_by_admin_id: string
          current_uses: number
          expires_at: string | null
          id: string
          max_uses: number
          notes: string | null
          used_at: string | null
          used_by_user_id: string | null
        }
        Insert: {
          code: string
          created_at?: string
          created_by_admin_id: string
          current_uses?: number
          expires_at?: string | null
          id?: string
          max_uses?: number
          notes?: string | null
          used_at?: string | null
          used_by_user_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by_admin_id?: string
          current_uses?: number
          expires_at?: string | null
          id?: string
          max_uses?: number
          notes?: string | null
          used_at?: string | null
          used_by_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coach_invitation_codes_created_by_admin_id_fkey"
            columns: ["created_by_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_invitation_codes_used_by_user_id_fkey"
            columns: ["used_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_live_location_sessions: {
        Row: {
          camp_id: string | null
          coach_id: string
          consented_at: string
          created_at: string
          expires_at: string
          id: string
          include_enrolled_parents: boolean
          occurrence_id: string | null
          started_at: string
          updated_at: string
        }
        Insert: {
          camp_id?: string | null
          coach_id: string
          consented_at: string
          created_at?: string
          expires_at: string
          id?: string
          include_enrolled_parents?: boolean
          occurrence_id?: string | null
          started_at: string
          updated_at?: string
        }
        Update: {
          camp_id?: string | null
          coach_id?: string
          consented_at?: string
          created_at?: string
          expires_at?: string
          id?: string
          include_enrolled_parents?: boolean
          occurrence_id?: string | null
          started_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_live_location_sessions_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_live_location_sessions_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_live_location_sessions_occurrence_id_fkey"
            columns: ["occurrence_id"]
            isOneToOne: true
            referencedRelation: "course_occurrences"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_live_location_starts: {
        Row: {
          camp_id: string | null
          coach_id: string
          created_at: string
          expires_at: string
          id: string
          occurrence_id: string | null
          session_id: string
        }
        Insert: {
          camp_id?: string | null
          coach_id: string
          created_at?: string
          expires_at: string
          id: string
          occurrence_id?: string | null
          session_id: string
        }
        Update: {
          camp_id?: string | null
          coach_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          occurrence_id?: string | null
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_live_location_starts_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_live_location_starts_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_live_location_starts_occurrence_id_fkey"
            columns: ["occurrence_id"]
            isOneToOne: false
            referencedRelation: "course_occurrences"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_live_locations: {
        Row: {
          accuracy: number
          captured_at: string
          created_at: string
          id: string
          latitude: number
          longitude: number
          session_id: string
          updated_at: string
        }
        Insert: {
          accuracy: number
          captured_at: string
          created_at?: string
          id?: string
          latitude: number
          longitude: number
          session_id: string
          updated_at?: string
        }
        Update: {
          accuracy?: number
          captured_at?: string
          created_at?: string
          id?: string
          latitude?: number
          longitude?: number
          session_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_live_locations_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: true
            referencedRelation: "coach_live_location_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_profiles: {
        Row: {
          avatar_url: string | null
          bank_account: string | null
          bank_name: string | null
          bio: string | null
          company_address: string | null
          company_cui: string | null
          company_name: string | null
          company_reg_number: string | null
          has_company: boolean
          hidden_from_public: boolean
          id: string
          photo_storage_path: string | null
          stripe_account_id: string | null
          stripe_charges_enabled: boolean
          stripe_onboarding_complete: boolean
          stripe_payouts_enabled: boolean
          user_id: string
        }
        Insert: {
          avatar_url?: string | null
          bank_account?: string | null
          bank_name?: string | null
          bio?: string | null
          company_address?: string | null
          company_cui?: string | null
          company_name?: string | null
          company_reg_number?: string | null
          has_company?: boolean
          hidden_from_public?: boolean
          id?: string
          photo_storage_path?: string | null
          stripe_account_id?: string | null
          stripe_charges_enabled?: boolean
          stripe_onboarding_complete?: boolean
          stripe_payouts_enabled?: boolean
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          bank_account?: string | null
          bank_name?: string | null
          bio?: string | null
          company_address?: string | null
          company_cui?: string | null
          company_name?: string | null
          company_reg_number?: string | null
          has_company?: boolean
          hidden_from_public?: boolean
          id?: string
          photo_storage_path?: string | null
          stripe_account_id?: string | null
          stripe_charges_enabled?: boolean
          stripe_onboarding_complete?: boolean
          stripe_payouts_enabled?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_ratings: {
        Row: {
          coach_id: string
          comment: string | null
          created_at: string
          id: string
          parent_id: string
          rating: number
          updated_at: string
        }
        Insert: {
          coach_id: string
          comment?: string | null
          created_at?: string
          id?: string
          parent_id: string
          rating: number
          updated_at?: string
        }
        Update: {
          coach_id?: string
          comment?: string | null
          created_at?: string
          id?: string
          parent_id?: string
          rating?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_ratings_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_ratings_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_sports: {
        Row: {
          coach_profile_id: string
          sport_id: string
        }
        Insert: {
          coach_profile_id: string
          sport_id: string
        }
        Update: {
          coach_profile_id?: string
          sport_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_sports_coach_profile_id_fkey"
            columns: ["coach_profile_id"]
            isOneToOne: false
            referencedRelation: "coach_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_sports_sport_id_fkey"
            columns: ["sport_id"]
            isOneToOne: false
            referencedRelation: "sports"
            referencedColumns: ["id"]
          },
        ]
      }
      competition_age_categories: {
        Row: {
          age_from: number
          age_to: number
          competition_id: string
          created_at: string
          display_order: number
          id: string
          name: string
          price_bani: number
          route_id: string
          updated_at: string
        }
        Insert: {
          age_from: number
          age_to: number
          competition_id: string
          created_at?: string
          display_order?: number
          id?: string
          name: string
          price_bani: number
          route_id: string
          updated_at?: string
        }
        Update: {
          age_from?: number
          age_to?: number
          competition_id?: string
          created_at?: string
          display_order?: number
          id?: string
          name?: string
          price_bani?: number
          route_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_age_categories_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_age_categories_route_fk"
            columns: ["competition_id", "route_id"]
            isOneToOne: false
            referencedRelation: "competition_routes"
            referencedColumns: ["competition_id", "id"]
          },
        ]
      }
      competition_coaches: {
        Row: {
          coach_profile_id: string
          competition_id: string
          id: string
          invited_at: string
          responded_at: string | null
          status: string
        }
        Insert: {
          coach_profile_id: string
          competition_id: string
          id?: string
          invited_at?: string
          responded_at?: string | null
          status?: string
        }
        Update: {
          coach_profile_id?: string
          competition_id?: string
          id?: string
          invited_at?: string
          responded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_coaches_coach_profile_id_fkey"
            columns: ["coach_profile_id"]
            isOneToOne: false
            referencedRelation: "coach_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_coaches_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
        ]
      }
      competition_podium_publications: {
        Row: {
          category_id: string
          competition_id: string
          id: string
          published_at: string
          published_by: string | null
        }
        Insert: {
          category_id: string
          competition_id: string
          id?: string
          published_at?: string
          published_by?: string | null
        }
        Update: {
          category_id?: string
          competition_id?: string
          id?: string
          published_at?: string
          published_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "competition_podium_publications_category_fk"
            columns: ["category_id", "competition_id"]
            isOneToOne: false
            referencedRelation: "competition_age_categories"
            referencedColumns: ["id", "competition_id"]
          },
          {
            foreignKeyName: "competition_podium_publications_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_podium_publications_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      competition_podium_results: {
        Row: {
          category_id: string
          competition_id: string
          created_at: string
          id: string
          place: number
          registration_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          category_id: string
          competition_id: string
          created_at?: string
          id?: string
          place: number
          registration_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          category_id?: string
          competition_id?: string
          created_at?: string
          id?: string
          place?: number
          registration_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "competition_podium_results_category_fk"
            columns: ["category_id", "competition_id"]
            isOneToOne: false
            referencedRelation: "competition_age_categories"
            referencedColumns: ["id", "competition_id"]
          },
          {
            foreignKeyName: "competition_podium_results_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_podium_results_registration_fk"
            columns: ["registration_id", "competition_id", "category_id"]
            isOneToOne: false
            referencedRelation: "competition_registrations"
            referencedColumns: ["id", "competition_id", "category_id"]
          },
          {
            foreignKeyName: "competition_podium_results_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      competition_registrations: {
        Row: {
          accepted_price_bani: number
          adult_birth_date: string | null
          adult_profile_id: string | null
          age_at_registration: number
          category_id: string
          category_name_snapshot: string
          competition_id: string
          enrollment_id: string
          gpx_storage_path_snapshot: string | null
          id: string
          registered_at: string
          route_id: string
          route_name_snapshot: string
        }
        Insert: {
          accepted_price_bani: number
          adult_birth_date?: string | null
          adult_profile_id?: string | null
          age_at_registration: number
          category_id: string
          category_name_snapshot: string
          competition_id: string
          enrollment_id: string
          gpx_storage_path_snapshot?: string | null
          id?: string
          registered_at?: string
          route_id: string
          route_name_snapshot: string
        }
        Update: {
          accepted_price_bani?: number
          adult_birth_date?: string | null
          adult_profile_id?: string | null
          age_at_registration?: number
          category_id?: string
          category_name_snapshot?: string
          competition_id?: string
          enrollment_id?: string
          gpx_storage_path_snapshot?: string | null
          id?: string
          registered_at?: string
          route_id?: string
          route_name_snapshot?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_registrations_adult_profile_id_fkey"
            columns: ["adult_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_registrations_category_fk"
            columns: ["category_id", "competition_id"]
            isOneToOne: false
            referencedRelation: "competition_age_categories"
            referencedColumns: ["id", "competition_id"]
          },
          {
            foreignKeyName: "competition_registrations_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_registrations_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: true
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_registrations_route_fk"
            columns: ["competition_id", "route_id"]
            isOneToOne: false
            referencedRelation: "competition_routes"
            referencedColumns: ["competition_id", "id"]
          },
        ]
      }
      competition_route_photos: {
        Row: {
          competition_id: string
          created_at: string
          display_order: number
          id: string
          route_id: string
          storage_path: string
        }
        Insert: {
          competition_id: string
          created_at?: string
          display_order?: number
          id?: string
          route_id: string
          storage_path: string
        }
        Update: {
          competition_id?: string
          created_at?: string
          display_order?: number
          id?: string
          route_id?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_route_photos_route_fk"
            columns: ["competition_id", "route_id"]
            isOneToOne: false
            referencedRelation: "competition_routes"
            referencedColumns: ["competition_id", "id"]
          },
        ]
      }
      competition_routes: {
        Row: {
          competition_id: string
          created_at: string
          description: string
          display_order: number
          gpx_storage_path: string | null
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          competition_id: string
          created_at?: string
          description: string
          display_order?: number
          gpx_storage_path?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          competition_id?: string
          created_at?: string
          description?: string
          display_order?: number
          gpx_storage_path?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_routes_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
        ]
      }
      competitions: {
        Row: {
          allow_cash: boolean
          club_id: string | null
          coach_id: string | null
          created_at: string
          description: string
          end_at: string | null
          hero_photo_storage_path: string | null
          id: string
          location_id: string | null
          location_text: string | null
          registration_deadline_at: string | null
          slug: string
          start_at: string | null
          title: string
          updated_at: string
        }
        Insert: {
          allow_cash?: boolean
          club_id?: string | null
          coach_id?: string | null
          created_at?: string
          description: string
          end_at?: string | null
          hero_photo_storage_path?: string | null
          id?: string
          location_id?: string | null
          location_text?: string | null
          registration_deadline_at?: string | null
          slug: string
          start_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          allow_cash?: boolean
          club_id?: string | null
          coach_id?: string | null
          created_at?: string
          description?: string
          end_at?: string | null
          hero_photo_storage_path?: string | null
          id?: string
          location_id?: string | null
          location_text?: string | null
          registration_deadline_at?: string | null
          slug?: string
          start_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "competitions_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitions_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitions_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      course_announcements: {
        Row: {
          author_user_id: string
          content: string
          course_id: string
          created_at: string
          id: string
          pinned: boolean
        }
        Insert: {
          author_user_id: string
          content: string
          course_id: string
          created_at?: string
          id?: string
          pinned?: boolean
        }
        Update: {
          author_user_id?: string
          content?: string
          course_id?: string
          created_at?: string
          id?: string
          pinned?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "course_announcements_author_user_id_fkey"
            columns: ["author_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_announcements_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_occurrences: {
        Row: {
          course_id: string
          ends_at: string
          id: string
          starts_at: string
        }
        Insert: {
          course_id: string
          ends_at: string
          id?: string
          starts_at: string
        }
        Update: {
          course_id?: string
          ends_at?: string
          id?: string
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_occurrences_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_packages: {
        Row: {
          course_id: string
          created_at: string
          id: string
          position: number
          price: number
          sessions: number
          updated_at: string
          validity: string
          validity_days: number | null
        }
        Insert: {
          course_id: string
          created_at?: string
          id?: string
          position: number
          price: number
          sessions: number
          updated_at?: string
          validity?: string
          validity_days?: number | null
        }
        Update: {
          course_id?: string
          created_at?: string
          id?: string
          position?: number
          price?: number
          sessions?: number
          updated_at?: string
          validity?: string
          validity_days?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "course_packages_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_photos: {
        Row: {
          caption: string | null
          consent_confirmed_at: string | null
          content_type: string
          course_id: string
          created_at: string
          display_order: number
          id: string
          storage_path: string
          updated_at: string
          uploaded_by: string | null
        }
        Insert: {
          caption?: string | null
          consent_confirmed_at?: string | null
          content_type: string
          course_id: string
          created_at?: string
          display_order?: number
          id?: string
          storage_path: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          caption?: string | null
          consent_confirmed_at?: string | null
          content_type?: string
          course_id?: string
          created_at?: string
          display_order?: number
          id?: string
          storage_path?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "course_photos_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_photos_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      course_ratings: {
        Row: {
          comment: string | null
          course_id: string
          created_at: string
          id: string
          parent_id: string
          rating: number
          updated_at: string
        }
        Insert: {
          comment?: string | null
          course_id: string
          created_at?: string
          id?: string
          parent_id: string
          rating: number
          updated_at?: string
        }
        Update: {
          comment?: string | null
          course_id?: string
          created_at?: string
          id?: string
          parent_id?: string
          rating?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_ratings_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_ratings_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          active: boolean
          age_from: number | null
          age_to: number | null
          capacity: number | null
          club_id: string | null
          coach_id: string
          currency: string
          description: string | null
          eur_ron_rate_micros: number | null
          hero_photo_storage_path: string | null
          id: string
          level: string | null
          location_id: string
          name: string
          package_options: string | null
          payment_recipient: string
          price: number
          price_per_session: number
          recurrence_rule: string | null
          rules_file_content_type: string | null
          rules_file_name: string | null
          rules_file_size_bytes: number | null
          rules_file_storage_path: string | null
          sport_id: string
        }
        Insert: {
          active?: boolean
          age_from?: number | null
          age_to?: number | null
          capacity?: number | null
          club_id?: string | null
          coach_id: string
          currency?: string
          description?: string | null
          eur_ron_rate_micros?: number | null
          hero_photo_storage_path?: string | null
          id?: string
          level?: string | null
          location_id: string
          name: string
          package_options?: string | null
          payment_recipient?: string
          price?: number
          price_per_session?: number
          recurrence_rule?: string | null
          rules_file_content_type?: string | null
          rules_file_name?: string | null
          rules_file_size_bytes?: number | null
          rules_file_storage_path?: string | null
          sport_id: string
        }
        Update: {
          active?: boolean
          age_from?: number | null
          age_to?: number | null
          capacity?: number | null
          club_id?: string | null
          coach_id?: string
          currency?: string
          description?: string | null
          eur_ron_rate_micros?: number | null
          hero_photo_storage_path?: string | null
          id?: string
          level?: string | null
          location_id?: string
          name?: string
          package_options?: string | null
          payment_recipient?: string
          price?: number
          price_per_session?: number
          recurrence_rule?: string | null
          rules_file_content_type?: string | null
          rules_file_name?: string | null
          rules_file_size_bytes?: number | null
          rules_file_storage_path?: string | null
          sport_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "courses_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_sport_id_fkey"
            columns: ["sport_id"]
            isOneToOne: false
            referencedRelation: "sports"
            referencedColumns: ["id"]
          },
        ]
      }
enrollment_monthly_packages: {
        Row: {
          created_at: string
          enrollment_id: string
          id: string
          package_id: string | null
          payment_id: string
          sessions: number
          sessions_used: number
          valid_from: string
          valid_until: string
          validity: string
        }
        Insert: {
          created_at?: string
          enrollment_id: string
          id?: string
          package_id?: string | null
          payment_id: string
          sessions: number
          sessions_used?: number
          valid_from: string
          valid_until: string
          validity?: string
        }
        Update: {
          created_at?: string
          enrollment_id?: string
          id?: string
          package_id?: string | null
          payment_id?: string
          sessions?: number
          sessions_used?: number
          valid_from?: string
          valid_until?: string
          validity?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollment_monthly_packages_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollment_monthly_packages_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "course_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollment_monthly_packages_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: true
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          adult_profile_id: string | null
          child_id: string | null
          created_at: string
          entity_id: string
          first_session_date: string | null
          id: string
          kind: string
          purchased_sessions: number
          remaining_sessions: number
          sessions_used: number
          status: string
        }
        Insert: {
          adult_profile_id?: string | null
          child_id?: string | null
          created_at?: string
          entity_id: string
          first_session_date?: string | null
          id?: string
          kind: string
          purchased_sessions?: number
          remaining_sessions?: number
          sessions_used?: number
          status: string
        }
        Update: {
          adult_profile_id?: string | null
          child_id?: string | null
          created_at?: string
          entity_id?: string
          first_session_date?: string | null
          id?: string
          kind?: string
          purchased_sessions?: number
          remaining_sessions?: number
          sessions_used?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_adult_profile_id_fkey"
            columns: ["adult_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback_answers: {
        Row: {
          change_text: string | null
          created_at: string
          hidden_at: string | null
          hidden_by: string | null
          id: string
          liked_text: string | null
          parent_id: string
          round_id: string
          score: number
          value_text: string | null
          would_recommend: string | null
        }
        Insert: {
          change_text?: string | null
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          liked_text?: string | null
          parent_id: string
          round_id: string
          score: number
          value_text?: string | null
          would_recommend?: string | null
        }
        Update: {
          change_text?: string | null
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          liked_text?: string | null
          parent_id?: string
          round_id?: string
          score?: number
          value_text?: string | null
          would_recommend?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feedback_answers_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_answers_round_fkey"
            columns: ["round_id", "parent_id"]
            isOneToOne: false
            referencedRelation: "feedback_rounds"
            referencedColumns: ["id", "parent_id"]
          },
        ]
      }
      feedback_rounds: {
        Row: {
          camp_id: string | null
          closes_at: string
          course_id: string | null
          created_at: string
          dismissed_at: string | null
          id: string
          offer_kind: string
          opens_at: string
          parent_id: string
          round_number: number
        }
        Insert: {
          camp_id?: string | null
          closes_at: string
          course_id?: string | null
          created_at?: string
          dismissed_at?: string | null
          id?: string
          offer_kind: string
          opens_at: string
          parent_id: string
          round_number: number
        }
        Update: {
          camp_id?: string | null
          closes_at?: string
          course_id?: string | null
          created_at?: string
          dismissed_at?: string | null
          id?: string
          offer_kind?: string
          opens_at?: string
          parent_id?: string
          round_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "feedback_rounds_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_rounds_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_rounds_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          anaf_index: string | null
          anaf_submitted_at: string | null
          coach_amount: number
          created_at: string
          error_message: string | null
          id: string
          invoice_type: string
          issuer_type: string
          payment_id: string
          platform_fee: number
          platform_fee_vat: number
          sent_at: string | null
          smartbill_id: string | null
          smartbill_number: string | null
          smartbill_series: string | null
          status: string
          subtotal: number
          total_amount: number
          vat_amount: number
        }
        Insert: {
          anaf_index?: string | null
          anaf_submitted_at?: string | null
          coach_amount?: number
          created_at?: string
          error_message?: string | null
          id?: string
          invoice_type: string
          issuer_type: string
          payment_id: string
          platform_fee?: number
          platform_fee_vat?: number
          sent_at?: string | null
          smartbill_id?: string | null
          smartbill_number?: string | null
          smartbill_series?: string | null
          status?: string
          subtotal?: number
          total_amount?: number
          vat_amount?: number
        }
        Update: {
          anaf_index?: string | null
          anaf_submitted_at?: string | null
          coach_amount?: number
          created_at?: string
          error_message?: string | null
          id?: string
          invoice_type?: string
          issuer_type?: string
          payment_id?: string
          platform_fee?: number
          platform_fee_vat?: number
          sent_at?: string | null
          smartbill_id?: string | null
          smartbill_number?: string | null
          smartbill_series?: string | null
          status?: string
          subtotal?: number
          total_amount?: number
          vat_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoices_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      location_reverse_cache: {
        Row: {
          coordinate_key: string
          created_at: string
          expires_at: string
          id: string
          result: Json
        }
        Insert: {
          coordinate_key: string
          created_at?: string
          expires_at?: string
          id?: string
          result: Json
        }
        Update: {
          coordinate_key?: string
          created_at?: string
          expires_at?: string
          id?: string
          result?: Json
        }
        Relationships: []
      }
      location_reverse_provider: {
        Row: {
          available_at: string
          created_at: string
          id: string
          lease_token: string | null
          provider: string
        }
        Insert: {
          available_at?: string
          created_at?: string
          id?: string
          lease_token?: string | null
          provider: string
        }
        Update: {
          available_at?: string
          created_at?: string
          id?: string
          lease_token?: string | null
          provider?: string
        }
        Relationships: []
      }
      locations: {
        Row: {
          address: string | null
          capacity: number | null
          city: string | null
          club_id: string | null
          country: string
          county: string | null
          created_by_user_id: string | null
          description: string | null
          fts: unknown
          id: string
          is_active: boolean
          lat: number | null
          lng: number | null
          name: string
          type: string
        }
        Insert: {
          address?: string | null
          capacity?: number | null
          city?: string | null
          club_id?: string | null
          country?: string
          county?: string | null
          created_by_user_id?: string | null
          description?: string | null
          fts?: unknown
          id?: string
          is_active?: boolean
          lat?: number | null
          lng?: number | null
          name: string
          type: string
        }
        Update: {
          address?: string | null
          capacity?: number | null
          city?: string | null
          club_id?: string | null
          country?: string
          county?: string | null
          created_by_user_id?: string | null
          description?: string | null
          fts?: unknown
          id?: string
          is_active?: boolean
          lat?: number | null
          lng?: number | null
          name?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "locations_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locations_created_by_user_id_fkey"
            columns: ["created_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mcp_action_log: {
        Row: {
          client_id: string
          created_at: string
          error_code: string | null
          id: string
          ok: boolean
          target_id: string | null
          tool: string
          user_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          error_code?: string | null
          id?: string
          ok: boolean
          target_id?: string | null
          tool: string
          user_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          error_code?: string | null
          id?: string
          ok?: boolean
          target_id?: string | null
          tool?: string
          user_id?: string
        }
        Relationships: []
      }
      monthly_payments: {
        Row: {
          amount: number
          created_at: string
          currency: string
          enrollment_id: string
          id: string
          method: string
          month_year: string
          paid_at: string | null
          status: string
          updated_at: string
        }
        Insert: {
          amount?: number
          created_at?: string
          currency?: string
          enrollment_id: string
          id?: string
          method: string
          month_year: string
          paid_at?: string | null
          status: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          enrollment_id?: string
          id?: string
          method?: string
          month_year?: string
          paid_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "monthly_payments_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
        ]
      }
      moti_budget_months: {
        Row: {
          alert_80_at: string | null
          cap_micro_usd: number
          created_at: string
          id: string
          month: string
          overrun_at: string | null
          requests: number
          updated_at: string
          used_micro_usd: number
        }
        Insert: {
          alert_80_at?: string | null
          cap_micro_usd?: number
          created_at?: string
          id?: string
          month: string
          overrun_at?: string | null
          requests?: number
          updated_at?: string
          used_micro_usd?: number
        }
        Update: {
          alert_80_at?: string | null
          cap_micro_usd?: number
          created_at?: string
          id?: string
          month?: string
          overrun_at?: string | null
          requests?: number
          updated_at?: string
          used_micro_usd?: number
        }
        Relationships: []
      }
      moti_calls: {
        Row: {
          actual_micro_usd: number | null
          created_at: string
          id: string
          month: string
          reserved_micro_usd: number
          resolved_at: string | null
          state: string
        }
        Insert: {
          actual_micro_usd?: number | null
          created_at?: string
          id?: string
          month: string
          reserved_micro_usd: number
          resolved_at?: string | null
          state?: string
        }
        Update: {
          actual_micro_usd?: number | null
          created_at?: string
          id?: string
          month?: string
          reserved_micro_usd?: number
          resolved_at?: string | null
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "moti_calls_month_fkey"
            columns: ["month"]
            isOneToOne: false
            referencedRelation: "moti_budget_months"
            referencedColumns: ["month"]
          },
        ]
      }
      moti_pilot: {
        Row: {
          active: boolean
          calls: number
          created_at: string
          id: string
          max_calls: number
          max_reserved_micro_usd: number
          reserved_micro_usd: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          calls?: number
          created_at?: string
          id?: string
          max_calls: number
          max_reserved_micro_usd: number
          reserved_micro_usd?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          calls?: number
          created_at?: string
          id?: string
          max_calls?: number
          max_reserved_micro_usd?: number
          reserved_micro_usd?: number
          updated_at?: string
        }
        Relationships: []
      }
      moti_rate_limits: {
        Row: {
          day: string
          day_count: number
          minute_count: number
          minute_start: string
          updated_at: string
          user_id: string
        }
        Insert: {
          day: string
          day_count?: number
          minute_count?: number
          minute_start: string
          updated_at?: string
          user_id: string
        }
        Update: {
          day?: string
          day_count?: number
          minute_count?: number
          minute_start?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      parent_live_location_consents: {
        Row: {
          consented_at: string | null
          created_at: string
          granted: boolean
          id: string
          parent_id: string
          session_id: string
          version: number
        }
        Insert: {
          consented_at?: string | null
          created_at?: string
          granted: boolean
          id?: string
          parent_id: string
          session_id: string
          version: number
        }
        Update: {
          consented_at?: string | null
          created_at?: string
          granted?: boolean
          id?: string
          parent_id?: string
          session_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "parent_live_location_consents_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parent_live_location_consents_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "coach_live_location_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_intent_requests: {
        Row: {
          created_at: string
          id: string
          params: Json
        }
        Insert: {
          created_at?: string
          id: string
          params: Json
        }
        Update: {
          created_at?: string
          id?: string
          params?: Json
        }
        Relationships: [
          {
            foreignKeyName: "payment_intent_requests_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_refunds: {
        Row: {
          admin_name: string | null
          admin_user_id: string | null
          amount: number
          cancel_enrollment: boolean
          confirmed_at: string | null
          confirmed_by: string | null
          confirmed_role: string | null
          created_at: string
          currency: string
          description_snapshot: string | null
          failure_reason: string | null
          id: string
          method: string
          origin: string
          payer_snapshot: string | null
          payment_id: string | null
          reason: string
          reverse_transfer: boolean
          status: string
          stripe_refund_id: string | null
          subscription_invoice_id: string | null
          updated_at: string
        }
        Insert: {
          admin_name?: string | null
          admin_user_id?: string | null
          amount: number
          cancel_enrollment?: boolean
          confirmed_at?: string | null
          confirmed_by?: string | null
          confirmed_role?: string | null
          created_at?: string
          currency?: string
          description_snapshot?: string | null
          failure_reason?: string | null
          id?: string
          method: string
          origin: string
          payer_snapshot?: string | null
          payment_id?: string | null
          reason: string
          reverse_transfer?: boolean
          status: string
          stripe_refund_id?: string | null
          subscription_invoice_id?: string | null
          updated_at?: string
        }
        Update: {
          admin_name?: string | null
          admin_user_id?: string | null
          amount?: number
          cancel_enrollment?: boolean
          confirmed_at?: string | null
          confirmed_by?: string | null
          confirmed_role?: string | null
          created_at?: string
          currency?: string
          description_snapshot?: string | null
          failure_reason?: string | null
          id?: string
          method?: string
          origin?: string
          payer_snapshot?: string | null
          payment_id?: string | null
          reason?: string
          reverse_transfer?: boolean
          status?: string
          stripe_refund_id?: string | null
          subscription_invoice_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_refunds_admin_user_id_fkey"
            columns: ["admin_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_refunds_subscription_invoice_id_fkey"
            columns: ["subscription_invoice_id"]
            isOneToOne: false
            referencedRelation: "subscription_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          amount_refunded: number
          billing_address_line1: string | null
          billing_city: string | null
          billing_country: string | null
          billing_email: string | null
          billing_name: string | null
          billing_postal_code: string | null
          card_brand: string | null
          card_last4: string | null
          client_secret: string | null
          coach_payout_amount: number | null
          created_at: string
          currency: string
          deposit_amount: number
          deposit_paid_at: string | null
          enrollment_id: string
          gateway_txn_id: string | null
          id: string
          invoice_id: string | null
          invoice_url: string | null
          method: string
          paid_at: string | null
          platform_fee_amount: number | null
          pricing_snapshot: Json | null
          refund_required_at: string | null
          release_requested_at: string | null
          status: string
          stripe_destination_account: string | null
          stripe_fee_amount: number | null
          stripe_transfer_id: string | null
          updated_at: string
        }
        Insert: {
          amount?: number
          amount_refunded?: number
          billing_address_line1?: string | null
          billing_city?: string | null
          billing_country?: string | null
          billing_email?: string | null
          billing_name?: string | null
          billing_postal_code?: string | null
          card_brand?: string | null
          card_last4?: string | null
          client_secret?: string | null
          coach_payout_amount?: number | null
          created_at?: string
          currency?: string
          deposit_amount?: number
          deposit_paid_at?: string | null
          enrollment_id: string
          gateway_txn_id?: string | null
          id?: string
          invoice_id?: string | null
          invoice_url?: string | null
          method: string
          paid_at?: string | null
          platform_fee_amount?: number | null
          pricing_snapshot?: Json | null
          refund_required_at?: string | null
          release_requested_at?: string | null
          status: string
          stripe_destination_account?: string | null
          stripe_fee_amount?: number | null
          stripe_transfer_id?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          amount_refunded?: number
          billing_address_line1?: string | null
          billing_city?: string | null
          billing_country?: string | null
          billing_email?: string | null
          billing_name?: string | null
          billing_postal_code?: string | null
          card_brand?: string | null
          card_last4?: string | null
          client_secret?: string | null
          coach_payout_amount?: number | null
          created_at?: string
          currency?: string
          deposit_amount?: number
          deposit_paid_at?: string | null
          enrollment_id?: string
          gateway_txn_id?: string | null
          id?: string
          invoice_id?: string | null
          invoice_url?: string | null
          method?: string
          paid_at?: string | null
          platform_fee_amount?: number | null
          pricing_snapshot?: Json | null
          refund_required_at?: string | null
          release_requested_at?: string | null
          status?: string
          stripe_destination_account?: string | null
          stripe_fee_amount?: number | null
          stripe_transfer_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
        ]
      }
      photo_upload_links: {
        Row: {
          client_id: string | null
          content_type: string | null
          created_at: string
          expires_at: string
          id: string
          kind: string
          place: string
          storage_path: string | null
          target_id: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          client_id?: string | null
          content_type?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          place: string
          storage_path?: string | null
          target_id: string
          used_at?: string | null
          user_id?: string
        }
        Update: {
          client_id?: string | null
          content_type?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          place?: string
          storage_path?: string | null
          target_id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "photo_upload_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          deleted_at: string | null
          email: string
          enabled: boolean
          id: string
          is_test_account: boolean
          name: string
          oauth_provider: string | null
          oauth_provider_id: string | null
          phone: string | null
          role: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          deleted_at?: string | null
          email: string
          enabled?: boolean
          id: string
          is_test_account?: boolean
          name: string
          oauth_provider?: string | null
          oauth_provider_id?: string | null
          phone?: string | null
          role: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          deleted_at?: string | null
          email?: string
          enabled?: boolean
          id?: string
          is_test_account?: boolean
          name?: string
          oauth_provider?: string | null
          oauth_provider_id?: string | null
          phone?: string | null
          role?: string
        }
        Relationships: []
      }
      push_devices: {
        Row: {
          consent_role: string | null
          consent_version: string | null
          created_at: string
          id: string
          installation_id: string
          platform: string
          revoked_at: string | null
          session_id: string
          token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          consent_role?: string | null
          consent_version?: string | null
          created_at?: string
          id: string
          installation_id: string
          platform?: string
          revoked_at?: string | null
          session_id: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          consent_role?: string | null
          consent_version?: string | null
          created_at?: string
          id?: string
          installation_id?: string
          platform?: string
          revoked_at?: string | null
          session_id?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_devices_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_preferences: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sports: {
        Row: {
          code: string
          default_photo_storage_path: string | null
          id: string
          name: string
        }
        Insert: {
          code: string
          default_photo_storage_path?: string | null
          id?: string
          name: string
        }
        Update: {
          code?: string
          default_photo_storage_path?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      subscription_adjustments: {
        Row: {
          admin_user_id: string | null
          created_at: string
          days: number
          id: string
          reason: string
          subscription_id: string
        }
        Insert: {
          admin_user_id?: string | null
          created_at?: string
          days: number
          id?: string
          reason: string
          subscription_id: string
        }
        Update: {
          admin_user_id?: string | null
          created_at?: string
          days?: number
          id?: string
          reason?: string
          subscription_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_adjustments_admin_user_id_fkey"
            columns: ["admin_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_adjustments_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_events: {
        Row: {
          error: string | null
          id: string
          processed_at: string | null
          received_at: string
          stripe_event_id: string
          type: string
        }
        Insert: {
          error?: string | null
          id?: string
          processed_at?: string | null
          received_at?: string
          stripe_event_id: string
          type: string
        }
        Update: {
          error?: string | null
          id?: string
          processed_at?: string | null
          received_at?: string
          stripe_event_id?: string
          type?: string
        }
        Relationships: []
      }
      subscription_invoices: {
        Row: {
          amount: number
          amount_refunded: number
          billing_email: string | null
          billing_name: string | null
          card_brand: string | null
          card_last4: string | null
          created_at: string
          currency: string
          first_failed_at: string | null
          hosted_invoice_url: string | null
          id: string
          paid_at: string | null
          period_end: string | null
          period_start: string | null
          plan_code: string | null
          status: string
          stripe_charge_id: string | null
          stripe_invoice_id: string
          stripe_payment_intent_id: string | null
          subscriber_name: string | null
          subscriber_type: string
          subscription_id: string | null
          updated_at: string
        }
        Insert: {
          amount: number
          amount_refunded?: number
          billing_email?: string | null
          billing_name?: string | null
          card_brand?: string | null
          card_last4?: string | null
          created_at?: string
          currency?: string
          first_failed_at?: string | null
          hosted_invoice_url?: string | null
          id?: string
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          plan_code?: string | null
          status: string
          stripe_charge_id?: string | null
          stripe_invoice_id: string
          stripe_payment_intent_id?: string | null
          subscriber_name?: string | null
          subscriber_type: string
          subscription_id?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          amount_refunded?: number
          billing_email?: string | null
          billing_name?: string | null
          card_brand?: string | null
          card_last4?: string | null
          created_at?: string
          currency?: string
          first_failed_at?: string | null
          hosted_invoice_url?: string | null
          id?: string
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          plan_code?: string | null
          status?: string
          stripe_charge_id?: string | null
          stripe_invoice_id?: string
          stripe_payment_intent_id?: string | null
          subscriber_name?: string | null
          subscriber_type?: string
          subscription_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_invoices_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_plans: {
        Row: {
          active: boolean
          coach_limit: number | null
          code: string
          created_at: string
          id: string
          name: string
          price_bani: number
          stripe_price_id: string | null
          subscriber_type: string
        }
        Insert: {
          active?: boolean
          coach_limit?: number | null
          code: string
          created_at?: string
          id?: string
          name: string
          price_bani: number
          stripe_price_id?: string | null
          subscriber_type: string
        }
        Update: {
          active?: boolean
          coach_limit?: number | null
          code?: string
          created_at?: string
          id?: string
          name?: string
          price_bani?: number
          stripe_price_id?: string | null
          subscriber_type?: string
        }
        Relationships: []
      }
      subscription_settings: {
        Row: {
          created_at: string
          id: string
          launch_at: string | null
          launch_trial_days: number
          signup_trial_days: number
          singleton: boolean
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          launch_at?: string | null
          launch_trial_days?: number
          signup_trial_days?: number
          singleton?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          launch_at?: string | null
          launch_trial_days?: number
          signup_trial_days?: number
          singleton?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          cancellation_recorded_at: string | null
          checkout_expires_at: string | null
          checkout_plan_code: string | null
          club_id: string | null
          coach_user_id: string | null
          created_at: string
          current_period_end: string | null
          id: string
          past_due_since: string | null
          plan_code: string | null
          scheduled_plan_code: string | null
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscriber_type: string
          terms_accepted_at: string | null
          terms_version: string | null
          trial_end: string | null
          updated_at: string
        }
        Insert: {
          cancel_at_period_end?: boolean
          cancellation_recorded_at?: string | null
          checkout_expires_at?: string | null
          checkout_plan_code?: string | null
          club_id?: string | null
          coach_user_id?: string | null
          created_at?: string
          current_period_end?: string | null
          id?: string
          past_due_since?: string | null
          plan_code?: string | null
          scheduled_plan_code?: string | null
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscriber_type: string
          terms_accepted_at?: string | null
          terms_version?: string | null
          trial_end?: string | null
          updated_at?: string
        }
        Update: {
          cancel_at_period_end?: boolean
          cancellation_recorded_at?: string | null
          checkout_expires_at?: string | null
          checkout_plan_code?: string | null
          club_id?: string | null
          coach_user_id?: string | null
          created_at?: string
          current_period_end?: string | null
          id?: string
          past_due_since?: string | null
          plan_code?: string | null
          scheduled_plan_code?: string | null
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscriber_type?: string
          terms_accepted_at?: string | null
          terms_version?: string | null
          trial_end?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_checkout_plan_fk"
            columns: ["checkout_plan_code", "subscriber_type"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["code", "subscriber_type"]
          },
          {
            foreignKeyName: "subscriptions_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: true
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_coach_user_id_fkey"
            columns: ["coach_user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_plan_fk"
            columns: ["plan_code", "subscriber_type"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["code", "subscriber_type"]
          },
          {
            foreignKeyName: "subscriptions_scheduled_plan_fk"
            columns: ["scheduled_plan_code", "subscriber_type"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["code", "subscriber_type"]
          },
        ]
      }
      tt_demo_source_receipts: {
        Row: {
          adapter: string
          created_at: string
          fingerprint: string
          identity: Json
          owner_id: string
          ownership: string
          presentation_id: string
          request_hash: string
          resource_key: string
          resource_table: string
          run_id: string
          state: string
          updated_at: string
        }
        Insert: {
          adapter: string
          created_at?: string
          fingerprint: string
          identity: Json
          owner_id: string
          ownership: string
          presentation_id: string
          request_hash: string
          resource_key: string
          resource_table: string
          run_id: string
          state: string
          updated_at?: string
        }
        Update: {
          adapter?: string
          created_at?: string
          fingerprint?: string
          identity?: Json
          owner_id?: string
          ownership?: string
          presentation_id?: string
          request_hash?: string
          resource_key?: string
          resource_table?: string
          run_id?: string
          state?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_announcement_views: {
        Row: {
          last_seen_at: string
          user_id: string
        }
        Insert: {
          last_seen_at?: string
          user_id: string
        }
        Update: {
          last_seen_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_announcement_views_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_recent_locations: {
        Row: {
          id: string
          last_used_at: string
          location_id: string
          use_count: number
          user_id: string
        }
        Insert: {
          id?: string
          last_used_at?: string
          location_id: string
          use_count?: number
          user_id: string
        }
        Update: {
          id?: string
          last_used_at?: string
          location_id?: string
          use_count?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_recent_locations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_recent_locations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      list_notifications: {
        Args: { p_offset?: number; p_limit?: number }
        Returns: {
          id: string
          kind: string
          path: string
          created_at: string
          read_at: string | null
        }[]
      }
      notification_unread_count: { Args: never; Returns: number }
      mark_notifications_read: {
        Args: { p_id: string | null; p_all?: boolean }
        Returns: undefined
      }
      activity_attendance_roster: {
        Args: { p_activity_id: string }
        Returns: {
          child_birth_date: string
          child_id: string
          child_name: string
          status: string
        }[]
      }
      activity_spots_remaining: {
        Args: { p_activity_id: string }
        Returns: number
      }
      add_gallery_photo: {
        Args: {
          p_caption?: string
          p_consent?: boolean
          p_kind: string
          p_offer_id: string
          p_storage_path: string
        }
        Returns: Json
      }
      admin_audit_log: {
        Args: {
          p_before?: string
          p_before_id?: string
          p_entity_type?: string
          p_limit?: number
        }
        Returns: {
          action: string
          actor_name: string
          actor_user_id: string
          columns: string[]
          created_at: string
          details: Json
          entity_id: string
          entity_type: string
          id: string
          source: string
        }[]
      }
      admin_club_invitations: {
        Args: { p_include_inactive?: boolean }
        Returns: {
          club_id: string
          club_name: string
          code: string
          created_at: string
          created_by_name: string
          current_uses: number
          expires_at: string
          id: string
          max_uses: number
          revoked_at: string
          status: string
        }[]
      }
      admin_clubs: {
        Args: never
        Returns: {
          approved_at: string
          city: string
          company_address: string
          company_cui: string
          company_name: string
          company_reg_number: string
          email: string
          id: string
          name: string
          owner_email: string
          owner_name: string
          owner_role: string
          owner_user_id: string
          phone: string
          previous_rejected_at: string
          previous_rejected_by_name: string
          previous_rejection_kind: string
          previous_rejection_reason: string
          rejected_at: string
          rejected_by_name: string
          rejection_kind: string
          rejection_reason: string
          resubmit_count: number
          resubmitted_at: string
        }[]
      }
      admin_delete_feedback_answer: {
        Args: { p_answer_id: string }
        Returns: undefined
      }
      admin_feedback_answers: {
        Args: {
          p_before?: string
          p_before_id?: string
          p_hidden_only?: boolean
          p_limit?: number
          p_max_score?: number
          p_offer_kind?: string
          p_query?: string
        }
        Returns: {
          answer_id: string
          change_text: string
          club_id: string
          club_name: string
          created_at: string
          hidden_at: string
          hidden_by_name: string
          liked_text: string
          offer_id: string
          offer_kind: string
          offer_title: string
          parent_id: string
          parent_name: string
          round_id: string
          round_number: number
          score: number
          value_text: string
          would_recommend: string
        }[]
      }
      admin_revoke_club_invitation: { Args: { p_id: string }; Returns: boolean }
      admin_stats: {
        Args: never
        Returns: {
          active_invite_codes: number
          camps: number
          clubs: number
          coaches: number
          competitions: number
          courses: number
          new_users_7d: number
          users: number
        }[]
      }
      admin_user_detail: {
        Args: { p_user_id: string }
        Returns: {
          email: string
          enabled: boolean
          id: string
          name: string
          phone: string
          role: string
        }[]
      }
      admin_users: {
        Args: never
        Returns: {
          created_at: string
          email: string
          enabled: boolean
          id: string
          name: string
          role: string
        }[]
      }
      apply_enrollment_payment_result: {
        Args: {
          p_amount: number
          p_currency: string
          p_gateway_id: string
          p_method: string
          p_payment_id: string
          p_result: string
        }
        Returns: Json
      }
      approve_club: { Args: { p_club_id: string }; Returns: undefined }
      audience_club_id: {
        Args: { p_id: string; p_kind: string }
        Returns: string
      }
      bucharest_date: { Args: { p_at: string }; Returns: string }
      camp_enrolled_child_ids: { Args: never; Returns: string[] }
      can_manage_photo_place: {
        Args: { p_place: string; p_target_id: string }
        Returns: boolean
      }
      camp_rules_file_content_type_permis: {
        Args: { p_type: string }
        Returns: boolean
      }
      camp_spots_remaining: { Args: { p_camp_id: string }; Returns: number }
      can_edit_competition_podium: {
        Args: { p_competition_id: string }
        Returns: boolean
      }
      can_upload_competition_photo: {
        Args: { p_path: string }
        Returns: boolean
      }
      can_upload_competition_route: {
        Args: { p_path: string }
        Returns: boolean
      }
      can_view_competition_registrations: {
        Args: { p_competition_id: string }
        Returns: boolean
      }
      cancel_unaccepted_enrollment_draft: {
        Args: { p_enrollment_id: string; p_parent_id: string }
        Returns: Json
      }
      cheama_purge_expired_media: { Args: never; Returns: undefined }
      claim_location_reverse: { Args: { p_key: string }; Returns: Json }
      claim_push_deliveries: { Args: { p_limit?: number }; Returns: Json }
      club_coach_capacity: {
        Args: { p_club_id: string; p_plan_code?: string }
        Returns: Json
      }
      cancel_camp_enrollment: {
        Args: { p_enrollment_id: string; p_reason?: string; p_withdrawn_by?: string }
        Returns: Json
      }
      confirm_camp_refund: { Args: { p_refund_id: string }; Returns: boolean }
      retain_camp_deposit: {
        Args: { p_amount: number; p_enrollment_id: string; p_reason: string }
        Returns: boolean
      }
      get_camp_cancellations: {
        Args: never
        Returns: {
          camp_id: string
          camp_title: string
          cancelled_at: string
          cancelled_by: string
          collected_amount: number
          currency: string
          deposit_terms: Json
          enrollment_id: string
          history: Json
          organizer_cancelled_at: string
          owed_amount: number
          owed_refund_id: string
          participant_name: string
          payment_id: string
          reason: string
          retained_amount: number
          retained_reason: string
          returned_amount: number
          undecided_amount: number
        }[]
      }
      club_activity_enrollment_counts: {
        Args: { p_club_id: string }
        Returns: {
          active_count: number
          activity_id: string
          pending_count: number
        }[]
      }
      club_coach_contacts: {
        Args: { p_club_id: string }
        Returns: {
          coach_profile_id: string
          email: string
          name: string
          photo_storage_path: string
        }[]
      }
      club_enrolled_child_ids: { Args: never; Returns: string[] }
      club_listed: { Args: { p_club_id: string }; Returns: boolean }
      coach_enrolled_child_ids: { Args: never; Returns: string[] }
      coach_has_access: { Args: { p_coach_user_id: string }; Returns: boolean }
      coach_listed: { Args: { p_coach_user_id: string }; Returns: boolean }
      coach_live_location_transaction: {
        Args: { p_actor_id: string; p_payload: Json }
        Returns: Json
      }
      competition_price_version:
        | {
            Args: {
              p_adult_birth_date: string
              p_adult_profile_id: string
              p_category_id: string
              p_competition_id: string
              p_gpx_storage_path: string
              p_price_bani: number
              p_route_id: string
            }
            Returns: string
          }
        | {
            Args: {
              p_category_id: string
              p_child_id: string
              p_competition_id: string
              p_gpx_storage_path: string
              p_price_bani: number
              p_route_id: string
            }
            Returns: string
          }
      componentele_categoriei_valide: {
        Args: { p_components: Json }
        Returns: boolean
      }
      confirm_camp_installment: {
        Args: { p_part: string; p_payment_id: string }
        Returns: undefined
      }
      course_availability: {
        Args: never
        Returns: {
          course_id: string
          is_full: boolean
        }[]
      }
      course_quote_matches_offer: {
        Args: { p_course_id: string; p_snapshot: Json }
        Returns: boolean
      }
      course_session_credit: {
        Args: { p_enrollment_id: string; p_monthly_package_id: string }
        Returns: undefined
      }
      course_session_debit: {
        Args: { p_enrollment_id: string; p_session_date: string }
        Returns: string
      }
      course_session_shortage: {
        Args: { p_enrollment_id: string; p_session_date: string }
        Returns: string
      }
      course_sessions_available: {
        Args: { p_enrollment_id: string; p_session_date: string }
        Returns: number
      }
      course_spots_remaining: { Args: { p_course_id: string }; Returns: number }
      create_own_club: {
        Args: {
          p_anaf_checked_name: string
          p_city: string
          p_company_address: string
          p_company_cui: string
          p_company_name: string
          p_company_reg_number: string
          p_email: string
          p_name: string
          p_phone: string
          p_sport_ids?: string[]
          p_user_id: string
        }
        Returns: Json
      }
      custom_access_token_hook: { Args: { event: Json }; Returns: Json }
      delete_my_account: { Args: never; Returns: Json }
      delete_unused_location: { Args: { p_location_id: string }; Returns: string }
      dismiss_feedback_round: {
        Args: { p_round_id: string }
        Returns: undefined
      }
      enrollment_camp_adult_offer: {
        Args: { p_camp_id: string }
        Returns: Json
      }
      enrollment_camp_offer: {
        Args: { p_camp_id: string; p_child_id: string }
        Returns: Json
      }
      enrollment_offer_has_access: {
        Args: { p_entity_id: string; p_kind: string }
        Returns: boolean
      }
      entrance_checkin: {
        Args: {
          p_child_id: string
          p_occurrence_id: string
          p_request_id: string
          p_token: string
        }
        Returns: Json
      }
      entrance_checkin_options: { Args: { p_token: string }; Returns: Json }
      entrance_code_owner: { Args: { p_coach_id: string }; Returns: string }
      finish_location_reverse: {
        Args: { p_key: string; p_result: Json; p_token: string }
        Returns: undefined
      }
      finish_push_delivery: {
        Args: {
          p_code?: string
          p_delivery_id: string
          p_lease_id: string
          p_outcome: string
          p_retry_after?: number
        }
        Returns: undefined
      }
      finish_payment_release: { Args: { p_gateway_id: string }; Returns: number }
      freeze_payment_intent_request: {
        Args: { p_params: Json; p_payment_id: string }
        Returns: Json
      }
      get_admin_payments: {
        Args: { p_from: string; p_to: string }
        Returns: {
          amount: number
          amount_refunded: number
          balance_amount: number
          card_brand: string
          card_last4: string
          collected_amount: number
          created_at: string
          currency: string
          deposit_amount: number
          deposit_paid_at: string
          enrollment_status: string
          gateway_ref: string
          id: string
          is_adult: boolean
          kind: string
          method: string
          offer_title: string
          organizer_payout_amount: number
          paid_at: string
          participant_name: string
          payer_email: string
          payer_name: string
          platform_fee_amount: number
          receiver_kind: string
          receiver_name: string
          refunds: Json
          source: string
          status: string
          stripe_fee_amount: number
          transferred: boolean
        }[]
      }
      get_admin_refunds_due: {
        Args: never
        Returns: {
          amount: number
          amount_refunded: number
          balance_amount: number
          card_brand: string
          card_last4: string
          collected_amount: number
          created_at: string
          currency: string
          deposit_amount: number
          deposit_paid_at: string
          enrollment_status: string
          gateway_ref: string
          id: string
          is_adult: boolean
          kind: string
          method: string
          offer_title: string
          organizer_payout_amount: number
          paid_at: string
          participant_name: string
          payer_email: string
          payer_name: string
          platform_fee_amount: number
          receiver_kind: string
          receiver_name: string
          refunds: Json
          source: string
          status: string
          stripe_fee_amount: number
          transferred: boolean
        }[]
      }
      get_admin_subscriptions: {
        Args: never
        Returns: {
          access_end: string
          adjustments: Json
          cancel_at_period_end: boolean
          coach_count: number
          created_at: string
          current_period_end: string
          has_stripe_subscription: boolean
          id: string
          plan_code: string
          plan_name: string
          price_bani: number
          scheduled_plan_name: string
          status: string
          subscriber_email: string
          subscriber_name: string
          subscriber_type: string
          trial_end: string
        }[]
      }
      get_card_payments_month: {
        Args: { p_as?: string }
        Returns: {
          collected: number
          month_start: string
          net: number
          payment_count: number
          stripe_fee: number
          unsettled_count: number
        }[]
      }
      get_cash_payments: {
        Args: never
        Returns: {
          amount: number
          balance_amount: number
          collected_amount: number
          created_at: string
          currency: string
          deposit_amount: number
          deposit_paid_at: string
          enrollment_id: string
          entity_id: string
          is_adult: boolean
          kind: string
          offer_title: string
          paid_at: string
          participant_name: string
          payment_id: string
          sessions: number
          status: string
        }[]
      }
      get_competition_cash_payments: {
        Args: { p_competition_id: string }
        Returns: {
          amount: number
          category_name: string
          currency: string
          enrollment_id: string
          participant_name: string
          payment_id: string
          status: string
        }[]
      }
      get_competition_podium_candidates: {
        Args: { p_category_id: string; p_competition_id: string }
        Returns: {
          age_at_registration: number
          participant_name: string
          registration_id: string
        }[]
      }
      get_coach_entrance_code: { Args: { p_coach_id?: string }; Returns: Json }
      get_my_children_camp_attendance: {
        Args: never
        Returns: {
          arrived_at: string
          camp_id: string
          camp_title: string
          child_id: string
          departed_at: string
          id: string
          period_end: string
          period_start: string
        }[]
      }
      get_my_coach_profile_id: { Args: never; Returns: string }
      get_my_push_preferences: { Args: never; Returns: Json }
      get_my_role: { Args: never; Returns: string }
      get_parent_announcement_courses: {
        Args: never
        Returns: {
          id: string
          name: string
        }[]
      }
      get_parent_announcement_feed: {
        Args: {
          p_as_of?: string
          p_before_id?: string
          p_before_pinned?: boolean
          p_before_published_at?: string
          p_before_source?: string
          p_course_id?: string
          p_order_version?: string
          p_page_size?: number
        }
        Returns: Json
      }
      get_published_competition_podium: {
        Args: { p_competition_id: string }
        Returns: {
          category_id: string
          participant_name: string
          place: number
          published_at: string
          updated_at: string
        }[]
      }
      hidden_from_public:
        | {
            Args: { "": Database["public"]["Tables"]["activities"]["Row"] }
            Returns: boolean
          }
        | {
            Args: { "": Database["public"]["Tables"]["camps"]["Row"] }
            Returns: boolean
          }
        | {
            Args: { "": Database["public"]["Tables"]["competitions"]["Row"] }
            Returns: boolean
          }
        | {
            Args: { "": Database["public"]["Tables"]["courses"]["Row"] }
            Returns: boolean
          }
      hold_club_checkout_plan: {
        Args: { p_club_id: string; p_expires_at: string; p_plan_code: string }
        Returns: number
      }
      join_club_by_invitation: { Args: { p_code: string }; Returns: Json }
      list_offer_feedback: {
        Args: {
          p_include_hidden?: boolean
          p_offer_id: string
          p_offer_kind: string
        }
        Returns: {
          answer_id: string
          can_moderate: boolean
          change_text: string
          created_at: string
          hidden_at: string
          liked_text: string
          offer_answer_count: number
          offer_average_score: number
          parent_name: string
          round_answer_count: number
          round_average_score: number
          round_id: string
          round_number: number
          score: number
          value_text: string
          would_recommend: string
        }[]
      }
      log_admin_action_as: {
        Args: {
          p_action: string
          p_actor: string
          p_entity_id: string
          p_entity_type: string
        }
        Returns: undefined
      }
      mark_offer_feedback_seen: {
        Args: { p_offer_id: string; p_offer_kind: string }
        Returns: undefined
      }
      mark_parent_announcements_seen: {
        Args: { p_as_of: string; p_expected_user_id: string }
        Returns: undefined
      }
      moti_keep_call: { Args: { p_call_id: string }; Returns: boolean }
      moti_reconcile_call: {
        Args: { p_actual_micro_usd: number; p_call_id: string }
        Returns: boolean
      }
      moti_reserve: {
        Args: { p_amount_micro_usd: number; p_user_id: string }
        Returns: Json
      }
      moti_settle: {
        Args: { p_actual_micro_usd: number; p_call_id: string }
        Returns: boolean
      }
      moti_stop_month: { Args: { p_month: string }; Returns: undefined }
      move_gallery_photo: {
        Args: { p_kind: string; p_photo_id: string; p_position: number }
        Returns: string
      }
      my_child_ids: { Args: never; Returns: string[] }
      my_children_course_ids: { Args: never; Returns: string[] }
      my_club: {
        Args: never
        Returns: {
          address: string | null
          anaf_checked_name: string | null
          anaf_verified_at: string | null
          approved_at: string | null
          approved_by: string | null
          bank_account: string | null
          bank_name: string | null
          city: string | null
          company_address: string | null
          company_cui: string | null
          company_name: string | null
          company_reg_number: string | null
          county: string | null
          created_at: string
          description: string | null
          email: string | null
          hero_photo_storage_path: string | null
          id: string
          lat: number | null
          lng: number | null
          logo_storage_path: string | null
          name: string
          owner_user_id: string
          phone: string | null
          public_email: string | null
          public_email_consent: boolean
          rejected_at: string | null
          rejected_by: string | null
          rejection_kind: string | null
          rejection_reason: string | null
          stripe_account_id: string | null
          stripe_charges_enabled: boolean
          stripe_onboarding_complete: boolean
          stripe_payouts_enabled: boolean
          website: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "clubs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      my_club_coach_user_ids: { Args: never; Returns: string[] }
      my_club_ids: { Args: never; Returns: string[] }
      my_covering_club_ids: { Args: never; Returns: string[] }
      my_feedback_answers: {
        Args: never
        Returns: {
          answer_id: string
          change_text: string
          created_at: string
          liked_text: string
          offer_id: string
          offer_kind: string
          offer_title: string
          round_id: string
          round_number: number
          score: number
          value_text: string
          would_recommend: string
        }[]
      }
      my_feedback_round_state: { Args: { p_round_id: string }; Returns: string }
      my_offer_feedback_summary: {
        Args: never
        Returns: {
          answer_count: number
          average_score: number
          last_answer_at: string
          new_count: number
          offer_id: string
          offer_kind: string
          offer_title: string
        }[]
      }
      my_open_feedback_rounds: {
        Args: never
        Returns: {
          child_names: string[]
          closes_at: string
          offer_id: string
          offer_kind: string
          offer_title: string
          opens_at: string
          round_id: string
          round_number: number
        }[]
      }
      my_profile: {
        Args: never
        Returns: {
          avatar_url: string | null
          created_at: string
          email: string
          enabled: boolean
          id: string
          name: string
          oauth_provider: string | null
          oauth_provider_id: string | null
          phone: string | null
          role: string
        }[]
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      necesar_sablon_tabara_valid: {
        Args: { p_requirements: Json }
        Returns: boolean
      }
      offer_has_access: {
        Args: { p_club_id: string; p_coach_id: string }
        Returns: boolean
      }
      offer_listed: {
        Args: {
          p_club_id: string
          p_coach_id: string
          p_entity_id: string
          p_kind: string
        }
        Returns: boolean
      }
      pot_administra_activitate: {
        Args: { p_activity_id: string }
        Returns: boolean
      }
      pot_administra_concurs: {
        Args: { p_competition_id: string }
        Returns: boolean
      }
      pot_administra_curs: { Args: { p_course_id: string }; Returns: boolean }
      pot_administra_tabara: { Args: { p_camp_id: string }; Returns: boolean }
      pot_vedea_inscrierile_taberei: {
        Args: { p_camp_id: string }
        Returns: boolean
      }
      prepare_push_delivery: {
        Args: { p_delivery_id: string; p_lease_id: string }
        Returns: Json
      }
      pret_tabara_pentru_copil: {
        Args: { p_camp_id: string; p_child_id: string }
        Returns: number
      }
      pret_tabara_pentru_varsta: {
        Args: { p_camp_id: string; p_varsta: number }
        Returns: number
      }
      preturi_sablon_tabara_valide: {
        Args: { p_prices: Json }
        Returns: boolean
      }
      preview_club_invitation: { Args: { p_code: string }; Returns: Json }
      raspunde_invitatie_tabara: {
        Args: { p_accept: boolean; p_camp_id: string }
        Returns: {
          camp_id: string
          coach_profile_id: string
          created_at: string
          invited_at: string
          responded_at: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "camp_coaches"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_activity_attendance: {
        Args: {
          p_activity_id: string
          p_child_ids: string[]
          p_only_unmarked?: boolean
          p_status: string
        }
        Returns: number
      }
      record_attendance_transaction: {
        Args: { p_actor_id: string; p_payload: Json }
        Returns: Json
      }
      redeem_coach_invitation: {
        Args: {
          p_bio?: string
          p_invitation_code: string
          p_name: string
          p_phone?: string
          p_sport_ids?: string[]
          p_user_id: string
        }
        Returns: Json
      }
      regenereaza_codul_copilului: {
        Args: { p_child_id: string }
        Returns: string
      }
      register_push_device: {
        Args: {
          p_binding_id: string
          p_installation_id: string
          p_platform?: string
          p_token: string
        }
        Returns: undefined
      }
      reject_club: {
        Args: { p_club_id: string; p_reason: string }
        Returns: undefined
      }
      respond_to_competition_invitation: {
        Args: { p_accept: boolean; p_competition_id: string }
        Returns: {
          coach_profile_id: string
          competition_id: string
          id: string
          invited_at: string
          responded_at: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "competition_coaches"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      resubmit_club: { Args: { p_club_id: string }; Returns: undefined }
      revoke_push_device: { Args: { p_binding_id: string }; Returns: undefined }
      rotate_coach_entrance_code: {
        Args: { p_coach_id?: string }
        Returns: Json
      }
      safe_uuid: { Args: { t: string }; Returns: string }
      salveaza_banii_taberei: {
        Args: { p_camp_id: string; p_categorii: Json; p_price: number }
        Returns: {
          amount: number
          camp_id: string
          created_at: string
          description: string | null
          display_order: number
          id: string
          name: string
        }[]
        SetofOptions: {
          from: "*"
          to: "camp_price_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      salveaza_pretul_adult: {
        Args: { p_adult: Json; p_camp_id: string }
        Returns: undefined
      }
      salveaza_preturile_pe_varsta: {
        Args: { p_camp_id: string; p_categorii: Json; p_pricing_mode: string }
        Returns: {
          age_from: number
          age_to: number
          amount: number
          camp_id: string
          components: Json
          created_at: string
          display_order: number
          id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "camp_age_prices"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      save_camp_offer: {
        Args: {
          p_adult_price?: Json
          p_age_prices: Json
          p_breakdown: Json
          p_camp_id: string
          p_club_id: string
          p_coach_id: string
          p_currency: string
          p_eur_ron_rate_micros: number
          p_metadata: Json
          p_price: number
          p_pricing_mode: string
        }
        Returns: undefined
      }
      save_camp_offer_pricing: {
        Args: {
          p_adult_price?: Json
          p_age_prices: Json
          p_breakdown: Json
          p_camp_id: string
          p_currency: string
          p_eur_ron_rate_micros: number
          p_price: number
          p_pricing_mode: string
        }
        Returns: undefined
      }
      save_camp_template: {
        Args: {
          p_age_prices: Json
          p_allow_cash: boolean
          p_camp_requirements: Json
          p_capacity: number
          p_club_id: string
          p_coach_id: string
          p_currency: string
          p_description: string
          p_location_id: string
          p_location_text: string
          p_name: string
          p_rules: string
        }
        Returns: string
      }
      save_competition_registration: {
        Args: {
          p_billing?: Json
          p_competition_id: string
          p_method: string
          p_parent_id: string
          p_quotes: Json
        }
        Returns: Json
      }
      save_course_packages: {
        Args: { p_course_id: string; p_packages: Json }
        Returns: {
          course_id: string
          created_at: string
          id: string
          position: number
          price: number
          sessions: number
          updated_at: string
          validity: string
          validity_days: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "course_packages"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      save_enrollment_batch: {
        Args: {
          p_billing?: Json
          p_entity_id: string
          p_kind: string
          p_method: string
          p_parent_id: string
          p_quotes: Json
        }
        Returns: Json
      }
      save_enrollment_batch_with_acceptance: {
        Args: {
          p_acceptance: Json
          p_billing: Json
          p_entity_id: string
          p_kind: string
          p_method: string
          p_parent_id: string
          p_quotes: Json
        }
        Returns: Json
      }
      save_photo_upload: {
        Args: {
          p_consent?: boolean
          p_finish?: boolean
          p_link_id: string
          p_storage_path: string
        }
        Returns: Json
      }
      set_child_health_consent: {
        Args: { p_child_id: string; p_given: boolean; p_version: string }
        Returns: string
      }
      set_club_head_coach: {
        Args: { p_club_id: string; p_coach_profile_id: string | null }
        Returns: undefined
      }
      mcp_inbox_access: {
        Args: { p_client_id: string; p_granted_at: string }
        Returns: boolean
      }
      set_mcp_inbox_access: {
        Args: { p_client_id: string; p_granted_at: string; p_enabled: boolean }
        Returns: boolean
      }
      set_my_push_enabled: { Args: { p_enabled: boolean }; Returns: Json }
      set_feedback_answer_hidden: {
        Args: { p_answer_id: string; p_hidden: boolean }
        Returns: undefined
      }
      start_course_renewal: {
        Args: {
          p_acceptance: Json
          p_billing: Json
          p_enrollment_id: string
          p_method: string
          p_parent_id: string
          p_quote: Json
        }
        Returns: Json
      }
      subscriber_has_access: {
        Args: { p_club_id: string; p_coach_user_id: string }
        Returns: boolean
      }
      submit_feedback_answer: {
        Args: {
          p_change_text?: string
          p_liked_text?: string
          p_round_id: string
          p_score: number
          p_value_text?: string
          p_would_recommend?: string
        }
        Returns: string
      }
      suma_componentelor_categoriei: {
        Args: { p_components: Json }
        Returns: number
      }
      unapprove_club: {
        Args: { p_club_id: string; p_reason: string }
        Returns: undefined
      }
      valid_competition_price_snapshot: {
        Args: { p_amount: number; p_currency: string; p_snapshot: Json }
        Returns: boolean
      }
      valid_course_package_price_snapshot: {
        Args: { p_amount: number; p_currency: string; p_snapshot: Json }
        Returns: boolean
      }
      valid_enrollment_price_snapshot: {
        Args: { p_amount: number; p_currency: string; p_snapshot: Json }
        Returns: boolean
      }
      varsta_la_data: {
        Args: { p_birth_date: string; p_la_data: string }
        Returns: number
      }
      web_push_enabled: { Args: Record<PropertyKey, never>; Returns: boolean }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
