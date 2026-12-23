import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'hsee.db');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

declare global {
  // eslint-disable-next-line no-var
  var __hseeDb: Database.Database | undefined;
}

/** `HSEE_DB_SYNCHRONOUS=1` downgrades fsync-per-commit to WAL's NORMAL mode. */
const ENV_FLAG_NORMAL_SYNC = process.env.HSEE_DB_SYNCHRONOUS === '1';

function initSchema(db: Database.Database) {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'operator',
    site_code TEXT,
    department TEXT DEFAULT '',
    phone TEXT,
    lang TEXT NOT NULL DEFAULT 'fr',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    user_agent TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    contact TEXT DEFAULT '',
    email TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    address TEXT DEFAULT '',
    country TEXT DEFAULT '',
    website TEXT DEFAULT '',
    certification TEXT DEFAULT '',
    rating INTEGER DEFAULT 3,
    status TEXT DEFAULT 'active',
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    site_code TEXT NOT NULL DEFAULT 'WTNSB',
    name TEXT NOT NULL,
    building TEXT DEFAULT '',
    zone TEXT DEFAULT '',
    category TEXT DEFAULT 'storage',
    capacity_units INTEGER DEFAULT 10,
    ventilation TEXT DEFAULT 'Mechanical',
    fire_extinguisher TEXT DEFAULT 'CO2 + Foam',
    spill_kit INTEGER DEFAULT 1,
    secondary_containment INTEGER DEFAULT 1,
    temp_min INTEGER DEFAULT 10,
    temp_max INTEGER DEFAULT 30,
    responsible TEXT DEFAULT '',
    status TEXT DEFAULT 'active',
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS chemicals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    name_en TEXT NOT NULL,
    name_fr TEXT DEFAULT '',
    name_ar TEXT DEFAULT '',
    cas_number TEXT DEFAULT '',
    molecular_formula TEXT DEFAULT '',
    un_number TEXT DEFAULT '',
    packing_group TEXT DEFAULT '',
    gh_class TEXT DEFAULT '',
    signal_word TEXT DEFAULT '',
    pictograms TEXT DEFAULT '[]',
    h_statements TEXT DEFAULT '[]',
    p_statements TEXT DEFAULT '[]',
    physical_state TEXT DEFAULT 'liquid',
    appearance TEXT DEFAULT '',
    odor TEXT DEFAULT '',
    hazard_level TEXT DEFAULT 'medium',
    nfpa_h INTEGER DEFAULT 1,
    nfpa_f INTEGER DEFAULT 0,
    nfpa_r INTEGER DEFAULT 0,
    reactivity_group TEXT DEFAULT 'solvents',
    site_code TEXT NOT NULL DEFAULT 'WTNSB',
    supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
    location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
    quantity REAL DEFAULT 0,
    unit TEXT DEFAULT 'L',
    min_quantity REAL DEFAULT 0,
    capacity REAL DEFAULT 0,
    temp_min REAL,
    temp_max REAL,
    storage_notes TEXT DEFAULT '',
    ppe TEXT DEFAULT '[]',
    first_aid TEXT DEFAULT '{}',
    emergency TEXT DEFAULT '{}',
    environmental TEXT DEFAULT '{}',
    waste_code TEXT DEFAULT '',
    waste_category TEXT DEFAULT '',
    disposal_method TEXT DEFAULT '{}',
    status TEXT DEFAULT 'active',
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_by TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS sds_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chemical_id INTEGER NOT NULL REFERENCES chemicals(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    version TEXT DEFAULT '1.0',
    language TEXT DEFAULT 'en',
    issuer TEXT DEFAULT '',
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    mime_type TEXT DEFAULT 'application/pdf',
    size INTEGER DEFAULT 0,
    issue_date TEXT DEFAULT '',
    expiry_date TEXT DEFAULT '',
    status TEXT DEFAULT 'current',
    uploaded_by TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sds_sync_state (
    chemical_id INTEGER PRIMARY KEY REFERENCES chemicals(id) ON DELETE CASCADE,
    source_id INTEGER, baseline TEXT NOT NULL DEFAULT '{}', warnings TEXT NOT NULL DEFAULT '[]',
    synced_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sds_source_extract (
    chemical_id INTEGER PRIMARY KEY REFERENCES chemicals(id) ON DELETE CASCADE,
    source_id INTEGER,
    payload TEXT NOT NULL DEFAULT '{}',
    extracted_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS inventories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chemical_id INTEGER NOT NULL REFERENCES chemicals(id) ON DELETE CASCADE,
    location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    batch_no TEXT DEFAULT '',
    quantity REAL DEFAULT 0,
    unit TEXT DEFAULT 'L',
    min_level REAL DEFAULT 0,
    expiry_date TEXT,
    received_at TEXT DEFAULT (datetime('now')),
    status TEXT DEFAULT 'ok',
    notes TEXT DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_by TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inventory_id INTEGER REFERENCES inventories(id) ON DELETE SET NULL,
    chemical_id INTEGER NOT NULL,
    location_id INTEGER,
    type TEXT NOT NULL,
    quantity REAL NOT NULL,
    unit TEXT DEFAULT '',
    note TEXT DEFAULT '',
    user_id INTEGER,
    user_name TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS safety_sheets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chemical_id INTEGER NOT NULL REFERENCES chemicals(id) ON DELETE CASCADE,
    language TEXT NOT NULL,
    version INTEGER DEFAULT 1,
    generated_by TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    user_name TEXT DEFAULT '',
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id INTEGER,
    entity_label TEXT DEFAULT '',
    details TEXT DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ingredients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chemical_id INTEGER NOT NULL REFERENCES chemicals(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    cas TEXT DEFAULT '',
    min_pct TEXT DEFAULT '',
    max_pct TEXT DEFAULT '',
    sort INTEGER DEFAULT 0
  );

    CREATE TABLE IF NOT EXISTS translation_memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_hash TEXT NOT NULL,
    source_lang TEXT NOT NULL DEFAULT '',
    target_lang TEXT NOT NULL,
    source_text TEXT NOT NULL,
    target_text TEXT NOT NULL,
    engine TEXT NOT NULL DEFAULT 'glossary',
    reviewed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(source_hash, target_lang)
  );

CREATE TABLE IF NOT EXISTS stock_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    period TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    items_checked INTEGER,
    note TEXT DEFAULT '',
    updated_by TEXT,
    updated_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(location_id, period)
  );

  CREATE TABLE IF NOT EXISTS alert_state (
    key TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    site TEXT,
    entity_type TEXT,
    entity_id INTEGER,
    severity TEXT,
    title TEXT,
    detail TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    first_seen TEXT NOT NULL DEFAULT (datetime('now')),
    last_sent_at TEXT,
    sent_count INTEGER NOT NULL DEFAULT 0,
    resolved_at TEXT
  );

  CREATE TABLE IF NOT EXISTS mail_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dedupe TEXT UNIQUE,
    alert_key TEXT,
    kind TEXT,
    site TEXT,
    severity TEXT,
    recipient_role TEXT,
    to_addr TEXT NOT NULL,
    to_name TEXT,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    html TEXT,
    status TEXT NOT NULL DEFAULT 'queued',
    attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    transport TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    sent_at TEXT
  );

CREATE TABLE IF NOT EXISTS site_settings (
    site_code TEXT PRIMARY KEY,
    fire_number TEXT NOT NULL DEFAULT '31394005',
    civil_number TEXT NOT NULL DEFAULT '198',
    injury_number TEXT NOT NULL DEFAULT '31394004',
    hsee_number TEXT NOT NULL DEFAULT '31394052',
    updated_at TEXT,
    updated_by INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_chemicals_location ON chemicals(location_id);
  CREATE INDEX IF NOT EXISTS idx_ingredients_chemical ON ingredients(chemical_id);
  CREATE INDEX IF NOT EXISTS idx_sds_chemical ON sds_documents(chemical_id);
  CREATE INDEX IF NOT EXISTS idx_inv_chemical ON inventories(chemical_id);
  CREATE INDEX IF NOT EXISTS idx_inv_location ON inventories(location_id);
  CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
  CREATE INDEX IF NOT EXISTS idx_movements_created ON movements(created_at);
  CREATE INDEX IF NOT EXISTS idx_reviews_location ON stock_reviews(location_id, period);
  CREATE INDEX IF NOT EXISTS idx_outbox_status ON mail_outbox(status, created_at);

  /* ── Module 1 : parc machines ────────────────────────────────────────────────
     Un équipement = une identité (code interne, famille, fabricant, modèle, année),
     un emplacement exact (plante + zone + position), des documents (manuel, fiche de
     poste, plan, photo, vidéo) et les documents HSEE que la plateforme en dérive.
     Les fiches et checklists conservent la citation d’origine : une donnée de sécurité
     sans source lisible n’est pas opposable. */
  CREATE TABLE IF NOT EXISTS machines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    family TEXT NOT NULL DEFAULT 'production',
    site_code TEXT NOT NULL DEFAULT 'WTNSB',
    location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
    position TEXT DEFAULT '',
    manufacturer TEXT DEFAULT '',
    model TEXT DEFAULT '',
    serial_number TEXT DEFAULT '',
    year_installed INTEGER,
    status TEXT NOT NULL DEFAULT 'active',
    criticality TEXT NOT NULL DEFAULT 'normal',
    safety_functions TEXT NOT NULL DEFAULT '[]',
    hazard_sources TEXT NOT NULL DEFAULT '[]',
    last_check_at TEXT DEFAULT '',
    next_check_at TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    /* Données de la plaque signalétique et du poste : ce que la page A4 imprime sans qu'on ait à
     * le ressaisir dans l'éditeur de fiche. Textes courts sur une ligne (une ligne = un tracé), et
     * jamais inventés — une case vide s'imprime « à compléter », pas « 0 ». */
    poste_description TEXT NOT NULL DEFAULT '',
    products_handled TEXT NOT NULL DEFAULT '',
    rated_voltage TEXT NOT NULL DEFAULT '',
    rated_pressure TEXT NOT NULL DEFAULT '',
    rated_power TEXT NOT NULL DEFAULT '',
    noise_level TEXT NOT NULL DEFAULT '',
    machine_mass TEXT NOT NULL DEFAULT '',
    required_quals TEXT NOT NULL DEFAULT '',
    purge_note TEXT NOT NULL DEFAULT '',
    /* provenance : {"rated_pressure":{"page":3,"line":"Pression de service : 180 bar","by":"…","at":"…"}}
     * — une valeur reprise de la notice le dit, une valeur saisie à la main ne le dit pas. */
    field_sources TEXT NOT NULL DEFAULT '{}',
    import_note TEXT NOT NULL DEFAULT '',
    created_by TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  /*
   * Le correctif de la FDS simplifiée, par produit : une seule ligne par produit, la rubrique non
   * corrigée restant dérivée de la FDS du fournisseur. ON DELETE CASCADE : retirer le produit
   * emporte sa correction, qui ne décrit plus rien.
   */
  CREATE TABLE IF NOT EXISTS fds_overrides (
    chemical_id INTEGER PRIMARY KEY REFERENCES chemicals(id) ON DELETE CASCADE,
    payload TEXT NOT NULL DEFAULT '{}',
    edited_by TEXT NOT NULL DEFAULT '',
    edited_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- One current product photo; files remain private in data/uploads.
  CREATE TABLE IF NOT EXISTS chemical_photos (
    chemical_id INTEGER PRIMARY KEY REFERENCES chemicals(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL UNIQUE,
    uploaded_by TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Explicit workstation use: stock in the same zone is not evidence of use.
  CREATE TABLE IF NOT EXISTS machine_chemicals (
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    chemical_id INTEGER NOT NULL REFERENCES chemicals(id) ON DELETE CASCADE,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (machine_id, chemical_id)
  );
  CREATE INDEX IF NOT EXISTS idx_machine_chemicals_product ON machine_chemicals(chemical_id);

  CREATE TABLE IF NOT EXISTS machine_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'manual',
    title TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    mime_type TEXT DEFAULT '',
    size INTEGER DEFAULT 0,
    version TEXT DEFAULT '1.0',
    language TEXT DEFAULT 'fr',
    issuer TEXT DEFAULT '',
    pages INTEGER DEFAULT 0,
    text_chars INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'current',
    uploaded_by TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS machine_fiches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    version TEXT NOT NULL DEFAULT '1.0',
    status TEXT NOT NULL DEFAULT 'draft',
    engine TEXT NOT NULL DEFAULT 'rules',
    source_document_id INTEGER REFERENCES machine_documents(id) ON DELETE SET NULL,
    manual_pages INTEGER DEFAULT 0,
    manual_chars INTEGER DEFAULT 0,
    risks TEXT NOT NULL DEFAULT '[]',
    poste TEXT NOT NULL DEFAULT '{}',
    prevention TEXT NOT NULL DEFAULT '[]',
    ppe TEXT NOT NULL DEFAULT '[]',
    loto TEXT NOT NULL DEFAULT '[]',
    critical TEXT NOT NULL DEFAULT '[]',
    warnings TEXT NOT NULL DEFAULT '[]',
    coverage INTEGER NOT NULL DEFAULT 0,
    created_by TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_by TEXT DEFAULT '',
    reviewed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS machine_checklists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    version TEXT NOT NULL DEFAULT '1.0',
    status TEXT NOT NULL DEFAULT 'draft',
    source_fiche_id INTEGER REFERENCES machine_fiches(id) ON DELETE SET NULL,
    engine TEXT NOT NULL DEFAULT 'rules',
    items TEXT NOT NULL DEFAULT '[]',
    created_by TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Emplacements du parc : deux niveaux. kind='subsite' = sous-site propre a une plante (Hall 1,
  -- LTN2...) ; kind='zone' = zone de process partagee par toutes les plantes (site_code = '*'), ce
  -- qui evite qu'un meme nom de zone soit saisi differemment d'une plante a l'autre. active=0 retire
  -- une entree du classement sans casser l'historique des machines qui y sont rattachees.
  CREATE TABLE IF NOT EXISTS machine_areas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('subsite','zone')),
    site_code TEXT NOT NULL DEFAULT '*',
    name TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    notes TEXT DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_machines_site ON machines(site_code, status);
  CREATE INDEX IF NOT EXISTS idx_machines_location ON machines(location_id);
  CREATE INDEX IF NOT EXISTS idx_machdoc_machine ON machine_documents(machine_id, kind);
  CREATE INDEX IF NOT EXISTS idx_machfiche_machine ON machine_fiches(machine_id, id);
  CREATE INDEX IF NOT EXISTS idx_machcheck_machine ON machine_checklists(machine_id, id);
  -- une pièce jointe appartient à une ligne, jamais à deux (même invariant que les FDS, SEC-16)
  CREATE UNIQUE INDEX IF NOT EXISTS idx_machdoc_file ON machine_documents(file_path);
  `);
}

export function getDb(): Database.Database {
  if (!globalThis.__hseeDb) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const db = new Database(DB_PATH);
    // Durability and contention are pinned by the application, never inherited from a library
    // default. Two reasons, both about evidence: the stock ledger and the audit trail are what a
    // safety review relies on after the fact, so a committed write must survive a power loss
    // (synchronous = FULL; a site that prefers throughput sets HSEE_DB_SYNCHRONOUS=1 to go back to
    // NORMAL, with WAL's known window of loss), and a second writer must wait instead of being
    // shown a SQLITE_BUSY error mid-form (busy_timeout).
    db.pragma(`synchronous = ${ENV_FLAG_NORMAL_SYNC ? 'NORMAL' : 'FULL'}`);
    db.pragma('busy_timeout = 8000');
    initSchema(db);
    // Migration: the emergency-contact column was created as `she_number` before the
    // department was renamed HSEE (Health, Safety, Environment & Energy).
    const cols = db.prepare('PRAGMA table_info(site_settings)').all() as { name: string }[];
    if (cols.some(c => c.name === 'she_number') && !cols.some(c => c.name === 'hsee_number')) {
      db.exec('ALTER TABLE site_settings RENAME COLUMN she_number TO hsee_number');
    }
    // Migration: per-plant data isolation. Accounts that are not country-wide are bound to
    // one plant; the two elevated roles (and the historical demo accounts of the main plant)
    // are resolved explicitly so nothing silently loses access on upgrade.
    const ucols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
    if (!ucols.some(c => c.name === 'site_code')) {
      db.exec('ALTER TABLE users ADD COLUMN site_code TEXT');
      db.prepare(`UPDATE users SET site_code = CASE WHEN role IN ('admin','country_manager') THEN NULL ELSE 'WTNSB' END`).run();
    }
    // Migration: a storage zone gets one named responsible account (role store_manager),
    // who enters stock and may create/edit products inside that zone only.
    const lcols = db.prepare('PRAGMA table_info(locations)').all() as { name: string }[];
    if (!lcols.some(c => c.name === 'manager_user_id')) {
      db.exec('ALTER TABLE locations ADD COLUMN manager_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
    }
    // Migration (module 1): the workplace sheet blocks (risk grid, PPE grid, general/individual
    // instructions, emergency block) are STORED with the fiche — an export must reprint exactly what
    // was reviewed and validated, not re-derive the page from data that may have moved since.
    const fcols = db.prepare('PRAGMA table_info(machine_fiches)').all() as { name: string }[];
    if (fcols.length && !fcols.some(c => c.name === 'poste')) {
      db.exec("ALTER TABLE machine_fiches ADD COLUMN poste TEXT NOT NULL DEFAULT '{}'");
    }
    // the index comes after the migration, so it exists on upgraded databases too
    db.exec('CREATE INDEX IF NOT EXISTS idx_locations_manager ON locations(manager_user_id)');
    /* Deux index mesurés, pas devinés (`EXPLAIN QUERY PLAN` sur la base de 731 machines) :
       · la liste des contrôlements à échéance — « `next_check_at <= ?` » balayait les 731 lignes,
         c'est la requête que la passe d'alertes et le tableau de bord relancent à chaque écriture ;
       · le ménage des sessions expirées, qui court désormais à chaque connexion.
       Posés ici et non seulement dans le schéma : une base déjà en service les reçoit au premier
       démarrage, sans réimporter quoi que ce soit. */
    db.exec('CREATE INDEX IF NOT EXISTS idx_machines_next_check ON machines(next_check_at)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)');
    // Migration (module 1): classement du parc en sous-site (par plante) et zone de process
    // (partagée). Les deux colonnes sont nullables : une machine non classée reste licite, elle
    // remonte dans le groupe « non classé » de l'écran et dans les avertissements de la fiche.
    const acols = db.prepare('PRAGMA table_info(machine_areas)').all() as { name: string }[];
    if (!acols.length) {
      db.exec(`CREATE TABLE IF NOT EXISTS machine_areas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK (kind IN ('subsite','zone')),
        site_code TEXT NOT NULL DEFAULT '*',
        name TEXT NOT NULL,
        code TEXT NOT NULL DEFAULT '',
        notes TEXT DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`);
    }
    // la langue du compte, en base : changer de poste ne doit pas remettre l'interface en français
    // par défaut chez un utilisateur anglophone (ni l'inverse). 'fr' est la valeur de départ.
    const ulangCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
    if (!ulangCols.some(c => c.name === 'lang')) {
      db.exec("ALTER TABLE users ADD COLUMN lang TEXT NOT NULL DEFAULT 'fr'");
    }
    const mcols = db.prepare('PRAGMA table_info(machines)').all() as { name: string }[];
    /* L'annexe 5 annotie la photo du poste de deux repères : l'emplacement du bouton d'arrêt d'urgence
     * et celui du bouton de mise en marche. Sans case pour les recevoir, la fiche imprimée ne pouvait
     * pas dire où ils sont — elle le dit maintenant, et le dit absent quand il ne l'est pas. */
    if (!mcols.some(c => c.name === 'stop_button_at')) {
      db.exec("ALTER TABLE machines ADD COLUMN stop_button_at TEXT NOT NULL DEFAULT ''");
      db.exec("ALTER TABLE machines ADD COLUMN start_button_at TEXT NOT NULL DEFAULT ''");
    }
    /*
     * La pièce jointe que la page au poste montre comme « Photo : ». NULL = le comportement d'avant,
     * la dernière image du dossier ; un id de document = le choix explicite de l'exploitant (une
     * figure extraite du manuel, ou une photo téléversée tardivement). La référence est SET NULL :
     * supprimer le document rendu fait retomber la fiche sur le dossier, pas sur une page blanche.
     */
    if (!mcols.some(c => c.name === 'photo_doc_id')) {
      db.exec('ALTER TABLE machines ADD COLUMN photo_doc_id INTEGER REFERENCES machine_documents(id) ON DELETE SET NULL');
    }
    if (!mcols.some(c => c.name === 'subsite_id')) {
      db.exec('ALTER TABLE machines ADD COLUMN subsite_id INTEGER REFERENCES machine_areas(id) ON DELETE SET NULL');
    }
    if (!mcols.some(c => c.name === 'zone_id')) {
      db.exec('ALTER TABLE machines ADD COLUMN zone_id INTEGER REFERENCES machine_areas(id) ON DELETE SET NULL');
    }
    /* Le dossier d'une machine s'étoffe : description de poste, produits manipulés, grandeurs de la
     * plaque, habilitations, consigne de purge — tout ce que la fiche au poste imprimait « à compléter »
     * faute de case. Une colonne par valeur, ajoutée une seule fois (PRAGMA table_info fait foi) : un
     * ALTER qui échouerait à demi ne doit pas faire perdre les colonées d'après. */
    const MACHINE_PLATE_COLS: [string, string][] = [
      ['poste_description', "TEXT NOT NULL DEFAULT ''"],
      ['products_handled', "TEXT NOT NULL DEFAULT ''"],
      ['rated_voltage', "TEXT NOT NULL DEFAULT ''"],
      ['rated_pressure', "TEXT NOT NULL DEFAULT ''"],
      ['rated_power', "TEXT NOT NULL DEFAULT ''"],
      ['noise_level', "TEXT NOT NULL DEFAULT ''"],
      ['machine_mass', "TEXT NOT NULL DEFAULT ''"],
      ['required_quals', "TEXT NOT NULL DEFAULT ''"],
      ['purge_note', "TEXT NOT NULL DEFAULT ''"],
      ['field_sources', "TEXT NOT NULL DEFAULT '{}'"],
      ['import_note', "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [col, decl] of MACHINE_PLATE_COLS) {
      if (!mcols.some(c => c.name === col)) db.exec(`ALTER TABLE machines ADD COLUMN ${col} ${decl}`);
    }
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_machine_area_name ON machine_areas(kind, site_code, lower(name));
             CREATE INDEX IF NOT EXISTS idx_machine_area_site ON machine_areas(site_code, kind, active);`);
    seedMachineAreas(db);
    // Migration: translation_memory must be unique per (source_hash, target_lang), not source_hash alone.
    const tmSql = (db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='translation_memory'`).get() as { sql?: string } | undefined)?.sql ?? '';
    if (tmSql && /source_hash\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(tmSql)) {
      db.exec(`
        BEGIN;
        CREATE TABLE translation_memory_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_hash TEXT NOT NULL,
          source_lang TEXT NOT NULL DEFAULT '',
          target_lang TEXT NOT NULL,
          source_text TEXT NOT NULL,
          target_text TEXT NOT NULL,
          engine TEXT NOT NULL DEFAULT 'glossary',
          reviewed INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(source_hash, target_lang)
        );
        INSERT OR IGNORE INTO translation_memory_new (id, source_hash, source_lang, target_lang, source_text, target_text, engine, reviewed, created_at)
        SELECT id, source_hash, source_lang, target_lang, source_text, target_text, engine, reviewed, created_at FROM translation_memory;
        DROP TABLE translation_memory;
        ALTER TABLE translation_memory_new RENAME TO translation_memory;
        COMMIT;
      `);
    }
    globalThis.__hseeDb = db;
  }
  return globalThis.__hseeDb;
}

/** Run a raw query returning rows */
/**
 * Le référentiel d'emplacements du parc, au premier démarrage.
 *
 * Les sous-sites viennent de la structure réelle des plantes (WTNSO : LTN1, LTN2, LTN4 ;
 * WTNSB : Hall 1, Hall 2) et les zones de process sont **communes à toutes les plantes** : un
 * « Parc coupe » s'écrit de la même façon à Sousse et à Monastir, sinon le classement du parc
 * devient introuvable. Une plante qui a besoin d'une zone supplémentaire l'ajoute depuis l'écran ;
 * rien ici n'est figé.
 */
function seedMachineAreas(db: Database.Database) {
  const n = db.prepare('SELECT COUNT(*) n FROM machine_areas').get() as { n: number };
  if (n.n > 0) return;
  const ins = db.prepare(
    `INSERT INTO machine_areas (kind, site_code, name, code, notes) VALUES (?, ?, ?, ?, '')`
  );
  const subsites: [string, string[]][] = [
    ['WTNSB', ['Hall 1', 'Hall 2']],
    ['WTNSO', ['LTN1', 'LTN2', 'LTN4']],
  ];
  for (const [site, names] of subsites) {
    for (const name of names) ins.run('subsite', site, name, `${site}-${name.toUpperCase().replace(/\s+/g, '-')}`);
  }
  const zones = [
    'Magasin import', 'Parc coupe', 'VKF', 'Pagoda', 'Montage', 'Moussage',
    'Magasin export', 'Atelier technique', 'Atelier bâtiment', 'Zone déchets',
  ];
  for (const name of zones) ins.run('zone', '*', name, name.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, ''));
}

export function all<T = any>(sql: string, ...params: any[]): T[] {
  return getDb().prepare(sql).all(...params) as T[];
}

/** Run a raw query returning first row */
export function get<T = any>(sql: string, ...params: any[]): T | undefined {
  return getDb().prepare(sql).get(...params) as T | undefined;
}

/** Execute a write statement */
export function run(sql: string, ...params: any[]): Database.RunResult {
  return getDb().prepare(sql).run(...params);
}

/**
 * One atomic unit of work for every mutation of safety-relevant data (stock, lots, aggregates).
 *
 * The callback must stay synchronous: `better-sqlite3` holds the transaction only for its
 * duration, and an `await` inside it would hand the connection to another request mid-write,
 * which is exactly the window this helper exists to close. Anything thrown rolls the whole unit
 * back, so a movement can never exist without the quantity it moved.
 */
export function tx<T>(fn: () => T): T {
  return getDb().transaction(fn)();
}

/**
 * `chemicals.quantity` is not a second book of accounts to keep in step by hand. As soon as a
 * product has lots, its declared quantity *is* the sum of those lots: recomputed in the same
 * transaction as the lot change, so total and ledger cannot drift, and so no `MAX(0, …)` clamp
 * can quietly swallow a correction that did not fit. Removing the last lot therefore takes the
 * product to 0 — nothing is stored, so nothing may be declared. A sheet-only product (no lot ever
 * received) keeps the value typed on its form, because that write path is not a stock write.
 * That is the whole rule, stated here rather than implied by three call sites.
 */
export function syncChemicalQuantity(chemicalId: number | null | undefined): void {
  if (!chemicalId) return;
  run(`UPDATE chemicals SET quantity = (SELECT COALESCE(SUM(quantity), 0) FROM inventories WHERE chemical_id = ?) WHERE id = ?`,
    chemicalId, chemicalId);
}

/**
 * Where a stored SDS file actually lives, and the ONLY way the application is allowed to find it.
 *
 * `sds_documents.file_path` used to hold the absolute path of the machine that wrote the row —
 * which made every « document officiel » unreadable as soon as the project moved (a folder copied
 * to another server, an archive unzipped on Windows) and, worse, let the download and delete
 * handlers touch *any* path the database happened to contain. The stored value is now the file name
 * inside `data/uploads`, and legacy absolute values are resolved by their base name: a document
 * can therefore never be read, nor deleted, outside the upload directory.
 */
export function uploadPath(value: string | null | undefined): string | null {
  const name = String(value ?? '').trim();
  if (!name) return null;
  return path.join(UPLOAD_DIR, path.basename(name.replace(/\\/g, '/')));
}

/** Same as `uploadPath`, but only when the file is really on disk. */
export function uploadFile(value: string | null | undefined): string | null {
  const p2 = uploadPath(value);
  return p2 && fs.existsSync(p2) ? p2 : null;
}

export function nowIso(): string {
  return new Date().toISOString();
}
