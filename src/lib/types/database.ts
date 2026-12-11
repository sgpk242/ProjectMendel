/**
 * Database types for the Mendel schema.
 *
 * Shaped like the output of `supabase gen types typescript` so it can be
 * replaced wholesale by `npm run db:types` once the migrations are applied to a
 * live project. Regenerate rather than hand-edit after any schema change.
 *
 * Two things the generator does that are worth knowing:
 *  - `vector(1024)` columns surface as plain `string` (PostgREST serializes
 *    them as a JSON-array literal). `src/lib/embedding.ts` — not this file,
 *    since codegen would drop it — has the `toVector`/`fromVector` helpers
 *    that convert at the insert/read boundary.
 *  - Generated columns (`sources.fts`) are readable but never writable, so they
 *    appear in Row and are absent from Insert/Update.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      sources: {
        Row: {
          id: string;
          user_id: string;
          url: string;
          url_canonical: string;
          content_hash: string | null;
          title: string | null;
          author: string | null;
          publication: string | null;
          published_date: string | null;
          captured_at: string;
          updated_at: string;
          full_text: string | null;
          summary: string | null;
          word_count: number | null;
          reading_time_minutes: number | null;
          interest_rating: number | null;
          user_note: string | null;
          source_type: Database['public']['Enums']['source_type'];
          status: Database['public']['Enums']['source_status'];
          ingest_status: Database['public']['Enums']['ingest_status'];
          ingest_error: string | null;
          ingest_attempts: number;
          source_embedding: string | null;
          embedding_model: string | null;
          classification_truncated: boolean;
          compounds_status: Database['public']['Enums']['compound_status'] | null;
          compounds_error: string | null;
          /** Generated column — readable, never writable. */
          fts: unknown | null;
          signal_type: Database['public']['Enums']['feed_signal'] | null;
          signal_note: string | null;
          production_status: Database['public']['Enums']['compound_status'] | null;
          production_error: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          url: string;
          url_canonical: string;
          content_hash?: string | null;
          title?: string | null;
          author?: string | null;
          publication?: string | null;
          published_date?: string | null;
          captured_at?: string;
          updated_at?: string;
          full_text?: string | null;
          summary?: string | null;
          word_count?: number | null;
          reading_time_minutes?: number | null;
          interest_rating?: number | null;
          user_note?: string | null;
          source_type?: Database['public']['Enums']['source_type'];
          status?: Database['public']['Enums']['source_status'];
          ingest_status?: Database['public']['Enums']['ingest_status'];
          ingest_error?: string | null;
          ingest_attempts?: number;
          source_embedding?: string | null;
          embedding_model?: string | null;
          classification_truncated?: boolean;
          compounds_status?: Database['public']['Enums']['compound_status'] | null;
          compounds_error?: string | null;
          signal_type?: Database['public']['Enums']['feed_signal'] | null;
          signal_note?: string | null;
          production_status?: Database['public']['Enums']['compound_status'] | null;
          production_error?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          url?: string;
          url_canonical?: string;
          content_hash?: string | null;
          title?: string | null;
          author?: string | null;
          publication?: string | null;
          published_date?: string | null;
          captured_at?: string;
          updated_at?: string;
          full_text?: string | null;
          summary?: string | null;
          word_count?: number | null;
          reading_time_minutes?: number | null;
          interest_rating?: number | null;
          user_note?: string | null;
          source_type?: Database['public']['Enums']['source_type'];
          status?: Database['public']['Enums']['source_status'];
          ingest_status?: Database['public']['Enums']['ingest_status'];
          ingest_error?: string | null;
          ingest_attempts?: number;
          source_embedding?: string | null;
          embedding_model?: string | null;
          classification_truncated?: boolean;
          compounds_status?: Database['public']['Enums']['compound_status'] | null;
          compounds_error?: string | null;
          signal_type?: Database['public']['Enums']['feed_signal'] | null;
          signal_note?: string | null;
          production_status?: Database['public']['Enums']['compound_status'] | null;
          production_error?: string | null;
        };
        Relationships: [];
      };

      topics: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          category: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          category?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          category?: string | null;
        };
        Relationships: [];
      };

      source_topics: {
        Row: {
          source_id: string;
          topic_id: string;
          relevance_score: number | null;
        };
        Insert: {
          source_id: string;
          topic_id: string;
          relevance_score?: number | null;
        };
        Update: {
          source_id?: string;
          topic_id?: string;
          relevance_score?: number | null;
        };
        Relationships: [];
      };

      chunks: {
        Row: {
          id: string;
          source_id: string;
          user_id: string;
          chunk_index: number;
          content: string;
          start_char: number | null;
          end_char: number | null;
          token_count: number | null;
          embedding: string;
          embedding_model: string;
        };
        Insert: {
          id?: string;
          source_id: string;
          user_id: string;
          chunk_index: number;
          content: string;
          start_char?: number | null;
          end_char?: number | null;
          token_count?: number | null;
          embedding: string;
          embedding_model?: string;
        };
        Update: {
          id?: string;
          source_id?: string;
          user_id?: string;
          chunk_index?: number;
          content?: string;
          start_char?: number | null;
          end_char?: number | null;
          token_count?: number | null;
          embedding?: string;
          embedding_model?: string;
        };
        Relationships: [];
      };

      source_similarities: {
        Row: {
          id: string;
          user_id: string;
          source_a_id: string;
          source_b_id: string;
          similarity_score: number;
          relationship_type: Database['public']['Enums']['similarity_type'];
          detected_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          source_a_id: string;
          source_b_id: string;
          similarity_score: number;
          relationship_type?: Database['public']['Enums']['similarity_type'];
          detected_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          source_a_id?: string;
          source_b_id?: string;
          similarity_score?: number;
          relationship_type?: Database['public']['Enums']['similarity_type'];
          detected_at?: string;
        };
        Relationships: [];
      };

      collections: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          description: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          description?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          description?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };

      collection_sources: {
        Row: {
          collection_id: string;
          source_id: string;
          added_at: string;
        };
        Insert: {
          collection_id: string;
          source_id: string;
          added_at?: string;
        };
        Update: {
          collection_id?: string;
          source_id?: string;
          added_at?: string;
        };
        Relationships: [];
      };

      funding_opportunities: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          organization: string | null;
          amount: string | null;
          deadline: string | null;
          url: string | null;
          notes: string | null;
          status: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          organization?: string | null;
          amount?: string | null;
          deadline?: string | null;
          url?: string | null;
          notes?: string | null;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          organization?: string | null;
          amount?: string | null;
          deadline?: string | null;
          url?: string | null;
          notes?: string | null;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };

      product_ideas: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          description: string | null;
          interest_rating: number | null;
          notes: string | null;
          reference_extract: string | null;
          reference_url: string | null;
          pubchem_cid: number | null;
          canonical_name: string | null;
          synonyms: string[];
          market: Database['public']['Enums']['compound_market'] | null;
          reference_source: string | null;
          molecule_class: Database['public']['Enums']['molecule_class'] | null;
          product_name_pinned: boolean;
          research_status: Database['public']['Enums']['compound_status'] | null;
          research_error: string | null;
          researched_at: string | null;
          classified_at: string | null;
          category_checked_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          description?: string | null;
          interest_rating?: number | null;
          notes?: string | null;
          reference_extract?: string | null;
          reference_url?: string | null;
          pubchem_cid?: number | null;
          canonical_name?: string | null;
          synonyms?: string[];
          market?: Database['public']['Enums']['compound_market'] | null;
          reference_source?: string | null;
          molecule_class?: Database['public']['Enums']['molecule_class'] | null;
          product_name_pinned?: boolean;
          research_status?: Database['public']['Enums']['compound_status'] | null;
          research_error?: string | null;
          researched_at?: string | null;
          classified_at?: string | null;
          category_checked_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          description?: string | null;
          interest_rating?: number | null;
          notes?: string | null;
          reference_extract?: string | null;
          reference_url?: string | null;
          pubchem_cid?: number | null;
          canonical_name?: string | null;
          synonyms?: string[];
          market?: Database['public']['Enums']['compound_market'] | null;
          reference_source?: string | null;
          molecule_class?: Database['public']['Enums']['molecule_class'] | null;
          product_name_pinned?: boolean;
          research_status?: Database['public']['Enums']['compound_status'] | null;
          research_error?: string | null;
          researched_at?: string | null;
          classified_at?: string | null;
          category_checked_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };

      product_aliases: {
        Row: {
          id: string;
          user_id: string;
          product_idea_id: string;
          alias: string;
          alias_normalized: string;
          kind: Database['public']['Enums']['alias_kind'];
          first_source_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          product_idea_id: string;
          alias: string;
          alias_normalized: string;
          kind: Database['public']['Enums']['alias_kind'];
          first_source_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          product_idea_id?: string;
          alias?: string;
          alias_normalized?: string;
          kind?: Database['public']['Enums']['alias_kind'];
          first_source_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };

      companies: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          name_normalized: string;
          website: string | null;
          created_at: string;
          followed_at: string | null;
          description: string | null;
          headquarters: string | null;
          profile_evidence: Json;
          profile_status: 'pending' | 'running' | 'complete' | 'failed' | null;
          profile_notes: string | null;
          profile_error: string | null;
          profiled_at: string | null;
          suggested_newsroom_url: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          name_normalized: string;
          website?: string | null;
          created_at?: string;
          followed_at?: string | null;
          description?: string | null;
          headquarters?: string | null;
          profile_evidence?: Json;
          profile_status?: 'pending' | 'running' | 'complete' | 'failed' | null;
          profile_notes?: string | null;
          profile_error?: string | null;
          profiled_at?: string | null;
          suggested_newsroom_url?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          name_normalized?: string;
          website?: string | null;
          created_at?: string;
          followed_at?: string | null;
          description?: string | null;
          headquarters?: string | null;
          profile_evidence?: Json;
          profile_status?: 'pending' | 'running' | 'complete' | 'failed' | null;
          profile_notes?: string | null;
          profile_error?: string | null;
          profiled_at?: string | null;
          suggested_newsroom_url?: string | null;
        };
        Relationships: [];
      };

      product_companies: {
        Row: {
          id: string;
          product_idea_id: string;
          company_id: string;
          role: Database['public']['Enums']['company_role'];
          detail: string | null;
          source_id: string | null;
          evidence_url: string | null;
          quote: string | null;
          found_by: Database['public']['Enums']['intel_origin'];
          created_at: string;
        };
        Insert: {
          id?: string;
          product_idea_id: string;
          company_id: string;
          role: Database['public']['Enums']['company_role'];
          detail?: string | null;
          source_id?: string | null;
          evidence_url?: string | null;
          quote?: string | null;
          found_by: Database['public']['Enums']['intel_origin'];
          created_at?: string;
        };
        Update: {
          id?: string;
          product_idea_id?: string;
          company_id?: string;
          role?: Database['public']['Enums']['company_role'];
          detail?: string | null;
          source_id?: string | null;
          evidence_url?: string | null;
          quote?: string | null;
          found_by?: Database['public']['Enums']['intel_origin'];
          created_at?: string;
        };
        Relationships: [];
      };

      product_applications: {
        Row: {
          id: string;
          product_idea_id: string;
          category: Database['public']['Enums']['application_category'];
          application: string;
          application_normalized: string;
          source_id: string | null;
          evidence_url: string | null;
          quote: string | null;
          found_by: Database['public']['Enums']['intel_origin'];
          created_at: string;
        };
        Insert: {
          id?: string;
          product_idea_id: string;
          category: Database['public']['Enums']['application_category'];
          application: string;
          application_normalized: string;
          source_id?: string | null;
          evidence_url?: string | null;
          quote?: string | null;
          found_by: Database['public']['Enums']['intel_origin'];
          created_at?: string;
        };
        Update: {
          id?: string;
          product_idea_id?: string;
          category?: Database['public']['Enums']['application_category'];
          application?: string;
          application_normalized?: string;
          source_id?: string | null;
          evidence_url?: string | null;
          quote?: string | null;
          found_by?: Database['public']['Enums']['intel_origin'];
          created_at?: string;
        };
        Relationships: [];
      };

      market_estimates: {
        Row: {
          id: string;
          product_idea_id: string;
          scope: Database['public']['Enums']['market_scope'];
          scope_label: string | null;
          publisher: string | null;
          published_year: number | null;
          base_year: number | null;
          base_value_usd_m: number | null;
          forecast_year: number | null;
          forecast_value_usd_m: number | null;
          cagr_pct: number | null;
          currency_original: string | null;
          value_original: string | null;
          geographies: string[];
          largest_region: string | null;
          evidence_url: string | null;
          quote: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          product_idea_id: string;
          scope?: Database['public']['Enums']['market_scope'];
          scope_label?: string | null;
          publisher?: string | null;
          published_year?: number | null;
          base_year?: number | null;
          base_value_usd_m?: number | null;
          forecast_year?: number | null;
          forecast_value_usd_m?: number | null;
          cagr_pct?: number | null;
          currency_original?: string | null;
          value_original?: string | null;
          geographies?: string[];
          largest_region?: string | null;
          evidence_url?: string | null;
          quote?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          product_idea_id?: string;
          scope?: Database['public']['Enums']['market_scope'];
          scope_label?: string | null;
          publisher?: string | null;
          published_year?: number | null;
          base_year?: number | null;
          base_value_usd_m?: number | null;
          forecast_year?: number | null;
          forecast_value_usd_m?: number | null;
          cagr_pct?: number | null;
          currency_original?: string | null;
          value_original?: string | null;
          geographies?: string[];
          largest_region?: string | null;
          evidence_url?: string | null;
          quote?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };

      compound_lookups: {
        Row: {
          query_name: string;
          pubchem_cid: number | null;
          canonical_name: string | null;
          synonyms: string[];
          looked_up_at: string;
        };
        Insert: {
          query_name: string;
          pubchem_cid?: number | null;
          canonical_name?: string | null;
          synonyms?: string[];
          looked_up_at?: string;
        };
        Update: {
          query_name?: string;
          pubchem_cid?: number | null;
          canonical_name?: string | null;
          synonyms?: string[];
          looked_up_at?: string;
        };
        Relationships: [];
      };

      source_product_ideas: {
        Row: {
          source_id: string;
          product_idea_id: string;
          context: string | null;
          relevance_score: number | null;
          chunk_id: string | null;
          names_used: string[];
          production_method: Database['public']['Enums']['production_method'] | null;
          production_detail: string | null;
          production_evidence_url: string | null;
        };
        Insert: {
          source_id: string;
          product_idea_id: string;
          context?: string | null;
          relevance_score?: number | null;
          chunk_id?: string | null;
          names_used?: string[];
          production_method?: Database['public']['Enums']['production_method'] | null;
          production_detail?: string | null;
          production_evidence_url?: string | null;
        };
        Update: {
          source_id?: string;
          product_idea_id?: string;
          context?: string | null;
          relevance_score?: number | null;
          chunk_id?: string | null;
          names_used?: string[];
          production_method?: Database['public']['Enums']['production_method'] | null;
          production_detail?: string | null;
          production_evidence_url?: string | null;
        };
        Relationships: [];
      };

      theses: {
        Row: {
          id: string;
          user_id: string;
          claim: string;
          change_my_mind: string | null;
          review_date: string | null;
          status: Database['public']['Enums']['thesis_status'];
          resolution_note: string | null;
          resolved_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          claim: string;
          change_my_mind?: string | null;
          review_date?: string | null;
          status?: Database['public']['Enums']['thesis_status'];
          resolution_note?: string | null;
          resolved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          claim?: string;
          change_my_mind?: string | null;
          review_date?: string | null;
          status?: Database['public']['Enums']['thesis_status'];
          resolution_note?: string | null;
          resolved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };

      thesis_sources: {
        Row: {
          thesis_id: string;
          source_id: string;
          stance: Database['public']['Enums']['thesis_stance'];
          note: string | null;
          created_at: string;
        };
        Insert: {
          thesis_id: string;
          source_id: string;
          stance: Database['public']['Enums']['thesis_stance'];
          note?: string | null;
          created_at?: string;
        };
        Update: {
          thesis_id?: string;
          source_id?: string;
          stance?: Database['public']['Enums']['thesis_stance'];
          note?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };

      gras_notices: {
        Row: {
          id: string;
          user_id: string;
          grn: number;
          substance: string;
          intended_use: string | null;
          basis: string | null;
          notifier: string | null;
          notifier_address: string | null;
          fda_letter: string | null;
          letter_url: string | null;
          notice_pdf_url: string | null;
          closure_date: string | null;
          match: Database['public']['Enums']['gras_match'];
          family: string | null;
          company_id: string | null;
          product_idea_id: string | null;
          first_seen_at: string;
          updated_at: string;
          class_id: string | null;
          class_confidence: number | null;
          proposed_class: Json | null;
          short_name: string | null;
          review_status: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          grn: number;
          substance: string;
          intended_use?: string | null;
          basis?: string | null;
          notifier?: string | null;
          notifier_address?: string | null;
          fda_letter?: string | null;
          letter_url?: string | null;
          notice_pdf_url?: string | null;
          closure_date?: string | null;
          match?: Database['public']['Enums']['gras_match'];
          family?: string | null;
          company_id?: string | null;
          product_idea_id?: string | null;
          first_seen_at?: string;
          updated_at?: string;
          class_id?: string | null;
          class_confidence?: number | null;
          proposed_class?: Json | null;
          short_name?: string | null;
          review_status?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          grn?: number;
          substance?: string;
          intended_use?: string | null;
          basis?: string | null;
          notifier?: string | null;
          notifier_address?: string | null;
          fda_letter?: string | null;
          letter_url?: string | null;
          notice_pdf_url?: string | null;
          closure_date?: string | null;
          match?: Database['public']['Enums']['gras_match'];
          family?: string | null;
          company_id?: string | null;
          product_idea_id?: string | null;
          first_seen_at?: string;
          updated_at?: string;
          class_id?: string | null;
          class_confidence?: number | null;
          proposed_class?: Json | null;
          short_name?: string | null;
          review_status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gras_notices_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'gras_notices_product_idea_id_fkey';
            columns: ['product_idea_id'];
            isOneToOne: false;
            referencedRelation: 'product_ideas';
            referencedColumns: ['id'];
          },
        ];
      };
      gras_checks: {
        Row: {
          user_id: string;
          checked_at: string;
          message: string | null;
          error: string | null;
        };
        Insert: {
          user_id: string;
          checked_at?: string;
          message?: string | null;
          error?: string | null;
        };
        Update: {
          user_id?: string;
          checked_at?: string;
          message?: string | null;
          error?: string | null;
        };
        Relationships: [];
      };
      company_product_reviews: {
        Row: {
          id: string;
          user_id: string;
          company_id: string;
          product_name: string;
          product_name_normalized: string;
          aliases: string[];
          brands: string[];
          role: 'supplier' | 'developer';
          class_id: string | null;
          class_confidence: number | null;
          proposed_class: Json | null;
          evidence_url: string;
          quote: string | null;
          reason: 'possible_category' | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          company_id: string;
          product_name: string;
          product_name_normalized: string;
          aliases?: string[];
          brands?: string[];
          role: 'supplier' | 'developer';
          class_id?: string | null;
          class_confidence?: number | null;
          proposed_class?: Json | null;
          evidence_url: string;
          quote?: string | null;
          reason?: 'possible_category' | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          company_id?: string;
          product_name?: string;
          product_name_normalized?: string;
          aliases?: string[];
          brands?: string[];
          role?: 'supplier' | 'developer';
          class_id?: string | null;
          class_confidence?: number | null;
          proposed_class?: Json | null;
          evidence_url?: string;
          quote?: string | null;
          reason?: 'possible_category' | null;
          created_at?: string;
        };
        Relationships: [];
      };
      product_class_additions: {
        Row: {
          id: string;
          user_id: string;
          class_id: string;
          parent_id: string;
          name: string;
          examples: string[];
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          class_id: string;
          parent_id: string;
          name: string;
          examples?: string[];
          note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          class_id?: string;
          parent_id?: string;
          name?: string;
          examples?: string[];
          note?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      product_idea_classes: {
        Row: {
          product_idea_id: string;
          class_id: string;
          confidence: number | null;
          assigned_by: string;
          created_at: string;
        };
        Insert: {
          product_idea_id: string;
          class_id: string;
          confidence?: number | null;
          assigned_by?: string;
          created_at?: string;
        };
        Update: {
          product_idea_id?: string;
          class_id?: string;
          confidence?: number | null;
          assigned_by?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'product_idea_classes_product_idea_id_fkey';
            columns: ['product_idea_id'];
            isOneToOne: false;
            referencedRelation: 'product_ideas';
            referencedColumns: ['id'];
          },
        ];
      };
      feed_queries: {
        Row: {
          id: string;
          user_id: string;
          query_text: string;
          source_type: Database['public']['Enums']['feed_source_type'];
          enabled: boolean;
          last_run_at: string | null;
          created_at: string;
          company_id: string | null;
          feed_url: string | null;
          seen_urls: string[];
        };
        Insert: {
          id?: string;
          user_id: string;
          query_text: string;
          source_type?: Database['public']['Enums']['feed_source_type'];
          enabled?: boolean;
          last_run_at?: string | null;
          created_at?: string;
          company_id?: string | null;
          feed_url?: string | null;
          seen_urls?: string[];
        };
        Update: {
          id?: string;
          user_id?: string;
          query_text?: string;
          source_type?: Database['public']['Enums']['feed_source_type'];
          enabled?: boolean;
          last_run_at?: string | null;
          created_at?: string;
          company_id?: string | null;
          feed_url?: string | null;
          seen_urls?: string[];
        };
        Relationships: [
          {
            foreignKeyName: 'feed_queries_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };

      feed_items: {
        Row: {
          id: string;
          user_id: string;
          feed_query_id: string | null;
          title: string;
          authors: string | null;
          abstract: string | null;
          url: string;
          external_id: string | null;
          published_date: string | null;
          fetched_at: string;
          status: Database['public']['Enums']['feed_item_status'];
          ingested_source_id: string | null;
          created_at: string;
          signal_type: Database['public']['Enums']['feed_signal'] | null;
          signal_note: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          feed_query_id?: string | null;
          title: string;
          authors?: string | null;
          abstract?: string | null;
          url: string;
          external_id?: string | null;
          published_date?: string | null;
          fetched_at?: string;
          status?: Database['public']['Enums']['feed_item_status'];
          ingested_source_id?: string | null;
          created_at?: string;
          signal_type?: Database['public']['Enums']['feed_signal'] | null;
          signal_note?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          feed_query_id?: string | null;
          title?: string;
          authors?: string | null;
          abstract?: string | null;
          url?: string;
          external_id?: string | null;
          published_date?: string | null;
          fetched_at?: string;
          status?: Database['public']['Enums']['feed_item_status'];
          ingested_source_id?: string | null;
          created_at?: string;
          signal_type?: Database['public']['Enums']['feed_signal'] | null;
          signal_note?: string | null;
        };
        Relationships: [];
      };
    };

    Views: Record<never, never>;

    Functions: {
      merge_product_ideas: {
        Args: {
          survivor_id: string;
          absorbed_ids: string[];
          new_name: string;
          new_rating: number | null;
          new_notes: string | null;
          new_cid: number | null;
          new_canonical: string | null;
          new_synonyms: string[];
        };
        Returns: undefined;
      };
      match_chunks: {
        Args: {
          query_embedding: string;
          match_count?: number;
          filter_source_ids?: string[] | null;
        };
        Returns: {
          chunk_id: string;
          source_id: string;
          chunk_index: number;
          content: string;
          start_char: number | null;
          end_char: number | null;
          similarity: number;
        }[];
      };
      match_sources: {
        Args: {
          query_embedding: string;
          match_count?: number;
          exclude_source_id?: string | null;
        };
        Returns: {
          source_id: string;
          title: string | null;
          url: string;
          similarity: number;
        }[];
      };
      search_sources: {
        Args: {
          search_query?: string | null;
          filter_types?: Database['public']['Enums']['source_type'][] | null;
          filter_statuses?: Database['public']['Enums']['source_status'][] | null;
          filter_topic_ids?: string[] | null;
          filter_rating_min?: number | null;
          filter_rating_max?: number | null;
          filter_reading_min?: number | null;
          filter_reading_max?: number | null;
          filter_date_from?: string | null;
          filter_date_to?: string | null;
          sort_by?: string;
          sort_asc?: boolean;
          page_limit?: number;
          page_offset?: number;
        };
        Returns: {
          id: string;
          title: string | null;
          url: string;
          author: string | null;
          publication: string | null;
          published_date: string | null;
          captured_at: string;
          summary: string | null;
          source_type: Database['public']['Enums']['source_type'];
          status: Database['public']['Enums']['source_status'];
          ingest_status: Database['public']['Enums']['ingest_status'];
          interest_rating: number | null;
          word_count: number | null;
          reading_time_minutes: number | null;
          user_note: string | null;
          rank: number;
          total_count: number;
        }[];
      };
    };

    Enums: {
      source_type:
        | 'scientific_paper'
        | 'non_peer_reviewed_article'
        | 'white_paper'
        | 'blog'
        | 'linkedin_post'
        | 'report'
        | 'press_release'
        | 'other';
      source_status: 'unread' | 'skimmed' | 'read' | 'synthesized';
      ingest_status:
        | 'pending'
        | 'fetching'
        | 'extracting'
        | 'chunking'
        | 'embedding'
        | 'complete'
        | 'failed';
      similarity_type: 'duplicate' | 'related' | 'contradicts';
      feed_source_type: 'openalex' | 'web' | 'commercial' | 'newsroom';
      feed_item_status: 'new' | 'reviewed' | 'dismissed' | 'ingested';
      feed_signal:
        | 'funding'
        | 'partnership'
        | 'acquisition'
        | 'product_launch'
        | 'offtake_supply'
        | 'capacity'
        | 'regulatory'
        | 'setback'
        | 'research'
        | 'market_analysis'
        | 'other';
      compound_status: 'pending' | 'running' | 'complete' | 'failed';
      thesis_status: 'open' | 'confirmed' | 'refuted' | 'unresolved';
      thesis_stance: 'supports' | 'contradicts' | 'context';
      compound_market: 'industrial' | 'pharma' | 'both';
      molecule_class:
        | 'small_molecule'
        | 'oligosaccharide'
        | 'peptide'
        | 'protein'
        | 'enzyme'
        | 'nucleic_acid'
        | 'polysaccharide'
        | 'lipid'
        | 'polymer'
        | 'biomass'
        | 'mixture'
        | 'other';
      production_method:
        | 'natural_extraction'
        | 'precision_fermentation'
        | 'biomass_fermentation'
        | 'traditional_fermentation'
        | 'enzymatic_conversion'
        | 'chemical_synthesis'
        | 'cell_culture'
        | 'plant_molecular_farming'
        | 'other';
      alias_kind: 'name' | 'brand' | 'abbreviation' | 'pubchem';
      company_role: 'supplier' | 'buyer' | 'developer';
      application_category:
        | 'food_beverage'
        | 'dietary_supplements'
        | 'infant_nutrition'
        | 'cosmetics_personal_care'
        | 'pharma'
        | 'animal_feed'
        | 'agriculture'
        | 'materials_textiles'
        | 'chemicals_fuels'
        | 'other';
      intel_origin: 'ingest' | 'research' | 'manual' | 'gras' | 'company_profile';
      gras_match: 'company' | 'family' | 'none';
      market_scope: 'product' | 'category';
    };

    CompositeTypes: Record<never, never>;
  };
};

/* Convenience aliases for application code. */

type PublicSchema = Database['public'];

export type Tables<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Row'];
export type TablesInsert<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Insert'];
export type TablesUpdate<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Update'];
export type Enums<T extends keyof PublicSchema['Enums']> = PublicSchema['Enums'][T];

export type Source = Tables<'sources'>;
export type Topic = Tables<'topics'>;
export type Chunk = Tables<'chunks'>;
export type Collection = Tables<'collections'>;
export type SourceSimilarity = Tables<'source_similarities'>;
export type FundingOpportunity = Tables<'funding_opportunities'>;
export type ProductIdea = Tables<'product_ideas'>;
export type ProductAlias = Tables<'product_aliases'>;
export type Company = Tables<'companies'>;
export type MarketEstimate = Tables<'market_estimates'>;
export type FeedQuery = Tables<'feed_queries'>;
export type FeedItem = Tables<'feed_items'>;
export type Thesis = Tables<'theses'>;

export type MatchedChunk = PublicSchema['Functions']['match_chunks']['Returns'][number];
export type MatchedSource = PublicSchema['Functions']['match_sources']['Returns'][number];
export type SearchedSource = PublicSchema['Functions']['search_sources']['Returns'][number];
