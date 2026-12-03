-- CampusFind SQL schema (SQLite). Created automatically when the server starts.
-- Changes to existing databases are done by the numbered migrations in lib/db.js (tracked with PRAGMA user_version).
CREATE TABLE IF NOT EXISTS Users (
  UserID INTEGER PRIMARY KEY AUTOINCREMENT,
  FullName TEXT NOT NULL,
  Email TEXT NOT NULL UNIQUE,
  PasswordHash TEXT NOT NULL,
  DateRegistered TEXT NOT NULL,
  Role TEXT NOT NULL DEFAULT 'user' CHECK (Role IN ('user','admin')),
  Approval TEXT NOT NULL DEFAULT 'Pending' CHECK (Approval IN ('Pending','Approved','Rejected')));
CREATE TABLE IF NOT EXISTS Items (
  ItemID INTEGER PRIMARY KEY AUTOINCREMENT,
  UserID INTEGER NOT NULL REFERENCES Users(UserID) ON DELETE CASCADE,
  Title TEXT NOT NULL,
  Type TEXT NOT NULL CHECK (Type IN ('Lost','Found')),
  Category TEXT NOT NULL,
  Description TEXT NOT NULL,
  Location TEXT NOT NULL,
  DateReported TEXT NOT NULL,
  Emoji TEXT NOT NULL DEFAULT '📦',
  Status TEXT NOT NULL DEFAULT 'Open' CHECK (Status IN ('Open','Returned')),
  Approval TEXT NOT NULL DEFAULT 'Pending' CHECK (Approval IN ('Pending','Approved','Rejected')));
CREATE TABLE IF NOT EXISTS Messages (
  MessageID INTEGER PRIMARY KEY AUTOINCREMENT,
  ItemID INTEGER NOT NULL REFERENCES Items(ItemID) ON DELETE CASCADE,
  FromUserID INTEGER NOT NULL REFERENCES Users(UserID) ON DELETE CASCADE,
  Body TEXT NOT NULL,
  DateSent TEXT NOT NULL);
-- One photo per report (a cleaned JPEG, stored inside the database).
CREATE TABLE IF NOT EXISTS ItemImages (
  ItemID INTEGER PRIMARY KEY REFERENCES Items(ItemID) ON DELETE CASCADE,
  Data BLOB NOT NULL,
  Width INTEGER NOT NULL,
  Height INTEGER NOT NULL,
  Components INTEGER NOT NULL,
  Tag TEXT NOT NULL,
  Updated TEXT NOT NULL);
-- Every admin decision is recorded here (who did what to which account/report, and when).
CREATE TABLE IF NOT EXISTS AuditLog (
  LogID INTEGER PRIMARY KEY AUTOINCREMENT,
  AdminID INTEGER REFERENCES Users(UserID) ON DELETE SET NULL,
  Action TEXT NOT NULL,
  TargetType TEXT NOT NULL,
  TargetID INTEGER NOT NULL,
  Detail TEXT NOT NULL DEFAULT '',
  DateLogged TEXT NOT NULL);
