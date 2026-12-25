CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  time TEXT,
  priority TEXT DEFAULT '⭐',
  day TEXT DEFAULT 'segunda',
  done INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO tasks (title, time, priority, day)
SELECT 'Protocolar ação do Geraldo', '09:00', '⭐', 'segunda'
WHERE NOT EXISTS (SELECT 1 FROM tasks);
