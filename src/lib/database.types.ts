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
      categories: {
        Row: {
          created_at: string
          description: string | null
          icon: string | null
          id: string
          is_archived: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          icon?: string | null
          id?: string
          is_archived?: boolean
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          icon?: string | null
          id?: string
          is_archived?: boolean
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      inventory_transactions: {
        Row: {
          change_type: Database["public"]["Enums"]["stock_change_type"]
          created_at: string
          created_by: string | null
          id: number
          item_id: string
          location_id: string
          move_group_id: string | null
          note: string | null
          quantity_after: number
          quantity_before: number
          quantity_change: number
          site_id: string
        }
        ComputedFields: never
        Insert: {
          change_type: Database["public"]["Enums"]["stock_change_type"]
          created_at?: string
          created_by?: string | null
          id?: never
          item_id: string
          location_id: string
          move_group_id?: string | null
          note?: string | null
          quantity_after: number
          quantity_before: number
          quantity_change: number
          site_id: string
        }
        Update: {
          change_type?: Database["public"]["Enums"]["stock_change_type"]
          created_at?: string
          created_by?: string | null
          id?: never
          item_id?: string
          location_id?: string
          move_group_id?: string | null
          note?: string | null
          quantity_after?: number
          quantity_before?: number
          quantity_change?: number
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transactions_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transactions_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transactions_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      item_costs: {
        Row: {
          item_id: string
          unit_cost: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          item_id: string
          unit_cost?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          item_id?: string
          unit_cost?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "item_costs_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: true
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_costs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      item_site_settings: {
        Row: {
          is_reordered: boolean
          item_id: string
          on_order_guide: boolean
          par_level: number | null
          restock_to: number | null
          site_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          is_reordered?: boolean
          item_id: string
          on_order_guide?: boolean
          par_level?: number | null
          restock_to?: number | null
          site_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          is_reordered?: boolean
          item_id?: string
          on_order_guide?: boolean
          par_level?: number | null
          restock_to?: number | null
          site_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "item_site_settings_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_site_settings_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_site_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      items: {
        Row: {
          aliases: string[]
          asset_tracking: Database["public"]["Enums"]["asset_tracking"]
          barcode: string | null
          category_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_archived: boolean
          item_type: Database["public"]["Enums"]["item_type"]
          name: string
          notes: string | null
          order_unit: string | null
          photo_path: string | null
          purchase_url: string | null
          retail_price: number | null
          search_text: string
          unit: string
          units_per_order: number | null
          updated_at: string
          updated_by: string | null
          vendor_id: string | null
          vendor_sku: string | null
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          asset_tracking?: Database["public"]["Enums"]["asset_tracking"]
          barcode?: string | null
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_archived?: boolean
          item_type?: Database["public"]["Enums"]["item_type"]
          name: string
          notes?: string | null
          order_unit?: string | null
          photo_path?: string | null
          purchase_url?: string | null
          retail_price?: number | null
          search_text?: string
          unit?: string
          units_per_order?: number | null
          updated_at?: string
          updated_by?: string | null
          vendor_id?: string | null
          vendor_sku?: string | null
        }
        Update: {
          aliases?: string[]
          asset_tracking?: Database["public"]["Enums"]["asset_tracking"]
          barcode?: string | null
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_archived?: boolean
          item_type?: Database["public"]["Enums"]["item_type"]
          name?: string
          notes?: string | null
          order_unit?: string | null
          photo_path?: string | null
          purchase_url?: string | null
          retail_price?: number | null
          search_text?: string
          unit?: string
          units_per_order?: number | null
          updated_at?: string
          updated_by?: string | null
          vendor_id?: string | null
          vendor_sku?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "items_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      locations: {
        Row: {
          created_at: string
          created_by: string | null
          depth: number
          description: string | null
          full_path: string
          id: string
          is_archived: boolean
          name: string
          parent_id: string | null
          path_names: string[]
          photo_path: string | null
          qr_code: string
          site_id: string
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          depth?: number
          description?: string | null
          full_path?: string
          id?: string
          is_archived?: boolean
          name: string
          parent_id?: string | null
          path_names?: string[]
          photo_path?: string | null
          qr_code?: string
          site_id: string
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          depth?: number
          description?: string | null
          full_path?: string
          id?: string
          is_archived?: boolean
          name?: string
          parent_id?: string | null
          path_names?: string[]
          photo_path?: string | null
          qr_code?: string
          site_id?: string
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "locations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locations_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locations_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      order_counts: {
        Row: {
          finished_at: string | null
          finished_by: string | null
          id: string
          site_id: string
          started_at: string
          started_by: string | null
        }
        Insert: { site_id: string }
        Update: { site_id?: string }
        Relationships: [
          {
            foreignKeyName: "order_counts_started_by_fkey"
            columns: ["started_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_order_lines: {
        Row: {
          id: string
          item_id: string
          item_name: string
          order_id: string
          pack_price: number | null
          pack_unit: string
          quantity: number
          received_quantity: number
          units_per_pack: number
        }
        Insert: { item_id: string }
        Update: { item_id?: string }
        Relationships: [
          {
            foreignKeyName: "purchase_order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          created_at: string
          id: string
          is_imported: boolean
          note: string | null
          ordered_at: string
          ordered_by: string | null
          site_id: string
          status: string
          vendor_id: string | null
        }
        Insert: { site_id: string }
        Update: { site_id?: string }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_ordered_by_fkey"
            columns: ["ordered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string
          id: string
          is_active: boolean
          must_change_password: boolean
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string
          id: string
          is_active?: boolean
          must_change_password?: boolean
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          full_name?: string
          id?: string
          is_active?: boolean
          must_change_password?: boolean
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: []
      }
      site_members: {
        Row: {
          created_at: string
          site_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          site_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          site_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_members_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "site_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sites: {
        Row: {
          address: string | null
          created_at: string
          id: string
          is_archived: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          id?: string
          is_archived?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: string
          is_archived?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      stock: {
        Row: {
          id: string
          item_id: string
          last_counted_at: string | null
          location_id: string
          location_par: number | null
          quantity: number
          site_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          item_id: string
          last_counted_at?: string | null
          location_id: string
          location_par?: number | null
          quantity?: number
          site_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: string
          item_id?: string
          last_counted_at?: string | null
          location_id?: string
          location_par?: number | null
          quantity?: number
          site_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vendors: {
        Row: {
          account_number: string | null
          contact_name: string | null
          created_at: string
          email: string | null
          id: string
          is_archived: boolean
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          account_number?: string | null
          contact_name?: string | null
          created_at?: string
          email?: string | null
          id?: string
          is_archived?: boolean
          name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          account_number?: string | null
          contact_name?: string | null
          created_at?: string
          email?: string | null
          id?: string
          is_archived?: boolean
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      cancel_order: {
        Args: { p_order_id: string }
        Returns: Database["public"]["Tables"]["purchase_orders"]["Row"]
      }
      finish_order_count: {
        Args: { p_count_id: string }
        Returns: undefined
      }
      place_order: {
        Args: { p_lines: Json; p_note?: string; p_site_id: string; p_vendor_id?: string }
        Returns: Database["public"]["Tables"]["purchase_orders"]["Row"]
      }
      receive_order: {
        Args: { p_add_stock?: boolean; p_close?: boolean; p_lines: Json; p_order_id: string }
        Returns: Database["public"]["Tables"]["purchase_orders"]["Row"]
      }
      retire_item: {
        Args: { p_item_id: string }
        Returns: undefined
      }
      start_order_count: {
        Args: { p_fresh?: boolean; p_site_id: string }
        Returns: Database["public"]["Tables"]["order_counts"]["Row"]
      }
      duplicate_location: {
        Args: { p_location_id: string; p_new_name: string }
        Returns: {
          created_at: string
          created_by: string | null
          depth: number
          description: string | null
          full_path: string
          id: string
          is_archived: boolean
          name: string
          parent_id: string | null
          path_names: string[]
          photo_path: string | null
          qr_code: string
          site_id: string
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "locations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      import_items: {
        Args: { p_items: Json; p_site_id: string }
        Returns: Json
      }
      import_locations: {
        Args: { p_locations: Json; p_site_id: string }
        Returns: Json
      }
      list_people: {
        Args: never
        Returns: {
          created_at: string
          email: string
          full_name: string
          has_history: boolean
          id: string
          is_active: boolean
          last_sign_in_at: string | null
          must_change_password: boolean
          role: Database["public"]["Enums"]["app_role"]
          site_ids: string[]
        }[]
      }
      move_stock: {
        Args: {
          p_from_location_id: string
          p_item_id: string
          p_note?: string
          p_quantity: number
          p_to_location_id: string
        }
        Returns: string
      }
      record_stock_change: {
        Args: {
          p_change_type: Database["public"]["Enums"]["stock_change_type"]
          p_item_id: string
          p_location_id: string
          p_note?: string
          p_quantity: number
        }
        Returns: {
          id: string
          item_id: string
          last_counted_at: string | null
          location_id: string
          location_par: number | null
          quantity: number
          site_id: string
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "stock"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      remove_item_from_location: {
        Args: { p_item_id: string; p_location_id: string }
        Returns: undefined
      }
      reorder_categories: { Args: { p_ids: string[] }; Returns: undefined }
      reorder_locations: { Args: { p_ids: string[] }; Returns: undefined }
      save_item: {
        Args: {
          p_aliases?: string[]
          p_barcode?: string
          p_category_id?: string
          p_description?: string
          p_first_location_id?: string
          p_first_quantity?: number
          p_id?: string
          p_item_type?: Database["public"]["Enums"]["item_type"]
          p_name: string
          p_notes?: string
          p_order_unit?: string
          p_par_level?: number
          p_photo_path?: string
          p_purchase_url?: string
          p_retail_price?: number
          p_site_id?: string
          p_unit?: string
          p_unit_cost?: number
          p_units_per_order?: number
          p_vendor_id?: string
          p_vendor_sku?: string
        }
        Returns: {
          aliases: string[]
          asset_tracking: Database["public"]["Enums"]["asset_tracking"]
          barcode: string | null
          category_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_archived: boolean
          item_type: Database["public"]["Enums"]["item_type"]
          name: string
          notes: string | null
          order_unit: string | null
          photo_path: string | null
          purchase_url: string | null
          retail_price: number | null
          search_text: string
          unit: string
          units_per_order: number | null
          updated_at: string
          updated_by: string | null
          vendor_id: string | null
          vendor_sku: string | null
        }
        SetofOptions: {
          from: "*"
          to: "items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_location_par: {
        Args: { p_item_id: string; p_location_id: string; p_par: number }
        Returns: {
          id: string
          item_id: string
          last_counted_at: string | null
          location_id: string
          location_par: number | null
          quantity: number
          site_id: string
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "stock"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      app_role: "admin" | "manager" | "staff"
      asset_tracking: "group" | "individual"
      item_type: "consumable" | "asset" | "retail"
      stock_change_type:
        | "initial"
        | "take"
        | "add"
        | "receive"
        | "count"
        | "sold"
        | "damaged"
        | "lost"
        | "found"
        | "move_out"
        | "move_in"
        | "correction"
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
      app_role: ["admin", "manager", "staff"],
      asset_tracking: ["group", "individual"],
      item_type: ["consumable", "asset", "retail"],
      stock_change_type: [
        "initial",
        "take",
        "add",
        "receive",
        "count",
        "sold",
        "damaged",
        "lost",
        "found",
        "move_out",
        "move_in",
        "correction",
      ],
    },
  },
} as const
