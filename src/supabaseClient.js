import { createClient } from '@supabase/supabase-js'

import { PUBLIC_CONFIG } from './publicConfig'
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || PUBLIC_CONFIG.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || PUBLIC_CONFIG.VITE_SUPABASE_ANON_KEY

export const supabase = createClient(supabaseUrl, supabaseAnonKey)