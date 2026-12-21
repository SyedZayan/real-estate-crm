// Run with Node 24 from the repository root.
import assert from 'node:assert/strict';
import { parseLeads } from '../src/lib/lead-csv.ts';
const header = 'first_name,last_name,phone';
const row = 'Test,Buyer,03001234567';
const [lead] = parseLeads('\uFEFF'+header+',locality\r\n'+row+',"A, ""B"""\r\n','director');
assert.equal(lead.locality,'A, "B"');
assert.equal(lead.phone,'03001234567');
assert.equal(lead.created_by,'director');
assert.equal(lead.assigned_to,'Round robin');
assert.equal(lead.budget_currency,'PKR');
for (const [input, expected] of [
  ['website', 'Website'], ['referral', 'Referral'], ['walk_in', 'Walk-in'],
  ['social_media', 'Social Media'], ['REAL_ESTATE_PORTAL', 'Real Estate Portal'],
  ['cold-call', 'Cold Call'], ['Walk-in', 'Walk-in'], ['', 'Website'],
]) {
  const [record] = parseLeads(header+',source\n'+row+','+input,'director');
  assert.equal(record.source,expected);
}
assert.throws(()=>parseLeads(header+',source\n'+row+',other','director'), /Row 2, source/);
assert.throws(()=>parseLeads(header+',email\n'+row+',\n'+row+',bad','director'), /Row 3, email/);
assert.throws(()=>parseLeads(header+',budget_max\n'+row+',abc','director'), /Row 2, budget_max/);
for (const csv of [
  header,
  header+',phone\n'+row+',03001234568',
  header+',email\n'+row+',invalid',
  header+',budget_min,budget_max\n'+row+',100,50',
  header+',locality\n'+row+',"unterminated',
  header+'\n'+Array(101).fill(row).join('\n'),
]) assert.throws(()=>parseLeads(csv,'director'));
console.log('Passed lead CSV parsing, defaults, escaping and validation.');
