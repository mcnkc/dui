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
