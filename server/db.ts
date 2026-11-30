import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { DB_PATH, ensureDirectories } from './config.ts';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDirectories();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedDemoDataIfEmpty(db);
  dbInstance = db;
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'citizen' CHECK (role IN ('citizen', 'staff', 'admin')),
      area TEXT,
      avatar_url TEXT,
      points INTEGER NOT NULL DEFAULT 0,
      show_on_leaderboard INTEGER NOT NULL DEFAULT 1,
      email_verified INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      reset_token TEXT,
      reset_token_expires TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS drainage_reports (
      id TEXT PRIMARY KEY,
      report_number TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN (
        'garbage_accumulation', 'drainage_overflow', 'waterlogging',
        'surface_blockage', 'damaged_infrastructure', 'plastic_waste', 'other'
      )),
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      address TEXT NOT NULL,
      image_url TEXT,
      additional_images TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN (
        'submitted', 'ai_analysis_pending', 'under_review', 'approved',
        'assigned', 'in_progress', 'resolved', 'rejected'
      )),
      priority_level TEXT NOT NULL DEFAULT 'medium' CHECK (priority_level IN ('low', 'medium', 'high', 'critical')),
      priority_score REAL NOT NULL DEFAULT 40,
      priority_breakdown TEXT,
      ai_analysis_status TEXT NOT NULL DEFAULT 'pending' CHECK (ai_analysis_status IN (
        'pending', 'processing', 'completed', 'uncertain', 'failed'
      )),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS ai_analyses (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES drainage_reports(id) ON DELETE CASCADE,
      is_relevant INTEGER NOT NULL DEFAULT 1,
      detected_category TEXT NOT NULL,
      confidence_score REAL NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
      explanation TEXT NOT NULL,
      visual_indicators TEXT NOT NULL DEFAULT '[]',
      recommended_action TEXT NOT NULL,
      model_name TEXT NOT NULL,
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS report_assignments (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES drainage_reports(id) ON DELETE CASCADE,
      staff_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      assigned_by TEXT NOT NULL REFERENCES profiles(id),
      assignment_status TEXT NOT NULL DEFAULT 'assigned' CHECK (assignment_status IN ('assigned', 'accepted', 'in_progress', 'completed', 'cancelled')),
      notes TEXT,
      assigned_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS status_history (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES drainage_reports(id) ON DELETE CASCADE,
      changed_by TEXT NOT NULL REFERENCES profiles(id),
      old_status TEXT,
      new_status TEXT NOT NULL,
      comment TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS report_evidence (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES drainage_reports(id) ON DELETE CASCADE,
      uploaded_by TEXT NOT NULL REFERENCES profiles(id),
      evidence_type TEXT NOT NULL CHECK (evidence_type IN ('initial', 'inspection', 'completion')),
      image_url TEXT NOT NULL,
      description TEXT,
      ai_comparison TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      report_id TEXT REFERENCES drainage_reports(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      notification_type TEXT NOT NULL DEFAULT 'info',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS related_reports (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES drainage_reports(id) ON DELETE CASCADE,
      related_report_id TEXT NOT NULL REFERENCES drainage_reports(id) ON DELETE CASCADE,
      similarity_score REAL NOT NULL,
      distance_meters REAL NOT NULL DEFAULT 0,
      relationship_type TEXT NOT NULL DEFAULT 'possible_duplicate',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weather_snapshots (
      id TEXT PRIMARY KEY,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      rainfall_mm REAL NOT NULL DEFAULT 0,
      forecast_rain_24h REAL NOT NULL DEFAULT 0,
      temperature_c REAL,
      weather_description TEXT NOT NULL,
      risk_level TEXT NOT NULL DEFAULT 'low',
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      id TEXT PRIMARY KEY,
      setting_key TEXT UNIQUE NOT NULL,
      setting_value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS report_confirmations (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES drainage_reports(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE(report_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_reports_status ON drainage_reports(status);
    CREATE INDEX IF NOT EXISTS idx_reports_priority ON drainage_reports(priority_score DESC);
    CREATE INDEX IF NOT EXISTS idx_reports_demo ON drainage_reports(is_demo, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reports_coords ON drainage_reports(latitude, longitude);
    CREATE INDEX IF NOT EXISTS idx_reports_user ON drainage_reports(user_id);
    CREATE INDEX IF NOT EXISTS idx_assignments_staff ON report_assignments(staff_id, assignment_status);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_weather_coords ON weather_snapshots(latitude, longitude, recorded_at DESC);
  `);
}

function seedDemoDataIfEmpty(db: DatabaseSync): void {
  const now = new Date().toISOString();

  // Seed default system settings if missing
  const weightsExists = db.prepare('SELECT id FROM system_settings WHERE setting_key = ?').get('priority_weights');
  if (!weightsExists) {
    db.prepare('INSERT INTO system_settings (id, setting_key, setting_value, updated_at) VALUES (?, ?, ?, ?)').run(
      crypto.randomUUID(),
      'priority_weights',
      JSON.stringify({
        severity_weight: 0.35,
        repeated_weight: 0.25,
        delay_weight: 0.20,
        rainfall_weight: 0.20,
      }),
      now
    );
  }

  const demoCountRow = db.prepare('SELECT COUNT(*) as cnt FROM profiles WHERE is_demo = 1').get() as { cnt: number };
  if (demoCountRow.cnt > 0) return;

  // Demo-only accounts (no real passwords — accessed strictly via Demo Evaluation mode)
  const demoCitizenId = '00000000-0000-4000-8000-000000000101';
  const demoCitizen2Id = '00000000-0000-4000-8000-000000000104';
  const demoStaffId = '00000000-0000-4000-8000-000000000102';
  const demoStaff2Id = '00000000-0000-4000-8000-000000000105';
  const demoAdminId = '00000000-0000-4000-8000-000000000103';

  const insertProfile = db.prepare(`
    INSERT INTO profiles (id, full_name, email, phone, password_hash, role, area, points, show_on_leaderboard, email_verified, is_demo, created_at, updated_at)
    VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 1, 1, 1, ?, ?)
  `);

  insertProfile.run(demoCitizenId, 'Aarav Mehta (Demo)', 'citizen@drainwatch.demo', '+91-98000-11223', 'citizen', 'Indiranagar Sector 2', 145, now, now);
  insertProfile.run(demoCitizen2Id, 'Priya Nair (Demo)', 'priya@drainwatch.demo', '+91-98000-44556', 'citizen', 'Koramangala 4th Block', 110, now, now);
  insertProfile.run(demoStaffId, 'Rohan Verma (Demo Field)', 'staff@drainwatch.demo', '+91-98000-77889', 'staff', 'East Zone Drainage Crew', 0, now, now);
  insertProfile.run(demoStaff2Id, 'Kavita Rao (Demo Field)', 'kavita.staff@drainwatch.demo', '+91-98000-99001', 'staff', 'Central Zone Rapid Unit', 0, now, now);
  insertProfile.run(demoAdminId, 'Dr. Suresh Kulkarni (Demo Admin)', 'admin@drainwatch.demo', '+91-98000-00001', 'admin', 'Municipal Command HQ', 0, now, now);

  const daysAgo = (d: number, hrs = 0) => new Date(Date.now() - (d * 86400000 + hrs * 3600000)).toISOString();

  const demoReports = [
    {
      id: '10000000-0000-4000-8000-000000000001',
      report_number: 'DW-DEMO-1001',
      user_id: demoCitizenId,
      title: 'Plastic & leaf accumulation over 100ft Rd storm grate',
      description: 'Multiple plastic bottles and dry leaves have collected across the roadside catch basin grate, causing slow runoff along the curb.',
      category: 'plastic_waste',
      latitude: 12.9716,
      longitude: 77.6412,
      address: '100 Feet Road, Indiranagar, Bengaluru',
      image_url: '/src/assets/images/demo_waste_drain_1796022887489.jpg',
      status: 'assigned',
      priority_level: 'high',
      priority_score: 76.5,
      ai_analysis_status: 'completed',
      created_at: daysAgo(3, 4),
      updated_at: daysAgo(1, 2),
      resolved_at: null,
      ai: {
        detected_category: 'plastic_waste',
        confidence_score: 0.91,
        severity: 'high',
        explanation: 'Surface inspection shows plastic bottles, wrappers, and organic debris covering approximately 70% of the visible cast-iron grate with shallow water pooling at the curb.',
        visual_indicators: ['Plastic bottles over grate', 'Leaf litter accumulation', 'Shallow curb water pooling'],
        recommended_action: 'Dispatch field crew to clear surface debris and inspect catch basin chamber.'
      }
    },
    {
      id: '10000000-0000-4000-8000-000000000002',
      report_number: 'DW-DEMO-1002',
      user_id: demoCitizen2Id,
      title: 'Recurring surface waterlogging at 42nd Cross junction',
      description: 'Rainwater is pooling across the pedestrian crosswalk over a submerged roadside drain inlet after morning showers.',
      category: 'waterlogging',
      latitude: 12.9723,
      longitude: 77.6419,
      address: '12th Main & 100 Feet Rd Junction, Indiranagar',
      image_url: '/src/assets/images/demo_waterlogging_1796022888102.jpg',
      status: 'under_review',
      priority_level: 'critical',
      priority_score: 84.2,
      ai_analysis_status: 'completed',
      created_at: daysAgo(2, 6),
      updated_at: daysAgo(0, 8),
      resolved_at: null,
      ai: {
        detected_category: 'waterlogging',
        confidence_score: 0.88,
        severity: 'critical',
        explanation: 'Standing surface water covers the intersection gutter and partially submerges the curb inlet grate. Underground obstruction cannot be confirmed from surface imagery alone.',
        visual_indicators: ['Standing street waterlogging', 'Submerged curb inlet grate', 'Surface debris vortex'],
        recommended_action: 'Prioritize field inspection and verify inlet capacity before next rainfall.'
      }
    },
    {
      id: '10000000-0000-4000-8000-000000000003',
      report_number: 'DW-DEMO-1003',
      user_id: demoCitizenId,
      title: 'Cracked concrete curb frame & shifted grate',
      description: 'Concrete apron around the storm drain opening is fractured and the iron grate is misaligned, posing a hazard to cyclists.',
      category: 'damaged_infrastructure',
      latitude: 12.9352,
      longitude: 77.6245,
      address: '80 Feet Road, Koramangala 4th Block',
      image_url: '/src/assets/images/demo_damaged_grate_1796022888113.jpg',
      status: 'in_progress',
      priority_level: 'high',
      priority_score: 72.0,
      ai_analysis_status: 'completed',
      created_at: daysAgo(5, 1),
      updated_at: daysAgo(0, 5),
      resolved_at: null,
      ai: {
        detected_category: 'damaged_infrastructure',
        confidence_score: 0.94,
        severity: 'high',
        explanation: 'Visible structural spalling along the concrete catch basin collar and tilted cast-iron grate with loose gravel fragments.',
        visual_indicators: ['Fractured concrete collar', 'Misaligned cast-iron grate', 'Loose gravel debris'],
        recommended_action: 'Schedule civil structural repair and secure grate seating.'
      }
    },
    {
      id: '10000000-0000-4000-8000-000000000004',
      report_number: 'DW-DEMO-1004',
      user_id: demoCitizen2Id,
      title: 'Cleared waste & restored curb drain flow on 6th Main',
      description: 'Previously blocked roadside storm grate had plastic waste cleared and concrete apron swept clean.',
      category: 'surface_blockage',
      latitude: 12.9784,
      longitude: 77.6408,
      address: '6th Main Road, HAL 2nd Stage, Indiranagar',
      image_url: '/src/assets/images/demo_waste_drain_1796022887489.jpg',
      status: 'resolved',
      priority_level: 'medium',
      priority_score: 54.0,
      ai_analysis_status: 'completed',
      created_at: daysAgo(9, 2),
      updated_at: daysAgo(4, 1),
      resolved_at: daysAgo(4, 1),
      ai: {
        detected_category: 'surface_blockage',
        confidence_score: 0.87,
        severity: 'medium',
        explanation: 'Surface-level debris accumulation visible over grate openings.',
        visual_indicators: ['Surface trash accumulation', 'Curbside sediment'],
        recommended_action: 'Clear grate surface and upload completion photo.'
      }
    },
    {
      id: '10000000-0000-4000-8000-000000000005',
      report_number: 'DW-DEMO-1005',
      user_id: demoCitizenId,
      title: 'Repeated curb pooling near Indiranagar Metro feeder',
      description: 'Third waterlogging complaint along the same 100ft corridor during evening rain.',
      category: 'drainage_overflow',
      latitude: 12.9719,
      longitude: 77.6415,
      address: 'CMH Road & 100 Feet Rd Corner, Indiranagar',
      image_url: '/src/assets/images/demo_waterlogging_1796022888102.jpg',
      status: 'approved',
      priority_level: 'high',
      priority_score: 79.0,
      ai_analysis_status: 'completed',
      created_at: daysAgo(1, 5),
      updated_at: daysAgo(0, 3),
      resolved_at: null,
      ai: {
        detected_category: 'drainage_overflow',
        confidence_score: 0.84,
        severity: 'high',
        explanation: 'Standing water near drain inlet indicates restricted surface intake requiring field verification.',
        visual_indicators: ['Curbline water accumulation', 'Organic debris near grate'],
        recommended_action: 'Dispatch crew alongside nearby DW-DEMO-1001 and DW-DEMO-1002.'
      }
    },
    {
      id: '10000000-0000-4000-8000-000000000006',
      report_number: 'DW-DEMO-1006',
      user_id: demoCitizen2Id,
      title: 'Market lane organic & plastic waste near drain',
      description: 'Afternoon vendor waste accumulating around roadside stormwater inlet.',
      category: 'garbage_accumulation',
      latitude: 12.9361,
      longitude: 77.6251,
      address: 'Sony World Signal Corridor, Koramangala',
      image_url: '/src/assets/images/demo_waste_drain_1796022887489.jpg',
      status: 'resolved',
      priority_level: 'medium',
      priority_score: 48.0,
      ai_analysis_status: 'completed',
      created_at: daysAgo(14, 0),
      updated_at: daysAgo(10, 4),
      resolved_at: daysAgo(10, 4),
      ai: {
        detected_category: 'garbage_accumulation',
        confidence_score: 0.89,
        severity: 'medium',
        explanation: 'Visible packaging waste and leaf litter obstructing surface grate slots.',
        visual_indicators: ['Plastic wrappers', 'Organic litter at curb'],
        recommended_action: 'Routine sanitation clearance completed.'
      }
    }
  ];

  const insertReport = db.prepare(`
    INSERT INTO drainage_reports (
      id, report_number, user_id, title, description, category, latitude, longitude, address,
      image_url, additional_images, status, priority_level, priority_score, priority_breakdown,
      ai_analysis_status, is_demo, created_at, updated_at, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `);

  const insertAi = db.prepare(`
    INSERT INTO ai_analyses (
      id, report_id, is_relevant, detected_category, confidence_score, severity,
      explanation, visual_indicators, recommended_action, model_name, error_message, created_at
    ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 'gemini-4-hydrogen', NULL, ?)
  `);

  for (const r of demoReports) {
    const breakdown = {
      severity_score: r.priority_level === 'critical' ? 95 : r.priority_level === 'high' ? 78 : 52,
      severity_weight: 0.35,
      repeated_score: r.latitude > 12.97 ? 80 : 40,
      repeated_weight: 0.25,
      delay_score: r.status === 'resolved' ? 20 : 65,
      delay_weight: 0.20,
      rainfall_score: 68,
      rainfall_weight: 0.20,
      final_score: r.priority_score,
      explanation: `Weighted assessment combining preliminary visual severity (${r.priority_level}), spatial cluster proximity, unresolved duration, and regional precipitation context.`,
    };

    insertReport.run(
      r.id, r.report_number, r.user_id, r.title, r.description, r.category,
      r.latitude, r.longitude, r.address, r.image_url, r.status, r.priority_level,
      r.priority_score, JSON.stringify(breakdown), r.ai_analysis_status,
      r.created_at, r.updated_at, r.resolved_at
    );

    insertAi.run(
      crypto.randomUUID(), r.id, r.ai.detected_category, r.ai.confidence_score,
      r.ai.severity, r.ai.explanation, JSON.stringify(r.ai.visual_indicators),
      r.ai.recommended_action, r.created_at
    );

    db.prepare(`
      INSERT INTO status_history (id, report_id, changed_by, old_status, new_status, comment, created_at)
      VALUES (?, ?, ?, NULL, 'submitted', 'Citizen submitted drainage report with field photograph.', ?)
    `).run(crypto.randomUUID(), r.id, r.user_id, r.created_at);

    if (r.status !== 'submitted') {
      db.prepare(`
        INSERT INTO status_history (id, report_id, changed_by, old_status, new_status, comment, created_at)
        VALUES (?, ?, ?, 'submitted', ?, 'Preliminary AI inspection completed; status updated by municipal operations.', ?)
      `).run(crypto.randomUUID(), r.id, demoAdminId, r.status, r.updated_at);
    }
  }

  // Assignments
  db.prepare(`
    INSERT INTO report_assignments (id, report_id, staff_id, assigned_by, assignment_status, notes, assigned_at)
    VALUES (?, ?, ?, ?, 'assigned', 'Clear plastic waste from grate and flush curb channel.', ?)
  `).run(crypto.randomUUID(), demoReports[0].id, demoStaffId, demoAdminId, daysAgo(1, 2));

  db.prepare(`
    INSERT INTO report_assignments (id, report_id, staff_id, assigned_by, assignment_status, notes, assigned_at)
    VALUES (?, ?, ?, ?, 'in_progress', 'Inspect cracked curb frame and replace misaligned grate.', ?)
  `).run(crypto.randomUUID(), demoReports[2].id, demoStaffId, demoAdminId, daysAgo(0, 5));

  // Before-and-After Resolution Evidence for DW-DEMO-1004
  db.prepare(`
    INSERT INTO report_evidence (id, report_id, uploaded_by, evidence_type, image_url, description, ai_comparison, created_at)
    VALUES (?, ?, ?, 'completion', '/src/assets/images/demo_resolved_drain_1796022888666.jpg', 'Cleared all plastic bottles and debris; swept curb inlet clean.', 'Completion photograph shows an unobstructed cast-iron grate and dry clean concrete curb compared to the initial obstructed state.', ?)
  `).run(crypto.randomUUID(), demoReports[3].id, demoStaffId, daysAgo(4, 1));

  // Related duplicate cluster links in Indiranagar
  db.prepare(`
    INSERT INTO related_reports (id, report_id, related_report_id, similarity_score, distance_meters, relationship_type, created_at)
    VALUES (?, ?, ?, 0.82, 46, 'nearby_cluster', ?)
  `).run(crypto.randomUUID(), demoReports[4].id, demoReports[0].id, daysAgo(1, 5));

  db.prepare(`
    INSERT INTO related_reports (id, report_id, related_report_id, similarity_score, distance_meters, relationship_type, created_at)
    VALUES (?, ?, ?, 0.78, 108, 'nearby_cluster', ?)
  `).run(crypto.randomUUID(), demoReports[1].id, demoReports[0].id, daysAgo(2, 6));

  // Demo notifications
  db.prepare(`
    INSERT INTO notifications (id, user_id, report_id, title, message, notification_type, is_read, created_at)
    VALUES (?, ?, ?, 'Crew Assigned to DW-DEMO-1001', 'Maintenance crew Rohan Verma has been assigned to inspect 100 Feet Road storm grate.', 'assignment', 0, ?)
  `).run(crypto.randomUUID(), demoCitizenId, demoReports[0].id, daysAgo(1, 2));

  db.prepare(`
    INSERT INTO notifications (id, user_id, report_id, title, message, notification_type, is_read, created_at)
    VALUES (?, ?, ?, 'New Critical Cluster Alert', '3 unresolved reports detected within 150m near Indiranagar 100ft Rd.', 'warning', 0, ?)
  `).run(crypto.randomUUID(), demoAdminId, demoReports[1].id, daysAgo(0, 8));
}
