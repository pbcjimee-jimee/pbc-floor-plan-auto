// DB 타입. supabase/migrations/20261128000000_init.sql을 손으로 옮긴 것이다.
// 로컬 Supabase가 생기면 `supabase gen types typescript --local`의 결과로 바꾼다.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type UserRole = 'admin' | 'staff'
export type HouseStatus = 'draft' | 'confirmed'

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
          created_by?: string | null
          updated_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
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
