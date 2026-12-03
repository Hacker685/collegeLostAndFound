// Makes a consistent copy of the database in ./backups (safe to run while the server is running). Usage: npm run backup
const fs = require('fs'), path = require('path');
const { db } = require('../lib/db');
const dir = path.join(__dirname, '..', 'backups'); fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'campusfind-' + new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19) + '.db');
db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
console.log('Backup written to ' + file);
