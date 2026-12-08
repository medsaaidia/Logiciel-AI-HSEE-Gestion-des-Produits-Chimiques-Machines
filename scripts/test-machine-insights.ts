import assert from 'node:assert/strict';
import { checkState, machineInsights, matchesMachineGap, compareMachines, inspectionQueue, csvCell, spreadsheetCsv } from '../src/lib/machine-insights';
const today = '2026-10-30';
assert.equal(checkState('2026-10-29', today), 'overdue');
assert.equal(checkState(today, today), 'soon');
assert.equal(checkState('2026-11-29', today), 'soon');
assert.equal(checkState('2026-11-30', today), 'planned');
assert.equal(checkState(null, today), 'unplanned');
assert.equal(checkState('2026-02-30', today), 'unplanned');
assert.equal(checkState('2026-10-30T00:00:00', today), 'unplanned');
const rows = [
  { status:'active', family:'presses', next_check_at:'2026-10-29', manual_count:0, fiche_count:0, subsite_id:1, zone_id:null, criticality:'safety_critical' },
  { status:'maintenance', family:'presses', next_check_at:'2026-11-29', manual_count:1, fiche_count:1, fiche_status:'draft', subsite_id:1, zone_id:2, position:'A' },
  { status:'active', family:'autre', next_check_at:null, manual_count:1, fiche_count:1, fiche_status:'validated', subsite_id:1, zone_id:2 },
];
const result = machineInsights(rows, today);
assert.equal(result.total, 3); assert.equal(result.overdue, 1); assert.equal(result.soon, 1); assert.equal(result.unplanned, 1);
assert.equal(result.noManual, 1); assert.equal(result.noFiche, 1); assert.equal(result.unclassified, 1); assert.equal(result.review, 1); assert.equal(result.critical, 1);
assert.deepEqual(result.statuses, [['active', 2], ['maintenance', 1]]);
assert.deepEqual(result.families, [['presses', 2], ['autre', 1]]);
for (const [gap, expected] of [['check_due', 3], ['fiche_draft', 1], ['check_overdue', 1], ['check_soon', 1], ['check_unplanned', 1], ['no_manual', 1], ['no_fiche', 1], ['fiche_review', 1], ['critical', 1], ['unclassified', 1]] as const) assert.equal(rows.filter(r => matchesMachineGap(r, gap, today)).length, expected, gap);
assert.equal(matchesMachineGap({next_check_at:'2026-12-01'}, 'check_due', today),false);
assert.equal(matchesMachineGap({next_check_at:'not-a-date'}, 'check_due', today),true);
assert.equal(matchesMachineGap({fiche_status:'rejected'}, 'fiche_draft', today),false);
assert.equal(machineInsights([], today).total, 0);
console.log('Machine insights: date boundaries, unknowns, counts and filters — ALL PASS');

const queueRows = [
  { id: 1, ref: 'M-2', name: 'Étau', next_check_at: '2026-10-01' },
  { id: 2, ref: 'M-10', name: 'Presse', next_check_at: '2026-10-01' },
  { id: 3, ref: 'M-1', name: 'Autre', next_check_at: null },
  { id: 4, ref: 'M-3', name: 'Test', next_check_at: 'not-a-date' },
  { id: 5, ref: 'M-4', name: 'Test', next_check_at: '2026-11-01' },
  { id: 6, ref: 'M-5', name: 'Test', next_check_at: '2026-12-01' },
];
assert.deepEqual(inspectionQueue(queueRows, 'overdue', today).map(m => m.ref), ['M-2', 'M-10']);
assert.deepEqual(inspectionQueue(queueRows, 'soon', today).map(m => m.ref), ['M-4']);
assert.deepEqual(inspectionQueue(queueRows, 'unplanned', today).map(m => m.ref), ['M-1', 'M-3']);
assert.deepEqual(queueRows.slice().sort((a,b) => compareMachines(a,b,'next_check',today)).map(m => m.ref), ['M-2','M-10','M-4','M-5','M-1','M-3']);
assert.deepEqual(queueRows.slice().sort((a,b) => compareMachines(a,b,'name',today)).slice(0,2).map(m => m.ref), ['M-1','M-2']);
assert.equal(csvCell('=2+2'), "\"'=2+2\"");
assert.equal(csvCell('  @cmd'), "\"'  @cmd\"");
assert.equal(csvCell('\tbenign'), "\"'\tbenign\"");
assert.equal(csvCell('Valve; \"A\"\nB'), '\"Valve; \"\"A\"\"\nB\"');
assert.equal(spreadsheetCsv([['ref','name'], ['M-1','a;b']]), '\uFEFF\"ref\";\"name\"\r\n\"M-1\";\"a;b\"\r\n');
console.log('Inspection queues, sorting and spreadsheet-safe CSV — ALL PASS');
