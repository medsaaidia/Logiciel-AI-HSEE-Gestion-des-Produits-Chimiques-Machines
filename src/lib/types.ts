// Shared TypeScript types for the HSEE platform

export type Role = 'admin' | 'country_manager' | 'hsee_manager' | 'supervisor' | 'store_manager' | 'operator';

export interface User {
  id: number;
  /** Plant the account is bound to; null = country-wide (admin, HSEE country manager). */
  site_code: string | null;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
  /** Langue de l'interface et des documents générés (défaut : français). */
  lang?: 'fr' | 'en';
  department: string;
  phone: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

export type SessionUser = Omit<User, 'password_hash'>;

export interface Supplier {
  id: number;
  code: string;
  name: string;
  contact: string;
  email: string;
  phone: string;
  address: string;
  country: string;
  website: string;
  certification: string;
  rating: number;
  status: 'active' | 'probation' | 'blocked';
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface LocationRow {
  id: number;
  code: string;
  site_code: string;
  name: string;
  building: string;
  zone: string;
  category: 'storage' | 'production' | 'waste' | 'laboratory';
  capacity_units: number;
  ventilation: string;
  fire_extinguisher: string;
  spill_kit: number;
  secondary_containment: number;
  temp_min: number;
  temp_max: number;
  responsible: string;
  /** account named responsible for the zone: stock entry, capacities, product create/edit in this zone only */
  manager_user_id?: number | null;
  status: 'active' | 'restricted' | 'maintenance';
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface Chemical {
  photo_version?: string | null;
  id: number;
  ref: string;
  name_en: string;
  name_fr: string;
  name_ar: string;
  cas_number: string;
  molecular_formula: string;
  un_number: string;
  packing_group: string;
  gh_class: string;
  signal_word: 'Danger' | 'Warning' | '';
  pictograms: string; // JSON array
  h_statements: string; // JSON array
  p_statements: string; // JSON array
  physical_state: 'liquid' | 'solid' | 'paste' | 'gas' | 'aerosol';
  appearance: string;
  odor: string;
  hazard_level: 'low' | 'medium' | 'high' | 'critical';
  nfpa_h: number;
  nfpa_f: number;
  nfpa_r: number;
  reactivity_group: string;
  site_code: string;
  supplier_id: number | null;
  location_id: number | null;
  quantity: number;
  unit: string;
  min_quantity: number;
  capacity: number;
  temp_min: number | null;
  temp_max: number | null;
  storage_notes: string;
  ppe: string; // JSON array of PPE codes
  first_aid: string; // JSON {en,fr,ar}
  emergency: string; // JSON {spill:{en,fr,ar}, fire:{en,fr,ar}}
  environmental: string; // JSON {en,fr,ar}
  waste_code: string;
  waste_category: string;
  disposal_method: string; // JSON {en,fr,ar}
  status: 'active' | 'restricted' | 'discontinued';
  notes: string;
  created_at: string;
  updated_at: string;
  created_by: string;
}

export interface SdsDocument {
  id: number;
  chemical_id: number;
  title: string;
  version: string;
  language: 'en' | 'fr' | 'ar' | 'multi';
  issuer: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  size: number;
  issue_date: string;
  expiry_date: string;
  status: 'current' | 'expiring' | 'expired' | 'draft';
  uploaded_by: string;
  created_at: string;
}

export interface InventoryRow {
  id: number;
  chemical_id: number;
  location_id: number;
  batch_no: string;
  quantity: number;
  unit: string;
  min_level: number;
  expiry_date: string | null;
  received_at: string;
  status: 'ok' | 'low' | 'expired' | 'quarantine' | 'waste';
  notes: string;
  updated_at: string;
  updated_by: string;
}

export interface Movement {
  id: number;
  inventory_id: number | null;
  chemical_id: number;
  location_id: number | null;
  type: 'receive' | 'issue' | 'adjust' | 'transfer' | 'dispose';
  quantity: number;
  unit: string;
  note: string;
  user_id: number | null;
  user_name: string;
  created_at: string;
}

export interface AuditEntry {
  id: number;
  user_id: number | null;
  user_name: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  entity_label: string;
  details: string;
  created_at: string;
}

export interface SafetySheet {
  id: number;
  chemical_id: number;
  language: 'en' | 'fr' | 'ar';
  version: number;
  generated_by: string;
  created_at: string;
}

export interface Session {
  token: string;
  user_id: number;
  expires_at: string;
  created_at: string;
}

export type Trilingual = { en: string; fr: string; ar: string };
export type TrilingualBlock = { spill: Trilingual; fire: Trilingual };

/** Parsed chemical convenience type */
export interface ChemicalFull extends Omit<Chemical, 'pictograms' | 'h_statements' | 'p_statements' | 'ppe' | 'first_aid' | 'emergency' | 'environmental' | 'disposal_method'> {
  sds_sync?: { source_id: number | null; synced_at: string; warnings: string[] } | null;
  pictograms: string[];
  h_statements: string[];
  p_statements: string[];
  ppe: string[];
  first_aid: Trilingual;
  emergency: TrilingualBlock;
  environmental: Trilingual;
  disposal_method: Trilingual;
}
