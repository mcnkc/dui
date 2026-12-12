use crate::core::error::AppResult;
use rusqlite::Connection;

/// Ordered list of schema migrations. Index + 1 == schema version.
const MIGRATIONS: &[&str] = &[
    // v1 — initial schema
    r#"
    CREATE TABLE servers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        host TEXT NOT NULL,
        port INTEGER NOT NULL DEFAULT 22,
        username TEXT NOT NULL,
        auth_type TEXT NOT NULL,
        key_path TEXT,
        group_name TEXT,
        tags TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0,
        environment TEXT,
        ai_mode TEXT NOT NULL DEFAULT 'ask',
        auto_reconnect INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_connected_at TEXT
    );
    CREATE TABLE known_hosts (
        host TEXT NOT NULL,
        port INTEGER NOT NULL,
        key_type TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        public_key TEXT NOT NULL,
        added_at TEXT NOT NULL,
        PRIMARY KEY (host, port, key_type)
    );
    CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    CREATE TABLE activity (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT NOT NULL,
        server_id TEXT,
        category TEXT NOT NULL,
        action TEXT NOT NULL,
        detail TEXT,
        status TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT 'user'
    );
    CREATE INDEX activity_ts ON activity(ts DESC);
    CREATE TABLE snippets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        command TEXT NOT NULL,
        server_id TEXT,
        favorite INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
    );
    CREATE TABLE ai_conversations (
        id TEXT PRIMARY KEY,
        server_id TEXT,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE ai_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    CREATE TABLE tunnels (
        id TEXT PRIMARY KEY,
        server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        bind_host TEXT NOT NULL,
        bind_port INTEGER NOT NULL,
        dest_host TEXT,
        dest_port INTEGER,
        auto_start INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
    );
    CREATE TABLE deployments (
        id TEXT PRIMARY KEY,
        server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        repo_url TEXT NOT NULL,
        branch TEXT NOT NULL,
        directory TEXT NOT NULL,
        install_cmd TEXT,
        build_cmd TEXT,
        pm2_name TEXT,
        env TEXT NOT NULL DEFAULT '{}',
        health_url TEXT,
        keep_releases INTEGER NOT NULL DEFAULT 3,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE deployment_runs (
        id TEXT PRIMARY KEY,
        deployment_id TEXT NOT NULL REFERENCES deployments(id) ON DELETE CASCADE,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        status TEXT NOT NULL,
        commit_hash TEXT,
        log TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE transfers (
        id TEXT PRIMARY KEY,
        server_id TEXT NOT NULL,
        direction TEXT NOT NULL,
        local_path TEXT NOT NULL,
        remote_path TEXT NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        error TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT
    );
    "#,
    // v2 — AI per-server notes + local backups of files the AI changed (undo)
    r#"
    CREATE TABLE ai_notes (
        server_id TEXT PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
        content TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
    );
    CREATE TABLE ai_file_backups (
        id TEXT PRIMARY KEY,
        server_id TEXT NOT NULL,
        conversation_id TEXT,
        step_id TEXT NOT NULL,
        path TEXT NOT NULL,
        existed INTEGER NOT NULL,
        content TEXT,
        skipped_reason TEXT,
        prev_size INTEGER NOT NULL DEFAULT 0,
        ai_sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL,
        restored_at TEXT
    );
    CREATE INDEX ai_file_backups_step ON ai_file_backups(step_id);
    CREATE INDEX ai_file_backups_created ON ai_file_backups(created_at);
    "#,
    // v3 — release-based deployments; existing rows keep the legacy in-place layout
    "ALTER TABLE deployments ADD COLUMN layout TEXT NOT NULL DEFAULT 'inplace';",
    // v4 — last token usage of an AI conversation (JSON), for the context gauge
    "ALTER TABLE ai_conversations ADD COLUMN usage TEXT;",
];

pub fn run(conn: &Connection) -> AppResult<()> {
    let current: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    for (i, sql) in MIGRATIONS.iter().enumerate() {
        let version = i as i64 + 1;
        if version > current {
            let tx = conn.unchecked_transaction()?;
            tx.execute_batch(sql)?;
            tx.execute_batch(&format!("PRAGMA user_version = {version}"))?;
            tx.commit()?;
        }
    }
    Ok(())
}
