// Shared: database connection, numbered migrations, helpers and demo data. Not owned by one member.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const PRODUCTION = process.env.NODE_ENV === 'production';
const db = new DatabaseSync(process.env.DB_FILE || path.join(root, 'campusfind.db'));
db.exec('PRAGMA foreign_keys = ON;');
db.exec(fs.readFileSync(path.join(root, 'schema.sql'), 'utf8'));

// ---- Migrations: run once each, in order, and remembered in PRAGMA user_version. Add new ones at the END of the list. ----
function addColumn(table, col, ddl) {
  if (db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`); return true;
}
const APPROVAL = "TEXT NOT NULL DEFAULT 'Pending' CHECK (Approval IN ('Pending','Approved','Rejected'))";
const MIGRATIONS = [
  () => {   // 1: admin approval (databases made before it existed: everything already there counts as approved)
    addColumn('Users', 'Role', "Role TEXT NOT NULL DEFAULT 'user' CHECK (Role IN ('user','admin'))");
    if (addColumn('Users', 'Approval', 'Approval ' + APPROVAL)) db.exec("UPDATE Users SET Approval='Approved'");
    if (addColumn('Items', 'Approval', 'Approval ' + APPROVAL)) db.exec("UPDATE Items SET Approval='Approved'");
  },
  () => db.exec(`   -- 2: indexes for the columns we filter and join on
    CREATE INDEX IF NOT EXISTS idx_items_user ON Items(UserID);
    CREATE INDEX IF NOT EXISTS idx_items_approval ON Items(Approval, DateReported);
    CREATE INDEX IF NOT EXISTS idx_messages_item ON Messages(ItemID);
    CREATE INDEX IF NOT EXISTS idx_users_approval ON Users(Approval);
    CREATE INDEX IF NOT EXISTS idx_audit_date ON AuditLog(DateLogged);`),
];
for (let v = db.prepare('PRAGMA user_version').get().user_version; v < MIGRATIONS.length; v++) {
  db.exec('BEGIN');
  try { MIGRATIONS[v](); db.exec(`PRAGMA user_version = ${v + 1}`); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---- Helpers ----
const today = () => new Date().toISOString().slice(0, 10);
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const DUMMY_HASH = '00112233445566778899aabbccddeeff:' + '0'.repeat(64);
// Checks a password against "salt:hash". Always does the (slow) hashing, even for unknown users, so timing does not reveal who exists.
function verifyPw(pw, stored) {
  const [salt, h] = (stored || DUMMY_HASH).split(':');
  const same = crypto.timingSafeEqual(Buffer.from(hashPw(pw, salt), 'hex'), Buffer.from(h, 'hex'));
  return same && !!stored;
}
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const EMOJI = { 'Accessories': '🎒', 'Electronics': '🎧', 'Books & Notes': '📓', 'Stationery': '✏️', 'Keys': '🔑', 'Clothing': '🧥', 'Other': '📦' };

// New sign-ups start as 'Pending' until an admin approves them. Seed/admin accounts pass { approval: 'Approved' }.
function createUser(name, email, pw, { role = 'user', approval = 'Pending' } = {}) {
  const salt = crypto.randomBytes(16).toString('hex');
  return Number(db.prepare('INSERT INTO Users (FullName,Email,PasswordHash,DateRegistered,Role,Approval) VALUES (?,?,?,?,?,?)')
    .run(name, email.toLowerCase(), salt + ':' + hashPw(pw, salt), today(), role, approval).lastInsertRowid);
}
function setPassword(userId, pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE Users SET PasswordHash=? WHERE UserID=?').run(salt + ':' + hashPw(pw, salt), userId);
}
// Records an admin action in the AuditLog table.
const audit = (adminId, action, targetType, targetId, detail = '') =>
  db.prepare('INSERT INTO AuditLog (AdminID,Action,TargetType,TargetID,Detail,DateLogged) VALUES (?,?,?,?,?,?)')
    .run(adminId, action, targetType, targetId, String(detail).slice(0, 120), new Date().toISOString());

// ---- Demo data (skipped when NODE_ENV=production) ----
if (!PRODUCTION && db.prepare('SELECT COUNT(*) c FROM Users').get().c === 0) {      // password for all demo users: campus123
  const ids = {};
  for (const n of ['Maya Chen', 'Alex Rivera', 'Sam Taylor', 'Jamie Lee', 'Noah Kim', 'Ava Patel'])
    ids[n] = createUser(n, n.split(' ')[0].toLowerCase() + '@nielsbrock.dk', 'campus123', { approval: 'Approved' });
  const ins = db.prepare("INSERT INTO Items (UserID,Title,Type,Category,Description,Location,DateReported,Emoji,Status,Approval) VALUES (?,?,?,?,?,?,?,?,?,'Approved')");
  [['Maya Chen', 'Blue water bottle', 'Found', 'Accessories', 'Reusable bottle with a flip lid. Found near the main library entrance.', 'Main Library', '2026-10-20', '🧴', 'Open'],
   ['Alex Rivera', 'Wireless headphones', 'Lost', 'Electronics', 'Black over-ear headphones, possibly left in a study room.', 'Study Centre', '2026-10-19', '🎧', 'Open'],
   ['Sam Taylor', 'Green pencil case', 'Found', 'Stationery', 'Small green case with pens inside. Found after afternoon class.', 'Building B', '2026-10-18', '✏️', 'Open'],
   ['Jamie Lee', 'Student notebook', 'Lost', 'Books & Notes', 'A5 lined notebook with a blue cover.', 'Cafeteria', '2026-10-17', '📓', 'Returned'],
   ['Noah Kim', 'Silver keyring', 'Found', 'Keys', 'A few keys on a small silver ring.', 'Sports Hall', '2026-10-16', '🔑', 'Open'],
   ['Ava Patel', 'Black umbrella', 'Lost', 'Accessories', 'Compact umbrella with a curved handle.', 'Lecture Hall A', '2026-10-15', '☂️', 'Open']]
    .forEach(r => ins.run(ids[r[0]], ...r.slice(1)));
}

// ---- First admin. In production without ADMIN_PASSWORD a random password is generated and printed once. ----
if (!db.prepare("SELECT 1 FROM Users WHERE Role='admin'").get() && !db.prepare('SELECT 1 FROM Users WHERE Email=?').get('admin@nielsbrock.dk')) {
  const pw = process.env.ADMIN_PASSWORD || (PRODUCTION ? crypto.randomBytes(9).toString('base64url') + '7' : 'admin12345');
  createUser('Admin', 'admin@nielsbrock.dk', pw, { role: 'admin', approval: 'Approved' });
  if (PRODUCTION && !process.env.ADMIN_PASSWORD) console.log(`First admin created: admin@nielsbrock.dk / ${pw}   (shown once - change it on the Account page)`);
}

module.exports = { db, today, hashPw, verifyPw, fail, createUser, setPassword, audit, EMOJI, PRODUCTION };
