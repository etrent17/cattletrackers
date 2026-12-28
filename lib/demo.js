const crypto = require('crypto');
const { pool } = require('../db');
const { hashPassword } = require('./password');

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

// tag, name/breed, gender, birth, weight, last calving, expected calving, medications, status, notes
const herd = () => [
  ['CT-001', 'Daisy Angus', 'female', day(-1700), 1380, day(-66), day(271), 'Vitamin B12', 'healthy', 'Good mother; due for routine hoof trim.'],
  ['CT-002', 'Bessie Simmental', 'female', day(-1200), 1020, day(-365), day(9), '', 'pregnant', 'Due soon; move to the calving pen.'],
  ['CT-003', 'Bull Maximus', 'male', day(-2000), 2150, null, null, 'Vaccination', 'healthy', 'Primary herd sire.'],
  ['CT-004', 'Moo Moo Charolais', 'female', day(-1400), 1140, day(-340), day(14), '', 'pregnant', 'Confirmed pregnant via ultrasound.'],
  ['CT-005', 'Clover Angus', 'female', day(-1300), 1120, day(-120), null, 'Anti-inflammatory', 'under_treatment', 'Mild lameness; monitor daily.'],
  ['CT-006', 'Maple Hereford', 'female', day(-1600), 1210, day(-310), day(45), '', 'healthy', 'Calm temperament; easy calver.'],
  ['CT-007', 'Buttercup Limousin', 'female', day(-900), 980, null, null, 'Antibiotics', 'quarantine', 'Isolated pending vet check.'],
  ['CT-008', 'Ranger Angus', 'male', day(-700), 1650, null, null, '', 'healthy', 'Young bull; growing well.'],
];

// Calving history by tag: days ago, calf sex, calf tag, birth weight, ease, outcome, notes.
// The newest event of each cow must be on her last calving date above.
const calvings = () => ({
  'CT-001': [
    [-66, 'female', 'CT-021', 88, 'unassisted', 'alive', 'Up and nursing within the hour.'],
    [-460, 'male', '', 95, 'assisted', 'alive', 'Large calf; light pull needed.'],
    [-850, 'female', '', 82, 'unassisted', 'alive', ''],
  ],
  'CT-002': [
    [-365, 'female', '', 61, 'unassisted', 'alive', ''],
    [-745, 'male', '', 64, 'unassisted', 'stillborn', 'Born overnight; vet found no cause.'],
  ],
  'CT-004': [[-340, 'male', '', 79, 'unassisted', 'alive', '']],
  'CT-005': [[-120, 'female', 'CT-019', 74, 'caesarean', 'alive', 'Breech presentation; vet attended.']],
  'CT-006': [
    [-310, 'male', '', 85, 'unassisted', 'alive', ''],
    [-690, 'female', '', 80, 'unassisted', 'alive', 'Easy calver, as usual.'],
  ],
});

// Breeding records (feature 09) by tag: days ago, method, sire (a bull's cow number in this herd,
// or free text), technician, notes. Each cow's newest breeding is 283 days before her expected
// calving date above, and after her last calving.
const breedings = () => ({
  'CT-001': [[-12, 'ai', 'Select Sires 7HO14000', 'J. Miller', 'Standing heat in the morning.']],
  'CT-002': [[-274, 'ai', 'ABS 29JE4012', 'J. Miller', '']],
  'CT-004': [[-269, 'natural', 'CT-003', '', 'Pasture bred.']],
  'CT-005': [[-60, 'natural', 'CT-008', '', '']],
  'CT-006': [[-238, 'ai', 'Genex 1HO13900', 'J. Miller', 'Not yet checked.']],
});

// Pregnancy checks by tag, each for that cow's breeding above: days ago, result, method, notes.
// The newest result matches the status above (CT-002 and CT-004 Pregnant; CT-005 open, no date).
const pregnancyChecks = () => ({
  'CT-002': [[-235, 'pregnant', 'palpation', '']],
  'CT-004': [
    [-230, 'pregnant', 'palpation', ''],
    [-70, 'pregnant', 'ultrasound', 'Confirmed by ultrasound; single calf.'],
  ],
  'CT-005': [[-25, 'open', 'ultrasound', 'Open. Rebreed once the lameness clears.']],
});

// Weight history by tag (feature 10): days ago, weight in lbs, notes. The newest weighing of each
// animal must equal its weight in herd() above, because cattle.weight follows the weighings.
const weighings = () => ({
  'CT-001': [[-14, 1380, 'Fall weigh-in'], [-120, 1335, ''], [-240, 1300, 'Condition check'], [-365, 1350, '']],
  'CT-002': [[-14, 1020, 'Heavy in calf'], [-120, 960, ''], [-240, 935, '']],
  'CT-003': [[-14, 2150, ''], [-120, 2110, ''], [-240, 2060, ''], [-365, 2005, '']],
  'CT-004': [[-14, 1140, ''], [-120, 1085, ''], [-240, 1060, '']],
  'CT-005': [[-14, 1120, 'Lost condition while lame'], [-60, 1150, ''], [-120, 1135, ''], [-240, 1110, '']],
  'CT-006': [[-14, 1210, ''], [-120, 1190, ''], [-240, 1165, '']],
  'CT-007': [[-14, 980, 'Weighed in quarantine'], [-120, 940, ''], [-240, 885, '']],
  'CT-008': [[-14, 1650, 'Growing well'], [-120, 1395, ''], [-240, 1120, ''], [-365, 850, 'Weaning weight']],
});

// Medical records (feature 08) by tag: days ago given, type, product, dose, route, given by,
// next due (days from today) or null, withdrawal until (days from today) or null, notes.
// Includes follow-ups that are overdue, due within a week and later, and running withdrawals.
const treatments = () => ({
  'CT-001': [
    [-180, 'vaccination', 'Bovi-Shield Gold 5', '2 mL', 'Subcutaneous', 'Dr. Patel', 3, null, 'Annual booster due.'],
    [-30, 'treatment', 'Vitamin B12', '10 mL', 'Intramuscular', 'Farm staff', null, null, ''],
  ],
  'CT-002': [[-60, 'treatment', 'Penicillin G', '30 mL', 'Intramuscular', 'Dr. Patel', null, -50, 'Mild infection, cleared.']],
  'CT-003': [[-369, 'vaccination', 'Ultrabac 7', '5 mL', 'Subcutaneous', 'Farm staff', -4, null, 'Clostridial booster.']],
  'CT-005': [
    [-12, 'vet_visit', '', '', '', 'Dr. Patel', null, null, 'Lameness exam, front left hoof.'],
    [-10, 'treatment', 'Meloxicam', '15 mL', 'Subcutaneous', 'Dr. Patel', 20, 5, 'Recheck the hoof at the next visit.'],
  ],
  'CT-006': [[-45, 'vet_visit', '', '', '', 'Dr. Patel', null, null, 'Pregnancy check: confirmed.']],
  'CT-007': [
    [-20, 'vet_visit', '', '', '', 'Dr. Patel', null, null, 'Quarantine check; respiratory signs.'],
    [-20, 'treatment', 'Oxytetracycline', '20 mL', 'Intramuscular', 'Dr. Patel', 1, 8, 'Second course if still coughing.'],
  ],
  'CT-008': [
    [-400, 'vaccination', 'Bovi-Shield Gold 5', '2 mL', 'Subcutaneous', 'Farm staff', -35, null, ''],
    [-35, 'vaccination', 'Bovi-Shield Gold 5', '2 mL', 'Subcutaneous', 'Farm staff', 330, null, ''],
  ],
});

// Sample financial records (feature 11): date, kind, category, amount, cow number or null, description
const transactions = () => [
  [day(-150), 'expense', 'Feed', '1840.00', null, 'Hay, 80 round bales'],
  [day(-140), 'income', 'Sale to meat packer', '2315.60', null, 'Sold three steers to the packer'],
  [day(-120), 'expense', 'Vet and medicine', '185.40', 'CT-005', 'Lameness exam and anti-inflammatory'],
  [day(-110), 'income', 'Private sale', '2290.15', null, 'Sold two heifers to a neighbouring farm'],
  [day(-95), 'expense', 'Equipment', '649.99', null, 'Replacement water trough'],
  [day(-80), 'income', 'Sale of cull cows', '2402.80', null, 'Sold three cull cows'],
  [day(-70), 'expense', 'Breeding', '120.00', 'CT-004', 'Pregnancy check by ultrasound'],
  [day(-60), 'expense', 'Labour', '960.00', null, 'Seasonal help, two weeks'],
  [day(-45), 'income', 'Sale to meat packer', '1450.00', null, 'Sold two weaned steers'],
  [day(-30), 'expense', 'Feed', '725.25', null, 'Mineral supplement and grain'],
  [day(-20), 'expense', 'Vet and medicine', '210.00', 'CT-007', 'Quarantine vet visit and antibiotics'],
  [day(-10), 'income', 'Sale to meat packer', '2350.35', null, 'Sold four steers to the packer'],
];

async function createDemoUser() {
  const email = `demo-${crypto.randomBytes(6).toString('hex')}@demo.invalid`;
  const hash = await hashPassword(crypto.randomBytes(32).toString('hex'));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      "INSERT INTO users (email, password_hash, role, is_demo) VALUES ($1, $2, 'user', true) RETURNING id, email, role",
      [email, hash]
    );
    const user = rows[0];
    const history = calvings();
    const weights = weighings();
    for (const c of herd()) {
      const cow = await client.query(
        `INSERT INTO cattle (owner_id, tag_number, name_breed, gender, birth_date, weight,
           last_calving_date, expected_calving_date, medications, health_status, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [user.id, ...c]
      );
      for (const [daysAgo, sex, calfTag, weight, ease, outcome, notes] of history[c[0]] || []) {
        await client.query(
          `INSERT INTO calving_events (cattle_id, owner_id, calving_date, calf_sex, calf_tag,
             birth_weight, ease, outcome, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [cow.rows[0].id, user.id, day(daysAgo), sex, calfTag || null, weight, ease, outcome, notes || null]
        );
      }
      for (const [daysAgo, weight, notes] of weights[c[0]] || []) {
        await client.query(
          'INSERT INTO weighings (cattle_id, owner_id, date, weight, notes) VALUES ($1,$2,$3,$4,$5)',
          [cow.rows[0].id, user.id, day(daysAgo), weight, notes || null]
        );
      }
    }
    await insertDemoTreatments(client, user.id);
    await insertDemoTransactions(client, user.id);
    await insertDemoBreedings(client, user.id);
    await client.query('COMMIT');
    return user;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Inserts the sample treatments, then sets each animal's withdrawal_until as routes/treatments.js would.
async function insertDemoTreatments(client, userId) {
  for (const [tag, rows] of Object.entries(treatments())) {
    for (const [given, type, product, dose, route, givenBy, nextDue, withdrawal, notes] of rows) {
      await client.query(
        `INSERT INTO treatments (cattle_id, owner_id, date_given, type, product, dose, route, given_by,
           next_due_date, withdrawal_until, notes)
         VALUES ((SELECT id FROM cattle WHERE owner_id = $1 AND tag_number = $2), $1, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [userId, tag, day(given), type, product || null, dose || null, route || null, givenBy || null,
          nextDue == null ? null : day(nextDue), withdrawal == null ? null : day(withdrawal), notes || null]
      );
    }
  }
  await client.query(
    `UPDATE cattle c SET withdrawal_until = (SELECT max(withdrawal_until) FROM treatments t WHERE t.cattle_id = c.id)
     WHERE c.owner_id = $1`,
    [userId]
  );
}

async function insertDemoTransactions(client, userId) {
  for (const [date, kind, category, amount, tag, description] of transactions()) {
    await client.query(
      `INSERT INTO transactions (owner_id, date, kind, category, amount, cattle_id, description)
       VALUES ($1, $2, $3, $4, $5, (SELECT id FROM cattle WHERE owner_id = $1 AND tag_number = $6), $7)`,
      [userId, date, kind, category, amount, tag, description]
    );
  }
}

async function insertDemoBreedings(client, userId) {
  const cowId = `(SELECT id FROM cattle WHERE owner_id = $1 AND tag_number = $2)`;
  const checks = pregnancyChecks();
  for (const [tag, events] of Object.entries(breedings())) {
    for (const [daysAgo, method, sire, technician, notes] of events) {
      const bull = await client.query(
        `SELECT id, tag_number, name_breed FROM cattle WHERE owner_id = $1 AND tag_number = $2 AND gender = 'male'`,
        [userId, sire]
      );
      const b = bull.rows[0];
      const { rows } = await client.query(
        `INSERT INTO breeding_events (cattle_id, owner_id, breeding_date, method, sire, sire_cattle_id, technician, notes)
         VALUES (${cowId}, $1, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [userId, tag, day(daysAgo), method, b ? `${b.tag_number} ${b.name_breed}` : sire, b ? b.id : null, technician || null, notes || null]
      );
      for (const [checkDaysAgo, result, checkMethod, checkNotes] of checks[tag] || []) {
        await client.query(
          `INSERT INTO pregnancy_checks (cattle_id, owner_id, check_date, result, method, breeding_id, notes)
           VALUES (${cowId}, $1, $3, $4, $5, $6, $7)`,
          [userId, tag, day(checkDaysAgo), result, checkMethod, rows[0].id, checkNotes || null]
        );
      }
    }
  }
}

module.exports = { createDemoUser };