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
      attendant_permissions: {
        Row: {
          apply_discounts: boolean
          cancel_orders: boolean
          close_cash_register: boolean
          edit_prices: boolean
          id: string
          manage_cash: boolean
          manage_categories: boolean
          manage_coupons: boolean
          manage_customers: boolean
          manage_deliveries: boolean
          manage_printers: boolean
          manage_products: boolean
          manage_stock: boolean
          manage_suppliers: boolean
          manage_tables: boolean
          open_cash_register: boolean
          remove_order_items: boolean
          tenant_id: string
          use_counter: boolean
          user_id: string
          view_cash_register: boolean
          view_orders_history: boolean
          view_reports: boolean
        }
        ComputedFields: never
        Insert: {
          apply_discounts?: boolean
          cancel_orders?: boolean
          close_cash_register?: boolean
          edit_prices?: boolean
          id?: string
          manage_cash?: boolean
          manage_categories?: boolean
          manage_coupons?: boolean
          manage_customers?: boolean
          manage_deliveries?: boolean
          manage_printers?: boolean
          manage_products?: boolean
          manage_stock?: boolean
          manage_suppliers?: boolean
          manage_tables?: boolean
          open_cash_register?: boolean
          remove_order_items?: boolean
          tenant_id?: string
          use_counter?: boolean
          user_id: string
          view_cash_register?: boolean
          view_orders_history?: boolean
          view_reports?: boolean
        }
        Update: {
          apply_discounts?: boolean
          cancel_orders?: boolean
          close_cash_register?: boolean
          edit_prices?: boolean
          id?: string
          manage_cash?: boolean
          manage_categories?: boolean
          manage_coupons?: boolean
          manage_customers?: boolean
          manage_deliveries?: boolean
          manage_printers?: boolean
          manage_products?: boolean
          manage_stock?: boolean
          manage_suppliers?: boolean
          manage_tables?: boolean
          open_cash_register?: boolean
          remove_order_items?: boolean
          tenant_id?: string
          use_counter?: boolean
          user_id?: string
          view_cash_register?: boolean
          view_orders_history?: boolean
          view_reports?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "attendant_permissions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          created_at: string
          details: Json | null
          entity_id: string | null
          entity_type: string
          id: string
          tenant_id: string
          user_id: string
          user_name: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          details?: Json | null
          entity_id?: string | null
          entity_type: string
          id?: string
          tenant_id?: string
          user_id: string
          user_name?: string
        }
        Update: {
          action?: string
          created_at?: string
          details?: Json | null
          entity_id?: string | null
          entity_type?: string
          id?: string
          tenant_id?: string
          user_id?: string
          user_name?: string
        }
        Relationships: []
      }
      cash_movements: {
        Row: {
          amount: number
          cash_register_id: string
          created_at: string
          description: string
          id: string
          tenant_id: string
          type: Database["public"]["Enums"]["cash_movement_type"]
        }
        ComputedFields: never
        Insert: {
          amount?: number
          cash_register_id: string
          created_at?: string
          description?: string
          id?: string
          tenant_id?: string
          type: Database["public"]["Enums"]["cash_movement_type"]
        }
        Update: {
          amount?: number
          cash_register_id?: string
          created_at?: string
          description?: string
          id?: string
          tenant_id?: string
          type?: Database["public"]["Enums"]["cash_movement_type"]
        }
        Relationships: [
          {
            foreignKeyName: "cash_movements_cash_register_id_fkey"
            columns: ["cash_register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_registers: {
        Row: {
          closed_at: string | null
          id: string
          initial_amount: number
          notes: string | null
          opened_at: string
          opened_by: string
          tenant_id: string
          total_card: number
          total_cash: number
          total_fiado: number
          total_pix: number
          total_sales: number
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          id?: string
          initial_amount?: number
          notes?: string | null
          opened_at?: string
          opened_by: string
          tenant_id?: string
          total_card?: number
          total_cash?: number
          total_fiado?: number
          total_pix?: number
          total_sales?: number
        }
        Update: {
          closed_at?: string | null
          id?: string
          initial_amount?: number
          notes?: string | null
          opened_at?: string
          opened_by?: string
          tenant_id?: string
          total_card?: number
          total_cash?: number
          total_fiado?: number
          total_pix?: number
          total_sales?: number
        }
        Relationships: [
          {
            foreignKeyName: "cash_registers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          flavor_max: number | null
          flavor_min: number | null
          flavor_required: boolean
          id: string
          name: string
          print_sector: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          flavor_max?: number | null
          flavor_min?: number | null
          flavor_required?: boolean
          id?: string
          name: string
          print_sector?: string | null
          tenant_id?: string
        }
        Update: {
          created_at?: string
          flavor_max?: number | null
          flavor_min?: number | null
          flavor_required?: boolean
          id?: string
          name?: string
          print_sector?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      commission_records: {
        Row: {
          cash_register_id: string
          commission_amount: number
          commission_percentage: number
          created_at: string
          id: string
          tenant_id: string
          total_sales: number
          user_id: string
          user_name: string
        }
        ComputedFields: never
        Insert: {
          cash_register_id: string
          commission_amount?: number
          commission_percentage?: number
          created_at?: string
          id?: string
          tenant_id?: string
          total_sales?: number
          user_id: string
          user_name?: string
        }
        Update: {
          cash_register_id?: string
          commission_amount?: number
          commission_percentage?: number
          created_at?: string
          id?: string
          tenant_id?: string
          total_sales?: number
          user_id?: string
          user_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "commission_records_cash_register_id_fkey"
            columns: ["cash_register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_records_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      consumption_vouchers: {
        Row: {
          batch_id: string
          batch_item_total: number
          code: string
          expires_at: string | null
          id: string
          issued_at: string
          issued_by: string | null
          issued_by_name: string | null
          order_id: string | null
          product_id: string | null
          product_name: string
          redeemed_at: string | null
          reprint_count: number
          sale_id: string | null
          sequence_number: number
          status: string
          tenant_id: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          batch_item_total: number
          code: string
          expires_at?: string | null
          id?: string
          issued_at?: string
          issued_by?: string | null
          issued_by_name?: string | null
          order_id?: string | null
          product_id?: string | null
          product_name: string
          redeemed_at?: string | null
          reprint_count?: number
          sale_id?: string | null
          sequence_number: number
          status?: string
          tenant_id: string
          unit_price?: number
        }
        Update: {
          batch_id?: string
          batch_item_total?: number
          code?: string
          expires_at?: string | null
          id?: string
          issued_at?: string
          issued_by?: string | null
          issued_by_name?: string | null
          order_id?: string | null
          product_id?: string | null
          product_name?: string
          redeemed_at?: string | null
          reprint_count?: number
          sale_id?: string | null
          sequence_number?: number
          status?: string
          tenant_id?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "consumption_vouchers_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consumption_vouchers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          active: boolean
          code: string
          created_at: string
          expires_at: string | null
          id: string
          min_order: number | null
          tenant_id: string
          type: Database["public"]["Enums"]["discount_type"]
          value: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          expires_at?: string | null
          id?: string
          min_order?: number | null
          tenant_id?: string
          type?: Database["public"]["Enums"]["discount_type"]
          value?: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          min_order?: number | null
          tenant_id?: string
          type?: Database["public"]["Enums"]["discount_type"]
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "coupons_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string
          created_at: string
          credit_balance: number
          id: string
          loyalty_points: number
          name: string
          notes: string
          phone: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          created_at?: string
          credit_balance?: number
          id?: string
          loyalty_points?: number
          name: string
          notes?: string
          phone?: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          address?: string
          created_at?: string
          credit_balance?: number
          id?: string
          loyalty_points?: number
          name?: string
          notes?: string
          phone?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          completed_at: string | null
          coupon_id: string | null
          created_at: string
          customer_address: string | null
          customer_id: string | null
          customer_name: string | null
          customer_phone: string | null
          delivery_fee: number | null
          delivery_status: Database["public"]["Enums"]["delivery_status"] | null
          discount: number | null
          discount_type: Database["public"]["Enums"]["discount_type"] | null
          held_at: string | null
          id: string
          items: NonNullable<Json>
          loyalty_redemptions: number | null
          motoboy_name: string | null
          opened_by: string | null
          opened_by_name: string | null
          order_source: Database["public"]["Enums"]["order_source"] | null
          order_type: Database["public"]["Enums"]["order_type"]
          payment_method: Database["public"]["Enums"]["payment_method"] | null
          payment_splits: Json | null
          pickup_notes: string | null
          pickup_person: string | null
          pickup_time: string | null
          production_time: string | null
          service_fee: number | null
          status: Database["public"]["Enums"]["order_status"]
          table_number: number | null
          tenant_id: string
          total: number
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          coupon_id?: string | null
          created_at?: string
          customer_address?: string | null
          customer_id?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          delivery_fee?: number | null
          delivery_status?:
            | Database["public"]["Enums"]["delivery_status"]
            | null
          discount?: number | null
          discount_type?: Database["public"]["Enums"]["discount_type"] | null
          held_at?: string | null
          id?: string
          items?: NonNullable<Json>
          loyalty_redemptions?: number | null
          motoboy_name?: string | null
          opened_by?: string | null
          opened_by_name?: string | null
          order_source?: Database["public"]["Enums"]["order_source"] | null
          order_type?: Database["public"]["Enums"]["order_type"]
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          payment_splits?: Json | null
          pickup_notes?: string | null
          pickup_person?: string | null
          pickup_time?: string | null
          production_time?: string | null
          service_fee?: number | null
          status?: Database["public"]["Enums"]["order_status"]
          table_number?: number | null
          tenant_id?: string
          total?: number
        }
        Update: {
          completed_at?: string | null
          coupon_id?: string | null
          created_at?: string
          customer_address?: string | null
          customer_id?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          delivery_fee?: number | null
          delivery_status?:
            | Database["public"]["Enums"]["delivery_status"]
            | null
          discount?: number | null
          discount_type?: Database["public"]["Enums"]["discount_type"] | null
          held_at?: string | null
          id?: string
          items?: NonNullable<Json>
          loyalty_redemptions?: number | null
          motoboy_name?: string | null
          opened_by?: string | null
          opened_by_name?: string | null
          order_source?: Database["public"]["Enums"]["order_source"] | null
          order_type?: Database["public"]["Enums"]["order_type"]
          payment_method?: Database["public"]["Enums"]["payment_method"] | null
          payment_splits?: Json | null
          pickup_notes?: string | null
          pickup_person?: string | null
          pickup_time?: string | null
          production_time?: string | null
          service_fee?: number | null
          status?: Database["public"]["Enums"]["order_status"]
          table_number?: number | null
          tenant_id?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_intents: {
        Row: {
          amount: number
          created_at: string
          expires_at: string | null
          id: string
          mp_payment_id: string | null
          paid_at: string | null
          plan: Database["public"]["Enums"]["plan_type"]
          qr_code: string | null
          qr_code_base64: string | null
          raw: Json | null
          status: string
          tenant_id: string
          ticket_url: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          expires_at?: string | null
          id?: string
          mp_payment_id?: string | null
          paid_at?: string | null
          plan: Database["public"]["Enums"]["plan_type"]
          qr_code?: string | null
          qr_code_base64?: string | null
          raw?: Json | null
          status?: string
          tenant_id: string
          ticket_url?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          expires_at?: string | null
          id?: string
          mp_payment_id?: string | null
          paid_at?: string | null
          plan?: Database["public"]["Enums"]["plan_type"]
          qr_code?: string | null
          qr_code_base64?: string | null
          raw?: Json | null
          status?: string
          tenant_id?: string
          ticket_url?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_intents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      print_hosts: {
        Row: {
          device_id: string
          id: string
          label: string | null
          last_seen_at: string
          tenant_id: string
          user_name: string | null
        }
        ComputedFields: never
        Insert: {
          device_id: string
          id?: string
          label?: string | null
          last_seen_at?: string
          tenant_id: string
          user_name?: string | null
        }
        Update: {
          device_id?: string
          id?: string
          label?: string | null
          last_seen_at?: string
          tenant_id?: string
          user_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "print_hosts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      print_jobs: {
        Row: {
          attempts: number
          claimed_at: string | null
          claimed_by: string | null
          copies: number
          created_at: string
          created_by: string | null
          device_label: string | null
          dispatched_at: string | null
          error: string | null
          id: string
          kind: string
          paper_width: number | null
          payload: NonNullable<Json>
          printed_at: string | null
          printed_on: string | null
          status: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          claimed_by?: string | null
          copies?: number
          created_at?: string
          created_by?: string | null
          device_label?: string | null
          dispatched_at?: string | null
          error?: string | null
          id?: string
          kind?: string
          paper_width?: number | null
          payload?: NonNullable<Json>
          printed_at?: string | null
          printed_on?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          claimed_by?: string | null
          copies?: number
          created_at?: string
          created_by?: string | null
          device_label?: string | null
          dispatched_at?: string | null
          error?: string | null
          id?: string
          kind?: string
          paper_width?: number | null
          payload?: NonNullable<Json>
          printed_at?: string | null
          printed_on?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "print_jobs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      printer_configs: {
        Row: {
          address: string
          auto_connect_qz: boolean
          char_encoding: string
          connection_type: string
          created_at: string
          double_font_orders: boolean
          duplicate_new_orders: boolean
          escpos_profile: string
          id: string
          is_default: boolean
          model: string
          name: string
          paper_width: number
          sector: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          auto_connect_qz?: boolean
          char_encoding?: string
          connection_type: string
          created_at?: string
          double_font_orders?: boolean
          duplicate_new_orders?: boolean
          escpos_profile?: string
          id?: string
          is_default?: boolean
          model?: string
          name: string
          paper_width?: number
          sector?: string
          tenant_id?: string
        }
        Update: {
          address?: string
          auto_connect_qz?: boolean
          char_encoding?: string
          connection_type?: string
          created_at?: string
          double_font_orders?: boolean
          duplicate_new_orders?: boolean
          escpos_profile?: string
          id?: string
          is_default?: boolean
          model?: string
          name?: string
          paper_width?: number
          sector?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "printer_configs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      product_note_options: {
        Row: {
          active: boolean
          category_ids: NonNullable<Json>
          classification: string
          created_at: string
          id: string
          name: string
          price: number | null
          tenant_id: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category_ids?: NonNullable<Json>
          classification?: string
          created_at?: string
          id?: string
          name: string
          price?: number | null
          tenant_id?: string
          type: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          category_ids?: NonNullable<Json>
          classification?: string
          created_at?: string
          id?: string
          name?: string
          price?: number | null
          tenant_id?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_note_options_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category_id: string | null
          control_stock: boolean
          cost_price: number | null
          created_at: string
          description: string | null
          id: string
          image: string | null
          loyalty_eligible: boolean
          min_stock: number
          name: string
          price: number
          print_sector: string | null
          search_code: string | null
          service_fee_exempt: boolean
          stock: number
          tenant_id: string
          type: Database["public"]["Enums"]["product_type"]
          unit: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          control_stock?: boolean
          cost_price?: number | null
          created_at?: string
          description?: string | null
          id?: string
          image?: string | null
          loyalty_eligible?: boolean
          min_stock?: number
          name: string
          price?: number
          print_sector?: string | null
          search_code?: string | null
          service_fee_exempt?: boolean
          stock?: number
          tenant_id?: string
          type?: Database["public"]["Enums"]["product_type"]
          unit?: string
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          control_stock?: boolean
          cost_price?: number | null
          created_at?: string
          description?: string | null
          id?: string
          image?: string | null
          loyalty_eligible?: boolean
          min_stock?: number
          name?: string
          price?: number
          print_sector?: string | null
          search_code?: string | null
          service_fee_exempt?: boolean
          stock?: number
          tenant_id?: string
          type?: Database["public"]["Enums"]["product_type"]
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          id: string
          name: string
          phone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id: string
          name: string
          phone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          name?: string
          phone?: string
          updated_at?: string
        }
        Relationships: []
      }
      qz_tray_certs: {
        Row: {
          cert_pem: string
          created_at: string
          id: string
          private_key_pem: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cert_pem: string
          created_at?: string
          id?: string
          private_key_pem: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          cert_pem?: string
          created_at?: string
          id?: string
          private_key_pem?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      sales: {
        Row: {
          customer_id: string | null
          date: string
          id: string
          items: NonNullable<Json>
          order_id: string | null
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_splits: Json | null
          tenant_id: string
          total: number
        }
        ComputedFields: never
        Insert: {
          customer_id?: string | null
          date?: string
          id?: string
          items?: NonNullable<Json>
          order_id?: string | null
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_splits?: Json | null
          tenant_id?: string
          total?: number
        }
        Update: {
          customer_id?: string | null
          date?: string
          id?: string
          items?: NonNullable<Json>
          order_id?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          payment_splits?: Json | null
          tenant_id?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_entries: {
        Row: {
          date: string
          id: string
          product_id: string
          quantity: number
          supplier_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          date?: string
          id?: string
          product_id: string
          quantity?: number
          supplier_id?: string | null
          tenant_id?: string
        }
        Update: {
          date?: string
          id?: string
          product_id?: string
          quantity?: number
          supplier_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_entries_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_entries_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_entries_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      store_settings: {
        Row: {
          id: string
          print_settings: NonNullable<Json>
          service_fee_percentage: number
          table_count: number
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          print_settings?: NonNullable<Json>
          service_fee_percentage?: number
          table_count?: number
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          id?: string
          print_settings?: NonNullable<Json>
          service_fee_percentage?: number
          table_count?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      store_tables: {
        Row: {
          id: string
          number: number
          order_id: string | null
          status: Database["public"]["Enums"]["table_status"]
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          number: number
          order_id?: string | null
          status?: Database["public"]["Enums"]["table_status"]
          tenant_id?: string
        }
        Update: {
          id?: string
          number?: number
          order_id?: string | null
          status?: Database["public"]["Enums"]["table_status"]
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_tables_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_tables_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          contact: string
          created_at: string
          id: string
          name: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          contact?: string
          created_at?: string
          id?: string
          name: string
          tenant_id?: string
        }
        Update: {
          contact?: string
          created_at?: string
          id?: string
          name?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_members: {
        Row: {
          commission_percentage: number
          created_at: string
          email: string | null
          id: string
          login_email: string | null
          role: Database["public"]["Enums"]["app_role"]
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          commission_percentage?: number
          created_at?: string
          email?: string | null
          id?: string
          login_email?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          tenant_id: string
          user_id: string
        }
        Update: {
          commission_percentage?: number
          created_at?: string
          email?: string | null
          id?: string
          login_email?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_members_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_plans: {
        Row: {
          created_at: string
          current_period_end: string | null
          id: string
          last_payment_at: string | null
          mp_customer_id: string | null
          plan: Database["public"]["Enums"]["plan_type"]
          status: Database["public"]["Enums"]["plan_status"]
          tenant_id: string
          trial_ends_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_period_end?: string | null
          id?: string
          last_payment_at?: string | null
          mp_customer_id?: string | null
          plan?: Database["public"]["Enums"]["plan_type"]
          status?: Database["public"]["Enums"]["plan_status"]
          tenant_id: string
          trial_ends_at?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          current_period_end?: string | null
          id?: string
          last_payment_at?: string | null
          mp_customer_id?: string | null
          plan?: Database["public"]["Enums"]["plan_type"]
          status?: Database["public"]["Enums"]["plan_status"]
          tenant_id?: string
          trial_ends_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_plans_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          active: boolean
          created_at: string
          id: string
          login_carousel_images: Json | null
          login_icon: string | null
          logo: string | null
          name: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          login_carousel_images?: Json | null
          login_icon?: string | null
          logo?: string | null
          name: string
          slug: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          login_carousel_images?: Json | null
          login_icon?: string | null
          logo?: string | null
          name?: string
          slug?: string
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
      webhook_events: {
        Row: {
          created_at: string
          error: string | null
          event_id: string | null
          event_type: string | null
          headers: Json | null
          id: string
          payload: Json | null
          processed: boolean
          signature_valid: boolean | null
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          event_id?: string | null
          event_type?: string | null
          headers?: Json | null
          id?: string
          payload?: Json | null
          processed?: boolean
          signature_valid?: boolean | null
          source?: string
        }
        Update: {
          created_at?: string
          error?: string | null
          event_id?: string | null
          event_type?: string | null
          headers?: Json | null
          id?: string
          payload?: Json | null
          processed?: boolean
          signature_valid?: boolean | null
          source?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acquire_print_host: {
        Args: { _device_id: string; _label?: string; _user_name?: string }
        Returns: boolean
      }
      audit_items_summary: { Args: { _items: Json }; Returns: Json }
      begin_print_job_dispatch: {
        Args: { _device_id: string; _job_id: string }
        Returns: boolean
      }
      cancel_print_jobs: { Args: { _ids?: string[] }; Returns: number }
      claim_print_job: {
        Args: { _claimed_by: string; _job_id: string }
        Returns: {
          attempts: number
          claimed_at: string | null
          claimed_by: string | null
          copies: number
          created_at: string
          created_by: string | null
          device_label: string | null
          dispatched_at: string | null
          error: string | null
          id: string
          kind: string
          paper_width: number | null
          payload: NonNullable<Json>
          printed_at: string | null
          printed_on: string | null
          status: string
          tenant_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "print_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_print_job_for_host: {
        Args: { _claimed_by: string; _device_id: string; _job_id: string }
        Returns: {
          attempts: number
          claimed_at: string | null
          claimed_by: string | null
          copies: number
          created_at: string
          created_by: string | null
          device_label: string | null
          dispatched_at: string | null
          error: string | null
          id: string
          kind: string
          paper_width: number | null
          payload: NonNullable<Json>
          printed_at: string | null
          printed_on: string | null
          status: string
          tenant_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "print_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      finalize_stale_printing_jobs: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      force_print_jobs: { Args: { _ids?: string[] }; Returns: number }
      get_all_superadmin_users: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          email: string
          id: string
          name: string
          phone: string
          role: string
          tenant_id: string
          tenant_name: string
          tenant_slug: string
        }[]
      }
      get_print_host_state: {
        Args: Record<PropertyKey, never>
        Returns: {
          age_ms: number
          device_id: string
          label: string
          last_seen_at: string
          user_name: string
        }[]
      }
      get_tenant_branding: {
        Args: { _slug: string }
        Returns: {
          id: string
          login_carousel_images: Json
          login_icon: string
          logo: string
          name: string
          slug: string
        }[]
      }
      get_user_tenant_id: { Args: Record<PropertyKey, never>; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_tenant_admin: { Args: { _user_id: string }; Returns: boolean }
      is_tenant_pro: { Args: { _tenant_id: string }; Returns: boolean }
      log_audit_event: {
        Args: {
          p_action: string
          p_details?: Json
          p_entity_id?: string
          p_entity_type: string
        }
        Returns: undefined
      }
      move_order_table: {
        Args: { _order_id: string; _to: number }
        Returns: boolean
      }
      purge_print_jobs: { Args: Record<PropertyKey, never>; Returns: undefined }
      purge_stale_failed_print_jobs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      release_table: {
        Args: { _number: number; _order_id: string }
        Returns: boolean
      }
      resolve_login_any: { Args: { _email: string }; Returns: string }
      resolve_tenant_login: {
        Args: { _email: string; _slug: string }
        Returns: string
      }
      sales_total: { Args: Record<PropertyKey, never>; Returns: number }
      save_order_items: {
        Args: { _items: Json; _order_id: string; _removed_ids?: string[] }
        Returns: Json
      }
      sync_linked_store_passwords: {
        Args: {
          _overwrite_existing?: boolean
          _source_tenant_id: string
          _target_tenant_id: string
        }
        Returns: number
      }
      sync_my_linked_store_password: {
        Args: { _target_slug: string }
        Returns: boolean
      }
      takeover_print_host: {
        Args: { _device_id: string; _label?: string; _user_name?: string }
        Returns: boolean
      }
      tenant_status: { Args: { _slug: string }; Returns: string }
      transfer_order_items: {
        Args: {
          _create_if_missing?: boolean
          _from_order: string
          _items?: Json
          _to_table: number
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "atendente" | "motoboy" | "superadmin"
      cash_movement_type: "entrada" | "saida"
      delivery_status: "pendente" | "pronto" | "finalizado"
      discount_type: "percentage" | "fixed"
      order_source:
        | "ifood"
        | "aiqfome"
        | "whatsapp"
        | "instagram"
        | "telefone"
        | "loja"
        | "outro"
      order_status:
        | "aberto"
        | "segurado"
        | "finalizado"
        | "cancelado"
        | "pronto"
      order_type: "balcao" | "mesa" | "delivery" | "retirada"
      payment_method: "pix" | "cartao" | "fiado" | "dinheiro"
      plan_status:
        | "active"
        | "expired"
        | "canceled"
        | "pending_payment"
        | "suspended"
      plan_type: "trial" | "pro_monthly" | "pro_yearly"
      product_type: "unit" | "weight"
      table_status: "available" | "occupied"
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
      app_role: ["admin", "atendente", "motoboy", "superadmin"],
      cash_movement_type: ["entrada", "saida"],
      delivery_status: ["pendente", "pronto", "finalizado"],
      discount_type: ["percentage", "fixed"],
      order_source: [
        "ifood",
        "aiqfome",
        "whatsapp",
        "instagram",
        "telefone",
        "loja",
        "outro",
      ],
      order_status: ["aberto", "segurado", "finalizado", "cancelado", "pronto"],
      order_type: ["balcao", "mesa", "delivery", "retirada"],
      payment_method: ["pix", "cartao", "fiado", "dinheiro"],
      plan_status: [
        "active",
        "expired",
        "canceled",
        "pending_payment",
        "suspended",
      ],
      plan_type: ["trial", "pro_monthly", "pro_yearly"],
      product_type: ["unit", "weight"],
      table_status: ["available", "occupied"],
    },
  },
} as const
