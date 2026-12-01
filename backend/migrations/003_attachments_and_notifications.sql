CREATE TABLE IF NOT EXISTS attachments (
  id SERIAL PRIMARY KEY,
  rfi_id INT NOT NULL REFERENCES rfis(id) ON DELETE CASCADE,
  uploaded_by INT NOT NULL REFERENCES users(id),
  stage TEXT NOT NULL DEFAULT 'SUBMISSION',
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INT NOT NULL,
  storage_key TEXT NOT NULL,
  thumb_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attachments_rfi_id ON attachments(rfi_id);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rfi_id INT REFERENCES rfis(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, read_at, created_at DESC);

