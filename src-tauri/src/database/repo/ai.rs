use crate::core::error::AppResult;
use crate::models::{now, Conversation};
use rusqlite::{params, Connection};
use serde_json::Value;

pub fn create(c: &Connection, id: &str, server_id: Option<&str>, title: &str) -> AppResult<()> {
    let ts = now();
    c.execute(
        "INSERT INTO ai_conversations (id,server_id,title,created_at,updated_at) VALUES (?1,?2,?3,?4,?4)",
        params![id, server_id, title, ts],
    )?;
    Ok(())
}

pub fn list(c: &Connection, limit: u32) -> AppResult<Vec<Conversation>> {
    let mut st = c.prepare(
        "SELECT id,server_id,title,created_at,updated_at FROM ai_conversations ORDER BY updated_at DESC LIMIT ?1",
    )?;
    let rows = st
        .query_map([limit as i64], |r| {
            Ok(Conversation {
                id: r.get(0)?,
                server_id: r.get(1)?,
                title: r.get(2)?,
                created_at: r.get(3)?,
                updated_at: r.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn exists(c: &Connection, id: &str) -> AppResult<bool> {
    Ok(c.query_row(
        "SELECT COUNT(*) FROM ai_conversations WHERE id=?1",
        [id],
        |r| r.get::<_, i64>(0),
    )? > 0)
}

pub fn add_message(
    c: &Connection,
    conversation_id: &str,
    role: &str,
    content: &Value,
) -> AppResult<()> {
    let ts = now();
    c.execute(
        "INSERT INTO ai_messages (conversation_id,role,content,created_at) VALUES (?1,?2,?3,?4)",
        params![conversation_id, role, serde_json::to_string(content)?, ts],
    )?;
    c.execute(
        "UPDATE ai_conversations SET updated_at=?2 WHERE id=?1",
        params![conversation_id, ts],
    )?;
    Ok(())
}

/// Returns (role, content) pairs in chronological order.
pub fn messages(c: &Connection, conversation_id: &str) -> AppResult<Vec<(String, Value)>> {
    let mut st =
        c.prepare("SELECT role,content FROM ai_messages WHERE conversation_id=?1 ORDER BY id")?;
    let rows = st
        .query_map([conversation_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?
        .filter_map(|r| r.ok())
        .map(|(role, s)| (role, serde_json::from_str(&s).unwrap_or(Value::Null)))
        .collect();
    Ok(rows)
}

pub fn delete(c: &Connection, id: &str) -> AppResult<()> {
    c.execute("DELETE FROM ai_conversations WHERE id=?1", [id])?;
    Ok(())
}

// ---------- per-server AI notes ----------

pub fn notes_get(c: &Connection, server_id: &str) -> AppResult<String> {
    use rusqlite::OptionalExtension;
    Ok(c.query_row(
        "SELECT content FROM ai_notes WHERE server_id=?1",
        [server_id],
        |r| r.get::<_, String>(0),
    )
    .optional()?
    .unwrap_or_default())
}

pub fn notes_set(c: &Connection, server_id: &str, content: &str) -> AppResult<()> {
    if content.is_empty() {
        c.execute("DELETE FROM ai_notes WHERE server_id=?1", [server_id])?;
        return Ok(());
    }
    c.execute(
        "INSERT INTO ai_notes (server_id,content,updated_at) VALUES (?1,?2,?3)
         ON CONFLICT(server_id) DO UPDATE SET content=excluded.content, updated_at=excluded.updated_at",
        params![server_id, content, now()],
    )?;
    Ok(())
}

// ---------- local backups of files the AI changed ----------

/// Backups older than this are pruned.
pub const BACKUP_KEEP_DAYS: i64 = 30;
/// At most this many backups are kept (newest first).
pub const BACKUP_KEEP_MAX: i64 = 500;

#[derive(Debug, Clone, PartialEq)]
pub struct FileBackup {
    pub id: String,
    pub server_id: String,
    pub conversation_id: Option<String>,
    pub step_id: String,
    pub path: String,
    /// Whether the file existed before the AI wrote it.
    pub existed: bool,
    /// Previous content; `None` if the file did not exist or the content was not kept.
    pub content: Option<String>,
    /// Why the previous content was not kept (too large, binary).
    pub skipped_reason: Option<String>,
    pub prev_size: i64,
    /// SHA-256 of what the AI wrote.
    pub ai_sha256: String,
    pub created_at: String,
    pub restored_at: Option<String>,
}

pub fn backup_insert(c: &Connection, b: &FileBackup) -> AppResult<()> {
    c.execute(
        "INSERT INTO ai_file_backups (id,server_id,conversation_id,step_id,path,existed,content,skipped_reason,prev_size,ai_sha256,created_at,restored_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
        params![
            b.id,
            b.server_id,
            b.conversation_id,
            b.step_id,
            b.path,
            b.existed,
            b.content,
            b.skipped_reason,
            b.prev_size,
            b.ai_sha256,
            b.created_at,
            b.restored_at
        ],
    )?;
    Ok(())
}

const BACKUP_COLS: &str = "id,server_id,conversation_id,step_id,path,existed,content,skipped_reason,prev_size,ai_sha256,created_at,restored_at";

fn backup_row(r: &rusqlite::Row) -> rusqlite::Result<FileBackup> {
    Ok(FileBackup {
        id: r.get(0)?,
        server_id: r.get(1)?,
        conversation_id: r.get(2)?,
        step_id: r.get(3)?,
        path: r.get(4)?,
        existed: r.get(5)?,
        content: r.get(6)?,
        skipped_reason: r.get(7)?,
        prev_size: r.get(8)?,
        ai_sha256: r.get(9)?,
        created_at: r.get(10)?,
        restored_at: r.get(11)?,
    })
}

pub fn backup_get(c: &Connection, id: &str) -> AppResult<Option<FileBackup>> {
    use rusqlite::OptionalExtension;
    Ok(c.query_row(
        &format!("SELECT {BACKUP_COLS} FROM ai_file_backups WHERE id=?1"),
        [id],
        backup_row,
    )
    .optional()?)
}

pub fn backup_for_step(c: &Connection, step_id: &str) -> AppResult<Option<FileBackup>> {
    use rusqlite::OptionalExtension;
    Ok(c.query_row(
        &format!(
            "SELECT {BACKUP_COLS} FROM ai_file_backups WHERE step_id=?1 ORDER BY created_at DESC LIMIT 1"
        ),
        [step_id],
        backup_row,
    )
    .optional()?)
}

pub fn backup_delete(c: &Connection, id: &str) -> AppResult<()> {
    c.execute("DELETE FROM ai_file_backups WHERE id=?1", [id])?;
    Ok(())
}

pub fn backup_mark_restored(c: &Connection, id: &str) -> AppResult<()> {
    c.execute(
        "UPDATE ai_file_backups SET restored_at=?2 WHERE id=?1",
        params![id, now()],
    )?;
    Ok(())
}

/// Drop backups older than `keep_days` and everything beyond the newest `keep_max`.
/// `now_ts` is an RFC 3339 timestamp (same format as `created_at`). Returns rows removed.
pub fn backup_prune(
    c: &Connection,
    now_ts: &str,
    keep_days: i64,
    keep_max: i64,
) -> AppResult<usize> {
    let cutoff = chrono::DateTime::parse_from_rfc3339(now_ts)
        .map(|t| (t - chrono::Duration::days(keep_days)).with_timezone(&chrono::Utc))
        .map_err(|e| crate::core::error::AppError::Internal(e.to_string()))?
        .to_rfc3339();
    let mut n = c.execute(
        "DELETE FROM ai_file_backups WHERE created_at < ?1",
        [cutoff],
    )?;
    n += c.execute(
        "DELETE FROM ai_file_backups WHERE id NOT IN
         (SELECT id FROM ai_file_backups ORDER BY created_at DESC LIMIT ?1)",
        [keep_max],
    )?;
    Ok(n)
}

/// Store the latest token usage of a conversation (JSON: promptTokens, totalTokens, limit).
pub fn set_usage(c: &Connection, id: &str, usage: &Value) -> AppResult<()> {
    c.execute(
        "UPDATE ai_conversations SET usage=?2 WHERE id=?1",
        params![id, usage.to_string()],
    )?;
    Ok(())
}

pub fn usage(c: &Connection, id: &str) -> AppResult<Option<Value>> {
    use rusqlite::OptionalExtension;
    let s: Option<String> = c
        .query_row(
            "SELECT usage FROM ai_conversations WHERE id=?1",
            [id],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()?
        .flatten();
    Ok(s.and_then(|s| serde_json::from_str(&s).ok()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::Db;

    fn backup(id: &str, created_at: &str) -> FileBackup {
        FileBackup {
            id: id.into(),
            server_id: "s1".into(),
            conversation_id: Some("c1".into()),
            step_id: format!("step-{id}"),
            path: "/srv/app/a.conf".into(),
            existed: true,
            content: Some("old".into()),
            skipped_reason: None,
            prev_size: 3,
            ai_sha256: "abc".into(),
            created_at: created_at.into(),
            restored_at: None,
        }
    }

    #[test]
    fn backups_round_trip_and_prune() {
        let db = Db::open_in_memory().unwrap();
        db.with(|c| {
            backup_insert(c, &backup("old", "2026-10-01T00:00:00+00:00"))?;
            for i in 0..5 {
                backup_insert(
                    c,
                    &backup(
                        &format!("n{i}"),
                        &format!("2026-12-0{}T00:00:00+00:00", i + 1),
                    ),
                )?;
            }
            let b = backup_for_step(c, "step-n2")?.unwrap();
            assert_eq!(b.content.as_deref(), Some("old"));
            assert!(b.existed);
            // 30-day window drops "old"; keep_max 3 drops n0 and n1.
            let removed = backup_prune(c, "2026-12-12T00:00:00+00:00", 30, 3)?;
            assert_eq!(removed, 3);
            assert!(backup_get(c, "old")?.is_none());
            assert!(backup_get(c, "n0")?.is_none());
            assert!(backup_get(c, "n1")?.is_none());
            assert!(backup_get(c, "n4")?.is_some());
            backup_mark_restored(c, "n4")?;
            assert!(backup_get(c, "n4")?.unwrap().restored_at.is_some());
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn notes_set_get_clear() {
        let db = Db::open_in_memory().unwrap();
        db.with(|c| {
            c.execute(
                "INSERT INTO servers (id,name,host,username,auth_type,created_at,updated_at) VALUES ('s1','a','h','u','password','x','x')",
                [],
            )?;
            assert_eq!(notes_get(c, "s1")?, "");
            notes_set(c, "s1", "- a")?;
            notes_set(c, "s1", "- b")?;
            assert_eq!(notes_get(c, "s1")?, "- b");
            notes_set(c, "s1", "")?;
            assert_eq!(notes_get(c, "s1")?, "");
            Ok(())
        })
        .unwrap();
    }
}
