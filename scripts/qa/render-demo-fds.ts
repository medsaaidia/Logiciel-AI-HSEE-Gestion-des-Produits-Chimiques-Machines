/*
 * Renders the FDS simplifiée for a row shaped like the one the platform produced from an
 * English OSHA-format SDS (gas / characteristic / raw section text in every field), to
 * show that the printed sheet stays French.  npx tsx scripts/qa/render-demo-fds.ts
 */
import fs from 'node:fs';
import { buildFdsSimplified } from '../../src/lib/fds-simple';

const EN_SDS = '5.1 Extinguishing media Suitable extinguishing media Water spray, BC-powder, Carbon dioxide (CO2) '
  + 'Unsuitable extinguishing media Water jet 5.3 Advice for firefighters Coordinate firefighting Page: 4 / 13 '
  + 'Safety Data Sheet acc. to 29 CFR 1910.1200 App D P-80® Emulsion Temporary Rubber Assembly Lubricant Date of issue:';
const EN_SPILL = '6.1 Personal precautions, protective equipment and emergency procedures Remove persons to safety. '
  + '6.2 Environmental precautions Keep away from drains, surface and ground water. 6.3 Methods and material for '
  + 'containment and cleaning up Wipe up with absorbent material (e.g. cloth, fleece). Collect spillage: Sawdust, Sand.';
const EN_FIRST = '4.1 Description of first-aid measures General notes Do not leave affected person unattended. '
  + 'Remove victim out of the danger area. Keep affected person warm, still and covered. In case of unconsciousness '
  + 'place person in the recovery position. Never give anything by mouth. Following skin contact Wash with plenty of soap and water.';

(async () => {
  const bytes = await buildFdsSimplified({
    id: 98, ref: '2025-98', name_en: 'P-80® Emulsion', name_fr: 'P-80® Emulsion',
    physical_state: 'gas', appearance: 'Liquid (as supplied)', odor: 'characteristic',
    signal_word: '', gh_class: 'Not classified', hazard_level: 'low',
    h_statements: JSON.stringify(['H317']), p_statements: JSON.stringify(['P261', 'P280', 'P302+P352']),
    pictograms: JSON.stringify([]), ppe: JSON.stringify(['neoprene_gloves', 'goggles', 'chemical_apron', 'half_mask']),
    storage_notes: 'Substances to avoid: acids, oxidizing agents. 7.1 Precautions for safe handling Use local and general '
      + 'ventilation. United States: en Page: 4 / 13 Safety Data Sheet acc. to 29 CFR 1910.1200 App D',
    first_aid: JSON.stringify({ en: EN_FIRST, fr: EN_FIRST }),
    emergency: JSON.stringify({ fire: { en: EN_SDS, fr: EN_SDS }, spill: { en: EN_SPILL, fr: EN_SPILL } }),
    environmental: JSON.stringify({ fr: EN_SPILL }), disposal_method: JSON.stringify({ fr: EN_SDS }),
    site_code: 'WTNSB', un_number: '', packing_group: '',
  });
  fs.writeFileSync('data/exports/fds-demo-apres.pdf', Buffer.from(bytes));
  console.log('wrote data/exports/fds-demo-apres.pdf');
})();
