const fs     = require('fs');
const path   = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

const USERS_FILE = path.join(__dirname, '../data/users.json');
let _cache = null;

function ensureDir() {
  fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
}

function seedUsers() {
  return [
    { id: uuidv4(), email: 'admin@kerv.demo',
      password: bcrypt.hashSync('admin123', 10),
      name: 'Admin User', role: 'admin',
      createdAt: new Date().toISOString(), videosProcessed: 0 },
    { id: uuidv4(), email: 'viewer@kerv.demo',
      password: bcrypt.hashSync('viewer123', 10),
      name: 'Demo Viewer', role: 'viewer',
      createdAt: new Date().toISOString(), videosProcessed: 0 },
  ];
}

function safeUser(user) {
  if (!user) return null;
  const { password, ...rest } = user;
  return rest;
}

function readUsers() {
  if (_cache) return _cache;
  try {
    ensureDir();
    if (fs.existsSync(USERS_FILE)) {
      _cache = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    } else {
      _cache = seedUsers();
      fs.writeFileSync(USERS_FILE, JSON.stringify(_cache, null, 2));
    }
  } catch {
    _cache = seedUsers();
  }
  return _cache;
}

function writeUsers(users) {
  _cache = users;
  try {
    ensureDir();
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  } catch (e) {
    console.warn('[store/users] Could not persist to disk:', e.message);
  }
}

function findByEmail(email) { return readUsers().find(u => u.email === email); }
function findById(id)        { return readUsers().find(u => u.id === id); }
function getAllUsers()        { return readUsers(); }

function createUser({ name, email, password, role = 'viewer' }) {
  const users = readUsers();
  if (users.find(u => u.email === email)) throw new Error('Email already registered');
  const user = { id: uuidv4(), name, email,
    password: bcrypt.hashSync(password, 10),
    role, createdAt: new Date().toISOString(), videosProcessed: 0 };
  users.push(user);
  writeUsers(users);
  return user;
}

function updateUser(id, updates) {
  const users = readUsers();
  const idx = users.findIndex(u => u.id === id);
  if (idx === -1) return null;
  users[idx] = { ...users[idx], ...updates };
  writeUsers(users);
  return users[idx];
}

function deleteUser(id) { writeUsers(readUsers().filter(u => u.id !== id)); }

module.exports = { findByEmail, findById, getAllUsers, createUser, updateUser, deleteUser, safeUser };
