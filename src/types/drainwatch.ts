export type UserRole = 'citizen' | 'staff' | 'admin';

export type ReportCategory =
  | 'garbage_accumulation'
  | 'drainage_overflow'
  | 'waterlogging'
  | 'surface_blockage'
  | 'damaged_infrastructure'
  | 'plastic_waste'
  | 'other';

export type ReportStatus =
  | 'submitted'
  | 'ai_analysis_pending'
  | 'under_review'
  | 'approved'
  | 'assigned'
  | 'in_progress'
  | 'resolved'
  | 'rejected';

export type PriorityLevel = 'low' | 'medium' | 'high' | 'critical';

export type AIAnalysisStatus = 'pending' | 'processing' | 'completed' | 'uncertain' | 'failed';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  area: string | null;
  avatar_url: string | null;
  points: number;
  show_on_leaderboard: boolean;
  email_verified: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface PriorityFactorBreakdown {
  severity_score: number;
  severity_weight: number;
  repeated_score: number;
  repeated_weight: number;
  delay_score: number;
  delay_weight: number;
  rainfall_score: number;
  rainfall_weight: number;
  final_score: number;
  explanation: string;
}

export interface AIAnalysisRecord {
  id: string;
  report_id: string;
  is_relevant: boolean;
  detected_category: string;
  confidence_score: number;
  severity: PriorityLevel;
  explanation: string;
  visual_indicators: string[];
  recommended_action: string;
  model_name: string;
  error_message: string | null;
  created_at: string;
}

export interface ReportAssignmentRecord {
  id: string;
  report_id: string;
  staff_id: string;
  staff_name?: string;
  assigned_by: string;
  assignment_status: string;
  notes: string | null;
  assigned_at: string;
  completed_at: string | null;
}

export interface StatusHistoryRecord {
  id: string;
  report_id: string;
  changed_by: string;
  changed_by_name?: string;
  changed_by_role?: string;
  old_status: string | null;
  new_status: string;
  comment: string | null;
  created_at: string;
}

export interface ReportEvidenceRecord {
  id: string;
  report_id: string;
  uploaded_by: string;
  uploaded_by_name?: string;
  evidence_type: 'initial' | 'inspection' | 'completion';
  image_url: string;
  description: string | null;
  ai_comparison: string | null;
  created_at: string;
}

export interface RelatedReportRecord {
  id: string;
  report_id: string;
  related_report_id: string;
  related_report_number?: string;
  related_title?: string;
  related_status?: string;
  similarity_score: number;
  distance_meters: number;
  relationship_type: 'possible_duplicate' | 'nearby_cluster' | 'confirmed_linked';
  created_at: string;
}

export interface DrainageReport {
  id: string;
  report_number: string;
  user_id: string;
  reporter_name?: string;
  reporter_email?: string;
  title: string;
  description: string;
  category: ReportCategory;
  latitude: number;
  longitude: number;
  address: string;
  image_url: string | null;
  additional_images: string[];
  status: ReportStatus;
  priority_level: PriorityLevel;
  priority_score: number;
  priority_breakdown: PriorityFactorBreakdown | null;
  ai_analysis_status: AIAnalysisStatus;
  is_demo: boolean;
  confirmations_count?: number;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  ai_analysis?: AIAnalysisRecord | null;
  assignments?: ReportAssignmentRecord[];
  status_history?: StatusHistoryRecord[];
  evidence?: ReportEvidenceRecord[];
  related_reports?: RelatedReportRecord[];
}

export interface NotificationRecord {
  id: string;
  user_id: string;
  report_id: string | null;
  title: string;
  message: string;
  notification_type: string;
  is_read: boolean;
  created_at: string;
}

export interface HotspotCluster {
  id: string;
  centroid_lat: number;
  centroid_lng: number;
  radius_meters: number;
  report_count: number;
  unresolved_count: number;
  avg_priority_score: number;
  area_label: string;
  risk_level: PriorityLevel;
  report_ids: string[];
}

export interface WeatherRiskContext {
  latitude: number;
  longitude: number;
  current_rainfall_mm: number;
  forecast_24h_rain_mm: number;
  temperature_c: number | null;
  weather_description: string;
  nearby_unresolved_count: number;
  risk_level: PriorityLevel;
  advisory_message: string;
  source: string;
  recorded_at: string;
  unavailable?: boolean;
}

export interface PriorityWeightsConfig {
  severity_weight: number;
  repeated_weight: number;
  delay_weight: number;
  rainfall_weight: number;
}
