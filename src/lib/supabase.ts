import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Register the service worker for Web Push as soon as the app loads.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: 'admin' | 'member';
  group_id: string | null;
  is_association_admin: boolean;
  is_demo: boolean;
  is_app_owner?: boolean;
  created_at: string;
}

export interface Group {
  id: string;
  name: string;
  invite_code: string;
  is_demo: boolean;
  default_meeting_time: string;
  default_meeting_point: string;
  created_at: string;
}

export interface HuntingGround {
  id: string;
  name: string;
  description: string;
  created_at: string;
}

export type EventType = 'хранене' | 'лов' | 'друго';

export interface EventItem {
  id: string;
  type: EventType;
  event_date: string;
  start_time: string;
  meeting_point: string;
  ground_id: string | null;
  group_id: string;
  notes: string;
  is_edited: boolean;
  created_by: string;
  created_at: string;
  hunting_grounds?: { name: string } | null;
}

export type ResponseValue = 'coming' | 'not_coming';

export interface EventResponse {
  id: string;
  event_id: string;
  user_id: string;
  response: ResponseValue;
  updated_at: string;
}

export type { EventType as EventTypeType };
