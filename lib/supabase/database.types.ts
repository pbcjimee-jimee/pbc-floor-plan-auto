// DB 타입. supabase/migrations/의 20261128000000_init.sql과 20261130000000_analyses.sql을 손으로 옮긴 것이다.
// 로컬 Supabase가 생기면 `supabase gen types typescript --local`의 결과로 바꾼다.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type UserRole = 'admin' | 'staff'
export type HouseStatus = 'draft' | 'confirmed'
// created(행만 있음) → starting(세션 만드는 중) → running(분석 중) → collecting(결과 받는 중) → done
// 그 밖의 끝: failed(오류), stopped(금액·시간 상한 또는 사용자가 멈춤)
export type AnalysisStatus = 'created' | 'starting' | 'running' | 'collecting' | 'done' | 'failed' | 'stopped'

export type Database = {
  public: {
    Tables: {
      user_profiles: {
        Row: {
          id: string
          email: string
          display_name: string | null
          role: UserRole
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          email: string
          display_name?: string | null
          role: UserRole
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          email?: string
          display_name?: string | null
          role?: UserRole
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      houses: {
        Row: {
          id: string
          title: string
          locality: string | null
          status: HouseStatus
          source: Json
          model: Json
          estimate: Json
          review: Json
          sheets: Json
          analysis_id: string | null
          created_by: string | null
          updated_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          title: string
          locality?: string | null
          status?: HouseStatus
          source: Json
          model: Json
          estimate?: Json
          review?: Json
          sheets?: Json
          analysis_id?: string | null
          created_by?: string | null
          updated_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          title?: string
          locality?: string | null
          status?: HouseStatus
          source?: Json
          model?: Json
          estimate?: Json
          review?: Json
          sheets?: Json
          analysis_id?: string | null
          created_by?: string | null
          updated_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      house_notes: {
        Row: {
          id: string
          house_id: string
          body: string
          author: string | null
          created_by: string | null
          updated_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          house_id: string
          body: string
          author?: string | null
          created_by?: string | null
          updated_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          body?: string
        }
        Relationships: [
          {
            foreignKeyName: 'house_notes_house_id_fkey'
            columns: ['house_id']
            isOneToOne: false
            referencedRelation: 'houses'
            referencedColumns: ['id']
          },
        ]
      }
      // 저장 기록(supabase/migrations/20261208000000_house_versions.sql). 로그인한 사람은 읽기·넣기만 한다.
      house_versions: {
        Row: {
          id: string
          house_id: string
          /** 'initial' | 'save' | 'restore'(DB check). 읽을 때는 lib/houses/versions.ts가 모르는 값을 'save'로 본다. */
          kind: string
          restored_from: string | null
          status: HouseStatus
          title: string
          locality: string | null
          source: Json
          estimate: Json
          resolved: Json
          author: string | null
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          house_id: string
          kind?: 'initial' | 'save' | 'restore'
          restored_from?: string | null
          status: HouseStatus
          title: string
          locality?: string | null
          source: Json
          estimate?: Json
          resolved?: Json
          author?: string | null
          created_by?: string | null
          created_at?: string
        }
        // 고치기 권한이 없다.
        Update: Record<string, never>
        Relationships: [
          {
            foreignKeyName: 'house_versions_house_id_fkey'
            columns: ['house_id']
            isOneToOne: false
            referencedRelation: 'houses'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'house_versions_restored_from_fkey'
            columns: ['restored_from']
            isOneToOne: false
            referencedRelation: 'house_versions'
            referencedColumns: ['id']
          },
        ]
      }
      house_shares: {
        Row: {
          id: string
          house_id: string
          token: string
          show_prices: boolean
          revoked_at: string | null
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          house_id: string
          token: string
          show_prices?: boolean
          revoked_at?: string | null
          created_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          house_id?: string
          token?: string
          show_prices?: boolean
          revoked_at?: string | null
          created_by?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'house_shares_house_id_fkey'
            columns: ['house_id']
            isOneToOne: false
            referencedRelation: 'houses'
            referencedColumns: ['id']
          },
        ]
      }
      analyses: {
        Row: {
          id: string
          status: AnalysisStatus
          stop_reason: string | null
          error: string | null
          pdf_path: string
          pdf_name: string
          pdf_size: number
          session_id: string | null
          event_cursor: string | null
          budget_cents: number
          list_cost_cents: number
          tool_calls: number
          denied_tool_calls: number
          evaluations: Json
          house_id: string | null
          created_by: string | null
          updated_by: string | null
          created_at: string
          updated_at: string
          started_at: string | null
          finished_at: string | null
          paint_scope: Json | null
        }
        Insert: {
          id?: string
          status?: AnalysisStatus
          stop_reason?: string | null
          error?: string | null
          pdf_path: string
          pdf_name: string
          pdf_size: number
          session_id?: string | null
          event_cursor?: string | null
          budget_cents: number
          list_cost_cents?: number
          tool_calls?: number
          denied_tool_calls?: number
          evaluations?: Json
          house_id?: string | null
          created_by?: string | null
          updated_by?: string | null
          created_at?: string
          updated_at?: string
          started_at?: string | null
          finished_at?: string | null
          paint_scope?: Json | null
        }
        Update: {
          id?: string
          status?: AnalysisStatus
          stop_reason?: string | null
          error?: string | null
          pdf_path?: string
          pdf_name?: string
          pdf_size?: number
          session_id?: string | null
          event_cursor?: string | null
          budget_cents?: number
          list_cost_cents?: number
          tool_calls?: number
          denied_tool_calls?: number
          evaluations?: Json
          house_id?: string | null
          created_by?: string | null
          updated_by?: string | null
          created_at?: string
          updated_at?: string
          started_at?: string | null
          finished_at?: string | null
          paint_scope?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: 'analyses_house_id_fkey'
            columns: ['house_id']
            isOneToOne: false
            referencedRelation: 'houses'
            referencedColumns: ['id']
          },
        ]
      }
      analysis_config: {
        Row: {
          id: boolean
          agent_id: string | null
          agent_version: string | null
          agent_hash: string | null
          environment_id: string | null
          environment_hash: string | null
          kit: Json
          default_budget_cents: number
          updated_by: string | null
          updated_at: string
        }
        Insert: {
          id?: boolean
          agent_id?: string | null
          agent_version?: string | null
          agent_hash?: string | null
          environment_id?: string | null
          environment_hash?: string | null
          kit?: Json
          default_budget_cents?: number
          updated_by?: string | null
          updated_at?: string
        }
        Update: {
          id?: boolean
          agent_id?: string | null
          agent_version?: string | null
          agent_hash?: string | null
          environment_id?: string | null
          environment_hash?: string | null
          kit?: Json
          default_budget_cents?: number
          updated_by?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      company_settings: {
        Row: {
          id: boolean
          default_rates: Json
          paint: Json
          updated_by: string | null
          updated_at: string
        }
        Insert: {
          id?: boolean
          default_rates?: Json
          paint?: Json
          updated_by?: string | null
          updated_at?: string
        }
        Update: {
          id?: boolean
          default_rates?: Json
          paint?: Json
          updated_by?: string | null
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: { [_ in never]: never }
    Functions: { [_ in never]: never }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
