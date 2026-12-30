// GENERATED FILE. Do not edit by hand.
//
// Written by tools/db-types from supabase/migrations, in the shape that
// `supabase gen types --lang typescript` produces. After you add a
// migration, run `pnpm db:types` and commit the result. `pnpm test`
// fails while this file is stale.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      attention_items: {
        Row: {
          created_at: string;
          created_by: string | null;
          detail: Json;
          id: string;
          kind: Database['public']['Enums']['attention_kind'];
          recipe_id: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          summary: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          detail?: Json;
          id?: string;
          kind: Database['public']['Enums']['attention_kind'];
          recipe_id?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          summary: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          detail?: Json;
          id?: string;
          kind?: Database['public']['Enums']['attention_kind'];
          recipe_id?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          summary?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'attention_items_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'attention_items_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'attention_items_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'attention_items_resolved_by_fkey';
            columns: ['resolved_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      canonical_ingredients: {
        Row: {
          buy_as: Database['public']['Enums']['grocery_buy_as'] | null;
          created_at: string;
          food_group: Database['public']['Enums']['food_group'];
          grams_per_unit: Json;
          id: string;
          name: string;
          nutrient_ref: string | null;
          shelf_life_class: Database['public']['Enums']['shelf_life_class'];
          stock_lasts: Database['public']['Enums']['stock_lasts'];
          updated_at: string;
        };
        Insert: {
          buy_as?: Database['public']['Enums']['grocery_buy_as'] | null;
          created_at?: string;
          food_group?: Database['public']['Enums']['food_group'];
          grams_per_unit?: Json;
          id?: string;
          name: string;
          nutrient_ref?: string | null;
          shelf_life_class?: Database['public']['Enums']['shelf_life_class'];
          stock_lasts?: Database['public']['Enums']['stock_lasts'];
          updated_at?: string;
        };
        Update: {
          buy_as?: Database['public']['Enums']['grocery_buy_as'] | null;
          created_at?: string;
          food_group?: Database['public']['Enums']['food_group'];
          grams_per_unit?: Json;
          id?: string;
          name?: string;
          nutrient_ref?: string | null;
          shelf_life_class?: Database['public']['Enums']['shelf_life_class'];
          stock_lasts?: Database['public']['Enums']['stock_lasts'];
          updated_at?: string;
        };
        Relationships: [];
      };
      connector_usage: {
        Row: {
          last_used_at: string;
          user_id: string;
        };
        Insert: {
          last_used_at: string;
          user_id: string;
        };
        Update: {
          last_used_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'connector_usage_user_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      cooked_meals: {
        Row: {
          cooked_on: string;
          created_at: string;
          id: string;
          leftovers_frozen: boolean;
          plan_entry_id: string | null;
          recipe_id: string;
        };
        Insert: {
          cooked_on?: string;
          created_at?: string;
          id?: string;
          leftovers_frozen?: boolean;
          plan_entry_id?: string | null;
          recipe_id: string;
        };
        Update: {
          cooked_on?: string;
          created_at?: string;
          id?: string;
          leftovers_frozen?: boolean;
          plan_entry_id?: string | null;
          recipe_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'cooked_meals_plan_entry_id_fkey';
            columns: ['plan_entry_id'];
            isOneToOne: true;
            referencedRelation: 'plan_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'cooked_meals_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'cooked_meals_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      feedback: {
        Row: {
          app_version: string | null;
          body: string;
          created_at: string;
          created_by: string | null;
          id: string;
          issue_number: number | null;
          kind: Database['public']['Enums']['feedback_kind'];
          page_path: string;
          payload: Json | null;
          recipe_id: string | null;
          status: Database['public']['Enums']['feedback_status'];
        };
        Insert: {
          app_version?: string | null;
          body: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          issue_number?: number | null;
          kind?: Database['public']['Enums']['feedback_kind'];
          page_path: string;
          payload?: Json | null;
          recipe_id?: string | null;
          status?: Database['public']['Enums']['feedback_status'];
        };
        Update: {
          app_version?: string | null;
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          issue_number?: number | null;
          kind?: Database['public']['Enums']['feedback_kind'];
          page_path?: string;
          payload?: Json | null;
          recipe_id?: string | null;
          status?: Database['public']['Enums']['feedback_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'feedback_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'feedback_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'feedback_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      grocery_basket: {
        Row: {
          added_at: string;
          added_by: string | null;
          batch: number;
          id: string;
          recipe_id: string;
        };
        Insert: {
          added_at?: string;
          added_by?: string | null;
          batch?: number;
          id?: string;
          recipe_id: string;
        };
        Update: {
          added_at?: string;
          added_by?: string | null;
          batch?: number;
          id?: string;
          recipe_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'grocery_basket_added_by_fkey';
            columns: ['added_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'grocery_basket_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: true;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'grocery_basket_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: true;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      grocery_devices: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          last_pull_at: string | null;
          last_push_at: string | null;
          last_used_at: string | null;
          list_name: string | null;
          name: string;
          purpose: Database['public']['Enums']['device_purpose'];
          reported_list_name: string | null;
          reported_list_name_at: string | null;
          token_hash: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          last_pull_at?: string | null;
          last_push_at?: string | null;
          last_used_at?: string | null;
          list_name?: string | null;
          name: string;
          purpose: Database['public']['Enums']['device_purpose'];
          reported_list_name?: string | null;
          reported_list_name_at?: string | null;
          token_hash: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          last_pull_at?: string | null;
          last_push_at?: string | null;
          last_used_at?: string | null;
          list_name?: string | null;
          name?: string;
          purpose?: Database['public']['Enums']['device_purpose'];
          reported_list_name?: string | null;
          reported_list_name_at?: string | null;
          token_hash?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'grocery_devices_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      grocery_purchases: {
        Row: {
          canonical_ingredient_id: string | null;
          completed_at: string;
          completed_at_source: string;
          device_id: string | null;
          id: string;
          item_key: string;
          queue_id: string | null;
          recorded_at: string;
          title: string;
        };
        Insert: {
          canonical_ingredient_id?: string | null;
          completed_at: string;
          completed_at_source: string;
          device_id?: string | null;
          id?: string;
          item_key: string;
          queue_id?: string | null;
          recorded_at?: string;
          title: string;
        };
        Update: {
          canonical_ingredient_id?: string | null;
          completed_at?: string;
          completed_at_source?: string;
          device_id?: string | null;
          id?: string;
          item_key?: string;
          queue_id?: string | null;
          recorded_at?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'grocery_purchases_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'canonical_ingredients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'grocery_purchases_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'catalog_usage';
            referencedColumns: ['ingredient_id'];
          },
          {
            foreignKeyName: 'grocery_purchases_device_id_fkey';
            columns: ['device_id'];
            isOneToOne: false;
            referencedRelation: 'grocery_devices';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'grocery_purchases_queue_id_fkey';
            columns: ['queue_id'];
            isOneToOne: false;
            referencedRelation: 'grocery_queue';
            referencedColumns: ['id'];
          },
        ];
      };
      grocery_queue: {
        Row: {
          amount_text: string | null;
          amounts: Json;
          buy_as: Database['public']['Enums']['grocery_buy_as'] | null;
          canonical_ingredient_id: string | null;
          claimed_at: string | null;
          claimed_device_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          item_norm: string | null;
          last_seen_at: string | null;
          last_seen_title: string | null;
          list_name: string | null;
          reminder_id: string | null;
          status: Database['public']['Enums']['grocery_line_status'];
          status_at: string;
          title: string;
          url_path: string | null;
        };
        Insert: {
          amount_text?: string | null;
          amounts?: Json;
          buy_as?: Database['public']['Enums']['grocery_buy_as'] | null;
          canonical_ingredient_id?: string | null;
          claimed_at?: string | null;
          claimed_device_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          item_norm?: string | null;
          last_seen_at?: string | null;
          last_seen_title?: string | null;
          list_name?: string | null;
          reminder_id?: string | null;
          status?: Database['public']['Enums']['grocery_line_status'];
          status_at?: string;
          title: string;
          url_path?: string | null;
        };
        Update: {
          amount_text?: string | null;
          amounts?: Json;
          buy_as?: Database['public']['Enums']['grocery_buy_as'] | null;
          canonical_ingredient_id?: string | null;
          claimed_at?: string | null;
          claimed_device_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          item_norm?: string | null;
          last_seen_at?: string | null;
          last_seen_title?: string | null;
          list_name?: string | null;
          reminder_id?: string | null;
          status?: Database['public']['Enums']['grocery_line_status'];
          status_at?: string;
          title?: string;
          url_path?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'grocery_queue_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'canonical_ingredients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'grocery_queue_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'catalog_usage';
            referencedColumns: ['ingredient_id'];
          },
          {
            foreignKeyName: 'grocery_queue_claimed_device_id_fkey';
            columns: ['claimed_device_id'];
            isOneToOne: false;
            referencedRelation: 'grocery_devices';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'grocery_queue_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      grocery_queue_recipes: {
        Row: {
          queue_id: string;
          recipe_id: string;
        };
        Insert: {
          queue_id: string;
          recipe_id: string;
        };
        Update: {
          queue_id?: string;
          recipe_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'grocery_queue_recipes_queue_id_fkey';
            columns: ['queue_id'];
            isOneToOne: false;
            referencedRelation: 'grocery_queue';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'grocery_queue_recipes_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'grocery_queue_recipes_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      household_settings: {
        Row: {
          active_minutes_limit: number | null;
          adults: number | null;
          ask_leftovers: boolean;
          children: number | null;
          cooking_days: number[];
          created_at: string;
          id: boolean;
          min_servings: number | null;
          option_count: number;
          planning_day: number | null;
          recency_window_days: number;
          stock_check_days: number;
          stock_mode: Database['public']['Enums']['stock_mode'];
          timezone: string | null;
          timezone_source: string | null;
          updated_at: string;
        };
        Insert: {
          active_minutes_limit?: number | null;
          adults?: number | null;
          ask_leftovers?: boolean;
          children?: number | null;
          cooking_days?: number[];
          created_at?: string;
          id?: boolean;
          min_servings?: number | null;
          option_count?: number;
          planning_day?: number | null;
          recency_window_days?: number;
          stock_check_days?: number;
          stock_mode?: Database['public']['Enums']['stock_mode'];
          timezone?: string | null;
          timezone_source?: string | null;
          updated_at?: string;
        };
        Update: {
          active_minutes_limit?: number | null;
          adults?: number | null;
          ask_leftovers?: boolean;
          children?: number | null;
          cooking_days?: number[];
          created_at?: string;
          id?: boolean;
          min_servings?: number | null;
          option_count?: number;
          planning_day?: number | null;
          recency_window_days?: number;
          stock_check_days?: number;
          stock_mode?: Database['public']['Enums']['stock_mode'];
          timezone?: string | null;
          timezone_source?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      import_run_ingredients: {
        Row: {
          ingredient_id: string;
          run_id: string;
        };
        Insert: {
          ingredient_id: string;
          run_id: string;
        };
        Update: {
          ingredient_id?: string;
          run_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'import_run_ingredients_ingredient_id_fkey';
            columns: ['ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'canonical_ingredients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'import_run_ingredients_ingredient_id_fkey';
            columns: ['ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'catalog_usage';
            referencedColumns: ['ingredient_id'];
          },
          {
            foreignKeyName: 'import_run_ingredients_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'import_runs';
            referencedColumns: ['id'];
          },
        ];
      };
      import_run_recipes: {
        Row: {
          created_at: string;
          id: string;
          kind: string;
          last_run_id: string;
          recipe_id: string | null;
          run_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          kind: string;
          last_run_id: string;
          recipe_id?: string | null;
          run_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: string;
          last_run_id?: string;
          recipe_id?: string | null;
          run_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'import_run_recipes_last_run_id_fkey';
            columns: ['last_run_id'];
            isOneToOne: false;
            referencedRelation: 'import_runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'import_run_recipes_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'import_run_recipes_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'import_run_recipes_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'import_runs';
            referencedColumns: ['id'];
          },
        ];
      };
      import_runs: {
        Row: {
          check_count: number | null;
          created_at: string;
          created_by: string | null;
          done_count: number | null;
          failed_count: number | null;
          file_size: number | null;
          id: string;
          kept_count: number | null;
          label: string | null;
          pending_links: string[] | null;
          progress_at: string | null;
          removed_count: number | null;
          removed_ingredients: number | null;
          saved_count: number | null;
          source: string;
          state: string | null;
          step_at: string | null;
          step_token: string | null;
          total_count: number | null;
          undone_at: string | null;
          undone_by: string | null;
        };
        Insert: {
          check_count?: number | null;
          created_at?: string;
          created_by?: string | null;
          done_count?: number | null;
          failed_count?: number | null;
          file_size?: number | null;
          id?: string;
          kept_count?: number | null;
          label?: string | null;
          pending_links?: string[] | null;
          progress_at?: string | null;
          removed_count?: number | null;
          removed_ingredients?: number | null;
          saved_count?: number | null;
          source: string;
          state?: string | null;
          step_at?: string | null;
          step_token?: string | null;
          total_count?: number | null;
          undone_at?: string | null;
          undone_by?: string | null;
        };
        Update: {
          check_count?: number | null;
          created_at?: string;
          created_by?: string | null;
          done_count?: number | null;
          failed_count?: number | null;
          file_size?: number | null;
          id?: string;
          kept_count?: number | null;
          label?: string | null;
          pending_links?: string[] | null;
          progress_at?: string | null;
          removed_count?: number | null;
          removed_ingredients?: number | null;
          saved_count?: number | null;
          source?: string;
          state?: string | null;
          step_at?: string | null;
          step_token?: string | null;
          total_count?: number | null;
          undone_at?: string | null;
          undone_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'import_runs_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'import_runs_undone_by_fkey';
            columns: ['undone_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      ingredient_aliases: {
        Row: {
          alias: string;
          canonical_ingredient_id: string;
          created_at: string;
          id: string;
          updated_at: string;
        };
        Insert: {
          alias: string;
          canonical_ingredient_id: string;
          created_at?: string;
          id?: string;
          updated_at?: string;
        };
        Update: {
          alias?: string;
          canonical_ingredient_id?: string;
          created_at?: string;
          id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'ingredient_aliases_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'canonical_ingredients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ingredient_aliases_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'catalog_usage';
            referencedColumns: ['ingredient_id'];
          },
        ];
      };
      members: {
        Row: {
          created_at: string;
          display_name: string | null;
          role: Database['public']['Enums']['member_role'];
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          display_name?: string | null;
          role: Database['public']['Enums']['member_role'];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          role?: Database['public']['Enums']['member_role'];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'members_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      pantry_checks: {
        Row: {
          canonical_ingredient_id: string;
          checked_at: string;
          checked_by: string | null;
          id: string;
          level: Database['public']['Enums']['stock_level'];
        };
        Insert: {
          canonical_ingredient_id: string;
          checked_at?: string;
          checked_by?: string | null;
          id?: string;
          level: Database['public']['Enums']['stock_level'];
        };
        Update: {
          canonical_ingredient_id?: string;
          checked_at?: string;
          checked_by?: string | null;
          id?: string;
          level?: Database['public']['Enums']['stock_level'];
        };
        Relationships: [
          {
            foreignKeyName: 'pantry_checks_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'canonical_ingredients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pantry_checks_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'catalog_usage';
            referencedColumns: ['ingredient_id'];
          },
          {
            foreignKeyName: 'pantry_checks_checked_by_fkey';
            columns: ['checked_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      parse_corrections: {
        Row: {
          corrected: Json | null;
          created_at: string;
          created_by: string | null;
          created_on: string | null;
          exportable: boolean;
          flag_reasons: string[];
          id: string;
          kind: Database['public']['Enums']['correction_kind'];
          never_export: boolean;
          original_text: string;
          parsed: Json;
          parser_version: string;
          recipe_id: string | null;
          recipe_ingredient_id: string | null;
        };
        Insert: {
          corrected?: Json | null;
          created_at?: string;
          created_by?: string | null;
          created_on?: never;
          exportable?: boolean;
          flag_reasons?: string[];
          id?: string;
          kind: Database['public']['Enums']['correction_kind'];
          never_export?: boolean;
          original_text: string;
          parsed: Json;
          parser_version: string;
          recipe_id?: string | null;
          recipe_ingredient_id?: string | null;
        };
        Update: {
          corrected?: Json | null;
          created_at?: string;
          created_by?: string | null;
          created_on?: never;
          exportable?: boolean;
          flag_reasons?: string[];
          id?: string;
          kind?: Database['public']['Enums']['correction_kind'];
          never_export?: boolean;
          original_text?: string;
          parsed?: Json;
          parser_version?: string;
          recipe_id?: string | null;
          recipe_ingredient_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'parse_corrections_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'parse_corrections_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'parse_corrections_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'parse_corrections_recipe_ingredient_id_fkey';
            columns: ['recipe_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'lines_to_fix';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'parse_corrections_recipe_ingredient_id_fkey';
            columns: ['recipe_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_ingredients';
            referencedColumns: ['id'];
          },
        ];
      };
      plan_entries: {
        Row: {
          batch: number;
          created_at: string;
          id: string;
          is_extra: boolean | null;
          is_note: boolean | null;
          main_is_extra: boolean | null;
          main_is_note: boolean | null;
          meal_id: string | null;
          note: string | null;
          planned_on: string;
          recipe_id: string | null;
          slot: Database['public']['Enums']['plan_slot'];
          updated_at: string;
        };
        Insert: {
          batch?: number;
          created_at?: string;
          id?: string;
          is_extra?: never;
          is_note?: never;
          main_is_extra?: never;
          main_is_note?: never;
          meal_id?: string | null;
          note?: string | null;
          planned_on: string;
          recipe_id?: string | null;
          slot?: Database['public']['Enums']['plan_slot'];
          updated_at?: string;
        };
        Update: {
          batch?: number;
          created_at?: string;
          id?: string;
          is_extra?: never;
          is_note?: never;
          main_is_extra?: never;
          main_is_note?: never;
          meal_id?: string | null;
          note?: string | null;
          planned_on?: string;
          recipe_id?: string | null;
          slot?: Database['public']['Enums']['plan_slot'];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'plan_entries_meal_id_fkey';
            columns: ['meal_id', 'main_is_extra', 'main_is_note', 'planned_on', 'slot'];
            isOneToOne: false;
            referencedRelation: 'plan_entries';
            referencedColumns: ['id', 'is_extra', 'is_note', 'planned_on', 'slot'];
          },
          {
            foreignKeyName: 'plan_entries_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'plan_entries_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      preference_notes: {
        Row: {
          created_at: string;
          created_by: string | null;
          expires_on: string;
          id: string;
          note_text: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          expires_on: string;
          id?: string;
          note_text: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          expires_on?: string;
          id?: string;
          note_text?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'preference_notes_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      preferences: {
        Row: {
          active: boolean;
          canonical_ingredient_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          rule_text: string;
          rule_type: Database['public']['Enums']['preference_rule_type'] | null;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          canonical_ingredient_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          rule_text: string;
          rule_type?: Database['public']['Enums']['preference_rule_type'] | null;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          canonical_ingredient_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          rule_text?: string;
          rule_type?: Database['public']['Enums']['preference_rule_type'] | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'preferences_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'canonical_ingredients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'preferences_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'catalog_usage';
            referencedColumns: ['ingredient_id'];
          },
          {
            foreignKeyName: 'preferences_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      recipe_ingredients: {
        Row: {
          buy_as: Database['public']['Enums']['grocery_buy_as'] | null;
          canonical_ingredient_id: string | null;
          created_at: string;
          fixed_at: string | null;
          flag_only_unmatched: boolean;
          id: string;
          item: string | null;
          kind: string;
          needs_review: boolean;
          note: string | null;
          original_text: string;
          position: number;
          quantity: number | null;
          quantity_max: number | null;
          recipe_id: string;
          section: string | null;
          unit: string | null;
          updated_at: string;
        };
        Insert: {
          buy_as?: Database['public']['Enums']['grocery_buy_as'] | null;
          canonical_ingredient_id?: string | null;
          created_at?: string;
          fixed_at?: string | null;
          flag_only_unmatched?: boolean;
          id?: string;
          item?: string | null;
          kind?: string;
          needs_review?: boolean;
          note?: string | null;
          original_text: string;
          position: number;
          quantity?: number | null;
          quantity_max?: number | null;
          recipe_id: string;
          section?: string | null;
          unit?: string | null;
          updated_at?: string;
        };
        Update: {
          buy_as?: Database['public']['Enums']['grocery_buy_as'] | null;
          canonical_ingredient_id?: string | null;
          created_at?: string;
          fixed_at?: string | null;
          flag_only_unmatched?: boolean;
          id?: string;
          item?: string | null;
          kind?: string;
          needs_review?: boolean;
          note?: string | null;
          original_text?: string;
          position?: number;
          quantity?: number | null;
          quantity_max?: number | null;
          recipe_id?: string;
          section?: string | null;
          unit?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'recipe_ingredients_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'canonical_ingredients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'recipe_ingredients_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'catalog_usage';
            referencedColumns: ['ingredient_id'];
          },
          {
            foreignKeyName: 'recipe_ingredients_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'recipe_ingredients_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      recipe_share_links: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          recipe_id: string;
          revoked_at: string | null;
          token_hash: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          recipe_id: string;
          revoked_at?: string | null;
          token_hash: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          recipe_id?: string;
          revoked_at?: string | null;
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'recipe_share_links_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'recipe_share_links_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'recipe_share_links_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      recipe_sources: {
        Row: {
          captured_at: string;
          content: string;
          recipe_id: string;
          source_kind: string;
          source_url: string | null;
        };
        Insert: {
          captured_at?: string;
          content: string;
          recipe_id: string;
          source_kind: string;
          source_url?: string | null;
        };
        Update: {
          captured_at?: string;
          content?: string;
          recipe_id?: string;
          source_kind?: string;
          source_url?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'recipe_sources_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: true;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'recipe_sources_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: true;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      recipes: {
        Row: {
          active_minutes: number | null;
          courses: Database['public']['Enums']['recipe_course'][];
          created_at: string;
          edited_at: string | null;
          exclude_from_fixtures: boolean;
          id: string;
          image_path: string | null;
          notes: string | null;
          picture_wanted_at: string | null;
          reviewed_at: string | null;
          role: Database['public']['Enums']['recipe_role'];
          servings: number | null;
          source_name: string | null;
          source_url: string | null;
          status: Database['public']['Enums']['recipe_status'];
          steps: string[];
          tags: string[];
          title: string;
          unattended_minutes: number | null;
          updated_at: string;
        };
        Insert: {
          active_minutes?: number | null;
          courses?: Database['public']['Enums']['recipe_course'][];
          created_at?: string;
          edited_at?: string | null;
          exclude_from_fixtures?: boolean;
          id?: string;
          image_path?: string | null;
          notes?: string | null;
          picture_wanted_at?: string | null;
          reviewed_at?: string | null;
          role?: Database['public']['Enums']['recipe_role'];
          servings?: number | null;
          source_name?: string | null;
          source_url?: string | null;
          status?: Database['public']['Enums']['recipe_status'];
          steps?: string[];
          tags?: string[];
          title: string;
          unattended_minutes?: number | null;
          updated_at?: string;
        };
        Update: {
          active_minutes?: number | null;
          courses?: Database['public']['Enums']['recipe_course'][];
          created_at?: string;
          edited_at?: string | null;
          exclude_from_fixtures?: boolean;
          id?: string;
          image_path?: string | null;
          notes?: string | null;
          picture_wanted_at?: string | null;
          reviewed_at?: string | null;
          role?: Database['public']['Enums']['recipe_role'];
          servings?: number | null;
          source_name?: string | null;
          source_url?: string | null;
          status?: Database['public']['Enums']['recipe_status'];
          steps?: string[];
          tags?: string[];
          title?: string;
          unattended_minutes?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      recipes_rate_limits: {
        Row: {
          device_id: string;
          request_count: number;
          window_start: string;
        };
        Insert: {
          device_id: string;
          request_count: number;
          window_start: string;
        };
        Update: {
          device_id?: string;
          request_count?: number;
          window_start?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'recipes_rate_limits_device_id_fkey';
            columns: ['device_id'];
            isOneToOne: true;
            referencedRelation: 'grocery_devices';
            referencedColumns: ['id'];
          },
        ];
      };
      share_lookup_limits: {
        Row: {
          bucket: string;
          failures: number;
          window_start: string;
        };
        Insert: {
          bucket: string;
          failures: number;
          window_start: string;
        };
        Update: {
          bucket?: string;
          failures?: number;
          window_start?: string;
        };
        Relationships: [];
      };
      starter_aliases: {
        Row: {
          alias: string;
          ingredient_name: string;
        };
        Insert: {
          alias: string;
          ingredient_name: string;
        };
        Update: {
          alias?: string;
          ingredient_name?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'starter_aliases_ingredient_name_fkey';
            columns: ['ingredient_name'];
            isOneToOne: false;
            referencedRelation: 'starter_catalog';
            referencedColumns: ['name'];
          },
        ];
      };
      starter_catalog: {
        Row: {
          buy_as: Database['public']['Enums']['grocery_buy_as'] | null;
          food_group: Database['public']['Enums']['food_group'];
          grams_per_unit: Json;
          name: string;
          shelf_life_class: Database['public']['Enums']['shelf_life_class'];
        };
        Insert: {
          buy_as?: Database['public']['Enums']['grocery_buy_as'] | null;
          food_group: Database['public']['Enums']['food_group'];
          grams_per_unit?: Json;
          name: string;
          shelf_life_class: Database['public']['Enums']['shelf_life_class'];
        };
        Update: {
          buy_as?: Database['public']['Enums']['grocery_buy_as'] | null;
          food_group?: Database['public']['Enums']['food_group'];
          grams_per_unit?: Json;
          name?: string;
          shelf_life_class?: Database['public']['Enums']['shelf_life_class'];
        };
        Relationships: [];
      };
    };
    Views: {
      active_preference_notes: {
        Row: {
          created_at: string | null;
          created_by: string | null;
          expires_on: string | null;
          id: string | null;
          note_text: string | null;
          updated_at: string | null;
        };
        Insert: {
          created_at?: string | null;
          created_by?: string | null;
          expires_on?: string | null;
          id?: string | null;
          note_text?: string | null;
          updated_at?: string | null;
        };
        Update: {
          created_at?: string | null;
          created_by?: string | null;
          expires_on?: string | null;
          id?: string | null;
          note_text?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'preference_notes_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      attention_summary: {
        Row: {
          flagged_lines: number | null;
          open_items: number | null;
          recipes_missing_parts: number | null;
          recipes_needing_check: number | null;
          recipes_with_flagged_lines: number | null;
          recipes_with_lines_to_fix: number | null;
          unmatched_wordings: number | null;
        };
        Relationships: [];
      };
      catalog_usage: {
        Row: {
          aliases: number | null;
          ingredient_id: string | null;
          preferences: number | null;
          purchases: number | null;
          queue_rows: number | null;
          recipe_lines: number | null;
          recipes: number | null;
          unused: boolean | null;
        };
        Relationships: [];
      };
      fixture_export_lines: {
        Row: {
          corrected: Json | null;
          created_on: string | null;
          flag_reasons: string[] | null;
          kind: Database['public']['Enums']['correction_kind'] | null;
          original_text: string | null;
          parsed: Json | null;
          parser_version: string | null;
        };
        Insert: {
          corrected?: Json | null;
          created_on?: string | null;
          flag_reasons?: string[] | null;
          kind?: Database['public']['Enums']['correction_kind'] | null;
          original_text?: string | null;
          parsed?: Json | null;
          parser_version?: string | null;
        };
        Update: {
          corrected?: Json | null;
          created_on?: string | null;
          flag_reasons?: string[] | null;
          kind?: Database['public']['Enums']['correction_kind'] | null;
          original_text?: string | null;
          parsed?: Json | null;
          parser_version?: string | null;
        };
        Relationships: [];
      };
      lines_to_fix: {
        Row: {
          canonical_ingredient_id: string | null;
          id: string | null;
          note: string | null;
          original_text: string | null;
          position: number | null;
          quantity: number | null;
          quantity_max: number | null;
          recipe_id: string | null;
          unit: string | null;
        };
        Insert: {
          canonical_ingredient_id?: string | null;
          id?: string | null;
          note?: string | null;
          original_text?: string | null;
          position?: number | null;
          quantity?: number | null;
          quantity_max?: number | null;
          recipe_id?: string | null;
          unit?: string | null;
        };
        Update: {
          canonical_ingredient_id?: string | null;
          id?: string | null;
          note?: string | null;
          original_text?: string | null;
          position?: number | null;
          quantity?: number | null;
          quantity_max?: number | null;
          recipe_id?: string | null;
          unit?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'recipe_ingredients_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'canonical_ingredients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'recipe_ingredients_canonical_ingredient_id_fkey';
            columns: ['canonical_ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'catalog_usage';
            referencedColumns: ['ingredient_id'];
          },
          {
            foreignKeyName: 'recipe_ingredients_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'recipe_ingredients_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      recipe_cook_stats: {
        Row: {
          cook_count: number | null;
          last_cooked_on: string | null;
          recipe_id: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'cooked_meals_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipe_list';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'cooked_meals_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      recipe_list: {
        Row: {
          active_minutes: number | null;
          courses: Database['public']['Enums']['recipe_course'][] | null;
          created_at: string | null;
          id: string | null;
          image_path: string | null;
          missing_ingredients: boolean | null;
          missing_steps: boolean | null;
          needs_review: boolean | null;
          reviewed_at: string | null;
          role: Database['public']['Enums']['recipe_role'] | null;
          search_text: string | null;
          source_kind: string | null;
          status: Database['public']['Enums']['recipe_status'] | null;
          tags: string[] | null;
          title: string | null;
          unattended_minutes: number | null;
          unmatched_only: boolean | null;
          updated_at: string | null;
        };
        Insert: {
          active_minutes?: number | null;
          courses?: Database['public']['Enums']['recipe_course'][] | null;
          created_at?: string | null;
          id?: string | null;
          image_path?: string | null;
          missing_ingredients?: never;
          missing_steps?: never;
          needs_review?: never;
          reviewed_at?: string | null;
          role?: Database['public']['Enums']['recipe_role'] | null;
          search_text?: never;
          source_kind?: never;
          status?: Database['public']['Enums']['recipe_status'] | null;
          tags?: string[] | null;
          title?: string | null;
          unattended_minutes?: number | null;
          unmatched_only?: never;
          updated_at?: string | null;
        };
        Update: {
          active_minutes?: number | null;
          courses?: Database['public']['Enums']['recipe_course'][] | null;
          created_at?: string | null;
          id?: string | null;
          image_path?: string | null;
          missing_ingredients?: never;
          missing_steps?: never;
          needs_review?: never;
          reviewed_at?: string | null;
          role?: Database['public']['Enums']['recipe_role'] | null;
          search_text?: never;
          source_kind?: never;
          status?: Database['public']['Enums']['recipe_status'] | null;
          tags?: string[] | null;
          title?: string | null;
          unattended_minutes?: number | null;
          unmatched_only?: never;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      unmatched_wordings: {
        Row: {
          item: string | null;
          line_id: string | null;
          lines: number | null;
          recipes: number | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      add_member_by_email: {
        Args: {
          member_display_name?: string;
          member_email: string;
          member_role: Database['public']['Enums']['member_role'];
        };
        Returns: string;
      };
      can_claim_first_admin: { Args: never; Returns: boolean };
      claim_first_admin: { Args: never; Returns: undefined };
      claim_import_step: {
        Args: {
          p_run_id: string;
          p_source: string;
          p_token: string;
        };
        Returns: boolean;
      };
      connector_create_recipe: {
        Args: {
          ingredients: Json;
          recipe: Json;
        };
        Returns: string;
      };
      connector_status: { Args: never; Returns: string };
      connector_touch: { Args: never; Returns: undefined };
      connector_update_recipes: {
        Args: {
          changes: Json;
        };
        Returns: Json;
      };
      correction_context_reasons: {
        Args: {
          correction: Json;
        };
        Returns: string[];
      };
      create_catalog_ingredients: {
        Args: {
          items: Json;
        };
        Returns: Json;
      };
      create_ingredient_for_line: {
        Args: {
          add_alias: string;
          correction: Json;
          ingredient: Json;
          line_id: string;
        };
        Returns: Json;
      };
      create_recipe_share_link: {
        Args: {
          recipe: string;
          token_hash: string;
        };
        Returns: string;
      };
      current_member_role: { Args: never; Returns: Database['public']['Enums']['member_role'] };
      delete_unused_catalog_entry: {
        Args: {
          p_id: string;
        };
        Returns: undefined;
      };
      fix_ingredient_line: {
        Args: {
          correction: Json;
          line_id: string;
          reading: Json;
        };
        Returns: undefined;
      };
      fix_lines_batch: {
        Args: {
          fixes: Json;
        };
        Returns: number;
      };
      grocery_basket_send: {
        Args: {
          p_basket_batches: number[];
          p_basket_ids: string[];
          p_lines: Json;
        };
        Returns: Json;
      };
      grocery_format_notes: {
        Args: {
          p_titles: string[];
        };
        Returns: string;
      };
      grocery_last_sync: { Args: never; Returns: { last_pull_at: string; last_push_at: string }[] };
      grocery_queue_send: {
        Args: {
          p_lines: Json;
        };
        Returns: Json;
      };
      grocery_sync_device: {
        Args: {
          device_token_hash: string;
        };
        Returns: string;
      };
      grocery_sync_pull_v2: {
        Args: {
          p_max_items?: number;
          p_token_hash: string;
        };
        Returns: Json;
      };
      grocery_sync_push_v2: {
        Args: {
          p_delivered: Json;
          p_items: Json;
          p_list: string;
          p_token_hash: string;
        };
        Returns: Json;
      };
      household_today: { Args: never; Returns: string };
      import_run_preview: {
        Args: {
          p_include?: string[];
          p_run_id: string;
        };
        Returns: Json;
      };
      import_run_removable_ingredients: {
        Args: {
          p_delete: string[];
          p_run_id: string;
        };
        Returns: string[];
      };
      import_run_state: {
        Args: {
          p_run_id: string;
        };
        Returns: { recipe_id: string; state: string; title: string }[];
      };
      is_course_set: {
        Args: {
          courses: Database['public']['Enums']['recipe_course'][];
        };
        Returns: boolean;
      };
      is_tag_set: {
        Args: {
          tags: string[];
        };
        Returns: boolean;
      };
      is_weekday_set: {
        Args: {
          days: number[];
        };
        Returns: boolean;
      };
      make_line_ingredient: {
        Args: {
          line_id: string;
          line_item: string;
        };
        Returns: undefined;
      };
      mark_lines_not_ingredient: {
        Args: {
          corrections: Json;
          line_ids: string[];
          only_to_fix?: boolean;
        };
        Returns: number;
      };
      match_ingredient_line: {
        Args: {
          add_alias: string;
          correction: Json;
          kind: Database['public']['Enums']['correction_kind'];
          line_id: string;
          new_canonical_id: string;
        };
        Returns: Json;
      };
      recipe_is_edited: {
        Args: {
          p_recipe_id: string;
        };
        Returns: boolean;
      };
      recipes_ask_replace: {
        Args: {
          device_token_hash: string;
          page_hash?: string;
          recipe_id: string;
          source_urls: string[];
        };
        Returns: Json;
      };
      recipes_begin: {
        Args: {
          device_token_hash: string;
          source_urls: string[];
        };
        Returns: Json;
      };
      recipes_catalog: {
        Args: {
          device_token_hash: string;
        };
        Returns: Json;
      };
      recipes_device: {
        Args: {
          device_token_hash: string;
        };
        Returns: string;
      };
      recipes_file_replace_item: {
        Args: {
          p_page_hash?: string;
          p_recipe_id: string;
          p_url: string;
        };
        Returns: string;
      };
      recipes_record_failure: {
        Args: {
          caption?: string;
          device_token_hash: string;
          reason: string;
          shared_text?: string;
          summary: string;
          url: string;
        };
        Returns: Json;
      };
      recipes_record_import: {
        Args: {
          device_token_hash: string;
          recipe_id: string;
        };
        Returns: undefined;
      };
      recipes_replace_recipe: {
        Args: {
          device_token_hash: string;
          ingredients: Json;
          recipe: Json;
          recipe_id: string;
          source_content?: string;
          source_url?: string;
          source_urls: string[];
        };
        Returns: Json;
      };
      recipes_save_recipe: {
        Args: {
          device_token_hash: string;
          ingredients: Json;
          partial?: boolean;
          recipe: Json;
        };
        Returns: Json;
      };
      recipes_save_source: {
        Args: {
          content: string;
          device_token_hash: string;
          recipe_id: string;
          source_url: string;
        };
        Returns: undefined;
      };
      record_import_batch: {
        Args: {
          p_created: string[];
          p_label: string;
          p_replaced: string[];
          p_run_id: string;
          p_source: string;
        };
        Returns: undefined;
      };
      record_line_correction: {
        Args: {
          corrected: Json;
          flag_reasons: string[];
          kind: Database['public']['Enums']['correction_kind'];
          line_id: string;
          parsed: Json;
          parser_version: string;
        };
        Returns: undefined;
      };
      release_import_step: {
        Args: {
          p_run_id: string;
          p_token: string;
        };
        Returns: undefined;
      };
      report_import_progress: {
        Args: {
          p_check: number;
          p_failed: number;
          p_from: number;
          p_run_id: string;
          p_saved: number;
          p_to: number;
        };
        Returns: undefined;
      };
      reset_household_data: {
        Args: {
          p_reset_catalog?: boolean;
        };
        Returns: Json;
      };
      resolve_ingredient_line: {
        Args: {
          add_alias?: string;
          line_id: string;
          new_canonical_id: string;
        };
        Returns: undefined;
      };
      revoke_recipe_share_link: {
        Args: {
          recipe: string;
        };
        Returns: boolean;
      };
      save_recipe: {
        Args: {
          ingredients: Json;
          recipe: Json;
        };
        Returns: string;
      };
      save_recipe_recording_edits: {
        Args: {
          edits: Json;
          ingredients: Json;
          recipe: Json;
        };
        Returns: string;
      };
      save_recipe_source: {
        Args: {
          p_content: string;
          p_kind: string;
          p_recipe_id: string;
          p_url: string;
        };
        Returns: undefined;
      };
      set_recipes_status: {
        Args: {
          new_status: Database['public']['Enums']['recipe_status'];
          recipe_ids: string[];
        };
        Returns: number;
      };
      set_recipes_tag: {
        Args: {
          present: boolean;
          recipe_ids: string[];
          tag: string;
        };
        Returns: number;
      };
      shared_recipe: {
        Args: {
          client_ip?: string;
          token_hash: string;
        };
        Returns: Json;
      };
      split_ingredient_lines: {
        Args: {
          splits: Json;
        };
        Returns: number;
      };
      start_import_run: {
        Args: {
          p_done: number;
          p_file_size: number;
          p_links: string[];
          p_run_id: string;
          p_source: string;
          p_total: number;
        };
        Returns: undefined;
      };
      stop_import_run: {
        Args: {
          p_run_id: string;
        };
        Returns: undefined;
      };
      undo_import_run: {
        Args: {
          p_include?: string[];
          p_run_id: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      attention_kind:
        'import_failed' | 'recipe_incomplete' | 'grocery_unmapped' | 'other' | 'import_again';
      correction_kind:
        | 'confirmed_right'
        | 'fixed_reading'
        | 'matched_ingredient'
        | 'new_ingredient'
        | 'reported_wrong'
        | 'line_edited';
      device_purpose: 'sync' | 'recipes';
      feedback_kind: 'general' | 'import_problem' | 'import_fixes';
      feedback_status: 'new' | 'triaged' | 'dismissed';
      food_group:
        | 'vegetable'
        | 'fruit'
        | 'grain'
        | 'protein'
        | 'dairy'
        | 'legume'
        | 'nut_seed'
        | 'fat_oil'
        | 'herb_spice'
        | 'sweetener'
        | 'condiment'
        | 'beverage'
        | 'other';
      grocery_buy_as: 'pantry' | 'whole' | 'measured';
      grocery_line_status: 'pending' | 'claimed' | 'on_list' | 'bought' | 'removed';
      member_role: 'admin' | 'editor';
      plan_slot: 'prep_session' | 'weeknight_meal' | 'leftovers' | 'frozen';
      preference_rule_type: 'reduce' | 'avoid_as_main';
      recipe_course:
        'main' | 'side' | 'dessert' | 'breakfast' | 'baking' | 'snack' | 'drink' | 'component';
      recipe_role: 'prep' | 'quick' | 'either';
      recipe_status: 'to_try' | 'keep' | 'retired';
      shelf_life_class: 'staple' | 'long_life' | 'perishable';
      stock_lasts: 'fast' | 'normal' | 'slow';
      stock_level: 'plenty' | 'some' | 'low' | 'out';
      stock_mode: 'smart' | 'always' | 'never';
    };
    CompositeTypes: { [_ in never]: never };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals['public'];

export type Tables<TableName extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])> =
  (DefaultSchema['Tables'] & DefaultSchema['Views'])[TableName] extends { Row: infer R }
    ? R
    : never;

export type TablesInsert<TableName extends keyof DefaultSchema['Tables']> =
  DefaultSchema['Tables'][TableName] extends { Insert: infer I } ? I : never;

export type TablesUpdate<TableName extends keyof DefaultSchema['Tables']> =
  DefaultSchema['Tables'][TableName] extends { Update: infer U } ? U : never;

export type Enums<EnumName extends keyof DefaultSchema['Enums']> = DefaultSchema['Enums'][EnumName];

export type CompositeTypes<TypeName extends keyof DefaultSchema['CompositeTypes']> =
  DefaultSchema['CompositeTypes'][TypeName];

export const Constants = {
  public: {
    Enums: {
      attention_kind: [
        'import_failed',
        'recipe_incomplete',
        'grocery_unmapped',
        'other',
        'import_again',
      ],
      correction_kind: [
        'confirmed_right',
        'fixed_reading',
        'matched_ingredient',
        'new_ingredient',
        'reported_wrong',
        'line_edited',
      ],
      device_purpose: ['sync', 'recipes'],
      feedback_kind: ['general', 'import_problem', 'import_fixes'],
      feedback_status: ['new', 'triaged', 'dismissed'],
      food_group: [
        'vegetable',
        'fruit',
        'grain',
        'protein',
        'dairy',
        'legume',
        'nut_seed',
        'fat_oil',
        'herb_spice',
        'sweetener',
        'condiment',
        'beverage',
        'other',
      ],
      grocery_buy_as: ['pantry', 'whole', 'measured'],
      grocery_line_status: ['pending', 'claimed', 'on_list', 'bought', 'removed'],
      member_role: ['admin', 'editor'],
      plan_slot: ['prep_session', 'weeknight_meal', 'leftovers', 'frozen'],
      preference_rule_type: ['reduce', 'avoid_as_main'],
      recipe_course: [
        'main',
        'side',
        'dessert',
        'breakfast',
        'baking',
        'snack',
        'drink',
        'component',
      ],
      recipe_role: ['prep', 'quick', 'either'],
      recipe_status: ['to_try', 'keep', 'retired'],
      shelf_life_class: ['staple', 'long_life', 'perishable'],
      stock_lasts: ['fast', 'normal', 'slow'],
      stock_level: ['plenty', 'some', 'low', 'out'],
      stock_mode: ['smart', 'always', 'never'],
    },
  },
} as const;
